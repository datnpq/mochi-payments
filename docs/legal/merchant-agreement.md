# Mochi Payments Merchant Agreement

*(Merchant of Record / Digital Reseller Model)*

> Draft for review by licensed counsel. Not legal advice.
> Version 0.1, 24 December 2026. Not yet approved for signature.

This Merchant Agreement (the "**Agreement**") is between **Mochi Payments Inc.**, a Delaware corporation ("**Mochi**"), and the business or sole trader identified in Schedule 5 or in the Mochi onboarding flow ("**Vendor**"). It takes effect on the date Mochi confirms in writing that Vendor's account is approved (the "**Effective Date**").

**Summary of the commercial deal (for convenience; the numbered Sections control)**

| Topic | Term | Where |
|---|---|---|
| Structure | Vendor supplies each unit to Mochi; Mochi resells it to the Buyer in Mochi's own name | Sections 2 and 3 |
| Mochi Fee | 4.5% + US$0.40 per successful Transaction, on the total charged including tax | Section 8.2 |
| FX Spread | 0.8% or 1.0% over mid-market, on payout conversion only | Section 8.5 |
| Payouts | Monthly, on the 10th, US$50 minimum, after a 7-day pending period | Section 9 |
| Rolling Reserve | 5% for 60 days (Standard) or 10% for 90 days (Elevated) | Section 10 and Schedule 3 |
| Chargeback Fee | US$15 per Chargeback, win or lose | Section 12.3 |
| Chargeback Ratio | 0.50% or more: remediation. Over 0.75% with at least 5 Chargebacks: suspension or termination | Section 12.5 |
| Law and disputes | Delaware law; SIAC arbitration seated in Singapore | Section 27 |

---

## 1. Definitions

**1.1 Defined terms.** In this Agreement:

- "**Acquirer**" means a bank, payment institution, or processor that gives Mochi access to card or other payment acceptance.
- "**Affiliate**" means an entity that controls, is controlled by, or is under common control with a party.
- "**AI Credits**" means prepaid units that a Buyer may redeem only for use of Vendor's own Products, such as tokens, generations, minutes, or API calls.
- "**Applicable Law**" means every law, regulation, and binding order that applies to a party or to the Products, including consumer, tax, privacy, sanctions, anti-money-laundering, and anti-corruption law.
- "**Buyer**" means a person who buys a Product from Mochi.
- "**Buyer Terms**" means Mochi's Terms of Sale and checkout disclosures, as published by Mochi and updated from time to time.
- "**Chargeback**" means a reversal, dispute, or claim that a Buyer, card issuer, bank, wallet, or Network starts against a Transaction, including a pre-arbitration case that results in a debit. Successive stages of the same case count as one Chargeback.
- "**Chargeback Ratio**" means, for a calendar month, the number of Chargebacks received in that month on Vendor's Products divided by the number of successful Transactions for Vendor's Products in that same month.
- "**Dashboard**" means the online account that Mochi provides to Vendor.
- "**EULA**" means the end-user licence or service terms between Vendor and the Buyer that govern use of a Product.
- "**Gross Sales**" means the sum of the Net Sale Prices of Vendor's successful Transactions in a period, before deducting the Mochi Fee, refunds, Chargebacks, or any other amount.
- "**Indirect Tax**" means VAT, GST, sales and use tax, consumption tax, digital services tax charged to the Buyer on a transaction basis, and similar transaction taxes on the sale to the Buyer.
- "**List Price**" means the price, currency, and billing interval that Vendor recommends in the Dashboard for a Product, and whether that price includes or excludes Indirect Tax.
- "**LS**" means Lemon Squeezy, the service operated under that name.
- "**Mid-Market Rate**" means the midpoint between the bid and ask rates for a currency pair, taken at the time of conversion from the independent rate source that the Dashboard identifies.
- "**Mochi Fee**" has the meaning in Section 8.2.
- "**Net Sale Price**" means the Order Total less Indirect Tax.
- "**Network**" means a card scheme or other payment network, including Visa and Mastercard, and "**Network Rules**" means its rules.
- "**Order**" means a Buyer's purchase of one or more Products, including each renewal charge and each AI Credits recharge.
- "**Order Total**" means the total amount charged to the Buyer for a Transaction, including Indirect Tax and after any discount.
- "**Payout**" means a payment by Mochi to Vendor of the Supplier Price and other sums then payable.
- "**Personal Data**" means information about an identified or identifiable individual.
- "**Product**" means software, access to software as a service, an API, a digital file, or AI Credits that Vendor lists for resale and Mochi accepts.
- "**Prohibited Product**" means anything described in Schedule 2.
- "**Reserve**" has the meaning in Section 10.1.
- "**Settlement Date**" means the date on which an Acquirer credits a Transaction to Mochi. If an Acquirer withholds funds for a reason not attributable to Vendor or its Products, the Settlement Date is the date on which the credit would ordinarily have occurred.
- "**Supplier Price**" has the meaning in Section 8.1.
- "**Transaction**" means a single charge to a Buyer. It is "**successful**" when it is authorized and captured. Declined, voided, and zero-value authorizations are not successful Transactions.

**1.2 Interpretation.** "Including" means including without limitation. References to Sections and Schedules are to those of this Agreement. "Written" includes email and Dashboard notices. "Day" means a calendar day; "business day" means a day on which banks are open in both Delaware and Hanoi. If the numbered Sections conflict with a Schedule, the Sections control, except that Schedule 4 controls on Personal Data.

## 2. Appointment and structure

**2.1 Appointment.** Vendor appoints Mochi as a non-exclusive reseller of the Products worldwide, except in territories that Vendor or Mochi blocks. Vendor may sell the Products directly or through others. Vendor will not process through another provider a charge that Mochi has already made for the same Buyer and billing period.

**2.2 Two separate sales.** Each Order creates two sales:

(a) a supply by Vendor to Mochi, for which Mochi owes Vendor the Supplier Price; and

(b) a sale by Mochi to the Buyer, in Mochi's own name and on the Buyer Terms, for which the Buyer owes Mochi the Order Total.

**2.3 Mochi is the seller to the Buyer.** For each Order Mochi:

(a) is the contracting seller, and is shown as seller at checkout, on the receipt, and on the payment statement;

(b) sets the final price and terms of sale, and may accept or decline the Order;

(c) is responsible to the Buyer for supply, order support, refunds, and disputes, whether or not Mochi recovers from Vendor;

(d) is responsible for charging, reporting, and remitting Indirect Tax on its sale; and

(e) bears the risk that the Buyer does not pay or that an Acquirer fails to pay Mochi, subject to the price adjustments in Sections 11 and 12.

**2.4 Mochi's debt, Mochi's funds.** Money paid by Buyers belongs to Mochi. Mochi does not receive, hold, or transmit it for Vendor. The Supplier Price is an ordinary trade debt that Mochi owes and pays from its own funds. Dashboard balances are accounting records of that debt. They are not deposits, stored value, an e-money or bank account, or trust or escrow property. They earn no interest, cannot be transferred to a third party, cannot be used to pay for anything, and are not insured by the FDIC or any other scheme.

**2.5 No agency.** Neither party is the other's agent, partner, joint venturer, fiduciary, or employee. Mochi is not Vendor's collection agent or agent of the payee, and a Buyer's payment to Mochi discharges the Buyer's debt to Mochi only. Vendor will not state or imply otherwise.

**2.6 Conduct must match the contract.** The parties will operate in line with this Section 2. Vendor will present Mochi as the seller wherever Vendor describes the checkout, and will not describe Mochi as a payment processor, gateway, or facilitator for Vendor.

