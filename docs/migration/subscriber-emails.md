# Migration emails

Status: copy for approval, 24 December 2026. Templates are queued by `enrolDue` and sent by `dispatchDue` in `src/migration/dunning.ts`. Seller emails are sent by the dashboard.

No churn rate is claimed here. "Zero churn" is the aim of the sequence, not a guarantee. Section 6 gives targets and how to measure them.

## 1. Rules for every email

**Sender**

| | Seller emails | Subscriber emails |
|---|---|---|
| From | `Mochi Payments <migration@mochipayments.com>` | `{seller_name} <billing@{seller_domain}>` |
| Reply-to | Mochi support | The seller's support address |
| Language | English and Vietnamese, by account setting | English |
| Authentication | SPF, DKIM, DMARC on mochipayments.com | SPF, DKIM, DMARC aligned with the seller's domain |

If the seller cannot authenticate its domain, use `{seller_name} via Mochi <{seller_slug}@mail.mochipayments.com>`. Never send from a lookalike domain.

**Making a real email easy to tell from phishing.** Buyers are right to distrust a message that asks for a card. So:

- The seller posts the same message in the product and on its website **before** the first email. Copy is in section 5.
- Every subscriber email says how to reach the same page without a link: open {product} and go to Billing.
- Links go to the seller's domain first, or to mochipayments.com. No link shorteners and no attachments.
- Never ask for a card number, password or code by email or reply.
- Show the product, amount and renewal date. Do not show the last four digits together with a request for action.
- No false urgency. Every date is the buyer's real date.

**Timing.** 09:00 to 20:00 in the buyer's time zone. The zone comes from the customer record, then the country, then the seller. Reminders are at least 20 hours apart. After an outage only the latest due reminder is sent.

**When sending stops**

| Event | Effect |
|---|---|
| Payment method added, subscription cancelled or opted out | All remaining emails of that sequence stop |
| Hard bounce or spam complaint | Everything stops for that address. The seller sees the list and uses another channel. |
| "Stop reminders" link | T-14, T-7 and T-3 stop. T-1 and the notices that the service is ending still go out. |
| Kill switch | Emails wait |

**Legal character**

- These emails are intended as transactional or relationship messages: they tell a subscriber about a change to a subscription they already have. US rules list that purpose explicitly (16 CFR 316.3).
- That holds only if the content stays with the change. **No offers, discounts, upgrades or product news** in any subscriber email. Mixed content is judged by its subject line and main purpose.
- Marketing consent imported from Lemon Squeezy is not needed for these messages, and these messages do not create it.
- The seller invitation (S1) is promotional when sent to someone without a Mochi account. It then needs a postal address, a working unsubscribe link and, in many countries, prior consent.
- Counsel must confirm the rules for each target country, and whether the 14-day notice is long enough for changes to consumer contracts there.

**Variables:** `{buyer_first_name}` falls back to "there". `{amount}` includes tax. `{date}` is written out, such as 15 March 2027. `{descriptor}` follows `MOCHI* PRODUCT`. `{banner_url}` is the seller's public page about the move. `{mochi_footer}` is:

> Payments for {product} are handled by Mochi Payments Inc., {mochi_address}. You received this email because you have an active subscription to {product}. Questions: {seller_support_email}.

---

## 2. Seller emails

### S1. Invitation

**Send when:** the seller has asked for migration information or has an account without a connected store. **Stop when:** a store is connected, or the seller unsubscribes. **Button:** `/migrate/connect`

**English**

> **Subject:** Lemon Squeezy stops on March 31. Here is what moves and what doesn't
> **Preheader:** Your catalog moves with an API key. Saved cards need one approval from you.
>
> Hi {seller_first_name},
>
> Lemon Squeezy will stop processing payments on March 31, 2027, including renewals of existing subscriptions.
>
> Mochi can import your products, prices, discount codes, customers and license keys with your API key. You see a full preview before anything is written.
>
> Saved cards take longer. You ask Lemon Squeezy to release them, and Stripe then needs your written approval. To leave enough time, submit that request by **January 15**.
>
> PayPal subscribers cannot be moved to another provider. They will need to add a new payment method, and we will help you ask them.
>
> **[See my migration preview]**
>
> Our fee is 4.5% + $0.40 per transaction. Connecting a store costs nothing and changes nothing in Lemon Squeezy.
>
> The Mochi team

