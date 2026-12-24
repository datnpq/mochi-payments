/**
 * Lemon Squeezy API shapes, from docs.lemonsqueezy.com/api (read 2026-12-24).
 * Objects are "loose": unknown fields pass, because LS adds properties without a version change.
 * Fields this service depends on are validated strictly; a mismatch is an error, not a guess.
 */
import { z } from 'zod';

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'not a date-time');
const nullableDate = isoDate.nullish().transform((v) => v ?? null);
const cents = z.number().int().nonnegative();
const id = z.union([z.number().int(), z.string()]).transform(String);
/** License keys return `disabled` as 0/1; other booleans are real booleans. */
const bool = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean);
const interval = z.enum(['day', 'week', 'month', 'year']);

export const storeAttrs = z.looseObject({ name: z.string(), currency: z.string().regex(/^[A-Z]{3}$/) });

export const productAttrs = z.looseObject({
  store_id: id,
  name: z.string(),
  slug: z.string().nullish(),
  description: z.string().nullish(),
  status: z.enum(['draft', 'published']),
  large_thumb_url: z.string().nullish(),
  test_mode: bool.default(false),
});

export const variantAttrs = z.looseObject({
  product_id: id,
  name: z.string(),
  description: z.string().nullish(),
  has_license_keys: bool.default(false),
  license_activation_limit: z.number().int().nullish(),
  is_license_limit_unlimited: bool.default(false),
  license_length_value: z.number().int().nullish(),
  license_length_unit: z.enum(['days', 'months', 'years']).nullish(),
  is_license_length_unlimited: bool.default(false),
  links: z.array(z.looseObject({ title: z.string().nullish(), url: z.string() })).nullish(),
  sort: z.number().int().default(0),
  status: z.enum(['pending', 'draft', 'published']),
  test_mode: bool.default(false),
});

export const priceTier = z.looseObject({
  last_unit: z.union([z.number().int().positive(), z.literal('inf')]),
  unit_price: cents.nullish(),
  unit_price_decimal: z.string().nullish(),
  fixed_fee: cents.nullish(),
});

export const priceAttrs = z.looseObject({
  variant_id: id,
  category: z.enum(['one_time', 'subscription', 'lead_magnet', 'pwyw']),
  scheme: z.enum(['standard', 'package', 'graduated', 'volume']),
  usage_aggregation: z.enum(['sum', 'last_during_period', 'last_ever', 'max']).nullish(),
  unit_price: cents.nullish(),
  unit_price_decimal: z.string().nullish(),
  setup_fee_enabled: z.boolean().nullish(),
  setup_fee: cents.nullish(),
  package_size: z.number().int().nullish(),
  tiers: z.array(priceTier).nullish(),
  renewal_interval_unit: interval.nullish(),
  renewal_interval_quantity: z.number().int().positive().nullish(),
  trial_interval_unit: interval.nullish(),
  trial_interval_quantity: z.number().int().positive().nullish(),
  min_price: cents.nullish(),
  suggested_price: cents.nullish(),
  tax_code: z.string().nullish(),
  created_at: isoDate,
});

export const discountAttrs = z.looseObject({
  store_id: id,
  name: z.string(),
  code: z.string(),
  amount: z.number().int().positive(),
  amount_type: z.enum(['percent', 'fixed']),
  is_limited_to_products: bool,
  is_limited_redemptions: bool,
  max_redemptions: z.number().int().nonnegative().nullish(),
  starts_at: nullableDate,
  expires_at: nullableDate,
  duration: z.enum(['once', 'repeating', 'forever']),
  duration_in_months: z.number().int().nullish(),
  status: z.enum(['draft', 'published']),
  test_mode: bool.default(false),
});

export const customerAttrs = z.looseObject({
  store_id: id,
  name: z.string().nullish(),
  email: z.string(),
  /** Left open: a new marketing status must not stop an import. Only 'subscribed' grants consent. */
  status: z.string(),
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
  test_mode: bool.default(false),
});

