-- 0001_core_ledger.sql
-- Core ledger, merchant accounts, payments, payouts, AI credits, webhook inbox/outbox.
-- Requires PostgreSQL 15+ (NULLS NOT DISTINCT). Runs in one database transaction (src/db/migrate.ts).
--
-- Conventions
--   * Money is bigint in ISO 4217 minor units. Percentages are integer basis points.
--   * AI credits are numeric(38,0) picocredits: 1 credit = 10^12 picocredits.
--   * An account balance is signed in the direction of the account's normal side.
--   * Corrections are new reversing transactions. Ledger rows are never changed.

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------

CREATE TABLE currencies (
  code      char(3)  PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  exponent  smallint NOT NULL CHECK (exponent BETWEEN 0 AND 4)
);
COMMENT ON TABLE currencies IS
  'ISO 4217 minor-unit exponents. Payout and acquirer APIs may use a different scale (IDR is often sent without decimals); adapters convert at the edge.';

INSERT INTO currencies (code, exponent) VALUES
  ('USD', 2), ('EUR', 2), ('GBP', 2), ('AUD', 2), ('CAD', 2), ('SGD', 2), ('HKD', 2),
  ('JPY', 0), ('KRW', 0), ('VND', 0), ('IDR', 2), ('INR', 2), ('PHP', 2), ('THB', 2), ('MYR', 2);

-- ---------------------------------------------------------------------------
-- Merchants (vendors whose products Mochi resells)
-- ---------------------------------------------------------------------------

CREATE TYPE merchant_status AS ENUM ('onboarding', 'active', 'suspended', 'terminated');
CREATE TYPE merchant_entity AS ENUM ('individual', 'company');
CREATE TYPE merchant_tier   AS ENUM ('standard', 'elevated');
CREATE TYPE kyb_status      AS ENUM ('not_started', 'pending', 'approved', 'rejected', 'expired');
CREATE TYPE tax_form_status AS ENUM ('missing', 'submitted', 'valid', 'expired', 'invalid');

CREATE TABLE merchants (
  id                    uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name            text            NOT NULL CHECK (length(btrim(legal_name)) > 0),
  display_name          text            NOT NULL CHECK (length(btrim(display_name)) > 0),
  email                 text            NOT NULL CHECK (position('@' IN email) > 1),
  country               char(2)         NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  entity_type           merchant_entity NOT NULL,
  status                merchant_status NOT NULL DEFAULT 'onboarding',

  kyb_status            kyb_status      NOT NULL DEFAULT 'not_started',
  kyb_provider_ref      text,
  kyb_approved_at       timestamptz,
  tax_form_status       tax_form_status NOT NULL DEFAULT 'missing',

  tier                  merchant_tier   NOT NULL DEFAULT 'standard',
  reserve_bps           integer         NOT NULL DEFAULT 500 CHECK (reserve_bps BETWEEN 500 AND 1000),
  reserve_days          integer         NOT NULL DEFAULT 60  CHECK (reserve_days BETWEEN 60 AND 90),
  fee_bps               integer         NOT NULL DEFAULT 450 CHECK (fee_bps BETWEEN 0 AND 10000),
  fee_fixed_minor       bigint          NOT NULL DEFAULT 40  CHECK (fee_fixed_minor >= 0),

  -- Balances are kept in the settlement currency. The fixed fee, the US$50 payout
  -- minimum and the US$15 chargeback fee are USD amounts, so only USD is allowed
  -- until those are defined per currency.
  settlement_currency   char(3)         NOT NULL DEFAULT 'USD' REFERENCES currencies (code)
                                        CHECK (settlement_currency = 'USD'),
  payout_currency       char(3)         NOT NULL REFERENCES currencies (code),
  payout_beneficiary_ref text,          -- token at the payout provider; never raw bank details
  payouts_blocked_reason text,          -- non-null stops new payouts
  balances_held_until   timestamptz,    -- after termination for cause: no pending or reserve release before this time

  created_at            timestamptz     NOT NULL DEFAULT now(),
  updated_at            timestamptz     NOT NULL DEFAULT now(),

  CHECK (kyb_status <> 'approved' OR kyb_approved_at IS NOT NULL)
);
CREATE INDEX merchants_status_idx ON merchants (status);

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER merchants_updated_at BEFORE UPDATE ON merchants
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Chart of accounts
-- ---------------------------------------------------------------------------

CREATE TYPE entry_direction AS ENUM ('debit', 'credit');
CREATE TYPE account_class   AS ENUM ('asset', 'liability', 'revenue', 'expense', 'clearing');
CREATE TYPE account_scope   AS ENUM ('merchant', 'platform');

CREATE TABLE account_types (
  type            text            PRIMARY KEY,
  class           account_class   NOT NULL,
  scope           account_scope   NOT NULL,
  normal_side     entry_direction NOT NULL,
  allow_negative  boolean         NOT NULL,
  description     text            NOT NULL
);