**Tiếng Việt**

> **Tiêu đề:** Lemon Squeezy dừng ngày 31/3: phần nào chuyển được, phần nào không
> **Dòng xem trước:** Sản phẩm chuyển bằng API key. Thẻ đã lưu cần bạn duyệt.
>
> Chào {seller_first_name},
>
> Từ ngày 31/3/2027, Lemon Squeezy ngừng xử lý mọi giao dịch, kể cả các lần gia hạn của gói đang chạy.
>
> Chỉ cần API key, Mochi có thể chuyển sản phẩm, bảng giá, mã giảm giá, khách hàng và license key của bạn. Bạn được xem trước toàn bộ rồi mới quyết định nhập dữ liệu.
>
> Thẻ đã lưu thì mất thời gian hơn: bạn gửi yêu cầu cho Lemon Squeezy, sau đó Stripe cần bạn duyệt bằng văn bản. Để kịp tiến độ, bạn nên gửi yêu cầu trước **ngày 15/1**.
>
> Khách trả qua PayPal không thể chuyển sang nhà cung cấp khác. Họ sẽ phải thêm phương thức thanh toán mới, và Mochi sẽ giúp bạn nhắn họ.
>
> **[Xem trước dữ liệu của tôi]**
>
> Phí của Mochi là 4,5% + 0,40 USD mỗi giao dịch. Kết nối cửa hàng không mất phí và không làm thay đổi gì bên Lemon Squeezy.
>
> Đội ngũ Mochi

### S2. Action needed: the Lemon Squeezy form

**Send when:** the import has finished and at least one subscriber pays by card. Repeat after 3 and 7 days. **Stop when:** the seller marks the form as sent. **Button:** `/migrate/cards`

**English**

> **Subject:** Next step: ask Lemon Squeezy to release your saved cards
> **Preheader:** About five minutes. Please do it by {ls_form_date}.
>
> Hi {seller_first_name},
>
> Your catalog and customers are in Mochi. **{card_subscriber_count} subscribers pay by card.** To keep them from having to enter it again, Lemon Squeezy needs a request from you:
>
> 1. In Lemon Squeezy, open **Settings > Migration**.
> 2. In **New payment provider**, enter the text shown in your Mochi dashboard.
> 3. Read and tick the authorization, then submit.
> 4. Tell us it is done, so we can watch the dates with you.
>
> Please submit it by **{ls_form_date}**. After February 1 there is not enough time to count on the card transfer.
>
> Do not cancel subscriptions or delete customers in Lemon Squeezy. Mochi cancels each subscription at the right moment.
>
> **[Open the step-by-step guide]**

**Tiếng Việt**

> **Tiêu đề:** Bước tiếp theo: yêu cầu Lemon Squeezy chuyển thẻ đã lưu
> **Dòng xem trước:** Mất khoảng 5 phút. Bạn làm giúp trước ngày {ls_form_date} nhé.
>
> Chào {seller_first_name},
>
> Sản phẩm và khách hàng của bạn đã có trên Mochi. Hiện có **{card_subscriber_count} khách trả bằng thẻ**. Để họ không phải nhập lại thẻ, bạn cần gửi yêu cầu cho Lemon Squeezy:
>
> 1. Trong Lemon Squeezy, mở **Settings > Migration**.
> 2. Ở ô **New payment provider**, dán đoạn chữ có sẵn trong trang quản trị Mochi.
> 3. Đọc và đánh dấu vào ô ủy quyền, rồi bấm gửi.
> 4. Báo lại cho Mochi là đã xong để chúng tôi cùng theo dõi tiến độ.
>
> Bạn nên gửi trước **{ls_form_date}**. Sau ngày 1/2, thời gian còn lại không đủ để chắc chắn chuyển kịp thẻ.
>
> Đừng tự hủy gói hay xóa khách hàng bên Lemon Squeezy. Mochi sẽ hủy từng gói vào đúng thời điểm.
>
> **[Xem hướng dẫn từng bước]**

**Before use:** check the menu path and field name in a live Lemon Squeezy account. They come from another provider's guide and may have changed.

