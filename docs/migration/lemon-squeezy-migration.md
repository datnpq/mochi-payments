# Lemon Squeezy migration engine

Status: design and reference implementation, 24 December 2026. Lemon Squeezy (LS) facts were read from its public documentation on that date; sources are in section 14.

LS stops processing all transactions, renewals included, on **31 March 2027**, and says it cannot extend the date [1]. That is 97 days from this document's date. LS recommends starting by mid-January 2027 and allowing four to eight weeks [2].

## 1. What "one click" covers

One click connects the store and imports the **catalogue and customers**. It does not move saved cards. The LS API key cannot read card data, so saved cards travel separately: the seller authorizes the transfer through LS, Stripe exports the cards, and a certified vault receives them.

| Item | How it moves | Who acts |
|---|---|---|
| Products, variants, prices, old prices of existing subscribers | API key, automatic | Seller pastes the key |
| Discount codes, with scope, limits and redemptions already used | API key, automatic | Nobody |
| Customers and their marketing choice | API key, automatic | Nobody |
| License keys and activations | API key, automatic | Seller changes the license check in the app |
| Subscription terms: price, quantity, renewal date, trial, pause, permanent discounts | API key, automatic | Seller reviews flagged ones |
| Saved cards of card subscribers | LS form, then encrypted Stripe export to the vault | Seller submits the form and approves Stripe's email |
| PayPal subscriptions | Cannot move to any other provider [2] | Buyer adds a new payment method |
| Cash App Pay subscriptions | Move only to Stripe Managed Payments [2] | Buyer adds a new payment method |
| Apple Pay, Google Pay and Link credentials | Treated as not portable; see 9.4 | Buyer adds a new payment method |
| India-issued cards | Treated as needing the buyer's authentication | Buyer adds and authenticates the card |
| Usage-based, unpaid, past-due and open-ended paused subscriptions | Held for review | Seller decides |
| Payment history, invoices, tax documents, affiliates, email campaigns, uploaded files | Not imported | Seller downloads them before 31 March 2027, when LS access ends [1] |

**"Zero churn" is the design goal, not a promise.** Some buyers will not add a new payment method, some cards will be declined under a new merchant, and some people will use the notice to cancel. The engine guarantees narrower things: it does not knowingly charge twice for one period, it does not charge before the paid period ends, and it does not end access while the buyer is waiting for Mochi.

### Two conditions outside Mochi's control

1. **LS must accept Mochi as the named destination.** LS assesses each request [2]. Confirm this in writing before any seller is told that saved cards will move.
2. **The receiver of the card file must be PCI DSS Level 1**, with a PGP key of at least 4096 bits served over HTTPS from a domain covered by its attestation [5]. Mochi therefore needs a contracted vault or acquirer to receive the file. Mochi's own systems receive vault tokens only.

If either fails, every card subscriber goes to the re-authorization route. It uses the same engine and the same dates, and more buyers will be lost.

## 2. The seller's path

| Step | Screen | What happens | Seller effort |
|---|---|---|---|
| 1 | **Connect Lemon Squeezy** | The seller pastes an API key and picks a store. Mochi checks the key, encrypts it and registers a webhook. | About 2 minutes |
| 2 | **Preview** | A dry run writes nothing. It shows counts, how many subscribers need to act, and every item needing a decision. | Reading |
| 3 | **Import** | One button. The import can stop and resume; running it again only applies changes. | One click |
| 4 | **Review** | Each flagged item shows the reason, the LS value and the choices. | Depends on the store |
| 5 | **Move saved cards** | Guided steps for the LS form, with the text to copy. Then: approve Stripe's email. | Two short tasks, days apart |
| 6 | **Switch new sales** | New checkout links, webhooks and license endpoint. Test purchase. | Development work |
| 7 | **Tell subscribers** | Preview of each email, sender check, start date. | Approve |
| 8 | **Move subscribers** | Canary, then 10%, then the rest. A pause button is always visible. | Approve each cohort |
| 9 | **Done** | Reconciliation report. Credentials are deleted. | Download LS records |

The preview says, above the button: *"This imports your catalogue and customers. Saved cards need your approval through Lemon Squeezy. We will guide you through that next."*

## 3. Code map

