-- Catalogue, customers, subscriptions and the Lemon Squeezy migration engine.
-- Depends on 0001_core_ledger.sql for merchants(id uuid).
-- Runs in one database transaction (src/db/migrate.ts).
-- Money: bigint minor units. Percentages: integer basis points. Card data: vault token references only.

-- ---------------------------------------------------------------- catalogue
CREATE TABLE products (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants(id),
  name          text NOT NULL CHECK (length(name) BETWEEN 1 AND 500),
  slug          text,
  description_html text,                       -- untrusted HTML: sanitise on render
  image_url     text,
  status        text NOT NULL CHECK (status IN ('draft','published','archived')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id)
);

CREATE TABLE variants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  product_id    uuid NOT NULL,
  name          text NOT NULL,
  description_html text,
  status        text NOT NULL CHECK (status IN ('draft','published','archived')),
  is_default    boolean NOT NULL DEFAULT false,
  sort          integer NOT NULL DEFAULT 0,
  has_license_keys boolean NOT NULL DEFAULT false,
  license_activation_limit integer CHECK (license_activation_limit > 0),   -- NULL = unlimited
  license_length_value integer CHECK (license_length_value > 0),           -- NULL = never expires
  license_length_unit text CHECK (license_length_unit IN ('days','months','years')),
  links         jsonb NOT NULL DEFAULT '[]',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  FOREIGN KEY (merchant_id, product_id) REFERENCES products (merchant_id, id),
  CHECK ((license_length_value IS NULL) = (license_length_unit IS NULL))
);
CREATE INDEX variants_product_idx ON variants (merchant_id, product_id);

CREATE TABLE prices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  variant_id    uuid NOT NULL,
  category      text NOT NULL CHECK (category IN ('one_time','subscription','lead_magnet','pwyw')),
  scheme        text NOT NULL CHECK (scheme IN ('standard','package','graduated','volume')),
  currency      char(3) NOT NULL REFERENCES currencies(code),
  unit_amount   bigint CHECK (unit_amount >= 0),
  unit_amount_decimal numeric(30,12) CHECK (unit_amount_decimal >= 0),     -- metered: fractions of a minor unit
  package_size  integer NOT NULL DEFAULT 1 CHECK (package_size >= 1),
  tiers         jsonb,
  usage_aggregation text CHECK (usage_aggregation IN ('sum','last_during_period','last_ever','max')),
  interval_unit text CHECK (interval_unit IN ('day','week','month','year')),
  interval_count integer CHECK (interval_count >= 1),
  trial_unit    text CHECK (trial_unit IN ('day','week','month','year')),
  trial_count   integer CHECK (trial_count >= 1),
  setup_fee     bigint CHECK (setup_fee >= 0),
  min_amount    bigint CHECK (min_amount >= 0),
  suggested_amount bigint CHECK (suggested_amount >= 0),
  tax_code      text,
  active        boolean NOT NULL DEFAULT true, -- false: historic price kept for grandfathered subscribers
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  FOREIGN KEY (merchant_id, variant_id) REFERENCES variants (merchant_id, id),
  CHECK ((category = 'subscription') = (interval_unit IS NOT NULL)),
  CHECK ((interval_unit IS NULL) = (interval_count IS NULL)),
  CHECK ((trial_unit IS NULL) = (trial_count IS NULL)),
  CHECK (trial_unit IS NULL OR category = 'subscription'),
  CHECK ((scheme IN ('graduated','volume')) = (tiers IS NOT NULL)),
  CHECK (scheme IN ('graduated','volume') OR num_nonnulls(unit_amount, unit_amount_decimal) = 1),
  CHECK (category <> 'pwyw' OR min_amount IS NOT NULL)
);
CREATE INDEX prices_variant_idx ON prices (merchant_id, variant_id);

CREATE TABLE discounts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants(id),
  name          text NOT NULL,
  code          text NOT NULL CHECK (length(code) BETWEEN 3 AND 256),
  amount_type   text NOT NULL CHECK (amount_type IN ('percent','fixed')),
  percent_bps   integer CHECK (percent_bps BETWEEN 1 AND 10000),
  amount        bigint CHECK (amount > 0),
  currency      char(3) REFERENCES currencies(code),
  duration      text NOT NULL CHECK (duration IN ('once','repeating','forever')),
  duration_months integer CHECK (duration_months >= 1),
  starts_at     timestamptz,
  expires_at    timestamptz,
  max_redemptions integer CHECK (max_redemptions >= 0),                    -- NULL = unlimited
  prior_redemptions integer NOT NULL DEFAULT 0 CHECK (prior_redemptions >= 0), -- used on the source platform
  restricted_to_variants boolean NOT NULL DEFAULT false,
  status        text NOT NULL CHECK (status IN ('draft','published','archived')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  CHECK (CASE amount_type WHEN 'percent' THEN percent_bps IS NOT NULL AND amount IS NULL
                          ELSE amount IS NOT NULL AND currency IS NOT NULL AND percent_bps IS NULL END),
  CHECK ((duration = 'repeating') = (duration_months IS NOT NULL)),
  CHECK (starts_at IS NULL OR expires_at IS NULL OR starts_at < expires_at)
);
CREATE UNIQUE INDEX discounts_code_uq ON discounts (merchant_id, upper(code));