INSERT INTO account_types (type, class, scope, normal_side, allow_negative, description) VALUES
  ('available',              'liability', 'merchant', 'credit', true,  'Owed to the vendor and payable now. Negative means the vendor owes Mochi after refunds or chargebacks.'),
  ('pending',                'liability', 'merchant', 'credit', false, 'Owed to the vendor, inside the 7-day period after settlement.'),
  ('rolling_reserve',        'liability', 'merchant', 'credit', false, 'Owed to the vendor, held against refunds and chargebacks until the hold is released.'),
  ('tax_payable',            'liability', 'platform', 'credit', true,  'VAT, GST and sales tax collected and owed to tax authorities. Can be negative when tax already remitted is refunded.'),
  ('payout_in_transit',      'liability', 'platform', 'credit', false, 'Payouts instructed and not yet confirmed, in the payout currency.'),
  ('acquirer_receivable',    'asset',     'platform', 'debit',  true,  'Owed by the acquirer: captures less refunds, chargebacks, fees and settlements.'),
  ('cash_operating',         'asset',     'platform', 'debit',  true,  'Bank account that receives acquirer settlements.'),
  ('cash_payout_provider',   'asset',     'platform', 'debit',  true,  'Prefunded balance at the payout provider.'),
  ('tax_recoverable',        'asset',     'platform', 'debit',  true,  'Tax on charged-back sales, held here until relief is confirmed or denied.'),
  ('platform_revenue',       'revenue',   'platform', 'credit', true,  'Mochi Fee.'),
  ('fx_revenue',             'revenue',   'platform', 'credit', true,  'Contractual spread on payout conversion.'),
  ('chargeback_fee_revenue', 'revenue',   'platform', 'credit', true,  'US$15 fee per chargeback.'),
  ('fx_gain_loss',           'revenue',   'platform', 'credit', true,  'Realised difference between booked and executed FX. Negative is a loss.'),
  ('processing_cost',        'expense',   'platform', 'debit',  true,  'Acquirer, interchange, scheme and payout-provider fees.'),
  ('dispute_loss',           'expense',   'platform', 'debit',  true,  'Tax without relief and vendor debts written off.'),
  ('fx_clearing',            'clearing',  'platform', 'debit',  true,  'Links the two currency legs of a conversion. The balance is the open FX position.');

CREATE TABLE accounts (
  id              uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  type            text            NOT NULL REFERENCES account_types (type),
  merchant_id     uuid            REFERENCES merchants (id),
  currency        char(3)         NOT NULL REFERENCES currencies (code),
  normal_side     entry_direction NOT NULL,   -- copied from account_types by trigger
  allow_negative  boolean         NOT NULL,   -- copied from account_types by trigger
  balance_minor   bigint          NOT NULL DEFAULT 0,
  version         bigint          NOT NULL DEFAULT 0,
  created_at      timestamptz     NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (merchant_id, type, currency),
  UNIQUE (id, currency),
  CONSTRAINT accounts_balance_sign CHECK (allow_negative OR balance_minor >= 0)
);

CREATE FUNCTION accounts_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t account_types%ROWTYPE;
BEGIN
  SELECT * INTO t FROM account_types WHERE type = NEW.type;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown account type %', NEW.type USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF (t.scope = 'merchant') <> (NEW.merchant_id IS NOT NULL) THEN
    RAISE EXCEPTION 'account type % has scope %', NEW.type, t.scope USING ERRCODE = 'check_violation';
  END IF;
  NEW.normal_side    := t.normal_side;
  NEW.allow_negative := t.allow_negative;
  NEW.balance_minor  := 0;
  NEW.version        := 0;
  RETURN NEW;
END $$;
CREATE TRIGGER accounts_before_insert BEFORE INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION accounts_before_insert();

-- Balances move only through ledger_entries_apply(), which runs one trigger level up.
CREATE FUNCTION accounts_guard_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'accounts are changed only by posting ledger entries' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.id, NEW.type, NEW.currency, NEW.normal_side, NEW.allow_negative)
       IS DISTINCT FROM (OLD.id, OLD.type, OLD.currency, OLD.normal_side, OLD.allow_negative)
     OR NEW.merchant_id IS DISTINCT FROM OLD.merchant_id THEN
    RAISE EXCEPTION 'account identity is immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounts_guard_update BEFORE UPDATE ON accounts
  FOR EACH ROW EXECUTE FUNCTION accounts_guard_update();

-- ---------------------------------------------------------------------------
-- Business objects referenced by the ledger
-- ---------------------------------------------------------------------------

CREATE TYPE payment_status AS ENUM ('captured', 'partially_reversed', 'reversed');

