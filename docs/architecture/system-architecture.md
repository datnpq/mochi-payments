# System architecture: payments, ledger and payouts

Status on 2026-12-24: the PostgreSQL schema, ledger, payout state machine and AI-credit billing in this repository run and are tested against PostgreSQL 16. The external vendors named here are planned. No acquirer, tax, KYB or payout contract is signed, and no adapter for them exists yet.

Contents: [1 Overview](#1-overview) · [2 Components](#2-components) · [3 Checkout](#3-checkout-and-capture) · [4 Webhooks](#4-webhooks) · [5 Ledger](#5-ledger) · [6 Settlement](#6-settlement-and-reconciliation) · [7 Payouts](#7-payouts-to-vietnam-india-and-indonesia) · [8 AI credits](#8-ai-credits) · [9 Failures](#9-failure-modes) · [10 Card data](#10-card-data-and-pci-scope) · [11 Network monitoring](#11-card-network-monitoring-and-mids) · [12 Operations](#12-observability-and-service-targets) · [13 Delivery plan](#13-delivery-plan) · [14 Open points](#14-open-points) · [15 Sources](#15-sources)

## 1. Overview

Mochi Payments Inc. is the seller to the buyer. It charges the buyer, owes the tax, and buys the product from the vendor. Every sale is therefore one receivable from the acquirer and three obligations: tax, the vendor's price, and Mochi's own fee.

```mermaid
flowchart LR
  Buyer --> Checkout
  Checkout -->|card fields served by the acquirer| Acquirer
  Checkout --> API[Payments API]
  API --> Tax[Tax engine]
  API --> Shield[Kiba Shield]
  API --> Acquirer
  Acquirer -->|signed webhooks| Inbox[(webhook_inbox)]
  Inbox --> Workers
  Workers --> Ledger[(PostgreSQL ledger)]
  API --> Ledger
  Ledger --> Outbox[(outbox)]
  Outbox --> Workers
  Acquirer -->|settlement cash| Bank[Operating account]
  Acquirer -->|settlement report| Recon[Reconciliation]
  Bank --> Recon
  Recon --> Ledger
  Workers --> Payout[Payout provider]
  KYB[KYB provider] --> API
  Payout --> Vendor[Vendor bank account]
```

Four rules shape the design:

1. **PostgreSQL is the system of record.** Vendor dashboards and acquirer balances are inputs to reconciliation, never the source of a balance.
2. **No external call happens inside a database transaction.** State is committed first, then the call is made with an idempotency key taken from that state.
3. **Money is integer minor units and rates are decimal strings.** No floating point is used.
4. **The ledger only grows.** A correction is a new transaction.

## 2. Components

| Component | Responsibility | Planned vendor | State in this repository |
|---|---|---|---|
| Payments API | Orders, tax quote, risk decision, capture, refunds | - | Ledger functions only |
| Ledger | Double-entry postings and balances | PostgreSQL 16 | `db/migrations/0001_core_ledger.sql`, `src/ledger/` |
| AI billing | Credit packs, metering, holds, auto-recharge | - | `src/billing/` |
| Acquiring | Authorisation, capture, disputes, settlement | Adyen, Checkout.com | Interface below |
| Tax engine | Quote before payment, record after capture, data for returns | Anrok or Avalara | Interface below |
| Kiba Shield | Risk decision before and after authorisation | In-house rules and acquirer signals | Interface below |
| KYB | Company, owner and sanctions checks | Sumsub | Status fields on `merchants` |
| Payouts | Conversion and bank transfer | Airwallex, Wise | State machine in `src/ledger/payouts.ts` |
| Tax forms | W-8 and W-9 collection | - | `src/tax/`; payouts require `tax_form_status = 'valid'` |

Each vendor sits behind an adapter, so acquirers can be replaced or run in parallel:

```ts
interface AcquirerAdapter {
  authorize(r: { idempotencyKey: string; paymentMethodRef: string; amountMinor: bigint; currency: Currency;
                 initiator: 'buyer' | 'merchant'; threeDS: 'required' | 'if_needed' }): Promise<AuthResult>;
  capture(r: { idempotencyKey: string; acquirerPaymentId: string; amountMinor: bigint }): Promise<void>;
  cancel(r: { idempotencyKey: string; acquirerPaymentId: string }): Promise<void>;
  refund(r: { idempotencyKey: string; acquirerPaymentId: string; amountMinor: bigint }): Promise<void>;
  submitEvidence(r: { acquirerDisputeId: string; documents: EvidenceDocument[] }): Promise<void>;
  verifyWebhook(headers: Headers, rawBody: Buffer): VerifiedEvent[];      // throws when the signature is wrong
  settlementLines(batchRef: string): AsyncIterable<SettlementLine>;
}
interface TaxAdapter {
  quote(order: TaxableOrder): Promise<{ taxMinor: bigint; quoteRef: string; jurisdiction: string }>;
  commit(r: { transactionRef: string; order: TaxableOrder; taxMinor: bigint }): Promise<void>;  // same ref = same record
  reverse(r: { transactionRef: string; refundRef: string; grossMinor: bigint; taxMinor: bigint }): Promise<void>;
}
interface RiskAdapter {
  preAuth(signals: CheckoutSignals): Promise<{ action: 'allow' | 'require_3ds' | 'block'; reasons: string[] }>;
  postAuth(signals: CheckoutSignals, auth: AuthResult): Promise<{ action: 'capture' | 'review' | 'cancel'; reasons: string[] }>;
}
interface PayoutAdapter {
  quote(r: { source: 'USD'; target: Currency; sourceMinor: bigint }): Promise<{ midRate: string; quoteId: string; expiresAt: Date }>;
  create(r: { idempotencyKey: string; quoteId?: string; beneficiaryRef: string; targetMinor: bigint; purpose: string; reference: string }): Promise<{ providerPayoutId: string }>;
  verifyWebhook(headers: Headers, rawBody: Buffer): VerifiedEvent[];
}
```

Anrok documents this same split: `createEphemeral` estimates without saving, `createOrUpdate` stores the final transaction, and a refund is a negative transaction [S1].

## 3. Checkout and capture

```mermaid
sequenceDiagram
  participant B as Buyer
  participant C as Checkout
  participant A as Payments API
  participant T as Tax engine
  participant K as Kiba Shield
  participant Q as Acquirer
  participant L as Ledger
  B->>C: Opens product, enters country and email
  C->>A: Create order
  A->>T: Quote tax
  T-->>A: Tax and jurisdiction
  A-->>C: Total, seller name, terms
  B->>C: Enters card in acquirer-hosted fields and pays
  C->>A: Pay with payment method reference
  A->>K: Pre-authorisation decision
  alt block
    A-->>C: Declined, nothing sent to the acquirer
  else allow or require 3DS
    A->>Q: Authorise with manual capture
    Q-->>B: 3DS challenge when needed
    Q-->>A: Authorised, with AVS, CVC and 3DS results
    A->>K: Post-authorisation decision
    alt cancel
      A->>Q: Cancel authorisation
    else capture
      A->>Q: Capture
      Q-->>A: Capture confirmed by webhook
      A->>L: recordCapture
      A->>T: Commit tax transaction
      A-->>B: Access, receipt and invoice
    end
  end
```

- **Quote before the button.** The buyer sees the total and the tax before paying. If the tax engine is down, checkout stops. Guessing the rate would leave Mochi owing the difference, because Mochi is the taxpayer.
- **Where Mochi may sell.** A country is enabled in checkout only when Mochi is registered there or advisers confirm that no registration is needed. Registrations do not exist yet.
- **Two risk decisions.** Before authorisation, Kiba Shield uses device, network, email and velocity signals. It can block or require 3DS. After authorisation it also has the issuer's answers, and it can cancel before capture. A cancelled authorisation creates no chargeback and no card refund.
- **Access after capture.** The receipt and licence are sent from the outbox after the ledger commit.
- **Subscriptions.** The first payment is authenticated and stores the card with the buyer's consent. Renewals are merchant-initiated and refer to that first transaction. The issuer can still ask for authentication; the subscription then becomes past due and the buyer gets a link.

## 4. Webhooks

One endpoint per provider reads the raw body, verifies it, stores it in `webhook_inbox`, and returns `200`. Processing happens afterwards.

| Provider | Verification according to its documentation |
|---|---|
| Adyen, standard webhooks | HMAC-SHA256, Base64, in `additionalData.hmacSignature`. It covers eight fields joined with `:`, in this order: `pspReference`, `originalReference`, `merchantAccountCode`, `merchantReference`, `value`, `currency`, `eventCode`, `success`. Other webhook types sign the raw body and use the `hmacsignature` header [S2] |
| Checkout.com | HMAC-SHA256 of the body in `Cko-Signature`; failed deliveries are resent up to eight times [S3] |
| Airwallex | HMAC-SHA256, hex, of `x-timestamp` followed by the raw body, in `x-signature` [S4] |
| Sumsub | Digest of the raw body in `x-payload-digest`; the algorithm is named in `X-Payload-Digest-Alg` [S5] |

Rules for all of them:

- Compare signatures in constant time. Accept the old and the new key during a rotation. Reject Airwallex events older than five minutes.
- Adyen standard signatures cover only those eight fields. Other fields in the message are treated as hints and confirmed through the API or the settlement report before money moves.
- `(provider, event_id)` is unique, so a repeated delivery is dropped. Adyen has no single event id for standard webhooks; use `pspReference:eventCode:success`.
- Order is not guaranteed. Handlers lock the payment row and check its state. A chargeback that arrives before its capture is retried with backoff.
- Workers claim rows with `FOR UPDATE SKIP LOCKED`, back off from 30 seconds to 6 hours, and mark a row `dead` after 12 attempts, which pages the on-call engineer.
- Payloads are kept for 13 months, then deleted. They must never contain a full card number or CVC.

## 5. Ledger

### 5.1 What the database enforces

| Rule | Mechanism |
|---|---|
| Debits equal credits per transaction and currency | Deferred constraint triggers on headers and lines, checked at `COMMIT` |
| No change or deletion | Triggers reject `UPDATE`, `DELETE` and `TRUNCATE`, also in replica mode; the service role has no such grants |
| No new line on an old transaction | Insert trigger compares the creating transaction id and timestamp |
| Line currency equals account currency | Composite foreign key `(account_id, currency)` |
| Balance always equals the lines | A statement trigger updates balances with the insert; direct updates are rejected |
| Pending, reserve and payouts in transit never go below zero | Check constraint, by account type |
| Same request, same result | Unique idempotency key and a request hash; the same key with other data is an error |

Limits of these controls: a superuser or the table owner can disable triggers. Migrations therefore run as an owner that no service uses, and a daily job exports `account_balance_drift`, `trial_balance` and a hash of the day's lines to storage the database administrators cannot change.

Roles: `mochi_app` posts, `mochi_analyst` reads, and `mochi_merchant_read` sees one vendor through row-level security on `app.merchant_id`. A vendor never sees Mochi's revenue or cost lines.

### 5.2 Accounts

| Account | Kind | Normal side | Meaning |
|---|---|---|---|
| `pending`, `available`, `rolling_reserve` | Liability, per vendor | Credit | Owed to the vendor. `available` can be negative: the vendor then owes Mochi |
| `tax_payable` | Liability | Credit | Tax owed, in the currency it was collected in |
| `payout_in_transit` | Liability | Credit | Instructed payouts, in the payout currency |
| `acquirer_receivable` | Asset | Debit | Owed by the acquirer, including any reserve the acquirer keeps |
| `cash_operating`, `cash_payout_provider` | Asset | Debit | Bank account and prefunded payout balance |
| `tax_recoverable` | Asset | Debit | Tax on chargebacks until relief is decided |
| `platform_revenue`, `fx_revenue`, `chargeback_fee_revenue` | Revenue | Credit | Mochi Fee, conversion spread, US$15 fee |
| `processing_cost`, `dispute_loss` | Expense | Debit | Acquirer and provider fees; tax without relief |
| `fx_gain_loss` | Revenue | Credit | Difference between booked and executed rates |
| `fx_clearing` | Clearing | Debit | Links two currencies; its balance is the open currency position |

These are operational accounts. How Mochi reports revenue (gross as principal or net) is a decision for its accountants under ASC 606. The ledger keeps enough detail for either.

### 5.3 Worked example: a US$30.00 sale

The buyer pays $30.00, of which $5.00 is tax. The vendor is in the Standard tier. The $1.20 acquirer cost and the exchange rate of 26,000 are arbitrary figures for the example. All amounts are US cents.

| Step | Debit | Credit |
|---|---|---|
| **Capture** | `acquirer_receivable` 3000 | `tax_payable` 500 · `platform_revenue` 175 · `rolling_reserve` 125 · `pending` 2200 |
| **Acquirer cost** | `processing_cost` 120 | `acquirer_receivable` 120 |
| **Settlement** | `cash_operating` 2880 | `acquirer_receivable` 2880 |
| **7 days after settlement** | `pending` 2200 | `available` 2200 |
| **60 days after settlement** | `rolling_reserve` 125 | `available` 125 |

- Fee: 3000 × 4.5% + 40 = 135 + 40 = **175**. It applies to the total including tax.
- Reserve: 2500 × 5% = **125**. It applies to the sale net of tax.
- Pending: 2500 − 175 − 125 = **2200**. The vendor receives $23.25 in total.

`test/ledger/lifecycle.test.ts` runs four of these sales up to a payout in VND, with other cost figures, and ends with every clearing and vendor account at zero.

**Payout.** The minimum payout is $50.00, so take three released sales: 3 × 2325 = 6975. The prior-month volume is below $10,000, so the spread is 1.0%: 69.75, rounded half-up to 70.

| Step | Debit | Credit |
|---|---|---|
| **Payout created**, USD | `available` 6975 | `fx_revenue` 70 · `fx_clearing` 6905 |
| **Payout created**, VND | `fx_clearing` 1,795,300 | `payout_in_transit` 1,795,300 |
| **Payout confirmed**, VND | `payout_in_transit` 1,795,300 | `fx_clearing` 1,795,300 |
| **Payout confirmed**, USD | `fx_clearing` 6905 | `cash_payout_provider`, the amount the provider took; the difference goes to `fx_gain_loss` |

**Reversals of the same $30.00 sale**

| Event | Debit | Credit |
|---|---|---|
| **Full refund** before release | `pending` 2200 · `rolling_reserve` 125 · `available` 175 · `tax_payable` 500 | `acquirer_receivable` 3000 |
| **Chargeback** before release | `pending` 2200 · `rolling_reserve` 125 · `available` 175 · `tax_recoverable` 500 | `acquirer_receivable` 3000 |
| **Chargeback fee** | `available` 1500 | `chargeback_fee_revenue` 1500 |
| **Chargeback won** | `acquirer_receivable` 3000 | `available` 2500 · `tax_recoverable` 500 |

The tables assume that the vendor has no other available balance. If it has one, that balance is used before the reserve, as Section 10.5 of the Merchant Agreement requires. The fee is not returned, so after a full refund the vendor owes $1.75. After a won chargeback the sale is returned but the $15.00 fee stays.

Partial refunds are calculated on the running total, so any series of them ends at exactly the original tax and net amounts.

### 5.4 Sales in other currencies

Vendor balances are in US dollars. The schema allows only USD there, because the fixed fee, the payout minimum and the chargeback fee are dollar amounts. A €30.00 sale with €5.00 tax at 1.10 posts as follows:

| Currency | Debit | Credit |
|---|---|---|
| EUR | `acquirer_receivable` 3000 | `tax_payable` 500 · `fx_clearing` 2500 |
| USD | `fx_clearing` 2750 | `platform_revenue` 189 · `rolling_reserve` 138 · `pending` 2423 |

The tax stays in euro because it is owed in euro. Refunds use the rate stored at capture. When the acquirer settles in dollars and the euro tax has been paid, what remains in `fx_clearing` is the real exchange result, and `recordFxResult` moves it to `fx_gain_loss`. Finance reviews the open position daily.

### 5.5 Capacity

On a 4-core development container, with 20 parallel clients and the database on the same machine, `recordCapture` reached about 215 captures per second. Deductions from one single wallet reached about 450 per second. These are rough indications and not a load test.

The limit is the row lock on shared accounts such as `platform_revenue`. The numbers are far above launch needs. When they are not, split the shared platform accounts into several rows per currency and sum them when reading.

## 6. Settlement and reconciliation

```mermaid
flowchart TD
  R[Acquirer settlement report] --> P[Parse lines and match by acquirer payment id]
  P --> C[recordAcquirerCost for each fee line]
  C --> S[recordSettlement starts the 7-day pending period]
  B[Bank statement] --> M{Cash equals batch?}
  S --> M
  M -->|yes| D[Batch closed]
  M -->|no| X[Exception queue]
  P -->|unmatched line| X
```

Four checks run daily:

1. **Acquirer to ledger:** every report line has one posting, and every capture older than five days appears in a report.
2. **Bank to ledger:** `cash_operating` and `cash_payout_provider` equal the statements.
3. **Ledger to itself:** `trial_balance` shows zero difference and `account_balance_drift` returns no rows. Any other result stops payouts automatically.
4. **Tax to ledger:** totals per jurisdiction in the tax engine equal the movements in `tax_payable`.

`recordSettlement` refuses a batch whose cash differs from its receivable, so an unexplained fee cannot disappear into a rounding account. The exception queue has an owner and an age for every item. Items older than two business days are escalated.

An acquirer will probably keep a reserve from Mochi itself. That money stays in `acquirer_receivable`, while the vendor's 7 days start according to the Merchant Agreement. The gap needs working capital and must be in the cash forecast before launch.

## 7. Payouts to Vietnam, India and Indonesia

```mermaid
stateDiagram-v2
  [*] --> created: monthly run, balance debited
  created --> submitted: provider accepted
  created --> failed: provider refused
  submitted --> paid: provider confirmed
  submitted --> failed: rejected before payment
  paid --> returned: returned by the beneficiary bank
  failed --> [*]
  returned --> [*]
```

The payout run on the 10th of each month takes vendors with at least US$50 available at 00:00 UTC that day. If New York banks are closed, the money is sent on their next open day, with the same cut-off. It requires an active account, approved KYB, a valid tax form, a verified beneficiary and no block. Creating the payout and debiting the balance is one database transaction, so two runs cannot pay the same balance. The provider call follows, with the payout id as idempotency key. A timeout is resolved by asking the provider for that key. It is never resolved by creating a second payout.

### 7.1 Vietnam: do not launch VND payouts to exporters yet

**This affects the product promise.** On 26 November 2026, VCCI republished an answer of the State Bank of Vietnam (SBV) to a Vietnamese software company. The company received service-export income through an Airwallex account in Singapore and then VND through a Vietnamese payment intermediary. The SBV answered that bringing export income home in VND through a payment intermediary does not comply with foreign exchange rules. The company must transfer all of it to a foreign currency account at an authorised credit institution in Vietnam. The SBV also said that it has not licensed any payment intermediary named Airwallex. It cited Article 7(2) and 7(3) of the Foreign Exchange Ordinance [S6]. The SBV's website states the same rule for residents [S7].

| Vendor | Design |
|---|---|
| Vietnamese company or registered business | Pay **USD by SWIFT to its foreign currency account** at a Vietnamese bank. No Mochi conversion and no FX spread. The vendor sells the dollars to its own bank. Set `payout_currency = 'USD'` |
| Vietnamese individual | Same route by default. Whether an individual may receive VND from a foreign payer's provider needs written advice from Vietnamese counsel; no source reviewed here settles it |
| Local VND payout | Stays switched off until counsel and the payout provider confirm a compliant route in writing |

Technical facts for the VND rail, for use if it is approved: Airwallex lists a maximum of VND 499,999,999 and a minimum of VND 10,000 for each local transfer, and it may ask for more information above VND 2.4 billion per beneficiary per day [S8]. Wise lists the same maximum, supports business accounts with a VND 50,000 minimum, and excludes six banks [S9].

Mochi supplies the vendor with a document pack for its bank: the Merchant Agreement, a monthly statement with sales, fees and payouts, and a payment reference on every transfer. Banks set their own lists, so the vendor should ask its bank before the first payout.

### 7.2 India

- The Reserve Bank of India ended the SOFTEX form on 1 October 2026. Non-individual software exporters outside special economic zones now file an Export Declaration Form (EDF) with an authorised dealer bank or STPI [S10].
- Software exporters have 30 days after the end of the invoice month. For other services, the EDF may also be filed on or before the date of receipt. A non-individual service exporter that receives more than ₹10 lakh in one remittance must file **before** its account is credited [S10].
- Up to ₹10 lakh, and for resident individuals, this pre-credit rule does not apply. Details given to the bank count as the declaration for resident individuals [S10].
- Every inward remittance has a purpose code. P0802 (software consultancy and implementation) and P0807 (off-site software exports) are the usual candidates. Published guidance on choosing between them still refers to SOFTEX [S11]. The vendor's bank decides, and Mochi stores the answer on the beneficiary.
- Airwallex offers local INR transfers with account number and IFSC and lists no amount limit [S12]. Before launch, confirm that this rail gives the vendor an inward remittance record its bank accepts for exports.

Design: ask Indian vendors for entity type, purpose code and bank contact during onboarding. Warn a company before a payout above ₹10 lakh so that it can file first. Never split a transfer to stay under the limit.

### 7.3 Indonesia

- Airwallex lists IDR 300 million per local transfer and IDR 1 billion for named banks [S13]. IDR has two decimals in ISO 4217, but banks pay whole rupiah, so the adapter rounds down to whole rupiah **before** quoting.
- Bank guides describe a mandatory purpose code of `1` plus three characters for money received in Indonesia, and a code for the relationship between payer and beneficiary [S14].
- Bank Indonesia requires supporting documents for large outgoing transfers. This research found no confirmed equivalent threshold for incoming ones. Confirm it with the payout bank. Until then, keep invoice and agreement ready for every payout.

### 7.4 Common to all three

- Airwallex transfers need a `reason` from a fixed list, for example `technical_services`, `professional_business_services` or `goods_purchased` [S15]. The value must match how the Merchant Agreement and the tax forms describe the payment. Tax counsel chooses it once per country.
- Required beneficiary fields come from the provider's schema for the country and are not hard-coded.
- Changing bank details requires a second factor, a notice to the old contact address, and a 72-hour payout delay.
- Beneficiary name must match the verified legal name. Mismatches go to manual review.

## 8. AI credits

A credit pack is a normal sale by Mochi: tax, fee and reserve apply when it is bought. Credits belong to one buyer and one vendor's product. They cannot be transferred, cashed out or used elsewhere, except for the refund of unused purchased credits. This closed loop reduces stored-value and money-transmission risk; counsel must confirm the result.

- **Units.** One credit is 10¹² picocredits. A price in credits per million tokens becomes a whole number per token, so usage costs are exact and never rounded.
- **Prices.** Separate prices exist for input, cached input, cache writes, output and a flat price per call. A price change is a new row with a start time.
- **Deduction.** The wallet row is locked, the usage event is stored under its idempotency key, and lots are drawn in order: promotional first, then the oldest purchase. The database rejects a negative wallet and any balance that differs from the sum of its lots.
- **Streaming.** `placeHold` reserves the maximum cost before the call. `settleHold` charges the actual tokens. If usage exceeds hold and balance, the rest is recorded as a shortfall for the vendor to see, and the wallet stops at zero.
- **Refunds.** Within 14 days of purchase the unused share is refunded with its tax. Credits in a running call stay reserved. Mandatory law can extend the period.
- **Accounting split.** The money ledger records the sale. Credit use moves units only. Whether revenue is recognised at sale or at use is an accounting question that the usage events can answer later.

```mermaid
stateDiagram-v2
  [*] --> pending: balance below threshold, under monthly cap
  pending --> processing: worker calls the acquirer
  pending --> canceled: consent withdrawn
  processing --> succeeded: credits added
  processing --> failed: declined
  processing --> requires_action: issuer asks for authentication
  processing --> processing: unknown result, same key again
  requires_action --> succeeded: buyer confirms
  requires_action --> canceled: no answer in 24 hours
```

Auto-recharge needs a stored consent with the exact terms, amount, cap, card and time. One attempt can be open per wallet, enforced by a unique index. A soft decline waits 1 hour, then 24 hours; the third pauses recharging. A lost card, a closed account or a withdrawn authorisation pauses at once. A payment that succeeds late is always credited.

## 9. Failure modes

| Failure | Effect | Response |
|---|---|---|
| Acquirer times out on authorisation | Unknown result | Retry with the same key, then ask by reference. Adyen keeps keys for at least 7 days and returns the first result for a repeated key; keys are limited to 64 characters and are not shared between regions [S16] |
| Capture succeeded, ledger write failed | Buyer charged, no posting | The webhook and the daily report both lead to `recordCapture`; the second one is a replay |
| Tax engine down before payment | No total | Checkout stops and shows an error |
| Tax commit fails after capture | Return would be incomplete | Outbox retries; the sale stands; daily check 4 finds gaps |
| Kiba Shield down or slow | No decision | Continue with the acquirer's own risk rules and require 3DS; never approve without any check |
| Duplicate or reordered webhook | Double posting risk | Unique event id, idempotency key, row lock, state check |
| Payout provider times out | Unknown result | Payout stays `created`; ask by key; no second payout |
| Payout returned after success | Vendor unpaid | `returnPayout` restores the full amount; the vendor corrects the bank details |
| Refund fails at the acquirer | Buyer unpaid | `resolveRefund` or `failCreditRefund` restores the balances; support arranges another method |
| Vendor balance negative | Credit risk for Mochi | Offset against later sales and reserve, then invoice |
| Deadlock or serialisation failure | Transaction aborted | `withTx` retries up to five times |
| Database failover | Writes stop briefly | Synchronous replica; captures wait in the webhook inbox of the provider and are resent |
| Acquirer closes the account | No processing | Second acquirer, cards in a portable vault, vendors told the same day |

Recovery targets: no committed ledger data lost (synchronous replica in a second zone), service back within one hour, and a restore test every quarter. After a restore into a new cluster, postings continue safely because the append check compares the timestamp as well as the transaction id.

## 10. Card data and PCI scope

- **Checkout** uses fields served by the acquirer in an iframe. Mochi's servers receive a token, never a card number.
- **Questionnaire.** SAQ A no longer lists requirements 6.4.3 and 11.6.1, but since 31 March 2025 the merchant must confirm that its site is not susceptible to script attacks that could affect its e-commerce systems [S17]. Mochi therefore keeps a script inventory and a strict content security policy on checkout pages. The acquirer decides which questionnaire applies. As a reseller operating a service for many vendors, Mochi may be asked for more.
- **Import from Lemon Squeezy.** Mochi's own servers must never receive the exported file. Stripe exports card data only to a PCI DSS Level 1 processor. It asks for the Attestation of Compliance or the Visa registry entry and for a PGP key of at least 4096 bits hosted on the processor's domain [S18]. So the receiver is a Level 1 vault or the acquirer. Adyen documents an import process with its own PGP key [S19].
- **Vault choice.** A vault that is independent of the acquirer costs more but keeps the cards usable if an acquirer leaves.
- **Gate.** Lemon Squeezy must accept Mochi, through that vault or acquirer, as the named destination. This is not confirmed.
- Database columns hold tokens only. Logs and webhook payloads are scanned for card-number patterns.

## 11. Card network monitoring and MIDs

All vendors sell through Mochi's merchant accounts, so one bad vendor can harm all others.

| Programme | Published merchant level | Note |
|---|---|---|
| Visa VAMP, excessive | 150 basis points and at least 1,500 fraud reports plus disputes a month, since 1 April 2026 in the US, Canada, EU and Asia-Pacific | Fraud reports count even without a dispute [S20] |
| Mastercard ECM | About 1.5% and 100 chargebacks a month | Divides by the previous month's sales. Secondary sources differ on details; the acquirer confirms [S20] |
| Merchant Agreement | Warning at 0.50%; suspension or termination above 0.75% with at least 5 chargebacks | Same-month sales; view `merchant_chargeback_ratio` |

- Ratios are calculated daily for each vendor, product, MID, network and card country. Fraud reports are tracked separately from chargebacks.
- Low volume makes percentages jump: one chargeback on 50 sales is 2%. Alerts use count and ratio together.
- MIDs are separated by region and business model (one-time software, subscriptions, AI credits) with the acquirer's agreement. Descriptors name Mochi and the product.
- Splitting volume over MIDs to stay below a programme limit is forbidden. Networks treat it as evasion, and it can lead to Mochi being listed as a terminated merchant.
- A vendor can be stopped alone, by blocking new sales and payouts, without touching others.

## 12. Observability and service targets

Every request carries a trace id from checkout to ledger, outbox and provider call. Structured logs contain ids and amounts, not names, emails or card data.

These are targets. Nothing has been measured in production.

| Service | Target |
|---|---|
| Checkout and payment API | 99.95% of valid requests per month |
| Usage deduction | 99.9%; 95% of calls under 50 ms on the server |
| Risk decision | 95% under 300 ms, hard limit 800 ms |
| Capture posted after confirmation | 99% within 60 seconds |
| Outbox delivery to vendors | 99% of first attempts within 60 seconds |
| Payouts sent on the scheduled day | 99% |
| Reconciliation breaks older than 2 business days | 0 |
| Ledger difference or balance drift | 0; any other value stops payouts and pages |

Alerts at once: ledger difference, dead webhook, payout stuck in `created` for 30 minutes, authorisation rate 10 points below its 7-day average, or a vendor crossing a contract threshold.

## 13. Delivery plan

Lemon Squeezy stops processing on **31 March 2027**, 97 days after the date of this document. It says a full migration can take up to 8 weeks. Eight weeks before the end date is **3 February 2027**. A seller who starts later is taking a risk.

The software is not the critical path. A new company without processing history needs an acquirer that accepts a reseller of many vendors' products. Lead time is unknown, and several weeks to several months is a reasonable planning range. It could end after 31 March.

| Phase | Dates | Work | Must be true to continue |
|---|---|---|---|
| 0. Dependencies | 24 Dec to 15 Jan | Apply to at least two acquirers with the full reseller description. Contact a Level 1 vault. Ask Lemon Squeezy about naming the destination. Brief Vietnamese FX counsel and tax advisers | An acquirer has accepted the application for review |
| 1. Integration | 4 Jan to 5 Feb | Adapters in sandbox, checkout, tax quote and commit, webhook workers, KYB, reconciliation | End-to-end sandbox sale, refund, chargeback and payout reconcile |
| **Gate A** | **3 Feb** | Decide on migration promises | **Written acquirer approval, card import destination confirmed, tax registrations in place for the countries to be opened** |
| 2. Pilot | 8 Feb to 26 Feb | At most ten vendors, new sales only, low caps, manual payout approval | Two clean weekly closes; no unexplained break |
| 3. Migration | 1 Mar to 26 Mar | Card imports in waves; each subscription is charged by exactly one platform | Trial charge succeeds for each wave |
| 4. Freeze | 27 Mar to 7 Apr | No releases except fixes; daily reconciliation with vendors | - |
| 5. Hardening | From April | Second acquirer live, external penetration test, more payout routes | - |

**If Gate A fails:**

1. Tell every waiting vendor on the same day. Recommend that they move their subscriptions to a provider that accepts them now. A lost customer is better than lost renewals.
2. Do not process through another company's merchant account or a founder's account. That is transaction laundering.
3. Offer what needs no acquiring: catalogue export, migration planning, and AI-credit metering on top of the vendor's chosen provider.
4. If a vault contract exists, vendors can have their cards sent to that vault. They then stay portable and can be used when an acquirer approves. The export expires 30 days after it is ready, so request it only with a confirmed receiver.
5. Launch later with new sales. The March deadline is a marketing opportunity and not a condition for the business.

## 14. Open points

| Point | Owner | Blocks |
|---|---|---|
| Acquirer approval of the reseller model | Founders | Launch |
| Lemon Squeezy and Stripe acceptance of the card destination | Founders, vault | Subscription migration |
| Compliant payout route for Vietnamese exporters and individuals | Vietnamese counsel, payout provider | VND payouts and related marketing claims |
| Tax registrations before the first sale in each country | Tax advisers | Opening countries |
| Payment characterisation, for `reason` codes and US withholding | Tax counsel | First payout |
| Correction of a Mochi Fee charged through Mochi's own error | Finance | The ledger type `adjustment` exists; the approval process does not |
| Expiry of promotional and subscription credits | Product | The Buyer Terms allow it; the code does not implement it, so credits do not expire |

## 15. Sources

Read on 2026-12-24. Provider limits change, so check them again during integration.

- [S1] Anrok API: <https://apidocs.anrok.com/tutorials/api-integration-overview>, <https://apidocs.anrok.com/tutorials/self-checkout/faq>
- [S2] Adyen HMAC: <https://docs.adyen.com/development-resources/webhooks/secure-webhooks/verify-hmac-signatures>
- [S3] Checkout.com webhooks: <https://www.checkout.com/docs/developer-resources/event-notifications/receive-webhooks>
- [S4] Airwallex webhooks: <https://www.airwallex.com/docs/developer-tools/webhooks/listen-for-webhook-events>
- [S5] Sumsub webhooks: <https://docs.sumsub.com/docs/webhook-manager>
- [S6] VCCI, republishing the Government newspaper, 26 November 2026 (Vietnamese): <https://vcci.com.vn/tin-tuc/xuat-khau-dich-vu-co-duoc-nhan-tien-qua-to-chuc-trung-gian-thanh-toan>
- [S7] State Bank of Vietnam, page dated 2015: <https://sbv.gov.vn/en/w/sbvwebapp01sbv073513-1>
- [S8] Airwallex, Vietnam: <https://www.airwallex.com/docs/payouts/payout-network/bank-accounts/viet-nam>
- [S9] Wise, VND: <https://wise.com/help/articles/2932336/guide-to-vnd-transfers>
- [S10] Reserve Bank of India FAQ: <https://www.rbi.org.in/scripts/FS_FAQs.aspx?Id=181>
- [S11] Winvesta on P0802 and P0807 (secondary): <https://www.winvesta.in/blog/businesses/p0807-purpose-code-complete-guide-for-indian-software-exporters>
- [S12] Airwallex, India: <https://www.airwallex.com/docs/payouts/payout-network/bank-accounts/india>
- [S13] Airwallex, Indonesia: <https://www.airwallex.com/docs/payouts/payout-network/bank-accounts/indonesia>
- [S14] BNP Paribas currency guide, Indonesia (secondary, read through search results): <https://cashmanagement.bnpparibas.com/atlas-countries/indonesia>
- [S15] Airwallex, create a transfer: <https://www.airwallex.com/docs/payouts/transfers/create-a-transfer>
- [S16] Adyen idempotency (read through search results): <https://docs.adyen.com/development-resources/api-idempotency>
- [S17] PCI Security Standards Council on SAQ A (read through search results): <https://blog.pcisecuritystandards.org/important-updates-announced-for-merchants-validating-to-self-assessment-questionnaire-a>
- [S18] Stripe data export: <https://docs.stripe.com/get-started/data-migrations/pan-export>
- [S19] Adyen data import (read through search results): <https://docs.adyen.com/development-resources/migrating-payment-data>
- [S20] Checkout.com and Merchant Risk Council on VAMP, and secondary sources on ECM (read through search results): <https://support.checkout.com/hc/en-us/articles/26990138066450>, <https://merchantriskcouncil.org/learning/resource-center/member-news/blog/2026/stricter-vamp-ratio-thresholds-are-now-in-effect-heres-how-to-stay-compliant>