CREATE TABLE discount_variants (
  merchant_id uuid NOT NULL,
  discount_id uuid NOT NULL,
  variant_id  uuid NOT NULL,
  PRIMARY KEY (discount_id, variant_id),
  FOREIGN KEY (merchant_id, discount_id) REFERENCES discounts (merchant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (merchant_id, variant_id) REFERENCES variants (merchant_id, id)
);

-- ---------------------------------------------------------------- customers
CREATE TABLE customers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants(id),
  email         text NOT NULL CHECK (position('@' in email) > 1),
  name          text,
  city          text,
  region        text,
  country       char(2) CHECK (country ~ '^[A-Z]{2}$'),
  time_zone     text,
  -- 'subscribed' is only ever copied from a source that says so; never inferred.
  marketing_consent text NOT NULL DEFAULT 'none' CHECK (marketing_consent IN ('subscribed','unsubscribed','none')),
  marketing_consent_source text,
  marketing_consent_recorded_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  CHECK (marketing_consent <> 'subscribed' OR marketing_consent_source IS NOT NULL)
);
CREATE UNIQUE INDEX customers_email_uq ON customers (merchant_id, lower(email));

-- ---------------------------------------------------------------- subscriptions
CREATE TABLE subscriptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  customer_id   uuid NOT NULL,
  variant_id    uuid NOT NULL,
  price_id      uuid NOT NULL,
  quantity      integer NOT NULL CHECK (quantity >= 0),
  -- imported: known here, still billed by the source platform.
  status        text NOT NULL CHECK (status IN
                 ('imported','trialing','active','paused','past_due','cancelled','expired')),
  access_until  timestamptz,                    -- entitlement end; extended before the source is cancelled
  current_period_end timestamptz,
  billing_anchor_day integer CHECK (billing_anchor_day BETWEEN 1 AND 31),
  trial_ends_at timestamptz,
  pause_mode    text CHECK (pause_mode IN ('void','free')),
  pause_resumes_at timestamptz,
  recurring_subtotal bigint CHECK (recurring_subtotal >= 0),   -- before tax, after recurring discount
  tax_inclusive boolean,
  -- The recurring billing engine may only pick up rows with billing_enabled = true.
  billing_enabled boolean NOT NULL DEFAULT false,
  next_charge_at timestamptz,
  vault_token   text CHECK (vault_token !~ '^[0-9 -]{12,23}$'),
  network_transaction_id text,
  payment_method_source text CHECK (payment_method_source IN ('imported_card','reauthorised')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  FOREIGN KEY (merchant_id, customer_id) REFERENCES customers (merchant_id, id),
  FOREIGN KEY (merchant_id, variant_id) REFERENCES variants (merchant_id, id),
  FOREIGN KEY (merchant_id, price_id) REFERENCES prices (merchant_id, id),
  CHECK (NOT billing_enabled OR (vault_token IS NOT NULL AND next_charge_at IS NOT NULL))
);
CREATE INDEX subscriptions_customer_idx ON subscriptions (merchant_id, customer_id);
CREATE INDEX subscriptions_due_idx ON subscriptions (next_charge_at) WHERE billing_enabled;

-- ---------------------------------------------------------------- licence keys
CREATE TABLE license_keys (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  customer_id   uuid NOT NULL,
  product_id    uuid NOT NULL,
  subscription_id uuid,
  key_hash      bytea NOT NULL CHECK (octet_length(key_hash) = 32),        -- sha256(key), for validation
  key_ciphertext jsonb NOT NULL,                                           -- AES-256-GCM envelope
  key_last4     text NOT NULL CHECK (length(key_last4) <= 4),
  activation_limit integer CHECK (activation_limit > 0),                   -- NULL = unlimited
  status        text NOT NULL CHECK (status IN ('inactive','active','expired','disabled')),
  expires_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  UNIQUE (merchant_id, key_hash),
  FOREIGN KEY (merchant_id, customer_id) REFERENCES customers (merchant_id, id),
  FOREIGN KEY (merchant_id, product_id) REFERENCES products (merchant_id, id),
  FOREIGN KEY (merchant_id, subscription_id) REFERENCES subscriptions (merchant_id, id)
);
CREATE TABLE license_key_activations (
  license_key_id uuid NOT NULL REFERENCES license_keys(id) ON DELETE CASCADE,
  instance_id   text NOT NULL,                                             -- source identifier, so installs keep working
  name          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (license_key_id, instance_id)
);