-- One row per captured charge. Buyer amounts are in the presentment currency;
-- vendor amounts are in the merchant's settlement currency.
CREATE TABLE payments (
  id                    uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id           uuid           NOT NULL REFERENCES merchants (id),
  acquirer              text           NOT NULL,
  acquirer_payment_id   text           NOT NULL,
  status                payment_status NOT NULL DEFAULT 'captured',

  currency              char(3)        NOT NULL REFERENCES currencies (code),
  gross_minor           bigint         NOT NULL CHECK (gross_minor > 0),
  tax_minor             bigint         NOT NULL CHECK (tax_minor >= 0),
  tax_transaction_ref   text,

  settlement_currency   char(3)        NOT NULL REFERENCES currencies (code),
  fx_rate               numeric(24,10) CHECK (fx_rate > 0),  -- null when both currencies are equal
  gross_settle_minor    bigint         NOT NULL CHECK (gross_settle_minor > 0),
  net_settle_minor      bigint         NOT NULL CHECK (net_settle_minor > 0),  -- net of tax
  fee_minor             bigint         NOT NULL CHECK (fee_minor >= 0),
  reserve_minor         bigint         NOT NULL CHECK (reserve_minor >= 0),
  pending_minor         bigint         NOT NULL CHECK (pending_minor >= 0),    -- credited to pending at capture

  pending_remaining_minor bigint       NOT NULL CHECK (pending_remaining_minor >= 0),
  -- Refunds plus chargebacks that are open or lost. A chargeback after a refund can push these past the sale.
  reversed_gross_minor  bigint         NOT NULL DEFAULT 0 CHECK (reversed_gross_minor >= 0),
  reversed_tax_minor    bigint         NOT NULL DEFAULT 0,
  reversed_net_settle_minor bigint     NOT NULL DEFAULT 0 CHECK (reversed_net_settle_minor >= 0),

  captured_at           timestamptz    NOT NULL,
  settled_at            timestamptz,
  available_at          timestamptz,   -- settled_at + 7 days
  released_at           timestamptz,
  created_at            timestamptz    NOT NULL DEFAULT now(),

  UNIQUE (acquirer, acquirer_payment_id),
  CHECK (tax_minor < gross_minor),
  CHECK (reversed_tax_minor BETWEEN 0 AND tax_minor),
  CHECK (pending_remaining_minor <= pending_minor),
  CHECK ((currency = settlement_currency) = (fx_rate IS NULL)),
  CHECK ((settled_at IS NULL) = (available_at IS NULL))
);
CREATE INDEX payments_merchant_captured_idx ON payments (merchant_id, captured_at);
CREATE INDEX payments_release_due_idx ON payments (available_at) WHERE released_at IS NULL AND available_at IS NOT NULL;

CREATE TYPE reserve_hold_status AS ENUM ('held', 'released', 'consumed');

CREATE TABLE reserve_holds (
  id               uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id       uuid                NOT NULL UNIQUE REFERENCES payments (id),
  merchant_id      uuid                NOT NULL REFERENCES merchants (id),
  currency         char(3)             NOT NULL REFERENCES currencies (code),
  amount_minor     bigint              NOT NULL CHECK (amount_minor > 0),
  remaining_minor  bigint              NOT NULL CHECK (remaining_minor >= 0),
  reserve_bps      integer             NOT NULL,
  status           reserve_hold_status NOT NULL DEFAULT 'held',
  reserve_days     integer             NOT NULL,
  release_at       timestamptz,        -- settlement date + reserve_days; null until settled
  released_at      timestamptz,
  CHECK (remaining_minor <= amount_minor),
  CHECK ((status = 'held') = (remaining_minor > 0))
);
CREATE INDEX reserve_holds_due_idx ON reserve_holds (release_at) WHERE status = 'held';
CREATE INDEX reserve_holds_merchant_idx ON reserve_holds (merchant_id);

CREATE TYPE refund_status AS ENUM ('submitted', 'succeeded', 'failed');

CREATE TABLE refunds (
  id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id           uuid          NOT NULL REFERENCES payments (id),
  merchant_id          uuid          NOT NULL REFERENCES merchants (id),
  status               refund_status NOT NULL DEFAULT 'submitted',
  reason               text          NOT NULL,
  currency             char(3)       NOT NULL REFERENCES currencies (code),
  gross_minor          bigint        NOT NULL CHECK (gross_minor > 0),
  tax_minor            bigint        NOT NULL CHECK (tax_minor >= 0),
  net_settle_minor     bigint        NOT NULL CHECK (net_settle_minor >= 0),
  acquirer_refund_id   text          UNIQUE,
  created_at           timestamptz   NOT NULL DEFAULT now(),
  updated_at           timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX refunds_payment_idx ON refunds (payment_id);
CREATE TRIGGER refunds_updated_at BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TYPE chargeback_status AS ENUM ('open', 'evidence_submitted', 'won', 'lost');

CREATE TABLE chargebacks (
  id                    uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id            uuid              NOT NULL REFERENCES payments (id),
  merchant_id           uuid              NOT NULL REFERENCES merchants (id),
  acquirer              text              NOT NULL,
  acquirer_dispute_id   text              NOT NULL,
  network               text              NOT NULL,
  reason_code           text              NOT NULL,
  status                chargeback_status NOT NULL DEFAULT 'open',
  currency              char(3)           NOT NULL REFERENCES currencies (code),
  gross_minor           bigint            NOT NULL CHECK (gross_minor > 0),
  tax_minor             bigint            NOT NULL CHECK (tax_minor >= 0),
  net_settle_minor      bigint            NOT NULL CHECK (net_settle_minor >= 0),
  fee_minor             bigint            NOT NULL DEFAULT 1500 CHECK (fee_minor >= 0),
  tax_resolved          boolean           NOT NULL DEFAULT false,
  received_at           timestamptz       NOT NULL,
  evidence_due_at       timestamptz,
  closed_at             timestamptz,
  UNIQUE (acquirer, acquirer_dispute_id),
  CHECK ((status IN ('won', 'lost')) = (closed_at IS NOT NULL))
);
CREATE INDEX chargebacks_merchant_received_idx ON chargebacks (merchant_id, received_at);
CREATE INDEX chargebacks_payment_idx ON chargebacks (payment_id);

CREATE TYPE payout_status AS ENUM ('created', 'submitted', 'paid', 'failed', 'returned');

CREATE TABLE payouts (
  id                    uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id           uuid          NOT NULL REFERENCES merchants (id),
  status                payout_status NOT NULL DEFAULT 'created',
  source_currency       char(3)       NOT NULL REFERENCES currencies (code),
  source_minor          bigint        NOT NULL CHECK (source_minor > 0),
  spread_bps            integer       NOT NULL CHECK (spread_bps IN (0, 80, 100)),
  spread_minor          bigint        NOT NULL CHECK (spread_minor >= 0),
  mid_rate              numeric(24,10) CHECK (mid_rate > 0),
  rate_source           text,
  target_currency       char(3)       NOT NULL REFERENCES currencies (code),
  target_minor          bigint        NOT NULL CHECK (target_minor > 0),
  provider              text          NOT NULL,
  provider_payout_id    text,
  purpose_code          text,
  failure_reason        text,
  created_at            timestamptz   NOT NULL DEFAULT now(),
  submitted_at          timestamptz,
  paid_at               timestamptz,
  updated_at            timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_payout_id),
  CHECK ((source_currency = target_currency) = (mid_rate IS NULL)),
  CHECK (source_currency <> target_currency OR (spread_bps = 0 AND spread_minor = 0 AND target_minor = source_minor)),
  CHECK (status NOT IN ('paid', 'returned') OR paid_at IS NOT NULL)
);
CREATE INDEX payouts_merchant_idx ON payouts (merchant_id, created_at);
CREATE INDEX payouts_open_idx ON payouts (status, created_at) WHERE status IN ('created', 'submitted');
CREATE TRIGGER payouts_updated_at BEFORE UPDATE ON payouts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Ledger: transactions (headers) and ledger_entries (lines)
-- ---------------------------------------------------------------------------

