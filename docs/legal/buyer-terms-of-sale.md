# Mochi Payments Buyer Terms of Sale and Checkout Disclosures

> Draft for review by licensed counsel. Not legal advice.
> Version 0.1, 24 December 2026. Not yet approved for publication.

**Part A** is the text shown at checkout and in receipts. **Part B** is the full Terms of Sale.

---

# Part A: Checkout disclosure copy

Text in {braces} is filled in by the checkout for each order. The rendered examples use a fictional product.

## A1. Seller disclosure (all orders, directly above the payment button)

> **Sold by Mochi Payments Inc.**
> You are buying from Mochi Payments Inc., an authorized reseller of {product}, which is made and supported by {publisher}. Mochi charges your payment method, handles sales tax, VAT, and GST, and is responsible for your order and refunds. Your statement will show **{descriptor}**.
> By placing this order you agree to the Mochi [Terms of Sale]. Use of the product is also covered by {publisher}'s [License Terms]. See our [Privacy Notice] and [Refund Policy].

## A2. Order summary (all orders)

> {product} – {plan}
> Price: {net amount}
> {tax name} ({rate}): {tax amount}
> **Total due today: {total} {currency}**

- Show the final total, including tax, before the Buyer pays. Show consumers tax-inclusive prices wherever local law requires it.
- If tax depends on the address, say "Tax calculated from your billing address" until it is known, and never raise the total after the Buyer clicks the button.

## A3. Subscription disclosure and consent

Show this box next to the consent checkbox and the button. It must be readable without clicking, scrolling inside a box, or hovering.

> **Your subscription renews automatically**
> - **Today:** {total today}
> - **Then:** {renewal total} every {interval}, starting {next charge date}, until you cancel
> - **Minimum commitment:** {none, or the term and its total cost}
> - **Cancel any time** online, from the link in your receipt or at your Mochi order page. Cancel before {cancel-by date and time zone} to avoid the next charge.
> - **Reminders:** {reminder statement from the table in Section 6.4}

Checkbox, **not pre-ticked** and separate from acceptance of the Terms of Sale:

> ☐ I agree that Mochi Payments Inc. will charge my payment method **{renewal total} every {interval}** until I cancel.

**Rendered example**

> **Your subscription renews automatically**
> - **Today:** $20.00
> - **Then:** $20.00 every month, starting January 24, 2027, until you cancel
> - **Minimum commitment:** none
> - **Cancel any time** online, from the link in your receipt or at your Mochi order page. Cancel before 11:59 p.m. Pacific Time on January 23, 2027 to avoid the next charge.
> - **Reminders:** we email you at least once a year with your price and how to cancel.
>
> ☐ I agree that Mochi Payments Inc. will charge my payment method **$20.00 every month** until I cancel.

## A4. Free or discounted trial (replaces the first two lines of A3)

> - **Today:** {trial price, including $0.00} for {trial length}
> - **On {conversion date}:** your trial ends and we charge **{full total}**, then {full total} every {interval} until you cancel
> - We will email you at least 7 days before that first charge, with a cancellation link

For a 7-day trial, the notice is sent immediately after sign-up. Trials shorter than 7 days that convert to a paid plan are not offered.

Checkbox, not pre-ticked:

> ☐ I agree that my trial becomes a paid subscription on **{conversion date}**, and that Mochi Payments Inc. will then charge **{full total} every {interval}** until I cancel.

## A5. Saved payment method and merchant-initiated charges

Show this when a card will be stored. For subscriptions, show it below the A3 or A4 checkbox.

> Mochi Payments Inc. will save this payment method and use it for the charges described above, even when you are not present. We will tell you before changing the amount or timing. You can remove it or withdraw permission on your Mochi order page. Removing it does not cancel amounts already owed.

Optional checkbox for one-time buyers, not pre-ticked:

> ☐ Save my payment method for faster checkout with Mochi. I will confirm each future purchase myself.

## A6. Automatic top-up of AI credits

Separate checkbox, not pre-ticked. It is never bundled with the subscription consent.

> ☐ **Turn on automatic top-up.** When my balance falls below **{threshold} credits**, Mochi Payments Inc. will charge my saved payment method **{recharge total}** for **{quantity} credits**, up to **{monthly limit}** per calendar month, until I turn this off. I can turn it off at any time on my Mochi order page.