**2.7 Classification by an Acquirer, Network, or regulator.** The parties acknowledge that Acquirers, Networks, and regulators apply their own tests and are not bound by labels in this Agreement. If one of them requires Mochi to operate as a payment facilitator or marketplace, to register Vendor, or to change the sales flow, then:

(a) Mochi will give Vendor as much notice as is reasonably possible;

(b) Vendor will supply the information and sign the direct or sponsored agreement that is required, or may terminate without penalty; and

(c) Mochi may suspend the affected Products until the requirement is met.

Mochi may disclose Vendor's identity, owners, websites, Products, and performance data to Acquirers and Networks for these purposes and for risk monitoring.

## 3. Supply of Products; title and licence pass-through

**3.1 Standing supply rights.** From the date Mochi accepts a Product for resale until it is delisted, Vendor grants Mochi the rights in Sections 3.2 to 3.4. Mochi's right to acquire and resell the Product is continuing and arises on listing, before any Order. Each Order is an exercise of that standing right.

**3.2 Software as a service, APIs, and AI Credits.** These are services, and no title passes. Vendor grants Mochi the right to acquire access entitlements from Vendor and resell them to Buyers. For each Order, Vendor supplies the access entitlement to Mochi for resale, and Mochi grants it to the Buyer.

**3.3 Downloaded copies and licence keys.** For each Order of a downloadable file or key, Vendor sells the copy or key to Mochi and Mochi resells it to the Buyer. Ownership of that copy or key, to the extent it can be owned, passes from Vendor to Mochi when Mochi accepts the Order, and then to the Buyer on delivery. If a Product is licensed rather than sold, Mochi instead acquires, for resale, the right to have the Buyer licensed under the EULA.

**3.4 Tangible media.** Unless the parties agree otherwise in writing, Products may not be supplied on tangible media.

**3.5 Limited distribution right.** Vendor grants Mochi a non-exclusive, worldwide right to resell and distribute the copies and entitlements supplied to it under this Section 3, and to pass the corresponding licence through to Buyers. Mochi may extend this right to its Affiliates and service providers acting for it. Mochi has no right to reproduce a Product for distribution to the public, to modify it, or to use its source code. Vendor makes and delivers every copy.

**3.6 No transfer of intellectual property.** Ownership of the copyright and other intellectual property in the Products stays with Vendor.

**3.7 EULA.** The EULA is between Vendor and the Buyer and governs use of the Product. Vendor will keep a EULA available at a stable web address before purchase. If it conflicts with the Buyer Terms on price, payment, tax, renewal, cancellation, or refunds, the Buyer Terms control. The EULA may not remove a right the Buyer has under the Buyer Terms or Applicable Law.

**3.8 Delivery.** Vendor will deliver each Product, or enable access, on Mochi's behalf promptly after Mochi's order notification, and in any case within 15 minutes for automated delivery or the longer time disclosed at checkout. Vendor will keep delivery and access logs for at least 24 months and give them to Mochi on request.

**3.9 Paid entitlements continue.** Once Mochi has accepted an Order, Vendor may not withdraw the Buyer's entitlement during the paid period because of a dispute with Mochi. Vendor may suspend a Buyer for a material breach of the EULA after telling Mochi.

## 4. Vendor obligations

Vendor will:

**4.1** supply Products that match their description, work substantially as documented, and meet the conformity, update, and safety requirements of Applicable Law where they are sold;

**4.2** publish accurate product pages, showing price, billing interval, renewal, usage limits, material AI limitations, and a link to Mochi's Buyer Terms, and never use fake reviews, false scarcity, or misleading claims;

**4.3** answer product-support requests from Buyers, and requests from Mochi about an Order, within 2 business days. If Vendor does not, Mochi may resolve the matter directly with the Buyer, including by refund;

**4.4** keep a monitored support email in the Dashboard and send Mochi any complaint that alleges fraud, unauthorized charge, injury, or a legal violation within 1 business day;

**4.5** give Mochi at least 45 days' written notice before changing the price or material terms of an existing subscription, so that Mochi can send Buyers the notices the law requires;

**4.6** not collect or handle card numbers for sales through Mochi, not add its own surcharge, and not direct a Buyer to dispute a charge with a bank instead of asking for a refund;

**4.7** maintain any licence, registration, or filing that Vendor's own business requires, including any under Vietnamese e-commerce, cybersecurity, data, and foreign-exchange law; and

**4.8** comply with Applicable Law, the Network Rules that Mochi notifies to it, and Mochi's reasonable written policies. A policy may not increase a fee or a Reserve above the limits in this Agreement.

## 5. Onboarding, KYB, and sanctions

**5.1 Information.** Before approval and on request afterwards, Vendor will provide accurate information on its legal form, registration, address, directors, beneficial owners, websites, Products, sales methods, prior processing history, prior terminations by any payment provider, any listing on a terminated-merchant database, and any law-enforcement or consumer-protection action in the past 10 years.

**5.2 Checks.** Mochi may verify that information directly and through service providers, screen Vendor and its owners against sanctions, politically exposed person, and adverse-media lists, make test purchases, and re-verify periodically. Mochi may decline an application or a Product.

**5.3 Updates.** Vendor will tell Mochi within 10 days of a change in ownership, control, address, bank account, tax status, or type of Product.

**5.4 Sanctions.** Vendor represents that neither it nor any owner or controller is the target of sanctions administered by the United States (including OFAC), the United Nations, the European Union, or the United Kingdom, or is located or ordinarily resident in a comprehensively sanctioned territory. Vendor will not make a Product available through Mochi in breach of sanctions or export controls. Mochi may block, freeze, or report a sum where Applicable Law requires.

**5.5 Verified payout account.** Mochi pays only an account held in Vendor's verified legal name. Mochi may delay a Payout by up to 5 business days to verify a change of account.

**5.6 No aggregation.** Vendor may sell only Products that it owns or is authorized to supply. It may not use its account to sell for undisclosed third parties.

## 6. Prohibited Products

**6.1 Prohibition.** Vendor will not list, promote, or supply a Prohibited Product through Mochi, or disguise one as something else.

**6.2 AI Products.** If a Product generates or manipulates images, audio, video, text, or code, Vendor will maintain safeguards proportionate to the risk. These include use restrictions, blocking of the content described in Part A of Schedule 2, a working abuse-report channel, and prompt removal. Vendor will meet the labelling and transparency duties that apply to it.

**6.3 Response.** Mochi may delist a suspected Prohibited Product immediately. It will tell Vendor why, unless the law, a Network, or an ongoing investigation prevents this, and will relist the Product promptly if the concern is resolved.

**6.4 Reporting.** Mochi may report suspected child sexual abuse material, fraud, or other serious crime to the authorities without notice to Vendor.

## 7. Orders and pricing

**7.1 List Price.** Vendor sets a List Price for each Product.

**7.2 Resale price.** Mochi sets the price at which it sells to Buyers. By default Mochi will use the List Price. Mochi may localize currency, round, and add or show Indirect Tax. If Mochi chooses on its own account to sell below the List Price, the Supplier Price is calculated as if the sale had been made at the List Price. Discounts that Vendor creates or approves reduce the List Price.

**7.3 Acceptance.** An Order is accepted when Mochi confirms it to the Buyer. Mochi may decline or cancel an Order for suspected fraud, legal, tax, sanctions, or Network reasons.

**7.4 Territories.** Mochi may restrict sales to a country until it holds the tax or other registrations that it needs to sell there.

**7.5 Buyer currency.** If a Buyer pays in a currency other than US dollars, Mochi converts the sale to US dollars at the rate its Acquirer or conversion provider applies, and adds no markup of its own. All amounts in this Agreement are then calculated on the US dollar equivalent.

## 8. Supplier Price, fees, and FX

**8.1 Supplier Price formula.** For each successful Transaction, Mochi owes Vendor:

> **Supplier Price = Net Sale Price − Mochi Fee**

If the Mochi Fee exceeds the Net Sale Price, the difference is deducted from other sums owed to Vendor.

**8.2 Mochi Fee.** The "**Mochi Fee**" is Mochi's reseller margin. It equals **4.5% of the Order Total, including Indirect Tax, plus US$0.40**, for each successful Transaction.

**8.3 When earned.** The Mochi Fee is earned when a Transaction succeeds. It is **not returned if the Transaction is later refunded or charged back**, in whole or in part, except that Mochi will credit it where the refund results from Mochi's own error, such as a duplicate charge or an incorrect tax calculation caused by Mochi.

**8.4 When the Supplier Price is payable.** The Supplier Price accrues on the Settlement Date and becomes payable under Section 9, except for the part deferred under Section 10.

**8.5 FX Spread.** If a Payout is made in a currency other than US dollars, Mochi converts it at the Mid-Market Rate less the following spread (the "**FX Spread**"):

| Vendor's Payout volume in the previous calendar month | FX Spread |
|---|---|
| US$10,000 or more | 0.8% |
| Less than US$10,000, or no Payouts | 1.0% |

The Dashboard will show the Mid-Market Rate, the FX Spread, and the resulting amount for each Payout. No FX Spread applies to a US dollar Payout.

**8.6 No other Mochi charges.** The charges in Schedule 1 are the only charges Mochi makes for the services in this Agreement. Charges made by Vendor's own bank or an intermediary bank are for Vendor's account.

**8.7 Calculation.** Amounts are calculated per Transaction in the smallest unit of the currency, rounding halves up.

**8.8 Statements.** Mochi will provide an itemized statement for each Payout. Vendor should report an error within 90 days of the statement so that it can be investigated. Late reporting does not waive a sum that is actually owed.

## 9. Payouts

**9.1 Pending period.** The Supplier Price for a Transaction stays pending for 7 days from its Settlement Date.

**9.2 Schedule.** Mochi sends one Payout each calendar month, on the 10th. If banks in New York are closed on the 10th, Mochi sends it on the next day they are open. The Payout covers all sums that, at 00:00 UTC on the 10th, have left the pending period and are not deferred, held, or set off under this Agreement. Sums that leave the pending period later are included in the next monthly Payout. The date on which the money reaches Vendor's account depends on the banks, as stated in Section 9.6.

**9.3 Minimum.** The minimum Payout is US$50. Smaller balances roll forward. On closure of the account, Mochi pays the remaining balance even if it is below the minimum, once all holds have ended.

**9.4 Conditions.** Mochi may withhold a Payout while Vendor has not completed verification under Section 5 or tax documentation under Section 14.5, or where Section 9.5 applies.

**9.5 Holds for cause.** Mochi may hold a Payout to the extent reasonably needed to cover an identified risk of fraud, a breach of Section 5 or 6, a legal order, an Acquirer or Network instruction concerning Vendor, or exposure exceeding the Reserve. Mochi will explain the hold unless prohibited from doing so, review it at least every 30 days, and release it when the reason ends.

**9.6 Timing and delivery.** Mochi pays by the method and to the currency chosen in the Dashboard, where available. Bank processing times are outside Mochi's control. Vendor is responsible for the accuracy of its account details.

**9.7 Foreign exchange rules and Vietnam.** Mochi may limit the methods and currencies offered in a country to those it reasonably believes comply with Applicable Law there. Unless Mochi confirms another lawful method in writing, a Vendor resident in Vietnam is paid in US dollars by bank transfer to a foreign currency account in Vendor's name at a credit institution in Vietnam authorized for foreign exchange. Vendor is responsible for meeting its own foreign exchange reporting and documentation duties. Mochi will supply the statements that Vendor's bank reasonably requires.

## 10. Rolling Reserve and security

**10.1 Reserve.** Mochi may defer payment of part of the Supplier Price for each Transaction as cover for refunds, Chargebacks, and other sums Vendor may owe (the "**Reserve**"). The deferred part is a percentage of Gross Sales. It is therefore calculated on the Net Sale Price, excluding Indirect Tax and before the Mochi Fee.

**10.2 Tiers.** The Standard tier is **5% held for 60 days**. The Elevated tier is **10% held for 90 days**. Schedule 3 states when each applies. Mochi may set a different level only within the range of 5% to 10% and 60 to 90 days.

**10.3 Changing the level.** Mochi may increase the Reserve level, within the range in Section 10.2, on 5 days' written notice with reasons. It may do so immediately if there is evidence of fraud, a Prohibited Product, a Chargeback Ratio above 0.75%, or an Acquirer or Network instruction concerning Vendor. An increase applies to Transactions after it takes effect. Vendor may ask for a review every 90 days, and Mochi will answer within 10 business days.

**10.4 Release.** The holding period for each Transaction runs from its Settlement Date. When it ends, the deferred amount, less any amount used under Section 10.5, becomes payable in the next monthly Payout. A refund does not accelerate release.

**10.5 Use.** Mochi may apply the Reserve only to sums Vendor owes Mochi under this Agreement. Mochi will first use sums otherwise payable to Vendor and then the Reserve, and will show each use in the Dashboard.

**10.6 After termination.** After termination, the Reserve continues to be released on its normal schedule. If this Agreement ends under Section 12.5(c), 24.3, or 24.4, Mochi may instead hold the Reserve and any pending Supplier Price until 120 days after Vendor's last Transaction, but only up to its reasonable estimate of outstanding refunds, Chargebacks, and claims. An amount tied to a specific open Chargeback, investigation, or claim may be held until that matter ends.

**10.7 Nature of the Reserve.** The Reserve is part of the price that Mochi has agreed to pay later. It is Mochi's unsecured trade debt to Vendor. It is not Vendor's money held by Mochi. Mochi is not required to segregate it, but will record it separately in its books.

**10.8 Recoupment and security interest.** The Supplier Price, refunds, Chargebacks, and fees arise from one integrated supply relationship, and Mochi may recoup one against another. As further security for Vendor's obligations, Vendor grants Mochi a first-priority security interest in all present and future sums that Mochi owes Vendor under this Agreement, including the Reserve, and their proceeds. Vendor authorizes Mochi to file financing statements or equivalent registrations limited to that collateral. Vendor will not grant another person an interest in those sums ranking ahead of Mochi's. If Vendor becomes insolvent, Mochi's rights of set-off, recoupment, and security continue to the extent the law allows.

**10.9 What happens if Mochi becomes insolvent.** Vendor should understand this risk. If Mochi enters bankruptcy or a similar process, unpaid Supplier Price and Reserve amounts would most likely be **general unsecured claims** against Mochi. They are not insured, and they are not held in trust. Vendor could wait a long time for payment and could receive less than it is owed, or nothing. Vendor can reduce this exposure by keeping Payouts enabled and its account in good standing.

## 11. Refunds

**11.1 Mochi decides.** As seller, Mochi issues refunds under the Buyer Terms and Applicable Law. The Buyer Terms include a 14-day refund for SaaS, and no voluntary refund for AI Credits that have been consumed.

**11.2 Vendor-requested refunds.** Vendor may ask Mochi in the Dashboard to issue a refund more generous than the Buyer Terms. Mochi will do so unless there is a legal, fraud, or technical reason not to, or Vendor's balance will not cover it.

**11.3 Discretionary refunds.** Mochi may also refund an Order made in the preceding 60 days if it reasonably believes that the charge was unauthorized or mistaken, or that a Chargeback is likely. Mochi will not use refunds to conceal a pattern of complaints from an Acquirer or Network.