CREATE TYPE transaction_type AS ENUM (
  'capture', 'acquirer_cost', 'acquirer_settlement', 'pending_release', 'reserve_release',
  'refund', 'refund_failed', 'chargeback', 'chargeback_won', 'chargeback_tax_resolved',
  'payout', 'payout_paid', 'payout_failed', 'payout_returned',
  'treasury_transfer', 'tax_remittance', 'fx_result', 'adjustment'
);

CREATE TABLE transactions (
  id               uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  type             transaction_type NOT NULL,
  idempotency_key  text             NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 255),
  request_hash     char(64)         NOT NULL,   -- SHA-256 of the canonical request; a replay with other data is an error
  merchant_id      uuid             REFERENCES merchants (id),
  payment_id       uuid             REFERENCES payments (id),
  refund_id        uuid             REFERENCES refunds (id),
  chargeback_id    uuid             REFERENCES chargebacks (id),
  payout_id        uuid             REFERENCES payouts (id),
  external_ref     text,                        -- acquirer, bank or payout-provider reference
  description      text             NOT NULL DEFAULT '',
  metadata         jsonb            NOT NULL DEFAULT '{}',
  effective_at     timestamptz      NOT NULL,   -- when the event happened
  posted_at        timestamptz      NOT NULL,   -- set by trigger
  created_xid      xid8             NOT NULL    -- set by trigger
);
CREATE INDEX transactions_merchant_idx     ON transactions (merchant_id, effective_at);
CREATE INDEX transactions_payment_idx      ON transactions (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX transactions_payout_idx       ON transactions (payout_id) WHERE payout_id IS NOT NULL;
CREATE INDEX transactions_external_ref_idx ON transactions (external_ref) WHERE external_ref IS NOT NULL;

CREATE TABLE ledger_entries (
  id              bigint          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id  uuid            NOT NULL REFERENCES transactions (id),
  account_id      uuid            NOT NULL,
  direction       entry_direction NOT NULL,
  amount_minor    bigint          NOT NULL CHECK (amount_minor > 0),
  currency        char(3)         NOT NULL,
  created_at      timestamptz     NOT NULL DEFAULT now(),
  -- The composite key makes a currency mismatch impossible.
  FOREIGN KEY (account_id, currency) REFERENCES accounts (id, currency)
);
CREATE INDEX ledger_entries_transaction_idx ON ledger_entries (transaction_id);
CREATE INDEX ledger_entries_account_idx     ON ledger_entries (account_id, id);

CREATE FUNCTION transactions_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.posted_at   := transaction_timestamp();
  NEW.created_xid := pg_current_xact_id();
  RETURN NEW;
END $$;
CREATE TRIGGER transactions_before_insert BEFORE INSERT ON transactions
  FOR EACH ROW EXECUTE FUNCTION transactions_before_insert();

-- Lines may be added only in the database transaction that created the header.
-- The timestamp is compared as well because xids restart after a restore into a new cluster.
CREATE FUNCTION ledger_entries_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM transactions
   WHERE id = NEW.transaction_id
     AND created_xid = pg_current_xact_id()
     AND posted_at = transaction_timestamp();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transaction % is missing or already committed; post a new transaction', NEW.transaction_id
      USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.created_at := transaction_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_entries_before_insert BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_before_insert();

-- Update materialised balances in the same statement. Accounts are locked in id order so
-- concurrent postings cannot deadlock. FOR NO KEY UPDATE is required: FOR UPDATE would conflict
-- with the KEY SHARE locks that the foreign key check of a concurrent posting already holds.
CREATE FUNCTION ledger_entries_apply() RETURNS trigger LANGUAGE plpgsql
  SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM accounts
   WHERE id IN (SELECT account_id FROM new_entries)
   ORDER BY id FOR NO KEY UPDATE;

  UPDATE accounts a
     SET balance_minor = a.balance_minor + d.delta,
         version       = a.version + 1
    FROM (SELECT e.account_id,
                 sum(CASE WHEN e.direction = acc.normal_side THEN e.amount_minor ELSE -e.amount_minor END)::bigint AS delta
            FROM new_entries e JOIN accounts acc ON acc.id = e.account_id
           GROUP BY e.account_id) d
   WHERE a.id = d.account_id;
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_entries_apply AFTER INSERT ON ledger_entries
  REFERENCING NEW TABLE AS new_entries
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_entries_apply();

-- Debits equal credits, per transaction and per currency, checked at COMMIT.
CREATE FUNCTION assert_transaction_balanced() RETURNS trigger LANGUAGE plpgsql
  SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  tx_id uuid;
  bad   record;
BEGIN
  IF TG_TABLE_NAME = 'transactions' THEN tx_id := NEW.id; ELSE tx_id := NEW.transaction_id; END IF;

  IF (SELECT count(*) FROM ledger_entries WHERE transaction_id = tx_id) < 2 THEN
    RAISE EXCEPTION 'transaction % needs at least two entries', tx_id USING ERRCODE = 'check_violation';
  END IF;

  SELECT currency,
         sum(amount_minor) FILTER (WHERE direction = 'debit')  AS debits,
         sum(amount_minor) FILTER (WHERE direction = 'credit') AS credits
    INTO bad
    FROM ledger_entries WHERE transaction_id = tx_id
   GROUP BY currency
  HAVING coalesce(sum(amount_minor) FILTER (WHERE direction = 'debit'), 0)
      <> coalesce(sum(amount_minor) FILTER (WHERE direction = 'credit'), 0)
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'transaction % is unbalanced in %: debits %, credits %',
      tx_id, bad.currency, coalesce(bad.debits, 0), coalesce(bad.credits, 0) USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transactions_balanced AFTER INSERT ON transactions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_transaction_balanced();
-- Also on lines, so SET CONSTRAINTS ... IMMEDIATE followed by more lines cannot evade the check.
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_transaction_balanced();

CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: rows are immutable', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER transactions_immutable BEFORE UPDATE OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER transactions_no_truncate BEFORE TRUNCATE ON transactions
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER accounts_no_delete BEFORE DELETE ON accounts
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER accounts_no_truncate BEFORE TRUNCATE ON accounts
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

-- ENABLE ALWAYS: still active when session_replication_role = replica.
ALTER TABLE transactions   ENABLE ALWAYS TRIGGER transactions_immutable;
ALTER TABLE transactions   ENABLE ALWAYS TRIGGER transactions_no_truncate;
ALTER TABLE ledger_entries ENABLE ALWAYS TRIGGER ledger_entries_immutable;
ALTER TABLE ledger_entries ENABLE ALWAYS TRIGGER ledger_entries_no_truncate;

CREATE VIEW trial_balance WITH (security_invoker = true) AS
  SELECT currency,
         coalesce(sum(balance_minor) FILTER (WHERE normal_side = 'debit'), 0)  AS debit_balances,
         coalesce(sum(balance_minor) FILTER (WHERE normal_side = 'credit'), 0) AS credit_balances,
         coalesce(sum(CASE WHEN normal_side = 'debit' THEN balance_minor ELSE -balance_minor END), 0) AS difference
    FROM accounts GROUP BY currency;

-- Any row returned here is an incident: a materialised balance differs from its entries.
CREATE VIEW account_balance_drift WITH (security_invoker = true) AS
  SELECT a.id, a.type, a.merchant_id, a.currency, a.balance_minor,
         coalesce(e.net, 0)::bigint AS entries_minor
    FROM accounts a
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN le.direction = a.normal_side THEN le.amount_minor ELSE -le.amount_minor END) AS net
        FROM ledger_entries le WHERE le.account_id = a.id) e ON true
   WHERE a.balance_minor <> coalesce(e.net, 0);