## A7. EU, EEA, and UK consumers: starting during the withdrawal period

The checkout shows the version that matches the product. Do not show the A7(b) waiver for SaaS, APIs, or AI credits.

**(a) SaaS, APIs, and AI credits.** Checkbox, not pre-ticked, required for immediate access:

> ☐ Please start my access now, during my 14-day withdrawal period. I can still withdraw within 14 days. For AI credits, I will pay for the credits I use before I withdraw.

Display below it:

> **Your right to withdraw.** You can withdraw within 14 days of your order without giving a reason, using the "Withdraw from contract here" button on your Mochi order page, by email, or by any clear statement. For SaaS, Mochi refunds the full price. For AI credits, Mochi refunds the credits you have not used.

If the Buyer does not tick the box, offer access from the end of the 14-day period, or let the Buyer leave without paying.

**(b) Downloadable files only.** Two statements in one checkbox, not pre-ticked:

> ☐ I want my download to be available immediately, during my 14-day withdrawal period, **and** I understand that I lose my right to withdraw once the download starts.

The confirmation email must repeat this consent and acknowledgment. If it does not, the right to withdraw is not lost.

**(c) Mixed products.** If it is unclear whether a product is a service or a file, use version (a).

## A8. Payment button

The button is the last item, below every disclosure. Its label must make the payment obligation clear.

| Order type | Button text |
|---|---|
| One-time purchase or AI credits | **Pay {total}** |
| Paid subscription | **Subscribe and pay {total}** |
| Free trial that converts | **Start free trial, then pay {full total}/{interval}** |
| Discounted trial that converts | **Pay {trial price} now, then {full total}/{interval}** |
| Consumers in Germany and Austria (German-language checkout) | **Zahlungspflichtig bestellen** or **Zahlungspflichtig abonnieren** |

Line directly under the button:

> Payment is taken by Mochi Payments Inc. and will appear as {descriptor}.

## A9. Statement descriptor

- **Format:** `MOCHI* ` followed by a short product name or order reference, in capital letters.
- **Limit:** 22 characters in total, including the asterisk and spaces.
- **Mochi's name always comes first**, because Mochi is the seller. The text after the asterisk identifies the purchase. It should not be the vendor's company name.
- Abbreviate so that the product stays recognizable. Do not simply cut the text off.

| Example | Characters |
|---|---:|
| `MOCHI* SAMPLEWRITER` | 19 |
| `MOCHI* SAMPLEWRITER PR` | 22 |
| `MOCHI* ORDER 48213907` | 21 |

## A10. Receipt and confirmation email

**Body**

> **Thanks for your order.**
> Sold by: Mochi Payments Inc., {address}, {tax registration number, where applicable}
> Order {number}, {date}
> {product} – {plan}, published by {publisher}
> Price {net amount}, {tax name} {tax amount}, **total {total} {currency}**
> Paid with {card brand} ending {last four}. Your statement will show {descriptor}.
> {For subscriptions: renewal amount, interval, next charge date, and cancel-by date}
> {For EU, EEA, and UK consumers: the A7 consent given, with date and time, and withdrawal instructions}

**Footer**

> Mochi Payments Inc. is the seller of this product and is responsible for your order.
> **[Cancel subscription] · [Request a refund] · [Withdraw from contract here] · [Download invoice]**
> Questions about the charge or your order: support@mochipayments.com. Help using the product: {publisher support email}. If the publisher does not resolve a problem, contact us and we will.
> Don't recognize this charge? Contact us first. We can usually find it from your email address and the last four digits of your card. This does not affect your right to contact your bank.

Show "Withdraw from contract here" to EU and EEA consumers throughout the withdrawal period, and to UK consumers as a matter of practice.

## A11. Mochi order page: cancel and withdraw

**Cancel flow.** Opened from the receipt or order page, using a secure email link and no password:

> **Cancel {product}?** You keep access until {end date}. You will not be charged again.
> **[Confirm cancellation]** [Keep subscription]

A retention offer may appear only on this same screen, next to an equally prominent **[Confirm cancellation]** button. Do not require a reason, a call, or a chat.

**Withdrawal flow.** The button reads **Withdraw from contract here**. The form asks only for name, order number (pre-filled), and where to send the acknowledgment. The final button reads **Confirm withdrawal**.