### S3. Action needed: Stripe's email

**Send when:** the form is marked as sent. Repeat every 2 business days. **Stop when:** the seller confirms the approval. **Button:** `/migrate/cards`

**English**

> **Subject:** Watch for an email from Stripe and approve it
> **Preheader:** Nothing moves until you reply. The export can then take 10 business days.
>
> Hi {seller_first_name},
>
> After Lemon Squeezy checks your request, Stripe will email you to ask for written approval of the card export. The subject should include **"[Lemon Squeezy Export]"**. Check your spam folder too.
>
> Before you approve, check that:
>
> - the sender's address ends in **stripe.com**
> - the destination is the one shown in your Mochi dashboard
> - nobody asks for a password, an API key or card numbers
>
> Then approve it the same day if you can. Stripe may need up to 10 business days, so each day of waiting moves your go-live date. The last safe day is **February 8**.
>
> Not sure whether the email is real? Forward it to us before you reply.
>
> **[I have approved it]**

**Tiếng Việt**

> **Tiêu đề:** Bạn để ý email từ Stripe và duyệt giúp nhé
> **Dòng xem trước:** Chưa duyệt thì chưa chuyển được thẻ. Sau đó có thể mất 10 ngày làm việc.
>
> Chào {seller_first_name},
>
> Sau khi Lemon Squeezy kiểm tra yêu cầu, Stripe sẽ gửi email xin bạn duyệt việc xuất dữ liệu thẻ. Tiêu đề thường có cụm **"[Lemon Squeezy Export]"**. Bạn nhớ xem cả thư rác.
>
> Trước khi duyệt, hãy kiểm tra:
>
> - địa chỉ người gửi có đuôi **stripe.com**
> - nơi nhận dữ liệu đúng với thông tin trong trang quản trị Mochi
> - không ai hỏi mật khẩu, API key hay số thẻ
>
> Nếu mọi thứ đều đúng, bạn nên duyệt ngay trong ngày. Stripe có thể cần đến 10 ngày làm việc, nên chậm ngày nào là lịch chuyển lùi ngày đó. Hạn an toàn cuối cùng là **ngày 8/2**.
>
> Chưa chắc email đó là thật? Chuyển tiếp cho Mochi xem trước rồi hãy trả lời.
>
> **[Tôi đã duyệt]**

### S4. Go-live

**Send when:** cards are linked and the notice date is proposed. **Stop when:** the seller approves the schedule. **Button:** `/migrate/go-live`

**English**

> **Subject:** Your subscribers are ready to move. Please check four things
> **Preheader:** {ready_count} ready, {reauth_count} need a new payment method.
>
> Hi {seller_first_name},
>
> | | Subscribers |
> |---|---:|
> | Ready, nothing to do | {ready_count} |
> | Need to add a payment method | {reauth_count} |
> | Waiting for your decision | {held_count} |
>
> Before we email anyone, please check:
>
> 1. **Access.** Your app reads access from Mochi. This matters most: Lemon Squeezy will report moved subscriptions as cancelled and later expired, and your app must not lock those customers out.
> 2. **New sales.** Your checkout links point to Mochi.
> 3. **Your announcement.** The notice is live in your product and on your website.
> 4. **The emails.** You have read them and the sender name is right.
>
> Subscribers get 14 days' notice. We then move up to 25 first, check the result, and continue in two steps. You can pause at any time.
>
> **[Review and approve]**

**Tiếng Việt**