**11.4 Price adjustment.** When Mochi refunds an Order, the price Mochi pays Vendor is adjusted by the **refunded part of the Net Sale Price**, which Vendor will credit to Mochi. Mochi refunds the matching Indirect Tax from its own funds and is responsible for recovering it from the tax authority. The Mochi Fee is not returned (Section 8.3).

**11.5 Mochi's own errors.** Vendor does not bear a refund that results solely from Mochi's breach of this Agreement or processing error.

**11.6 Ending access.** Vendor may end the Buyer's access to the refunded Product when notified of the refund.

## 12. Chargebacks and monitoring

**12.1 Handling.** Mochi, as seller, receives and responds to Chargebacks. Vendor will provide requested evidence within 3 business days. Mochi decides whether to contest.

**12.2 Price adjustment.** When a Chargeback is received, Vendor will credit Mochi with the disputed part of the Net Sale Price. Indirect Tax included in the Chargeback is for Mochi's account, except to the extent Mochi cannot recover it from the tax authority because Vendor breached this Agreement. If the Chargeback is reversed in Mochi's favor and the funds are returned, Mochi will re-credit Vendor's amount.

**12.3 Chargeback Fee.** Vendor will pay **US$15 for each Chargeback, regardless of outcome**.

**12.4 Monitoring.** Mochi calculates the Chargeback Ratio monthly. Because all sales run through Mochi's own merchant accounts, one vendor's Chargebacks affect every vendor.

**12.5 Thresholds.**

(a) **0.50% or more in a calendar month:** Mochi will send a written warning, and Vendor will provide a remediation plan within 7 days and carry it out. The Elevated Reserve tier may apply.

(b) **More than 0.75% in a calendar month, with at least 5 Chargebacks in that month:** Mochi may immediately suspend sales, renewals, or individual Products.

(c) **In the case described in (b)**, Mochi may alternatively or additionally terminate this Agreement by written notice with immediate effect.

(d) Mochi will consider small volumes, a single fraud attack outside Vendor's control, and the quality of the remediation when deciding what to do.

**12.6 Network programs.** If Vendor's Products materially contribute to Mochi entering, or remaining in, a Network monitoring program, Vendor will cooperate in the required remediation. Vendor will reimburse the fines and assessments attributable to its Products. Where a fine relates to several vendors, Mochi will allocate it reasonably and show its method.

**12.7 No evasion.** Neither party will split volume, rotate descriptors, open accounts through nominees, or take any other step to hide Chargebacks or avoid a monitoring program.

**12.8 Terminated-merchant lists.** If this Agreement ends for cause, an Acquirer or Network may require Mochi to report Vendor and its principals to a terminated-merchant database, such as MATCH. Mochi will report only accurate information and will correct proven errors.

## 13. Negative balances and set-off

**13.1 Set-off.** Mochi may set off or recoup any sum Vendor owes under this Agreement against any sum Mochi owes Vendor. This applies across all accounts of Vendor and of its Affiliates under common control.

**13.2 Negative balance.** If the sums Vendor owes exceed the sums payable to it, the difference is a debt of Vendor. Mochi will notify Vendor, apply later Supplier Price and the Reserve to it, and may invoice the remainder. Vendor will pay the invoice within 14 days.

**13.3 Late payment.** Undisputed overdue sums owed by either party bear simple interest at 1% per month, or the highest lawful rate if lower.

**13.4 Good-faith disputes.** A party may withhold the part of a sum it disputes in good faith, giving written reasons. This does not limit Mochi's set-off for refunds and Chargebacks that have occurred.

## 14. Taxes

**14.1 Mochi's responsibility.** Mochi is responsible for determining, charging, reporting, and remitting Indirect Tax on its sales to Buyers, and for penalties caused by its own errors.

**14.2 Vendor's responsibility.** Vendor is responsible for its own income, corporate, employment, and business taxes, and for tax registration and filing in its home country, including on the Supplier Price.

**14.3 Tax on Vendor's supply to Mochi.** The supply from Vendor to Mochi is a sale for resale. Mochi will provide resale or exemption certificates on request. The Supplier Price includes any Indirect Tax that Vendor must charge Mochi, except that Mochi accounts for tax that the law places on Mochi under a reverse charge. Vendor will issue any compliant tax invoice that Mochi needs, or authorizes Mochi to issue self-billed statements where the law allows.

**14.4 Product information.** Vendor will classify its Products accurately in the Dashboard. Vendor is responsible for tax, interest, and penalties that Mochi incurs because the classification information was wrong.

**14.5 Tax forms.** Before the first Payout, Vendor will provide a valid IRS Form W-9 (US persons), Form W-8BEN (non-US individuals), Form W-8BEN-E (non-US entities), or another applicable form. Vendor will replace it within 30 days of a change in circumstances and before it expires.

**14.6 Withholding.** Mochi may withhold tax that Applicable Law requires. This includes US tax on US-source payments to non-US persons (generally 30% unless reduced), and US backup withholding (24%) where a taxpayer identification number or certification is missing or incorrect. Withheld tax that is paid to the authority counts as paid to Vendor. **Mochi will not gross up any payment.** Mochi will provide the required tax certificate.

**14.7 Characterization.** The parties intend that Mochi pays the Supplier Price for services acquired for resale (SaaS, APIs, and AI Credits) or for copies acquired for resale (downloads and keys), and not as a royalty for a right to exploit copyright. Each party will report consistently with this unless Applicable Law requires otherwise. This Section is not a promise about tax treatment.

**14.8 No tax advice.** Mochi does not give Vendor tax advice.

## 15. AI Credits and prepaid products

**15.1 Nature.** AI Credits are a prepaid entitlement to use Vendor's Products. They have no cash value except for refunds under the Buyer Terms or Applicable Law. They cannot be transferred, resold, withdrawn, or redeemed with anyone other than Vendor. Vendor will not design or promote them as money, an investment, or a digital asset.

**15.2 Limits.** A Buyer's unused paid AI Credits for a Product may not exceed US$2,000 in value on any day, unless Mochi agrees in writing after legal review.

**15.3 Sale.** Mochi sells AI Credits to the Buyer and Vendor redeems them. The Supplier Price is payable on the normal schedule and does not wait for consumption. Mochi may classify a Vendor with large unredeemed balances in the Elevated tier.

**15.4 Honoring AI Credits.** Vendor will honor every AI Credit sold, including after termination, for as long as its Product operates and until any lawful expiry disclosed at purchase. If Vendor closes the Product, unused paid AI Credits must be refunded through Mochi at Vendor's cost.

**15.5 Expiry and rate changes.** Purchased AI Credits do not expire while the Product is offered, unless Mochi approves an expiry that is lawful in the Buyer's location and disclosed before purchase. Allowances included in a subscription may reset at the end of each billing period, and promotional AI Credits may expire, if this is clearly disclosed. Vendor will not increase the number of AI Credits used per unit of service for balances already purchased, unless the Buyer is given 30 days' notice and a refund option for the unused balance.

**15.6 Metering.** Vendor will meter consumption accurately, show the Buyer a current balance and usage history, and keep records for at least 24 months. Vendor will report consumption through Mochi's metering interface or provide records within 2 business days of a request. If Vendor cannot show that AI Credits were consumed, they are treated as unconsumed for refund purposes.

**15.7 Order of use and refund value.** Promotional AI Credits are used before purchased AI Credits. The refundable value of unconsumed AI Credits is the price paid for the relevant purchase, multiplied by the unconsumed purchased AI Credits and divided by the total AI Credits purchased in it.

**15.8 Auto-recharge.** Auto-recharge may be switched on only if the Buyer gives separate consent to the trigger balance, the recharge amount, and a monthly limit on recharges. The Buyer must be able to switch it off online at any time. Each recharge is a separate Transaction and Order.