-- ---------------------------------------------------------------- migration jobs
CREATE TABLE migration_jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants(id),
  source        text NOT NULL DEFAULT 'lemonsqueezy' CHECK (source = 'lemonsqueezy'),
  source_store_id text NOT NULL,
  source_currency char(3),
  test_mode     boolean NOT NULL DEFAULT false,
  run_kind      text NOT NULL DEFAULT 'full' CHECK (run_kind IN ('full','delta')),
  run_no        integer NOT NULL DEFAULT 1,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','cancelled')),
  cursor        jsonb NOT NULL DEFAULT '{"phase":0,"page":1}',
  released_cohort integer NOT NULL DEFAULT 0,    -- cutovers start only for cohorts up to this number
  lease_owner   text,
  lease_expires_at timestamptz,
  report        jsonb,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  UNIQUE (merchant_id, source, source_store_id, test_mode)
);

CREATE TABLE migration_credentials (
  job_id        uuid NOT NULL REFERENCES migration_jobs(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('api_key','webhook_secret')),
  envelope      jsonb NOT NULL,
  purge_after   timestamptz NOT NULL,           -- hard deletion date even if nobody finishes the job
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, kind)
);

CREATE TABLE migration_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  job_id        uuid NOT NULL,
  resource_type text NOT NULL CHECK (resource_type IN
                 ('products','variants','prices','discounts','customers','subscriptions','license-keys')),
  source_id     text NOT NULL,
  target_id     uuid,
  checksum      text NOT NULL,
  status        text NOT NULL CHECK (status IN ('mapped','needs_review','skipped','failed')),
  issues        jsonb NOT NULL DEFAULT '[]',
  resolved_at   timestamptz,
  resolution_note text,
  last_seen_run integer NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (merchant_id, job_id) REFERENCES migration_jobs (merchant_id, id),
  UNIQUE (job_id, resource_type, source_id),
  CHECK (status <> 'mapped' OR target_id IS NOT NULL)
);
CREATE INDEX migration_items_review_idx ON migration_items (job_id, resource_type) WHERE status IN ('needs_review','failed');

-- ---------------------------------------------------------------- vault references (never PANs)
CREATE TABLE card_import_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  job_id        uuid NOT NULL,
  vault_provider text NOT NULL,
  file_sha256   bytea NOT NULL CHECK (octet_length(file_sha256) = 32),
  export_ready_at timestamptz NOT NULL,
  export_expires_at timestamptz NOT NULL,
  row_count     integer NOT NULL,
  report        jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, file_sha256),
  FOREIGN KEY (merchant_id, job_id) REFERENCES migration_jobs (merchant_id, id)
);
CREATE TABLE imported_cards (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      uuid NOT NULL REFERENCES card_import_batches(id),
  job_id        uuid NOT NULL REFERENCES migration_jobs(id),
  source_customer_ref text NOT NULL,            -- processor customer id from the export (cus_...)
  email         text NOT NULL,
  vault_token   text NOT NULL CHECK (vault_token !~ '^[0-9 -]{12,23}$'),
  brand         text NOT NULL,
  last4         text NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
  exp_month     integer NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
  exp_year      integer NOT NULL CHECK (exp_year BETWEEN 2000 AND 2100),
  issuer_country char(2),
  wallet        text CHECK (wallet IN ('apple_pay','google_pay','link')),
  network_transaction_id text,
  UNIQUE (job_id, vault_token)
);
CREATE INDEX imported_cards_match_idx ON imported_cards (job_id, lower(email), last4);