| File | Responsibility |
|---|---|
| `db/migrations/0002_catalog_and_migration.sql` | Tables, constraints, row-level security |
| `src/migration/dates.ts` | Every dated rule and the last-safe-date calculation |
| `src/migration/ls-client.ts`, `ls-types.ts` | LS API client, rate limit, retries, response validation |
| `src/migration/secrets.ts` | AES-256-GCM envelope encryption, deletion of credentials |
| `src/migration/mappers.ts` | Pure field mapping and review issues |
| `src/migration/orchestrator.ts` | Connect, dry run, import, delta run, reconciliation |
| `src/migration/classifier.ts` | Route of each subscription |
| `src/migration/card-import.ts` | Vault token manifest, refusal of card numbers, matching |
| `src/migration/cutover.ts` | Cutover state machine, kill switch, rollback, opt-out |
| `src/migration/webhook.ts` | LS webhook receipt and processing |
| `src/migration/reauth.ts` | One-time links for new payment methods |
| `src/migration/dunning.ts` | Email planning and sending |

The engine makes the **first** Mochi charge. After it succeeds, the row in `subscriptions` has `billing_enabled = true` and `next_charge_at`. Later renewals belong to the recurring billing engine, which is a separate component and must be live before the canary's second renewal. `PaymentExecutor`, `TotalQuoter` and `Mailer` are interfaces to be implemented over the acquirer, the tax module and the email provider.

### Scheduled jobs

| Job | Frequency | Call |
|---|---|---|
| Delta import | Every 6 hours until cutover ends | `MigrationOrchestrator.run` |
| Cutover worker | Every minute | `CutoverEngine.tick` |
| Webhook processor | Every 10 seconds | `processWebhooks` |
| Email enrolment | Hourly | `enrolDue` |
| Email sending | Every minute | `dispatchDue` |
| Credential deletion | Daily | `purgeCredentials` |

## 4. Import

**Resumable.** Each page and the cursor behind it commit in one database transaction. A crash repeats at most one page. A lease prevents two workers from running the same job.

**Idempotent.** `migration_items` maps each LS id to one Mochi row and stores a checksum of the mapped values. An unchanged object is not written again.

**Delta runs.** LS lists have no "updated since" filter, so a delta run reads the store again and writes only differences.

**Rate limit.** LS allows 300 calls a minute [3]. The client uses at most 240 and holds for a full minute when the remaining allowance falls to 15, which leaves room for the seller's own integration.

**Nothing disappears.** Each object ends as `mapped`, `needs_review`, `skipped` or `failed`. The reconciliation report compares these counts with the totals LS returns; any difference appears as `unaccounted`.

**The key.** It is encrypted with a fresh data key, wrapped by a KMS-held key and bound to its job. It is never logged. It has to outlive the import, because LS cancellations happen during cutover. It is deleted when all cutovers have ended, and on 15 April 2027 at the latest. The seller is asked to revoke it in LS as well.

### Field mapping

**Products**

| LS | Mochi `products` | Rule |
|---|---|---|
| `name`, `slug`, `description` | `name`, `slug`, `description_html` | Description is untrusted HTML: sanitize on display |
| `large_thumb_url` | `image_url` | Copy the image to Mochi storage before LS closes |
| `status` | `status` | `draft` or `published` |

**Variants**

| LS | Mochi `variants` | Rule |
|---|---|---|
| `product_id` | `product_id` | Objects of the seller's other stores are skipped |
| `status = pending` on a sole variant | `is_default = true`, `published` | LS marks its default variant this way |
| `has_license_keys`, `license_activation_limit`, `is_license_limit_unlimited` | `has_license_keys`, `license_activation_limit` | Unlimited becomes `NULL` |
| `license_length_*`, `is_license_length_unlimited` | `license_length_value`, `license_length_unit` | Unlimited becomes `NULL` |
| `links` | `links` | Files hosted by LS must be uploaded again |

**Prices**

| LS | Mochi `prices` | Rule |
|---|---|---|
| Store `currency` | `currency` | LS shows the store currency but charges the US dollar equivalent. For stores not in US dollars, buyers will see a change. |
| `unit_price` | `unit_amount` | Integer minor units |
| `unit_price_decimal` | `unit_amount_decimal` | Usage-based prices only |
| `scheme`, `package_size`, `tiers` | Same | Tiers must be contiguous, with the last one open |
| `renewal_interval_*`, `trial_interval_*` | `interval_*`, `trial_*` | |
| `setup_fee` | `setup_fee` | New sales only; migrated subscribers are never charged it |
| Older prices of a variant | `active = false` | Kept for existing subscribers |
| VND, JPY, KRW and other currencies without cents | Held | LS documents amounts "in cents" and does not say how these currencies are scaled |