## 16. Subscriptions

**16.1 Buyer contract.** Mochi is the seller for each billing period and is responsible for consent, renewal, price-change, and cancellation notices to Buyers.

**16.2 Vendor's part.** Vendor will show renewal terms wherever it shows a subscription price, link to Mochi's cancellation page inside its product, and pass on a cancellation request within 1 business day. Vendor will not obstruct or delay cancellation or withdrawal.

**16.3 Trials.** A trial that converts to a paid subscription must last at least 7 days, so that Mochi can send the reminder that Network Rules require. Vendor will not enroll a Buyer in a paid plan without the consent collected in Mochi's checkout.

**16.4 Failed payments.** Mochi may retry failed renewals within Network Rules. Vendor may suspend access after the grace period shown in the Dashboard.

## 17. Lemon Squeezy migration

This Section applies if Vendor asks Mochi to migrate data or subscriptions from LS. Mochi is not affiliated with, or endorsed by, LS.

**17.1 Authorization to import.** Vendor authorizes Mochi to use the API key that Vendor supplies to read and copy Vendor's store, products, variants, prices, discounts, customers, orders, and subscriptions from LS, solely to set up and run Vendor's Mochi account. Mochi will encrypt the key, limit access to it, and delete it within 30 days after the migration ends or on request. Vendor will revoke the key at LS once the import is complete.

**17.2 Vendor's rights in the data.** Vendor represents that it has the right to export this data and give it to Mochi, that it has given or will give individuals the notices the law requires, that it has any consent the law requires, and that the import does not breach its agreement with LS.

**17.3 Card credentials.** An API key does not transfer saved cards. Vendor must request a card-credential transfer through LS and approve it in writing. The transfer depends on LS, its processor, Mochi's Acquirer, and a recipient that meets PCI DSS Level 1 requirements accepting it. Vendor authorizes the transfer to the recipient that Mochi names. Mochi does not promise that the transfer will be accepted, complete, or on time.

**17.4 What cannot be moved.** PayPal subscriptions, Cash App Pay, Apple Pay and Google Pay credentials, India-issued cards, and payment history are not migrated. These Buyers must authorize payment again with Mochi.

**17.5 New contract with the Buyer.** Mochi does not take over LS's contracts with Buyers. Before its first charge to a migrated Buyer, Mochi will tell the Buyer that Mochi will become the seller, the amount and date of the first charge, how it will appear on the statement, and how to cancel. This notice will be sent at least 14 days before the first charge. Vendor will co-send or support the notice. Mochi may require the Buyer to give fresh consent or complete authentication where the law, an Acquirer, or Network Rules require it, and Mochi will not charge a Buyer who has not given the consent required.

**17.6 No double billing.** For each migrated subscription:

(a) Vendor will confirm the date on which the period already paid through LS ends;

(b) Mochi will not make its first charge before that date;

(c) Vendor will stop the LS renewal before Mochi's first charge and confirm this in the Dashboard; and

(d) if a Buyer is charged twice for the same period, the duplicate will be refunded in full, including tax, within 2 business days after it is identified. Mochi refunds a duplicate that Mochi charged, and Vendor arranges the refund of a duplicate charged through LS. The party whose error caused the duplicate bears its cost, including the Mochi Fee and any Chargeback Fee.

**17.7 LS liabilities.** Refunds, Chargebacks, taxes, and payouts for sales made by LS remain matters between Vendor, the Buyer, and LS.

**17.8 Timing.** LS has announced that it will stop processing, including renewals, on March 31, 2027. Vendor is responsible for starting in time. Mochi will act with reasonable skill and care but does not guarantee a completion date.

**17.9 Personal Data.** Until a migrated individual becomes a Mochi Buyer, Mochi processes that individual's data as Vendor's processor under Part B of Schedule 4.

## 18. Intellectual property

**18.1 Vendor marks and content.** Vendor grants Mochi a non-exclusive, royalty-free licence to use Vendor's name, logos, screenshots, and product descriptions to offer, sell, and support the Products and to respond to disputes. Mochi needs Vendor's written consent to use them in general marketing.

**18.2 Mochi platform.** Mochi grants Vendor a non-exclusive, non-transferable right to use the Dashboard, APIs, and checkout during the term, for the purposes of this Agreement. Mochi keeps all rights in its platform, including Kiba Shield. Vendor will not copy, reverse engineer, resell, or probe it for security weaknesses without permission, except where the law gives that right.

**18.3 Mochi marks.** Vendor may use Mochi's name and logo only to identify Mochi as the seller and under Mochi's brand guidelines.

**18.4 Feedback.** Either party may use the other's suggestions without payment, but gains no right to the other's confidential information.

**18.5 No training on Products.** Mochi will not use the content of Vendor's Products, or prompts and outputs of Vendor's users, to train AI models. Mochi may use transaction, device, and dispute data to operate and improve its fraud prevention, in line with Section 19.

## 19. Data protection

**19.1 Roles.** For order, payment, tax, fraud, and order-support data, Mochi is a controller, because it is the seller. For account, product-usage, and prompt data, and for order data once received from Mochi, Vendor is a separate controller. The parties are not joint controllers. Section 17.9 states the one case in which Mochi acts as Vendor's processor.

**19.2 Each party's duties.** Each party will comply with the data protection laws that apply to it. These may include the EU and UK GDPR, US state privacy laws, and Vietnam's Law on Personal Data Protection (Law No. 91/2025/QH15) and its implementing decree.

**19.3 Use of Buyer data.** Mochi will share with Vendor the Buyer data needed to deliver and support the Product. Vendor will use it only for that purpose, for compliance, and for communications that the law and the Buyer permit. Vendor will not sell it. Mochi never shares full card numbers with Vendor.

**19.4 Transfers.** Schedule 4 applies to transfers of Personal Data between countries.

**19.5 Incidents.** Each party will notify the other without undue delay, and within 48 hours of confirming it, of a security breach that affects Personal Data received from the other. It will provide the information the other needs to meet its own duties.

## 20. Security

**20.1 Vendor.** Vendor will protect its Dashboard credentials and API keys, use multi-factor authentication, keep secret keys off client-side code, verify webhook signatures, and tell Mochi promptly of a suspected compromise. Vendor is responsible for activity under its credentials, unless Mochi's breach caused it.

**20.2 Mochi.** Mochi will maintain reasonable administrative, technical, and physical safeguards suited to the data it handles. It will ensure that card data is handled by it or its providers in line with the PCI DSS requirements that apply.

## 21. Representations and warranties

**21.1 Both parties.** Each party represents that it is validly existing or, if an individual, legally able to contract and acting in the course of business. It also represents that it has authority to enter into this Agreement, and that doing so does not breach another agreement.

**21.2 Vendor.** Vendor represents, on the Effective Date and on each Order, that:

(a) it owns or controls all rights needed to supply the Products and grant the rights in this Agreement, including for third-party models, datasets, APIs, and open-source components;

(b) the Products and their marketing comply with Applicable Law and do not infringe or misappropriate another person's rights;

(c) the information it has given Mochi is accurate and complete;

(d) the Products contain no malware or undisclosed data collection; and

(e) each Order reflects a genuine purchase, and not a cash advance, a payment to itself, or a sale for someone else.

**21.3 Mochi.** Mochi represents that it will perform its services with reasonable skill and care and in compliance with the Applicable Law that governs its role as seller.

**21.4 Disclaimer.** Except as stated in this Agreement, and to the extent the law allows, neither party gives any other warranty. Mochi does not promise uninterrupted service, any level of sales, or that every fraudulent Order or Chargeback will be prevented.

## 22. Indemnification