-- Chargebacks received in a UTC calendar month / successful transactions in that same month.
CREATE VIEW merchant_chargeback_ratio WITH (security_invoker = true) AS
  WITH sales AS (
    SELECT merchant_id, date_trunc('month', captured_at AT TIME ZONE 'UTC')::date AS month, count(*) AS transactions
      FROM payments GROUP BY 1, 2),
  disputes AS (
    SELECT merchant_id, date_trunc('month', received_at AT TIME ZONE 'UTC')::date AS month, count(*) AS chargebacks
      FROM chargebacks GROUP BY 1, 2)
  SELECT merchant_id, month,
         coalesce(d.chargebacks, 0)  AS chargebacks,
         coalesce(s.transactions, 0) AS transactions,
         CASE WHEN coalesce(s.transactions, 0) = 0 THEN NULL
              ELSE coalesce(d.chargebacks, 0) * 10000::numeric / s.transactions END AS ratio_bps
    FROM sales s FULL JOIN disputes d USING (merchant_id, month);

-- ---------------------------------------------------------------------------
-- AI credits: closed-loop, non-transferable, not redeemable for cash except the
-- refund of an unconsumed purchase. A wallet belongs to one customer of one vendor.
-- ---------------------------------------------------------------------------

CREATE TABLE ai_credit_wallets (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid          NOT NULL REFERENCES merchants (id),
  customer_id   uuid          NOT NULL,   -- buyer; the customers table is created in a later migration
  credit_type   text          NOT NULL DEFAULT 'default',
  balance_pico  numeric(38,0) NOT NULL DEFAULT 0 CHECK (balance_pico >= 0),
  held_pico     numeric(38,0) NOT NULL DEFAULT 0 CHECK (held_pico >= 0),
  frozen_reason text,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, customer_id, credit_type),
  CONSTRAINT wallet_holds_covered CHECK (held_pico <= balance_pico)
);
CREATE TRIGGER ai_credit_wallets_updated_at BEFORE UPDATE ON ai_credit_wallets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TYPE credit_lot_source AS ENUM ('purchase', 'auto_recharge', 'promotional');