-- ---------------------------------------------------------------- cutover
CREATE TABLE subscription_cutovers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL,
  job_id        uuid NOT NULL,
  subscription_id uuid NOT NULL UNIQUE,
  source_subscription_id text NOT NULL,
  route         text NOT NULL CHECK (route IN ('auto','reauth','hold','none')),
  route_reasons jsonb NOT NULL DEFAULT '[]',
  state         text NOT NULL DEFAULT 'pending' CHECK (state IN
                 ('pending','awaiting_reauth','ready','cancelling_source','armed','charging',
                  'completed','payment_failed','refund_required',
                  'rolled_back','buyer_cancelled','opted_out','lapsed','blocked','not_applicable')),
  block_reason  text,
  cohort        integer,
  source_card_brand text,
  source_card_last4 text CHECK (source_card_last4 ~ '^[0-9]{4}$'),
  source_paid_through timestamptz,              -- Mochi never charges before this instant
  notice_sent_at timestamptz,
  source_cancel_sent_at timestamptz,
  source_cancel_confirmed_at timestamptz,
  source_checked_at timestamptz,
  not_before    timestamptz,                    -- next time the worker should look at this row
  charge_attempts integer NOT NULL DEFAULT 0,
  lease_owner   text,
  lease_expires_at timestamptz,
  version       integer NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, id),
  UNIQUE (job_id, source_subscription_id),
  FOREIGN KEY (merchant_id, job_id) REFERENCES migration_jobs (merchant_id, id),
  FOREIGN KEY (merchant_id, subscription_id) REFERENCES subscriptions (merchant_id, id),
  CHECK (state <> 'blocked' OR block_reason IS NOT NULL),
  CHECK (state NOT IN ('ready','cancelling_source','armed','charging') OR source_paid_through IS NOT NULL)
);
CREATE INDEX cutovers_work_idx ON subscription_cutovers (state, not_before);

CREATE TABLE cutover_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cutover_id    uuid NOT NULL REFERENCES subscription_cutovers(id),
  from_state    text NOT NULL,
  to_state      text NOT NULL,
  reason        text NOT NULL,
  detail        jsonb NOT NULL DEFAULT '{}',
  occurred_at   timestamptz NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION cutover_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'cutover_events is append-only'; END $$;
CREATE TRIGGER cutover_events_no_change BEFORE UPDATE OR DELETE ON cutover_events
  FOR EACH ROW EXECUTE FUNCTION cutover_events_append_only();

-- One row per subscription period: the uniqueness here is what makes a second charge impossible.
CREATE TABLE cutover_charges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cutover_id    uuid NOT NULL REFERENCES subscription_cutovers(id),
  period_start  timestamptz NOT NULL,
  attempt       integer NOT NULL CHECK (attempt >= 1),
  idempotency_key text NOT NULL UNIQUE,
  status        text NOT NULL CHECK (status IN ('pending','succeeded','declined','refund_pending','refunded')),
  amount        bigint NOT NULL CHECK (amount >= 0),
  currency      char(3) NOT NULL REFERENCES currencies(code),
  provider_ref  text,
  decline_code  text,
  created_at    timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cutover_id, period_start, attempt)
);
CREATE UNIQUE INDEX cutover_charges_one_live ON cutover_charges (cutover_id, period_start)
  WHERE status IN ('pending','succeeded','refund_pending');

CREATE FUNCTION cutover_charge_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c subscription_cutovers;
BEGIN
  SELECT * INTO c FROM subscription_cutovers WHERE id = NEW.cutover_id FOR UPDATE;
  IF c.state <> 'charging' THEN
    RAISE EXCEPTION 'cutover % is %, not charging', c.id, c.state;
  END IF;
  IF NEW.period_start < c.source_paid_through THEN
    RAISE EXCEPTION 'charge period % starts before source paid-through %', NEW.period_start, c.source_paid_through;
  END IF;
  IF NEW.created_at < c.source_paid_through THEN
    RAISE EXCEPTION 'charge at % is before source paid-through %', NEW.created_at, c.source_paid_through;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cutover_charges_guard BEFORE INSERT ON cutover_charges
  FOR EACH ROW EXECUTE FUNCTION cutover_charge_guard();

-- Kill switch. A row with merchant_id NULL is global.
CREATE TABLE migration_kill_switches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid REFERENCES merchants(id),
  reason        text NOT NULL,
  engaged_by    text NOT NULL,
  engaged_at    timestamptz NOT NULL DEFAULT now(),
  released_at   timestamptz,
  released_by   text,
  CHECK ((released_at IS NULL) = (released_by IS NULL))
);
CREATE UNIQUE INDEX migration_kill_one_active ON migration_kill_switches
  ((COALESCE(merchant_id, '00000000-0000-0000-0000-000000000000'::uuid))) WHERE released_at IS NULL;