**Discounts**

| LS | Mochi `discounts` | Rule |
|---|---|---|
| `amount`, `amount_type` | `percent_bps` or `amount` | 20 percent becomes 2000 basis points |
| `duration`, `duration_in_months` | `duration`, `duration_months` | |
| `is_limited_to_products` | `discount_variants` | If any variant in scope is missing, the code is held. A restricted code never becomes a general one. |
| `max_redemptions` and redemptions so far | `max_redemptions`, `prior_redemptions` | The limit continues where it stood |

**Customers**

| LS | Mochi `customers` | Rule |
|---|---|---|
| `email` | `email` | One customer per address, ignoring case |
| `status = subscribed` | `marketing_consent = subscribed` | Any other status gives no consent. If two records disagree, the refusal wins. |
| `status = bounced` or `invalid_email` | Suppressed | The buyer cannot be notified, so the subscription is held |

**Subscriptions**

| LS | Mochi | Rule |
|---|---|---|
| `first_subscription_item.price_id`, `quantity` | `price_id`, `quantity` | The price the buyer actually has, not the current one |
| Price, quantity and permanent discounts | `recurring_subtotal` | Checked against the last paid invoice. A mismatch is held. |
| `renews_at`, `trial_ends_at`, `pause.resumes_at` | `source_paid_through` | The latest of the three |
| `billing_anchor` | `billing_anchor_day` | A plan anchored on the 31st stays on the last day of short months |
| `payment_processor`, `card_brand`, `card_last_four` | Route, matching data | See section 5 |

**License keys**

| LS | Mochi | Rule |
|---|---|---|
| `key` | `key_hash`, `key_ciphertext` | Validation uses the hash; the key is stored encrypted |
| `activation_limit`, `disabled`, `expires_at` | Same | |
| License key instances | `license_key_activations` | Instance ids are kept, so installed copies stay activated |

## 5. How each subscription is routed

| Route | Who | Next step |
|---|---|---|
| `auto` | Card on file at LS, not excluded below | Wait for the card export |
| `reauth` | PayPal, non-card methods; after the export: wallets, India-issued cards, cards that expire before the first charge | Buyer uses a one-time link |
| `hold` | Usage-based, unpaid, past-due, paused without a date, price or discount mismatch, repeating discount, buyer cannot be reached, unknown issuer country, two cards match | Person decides |
| `none` | Cancelled or expired | Nothing |

Routing has two stages because the LS API shows only the processor, brand and last four digits. Whether a card was issued in India or sits behind a wallet is known only from the vault's manifest.

## 6. Card import

```mermaid
sequenceDiagram
    autonumber
    actor S as Seller
    participant LS as Lemon Squeezy
    participant ST as Stripe
    participant V as PCI Level 1 vault
    participant M as Mochi
    S->>LS: Migration form: Mochi as new provider, authorization
    LS->>LS: Verify request
    LS->>ST: Request export for this store
    ST->>S: Email: written approval needed
    S->>ST: Approve
    Note over ST: Up to 10 business days
    ST->>V: Export encrypted to the vault's PGP key
    Note over V: Decrypt and tokenize. Export expires after 30 days.
    V->>M: Manifest: tokens, brand, last four, expiry, issuer country
    M->>M: Refuse the whole file if anything looks like a card number
    M->>M: Match by email, brand and last four
    M->>S: Report: ready, needs buyer, held, unmatched
```

- The manifest accepts a fixed list of columns. An extra column such as `number` or `cvc` is an error.
- A string of 13 to 19 digits that passes the Luhn check refuses the file before it is parsed or stored. Treat this as a PCI incident.
- LS does not expose the Stripe customer id, so matching uses email, brand and last four. If two cards match, nobody guesses; the subscription is held.
- A corrected manifest can be loaded again. Subscribers already linked are not touched.

## 7. Cutover

### Order of events for one subscription