CREATE TABLE ai_credit_lots (
  id                bigint            GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- purchase order; promotional lots are used first
  wallet_id         uuid              NOT NULL REFERENCES ai_credit_wallets (id),
  source            credit_lot_source NOT NULL,
  payment_id        uuid              UNIQUE REFERENCES payments (id),
  granted_pico      numeric(38,0)     NOT NULL CHECK (granted_pico > 0),
  remaining_pico    numeric(38,0)     NOT NULL CHECK (remaining_pico >= 0),
  consumed_pico     numeric(38,0)     NOT NULL DEFAULT 0 CHECK (consumed_pico >= 0),
  refunded_pico     numeric(38,0)     NOT NULL DEFAULT 0 CHECK (refunded_pico >= 0),
  revoked_pico      numeric(38,0)     NOT NULL DEFAULT 0 CHECK (revoked_pico >= 0),
  refundable_until  timestamptz,      -- purchase + 14 days; null for promotional credits
  created_at        timestamptz       NOT NULL DEFAULT now(),
  CHECK (granted_pico = remaining_pico + consumed_pico + refunded_pico + revoked_pico),
  CHECK ((source = 'promotional') = (payment_id IS NULL))
);
CREATE INDEX ai_credit_lots_open_idx ON ai_credit_lots (wallet_id, id) WHERE remaining_pico > 0;

-- Wallet balance equals the sum of its open lots, checked at COMMIT.
CREATE FUNCTION assert_wallet_matches_lots() RETURNS trigger LANGUAGE plpgsql
  SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w_id uuid;
  bal  numeric;
  lots numeric;
BEGIN
  IF TG_TABLE_NAME = 'ai_credit_wallets' THEN w_id := NEW.id; ELSE w_id := NEW.wallet_id; END IF;
  SELECT balance_pico INTO bal FROM ai_credit_wallets WHERE id = w_id;
  SELECT coalesce(sum(remaining_pico), 0) INTO lots
    FROM ai_credit_lots WHERE wallet_id = w_id AND remaining_pico > 0;
  IF bal IS DISTINCT FROM lots THEN
    RAISE EXCEPTION 'wallet % balance % differs from its lots %', w_id, bal, lots USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER wallet_matches_lots AFTER INSERT OR UPDATE OF balance_pico ON ai_credit_wallets
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_wallet_matches_lots();
CREATE CONSTRAINT TRIGGER lots_match_wallet AFTER INSERT OR UPDATE OF remaining_pico ON ai_credit_lots
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_wallet_matches_lots();

-- Prices are picocredits per token. One credit per million tokens = 10^6 picocredits per token,
-- so any price with up to six decimals per million tokens is exact. A price change is a new row.
CREATE TABLE ai_model_prices (
  id                 uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id        uuid          NOT NULL REFERENCES merchants (id),
  model              text          NOT NULL,
  effective_from     timestamptz   NOT NULL,
  input_pico         numeric(38,0) NOT NULL CHECK (input_pico >= 0),
  cached_input_pico  numeric(38,0) NOT NULL CHECK (cached_input_pico >= 0),
  cache_write_pico   numeric(38,0) NOT NULL CHECK (cache_write_pico >= 0),
  output_pico        numeric(38,0) NOT NULL CHECK (output_pico >= 0),
  request_pico       numeric(38,0) NOT NULL DEFAULT 0 CHECK (request_pico >= 0),
  created_at         timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, model, effective_from)
);
CREATE TRIGGER ai_model_prices_immutable BEFORE UPDATE OR DELETE ON ai_model_prices
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TYPE credit_hold_status AS ENUM ('active', 'settled', 'released', 'expired');

CREATE TABLE ai_credit_holds (
  id               uuid               PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id        uuid               NOT NULL REFERENCES ai_credit_wallets (id),
  idempotency_key  text               NOT NULL,
  request_hash     char(64)           NOT NULL,
  model            text               NOT NULL,
  price_id         uuid               NOT NULL REFERENCES ai_model_prices (id),  -- price is fixed when the stream starts
  amount_pico      numeric(38,0)      NOT NULL CHECK (amount_pico >= 0),
  status           credit_hold_status NOT NULL DEFAULT 'active',
  expires_at       timestamptz        NOT NULL,
  created_at       timestamptz        NOT NULL DEFAULT now(),
  closed_at        timestamptz,
  UNIQUE (wallet_id, idempotency_key)
);
CREATE INDEX ai_credit_holds_expiry_idx ON ai_credit_holds (expires_at) WHERE status = 'active';