> **Automatic acknowledgment:** We received your withdrawal from order {number} on {date} at {time and time zone}. Here is what you sent us: {statement}. We will confirm your refund separately.

---

# Part B: Terms of Sale

**Last updated:** 24 December 2026 (draft)

## 1. Who you are buying from

**1.1** The seller is **Mochi Payments Inc.**, a Delaware corporation ("**Mochi**", "**we**", "**us**"). We are an authorized reseller of software, online services, digital files, and AI credits (each a "**Product**") made by independent developers (each a "**Publisher**").

**1.2** Your contract to buy the Product is with Mochi, not with the Publisher. We charge you, handle tax, and are responsible to you for the order, for refunds, and for the Product meeting your legal rights.

**1.3** Your use of the Product is also covered by the Publisher's license or service terms. The Publisher grants that license to you directly. If those terms conflict with these Terms on price, payment, tax, renewal, cancellation, or refunds, these Terms apply. Nothing in the Publisher's terms reduces your rights under these Terms or the law.

**1.4** "**Consumer**" means an individual who buys mainly for personal purposes. "**Business Buyer**" means anyone else. Some Sections treat them differently.

## 2. Your order

**2.1** You must be at least 18, or the age of majority where you live, or have a parent or guardian place the order.

**2.2** You place an order by clicking the payment button. The contract is formed when we email your confirmation or give you access, whichever is first. We may decline an order for reasons such as suspected fraud, legal restrictions, or an obvious pricing error. If we decline after charging you, we refund the full amount.

**2.3** Check your email address, location, and tax details before you order. We use them to deliver the Product and calculate tax.

**2.4** We keep a copy of these Terms and your order and email you both. The contract is in English unless checkout says otherwise.

## 3. Prices, currency, and tax

**3.1** Checkout shows the full price, tax, and total before you pay.

**3.2** Mochi calculates, charges, and remits the sales tax, VAT, GST, or similar tax that applies to our sale to you. This is based on information such as your billing address, card country, and IP address. Your receipt shows the tax charged.

**3.3** Business Buyers may enter a valid tax registration number at checkout. Where the reverse charge applies, you must account for the tax. If a number is invalid, we may charge the tax later.

**3.4** Where a sales tax exemption applies, send us your certificate before you order, or promptly afterwards for a correction.

**3.5** Your bank may charge its own currency conversion or international fee. We do not control or receive it.

## 4. Payment

**4.1** You authorize Mochi to charge your payment method for the total shown. Your statement will show a name beginning with **MOCHI***.

**4.2** If you agree to a subscription, a trial that converts, or automatic top-up, you also authorize Mochi to store your payment method and charge it when due, without you being present, on the terms shown at checkout. You may withdraw this permission at any time by cancelling, turning off automatic top-up, or removing the payment method.

**4.3** If a renewal payment fails, we may retry it a limited number of times and will email you. Your access may be paused. We do not charge a late fee.

**4.4** Card networks may give us updated card details when your card is replaced. You can ask your bank to opt out.

## 5. Delivery and access

**5.1** Digital Products are normally delivered within minutes, by email, download, license key, or account access. The Publisher performs delivery for us. If a longer time applies, checkout says so.

**5.2** If you do not receive your Product within 24 hours, contact us. We will arrange delivery or refund you in full.

**5.3** Technical requirements and important compatibility limits appear on the product page or at checkout.

## 6. Subscriptions, trials, and price changes

**6.1 Renewal.** A subscription renews automatically at the price and interval shown at checkout until you cancel. We ask for your separate consent to this before we first charge you.

**6.2 Cancellation.** You can cancel online at any time from the link in your receipt or on your Mochi order page, or by emailing us. You do not need to give a reason. Cancellation takes effect at the end of the period you have paid for, and you keep access until then. Cancel before the time shown in your order or reminder to avoid the next charge. If you were charged after asking us to cancel, we refund that charge. We confirm every cancellation by email within 24 hours.

**6.3 Trials.** Checkout shows when a trial ends and what you will pay. If you cancel before it ends, you pay nothing more. A discounted trial is charged at the price shown.

**6.4 Notices we send.** Every notice states the amount, the date, and how to cancel.