**22.1 By Vendor.** Vendor will defend Mochi, its Affiliates, and their personnel against third-party claims, including claims by Buyers, regulators, Acquirers, and Networks, and will pay the resulting damages, fines, settlements, and reasonable costs, to the extent arising from:

(a) a Product, including a claim that it is defective or infringes rights;

(b) a Prohibited Product;

(c) Vendor's marketing, EULA, or support;

(d) Vendor's breach of Section 5, 14, 17, 19, or 20; or

(e) Vendor's fraud, willful misconduct, or violation of Applicable Law.

**22.2 By Mochi.** Mochi will defend Vendor, its Affiliates, and their personnel against third-party claims, and will pay the resulting damages, fines, settlements, and reasonable costs, to the extent arising from:

(a) Mochi's failure to charge, report, or remit Indirect Tax for which it is responsible;

(b) a claim that Mochi's platform infringes intellectual property rights;

(c) Mochi's breach of Section 19 or 20; or

(d) Mochi's fraud, willful misconduct, or violation of Applicable Law.

**22.3 Procedure.** The party seeking indemnity will give prompt notice, allow the other to control the defense, and cooperate at the other's expense. Delay reduces the indemnity only to the extent it causes harm. The indemnifying party will not settle on terms that admit fault by, or impose non-monetary duties on, the other without its consent. Mochi may control its own dealings with Buyers, regulators, Acquirers, and Networks.

**22.4 Shared fault.** An indemnity is reduced to the extent that the indemnified party caused the loss.

## 23. Limitation of liability

**23.1 Excluded losses.** Neither party is liable for lost profits, lost revenue, loss of goodwill, or indirect, incidental, special, consequential, or punitive damages.

**23.2 General cap.** Each party's total liability arising out of this Agreement in any 12-month period is limited to the greater of (a) the Mochi Fees earned from Vendor's Transactions in that period and (b) US$5,000.

**23.3 Exceptions to both limits.** Sections 23.1 and 23.2 do not limit:

(a) Mochi's obligation to pay the Supplier Price and release the Reserve;

(b) Vendor's obligations for refunds, Chargebacks, Chargeback Fees, Network fines under Section 12.6, and negative balances;

(c) each party's responsibility for taxes under Section 14;

(d) indemnity obligations under Section 22, except as stated in Section 23.4;

(e) a breach of Section 6 or Section 17.6; or

(f) fraud, willful misconduct, or any liability that cannot be limited by law.

**23.4 Data and security cap.** Each party's total liability for breach of Section 19 or 20, including under any indemnity in Section 22, is limited to the greater of three times the general cap in Section 23.2 and US$50,000, except for fraud or willful misconduct.

**23.5 Basis.** These limits apply to every theory of liability and reflect the agreed allocation of risk. They do not affect rights that a Buyer has under consumer law.

## 24. Term, suspension, and termination

**24.1 Term.** This Agreement starts on the Effective Date and continues until terminated.

**24.2 For convenience.** Vendor may terminate on 30 days' written notice. Mochi may terminate on 60 days' written notice.

**24.3 For cause by either party.** A party may terminate immediately by written notice if the other materially breaches this Agreement and does not cure within 15 days of notice, or becomes insolvent, to the extent the law allows termination on that ground.

**24.4 Immediate termination by Mochi.** Mochi may terminate immediately by written notice if:

(a) Vendor sells a Prohibited Product, commits fraud, or gives materially false onboarding information;

(b) Vendor or an owner becomes a sanctions target;

(c) an Acquirer, Network, or authority requires it; or

(d) continuing would expose Mochi to material legal or regulatory liability that cannot reasonably be avoided by suspension.

Section 12.5(c) states a further right to terminate.

**24.5 Suspension.** Mochi may suspend some or all sales where it could terminate, or to the extent reasonably needed to deal with an urgent risk. Mochi will limit the scope and length of the suspension, give reasons where permitted, and restore service when the cause is resolved.

**24.6 Appeal.** Vendor may appeal a suspension, hold, or termination through the Dashboard. A person who did not make the original decision will review it within 10 business days.

## 25. Wind-down and continuity for subscribers

**25.1 No abrupt cut-off for Buyers.** On termination, Vendor will honor all entitlements and AI Credits already paid for. New sales stop on the termination date.

**25.2 Transition period.** Unless this Agreement ends under Section 12.5(c), 24.3 because of Vendor's breach, or 24.4, Mochi will, at Vendor's request, continue to process renewals for up to 90 days after the termination date on the terms of this Agreement.

**25.3 Portability.** On request made within 90 days after termination, Mochi will:

(a) export Vendor's product, subscription, and customer records in a common machine-readable format; and

(b) ask its Acquirer or vault provider to transfer saved card credentials to a PCI DSS Level 1 recipient that Vendor names, to the extent Applicable Law, Network Rules, and the provider allow.

Mochi will not charge for one standard export, will not contact those Buyers to discourage the move, and will not start a credential transfer that is barred by law or a fraud investigation.

**25.4 If Mochi closes the service.** Mochi will give at least 120 days' written notice before discontinuing its reseller service generally, unless the law, an Acquirer, or insolvency makes that impossible, and will provide the help described in Section 25.3.

**25.5 Notice to subscribers.** Mochi will tell affected subscribers when renewals will stop. After the last paid period, Mochi will not charge them.

**25.6 Final accounts.** Mochi will pay all remaining sums under Sections 9.3 and 10.6. Refunds and Chargebacks on past Orders remain subject to Sections 11, 12, and 13 after termination.

**25.7 Survival.** Sections 1, 2.4, 2.5, 3.6, 3.9, 8, 10 to 15, 18.2, 19, and 21.4 to 29 survive termination, as does any other term that by its nature should.

## 26. Confidentiality

**26.1 Duty.** Each party will use the other's non-public information only for this Agreement, protect it with reasonable care, and share it only with personnel, advisers, and providers who need it and are bound to protect it.

**26.2 Exceptions.** This does not apply to information that is public without breach, already known, independently developed, or lawfully received from another source. A party may disclose what the law, an Acquirer, or a Network requires and will give notice where permitted.

**26.3 Duration.** The duty lasts for 3 years after termination and, for trade secrets, as long as they remain trade secrets. This Section does not stop anyone from reporting a suspected violation of law to an authority. Personal Data is governed by Section 19.

## 27. Governing law and disputes

**27.1 Governing law.** The laws of the State of Delaware, USA, govern this Agreement and any related dispute, without regard to conflict-of-laws rules. The United Nations Convention on Contracts for the International Sale of Goods does not apply.

**27.2 Negotiation first.** A party with a dispute will send written notice describing it. The parties will try in good faith to resolve it within 30 days. This does not prevent an application for urgent relief.

**27.3 Arbitration.** Any dispute arising out of or in connection with this Agreement, including any question regarding its existence, validity or termination, shall be referred to and finally resolved by arbitration administered by the Singapore International Arbitration Centre ("**SIAC**") in accordance with the Arbitration Rules of the Singapore International Arbitration Centre for the time being in force, which rules are deemed to be incorporated by reference in this clause.

**27.4 Arbitration details.**

(a) The seat is Singapore, and Singapore law governs the arbitration agreement in this Section 27.

(b) There will be one arbitrator, and the language is English.

(c) The SIAC Streamlined Procedure and Expedited Procedure apply where their conditions are met.

(d) Hearings will be held by video unless the tribunal decides otherwise. For a dispute under US$25,000, the case will be decided on documents unless the tribunal considers a hearing necessary.

(e) The tribunal may award costs. Judgment on the award may be entered, and recognition sought, in any court with jurisdiction.

**27.5 Service.** Vendor agrees that notices of arbitration and procedural documents may be served at its verified email address together with courier delivery to its registered address. Vendor will keep both current.