```mermaid
sequenceDiagram
    autonumber
    participant W as Cutover worker
    participant DB as Mochi database
    participant LS as Lemon Squeezy
    participant A as Seller's app
    participant P as Acquirer
    Note over W: Notice sent at least 14 days ago, cohort released, renewal more than 24 h away
    W->>LS: GET subscription
    LS-->>W: active, renews 15 March
    W->>DB: Access extended to 18 March, state cancelling_source
    DB-->>A: subscription.moved, with accessUntil
    W->>LS: DELETE subscription (cancel at period end)
    LS-->>W: cancelled, ends 15 March
    W->>DB: state armed, paid through 15 March
    LS-->>A: subscription_cancelled, later subscription_expired
    Note over A: Ignore LS events for subscriptions already moved
    Note over W: 15 March
    W->>LS: GET subscription again
    LS-->>W: cancelled, no later end date
    W->>DB: state charging, charge row written
    W->>P: Charge with idempotency key
    P-->>W: succeeded
    W->>DB: state completed, next charge 15 April
    W->>LS: Check again after 2 days, then weekly
```

An LS cancel takes effect at the end of the period: the subscription becomes `cancelled`, `ends_at` is the end of the paid period, and the buyer keeps access until then. LS later sends `subscription_expired` [3][4].

> **The seller must do this before the canary.** An app that listens to LS webhooks will otherwise remove access when `subscription_expired` arrives. Once the app has received `subscription.moved`, it must take access from Mochi and ignore LS for that subscription.

### Safeguards

| Risk | Safeguard |
|---|---|
| Charging while LS can still renew | No charge until LS confirms the cancel, or LS has certainly stopped |
| Charging a paid period | A database trigger rejects any charge before `source_paid_through` |
| Two charges for one period | Unique index: one live charge per subscription and period |
| Crash during the charge | The charge row and its key are saved first. A retry repeats the same key. |
| Two workers | Lease plus version number. A worker that lost its lease cannot write. |
| Renewal already on its way | No cancel within 24 hours of a renewal. LS renews, and the move happens in the next period. |
| LS renewed during the cancel | The later `ends_at` becomes the new first charge date |
| Late renewal, Mochi not yet charged | Found by webhook or by the read just before the charge; the charge is postponed |
| Late renewal, Mochi already charged | The Mochi charge is refunded automatically and billing restarts at the later date |
| Lost webhook | LS is read before the charge, 2 days after, weekly, and every 6 hours on 31 March |
| Buyer cancelled at LS first | Recorded as the buyer's decision. Never charged. |
| Buyer resumed at LS after the move | Held for a person |
| LS unreachable | Wait. Access stays on while waiting. |
| Plan or seats changed at LS | Held until a delta run. A changed amount restarts the 14-day notice. |

LS gives a date for the stop, not a time or time zone. The engine does not rely on LS billing at or after 31 March 00:00 UTC. It does not assume LS is unable to bill until 1 April 12:00 UTC, which is the end of 31 March everywhere on Earth.

### States

```mermaid
stateDiagram-v2
    [*] --> pending: card route
    [*] --> awaiting_reauth: buyer must act
    [*] --> blocked: held for review
    pending --> ready: card linked
    pending --> awaiting_reauth: card cannot be used
    awaiting_reauth --> ready: buyer adds card
    awaiting_reauth --> lapsed: 7 days after paid period
    ready --> cancelling_source: notice period over
    ready --> buyer_cancelled: cancelled at LS
    cancelling_source --> armed: LS confirms
    armed --> charging: paid period over
    armed --> rolled_back: operator
    charging --> completed: paid
    charging --> payment_failed: declined
    payment_failed --> armed: retry or new card
    payment_failed --> lapsed: 14 days
    completed --> refund_required: LS also billed
    refund_required --> armed: refunded
    completed --> [*]
```

`opted_out` can be entered from any state before `charging`. Every transition is stored in `cutover_events`, which cannot be edited.

### Kill switch, rollback, opt-out

- **Kill switch:** one row in `migration_kill_switches`, global or for one seller. It is checked before each step and again just before each cancel and charge. It also pauses emails. It does not interrupt a request already sent.
- **Rollback:** possible only after the LS cancel, before the first Mochi charge, and only when LS will still bill the next renewal. Mochi is disarmed first, then LS is resumed. A crash in between leaves no biller, never two. PayPal subscriptions cannot be resumed through the API. For renewals on or after 31 March there is nothing to roll back to.
- **Opt-out:** the buyer keeps the period already paid. Mochi never charges, and the engine keeps trying until LS confirms the cancel.