> **Tiêu đề:** Khách của bạn đã sẵn sàng chuyển. Bạn kiểm tra giúp 4 mục
> **Dòng xem trước:** {ready_count} khách đã sẵn sàng, {reauth_count} khách cần thêm phương thức thanh toán.
>
> Chào {seller_first_name},
>
> | | Số khách |
> |---|---:|
> | Đã sẵn sàng, không cần làm gì | {ready_count} |
> | Cần thêm phương thức thanh toán | {reauth_count} |
> | Đang chờ bạn quyết định | {held_count} |
>
> Trước khi gửi email cho khách, bạn kiểm tra giúp:
>
> 1. **Quyền sử dụng.** Ứng dụng của bạn đã lấy quyền sử dụng từ Mochi. Đây là mục quan trọng nhất: Lemon Squeezy sẽ báo các gói đã chuyển là "đã hủy", rồi "hết hạn", và ứng dụng không được khóa tài khoản của những khách này.
> 2. **Đơn mới.** Link thanh toán đã trỏ sang Mochi.
> 3. **Thông báo.** Bạn đã đăng thông báo trong ứng dụng và trên website.
> 4. **Email.** Bạn đã đọc nội dung và tên người gửi hiển thị đúng.
>
> Khách được báo trước 14 ngày. Sau đó Mochi chuyển tối đa 25 khách đầu tiên, kiểm tra kết quả rồi chuyển tiếp phần còn lại theo hai đợt. Bạn có thể tạm dừng bất cứ lúc nào.
>
> **[Xem lại và duyệt]**

### S5. Completed

**Send when:** no subscription is left in an open state. Send once. **Button:** `/migrate/report`

**English**

> **Subject:** Migration complete: {completed_count} subscriptions now on Mochi
> **Preheader:** Full report inside, plus two things to do in Lemon Squeezy.
>
> Hi {seller_first_name},
>
> | Result | Subscriptions |
> |---|---:|
> | Moved and paid | {completed_count} |
> | Ended because no payment method was added | {lapsed_count} |
> | Cancelled by the customer | {cancelled_count} |
>
> The report lists every subscription, including any charge we refunded because Lemon Squeezy had also billed it.
>
> Two things remain on your side:
>
> 1. **Download your orders, invoices and tax documents** from Lemon Squeezy. Access ends on March 31, 2027.
> 2. **Revoke the API key** you gave us. We have already deleted our copy.
>
> **[Open the report]**

**Tiếng Việt**

> **Tiêu đề:** Đã chuyển xong: {completed_count} gói đang chạy trên Mochi
> **Dòng xem trước:** Báo cáo đầy đủ và hai việc bạn cần làm bên Lemon Squeezy.
>
> Chào {seller_first_name},
>
> | Kết quả | Số gói |
> |---|---:|
> | Đã chuyển và thanh toán | {completed_count} |
> | Kết thúc vì khách không thêm phương thức thanh toán | {lapsed_count} |
> | Khách tự hủy | {cancelled_count} |
>
> Báo cáo liệt kê từng gói, kể cả những khoản Mochi đã hoàn lại vì Lemon Squeezy cũng thu tiền cho cùng kỳ.
>
> Bạn còn hai việc cần làm:
>
> 1. **Tải đơn hàng, hóa đơn và chứng từ thuế** từ Lemon Squeezy về máy. Bạn chỉ còn truy cập được đến ngày 31/3/2027.
> 2. **Thu hồi API key** đã cấp cho Mochi. Bản lưu ở phía Mochi đã được xóa.
>
> **[Mở báo cáo]**

If S5 is sent after March 31, replace item 1 with: "Lemon Squeezy access has ended. If you are missing records, contact its support." / "Lemon Squeezy đã đóng truy cập. Nếu còn thiếu chứng từ, bạn hãy liên hệ bộ phận hỗ trợ của họ."

---

## 3. Subscriber emails

### Sequence A: card moves automatically

#### A1. Notice (`card_move_notice`)

**Send when:** the card is linked and the cohort is released. The 14 days start when the email provider accepts this message. **Stop when:** the subscription is no longer in the card route. **Button:** manage subscription

> **Subject:** Your {product} subscription is moving to a new payment provider
> **Preheader:** Same plan and same renewal date. The name on your statement will change.
>
> Hi {buyer_first_name},
>
> Lemon Squeezy, which handles payments for {product}, is closing. From your next renewal, payments will be handled by **Mochi Payments Inc.**
>
> **You don't need to do anything.** Your saved card moves with your subscription.
>
> | | |
> |---|---|
> | Plan | {plan} |
> | Next payment | {amount} on {renewal_date} |
> | Then | {amount} every {interval} until you cancel |
> | Seller and name on your statement | Mochi Payments Inc., shown as **{descriptor}** (until now: LEMSQZY*) |
>
> **You may get an email from Lemon Squeezy saying your subscription was cancelled.** That is part of the move. Your access continues and you will not be charged twice.
>
> **Don't want to move?** You can cancel until {renewal_date}. You will keep access until then and will not be charged.
>
> **[Manage my subscription]** · [Cancel my subscription]
>
> By keeping your subscription, you allow Mochi Payments Inc. to charge your saved card on the dates above under its [Terms of Sale] and [Privacy Notice].
>
> To check that this message is real, open {product} and go to Billing, or see {banner_url}. We will never ask for your card number by email.
>
> {seller_name}
> {mochi_footer}