CREATE TABLE ai_usage_events (
  id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id            uuid          NOT NULL REFERENCES ai_credit_wallets (id),
  idempotency_key      text          NOT NULL,
  request_hash         char(64)      NOT NULL,
  hold_id              uuid          UNIQUE REFERENCES ai_credit_holds (id),
  model                text          NOT NULL,
  price_id             uuid          NOT NULL REFERENCES ai_model_prices (id),
  -- Buckets do not overlap: input_tokens excludes cached tokens.
  input_tokens         bigint        NOT NULL CHECK (input_tokens >= 0),
  cached_input_tokens  bigint        NOT NULL CHECK (cached_input_tokens >= 0),
  cache_write_tokens   bigint        NOT NULL CHECK (cache_write_tokens >= 0),
  output_tokens        bigint        NOT NULL CHECK (output_tokens >= 0),
  cost_pico            numeric(38,0) NOT NULL CHECK (cost_pico >= 0),
  charged_pico         numeric(38,0) NOT NULL CHECK (charged_pico >= 0),
  shortfall_pico       numeric(38,0) NOT NULL DEFAULT 0 CHECK (shortfall_pico >= 0),
  created_at           timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, idempotency_key),
  CHECK (cost_pico = charged_pico + shortfall_pico)
);
CREATE INDEX ai_usage_events_wallet_idx ON ai_usage_events (wallet_id, created_at);

-- Which purchase paid for which call. Needed for refunds and chargeback evidence.
CREATE TABLE ai_credit_lot_draws (
  usage_event_id  uuid          NOT NULL REFERENCES ai_usage_events (id),
  lot_id          bigint        NOT NULL REFERENCES ai_credit_lots (id),
  amount_pico     numeric(38,0) NOT NULL CHECK (amount_pico > 0),
  PRIMARY KEY (usage_event_id, lot_id)
);
CREATE INDEX ai_credit_lot_draws_lot_idx ON ai_credit_lot_draws (lot_id);

CREATE TRIGGER ai_usage_events_immutable BEFORE UPDATE OR DELETE ON ai_usage_events
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();
CREATE TRIGGER ai_credit_lot_draws_immutable BEFORE UPDATE OR DELETE ON ai_credit_lot_draws
  FOR EACH ROW EXECUTE FUNCTION reject_mutation();

-- Evidence that the buyer agreed to automatic charges. Only revocation can be recorded later.
CREATE TABLE ai_recharge_consents (
  id                 uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id          uuid          NOT NULL REFERENCES ai_credit_wallets (id),
  terms_version      text          NOT NULL,
  terms_sha256       char(64)      NOT NULL CHECK (terms_sha256 ~ '^[0-9a-f]{64}$'),
  threshold_pico     numeric(38,0) NOT NULL CHECK (threshold_pico >= 0),
  credits_pico       numeric(38,0) NOT NULL CHECK (credits_pico > 0),
  charge_minor       bigint        NOT NULL CHECK (charge_minor > 0),   -- total charged, tax included
  currency           char(3)       NOT NULL REFERENCES currencies (code),
  monthly_cap_minor  bigint        NOT NULL,
  payment_method_ref text          NOT NULL,   -- vault token
  accepted_at        timestamptz   NOT NULL,
  accepted_ip        inet          NOT NULL,
  accepted_user_agent text         NOT NULL,
  revoked_at         timestamptz,
  CHECK (monthly_cap_minor >= charge_minor)
);
CREATE INDEX ai_recharge_consents_wallet_idx ON ai_recharge_consents (wallet_id);

CREATE FUNCTION consents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
     AND to_jsonb(NEW) - 'revoked_at' = to_jsonb(OLD) - 'revoked_at' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'consent records can only be revoked' USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER ai_recharge_consents_guard BEFORE UPDATE OR DELETE ON ai_recharge_consents
  FOR EACH ROW EXECUTE FUNCTION consents_guard();

CREATE TYPE recharge_setting_status AS ENUM ('active', 'paused_failures', 'paused_action_required', 'disabled');

CREATE TABLE ai_recharge_settings (
  wallet_id             uuid                    PRIMARY KEY REFERENCES ai_credit_wallets (id),
  consent_id            uuid                    NOT NULL REFERENCES ai_recharge_consents (id),
  status                recharge_setting_status NOT NULL DEFAULT 'active',
  consecutive_failures  integer                 NOT NULL DEFAULT 0,
  next_attempt_at       timestamptz,            -- backoff; null means no wait
  updated_at            timestamptz             NOT NULL DEFAULT now()
);
CREATE TRIGGER ai_recharge_settings_updated_at BEFORE UPDATE ON ai_recharge_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TYPE recharge_attempt_status AS ENUM ('pending', 'processing', 'requires_action', 'succeeded', 'failed', 'canceled');

