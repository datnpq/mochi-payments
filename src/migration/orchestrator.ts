/**
 * Import of catalogue, customers, subscriptions (metadata) and license keys from Lemon Squeezy.
 *
 * - Resumable: each page and the cursor behind it commit in one transaction.
 * - Idempotent: migration_items maps every source id to one target row; unchanged checksums are skipped.
 * - Nothing disappears: every source object ends as mapped, needs_review, skipped or failed, and
 *   reconcile() compares those counts with what LS reports.
 * LS lists have no "updated since" filter, so a delta run reads everything again and writes only changes.
 */
import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { classifySubscription, type Classification } from './classifier.ts';
import { LsApiError, type LsClient } from './ls-client.ts';
import {
  customerAttrs, discountAttrs, discountRedemptionAttrs, licenseInstanceAttrs, licenseKeyAttrs, priceAttrs, productAttrs,
  storeAttrs, subscriptionAttrs, subscriptionInvoiceAttrs, variantAttrs, type LsResource, type SubscriptionInvoiceAttrs,
} from './ls-types.ts';
import {
  checksum, mapCustomer, mapDiscount, mapLicenseKey, mapPrice, mapProduct, mapSubscription, mapVariant, mergeConsent,
  type Consent, type CurrencyTable, type DiscountRow, type Issue, type Mapped, type PriceRow, type SubscriptionRow,
} from './mappers.ts';
import { seal, sha256, storeCredential, type KekProvider, type Queryable } from './secrets.ts';

export const PHASES = ['products', 'variants', 'prices', 'discounts', 'customers', 'subscriptions', 'license-keys'] as const;
export type Phase = (typeof PHASES)[number];
type ItemStatus = 'mapped' | 'needs_review' | 'skipped' | 'failed';

interface Outcome {
  type: Phase;
  sourceId: string;
  status: ItemStatus;
  issues: Issue[];
  checksum: string;
  /** Absent when there is nothing safe to write. */
  write?: (tx: PoolClient, existing: string | null) => Promise<string | null>;
  classification?: Classification;
}
interface Resolver {
  resolve(type: Phase, sourceId: string): Promise<string | null>;
}

export const LS_WEBHOOK_EVENTS = [
  'subscription_created', 'subscription_updated', 'subscription_cancelled', 'subscription_resumed', 'subscription_expired',
  'subscription_paused', 'subscription_unpaused', 'subscription_plan_changed', 'subscription_payment_success',
  'subscription_payment_failed', 'subscription_payment_recovered', 'subscription_payment_refunded', 'customer_updated',
] as const;

export interface JobRow {
  id: string; merchant_id: string; source_store_id: string; source_currency: string; test_mode: boolean;
  run_no: number; status: string; cursor: { phase: number; page: number };
}

export async function loadCurrencies(db: Queryable): Promise<CurrencyTable> {
  const { rows } = await db.query<{ code: string; exponent: number }>('SELECT code, exponent FROM currencies');
  return new Map(rows.map((r) => [r.code, r.exponent]));
}