### Failed first charge

| Decline | Action |
|---|---|
| Temporary, such as insufficient funds | Up to 4 attempts, on days 0, 3, 7 and 12 |
| Final, such as a stolen card | No retry on that card |
| Either | Access continues for 14 days, with emails and a link to add a card |
| New card added | Charged at once. The billing date does not move. |
| Not recovered | `lapsed` on day 14 |

## 8. LS webhooks

LS signs the raw body with HMAC-SHA256 in `X-Signature`, sends no event id, and retries a failed delivery at most twice, after 5 and 25 seconds [4]. An event is therefore only a signal to read the subscription again.

1. Reject bodies over 256 KB.
2. Verify the signature over the bytes as received, in constant time. Otherwise answer 401 and store nothing.
3. Store the event name and an allow-list of fields. Names, emails and card digits are not kept.
4. Drop duplicates by job, event name and body hash. Answer 200.
5. A worker reads the subscription from LS and acts on the current state.

An event not yet processed holds back the charge for that subscription.

| LS event | Before the move | `armed` | `completed` |
|---|---|---|---|
| `subscription_payment_success` | Update the paid-through date | Later end date: postpone the charge | Same period billed: refund the Mochi charge |
| `subscription_cancelled` | Mark `buyer_cancelled` | Expected, caused by Mochi | Ignore |
| `subscription_expired` | Mark `buyer_cancelled` | Expected | Ignore |
| `subscription_resumed` | No change | Hold | Refund if LS bills |
| `subscription_updated`, `_paused`, `_unpaused`, `_plan_changed` | Update dates; the delta run updates the plan | Read again | Read again |
| `subscription_payment_failed`, `_recovered`, `_refunded` | Read again; no move while past due | Read again | Read again |
| `subscription_created` | Imported by the next delta run | – | – |
| `customer_updated` | An unsubscribe is applied at once | Same | Same |

## 9. Charging imported cards

### 9.1 Consent and merchant change

Buyers agreed to let LS store and charge their card. Mochi is a different merchant. Before the canary, the acquirer must confirm in writing what the card networks require when stored credentials move to a new merchant of record. No public network document answering this was found. The 14-day notice, the opt-out and the stored evidence (`notice_sent_at`, email copy version) are designed to support the answer; they do not replace it.

For cards in the European Economic Area and the UK, the first setup of a series of merchant-initiated payments requires strong customer authentication, and later payments in the series do not [8]. No regulator answer was found on whether a change of merchant needs a new setup. Counsel and the acquirer must decide. If the answer is yes, those buyers move to the `reauth` route.

### 9.2 Network transaction id

A merchant-initiated charge should reference the buyer's original payment through the network transaction id. Adyen's import guide requires it for Visa and Mastercard and warns of declines or fees without it [6]. Stripe's published export description does not list this id [5].

- Ask LS and Stripe, in the first contact, whether the export can include it.
- If it is missing, the subscription stays on the card route with the reason `no_network_transaction_id`. Watch the canary's approval rate before releasing cohort 2.
- If the acquirer will not accept charges without it, change `classifyCard` to route these cards to `reauth`.
- When the first Mochi charge returns a new id, that id is stored and used from then on.

### 9.3 Account updater

After import, ask the acquirer to run its account updater on imported tokens **before** the first charge, because some cards were replaced since LS last charged them. Run it again before each renewal. Load changes as a corrected manifest. A card reported as closed goes to `reauth`.

### 9.4 Wallet cards

Sources disagree. Dodo Payments, another merchant of record, reports that wallet cards are often present in Stripe's exports and renew about as well as other cards [7]. Stripe states that credentials saved with Link are excluded [5]. The engine treats all wallets as `reauth` until the acquirer and the canary show otherwise. The rule is one line in `classifyCard`.

## 10. Calendar

Business days exclude weekends and US federal holidays. "LS review" and "import and test" are assumed at 5 business days each; neither is a published commitment. The last-safe dates are computed by `lastSafeCardRoute()` and checked by a test.