CREATE TABLE ai_recharge_attempts (
  id                uuid                    PRIMARY KEY DEFAULT gen_random_uuid(),  -- also the acquirer idempotency key
  wallet_id         uuid                    NOT NULL REFERENCES ai_credit_wallets (id),
  consent_id        uuid                    NOT NULL REFERENCES ai_recharge_consents (id),
  status            recharge_attempt_status NOT NULL DEFAULT 'pending',
  charge_minor      bigint                  NOT NULL CHECK (charge_minor > 0),
  currency          char(3)                 NOT NULL REFERENCES currencies (code),
  credits_pico      numeric(38,0)           NOT NULL CHECK (credits_pico > 0),
  payment_id        uuid                    REFERENCES payments (id),
  decline_code      text,
  action_url        text,
  created_at        timestamptz             NOT NULL,
  updated_at        timestamptz             NOT NULL DEFAULT now(),
  CHECK ((status = 'succeeded') = (payment_id IS NOT NULL))
);
-- At most one attempt in flight per wallet, whatever the application does.
CREATE UNIQUE INDEX ai_recharge_attempts_one_in_flight ON ai_recharge_attempts (wallet_id)
  WHERE status IN ('pending', 'processing', 'requires_action');
CREATE INDEX ai_recharge_attempts_wallet_idx ON ai_recharge_attempts (wallet_id, created_at);
CREATE TRIGGER ai_recharge_attempts_updated_at BEFORE UPDATE ON ai_recharge_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Webhook inbox and transactional outbox
-- ---------------------------------------------------------------------------

CREATE TYPE delivery_status AS ENUM ('pending', 'processing', 'done', 'dead');

CREATE TABLE webhook_inbox (
  id               bigint          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider         text            NOT NULL,
  event_id         text            NOT NULL,
  event_type       text            NOT NULL,
  payload          jsonb           NOT NULL,   -- stored only after the signature is verified; no PAN or CVV
  payload_sha256   char(64)        NOT NULL,   -- of the raw body
  status           delivery_status NOT NULL DEFAULT 'pending',
  attempts         integer         NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz     NOT NULL DEFAULT now(),
  last_error       text,
  received_at      timestamptz     NOT NULL DEFAULT now(),
  processed_at     timestamptz,
  UNIQUE (provider, event_id)
);
CREATE INDEX webhook_inbox_due_idx ON webhook_inbox (next_attempt_at) WHERE status IN ('pending', 'processing');

CREATE TABLE outbox (
  id               bigint          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id         uuid            NOT NULL UNIQUE DEFAULT gen_random_uuid(),   -- consumers deduplicate on this
  topic            text            NOT NULL,
  merchant_id      uuid            REFERENCES merchants (id),
  payload          jsonb           NOT NULL,
  status           delivery_status NOT NULL DEFAULT 'pending',
  attempts         integer         NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz     NOT NULL DEFAULT now(),
  last_error       text,
  created_at       timestamptz     NOT NULL DEFAULT now(),
  delivered_at     timestamptz
);
CREATE INDEX outbox_due_idx ON outbox (next_attempt_at, id) WHERE status IN ('pending', 'processing');

-- ---------------------------------------------------------------------------
-- Roles and row-level security
--   mochi_app            services: no UPDATE/DELETE on ledger tables, no direct balance changes
--   mochi_merchant_read  vendor dashboard: rows of the merchant in app.merchant_id only
--   mochi_analyst        finance and reconciliation: read everything
-- These are NOLOGIN group roles; create login roles per service outside migrations and
-- run migrations as a separate owner that no service uses.
-- ---------------------------------------------------------------------------

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['mochi_app', 'mochi_merchant_read', 'mochi_analyst'] LOOP
    BEGIN
      EXECUTE format('CREATE ROLE %I NOLOGIN', r);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;   -- roles are cluster-wide
    END;
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA public TO mochi_app, mochi_merchant_read, mochi_analyst;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO mochi_app, mochi_analyst;

GRANT INSERT ON accounts, transactions, ledger_entries, ai_model_prices, ai_usage_events, ai_credit_lot_draws TO mochi_app;
GRANT INSERT, UPDATE ON merchants, payments, reserve_holds, refunds, chargebacks, payouts,
  ai_credit_wallets, ai_credit_lots, ai_credit_holds, ai_recharge_consents, ai_recharge_settings,
  ai_recharge_attempts, webhook_inbox, outbox TO mochi_app;
-- Row locks (SELECT ... FOR NO KEY UPDATE) need UPDATE on at least one column. The guard
-- trigger still rejects any direct change.
GRANT UPDATE (version) ON accounts TO mochi_app;

GRANT SELECT ON merchants, accounts, payments, reserve_holds, refunds, chargebacks, payouts,
  transactions, ledger_entries, currencies, account_types TO mochi_merchant_read;

CREATE FUNCTION current_merchant_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.merchant_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['merchants', 'accounts', 'payments', 'reserve_holds', 'refunds', 'chargebacks',
                           'payouts', 'transactions', 'ledger_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY app_all ON %I TO mochi_app USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY analyst_read ON %I FOR SELECT TO mochi_analyst USING (true)', t);
    IF t = 'merchants' THEN
      EXECUTE 'CREATE POLICY own_rows ON merchants FOR SELECT TO mochi_merchant_read USING (id = current_merchant_id())';
    ELSIF t <> 'ledger_entries' THEN
      EXECUTE format('CREATE POLICY own_rows ON %I FOR SELECT TO mochi_merchant_read USING (merchant_id = current_merchant_id())', t);
    END IF;
  END LOOP;
END $$;
-- A vendor sees only the lines on its own accounts, not Mochi's revenue or cost lines.
CREATE POLICY own_rows ON ledger_entries FOR SELECT TO mochi_merchant_read
  USING (account_id IN (SELECT id FROM accounts WHERE merchant_id = current_merchant_id()));