export const subscriptionAttrs = z.looseObject({
  store_id: id,
  customer_id: id,
  order_id: id,
  order_item_id: id,
  product_id: id,
  variant_id: id,
  user_email: z.string(),
  status: z.enum(['on_trial', 'active', 'paused', 'past_due', 'unpaid', 'cancelled', 'expired']),
  card_brand: z.string().nullish(),
  card_last_four: z.string().nullish(),
  /** Added June 2025. Documented values: stripe, paypal. */
  payment_processor: z.string().nullish(),
  pause: z.looseObject({ mode: z.enum(['void', 'free']), resumes_at: nullableDate }).nullish(),
  cancelled: z.boolean(),
  trial_ends_at: nullableDate,
  billing_anchor: z.number().int().nullish(),
  first_subscription_item: z
    .looseObject({ id, price_id: id, quantity: z.number().int().nonnegative(), is_usage_based: z.boolean().optional() })
    .nullish(),
  renews_at: nullableDate,
  ends_at: nullableDate,
  created_at: isoDate,
  updated_at: isoDate,
  test_mode: bool.default(false),
});

export const subscriptionInvoiceAttrs = z.looseObject({
  subscription_id: id,
  billing_reason: z.enum(['initial', 'renewal', 'updated']),
  status: z.enum(['pending', 'paid', 'void', 'refunded', 'partial_refund']),
  currency: z.string(),
  subtotal: cents,
  discount_total: cents,
  tax: cents,
  tax_inclusive: z.boolean().default(false),
  total: cents,
  created_at: isoDate,
});

export const discountRedemptionAttrs = z.looseObject({ discount_id: id, order_id: id, amount: cents });

export const licenseKeyAttrs = z.looseObject({
  store_id: id,
  customer_id: id,
  order_item_id: id,
  product_id: id,
  key: z.string().min(1),
  activation_limit: z.number().int().nullish(),
  instances_count: z.number().int().nonnegative().default(0),
  disabled: bool,
  status: z.enum(['inactive', 'active', 'expired', 'disabled']),
  expires_at: nullableDate,
});

export const licenseInstanceAttrs = z.looseObject({
  license_key_id: id,
  identifier: z.string(),
  name: z.string().nullish(),
});

export type StoreAttrs = z.output<typeof storeAttrs>;
export type ProductAttrs = z.output<typeof productAttrs>;
export type VariantAttrs = z.output<typeof variantAttrs>;
export type PriceAttrs = z.output<typeof priceAttrs>;
export type DiscountAttrs = z.output<typeof discountAttrs>;
export type CustomerAttrs = z.output<typeof customerAttrs>;
export type SubscriptionAttrs = z.output<typeof subscriptionAttrs>;
export type SubscriptionInvoiceAttrs = z.output<typeof subscriptionInvoiceAttrs>;
export type LicenseKeyAttrs = z.output<typeof licenseKeyAttrs>;

const identifier = z.looseObject({ type: z.string(), id });
export const resource = z.looseObject({
  type: z.string(),
  id,
  attributes: z.record(z.string(), z.unknown()),
  relationships: z.record(z.string(), z.looseObject({ data: z.union([identifier, z.array(identifier), z.null()]).optional() })).optional(),
});
export type LsResource = z.output<typeof resource>;

export const singleDoc = z.looseObject({ data: resource });
export const listDoc = z.looseObject({
  data: z.array(resource),
  meta: z.looseObject({
    page: z.looseObject({ currentPage: z.number().int(), lastPage: z.number().int(), total: z.number().int().nonnegative() }),
  }),
});

export type LsListType =
  | 'stores' | 'products' | 'variants' | 'prices' | 'discounts' | 'discount-redemptions' | 'customers'
  | 'subscriptions' | 'subscription-invoices' | 'license-keys' | 'license-key-instances';