**Before use:** the acquirer and counsel must approve the sentence that begins "By keeping your subscription". If keeping the subscription is not accepted as consent for stored cards, these buyers go to sequence B. If the currency or tax changes, add a table row: "What changes: {old_amount} becomes {amount}, because {reason}".

#### A2. Reminder (`card_move_reminder`)

**Send when:** 3 days before the first Mochi charge, if A1 was sent at least 5 days earlier. **Stop when:** as A1. **Button:** manage subscription

> **Subject:** {product} renews on {renewal_date} with Mochi Payments
> **Preheader:** {amount}, shown as {descriptor} on your statement.
>
> Hi {buyer_first_name},
>
> Your {plan} plan renews on **{renewal_date}** for **{amount}**. This is the first payment handled by Mochi Payments Inc., and it will appear as **{descriptor}**.
>
> If your card is up to date, there is nothing to do.
>
> **[Update card or manage subscription]** · [Cancel my subscription]
>
> You can also open {product} and go to Billing.
>
> {seller_name}
> {mochi_footer}

### Sequence B: a new payment method is needed

**For:** PayPal and other methods that cannot move, wallet cards, India-issued cards, cards that expire before the first charge.

**Countdown date:** for a subscription that renews at Lemon Squeezy before March 31, reminders count down to **March 24**. If the renewal is on or after March 31, they count down to that renewal. A buyer enrolled late gets B1 at once; later steps less than two days away are dropped.

**Stop condition for all B emails:** a payment method is added, or the subscription is cancelled. **Button:** one-time link to the payment page. The link expires, works once, and is stored only as a hash.

`{method_reason}` is one of:

| Case | Text |
|---|---|
| PayPal | PayPal subscriptions can't be transferred between payment providers. |
| Apple Pay, Google Pay, Link | Payment details saved in a wallet can't be moved for you. |
| India-issued card | Your bank needs you to approve the new payment provider yourself. |
| Card expiring | Your saved card expires before the next payment. |
| Card not in the export | We couldn't transfer your saved payment method. |

#### B1. T-30 (`reauth_t30`)

> **Subject:** Please add a payment method to keep {product}
> **Preheader:** Our payment provider is closing. It takes about a minute.
>
> Hi {buyer_first_name},
>
> Lemon Squeezy, which handles payments for {product}, is closing. We are moving to **Mochi Payments Inc.**
>
> {method_reason} To keep your subscription, please add a payment method by **{deadline}**.
>
> | | |
> |---|---|
> | Plan | {plan}, unchanged |
> | Due today | Nothing |
> | First payment | {amount} on {first_charge_date}, after the time you have already paid for |
> | On your statement | {descriptor} |
>
> **[Add a payment method]**
>
> To check that this message is real, open {product} and go to Billing. You will find the same request there. We will never ask for card details by email.
>
> Don't want to continue? You don't need to do anything, or you can [cancel now].
>
> {seller_name}
> {mochi_footer}
> [Stop reminders]

#### B2. T-14 (`reauth_t14`)

> **Subject:** Two weeks left to update payment for {product}
> **Preheader:** Nothing is charged today.
>
> Hi {buyer_first_name},
>
> We still need a new payment method for your {plan} plan by **{deadline}**. {method_reason}
>
> Your plan and price stay the same. The first payment is {amount} on {first_charge_date}.
>
> **[Add a payment method]**
>
> Or open {product} and go to Billing.
>
> {seller_name}
> {mochi_footer}
> [Stop reminders]

#### B3. T-7 (`reauth_t7`)