| Event | When we send it |
|---|---|
| Confirmation of your subscription | Immediately, and always within 1 business day |
| End of a free or discounted trial | At least 7 days and at most 21 days before the first full charge. For a 7-day trial, immediately after sign-up |
| Renewal of a term of one year or longer | A first reminder 30 to 45 days before renewal and a second 7 to 14 days before |
| All other continuing subscriptions | At least once every 12 months. For UK Consumers, before a renewal payment at least once every 6 months |
| UK Consumers: start of a renewal cooling-off period (Section 9.3(b)) | On the first day of that period, in a separate email |
| Price increase or material change | At least 14 days and at most 28 days before it takes effect |
| Cancellation or withdrawal | Acknowledgment within 24 hours |

**6.5 Price changes.** A price change applies only from your next renewal after our notice. If you do not agree, cancel before then. Where the law where you live requires your agreement, the new price applies only if you give it.

**6.6 Changes to the Product.** The Publisher may update a Product, including to keep it secure. If a change materially reduces what you paid for, you may cancel and receive a refund for the unused part of your paid period, plus any further remedy the law gives you.

## 7. AI credits

**7.1** AI credits are prepaid units for using one Publisher's Product. They are not money. You cannot transfer them, use them elsewhere, or exchange them for cash, except where these Terms or the law provide for a refund.

**7.2** The number of credits used for each action is shown by the Product. You can see your balance and usage history in the Product.

**7.3** Purchased credits do not expire while the Product is offered, unless a lawful expiry date was clearly shown before you bought them. Credits included in a subscription may reset each billing period if checkout says so. Free promotional credits may expire, and are used before purchased credits.

**7.4** If the Product closes, we refund the value of your unused purchased credits.

**7.5** Automatic top-up works only if you switch it on. The trigger, amount, and monthly limit are those you agreed to. Turning it off stops future top-ups immediately.

## 8. Refunds

**8.1 SaaS: 14 days.** You may request a full refund, including tax, within 14 days after:

(a) your first payment for a SaaS or other subscription Product, including the first full payment after a trial; or

(b) the renewal of a subscription with a term of one year or longer.

You do not need to give a reason. Later monthly or other short-term renewals are not refundable under this Section 8.1, but other rights in these Terms and the law still apply.

**8.2 AI credits.** Within 14 days after you buy credits, including by automatic top-up, you may request a refund for the purchased credits you have **not used**. **Credits you have used are not refundable.** The refund is:

> price paid, with tax × unused purchased credits ÷ credits purchased

*Example:* you pay $50.00 plus $5.00 tax for 10,000 credits and use 2,500. We refund 7,500 ÷ 10,000 of $55.00, which is **$41.25**.

**8.3 Downloads and license keys.** You may request a refund within 14 days if you have not downloaded the file or used the key. After that, we refund only if the Product is faulty, is not as described, or the law requires it.

**8.4 Problems with a Product.** If a Product is faulty, missing, or not as described, tell us at any time. The 14-day limit does not apply. We will have it corrected, or refund you, as your legal rights require.

**8.5 Errors and unauthorized charges.** We refund duplicate and incorrect charges in full. If you report a charge you did not authorize, we investigate promptly and refund it if it was unauthorized.

**8.6 How to ask.** Use the refund link in your receipt or email support@mochipayments.com. We answer within 2 business days. We send approved refunds to the original payment method within 5 business days, and always within any legal deadline. Your bank may take longer to post them.

**8.7 Effect of a refund.** Your access to the refunded Product ends, and unused refunded credits are removed.

**8.8 Fair use.** We may decline a repeated voluntary refund for the same Product, or one involving fraud or clear abuse. This does not limit rights given to you by law.

**8.9 Refund decision table**