| Step | Recommended | Last safe date |
|---|---|---|
| Connect, preview, import | 24 Dec to 31 Dec | 22 Jan |
| Review flagged items, switch new sales to Mochi | 4 Jan to 15 Jan | 29 Jan |
| **Submit the LS form** | **Fri 15 Jan** | **Mon 1 Feb** |
| **Approve Stripe's email** | **Mon 25 Jan** | **Mon 8 Feb** |
| Export ready (10 business days) | Mon 8 Feb | Tue 23 Feb |
| Import and test finished | Tue 16 Feb | Tue 2 Mar |
| 14-day notice sent | Wed 17 Feb | Wed 3 Mar |
| Canary cutover | Wed 3 Mar | Wed 17 Mar |
| Cohort 2 (10%) | Mon 8 Mar | Fri 19 Mar |
| Cohort 3 (everyone else) | Thu 11 Mar | Mon 22 Mar |
| **All LS cancellations confirmed** | Fri 19 Mar | **Wed 24 Mar** |
| Download all LS records | Fri 26 Mar | Tue 30 Mar |
| **LS stops** | | **Wed 31 Mar** |
| Last re-authorization reminders end | | 7 days after each buyer's paid period |
| Credentials deleted | When the last cutover ends | Thu 15 Apr |

An export that becomes ready on 23 February expires on 25 March, one day after the freeze. There is no time for a second export.

**Week by week**

| Week | Mochi | Seller |
|---|---|---|
| 24 Dec to 3 Jan | Confirm LS acceptance and the vault in writing | Connect, preview |
| 4 to 17 Jan | Import, reviews, checkout tests | Switch new sales; submit the form by 15 Jan |
| 18 to 31 Jan | Start the re-authorization emails for PayPal buyers | Watch for Stripe's email and approve it the same day |
| 1 to 14 Feb | Wait for the export. Lunar New Year is 6 February: arrange cover from 4 to 12 February. | App reads access from Mochi; test it |
| 15 to 28 Feb | Import cards, account updater, notices | Approve email copy |
| 1 to 14 Mar | Canary, cohort 2, cohort 3 | Check the canary's customers |
| 15 to 24 Mar | Finish cancellations; daily reconciliation | Contact buyers who have not acted |
| 25 to 31 Mar | Final LS reads; compare charges with LS records | Download records; revoke the API key |
| April | First charges for annual plans follow their own dates | Follow up on lapsed buyers |

**Seller arrives after 1 February:** import the catalogue at once and use the re-authorization route for all subscribers. A card transfer may still succeed, but do not plan on it. A seller in a country supported by Stripe Managed Payments should be told that LS's own guided route exists.

## 11. Cohorts

| Cohort | Size | Release when |
|---|---|---|
| 1, canary | 1%, at least 1 and at most 25 | Notice sent, app test passed, acquirer confirmation received |
| 2 | Next 10% | At least 48 hours after the canary's first charges, no open incident, approval rate acceptable |
| 3 | The rest | Same checks on cohort 2 |

Within a cohort the soonest renewals go first. The canary's first charges may be weeks away for buyers who have just renewed. If fewer than 10 canary charges have been attempted by 10 March, add buyers with near renewals to the canary rather than waiting.

Stop and use the kill switch if any of these occurs: one confirmed double charge; one buyer without access they paid for; approval rate more than 10 percentage points below the same buyers' last LS renewal, once there are at least 20 attempts; any card number in a Mochi system.

## 12. Metrics

No churn or approval rate is claimed, because no migration has been run. The values below are starting targets, to be replaced by measured data.

| Metric | Calculation | Starting target |
|---|---|---|
| Import completeness | Objects with an outcome ÷ objects reported by LS | 100% |
| Double charges not refunded within 24 h | Count, from reconciliation with LS invoices | 0 |
| Access gaps | Paid buyers whose `access_until` is in the past | 0 |
| Cards linked | `ready` ÷ `auto` subscriptions | 90% to 98% |
| First-charge approval | Subscriptions paid on the first attempt ÷ attempted | Within 5 points of the last LS renewal |
| Recovery | `payment_failed` that end `completed` ÷ all that failed | 30% to 50% |
| Re-authorization | `ready` or later ÷ all sent the first email | 40% to 70% |
| Opt-out | `opted_out` ÷ notices sent | Below 3% |
| Migration retention | Subscriptions `completed` ÷ live subscriptions at import, minus those who cancelled at LS | Report by route, never blended |
| Complaint rate | Spam complaints ÷ delivered | Below 0.1% |