> **Subject:** Your {product} payment method needs updating by {deadline}
> **Preheader:** One week left. Your plan and price stay the same.
>
> Hi {buyer_first_name},
>
> Without a new payment method, your {product} subscription can't renew after your current period ends on **{access_end_date}**.
>
> **[Add a payment method]**
>
> Is something not working? Reply to this email and a person at {seller_name} will help.
>
> {seller_name}
> {mochi_footer}
> [Stop reminders]

#### B4. T-3 (`reauth_t3`)

> **Subject:** 3 days left to keep your {product} subscription
> **Preheader:** Add a payment method by {deadline}.
>
> Hi {buyer_first_name},
>
> Please add a payment method by **{deadline}** if you want to keep {product}. You will not be charged before {first_charge_date}.
>
> **[Add a payment method]**
>
> If you want to stop, there is nothing to do. {data_statement}
>
> {seller_name}
> {mochi_footer}
> [Stop reminders]

`{data_statement}` is written by the seller and must be true, for example: "You can export your projects until 30 April."

#### B5. T-1 (`reauth_t1`)

> **Subject:** Last reminder before your {product} subscription ends
> **Preheader:** Please add a payment method by tomorrow, {deadline}.
>
> Hi {buyer_first_name},
>
> Tomorrow is the last day to add a payment method and keep your {plan} plan without interruption.
>
> **[Add a payment method]**
>
> Without one, your subscription will not renew. You keep access until {access_end_date}, plus 7 days.
>
> {seller_name}
> {mochi_footer}

**Variant for buyers counting down to March 24.** Their subscription does not end on that day, so the text above would be wrong for them:

> **Subject:** Please update your {product} payment method by {deadline}
> **Preheader:** Our current payment provider closes on March 31.
>
> Hi {buyer_first_name},
>
> Lemon Squeezy closes on March 31 and cannot renew your {plan} plan after that. Adding a payment method by {deadline} gives us time to move your subscription without a break.
>
> **[Add a payment method]**
>
> {seller_name}
> {mochi_footer}

#### B6. Expired (`reauth_expired`)

**Send when:** the paid period has ended and no payment method was added.

> **Subject:** Your {product} subscription has ended. You have 7 more days of access
> **Preheader:** Add a payment method by {grace_end_date} to continue.
>
> Hi {buyer_first_name},
>
> The period you paid for ended today. We have not charged you. We have left your access on until **{grace_end_date}** so you have time to decide.
>
> **[Continue my subscription]**
>
> If you continue, {amount} is charged for the period that starts today.
>
> {seller_name}
> {mochi_footer}

#### B7. Grace period ends (`reauth_grace`)

**Send when:** 2 days before access ends.

> **Subject:** Your access to {product} ends on {grace_end_date}
> **Preheader:** This is our last email about the move.
>
> Hi {buyer_first_name},
>
> Your access to {product} ends on **{grace_end_date}**. {data_statement}
>
> **[Continue my subscription]**
>
> If you have decided to leave, thank you for using {product}. You owe nothing, and this is the last email about this change.
>
> {seller_name}
> {mochi_footer}

### Sequence C: payment failed after the move

**Send when:** the first Mochi charge is declined. **Stop when:** the payment succeeds, or the subscription ends. **Button:** one-time link to update the card. `{descriptor}` helps the buyer find the attempt at the bank.

#### C1. Day 0 (`payment_failed`)

> **Subject:** We couldn't process your {product} payment
> **Preheader:** You still have access. Please check your card.
>
> Hi {buyer_first_name},
>
> Your payment of **{amount}** for {product} did not go through. Your access stays on until **{grace_end_date}**.
>
> This was the first payment through our new provider, Mochi Payments Inc., shown as {descriptor}. Some banks decline a name they have not seen before. Approving it in your banking app or using another card usually solves this.
>
> **[Update payment method]**
>
> {retry_statement} You will be charged once only.
>
> {seller_name}
> {mochi_footer}

`{retry_statement}`: after a temporary decline, "We will try again on {next_retry_date}." After a final decline, "We will not try this card again."

#### C2. Day 5 (`payment_retry`)

> **Subject:** Your {product} payment is still open
> **Preheader:** {amount}. Your access stays on until {grace_end_date}.
>
> Hi {buyer_first_name},
>
> We still couldn't collect {amount} for your {plan} plan. Please update your payment method to keep your subscription.
>
> **[Update payment method]**
>
> Is the amount or the name on your statement unclear? Reply and we will explain it.
>
> {seller_name}
> {mochi_footer}

