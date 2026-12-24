/**
 * Pure mapping from Lemon Squeezy attributes to Mochi rows. No I/O.
 * Rule: nothing is dropped silently. A value that cannot be carried over exactly becomes an issue;
 * a blocking issue puts the item in the review queue.
 */
import { createHash } from 'node:crypto';
import type {
  CustomerAttrs, DiscountAttrs, LicenseKeyAttrs, PriceAttrs, ProductAttrs, SubscriptionAttrs, SubscriptionInvoiceAttrs, VariantAttrs,
} from './ls-types.ts';

export interface Issue {
  code: string;
  message: string;
  blocking: boolean;
}
export interface Mapped<T> {
  /** Null when no safe target row can be written at all. */
  value: T | null;
  issues: Issue[];
}
const block = (code: string, message: string): Issue => ({ code, message, blocking: true });
const note = (code: string, message: string): Issue => ({ code, message, blocking: false });

/** Stable digest of a mapped value: signed URLs and display strings never enter it. */
export function checksum(mapped: unknown): string {
  return createHash('sha256').update(canonical(mapped)).digest('hex');
}
function canonical(v: unknown): string {
  if (typeof v === 'bigint') return `"${v}n"`;
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

// ------------------------------------------------------------------ products and variants
export interface ProductRow {
  name: string; slug: string | null; descriptionHtml: string | null; imageUrl: string | null; status: 'draft' | 'published';
}
export function mapProduct(a: ProductAttrs): Mapped<ProductRow> {
  if (a.name.trim() === '' || a.name.length > 500) {
    return { value: null, issues: [block('invalid_name', 'Product name is empty or longer than 500 characters')] };
  }
  return {
    value: {
      name: a.name, slug: a.slug ?? null, descriptionHtml: a.description ?? null,
      imageUrl: a.large_thumb_url ?? null, status: a.status,
    },
    issues: [],
  };
}

export interface VariantRow {
  name: string; descriptionHtml: string | null; status: 'draft' | 'published'; isDefault: boolean; sort: number;
  hasLicenseKeys: boolean; activationLimit: number | null;
  licenseLength: { value: number; unit: 'days' | 'months' | 'years' } | null;
  links: { title: string; url: string }[];
}
/** `siblings`: number of variants on the product. LS marks a sole ("default") variant as pending. */
export function mapVariant(a: VariantAttrs, siblings: number): Mapped<VariantRow> {
  const issues: Issue[] = [];
  const isDefault = a.status === 'pending' && siblings === 1;
  let activationLimit: number | null = null;
  let licenseLength: VariantRow['licenseLength'] = null;
  if (a.has_license_keys) {
    if (!a.is_license_limit_unlimited) {
      if (a.license_activation_limit != null && a.license_activation_limit > 0) activationLimit = a.license_activation_limit;
      else issues.push(block('license_limit_missing', 'License keys are limited but no activation limit is set'));
    }
    if (!a.is_license_length_unlimited) {
      if (a.license_length_value != null && a.license_length_value > 0 && a.license_length_unit) {
        licenseLength = { value: a.license_length_value, unit: a.license_length_unit };
      } else issues.push(block('license_length_missing', 'License keys expire but no length is set'));
    }
    issues.push(note('license_validation_endpoint', 'The app must call the Mochi license API instead of the LS license API'));
  }
  return {
    value: {
      name: a.name, descriptionHtml: a.description ?? null,
      status: a.status === 'published' || isDefault ? 'published' : 'draft',
      isDefault, sort: a.sort, hasLicenseKeys: a.has_license_keys, activationLimit, licenseLength,
      links: (a.links ?? []).map((l) => ({ title: l.title ?? '', url: l.url })),
    },
    issues,
  };
}

// ------------------------------------------------------------------ prices
export interface Tier { lastUnit: number | null; unitAmount: bigint | null; unitAmountDecimal: string | null; fixedFee: bigint }
export interface PriceRow {
  category: PriceAttrs['category']; scheme: PriceAttrs['scheme']; currency: string;
  unitAmount: bigint | null; unitAmountDecimal: string | null; packageSize: number; tiers: Tier[] | null;
  usageAggregation: 'sum' | 'last_during_period' | 'last_ever' | 'max' | null;
  interval: { unit: IntervalUnit; count: number } | null;
  trial: { unit: IntervalUnit; count: number } | null;
  setupFee: bigint | null; minAmount: bigint | null; suggestedAmount: bigint | null; taxCode: string | null; createdAt: Date;
}
export type IntervalUnit = 'day' | 'week' | 'month' | 'year';

/** Currencies Mochi can price in, with their ISO 4217 exponents (currencies table). */
export type CurrencyTable = ReadonlyMap<string, number>;

/**
 * LS documents every amount "in cents" and does not say how zero-decimal currencies are scaled.
 * Guessing would be a hundredfold error for a VND, JPY or KRW store, so those go to review.
 */
export function currencyIssue(currency: string, table: CurrencyTable): Issue | null {
  const exponent = table.get(currency);
  if (exponent === undefined) return block('currency_not_supported', `Mochi does not price in ${currency} yet`);
  if (exponent !== 2) {
    return block('currency_scale_unverified', `${currency} has ${exponent} decimals and LS reports amounts in cents: confirm the scale against a real invoice`);
  }
  return null;
}

const isDecimal = (s: string): boolean => /^\d{1,18}(\.\d{1,12})?$/.test(s);

export function mapPrice(a: PriceAttrs, storeCurrency: string, table: CurrencyTable): Mapped<PriceRow> {
  const issues: Issue[] = [];
  const fail = (code: string, message: string): Mapped<PriceRow> => ({ value: null, issues: [...issues, block(code, message)] });
  const ci = currencyIssue(storeCurrency, table);
  if (ci) return { value: null, issues: [ci] };
  if (storeCurrency !== 'USD') {
    issues.push(note('presentment_currency_changes', `LS displays ${storeCurrency} but charges the USD equivalent; buyers will now be charged in ${storeCurrency}`));
  }
  const metered = a.usage_aggregation != null;
  let unitAmount: bigint | null = null;
  let unitAmountDecimal: string | null = null;
  let tiers: Tier[] | null = null;

  if (a.scheme === 'graduated' || a.scheme === 'volume') {
    if (!a.tiers?.length) return fail('tiers_missing', `${a.scheme} price has no tiers`);
    tiers = [];
    let previous = 0;
    for (const [i, t] of a.tiers.entries()) {
      const last = i === a.tiers.length - 1;
      if ((t.last_unit === 'inf') !== last) return fail('tiers_not_contiguous', 'Only the final tier may be unbounded, and it must be');
      if (t.last_unit !== 'inf') {
        if (t.last_unit <= previous) return fail('tiers_not_contiguous', 'Tier limits do not increase');
        previous = t.last_unit;
      }
      const decimal = t.unit_price_decimal ?? null;
      if (decimal !== null && !isDecimal(decimal)) return fail('invalid_decimal_price', `Tier price "${decimal}" is not a plain decimal`);
      if (decimal === null && t.unit_price == null) return fail('price_missing', 'A tier has no unit price');
      tiers.push({
        lastUnit: t.last_unit === 'inf' ? null : t.last_unit,
        unitAmount: decimal === null ? BigInt(t.unit_price!) : null,
        unitAmountDecimal: decimal,
        fixedFee: BigInt(t.fixed_fee ?? 0),
      });
    }
  } else if (metered) {
    if (a.unit_price_decimal == null || !isDecimal(a.unit_price_decimal)) return fail('price_missing', 'Usage-based price has no valid decimal unit price');
    unitAmountDecimal = a.unit_price_decimal;
  } else {
    const fallback = a.category === 'lead_magnet' ? 0 : a.category === 'pwyw' ? (a.suggested_price ?? a.min_price) : null;
    const amount = a.unit_price ?? fallback;
    if (amount == null) return fail('price_missing', 'Price has no unit price');
    unitAmount = BigInt(amount);
  }
  const packageSize = a.package_size ?? 1;
  if (a.scheme === 'package' && packageSize < 1) return fail('package_size_invalid', 'Package pricing needs a package size of at least 1');

  let interval: PriceRow['interval'] = null;
  let trial: PriceRow['trial'] = null;
  if (a.category === 'subscription') {
    if (!a.renewal_interval_unit || !a.renewal_interval_quantity) return fail('interval_missing', 'Subscription price has no renewal interval');
    interval = { unit: a.renewal_interval_unit, count: a.renewal_interval_quantity };
    if (a.trial_interval_unit && a.trial_interval_quantity) trial = { unit: a.trial_interval_unit, count: a.trial_interval_quantity };
  }
  if (a.category === 'pwyw' && a.min_price == null) return fail('minimum_missing', 'Pay-what-you-want price has no minimum');
  const setupFee = a.category === 'subscription' && a.setup_fee_enabled ? BigInt(a.setup_fee ?? 0) : null;
  if (setupFee !== null) issues.push(note('setup_fee_new_sales_only', 'Setup fee applies to new sales; migrated subscribers are never charged it again'));
  if (metered) issues.push(note('usage_reporting', 'The app must report usage to Mochi instead of LS'));

  return {
    value: {
      category: a.category, scheme: a.scheme, currency: storeCurrency, unitAmount, unitAmountDecimal,
      packageSize: a.scheme === 'package' ? packageSize : 1, tiers, usageAggregation: a.usage_aggregation ?? null, interval, trial, setupFee,
      minAmount: a.category === 'pwyw' ? BigInt(a.min_price!) : null,
      suggestedAmount: a.category === 'pwyw' && a.suggested_price != null ? BigInt(a.suggested_price) : null,
      taxCode: a.tax_code ?? null, createdAt: new Date(a.created_at),
    },
    issues,
  };
}

const DEC_SCALE = 10n ** 12n;
function toScaled(units: bigint | null, decimal: string | null): bigint {
  if (decimal === null) return (units ?? 0n) * DEC_SCALE;
  const [whole = '0', frac = ''] = decimal.split('.');
  return BigInt(whole) * DEC_SCALE + BigInt(frac.padEnd(12, '0'));
}

/** Recurring subtotal before tax and discounts, in minor units, rounded half up. */
export function recurringSubtotal(p: Pick<PriceRow, 'scheme' | 'unitAmount' | 'unitAmountDecimal' | 'packageSize' | 'tiers'>, quantity: number): bigint {
  if (!Number.isInteger(quantity) || quantity < 0) throw new RangeError('quantity must be a non-negative integer');
  const q = BigInt(quantity);
  if (q === 0n) return 0n;
  let scaled = 0n;
  if (p.scheme === 'standard' || p.scheme === 'package') {
    const size = BigInt(p.packageSize);
    scaled = ((q + size - 1n) / size) * toScaled(p.unitAmount, p.unitAmountDecimal);
  } else {
    let from = 0n;
    for (const t of p.tiers ?? []) {
      const to = t.lastUnit === null ? null : BigInt(t.lastUnit);
      const inTier = to === null || q <= to;
      if (p.scheme === 'volume') {
        if (inTier) { scaled = q * toScaled(t.unitAmount, t.unitAmountDecimal) + t.fixedFee * DEC_SCALE; break; }
      } else {
        const units = (inTier ? q : to!) - from;
        scaled += units * toScaled(t.unitAmount, t.unitAmountDecimal) + t.fixedFee * DEC_SCALE;
        if (inTier) break;
        from = to!;
      }
    }
  }
  return (scaled + DEC_SCALE / 2n) / DEC_SCALE;
}

// ------------------------------------------------------------------ discounts
export interface DiscountRow {
  name: string; code: string; amountType: 'percent' | 'fixed'; percentBps: number | null; amount: bigint | null; currency: string | null;
  duration: 'once' | 'repeating' | 'forever'; durationMonths: number | null; startsAt: Date | null; expiresAt: Date | null;
  maxRedemptions: number | null; priorRedemptions: number; restricted: boolean; status: 'draft' | 'published' | 'archived';
}
const date = (s: string | null): Date | null => (s === null ? null : new Date(s));

export function mapDiscount(a: DiscountAttrs, storeCurrency: string, table: CurrencyTable, priorRedemptions: number, now: Date): Mapped<DiscountRow> {
  const issues: Issue[] = [];
  const fail = (code: string, message: string): Mapped<DiscountRow> => ({ value: null, issues: [...issues, block(code, message)] });
  if (a.code.length < 3 || a.code.length > 256) return fail('invalid_code', 'Code must be 3 to 256 characters');
  if (a.amount_type === 'percent' && a.amount > 100) return fail('invalid_percent', `Percentage is ${a.amount}`);
  if (a.amount_type === 'fixed') {
    const ci = currencyIssue(storeCurrency, table);
    if (ci) return { value: null, issues: [ci] };
  }
  if (a.duration === 'repeating' && !(a.duration_in_months && a.duration_in_months > 0)) return fail('duration_missing', 'Repeating discount has no number of months');
  if (a.is_limited_redemptions && a.max_redemptions == null) return fail('redemption_limit_missing', 'Redemptions are limited but no limit is set');
  const startsAt = date(a.starts_at);
  const expiresAt = date(a.expires_at);
  if (startsAt && expiresAt && startsAt >= expiresAt) return fail('invalid_dates', 'Discount expires before it starts');
  const expired = expiresAt !== null && expiresAt <= now;
  if (expired) issues.push(note('already_expired', 'Imported as archived because it has expired'));
  return {
    value: {
      name: a.name, code: a.code, amountType: a.amount_type,
      percentBps: a.amount_type === 'percent' ? a.amount * 100 : null,
      amount: a.amount_type === 'fixed' ? BigInt(a.amount) : null,
      currency: a.amount_type === 'fixed' ? storeCurrency : null,
      duration: a.duration, durationMonths: a.duration === 'repeating' ? a.duration_in_months! : null,
      startsAt, expiresAt, maxRedemptions: a.is_limited_redemptions ? a.max_redemptions! : null,
      priorRedemptions, restricted: a.is_limited_to_products, status: expired ? 'archived' : a.status,
    },
    issues,
  };
}

export function applyDiscount(subtotal: bigint, d: Pick<DiscountRow, 'percentBps' | 'amount'>): bigint {
  const off = d.percentBps !== null ? (subtotal * BigInt(d.percentBps) + 5000n) / 10_000n : (d.amount ?? 0n);
  return off >= subtotal ? 0n : subtotal - off;
}

// ------------------------------------------------------------------ customers
export type Consent = 'subscribed' | 'unsubscribed' | 'none';
export interface CustomerRow {
  email: string; name: string | null; city: string | null; region: string | null; country: string | null;
  consent: Consent; undeliverable: boolean;
}
export const normaliseEmail = (e: string): string => e.trim().toLowerCase();

/** Only an explicit "subscribed" in LS carries marketing consent over. Everything else does not. */
export function mapConsent(status: string): Consent {
  if (status === 'subscribed') return 'subscribed';
  if (status === 'unsubscribed' || status === 'archived') return 'unsubscribed';
  return 'none'; // requires_verification, invalid_email, bounced, anything new
}
/** Two source records with one email: an objection on either one wins. */
export function mergeConsent(a: Consent, b: Consent): Consent {
  if (a === 'unsubscribed' || b === 'unsubscribed') return 'unsubscribed';
  if (a === 'none' || b === 'none') return 'none';
  return 'subscribed';
}

export function mapCustomer(a: CustomerAttrs): Mapped<CustomerRow> {
  const email = normaliseEmail(a.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { value: null, issues: [block('invalid_email', 'Customer has no usable email address')] };
  const issues: Issue[] = [];
  const undeliverable = a.status === 'invalid_email' || a.status === 'bounced';
  if (undeliverable) issues.push(block('email_undeliverable', `LS marks this address as ${a.status}; the buyer cannot be notified`));
  const country = a.country && /^[A-Za-z]{2}$/.test(a.country) ? a.country.toUpperCase() : null;
  if (!country) issues.push(note('country_missing', 'No country: tax location must be collected before the first charge'));
  return {
    value: { email, name: a.name?.trim() || null, city: a.city || null, region: a.region || null, country, consent: mapConsent(a.status), undeliverable },
    issues,
  };
}

// ------------------------------------------------------------------ subscriptions
export interface SubscriptionRow {
  quantity: number; status: 'imported' | 'cancelled' | 'expired'; accessUntil: Date | null; currentPeriodEnd: Date | null;
  billingAnchorDay: number | null; trialEndsAt: Date | null; pauseMode: 'void' | 'free' | null; pauseResumesAt: Date | null;
  recurringSubtotal: bigint | null; taxInclusive: boolean | null;
}
export interface SubscriptionContext {
  price: PriceRow;
  latestInvoice: SubscriptionInvoiceAttrs | null;
  /** Discounts redeemed on the original order, already mapped; null if one could not be resolved. */
  discounts: DiscountRow[] | null;
}

export function mapSubscription(a: SubscriptionAttrs, ctx: SubscriptionContext): Mapped<SubscriptionRow> {
  const issues: Issue[] = [];
  const live = a.status !== 'cancelled' && a.status !== 'expired';
  const metered = ctx.price.usageAggregation !== null;
  const quantity = a.first_subscription_item?.quantity ?? 1;
  let subtotal: bigint | null = metered ? null : recurringSubtotal(ctx.price, quantity);

  if (live && !metered && subtotal !== null) {
    const list = subtotal;
    for (const d of ctx.discounts ?? []) {
      if (d.duration === 'forever') subtotal = applyDiscount(subtotal, d);
      if (d.duration === 'repeating') issues.push(block('repeating_discount', `Code ${d.code} runs for ${d.durationMonths} months: confirm how many remain`));
    }
    if (ctx.discounts === null) issues.push(block('discount_unresolved', 'A discount on this subscription could not be matched'));
    const inv = ctx.latestInvoice;
    if (inv) {
      if (inv.currency !== ctx.price.currency) issues.push(block('currency_mismatch', `Last invoice is in ${inv.currency}, the price is in ${ctx.price.currency}`));
      else if (BigInt(inv.subtotal) !== list) {
        // Custom checkout prices do not appear on the price object; only the invoice shows them.
        issues.push(block('price_mismatch', `Catalogue price gives ${list}, the last invoice subtotal was ${inv.subtotal}`));
      } else if (inv.billing_reason === 'renewal' && list - BigInt(inv.discount_total) !== subtotal) {
        issues.push(block('discount_mismatch', `Last renewal was discounted by ${inv.discount_total}, which does not match the known discounts`));
      }
    } else if (a.status === 'active') {
      issues.push(block('no_paid_invoice', 'Active subscription without a paid invoice to check the price against'));
    }
  }
  return {
    value: {
      quantity,
      status: a.status === 'cancelled' ? 'cancelled' : a.status === 'expired' ? 'expired' : 'imported',
      accessUntil: date(a.ends_at ?? a.renews_at), currentPeriodEnd: date(a.renews_at),
      billingAnchorDay: a.billing_anchor && a.billing_anchor >= 1 && a.billing_anchor <= 31 ? a.billing_anchor : null,
      trialEndsAt: date(a.trial_ends_at), pauseMode: a.pause?.mode ?? null, pauseResumesAt: a.pause ? a.pause.resumes_at === null ? null : new Date(a.pause.resumes_at) : null,
      recurringSubtotal: subtotal, taxInclusive: ctx.latestInvoice?.tax_inclusive ?? null,
    },
    issues,
  };
}

// ------------------------------------------------------------------ license keys
export interface LicenseKeyRow {
  key: string; activationLimit: number | null; status: 'inactive' | 'active' | 'expired' | 'disabled'; expiresAt: Date | null;
}
export function mapLicenseKey(a: LicenseKeyAttrs): Mapped<LicenseKeyRow> {
  const issues: Issue[] = [];
  const limit = a.activation_limit != null && a.activation_limit > 0 ? a.activation_limit : null; // LS: null or 0 = unlimited
  if (limit !== null && a.instances_count > limit) issues.push(note('over_activated', `${a.instances_count} activations against a limit of ${limit}`));
  return { value: { key: a.key, activationLimit: limit, status: a.disabled ? 'disabled' : a.status, expiresAt: date(a.expires_at) }, issues };
}