-- ---------------------------------------------------------------- source webhooks
CREATE TABLE source_webhook_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id        uuid NOT NULL REFERENCES migration_jobs(id) ON DELETE CASCADE,
  event_name    text NOT NULL,
  resource_type text NOT NULL,
  resource_id   text NOT NULL,
  source_subscription_id text,
  body_sha256   bytea NOT NULL CHECK (octet_length(body_sha256) = 32),     -- LS sends no event id
  attributes    jsonb NOT NULL,                 -- allow-listed fields only
  received_at   timestamptz NOT NULL,
  processed_at  timestamptz,
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  UNIQUE (job_id, event_name, body_sha256)
);
CREATE INDEX source_webhook_pending_idx ON source_webhook_events (received_at) WHERE processed_at IS NULL;

-- ---------------------------------------------------------------- re-authorisation and email
CREATE TABLE reauth_tokens (
  token_hash    bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),   -- sha256; the token itself is never stored
  cutover_id    uuid NOT NULL REFERENCES subscription_cutovers(id) ON DELETE CASCADE,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  revoked_at    timestamptz,
  consent_version text,                          -- version of the stored-credential text the buyer accepted
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (used_at IS NULL OR consent_version IS NOT NULL)
);
CREATE INDEX reauth_tokens_cutover_idx ON reauth_tokens (cutover_id);

CREATE TABLE email_suppressions (
  merchant_id   uuid NOT NULL REFERENCES merchants(id),
  email_hash    bytea NOT NULL CHECK (octet_length(email_hash) = 32),      -- sha256(lower(email))
  scope         text NOT NULL CHECK (scope IN ('all','marketing','reminders')),
  reason        text NOT NULL CHECK (reason IN ('hard_bounce','complaint','unsubscribe','source_invalid','manual')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, email_hash, scope)
);

CREATE TABLE migration_emails (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cutover_id    uuid NOT NULL REFERENCES subscription_cutovers(id) ON DELETE CASCADE,
  template      text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('notice','reminder','final_notice','payment','confirmation')),
  dedupe_key    text NOT NULL UNIQUE,
  scheduled_for timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sending','sent','stopped','failed')),
  stop_reason   text,
  provider_ref  text,
  attempts      integer NOT NULL DEFAULT 0,
  sent_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'sent' OR sent_at IS NOT NULL),
  CHECK (status <> 'stopped' OR stop_reason IS NOT NULL)
);
CREATE INDEX migration_emails_due_idx ON migration_emails (scheduled_for) WHERE status IN ('scheduled','sending');

-- ---------------------------------------------------------------- triggers, grants, row-level security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products','variants','prices','discounts','customers','subscriptions','license_keys',
                           'migration_jobs','migration_items','subscription_cutovers','cutover_charges'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t || '_updated_at', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['products','variants','prices','discounts','customers','subscriptions','license_keys',
                           'migration_jobs','migration_items','card_import_batches','subscription_cutovers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY app_all ON %I TO mochi_app USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY analyst_read ON %I FOR SELECT TO mochi_analyst USING (true)', t);
    EXECUTE format('CREATE POLICY own_rows ON %I FOR SELECT TO mochi_merchant_read USING (merchant_id = current_merchant_id())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON products, variants, prices, discounts, customers, subscriptions, license_keys,
  license_key_activations, migration_jobs, migration_items, card_import_batches, imported_cards,
  subscription_cutovers, cutover_charges, migration_kill_switches, source_webhook_events,
  reauth_tokens, email_suppressions, migration_emails TO mochi_app;
GRANT SELECT, INSERT, DELETE ON discount_variants, migration_credentials TO mochi_app;
GRANT UPDATE ON migration_credentials TO mochi_app;
GRANT DELETE ON source_webhook_events, email_suppressions TO mochi_app;
GRANT SELECT, INSERT ON cutover_events TO mochi_app;

-- No key ciphertext, vault tokens, credentials or token hashes for read-only roles.
GRANT SELECT ON products, variants, prices, discounts, customers, migration_jobs, migration_items,
  subscription_cutovers TO mochi_merchant_read, mochi_analyst;
GRANT SELECT (id, merchant_id, customer_id, variant_id, price_id, quantity, status, access_until, current_period_end,
  trial_ends_at, recurring_subtotal, next_charge_at, created_at, updated_at) ON subscriptions TO mochi_merchant_read, mochi_analyst;
GRANT SELECT (id, merchant_id, customer_id, product_id, subscription_id, key_last4, activation_limit, status, expires_at)
  ON license_keys TO mochi_merchant_read, mochi_analyst;
GRANT SELECT ON cutover_events, cutover_charges TO mochi_analyst;