**27.6 Interim relief.** Either party may ask a court with jurisdiction or a SIAC emergency arbitrator for interim relief to preserve assets, data, or rights. This does not waive arbitration.

**27.7 Buyers.** This Section applies only between Mochi and Vendor. It does not apply to Buyers.

## 28. Changes to this Agreement

**28.1 Notice.** Mochi may change this Agreement by giving at least 30 days' notice by email and in the Dashboard. A change that increases a fee, widens the Reserve range, or materially reduces Vendor's rights requires at least 60 days' notice.

**28.2 Right to leave.** If Vendor does not accept a change, it may terminate before the change takes effect, and the old terms will apply until termination and during any transition period under Section 25.2. Use of the service after the effective date is acceptance.

**28.3 Urgent changes.** Mochi may make a change on shorter notice where Applicable Law, an Acquirer, or a Network requires it, but only to the extent required.

**28.4 No retroactive effect.** A change does not alter the Supplier Price, Mochi Fee, or Reserve for Transactions completed before it takes effect.

## 29. General

**29.1 Notices.** Mochi will send notices to Vendor's verified email address and the Dashboard. Vendor will send legal notices to the address in Schedule 5. Email notice is received on the next business day after sending, unless the sender receives a delivery failure message.

**29.2 Assignment.** Vendor may not assign this Agreement, or a sum owed under it, without Mochi's written consent, which will not be unreasonably withheld for a sale of Vendor's business to a buyer that passes onboarding. Mochi may assign to an Affiliate, or to a successor to its reseller business that assumes its obligations, with 30 days' notice.

**29.3 Electronic signature.** The parties may accept this Agreement electronically, including by click-through with a record of the version, time, and signatory. Electronic acceptance and records have the same effect as signed originals.

**29.4 Language.** The English version controls. A translation, including a Vietnamese one, is for convenience only, unless Applicable Law requires otherwise.

**29.5 Force majeure.** A party is not liable for delay caused by events beyond its reasonable control, if it takes reasonable steps to limit the effect. This does not excuse payment of money for longer than the event prevents payment.

**29.6 Third parties.** Except for persons entitled to indemnity under Section 22, no third party has rights under this Agreement.

**29.7 Anti-corruption.** Neither party will offer or accept a bribe or improper advantage in connection with this Agreement.

**29.8 Records.** Each party will keep accurate records of its performance for at least 5 years, or longer where the law requires.

**29.9 Entire agreement; severability; waiver.** This Agreement, with its Schedules and the policies it refers to, is the entire agreement on its subject. An unenforceable term will be limited to the minimum extent needed and the rest stays in force. A waiver must be in writing.

---

## Signatures

| | Mochi Payments Inc. | Vendor |
|---|---|---|
| Signature | | |
| Name, title, and date | As recorded in Schedule 5 | As recorded in Schedule 5 |

---

## Schedule 1: Fee Schedule and worked settlement

### Part A. Charges

| Charge | Amount | Basis |
|---|---|---|
| Mochi Fee | 4.5% + US$0.40 | Each successful Transaction, on the Order Total including Indirect Tax. Not returned on a refund or Chargeback, subject to Section 8.3 |
| FX Spread | 0.8% if the previous calendar month's Payouts were US$10,000 or more; otherwise 1.0% | Payouts converted from US dollars |
| Chargeback Fee | US$15.00 | Each Chargeback, regardless of outcome |
| Rolling Reserve | Not a charge | Deferred part of the Supplier Price; see Schedule 3 |

### Part B. One Transaction

A consumer in a country with a 19% VAT rate buys a US$30.00 subscription, priced before tax. This assumes that Mochi is registered to sell there.

| Line | Calculation | US$ |
|---|---|---:|
| Net Sale Price | | 30.00 |
| Indirect Tax | 19% × 30.00 | 5.70 |
| **Order Total charged to the Buyer** | 30.00 + 5.70 | **35.70** |
| Mochi Fee | 4.5% × 35.70 = 1.6065, rounded to 1.61; plus 0.40 | 2.01 |
| **Supplier Price** | 30.00 − 2.01 | **27.99** |
| Reserve (Standard tier) | 5% × 30.00 | 1.50 |
| Payable in the first monthly Payout after the 7-day pending period | 27.99 − 1.50 | 26.49 |
| Payable in the first monthly Payout after the 60-day Reserve period | | 1.50 |

### Part C. One monthly settlement

Vendor has 100 Transactions identical to Part B. Two are refunded in full, and one is charged back. Vendor is in Indonesia and the Payout is made in rupiah, where Mochi offers that currency. Last month's Payouts were below US$10,000, so the FX Spread is 1.0%. The Mid-Market Rate of 16,000 rupiah per US dollar is illustrative. For simplicity, all Transactions have left the pending period, and the refunds and the Chargeback arrive before the Payout.

| Line | Calculation | US$ |
|---|---|---:|
| Order Totals charged to Buyers | 100 × 35.70 | 3,570.00 |
| Less Indirect Tax, for Mochi to remit or refund | 100 × 5.70 | (570.00) |
| **Gross Sales** | 100 × 30.00 | **3,000.00** |
| Less Mochi Fee | 100 × 2.01 | (201.00) |
| **Supplier Price** | 100 × 27.99 | **2,799.00** |
| Less Reserve deferred | 5% × 3,000.00 | (150.00) |
| Less refund adjustments | 2 × 30.00 | (60.00) |
| Less Chargeback adjustment | 1 × 30.00 | (30.00) |
| Less Chargeback Fee | 1 × 15.00 | (15.00) |
| **Payout before conversion** | | **2,544.00** |

| Conversion | Calculation | Rupiah |
|---|---|---:|
| At the Mid-Market Rate | 2,544.00 × 16,000 | 40,704,000 |
| FX Spread | 1.0% × 40,704,000 (equal to US$25.44) | (407,040) |
| **Payout received, before any charge by Vendor's bank** | 2,544.00 × 15,840 | **40,296,960** |

**US dollar Payout.** A Vendor paid in US dollars, including a Vendor in Vietnam under Section 9.7, has no conversion and no FX Spread. It would receive US$2,544.00, before any bank charges.

**Later release.** If nothing further is set off, the US$150.00 Reserve is released 60 days after the Settlement Dates, paid in the next monthly Payout, and converted at the rate for that Payout.

**Check.** Vendor receives US$2,544.00 + US$150.00 = US$2,694.00 before conversion. That equals 97 completed sales × US$30.00 (US$2,910.00), less 100 Mochi Fees (US$201.00), less one Chargeback Fee (US$15.00).

**At the Elevated tier**, the Reserve would be US$300.00, the Payout before conversion US$2,394.00, and the release would follow after 90 days, in the next monthly Payout.

**Chargeback Ratio in this example.** One Chargeback on 100 Transactions is 1.00%. That is above 0.50%, so a warning and remediation plan apply. The termination right in Section 12.5 does not arise, because there were fewer than 5 Chargebacks in the month.

---

## Schedule 2: Prohibited Products

### Part A. AI and synthetic media

1. Child sexual abuse material, or any sexualized depiction of a minor, whether real, altered, or fully synthetic.
2. Non-consensual intimate imagery, including "nudification", face-swap pornography, and tools intended to create it.
3. Deepfakes or voice clones used to impersonate a real person without consent, to deceive, to defraud, or to interfere with an election. Clearly labelled parody that is lawful is not prohibited.
4. Tools marketed to defeat identity, liveness, age, or biometric verification.
5. Untargeted scraping of facial images, biometric surveillance databases, and social scoring.
6. Automated phishing, scam scripts, fake reviews, fake engagement, bot accounts, or spam.
7. Tools for harvesting, testing, or selling credentials, cookies, session tokens, or personal data, and scrapers that bypass logins or technical access controls without authorization.
8. Resale of access, API keys, or credits for a third party's AI model or account without that party's permission, including shared or stolen accounts.
9. Malware, ransomware, exploit kits, or AI tools intended to create them. Lawful, authorized security research tools need prior written approval.
10. Instructions or tools for chemical, biological, radiological, nuclear, or explosive weapons.
11. AI services presented as licensed medical, legal, or financial advice without the licence the law requires, or making unsupported cure or profit claims.
12. AI companions or adult content available to minors, and any adult content without prior written approval.
13. Academic services sold for submitting work dishonestly.