| Situation | Time limit | Result |
|---|---|---|
| First SaaS payment, or first full payment after a trial | 14 days | Full refund with tax, even if used |
| Renewal of a yearly or longer plan | 14 days | Full refund with tax, even if used |
| Monthly or other short renewal | None under our policy | No refund. Access continues to the end of the period. Exceptions: any row below, or local law |
| Charged after you cancelled | Any time | Full refund of that charge |
| AI credits, none used | 14 days | Full refund with tax |
| AI credits, some used | 14 days | Refund for the unused share only |
| AI credits, all used | Not applicable | No refund, unless the credits or Product were faulty |
| Unused AI credits when the Product closes | Any time | Refund for unused purchased credits |
| Free promotional credits | Not applicable | No cash value |
| Download or key, not accessed | 14 days | Full refund with tax |
| Download or key, accessed | Not applicable | No refund, unless faulty or required by law |
| Faulty, not delivered, or not as described | Legal period where you live | Correction or refund under your legal rights |
| Duplicate, wrong amount, or unauthorized | Any time; report promptly | Full refund of the error |
| EU, EEA, or UK Consumer who withdraws in time | See Section 9 | Refund under Section 9 if it is more generous |
| Order bought from Lemon Squeezy before moving to Mochi | Lemon Squeezy's terms | Contact Lemon Squeezy. Mochi refunds only its own charges |
| A bank dispute is already open for the charge | While the dispute is open | We settle it through the dispute, so that you are not paid twice |

## 9. Your legal rights by region

**9.1 Priority.** Nothing in these Terms excludes or limits a right that the law gives you and that cannot be waived. If a rule below or your local law is more generous than Section 8, you get the more generous result.

**9.2 EU and EEA Consumers**

(a) **Right to withdraw.** You may withdraw from the contract within 14 days after the day it was formed, without giving a reason. Use the "Withdraw from contract here" button on your order page, send the model form below, or make any clear statement. Sending it before the period ends is enough.

(b) **SaaS and other digital services.** You keep this right even if you asked us to start immediately. We refund the full price and do not deduct for use.

(c) **AI credits.** If you asked for immediate access at checkout, you pay for the credits used before you withdraw, and we refund the rest. If we did not obtain that request or did not properly inform you, you owe nothing for them.

(d) **Downloaded files.** You lose the right once the download starts, but only if you gave express consent, acknowledged the loss, and received our confirmation of both.

(e) **Refund timing.** We refund within 14 days after you tell us, using the same payment method and at no cost to you.

(f) **Late information.** If we did not inform you of this right as required, the period is extended by up to 12 months.

(g) **Conformity.** Digital content and services must match their description, be fit for purpose, and receive necessary updates. If they do not, you may be entitled to have them brought into conformity, to a price reduction, or to end the contract. These claims are made against Mochi as seller.

**9.3 UK Consumers**

(a) You may cancel within 14 days after the day you enter the contract, on the same terms as Section 9.2(a) to (f).

(b) For subscriptions made on or after 1 January 2027, you have a further 14-day cooling-off period after your first full payment following a free or discounted trial, and after each renewal that commits you for 12 months or more. We will email you when it starts. For SaaS, we refund the full payment. For credits, we may keep the value of those used during that period.

(c) Digital content must be of satisfactory quality, fit for purpose, and as described, and services must be performed with reasonable care and skill.

**9.4 US Consumers.** Your state may give you further rights on automatic renewal, cancellation, gift certificates, or refunds. These apply in full. If your state requires a different notice period, we follow it.

**9.5 Australia and New Zealand.** Our Products come with guarantees that cannot be excluded under the Australian Consumer Law or the New Zealand Consumer Guarantees Act. For a major failure, you may be entitled to a refund or replacement and to compensation for reasonably foreseeable loss.

**9.6 Other countries.** Consumers elsewhere, including in Canada, Brazil, India, Japan, South Korea, and Vietnam, keep the mandatory rights of their local law, including any longer cancellation period.

**9.7 Model withdrawal form.** You may use this form, but do not have to.

> To Mochi Payments Inc., support@mochipayments.com:
> I hereby give notice that I withdraw from my contract for the following Product:
> Order number:
> Ordered on:
> Name:
> Address:
> Date:

## 10. Using the Product

**10.1** You receive a right to use the Product under the Publisher's license. You do not acquire ownership of its intellectual property.

**10.2** You may not resell a Product, share credentials beyond your plan, or use a Product unlawfully. The Publisher may suspend access for a serious breach of its license.

**10.3** AI output can be wrong. Check it before relying on it, especially for medical, legal, financial, or safety decisions. This does not limit your rights if the Product is faulty.

**10.4** You may not buy or use a Product if you are subject to sanctions by the United States, EU, UK, or United Nations, or are in a territory where the sale is prohibited.

## 11. Problems, questions, and chargebacks

**11.1** Contact us about any order, charge, tax, cancellation, or refund. For help using a Product, the Publisher is usually fastest. If the Publisher does not resolve the problem, we will take it up and give you an answer.