#### C3. Two days before the end (`payment_last_call`)

> **Subject:** Your {product} subscription ends on {grace_end_date}
> **Preheader:** Update your payment method to keep it.
>
> Hi {buyer_first_name},
>
> We have not been able to collect {amount}. Without a working payment method, your subscription ends on **{grace_end_date}**. After that we will not try to charge you again.
>
> **[Update payment method]** · [Cancel now]
>
> {seller_name}
> {mochi_footer}

### Sequence D: move complete (`move_complete`)

**Send when:** the first Mochi payment has succeeded. Send once. The legally required receipt is a separate email. **Button:** manage subscription

> **Subject:** You're all set: your {product} subscription has moved
> **Preheader:** Next payment: {amount} on {next_charge_date}.
>
> Hi {buyer_first_name},
>
> Your {product} subscription has moved, and your payment went through.
>
> | | |
> |---|---|
> | Plan | {plan} |
> | Paid | {amount}, shown as {descriptor} |
> | Next payment | {amount} on {next_charge_date} |
>
> From now on, manage your plan, card and invoices here. The old Lemon Squeezy page no longer applies.
>
> **[Manage my subscription]**
>
> If you see a charge from both LEMSQZY and MOCHI for the same period, reply to this email and we will refund one of them.
>
> {seller_name}
> {mochi_footer}

---

## 4. Payment page: consent text

Shown above the button, with an unticked checkbox. The version of this text is stored with the consent.

> ☐ I allow **Mochi Payments Inc.** to save this payment method and charge **{amount}** every **{interval}**, starting on **{first_charge_date}**, until I cancel. The amount may change if my plan or the tax rate changes, and I will be told before it does. I can cancel any time at {manage_url}. I accept the [Terms of Sale].

Button: **Save payment method**. Line below: "Nothing is charged today. Your bank may ask you to confirm."

When the buyer adds a card after a failed payment or after the paid period has ended, replace the button with **Pay {amount} and save**, and the line below with "Then {amount} every {interval}, starting {next_charge_date}."

## 5. In-product and website notice

Post this before the first subscriber email. It must match the emails.

> **Our payment provider is changing**
> Lemon Squeezy is closing on March 31, 2027. Payments for {product} are moving to Mochi Payments Inc. Your plan and price stay the same. We will email you from **billing@{seller_domain}** at least 14 days before your first payment with Mochi. The email will say whether you need to do anything.
> Some customers will need to add a new payment method. Always do this from the Billing page in {product}. We never ask for card details by email.

Banner for buyers who must act: **Add a payment method by {deadline} to keep your subscription.** [Go to Billing]

## 6. Targets and measurement

These are targets for the first cohorts. They are not results and must not be quoted as results.

| Measure | How it is calculated | Target range |
|---|---|---|
| Delivered | Delivered ÷ sent, by domain | 97% to 99% |
| B: payment method added | Buyers who completed the page ÷ buyers who were sent B1 | 40% to 70% |
| B: added after each email | First completion after that email and before the next one | Compare emails; no target |
| A: opt-out | Buyers who cancelled between A1 and the first charge ÷ A1 sent | Below 3% |
| C: recovered | Paid after a decline ÷ all declined | 30% to 50% |
| Complaints | Spam complaints ÷ delivered | Below 0.1% |

Do not use open rates: mail apps open messages automatically. Measure each payment route separately. Compare cancellations with the seller's average of the previous three months, because some buyers would have left anyway.

## 7. Before the first send

- [ ] Counsel has approved the notice period, consent sentences and country rules.
- [ ] The acquirer has approved the consent wording and the descriptor.
- [ ] The seller's domain passes SPF, DKIM and DMARC, and replies reach a person.
- [ ] The in-product and website notices are live.
- [ ] Every variable has been checked against five real subscriptions, one of them annual and one with a discount.
- [ ] The cancel link works without logging in twice and stops the charge in a test.
- [ ] The app keeps access when Lemon Squeezy reports a moved subscription as cancelled.
