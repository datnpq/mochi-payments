# Mochi Payments

Merchant of record for software and AI sellers in Asia. **Pre-launch: nothing here processes real payments yet.** The legal documents are drafts for review by licensed counsel.

| Area | Where |
|---|---|
| Merchant Agreement, Buyer Terms, W-8/W-9 onboarding spec | `docs/legal/` |
| Payment, ledger and payout architecture | `docs/architecture/system-architecture.md` |
| Lemon Squeezy migration spec and email copy | `docs/migration/` |
| PostgreSQL schema: ledger, credits, payouts, catalogue, migration | `db/migrations/` |
| Double-entry ledger | `src/ledger/` |
| AI credit wallets, metering, auto-recharge | `src/billing/` |
| Tax form validation and withholding decisions | `src/tax/` |
| Lemon Squeezy import and subscription cutover | `src/migration/` |
| Waitlist page (Vietnamese and English) and form Worker | `web/` |

## Run the tests

Requires Node 22+ and PostgreSQL 15+. Tests create and drop their own databases on the server in `TEST_DATABASE_URL`.

```bash
npm ci
```

```bash
npm run typecheck
```

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test
```

```bash
node --test web/worker/
```

The waitlist page is generated: edit `web/src/content.mjs`, then run `node web/src/build.mjs`.

## Not built yet

- Live adapters for the acquirer, tax engine, KYB, payouts, card vault and email. These are interfaces only.
- Recurring billing after a migrated subscription's first Mochi charge.
- Webhook and outbox workers, and AI credit expiry.

Investor, strategy, intercompany and fraud-policy files stay in `private/`, which is gitignored because this repository is public.