**11.2** We ask you to contact us before disputing a charge with your bank, because we can usually resolve it faster. You do not have to. We will never charge you a fee or retaliate because you raised a dispute in good faith.

**11.3** If you dispute a charge, we may send the bank evidence of your order and usage, and may pause access to the disputed Product until the case ends.

## 12. Warranty and liability

**12.1 Our promise.** We will supply Products with reasonable care and as described at checkout.

**12.2 Consumers.** We are responsible for loss that you suffer as a foreseeable result of our breach of these Terms or our failure to use reasonable care. We are not responsible for loss that was not foreseeable, that we did not cause, or that relates to a business. If a faulty Product damages your device or digital content, you may be entitled to repair or compensation.

**12.3 Business Buyers.** To the extent the law allows, Products are otherwise provided without implied warranties. We are not liable for lost profits, revenue, or data, or for indirect or consequential loss. Our total liability for an order is limited to the greater of the amount you paid for it in the previous 12 months and US$100.

**12.4 What we never limit.** Nothing in these Terms limits liability for death or personal injury caused by negligence, for fraud, for gross negligence or willful misconduct where the law forbids it, or for any other liability that cannot lawfully be limited. Your statutory rights as a Consumer are unaffected.

## 13. Law and disputes

**13.1 Talk to us first.** Send your complaint to support@mochipayments.com. We aim to resolve it within 30 days. This does not extend or shorten a legal time limit.

**13.2 Consumers.** Delaware law governs these Terms, but you keep the protection of the mandatory laws of the place where you live. You may bring a claim in the courts of the place where you live, including small claims court. If you are an EU, EEA, or UK Consumer, we may bring a claim against you only in the courts of the country where you live.

**13.3 No forced arbitration for Consumers.** These Terms do not require Consumers to arbitrate, and do not waive a Consumer's right to join a class or collective action.

**13.4 Business Buyers.** Delaware law governs, without regard to conflict-of-laws rules. The state and federal courts in Delaware have exclusive jurisdiction. The UN Convention on Contracts for the International Sale of Goods does not apply.

**13.5 Alternative dispute resolution.** If the law requires us to use an alternative dispute resolution body, we will give you its details in our reply to your complaint. Otherwise we are not committed to using one.

## 14. Privacy

**14.1** The Mochi Privacy Notice explains how we use your data. We use it to process your order, calculate tax, prevent fraud, provide support, and meet legal duties.

**14.2** We share with the Publisher what it needs to deliver and support the Product, such as your name, email, and order details. We do not share your full card number. The Publisher is separately responsible for the data it handles, under its own privacy notice.

## 15. Moving from Lemon Squeezy

**15.1** Some subscriptions were first bought from Lemon Squeezy, a separate company. If your Publisher moves to Mochi, we will email you at least 14 days before our first charge. We will tell you that Mochi will be the new seller, the amount and date, how the charge will appear, and how to cancel.

**15.2** We will not charge you for a period you have already paid for through Lemon Squeezy. We will ask for new payment authorization where it is required. If you are charged twice, contact us and we will correct our charge within 2 business days.

**15.3** Mochi is not affiliated with Lemon Squeezy and is not responsible for its earlier charges.

## 16. General

**16.1 Changes.** The Terms in force when you order apply to that order. For an ongoing subscription, we give you notice of a material change as stated in Section 6.4, and you may cancel before it applies.

**16.2 Transfer.** We may transfer our contract to a successor that takes on our obligations, and will tell you. If this reduces your protection as a Consumer, you may cancel and receive a refund for the unused part.

**16.3 Events outside our control.** We are not liable for delay caused by events we could not reasonably prevent. If a delay lasts more than 14 days, you may cancel and receive a refund for what you did not receive.

**16.4 Severability and waiver.** If part of these Terms is unenforceable, the rest still applies. If we do not enforce a right at once, we do not give it up.

**16.5 Relationship with checkout.** If these Terms conflict with a specific statement shown to you at checkout, the version more favorable to you applies.

## 17. Contact

**Mochi Payments Inc.**, a Delaware corporation
Orders, billing, cancellation, refunds, and complaints: support@mochipayments.com
Legal notices: legal@mochipayments.com
Website: mochipayments.com

Our postal address, telephone number, and tax registration numbers are shown on this page and on your receipt.

---