### Part B. General

14. Illegal goods or services, and anything that infringes copyright, trademarks, or privacy, including pirated software, leaked courses, and unauthorized keys.
15. Technical support, registry cleaners, or security software sold by telemarketing or by alarming pop-ups.
16. Gambling, lotteries, prediction or betting tips, and paid randomized rewards with cash value.
17. Investment signals, trading bots with profit claims, unregistered securities, token sales, and exchange or transfer of digital assets.
18. Money transmission, lending, debt collection, credit repair, gift cards usable at third parties, or other financial services.
19. Get-rich-quick offers, pyramid or multi-level schemes, and misleading income claims.
20. Physical goods, and human-performed services that are not incidental to a digital Product.
21. Weapons, drugs, tobacco, counterfeit documents, and prescription medicines.
22. Content that promotes violence, terrorism, self-harm, trafficking, or hatred toward protected groups.
23. Stalkerware and covert monitoring of another person.
24. Any product that a sanctions program, export control, Acquirer, or Network prohibits Mochi from selling.
25. Any arrangement in which Vendor collects payment for undisclosed third-party sellers.

Mochi may update this Schedule under Section 28 and may give immediate notice of an addition that the law, an Acquirer, or a Network requires.

---

## Schedule 3: Reserve matrix

| | Standard tier | Elevated tier |
|---|---|---|
| Rate, on Gross Sales net of tax | 5% | 10% |
| Holding period from the Settlement Date | 60 days | 90 days |
| Applies when | Default for approved vendors | Mochi so decides after any trigger below is met |
| Review | On request every 90 days | On request every 90 days, and automatically after 90 days without a trigger |

**Elevated tier triggers**

1. A Chargeback Ratio of 0.50% or more in the last completed calendar month.
2. Annual or longer prepaid terms, or unredeemed AI Credits, that make up a material share of Gross Sales, where the undelivered value materially exceeds the Standard Reserve.
3. A refund rate, sales spike, or change of business model that is materially out of line with Vendor's history or stated plans.
4. Adverse onboarding findings that do not justify refusal, or incomplete re-verification.
5. An Acquirer or Network instruction concerning Vendor.
6. Failure to provide or carry out a remediation plan under Section 12.5(a).

**Intermediate levels.** Mochi may choose any rate from 5% to 10% and any period from 60 to 90 days where a full move to the Elevated tier would be disproportionate.

**Illustration on US$10,000 of steady weekly Gross Sales**

| | Deferred each week | Approximate steady-state balance |
|---|---:|---:|
| Standard | US$500 | US$4,286 (500 × 60 ÷ 7) |
| Elevated | US$1,000 | US$12,857 (1,000 × 90 ÷ 7) |

---

## Schedule 4: Data protection

### Part A. Controller-to-controller sharing

1. **Data.** Buyer name, email, country, order details, subscription status, tax status, and dispute correspondence. No full card numbers are shared.
2. **Transparency.** Each party publishes its own privacy notice and answers requests about the processing it controls. Each will pass on, within 5 business days, a request meant for the other.
3. **Deletion.** Vendor deletes Buyer data when it is no longer needed for the purposes in Section 19.3, subject to legal retention.
4. **EU and Swiss transfers.** Where the EU GDPR or Swiss law restricts a transfer from one party to the other, Module One of the EU Standard Contractual Clauses (Commission Implementing Decision (EU) 2021/914) applies and forms part of this Agreement. Clause 7 applies. The option in Clause 11 does not apply. For Clauses 17 and 18, the law and courts of Ireland apply. The party disclosing the data is the exporter. Annex I is completed by Part C and Annex II by Part D of this Schedule. For Swiss transfers, references are read to fit Swiss law.
5. **UK transfers.** Where UK law restricts a transfer, the UK International Data Transfer Addendum to the EU Clauses applies, completed with the same information. Either party may end the Addendum as its section 19 allows.
6. **Priority.** The Standard Contractual Clauses prevail over this Agreement. Section 27 does not apply to claims under them.

### Part B. Mochi as processor for migration staging

1. **Scope.** Mochi copies and stages LS customer and subscription records on Vendor's documented instructions, for the purpose in Section 17, until the individual becomes a Mochi Buyer or the migration ends.
2. **Mochi's duties.** Mochi will: keep staff under confidentiality duties; apply the measures in Part D; use sub-processors only under equivalent written terms and with 14 days' notice of changes, during which Vendor may object; help Vendor respond to individuals and meet security, breach, and impact-assessment duties; notify Vendor of a personal data breach without undue delay; provide information needed to show compliance and allow a reasonable audit once a year; and tell Vendor if an instruction appears unlawful.
3. **End of processing.** Mochi deletes staged records of individuals who do not migrate within 60 days after the migration ends, unless the law requires retention.
4. **Transfers.** Where needed, Module Two of the EU Standard Contractual Clauses applies on the same basis as Part A, using option 2 in Clause 9(a) with the 14-day period above.

### Part C. Description of processing

| Item | Description |
|---|---|
| Individuals | Buyers, their authorized users, and migrated LS customers |
| Categories of data | Those in Part A, item 1; for migration, also LS customer and subscription identifiers |
| Sensitive data | None intended |
| Frequency and duration | Continuous during the term; retention as stated above and as tax and dispute law requires |
| Purpose | Sale, delivery, support, tax, fraud prevention, dispute handling, and migration |
| Competent authority | The authority that applies under Clause 13. For the default, the Irish Data Protection Commission |

### Part D. Security measures

Encryption in transit and at rest; role-based access with multi-factor authentication; logging and review of administrative access; separation of production and test data; tokenized card data held by PCI-compliant providers; vulnerability management; tested backups; and an incident-response process.

### Part E. Vietnam

1. Each party is responsible for its own processing and cross-border transfer impact assessments, filings, notices, and consents under Law No. 91/2025/QH15 and Decree No. 356/2025/ND-CP.
2. Each party will give the other the information that it reasonably needs for a dossier in time for any filing deadline.
3. If an authority lawfully suspends a transfer, the parties will agree on a lawful alternative, or suspend the affected processing.

---

## Schedule 5: Details to complete before signature

| # | Item | Status |
|---|---|---|
| 1 | Mochi's registered office, principal address, and Delaware file number | Company to confirm |
| 2 | Mochi's authorized signatory: name, title | Company to confirm |
| 3 | Mochi's legal-notice and support email addresses. Proposed: legal@mochipayments.com and support@mochipayments.com | Confirm that mailboxes are active |
| 4 | Mid-Market Rate source to be named in the Dashboard | Company to select |
| 5 | Vendor's legal name, legal form, registration number, and registered address | From onboarding |
| 6 | Vendor's authorized signatory, verified email address, and signature date | From onboarding |
| 7 | Vendor's tax form type, tax residence, payout currency, and payout account | From onboarding |
| 8 | Reserve tier at approval, if not Standard | From onboarding |
| 9 | EU and UK representatives under Article 27 GDPR and UK GDPR | Company to appoint if required |
| 10 | Privacy notice, Buyer Terms, and brand guideline web addresses | Company to publish |

---