Compare opt-outs with the store's normal monthly cancellations. Without that baseline, ordinary churn looks like migration churn.

## 13. Failure runbook

| Symptom | First action | Then |
|---|---|---|
| **Double charge reported** | Kill switch for that seller | Read `cutover_events` and `cutover_charges`. If LS billed too, refund the Mochi charge and tell the buyer. Find the cause before release. |
| **Card number received** | Kill switch, isolate the file | PCI incident process. Ask the vault to purge and send again. Do not forward the file. |
| Import `failed` | Read `error` on the job | Run again; it resumes. Repeated 401: the key was revoked or has expired. |
| `unaccounted` is not 0 | Run a delta | The store may have changed during the read. If it stays, compare ids. |
| LS rejects the form | Ask for the reason in writing | If Mochi is not accepted, start the re-authorization route for everyone that day |
| Stripe's email not found | Search for the subject "[Lemon Squeezy Export]" [7] | Ask LS to send it again. Each lost day moves every later date. |
| Export expired | Request a new one | After 8 February, assume re-authorization |
| Many unmatched cards | Compare email addresses in the manifest and LS | Correct the manifest. Send the remainder to re-authorization. |
| LS API down | Nothing for a few hours | The engine waits. After 24 hours, ask LS. Do not force charges. |
| LS refuses a cancel | Check for PayPal | Ask the seller to cancel in the LS dashboard. The engine sees it and continues. |
| Many declines in the canary | Kill switch | Check the network transaction id, descriptor and merchant category with the acquirer |
| Buyers lose access | Extend access in the seller's app | The app is probably acting on `subscription_expired` from LS |
| `blocked`, `resumed_in_source` | Ask the buyer which one they want | Cancel one side. Never both and never neither. |
| `blocked`, `source_state_unverifiable` | Compare with the records downloaded from LS | If LS did not bill the period, record that with `confirmSourceStopped`; the charge then follows. If LS did bill it, move the date first. |
| `source_gone_check_records` in events | Finance compares the charge with LS records | Refund if LS billed the same period |
| Emails bounce at one provider | Pause sending | Check SPF, DKIM and DMARC of the seller's domain |

## 14. Tests, limits and sources

**Tested.** `test/migration` runs against PostgreSQL and a local server that imitates the documented LS API: pagination, rate limits, crashes, repeated runs, reconciliation, signatures, duplicates, races, outages, refunds, emails. A simulation moves 15 subscribers through 110 days with random renewals, lost calls, lost webhooks and late LS charges, and checks that no period is paid twice after refunds and that nobody who left is charged.

**Not tested.** The real LS API, a real Stripe export, any acquirer, vault, tax or email provider. Before the first seller, run the import against an LS test-mode store, and run one real subscription of Mochi's own from purchase to first Mochi charge.

### Details to complete

| Detail | Owner | Needed by |
|---|---|---|
| LS's written acceptance of Mochi as destination | Founders | 8 January 2027 |
| Vault or acquirer that receives the export, its PCI attestation and PGP key URL | Founders | 8 January 2027 |
| Acquirer's rules for consent, network transaction id and wallet cards | Payments | 15 January 2027 |
| Counsel's view on strong customer authentication after a change of merchant | Counsel | 15 January 2027 |
| Statement descriptor approved by the acquirer (format: `MOCHI* PRODUCT`) | Payments | Before the first notice |
| Go-live date of recurring billing after the first charge | Engineering | Before the canary |

### Sources

1. LS, wind-down FAQs: docs.lemonsqueezy.com/migration/faq
2. LS, Managed Payments migration FAQs and subscription migration guide: docs.lemonsqueezy.com/migration/guide/faqs, docs.lemonsqueezy.com/migration/guide/subscriptions
3. LS, API reference: docs.lemonsqueezy.com/api
4. LS, webhooks: docs.lemonsqueezy.com/help/webhooks
5. Stripe, exporting payment data: docs.stripe.com/get-started/data-migrations/pan-export
6. Adyen, importing payment details: docs.adyen.com/development-resources/migrating-payment-data/import-payment-details-for-recurring-payments
7. Dodo Payments, a competitor's published experience: docs.dodopayments.com/miscellaneous/subscription-migration
8. European Banking Authority, Q&A 2018_4031 and 2018_4030: eba.europa.eu/single-rule-book-qa