/** Validates the key against LS, then stores it encrypted. Returns the existing job if there is one. */
export async function connectStore(
  pool: Pool, kek: KekProvider, client: LsClient,
  input: { merchantId: string; storeId: string; apiKey: string; testMode?: boolean; webhookBaseUrl?: string },
): Promise<string> {
  const store = storeAttrs.parse((await client.get('stores', input.storeId)).attributes);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO migration_jobs (merchant_id, source_store_id, source_currency, test_mode) VALUES ($1,$2,$3,$4)
     ON CONFLICT (merchant_id, source, source_store_id, test_mode) DO UPDATE SET source_currency = EXCLUDED.source_currency
     RETURNING id`,
    [input.merchantId, input.storeId, store.currency, input.testMode ?? false],
  );
  const jobId = rows[0]!.id;
  await storeCredential(pool, kek, jobId, 'api_key', input.apiKey);
  if (input.webhookBaseUrl) {
    const has = await pool.query("SELECT 1 FROM migration_credentials WHERE job_id = $1 AND kind = 'webhook_secret'", [jobId]);
    if (has.rowCount === 0) {
      const secret = randomBytes(20).toString('hex'); // 40 characters, the documented maximum
      await client.createWebhook(input.storeId, `${input.webhookBaseUrl.replace(/\/$/, '')}/${jobId}`, secret, LS_WEBHOOK_EVENTS);
      await storeCredential(pool, kek, jobId, 'webhook_secret', secret);
    }
  }
  return jobId;
}

interface SourceContext { storeId: string; storeCurrency: string; testMode: boolean; currencies: CurrencyTable }

/** Turns LS resources into outcomes. Reads from LS, never writes anywhere. */
class SourceReader {
  private readonly prices = new Map<string, Promise<Mapped<PriceRow>>>();
  private readonly discounts = new Map<string, Promise<Mapped<DiscountRow>>>();
  private readonly foreignProducts = new Map<string, Promise<boolean>>();
  private readonly variantPrices = new Map<string, Promise<{ id: string; createdAt: number }[]>>();

  constructor(
    private readonly client: LsClient, private readonly ctx: SourceContext, private readonly resolver: Resolver,
    private readonly kek: KekProvider, private readonly merchantId: string, private readonly jobId: string, private readonly now: () => Date,
  ) {}

  filterFor(type: Phase): Record<string, string> {
    return type === 'variants' || type === 'prices' ? {} : { store_id: this.ctx.storeId };
  }

  async read(type: Phase, r: LsResource): Promise<Outcome> {
    try {
      switch (type) {
        case 'products': return this.product(r);
        case 'variants': return await this.variant(r);
        case 'prices': return await this.price(r);
        case 'discounts': return await this.discount(r);
        case 'customers': return this.customer(r);
        case 'subscriptions': return await this.subscription(r);
        case 'license-keys': return await this.licenseKey(r);
      }
    } catch (err) {
      if (!(err instanceof z.ZodError)) throw err;
      // Paths and rules only: the offending values may be personal data.
      const where = err.issues.map((i) => `${i.path.join('.')}: ${i.code}`).join('; ').slice(0, 500);
      return this.plain(type, r.id, 'failed', [{ code: 'schema_mismatch', message: where, blocking: true }]);
    }
  }

  private plain(type: Phase, sourceId: string, status: ItemStatus, issues: Issue[]): Outcome {
    return { type, sourceId, status, issues, checksum: checksum({ status, issues }) };
  }
  private skip(type: Phase, sourceId: string, code: string, message: string): Outcome {
    return this.plain(type, sourceId, 'skipped', [{ code, message, blocking: false }]);
  }
  private outcome<T>(
    type: Phase, sourceId: string, m: Mapped<T>, refs: unknown, write: (tx: PoolClient, v: T, existing: string | null) => Promise<string | null>,
  ): Outcome {
    const value = m.value;
    return {
      type, sourceId, issues: m.issues,
      status: value === null || m.issues.some((i) => i.blocking) ? 'needs_review' : 'mapped',
      checksum: checksum({ value, issues: m.issues, refs }),
      ...(value === null ? {} : { write: (tx: PoolClient, existing: string | null) => write(tx, value, existing) }),
    };
  }
  private wrongMode(type: Phase, r: LsResource, testMode: boolean): Outcome | null {
    return testMode === this.ctx.testMode ? null : this.skip(type, r.id, 'other_mode', testMode ? 'Test-mode object' : 'Live-mode object');
  }
  private orphan(type: Phase, sourceId: string, parent: string): Outcome {
    return this.plain(type, sourceId, 'needs_review', [{ code: 'parent_not_imported', message: `Its ${parent} was not imported`, blocking: true }]);
  }

  private product(r: LsResource): Outcome {
    const a = productAttrs.parse(r.attributes);
    return this.wrongMode('products', r, a.test_mode) ?? this.outcome('products', r.id, mapProduct(a), null, async (tx, v, id) =>
      upsert(tx, 'products', id, {
        merchant_id: this.merchantId, name: v.name, slug: v.slug, description_html: v.descriptionHtml, image_url: v.imageUrl, status: v.status,
      }));
  }

  /** Variants and prices cannot be filtered by store, so objects of the seller's other stores show up too. */
  private isForeignProduct(productId: string): Promise<boolean> {
    return memo(this.foreignProducts, productId, async () => {
      try {
        return productAttrs.parse((await this.client.get('products', productId)).attributes).store_id !== this.ctx.storeId;
      } catch (err) {
        if (err instanceof LsApiError && err.status === 404) return false;
        throw err;
      }
    });
  }

  private async variant(r: LsResource): Promise<Outcome> {
    const a = variantAttrs.parse(r.attributes);
    const mode = this.wrongMode('variants', r, a.test_mode);
    if (mode) return mode;
    const productId = await this.resolver.resolve('products', a.product_id);
    if (!productId) {
      return (await this.isForeignProduct(a.product_id))
        ? this.skip('variants', r.id, 'other_store', 'Belongs to another store')
        : this.orphan('variants', r.id, 'product');
    }
    const siblings = a.status === 'pending' ? await this.client.count('variants', { product_id: a.product_id }) : 0;
    return this.outcome('variants', r.id, mapVariant(a, siblings), productId, async (tx, v, id) =>
      upsert(tx, 'variants', id, {
        merchant_id: this.merchantId, product_id: productId, name: v.name, description_html: v.descriptionHtml, status: v.status,
        is_default: v.isDefault, sort: v.sort, has_license_keys: v.hasLicenseKeys, license_activation_limit: v.activationLimit,
        license_length_value: v.licenseLength?.value ?? null, license_length_unit: v.licenseLength?.unit ?? null, links: JSON.stringify(v.links),
      }));
  }

  private mappedPrice(sourceId: string, known?: LsResource): Promise<Mapped<PriceRow>> {
    return memo(this.prices, sourceId, async () => {
      const a = priceAttrs.parse((known ?? (await this.client.get('prices', sourceId))).attributes);
      return mapPrice(a, this.ctx.storeCurrency, this.ctx.currencies);
    });
  }

  private async price(r: LsResource): Promise<Outcome> {
    const a = priceAttrs.parse(r.attributes);
    const variantId = await this.resolver.resolve('variants', a.variant_id);
    if (!variantId) {
      try {
        const v = variantAttrs.parse((await this.client.get('variants', a.variant_id)).attributes);
        if (v.test_mode !== this.ctx.testMode) return this.skip('prices', r.id, 'other_mode', 'Variant is in the other mode');
        if (await this.isForeignProduct(v.product_id)) return this.skip('prices', r.id, 'other_store', 'Belongs to another store');
      } catch (err) {
        if (!(err instanceof LsApiError && err.status === 404)) throw err;
      }
      return this.orphan('prices', r.id, 'variant');
    }
    return this.outcome('prices', r.id, await this.mappedPrice(r.id, r), variantId, async (tx, v, id) => {
      const priceId = await upsert(tx, 'prices', id, {
        merchant_id: this.merchantId, variant_id: variantId, category: v.category, scheme: v.scheme, currency: v.currency,
        unit_amount: v.unitAmount, unit_amount_decimal: v.unitAmountDecimal, package_size: v.packageSize,
        tiers: v.tiers === null ? null : JSON.stringify(v.tiers.map((t) => ({
          last_unit: t.lastUnit, unit_amount: t.unitAmount?.toString() ?? null, unit_amount_decimal: t.unitAmountDecimal, fixed_fee: t.fixedFee.toString(),
        }))),
        usage_aggregation: v.usageAggregation, interval_unit: v.interval?.unit ?? null, interval_count: v.interval?.count ?? null,
        trial_unit: v.trial?.unit ?? null, trial_count: v.trial?.count ?? null, setup_fee: v.setupFee, min_amount: v.minAmount,
        suggested_amount: v.suggestedAmount, tax_code: v.taxCode, created_at: v.createdAt,
      });
      // LS keeps every old price. Only the newest one is sold; the others stay for grandfathered subscribers.
      await tx.query(
        `UPDATE prices p SET active = (p.id = (SELECT id FROM prices WHERE merchant_id = $1 AND variant_id = $2 ORDER BY created_at DESC, id DESC LIMIT 1))
          WHERE merchant_id = $1 AND variant_id = $2`, [this.merchantId, variantId]);
      return priceId;
    });
  }

  private mappedDiscount(sourceId: string, known?: LsResource): Promise<Mapped<DiscountRow>> {
    return memo(this.discounts, sourceId, async () => {
      const a = discountAttrs.parse((known ?? (await this.client.get('discounts', sourceId))).attributes);
      const used = await this.client.count('discount-redemptions', { discount_id: sourceId });
      return mapDiscount(a, this.ctx.storeCurrency, this.ctx.currencies, used, this.now());
    });
  }

  private async discount(r: LsResource): Promise<Outcome> {
    const a = discountAttrs.parse(r.attributes);
    const mode = this.wrongMode('discounts', r, a.test_mode);
    if (mode) return mode;
    const base = await this.mappedDiscount(r.id, r);
    const m: Mapped<DiscountRow> = { value: base.value, issues: [...base.issues] };
    const variantIds: string[] = [];
    if (a.is_limited_to_products) {
      let missing = 0;
      const sources = await this.client.discountVariantIds(r.id);
      for (const s of sources) {
        const t = await this.resolver.resolve('variants', s);
        if (t) variantIds.push(t); else missing += 1;
      }
      // A restricted code must never become a code that works on everything.
      if (sources.length === 0 || missing > 0) {
        m.value = null;
        m.issues.push({ code: 'scope_incomplete', message: `${missing} of ${sources.length} variants in scope were not imported`, blocking: true });
      }
    }
    return this.outcome('discounts', r.id, m, variantIds, async (tx, v, id) => {
      const discountId = await upsert(tx, 'discounts', id, {
        merchant_id: this.merchantId, name: v.name, code: v.code, amount_type: v.amountType, percent_bps: v.percentBps, amount: v.amount,
        currency: v.currency, duration: v.duration, duration_months: v.durationMonths, starts_at: v.startsAt, expires_at: v.expiresAt,
        max_redemptions: v.maxRedemptions, prior_redemptions: v.priorRedemptions, restricted_to_variants: v.restricted, status: v.status,
      });
      await tx.query('DELETE FROM discount_variants WHERE discount_id = $1', [discountId]);
      await tx.query('INSERT INTO discount_variants (merchant_id, discount_id, variant_id) SELECT $1, $2, unnest($3::uuid[])',
        [this.merchantId, discountId, variantIds]);
      return discountId;
    });
  }

  private customer(r: LsResource): Outcome {
    const a = customerAttrs.parse(r.attributes);
    return this.wrongMode('customers', r, a.test_mode) ?? this.outcome('customers', r.id, mapCustomer(a), null, async (tx, v) => {
      // One buyer per email. The most restrictive marketing choice wins, including one made in Mochi.
      const found = await tx.query<{ id: string; marketing_consent: Consent; marketing_consent_source: string | null }>(
        'SELECT id, marketing_consent, marketing_consent_source FROM customers WHERE merchant_id = $1 AND lower(email) = $2 FOR UPDATE',
        [this.merchantId, v.email]);
      const existing = found.rows[0];
      const consent = existing ? mergeConsent(existing.marketing_consent, v.consent) : v.consent;
      const id = existing
        ? (await tx.query<{ id: string }>(
          `UPDATE customers SET name = COALESCE($2, name), city = COALESCE($3, city), region = COALESCE($4, region),
                  country = COALESCE($5, country), marketing_consent = $6 WHERE id = $1 RETURNING id`,
          [existing.id, v.name, v.city, v.region, v.country, consent])).rows[0]!.id
        : (await tx.query<{ id: string }>(
          `INSERT INTO customers (merchant_id, email, name, city, region, country, marketing_consent, marketing_consent_source, marketing_consent_recorded_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'lemonsqueezy_import',$8) RETURNING id`,
          [this.merchantId, v.email, v.name, v.city, v.region, v.country, consent, this.now()])).rows[0]!.id;
      if (v.undeliverable) {
        await tx.query(
          `INSERT INTO email_suppressions (merchant_id, email_hash, scope, reason) VALUES ($1,$2,'all','source_invalid') ON CONFLICT DO NOTHING`,
          [this.merchantId, sha256(v.email)]);
      }
      return id;
    });
  }

  private async subscription(r: LsResource): Promise<Outcome> {
    const a = subscriptionAttrs.parse(r.attributes);
    const mode = this.wrongMode('subscriptions', r, a.test_mode);
    if (mode) return mode;
    const [customerId, variantId] = [await this.resolver.resolve('customers', a.customer_id), await this.resolver.resolve('variants', a.variant_id)];
    if (!customerId) return this.orphan('subscriptions', r.id, 'customer');
    if (!variantId) return this.orphan('subscriptions', r.id, 'variant');

    // During a trial LS returns no subscription item: use the price that was current at sign-up.
    const priceSource = a.first_subscription_item?.price_id ?? (await this.priceAt(a.variant_id, a.created_at));
    const priceId = priceSource === null ? null : await this.resolver.resolve('prices', priceSource);
    const price = priceSource === null ? null : (await this.mappedPrice(priceSource)).value;
    if (!priceId || !price) return this.orphan('subscriptions', r.id, 'price');

    const live = a.status !== 'cancelled' && a.status !== 'expired';
    const latestInvoice = live ? await this.latestPaidInvoice(r.id) : null;
    const discounts = live ? await this.orderDiscounts(a.order_id) : [];
    const m = mapSubscription(a, { price, latestInvoice, discounts });
    const cls = classifySubscription(a, {
      usageBased: price.usageAggregation !== null || a.first_subscription_item?.is_usage_based === true,
      undeliverable: false, // settled in the write, where the suppression list is visible
      blockingIssues: m.issues.filter((i) => i.blocking).map((i) => i.code),
    });
    const card = { brand: a.card_brand?.toLowerCase() || null, last4: a.card_last_four || null };
    const o = this.outcome('subscriptions', r.id, m, { customerId, variantId, priceId, cls, card }, (tx, v, existing) =>
      this.writeSubscription(tx, r.id, existing, v, { customerId, variantId, priceId, cls, card }));
    if (cls.route === 'hold' && o.status === 'mapped') {
      o.status = 'needs_review';
      o.issues = cls.reasons.map((code) => ({ code, message: 'Needs a decision before this subscription can move', blocking: true }));
    }
    return { ...o, classification: cls };
  }

  private async writeSubscription(
    tx: PoolClient, sourceId: string, existing: string | null, v: SubscriptionRow,
    ref: { customerId: string; variantId: string; priceId: string; cls: Classification; card: { brand: string | null; last4: string | null } },
  ): Promise<string> {
    if (existing) {
      const cut = (await tx.query<{ state: string; block_reason: string | null }>(
        'SELECT state, block_reason FROM subscription_cutovers WHERE subscription_id = $1 FOR UPDATE', [existing])).rows[0];
      // From cancelling_source onwards the cutover engine owns the row, and so do its own safety blocks.
      if (cut && (!['pending', 'awaiting_reauth', 'ready', 'blocked', 'not_applicable'].includes(cut.state) || cut.block_reason?.startsWith('engine:'))) return existing;
    }
    // An amount set by a reviewer is not overwritten by a later delta run.
    const before = existing === null ? null : (await tx.query<{ amount: string | null }>(
      'SELECT recurring_subtotal::text AS amount FROM subscriptions WHERE id = $1', [existing])).rows[0]?.amount ?? null;
    const reviewed = existing !== null && (await tx.query(
      "SELECT 1 FROM migration_items WHERE target_id = $1 AND resource_type = 'subscriptions' AND resolved_at IS NOT NULL", [existing])).rowCount === 1;
    const id = await upsert(tx, 'subscriptions', existing, {
      merchant_id: this.merchantId, customer_id: ref.customerId, variant_id: ref.variantId, price_id: ref.priceId, quantity: v.quantity,
      status: v.status, access_until: v.accessUntil, current_period_end: v.currentPeriodEnd, billing_anchor_day: v.billingAnchorDay,
      trial_ends_at: v.trialEndsAt, pause_mode: v.pauseMode, pause_resumes_at: v.pauseResumesAt,
      ...(reviewed ? {} : { recurring_subtotal: v.recurringSubtotal }), tax_inclusive: v.taxInclusive,
    });
    const amountChanged = existing !== null && !reviewed && before !== (v.recurringSubtotal?.toString() ?? null);
    const suppressed = await tx.query(
      `SELECT 1 FROM customers c JOIN email_suppressions s ON s.merchant_id = c.merchant_id AND s.scope = 'all' AND s.email_hash = sha256(convert_to(lower(c.email),'UTF8'))
        WHERE c.id = $1`, [ref.customerId]);
    let { route, reasons } = ref.cls;
    if (suppressed.rowCount && route !== 'none') {
      reasons = route === 'hold' ? [...reasons, 'buyer_cannot_be_notified'] : ['buyer_cannot_be_notified'];
      route = 'hold';
    }
    const paidThrough = latest(v.currentPeriodEnd, v.trialEndsAt, v.pauseResumesAt);
    const state = { auto: 'pending', reauth: 'awaiting_reauth', hold: 'blocked', none: 'not_applicable' }[route];
    await tx.query(
      `INSERT INTO subscription_cutovers (merchant_id, job_id, subscription_id, source_subscription_id, route, route_reasons, state, block_reason,
                                          source_paid_through, source_checked_at, source_card_brand, source_card_last4)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$12,$13)
       ON CONFLICT (subscription_id) DO UPDATE SET
         source_paid_through = EXCLUDED.source_paid_through, source_checked_at = EXCLUDED.source_checked_at,
         source_card_brand = EXCLUDED.source_card_brand, source_card_last4 = EXCLUDED.source_card_last4,
         -- A different amount was not what the buyer was told: the notice period starts again.
         notice_sent_at = CASE WHEN $14 THEN NULL ELSE subscription_cutovers.notice_sent_at END,
         -- A payment method already secured in Mochi is kept; a stop signal from LS still wins. The card export knows more than
         -- the API, so its decision that a card cannot be charged (wallet, India-issued, expired) is kept too.
         route = CASE WHEN ($11 AND EXCLUDED.route IN ('auto','reauth')) OR (EXCLUDED.route = 'auto' AND subscription_cutovers.state = 'awaiting_reauth') THEN subscription_cutovers.route ELSE EXCLUDED.route END,
         route_reasons = CASE WHEN ($11 AND EXCLUDED.route IN ('auto','reauth')) OR (EXCLUDED.route = 'auto' AND subscription_cutovers.state = 'awaiting_reauth') THEN subscription_cutovers.route_reasons ELSE EXCLUDED.route_reasons END,
         state = CASE WHEN $11 AND EXCLUDED.route IN ('auto','reauth') THEN 'ready'
                      WHEN EXCLUDED.route = 'auto' AND subscription_cutovers.state = 'awaiting_reauth' THEN 'awaiting_reauth' ELSE EXCLUDED.state END,
         block_reason = EXCLUDED.block_reason, version = subscription_cutovers.version + 1, updated_at = now()`,
      [this.merchantId, this.jobId, id, sourceId, route, JSON.stringify(reasons), state, route === 'hold' ? reasons.join(',') : null,
        paidThrough, this.now(), await hasPaymentMethod(tx, id), ref.card.brand, ref.card.last4, amountChanged]);
    return id;
  }

  private async priceAt(variantId: string, createdAt: string): Promise<string | null> {
    const list = await memo(this.variantPrices, variantId, async () => {
      const out: { id: string; createdAt: number }[] = [];
      for await (const p of this.client.listAll('prices', { variant_id: variantId })) {
        out.push({ id: p.id, createdAt: Date.parse(priceAttrs.parse(p.attributes).created_at) });
      }
      return out.sort((x, y) => y.createdAt - x.createdAt);
    });
    const at = Date.parse(createdAt);
    return (list.find((p) => p.createdAt <= at) ?? list.at(-1))?.id ?? null;
  }

  private async latestPaidInvoice(subscriptionId: string): Promise<SubscriptionInvoiceAttrs | null> {
    const invoices: SubscriptionInvoiceAttrs[] = [];
    for await (const i of this.client.listAll('subscription-invoices', { subscription_id: subscriptionId })) {
      const a = subscriptionInvoiceAttrs.parse(i.attributes);
      // "updated" invoices are prorations and say nothing about the recurring price.
      if (a.status === 'paid' && a.billing_reason !== 'updated') invoices.push(a);
    }
    return invoices.sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at))[0] ?? null;
  }

  private async orderDiscounts(orderId: string): Promise<DiscountRow[] | null> {
    const out: DiscountRow[] = [];
    for await (const r of this.client.listAll('discount-redemptions', { order_id: orderId })) {
      const a = discountRedemptionAttrs.parse(r.attributes);
      try {
        const m = await this.mappedDiscount(a.discount_id);
        if (!m.value) return null;
        out.push(m.value);
      } catch (err) {
        if (err instanceof LsApiError && err.status === 404) return null; // code deleted in LS
        throw err;
      }
    }
    return out;
  }

  private async licenseKey(r: LsResource): Promise<Outcome> {
    const a = licenseKeyAttrs.parse(r.attributes);
    const customerId = await this.resolver.resolve('customers', a.customer_id);
    const productId = await this.resolver.resolve('products', a.product_id);
    if (!customerId) return this.orphan('license-keys', r.id, 'customer');
    if (!productId) return this.orphan('license-keys', r.id, 'product');
    let subscriptionId: string | null = null;
    const subs = await this.client.list('subscriptions', 1, { order_item_id: a.order_item_id });
    if (subs.data[0]) subscriptionId = await this.resolver.resolve('subscriptions', subs.data[0].id);
    const instances: { identifier: string; name: string | null }[] = [];
    if (a.instances_count > 0) {
      for await (const i of this.client.listAll('license-key-instances', { license_key_id: r.id })) {
        const ia = licenseInstanceAttrs.parse(i.attributes);
        instances.push({ identifier: ia.identifier, name: ia.name ?? null });
      }
    }
    const m = mapLicenseKey(a);
    if (subs.data[0] && !subscriptionId) m.issues.push({ code: 'subscription_not_imported', message: 'Its subscription was not imported, so expiry cannot follow it', blocking: true });
    return this.outcome('license-keys', r.id, m, { customerId, productId, subscriptionId, instances }, async (tx, v, existing) => {
      const keyHash = sha256(v.key);
      const id = await upsert(tx, 'license_keys', existing, {
        merchant_id: this.merchantId, customer_id: customerId, product_id: productId, subscription_id: subscriptionId, key_hash: keyHash,
        key_ciphertext: JSON.stringify(seal(this.kek, v.key, `license:${this.merchantId}:${keyHash.toString('hex')}`)),
        key_last4: v.key.slice(-4), activation_limit: v.activationLimit, status: v.status, expires_at: v.expiresAt,
      });
      for (const i of instances) {
        await tx.query('INSERT INTO license_key_activations (license_key_id, instance_id, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [id, i.identifier, i.name]);
      }
      return id;
    });
  }
}

const hasPaymentMethod = async (tx: PoolClient, subscriptionId: string): Promise<boolean> =>
  (await tx.query('SELECT 1 FROM subscriptions WHERE id = $1 AND vault_token IS NOT NULL', [subscriptionId])).rowCount === 1;

function latest(...dates: (Date | null)[]): Date | null {
  const ms = dates.filter((d): d is Date => d !== null).map((d) => d.getTime());
  return ms.length ? new Date(Math.max(...ms)) : null;
}

function memo<T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let p = map.get(key);
  if (!p) {
    p = make();
    map.set(key, p);
    p.catch(() => map.delete(key)); // do not cache failures
  }
  return p;
}

type TargetTable = 'products' | 'variants' | 'prices' | 'discounts' | 'subscriptions' | 'license_keys';
/** Column names are literals from this file; values are always bound. */
async function upsert(tx: PoolClient, table: TargetTable, id: string | null, row: Record<string, unknown>): Promise<string> {
  const cols = Object.keys(row);
  const values = Object.values(row).map((v) => (typeof v === 'bigint' ? v.toString() : v));
  const sql = id
    ? `UPDATE ${table} SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`
    : `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`;
  const { rows } = await tx.query<{ id: string }>(sql, id ? [id, ...values] : values);
  return rows[0]!.id;
}

// ------------------------------------------------------------------ dry run
export interface DryRunReport {
  storeId: string;
  currency: string;
  counts: Record<Phase, Record<ItemStatus, number>>;
  subscriptionRoutes: Record<Classification['route'], number>;
  routeReasons: Record<string, number>;
  issues: { type: Phase; sourceId: string; code: string; message: string; blocking: boolean }[];
}
const emptyCounts = (): Record<Phase, Record<ItemStatus, number>> =>
  Object.fromEntries(PHASES.map((p) => [p, { mapped: 0, needs_review: 0, skipped: 0, failed: 0 }])) as Record<Phase, Record<ItemStatus, number>>;

/** Runs every mapping against LS and writes nothing at all. */
export async function dryRun(
  client: LsClient, kek: KekProvider, currencies: CurrencyTable, input: { merchantId: string; storeId: string; testMode?: boolean }, now = () => new Date(),
): Promise<DryRunReport> {
  const store = storeAttrs.parse((await client.get('stores', input.storeId)).attributes);
  const seen = new Set<string>();
  const resolver: Resolver = { resolve: async (t, id) => (seen.has(`${t}/${id}`) ? `${t}/${id}` : null) };
  const reader = new SourceReader(client, { storeId: input.storeId, storeCurrency: store.currency, testMode: input.testMode ?? false, currencies },
    resolver, kek, input.merchantId, 'dry-run', now);
  const report: DryRunReport = {
    storeId: input.storeId, currency: store.currency, counts: emptyCounts(),
    subscriptionRoutes: { auto: 0, reauth: 0, hold: 0, none: 0 }, routeReasons: {}, issues: [],
  };
  for (const phase of PHASES) {
    const done = new Set<string>();
    for await (const r of client.listAll(phase, reader.filterFor(phase))) {
      if (done.has(r.id)) continue; // a page shifted while reading
      done.add(r.id);
      const o = await reader.read(phase, r);
      report.counts[phase][o.status] += 1;
      if (o.write) seen.add(`${phase}/${o.sourceId}`);
      for (const i of o.issues) report.issues.push({ type: phase, sourceId: o.sourceId, ...i });
      if (o.classification) {
        report.subscriptionRoutes[o.classification.route] += 1;
        for (const reason of o.classification.reasons) report.routeReasons[reason] = (report.routeReasons[reason] ?? 0) + 1;
      }
    }
  }
  return report;
}

// ------------------------------------------------------------------ import
export class JobBusyError extends Error {
  constructor() { super('Another worker is running this job'); this.name = 'JobBusyError'; }
}

export interface OrchestratorDeps {
  pool: Pool; client: LsClient; kek: KekProvider; workerId: string; now?: () => Date; leaseMs?: number;
}

export class MigrationOrchestrator {
  private readonly now: () => Date;
  private readonly leaseMs: number;
  constructor(private readonly deps: OrchestratorDeps) {
    this.now = deps.now ?? (() => new Date());
    this.leaseMs = deps.leaseMs ?? 5 * 60_000;
  }

  /** Runs or resumes the import. Calling it on a completed job starts a delta run. */
  async run(jobId: string): Promise<ReconciliationReport> {
    const { pool, client, kek, workerId } = this.deps;
    const claimed = await pool.query<JobRow>(
      `UPDATE migration_jobs SET lease_owner = $2, lease_expires_at = $3, error = NULL,
              run_no   = CASE WHEN status = 'completed' THEN run_no + 1 ELSE run_no END,
              run_kind = CASE WHEN status = 'completed' THEN 'delta' ELSE run_kind END,
              cursor   = CASE WHEN status = 'completed' THEN '{"phase":0,"page":1}'::jsonb ELSE cursor END,
              status = 'running'
        WHERE id = $1 AND status <> 'cancelled' AND (lease_expires_at IS NULL OR lease_expires_at <= $4 OR lease_owner = $2) RETURNING *`,
      [jobId, workerId, new Date(this.now().getTime() + this.leaseMs), this.now()]);
    const job = claimed.rows[0];
    if (!job) throw new JobBusyError();
    const resolver: Resolver = {
      resolve: async (type, sourceId) => (await pool.query<{ target_id: string | null }>(
        'SELECT target_id FROM migration_items WHERE job_id = $1 AND resource_type = $2 AND source_id = $3', [jobId, type, sourceId])).rows[0]?.target_id ?? null,
    };
    const reader = new SourceReader(client, {
      storeId: job.source_store_id, storeCurrency: job.source_currency, testMode: job.test_mode, currencies: await loadCurrencies(pool),
    }, resolver, kek, job.merchant_id, jobId, this.now);

    try {
      for (let phase = job.cursor.phase; phase < PHASES.length; phase += 1) {
        const type = PHASES[phase]!;
        for (let page = phase === job.cursor.phase ? job.cursor.page : 1; ; page += 1) {
          const res = await client.list(type, page, reader.filterFor(type));
          const outcomes: Outcome[] = [];
          for (const r of res.data) outcomes.push(await reader.read(type, r));
          const more = page < res.lastPage;
          await this.commitPage(job, outcomes, more ? { phase, page: page + 1 } : { phase: phase + 1, page: 1 });
          if (!more) break;
        }
      }
      const report = await this.reconcile(jobId);
      await pool.query(`UPDATE migration_jobs SET status = 'completed', report = $2, lease_owner = NULL, lease_expires_at = NULL WHERE id = $1 AND lease_owner = $3`,
        [jobId, JSON.stringify(report), workerId]);
      return report;
    } catch (err) {
      const message = err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 500) : 'unknown error';
      await pool.query(`UPDATE migration_jobs SET status = 'failed', error = $2, lease_owner = NULL, lease_expires_at = NULL WHERE id = $1 AND lease_owner = $3`,
        [jobId, message, workerId]).catch(() => undefined);
      throw err;
    }
  }

  private async commitPage(job: JobRow, outcomes: Outcome[], cursor: { phase: number; page: number }): Promise<void> {
    const tx = await this.deps.pool.connect();
    try {
      await tx.query('BEGIN');
      const lease = await tx.query(
        'UPDATE migration_jobs SET cursor = $2, lease_expires_at = $3 WHERE id = $1 AND lease_owner = $4',
        [job.id, JSON.stringify(cursor), new Date(this.now().getTime() + this.leaseMs), this.deps.workerId]);
      if (lease.rowCount !== 1) throw new JobBusyError(); // lost the lease: another worker continues
      for (const o of outcomes) await this.applyOutcome(tx, job, o);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      tx.release();
    }
  }

  private async applyOutcome(tx: PoolClient, job: JobRow, o: Outcome): Promise<void> {
    const prev = (await tx.query<{ target_id: string | null; checksum: string; status: ItemStatus; issues: Issue[]; resolved_at: Date | null }>(
      'SELECT target_id, checksum, status, issues, resolved_at FROM migration_items WHERE job_id = $1 AND resource_type = $2 AND source_id = $3 FOR UPDATE',
      [job.id, o.type, o.sourceId])).rows[0];
    if (prev && prev.checksum === o.checksum) {
      await tx.query('UPDATE migration_items SET last_seen_run = $4 WHERE job_id = $1 AND resource_type = $2 AND source_id = $3', [job.id, o.type, o.sourceId, job.run_no]);
      return;
    }
    let { status, issues } = o;
    let target = prev?.target_id ?? null;
    if (o.write) {
      await tx.query('SAVEPOINT item');
      try {
        target = await o.write(tx, target);
        await tx.query('RELEASE SAVEPOINT item');
      } catch (err) {
        const code = (err as { code?: string }).code ?? '';
        if (!/^2[23]/.test(code)) throw err; // only data and constraint errors belong to the item
        await tx.query('ROLLBACK TO SAVEPOINT item');
        const constraint = (err as { constraint?: string }).constraint ?? 'data';
        const conflict = code === '23505';
        status = conflict ? 'needs_review' : 'failed';
        issues = [...issues, {
          code: conflict ? 'already_exists' : 'rejected_by_database', blocking: true,
          message: constraint === 'discounts_code_uq' ? 'The merchant already has this discount code in Mochi' : `Constraint ${constraint}`,
        }];
      }
    }
    // A reviewer's decision stands as long as the reasons for the review have not changed.
    const sameIssues = prev?.resolved_at != null && checksum(prev.issues) === checksum(issues);
    if (sameIssues && target) status = 'mapped';
    await tx.query(
      `INSERT INTO migration_items (merchant_id, job_id, resource_type, source_id, target_id, checksum, status, issues, last_seen_run)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (job_id, resource_type, source_id) DO UPDATE SET target_id = EXCLUDED.target_id, checksum = EXCLUDED.checksum,
         status = EXCLUDED.status, issues = EXCLUDED.issues, last_seen_run = EXCLUDED.last_seen_run,
         resolved_at = CASE WHEN $10 THEN migration_items.resolved_at END, resolution_note = CASE WHEN $10 THEN migration_items.resolution_note END`,
      [job.merchant_id, job.id, o.type, o.sourceId, target, o.checksum, status, JSON.stringify(issues), job.run_no, sameIssues]);
    if (sameIssues && o.type === 'subscriptions' && target) await reopenResolvedSubscription(tx, target);
  }

  async reconcile(jobId: string): Promise<ReconciliationReport> {
    const { pool, client } = this.deps;
    const job = (await pool.query<JobRow>('SELECT * FROM migration_jobs WHERE id = $1', [jobId])).rows[0];
    if (!job) throw new Error('unknown job');
    const { rows } = await pool.query<{ resource_type: Phase; status: ItemStatus; n: number; gone: number }>(
      `SELECT resource_type, status, count(*) FILTER (WHERE last_seen_run = $2)::int AS n, count(*) FILTER (WHERE last_seen_run < $2)::int AS gone
         FROM migration_items WHERE job_id = $1 GROUP BY 1, 2`, [jobId, job.run_no]);
    const types: ReconciliationReport['types'] = [];
    for (const type of PHASES) {
      const mine = rows.filter((r) => r.resource_type === type);
      const by = (s: ItemStatus): number => mine.find((r) => r.status === s)?.n ?? 0;
      const seen = mine.reduce((n, r) => n + r.n, 0);
      const source = await client.count(type, type === 'variants' || type === 'prices' ? {} : { store_id: job.source_store_id });
      types.push({
        type, source, mapped: by('mapped'), needsReview: by('needs_review'), skipped: by('skipped'), failed: by('failed'),
        unaccounted: source - seen, removedInSource: mine.reduce((n, r) => n + r.gone, 0),
      });
    }
    const recurring = (await pool.query<{ currency: string; route: string; n: number; monthly: string }>(
      `SELECT p.currency, c.route, count(*)::int AS n,
              round(COALESCE(sum(s.recurring_subtotal * CASE p.interval_unit WHEN 'day' THEN 365.0/12 WHEN 'week' THEN 365.0/84 WHEN 'month' THEN 1 ELSE 1.0/12 END
                    / p.interval_count), 0))::text AS monthly
         FROM subscription_cutovers c JOIN subscriptions s ON s.id = c.subscription_id JOIN prices p ON p.id = s.price_id
        WHERE c.job_id = $1 AND c.route <> 'none' GROUP BY 1, 2 ORDER BY 1, 2`, [jobId])).rows;
    return {
      complete: types.every((t) => t.unaccounted === 0 && t.failed === 0),
      openReviews: types.reduce((n, t) => n + t.needsReview, 0),
      types,
      recurring: recurring.map((r) => ({ currency: r.currency, route: r.route, subscriptions: r.n, monthlyMinor: r.monthly })),
    };
  }
}

export interface ReconciliationReport {
  /** True when every object LS reports has an outcome and none failed. Open reviews are counted separately. */
  complete: boolean;
  openReviews: number;
  types: { type: Phase; source: number; mapped: number; needsReview: number; skipped: number; failed: number; unaccounted: number; removedInSource: number }[];
  recurring: { currency: string; route: string; subscriptions: number; monthlyMinor: string }[];
}

async function reopenResolvedSubscription(tx: PoolClient, subscriptionId: string): Promise<void> {
  await tx.query(
    `UPDATE subscription_cutovers c SET block_reason = NULL, version = version + 1,
            route = CASE WHEN s.payment_method_source = 'reauthorised' OR $2 THEN 'reauth' ELSE 'auto' END,
            state = CASE WHEN s.vault_token IS NOT NULL THEN 'ready' WHEN $2 THEN 'awaiting_reauth' ELSE 'pending' END
       FROM subscriptions s WHERE s.id = c.subscription_id AND c.subscription_id = $1 AND c.state = 'blocked' AND c.source_paid_through IS NOT NULL`,
    [subscriptionId, (await tx.query<{ r: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM migration_items WHERE target_id = $1 AND resource_type = 'subscriptions' AND resolution_note LIKE '[reauth]%') AS r`, [subscriptionId])).rows[0]!.r]);
}

/**
 * Records a reviewer's decision on a held subscription and lets it move again.
 * `recurringSubtotal` is the amount the buyer agreed to; `route` says how the payment method is obtained.
 */
export async function resolveSubscriptionReview(
  pool: Pool, itemId: string, decision: { route: 'auto' | 'reauth'; recurringSubtotal: bigint; note: string }, now = new Date(),
): Promise<void> {
  if (decision.recurringSubtotal < 0n) throw new RangeError('amount must not be negative');
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const { rows } = await tx.query<{ target_id: string }>(
      `UPDATE migration_items SET status = 'mapped', resolved_at = $2, resolution_note = $3
        WHERE id = $1 AND resource_type = 'subscriptions' AND status = 'needs_review' AND target_id IS NOT NULL RETURNING target_id`,
      [itemId, now, decision.route === 'reauth' ? `[reauth] ${decision.note}` : decision.note]);
    if (!rows[0]) throw new Error('not an open subscription review');
    await tx.query('UPDATE subscriptions SET recurring_subtotal = $2 WHERE id = $1', [rows[0].target_id, decision.recurringSubtotal.toString()]);
    await reopenResolvedSubscription(tx, rows[0].target_id);
    await tx.query('COMMIT');
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}
