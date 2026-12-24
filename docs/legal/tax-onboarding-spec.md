# IRS Tax Onboarding Specification

> Draft for review by licensed U.S. tax counsel. It is not legal or tax advice.
> Law and forms checked on December 24, 2026.

**Product:** Mochi Payments Inc. ("Mochi"), `mochipayments.com`
**Forms covered:** W-8BEN, W-8BEN-E, W-9, signed electronically
**Code:** `src/tax/` (logic), `test/tax/` (tests)

Mochi must have a valid tax form on file before it pays a vendor. This document defines how the form is chosen, collected, checked, signed, stored, renewed and used in the withholding decision.

## 1. Three regimes that are easy to confuse

"30% backup withholding" does not exist. There are three separate rules.

| Regime | Rate | Applies to | Prevented by | Reported on |
|---|---|---|---|---|
| Nonresident withholding, chapter 3 (IRC 1441, 1442) | 30%, or a lower treaty rate | U.S.-source fixed or determinable income (such as royalties for U.S. use) paid to a foreign person | Valid W-8, plus income that is not U.S.-source FDAP, or a valid treaty claim | Forms 1042 and 1042-S |
| FATCA, chapter 4 (IRC 1471 to 1474) | 30% | Withholdable payments to certain foreign entities | Chapter 4 status on the W-8BEN-E, or a payment that is excluded | Forms 1042 and 1042-S |
| Backup withholding (IRC 3406) | 24% | Reportable payments to a U.S. person with a missing or incorrect TIN, or to an undocumented payee presumed to be a U.S. person | Valid W-9 for a U.S. person; valid W-8 for a foreign person | Form 945 and the related Form 1099 |

A signed W-8 therefore does two things: it takes a foreign vendor out of backup withholding, and it tells Mochi which chapter 3 rate applies. It does not by itself reduce the 30% rate on U.S.-source royalties. For most vendors no tax is withheld because of what the payment is, as section 11 explains, not because a form was signed.

## 2. Position on the payment

Under the Merchant Agreement, Mochi buys from the vendor and resells to the buyer. The payment to the vendor is Mochi's purchase price. Its U.S. tax character depends on what is supplied. The tax team assigns one character to each product.

| Character (`SupplyCharacter`) | Typical product | U.S. treatment of the payment |
|---|---|---|
| `copyrighted-article-sale` | Downloadable app, template, e-book or license key, where Mochi gets no right to reproduce or modify | Sale of a copyrighted article (Treas. Reg. 1.861-18(c), (f); Example 7). Gain on a sale of property is not FDAP income (1.1441-2(b)(2)(i)). |
| `cloud-or-other-service` | Hosted SaaS, API access, AI credits | A service (1.861-19; Example 10 covers a reseller of hosted software). Foreign-source where the services are performed outside the United States (IRC 861(a)(3), 862(a)(3)). |
| `copyright-license` | A master copy with a right for Mochi to copy and distribute it, a source-code license, a right to modify | Transfer of a copyright right (1.861-18(c)(2); Example 8). Usually a royalty, U.S.-source to the extent of use in the United States (IRC 861(a)(4)). |
| `unclassified` | Anything not yet reviewed | Payout held until classified |

Consequences for the product:

- Section 3.5 of the Merchant Agreement gives Mochi no right to reproduce a product. The delivery design must match it: do not give Mochi a right to reproduce or publish its own copies unless a product needs it. That right is the line between the first and third rows. The word "license" does not decide it (1.861-18(g)(1)).
- A sale by electronic transfer to a purchaser with a U.S. billing address is deemed to occur in the United States (1.861-18(f)(2)(ii)). That alone does not create 30% withholding, but it matters for a vendor that has a U.S. trade or business. Such a vendor goes to manual review.
- Sourcing rules for cloud transactions were proposed in January 2025 (REG-107420-24). This review found no final version. The specification uses the general place-of-performance rule and records the location where services are performed.

## 3. Which form

### 3.1 Decision tree

```
Is the seller a person or a company?
|
+-- PERSON
|   +-- U.S. citizen, green card holder or U.S. tax resident ........ W-9
|   |     (citizenship counts wherever the person lives)
|   +-- Not sure ................................................... Manual review
|   +-- Sells for somebody else .................................... Manual: W-8IMY
|   +-- Has a U.S. trade or business connected to this income ...... Manual: W-8ECI
|   +-- Performs services for this income while in the U.S. ........ Manual: Form 8233
|   +-- Otherwise .................................................. W-8BEN
|
+-- COMPANY
    +-- Disregarded entity (one owner, not taxed separately)
    |   +-- Owner is a U.S. person ................................. W-9, owner on line 1
    |   +-- Owner is a foreign individual .......................... W-8BEN, owner on line 1
    |   +-- Owner is a foreign corporation ......................... W-8BEN-E, owner on line 1
    |   +-- Claims a treaty rate in its own name ................... Manual review
    +-- Organized in the United States ............................. W-9
    +-- Partnership, simple trust or grantor trust ................. Manual: W-8IMY
    +-- Government, central bank or tax-exempt organization ........ Manual: W-8EXP
    +-- Complex trust, estate, or not sure ......................... Manual review
    +-- Sells for somebody else .................................... Manual: W-8IMY
    +-- Has a U.S. trade or business connected to this income ...... Manual: W-8ECI
    +-- Bank, fund or other financial institution .................. Manual review
    +-- Otherwise, a foreign corporation ........................... W-8BEN-E
```

Implemented in `selectForm`. The four foreign-company tests at the bottom also apply to a disregarded entity with a foreign owner. "Not sure" is always offered and always leads to a person.

### 3.2 Cases that are often answered wrongly

- **U.S. citizen or green card holder living in Asia.** W-9. The foreign address stays on the form.
- **U.S. LLC owned by one foreign founder, with no election to be taxed as a corporation.** The LLC is disregarded. The founder signs a W-8BEN in his or her own name and puts the LLC on line 7. The LLC does not give a W-9. Mochi asks for a statement that there is one owner and that no Form 8832 election was made. The founder should ask an adviser about Form 5472, which such an LLC may have to file.
- **U.S. LLC with several owners.** A partnership by default, organized in the United States: W-9.
- **Vietnamese business forms.** Default classification under Treas. Reg. 301.7701-3(b)(2), if no election was made:

| Local form | Default U.S. classification | Form |
|---|---|---|
| Limited liability company (công ty TNHH), one or more members | Corporation, because every member has limited liability | W-8BEN-E |
| Joint stock company (công ty cổ phần) | Corporation | W-8BEN-E |
| Private enterprise (doanh nghiệp tư nhân) | Disregarded, because the single owner has unlimited liability | Owner's W-8BEN |
| Household business (hộ kinh doanh) | Normally the individual owner | W-8BEN; manual review if several household members own it |
| Partnership (công ty hợp danh) | Partnership | W-8IMY, manual |

The suggestion is shown for the vendor to confirm. It is never applied silently.

## 4. Screens and copy

English controls. Vietnamese appears as help text below the English line when the vendor's language is Vietnamese. Under Treas. Reg. 1.1441-1(e)(4)(vi) a substitute form may be in a foreign language if an English version is available to the IRS. Mochi keeps the certification itself in English and offers a translation for reading only.

Rules for every screen:

- One question group per screen, a visible "Back" button, and automatic saving.
- Errors appear next to the field and in a summary at the top that receives keyboard focus. Color is never the only signal.
- No answer is pre-selected. Data from identity verification may be pre-filled, is labeled "From your verification", and can be edited.
- No screen tells a vendor which answer gives a lower tax.

### Screen 1: Why we ask

> **Set up your U.S. tax form**
> Mochi Payments Inc. is a U.S. company. U.S. law requires us to have a tax form from every seller before we pay them. It takes about 5 minutes.
> Have ready: your tax number, your legal name and address as they appear on official documents, and, for a company, last year's income figures.
> We can explain the questions, but we cannot give tax advice.
> **[Start]**

*Vietnamese help:* Mochi Payments Inc. là công ty Mỹ. Luật Mỹ yêu cầu chúng tôi có biểu mẫu thuế của người bán trước khi thanh toán. Mất khoảng 5 phút. Hãy chuẩn bị mã số thuế, tên và địa chỉ pháp lý; nếu là công ty, chuẩn bị thêm số liệu thu nhập năm trước. Chúng tôi giải thích câu hỏi nhưng không tư vấn thuế.

### Screen 2: Who receives the money

> **Who is selling?**
> ( ) Me, as an individual or household business
> ( ) A company or other organization
>
> **Do you sell for yourself, and not on behalf of someone else?** Yes / No / Not sure

*Vietnamese help:* Ai là người bán? Cá nhân hoặc hộ kinh doanh / Công ty hoặc tổ chức khác. Bạn bán cho chính mình, không phải thay mặt người khác? Có / Không / Không chắc.

### Screen 3a: U.S. status, individual

> **Your connection to the United States**
> Are you a U.S. citizen? (This includes dual citizens, wherever you live.) Yes / No / Not sure
> Do you have a U.S. green card? Yes / No / Not sure
> Are you a U.S. tax resident for another reason, for example the number of days you spent there? Yes / No / Not sure
> Do you have a business, office or staff in the United States connected to these sales? Yes / No / Not sure
> Do you do the work for these sales while you are in the United States? Yes / No / Not sure

*Vietnamese help:* Bạn có quốc tịch Mỹ không (kể cả hai quốc tịch, dù sống ở đâu)? Bạn có thẻ xanh Mỹ không? Bạn có phải đối tượng cư trú thuế tại Mỹ vì lý do khác, ví dụ số ngày ở Mỹ, không? Bạn có cơ sở kinh doanh, văn phòng hoặc nhân sự tại Mỹ liên quan đến doanh thu này không? Bạn có làm việc tại Mỹ để tạo ra doanh thu này không?

### Screen 3b: U.S. status, company

> **About the company**
> Was it formed under the laws of the United States, a U.S. state or the District of Columbia? Yes / No / Not sure
> How is it treated for U.S. federal tax? Corporation / Partnership / Disregarded entity / Trust or estate / Government or tax-exempt / Not sure
> *[Vietnamese company]* Based on the type "Công ty TNHH", the usual U.S. treatment is **Corporation**, unless the company filed IRS Form 8832. Is this right?
> *[Disregarded entity]* Who owns it? A U.S. person / A foreign individual / A foreign company / Other or not sure
> Does it have a U.S. trade or business connected to these sales? Yes / No / Not sure
> Is it a bank, broker, fund, insurer or other financial institution? Yes / No / Not sure
> *[Disregarded entity, partnership or trust]* Will it claim a tax treaty rate in its own name? Yes / No / Not sure

*Vietnamese help:* Công ty có thành lập theo luật Mỹ hoặc một bang của Mỹ không? Công ty được phân loại thế nào theo thuế liên bang Mỹ? Công ty TNHH và công ty cổ phần Việt Nam thường được coi là "corporation", trừ khi đã nộp Mẫu 8832. Công ty có hoạt động kinh doanh tại Mỹ liên quan đến doanh thu này không? Công ty có phải là tổ chức tài chính không?

### Screen 4: Result

> **You need Form {W-8BEN | W-8BEN-E | W-9}**
> We chose it from your answers. {Reason in one sentence.}
> **[Continue]**  [Change my answers]  [Use the official IRS form instead]

Manual route:

> **We need to look at this with you**
> Your answers point to a form that we handle by hand. Our tax team will email you within two business days with the next step. You can keep setting up your store. Payouts start after this review.

*Vietnamese help:* Câu trả lời của bạn cần một biểu mẫu mà chúng tôi xử lý thủ công. Bộ phận thuế sẽ gửi email trong hai ngày làm việc. Bạn vẫn có thể tiếp tục thiết lập cửa hàng. Việc thanh toán bắt đầu sau khi xem xét xong.

"Use the official IRS form instead" gives a link to the form at irs.gov and an upload field. Mochi may insist on its own substitute form only by telling the payee within 5 business days of receiving the official one and supplying the substitute. The product simply accepts the official form and reviews it by hand.

### Screen 5: Your details

Fields come from section 5, 6 or 7. The heading is **Your details** or **Company details**. Address help:

> Use the address where you are a tax resident. Do not use a P.O. box, a mail-forwarding address or an "in care of" address.

*Vietnamese help:* Dùng địa chỉ nơi bạn cư trú thuế. Không dùng hộp thư, địa chỉ chuyển tiếp thư hoặc địa chỉ nhờ người khác nhận.

### Screen 6: Tax number

> **Tax number from {country}**
> {Country help text from section 8}
> [ ] My country does not legally require me to have a tax number. Tell us why: ________
>
> **U.S. tax number (optional)**
> Only if you already have one.

*Vietnamese help, individual:* Nhập số định danh cá nhân 12 chữ số trên thẻ căn cước. Từ ngày 01/07/2025, số này thay cho mã số thuế 10 chữ số.
*Vietnamese help, company:* Nhập mã số thuế 10 chữ số của doanh nghiệp.

### Screen 7 (W-8BEN-E only): FATCA status

> **What kind of business is it?**
> ( ) An operating business. Most software companies choose this.
> ( ) A new company that has not started operating
> ( ) Mostly receives passive income, such as dividends, interest or rents
> ( ) Something else, or I am not sure

The operating-business option opens three statements. Each must be confirmed separately:

> [ ] The company is a foreign entity that is not a financial institution.
> [ ] Less than 50% of its gross income for the preceding calendar year is passive income.
> [ ] Less than 50% of its assets produce passive income or are held to produce it. (Use the weighted average of the percentages measured each quarter.)
>
> Help: Income from licensing your own software may count as a royalty. It is not passive if the company earns it in an active business that its employees carry out at least in part.

*Vietnamese help:* Doanh nghiệp đang hoạt động (đa số công ty phần mềm chọn mục này). Xác nhận: công ty không phải tổ chức tài chính; dưới 50% tổng thu nhập năm trước là thu nhập thụ động; dưới 50% tài sản tạo ra hoặc dùng để tạo ra thu nhập thụ động. Tiền bản quyền phần mềm không bị coi là thụ động nếu đến từ hoạt động kinh doanh do nhân viên công ty thực hiện ít nhất một phần.

### Screen 8: Tax treaty (shown only when a product is classified as `copyright-license`)

For residents of India, Indonesia, the Philippines and Thailand:

> **Do you want to claim a tax treaty rate?**
> Part of your income is a royalty from the United States. The normal U.S. rate is 30%. A treaty between the United States and {country} may lower it.
> ( ) Yes, I am a tax resident of {country} and want to claim the treaty rate
> ( ) No

For residents of Vietnam no control is shown:

> **No treaty rate is available for Vietnam**
> The United States and Vietnam signed an income tax treaty in 2015, but it is not in force. The normal 30% rate applies to U.S.-source royalties. We will tell you if this changes.

*Vietnamese help:* Mỹ và Việt Nam đã ký hiệp định thuế năm 2015 nhưng hiệp định chưa có hiệu lực. Thuế suất thông thường 30% áp dụng cho tiền bản quyền có nguồn từ Mỹ. Chúng tôi sẽ thông báo nếu có thay đổi.

For Singapore, Malaysia and Hong Kong: "The United States has no income tax treaty in force with {country}." Any other country goes to manual review.

### Screen 9: Review

> **Check your form**
> This is your completed Form {form}. Check every line. If something is wrong, go back and change it.
> [Full form, with every line number and value]
> [Read the IRS instructions]  [Download a draft PDF]
> **[Everything is correct]**

The full form must be on the page itself, not only in a download.

### Screen 10: Consent to sign electronically

This screen has its own button and comes before the certification, because nothing may stand between the W-8 perjury statement and the signature.

> **Sign electronically**
> I agree to complete and sign my U.S. tax form electronically with Mochi Payments Inc. and to receive the signed copy electronically. I understand that:
>
> • My electronic signature has the same legal effect as my handwritten signature.
>
> • I can ask for a paper copy at no charge, or complete the official IRS form on paper instead, by writing to tax@mochipayments.com.
>
> • I can withdraw this consent before I sign by closing this page. Withdrawing it later does not affect a form I already signed.
>
> • I need a current web browser, an email address, and a way to open and save PDF files.
>
> • I will keep my email address up to date in my account settings.
>
> This consent covers this tax form, its renewals, and notices about it. It does not cover IRS Forms 1099 or 1042-S, for which Mochi asks separately.
> **[I agree]**  [Use a paper form instead]

*Vietnamese help:* Bạn đồng ý hoàn thành và ký biểu mẫu thuế bằng phương thức điện tử và nhận bản đã ký qua mạng. Chữ ký điện tử có giá trị như chữ ký tay. Bạn có thể yêu cầu bản giấy miễn phí hoặc dùng mẫu giấy của IRS. Bản dịch này chỉ để tham khảo.

After consent, the vendor confirms identity again with a passkey, an authenticator code or an SMS code.

### Screen 11: Certify and sign

Order on the page, top to bottom. Nothing else may be inserted.

1. Heading: **Certification: Form {form}**
2. Notice: "By signing below you make this declaration under penalties of perjury. A false statement can lead to penalties under U.S. law."
3. The capacity checkbox (W-8 forms), or the consent notice and the question about IRS notices (W-9)
4. The certification text from section 9, in full, not in a scroll box
5. Signature: "Type your full legal name to sign" and the button **[Sign Form {form}]**

The translation link opens a separate panel headed "Vietnamese translation for reading only. You sign the English text."

*Vietnamese help, shown on screen 10 so that it does not interrupt the order above:* Ở bước tiếp theo, bạn cam đoan nội dung biểu mẫu là đúng và chịu trách nhiệm về khai man theo luật Mỹ. Bạn ký vào bản tiếng Anh. Chỉ ký khi bạn hiểu và mọi thông tin đều đúng.

### Screen 12: Result

> **Your tax form is signed**
> We emailed you a link to your copy. It is valid until {December 31, 2029}. *[W-9: It has no expiry date, but tell us if anything changes.]*
> Tell us within 30 days if your name, address, tax residence, tax number or U.S. status changes.

In review:

> **Signed. We are checking a few details**
> We may ask you for a document. Payouts start when the check is finished.

*Vietnamese help:* Biểu mẫu đã được ký. Hãy báo cho chúng tôi trong 30 ngày nếu tên, địa chỉ, nơi cư trú thuế, mã số thuế hoặc tình trạng tại Mỹ thay đổi.

## 5. Form W-8BEN field map (Rev. October 2021)

| UI field | Line | Rule | Error or notice |
|---|---|---|---|
| Full legal name | 1 | Required, 100 characters or fewer | Enter your full legal name. |
| Country of citizenship | 2 | Required. `US` stops the flow | U.S. citizens use Form W-9, even when they live outside the United States. |
| Permanent residence address | 3 | Street, city and country required. No P.O. box or in-care-of address | Use the street address where you are a tax resident. A P.O. box or in-care-of address is not accepted here. |
| Residence country | 3 | `US` stops the flow | A U.S. permanent address conflicts with this form. Go back and check your U.S. tax status, or contact us for a review. |
| Mailing address, if different | 4 | Optional. A U.S. address goes to review | You gave a U.S. mailing address. We will ask you to explain it and send a document. |
| U.S. SSN or ITIN | 5 | Optional. Format in section 8. An SSN goes to review | You have a Social Security number. We need to confirm that you are not a U.S. person. |
| Foreign tax number | 6a | Required, or box 6b | See section 8 |
| Tax number not legally required | 6b | Explanation required. Accepted without review only for countries on the IRS list of those that do not issue TINs | Your country issues tax numbers. We will review your explanation before you can be paid. |
| Reference number, or name of disregarded entity | 7 | Entity name if there is one, otherwise the Mochi merchant ID | None |
| Date of birth | 8 | Real date in the past. Printed as MM-DD-YYYY. Under 18 goes to review | A parent or guardian must sign. We will contact you. |
| Treaty country | 9 | Section 10 | The treaty country must be the country where you are a tax resident. |
| Special rates and conditions | 10 | Completed by the system for a royalty claim: article, rate, "royalties", and the reason the conditions are met | None |
| Certification | Part III | Section 9 | See section 12 |

Lines 6a and 8 are strictly required only for accounts at U.S. offices of financial institutions, and a TIN is required for a treaty claim. Mochi asks every individual for both as its own policy, because they let it match the form to the verified identity.

## 6. Form W-8BEN-E field map (Rev. October 2021)

| UI field | Line | Rule | Error or notice |
|---|---|---|---|
| Company legal name | 1 | Required, 150 characters or fewer | Enter the company's full legal name. |
| Country of organization | 2 | Required. `US` stops the flow. Different from residence country goes to review | A company organized in the United States uses Form W-9. |
| Disregarded entity receiving the payment | 3 | Optional | None |
| Chapter 3 status | 4 | Self-serve accepts "Corporation" only | Our tax team will help you choose the right form. |
| Chapter 4 status | 5 | Section 6.1 | Our tax team will help you choose the right status. |
| Permanent residence address | 6 | As W-8BEN line 3. A registered office counts only if the company has no other address in the country | As W-8BEN line 3 |
| Mailing address | 7 | As W-8BEN line 4 | As W-8BEN line 4 |
| U.S. EIN | 8 | Optional, 9 digits | Enter all 9 digits of your EIN. |
| GIIN | 9a | Optional. Pattern `XXXXXX.XXXXX.XX.NNN` | Enter the 19-character GIIN with its periods. |
| Foreign tax number | 9b | Required, or box 9c | See section 8 |
| Tax number not legally required | 9c | As W-8BEN line 6b | As W-8BEN line 6b |
| Reference number | 10 | Mochi merchant ID, set by the system | None |
| Disregarded entity or branch | 11 to 13 | Not self-serve. Relevant only to certain FFI branches and entities | Manual review |
| Treaty residence, limitation on benefits, dividend or interest claim | 14a, 14b, 14c | Section 10. 14c does not apply to Mochi's payments | Choose the limitation on benefits test your company meets. |
| Special rates and conditions | 15 | Completed by the system for a royalty claim | None |
| Status certification | Parts IV to XXIX | Section 6.1 | Confirm this statement or choose another status. |
| Certification | Part XXX | Section 9 | See section 12 |

### 6.1 Chapter 4 status shortlist

| Status | Part | Route | When it fits |
|---|---|---|---|
| Active NFFE | XXV, line 39 | Self-serve | An operating software company that passes both 50% tests for the preceding year |
| Excepted nonfinancial start-up | XIX, line 33 | Review | Formed less than 24 months before payment, not yet operating, no prior operating history. A company that already sells through Mochi will usually not qualify |
| Passive NFFE | XXVI, lines 40a to 40c, and XXIX | Review | Fails an Active NFFE test. Must state that it has no substantial U.S. owners, or name each one with address and TIN |
| Publicly traded, financial institution, nonprofit, other | Various | Review | Rare for this customer group |

Two points for reviewers:

- **New companies.** The Active NFFE test looks to the preceding calendar or fiscal year. A company without one goes to review rather than being pushed into the start-up status.
- **Royalties.** Rents and royalties are passive unless earned in an active trade or business conducted at least in part by employees of the entity (Treas. Reg. 1.1472-1(c)(1)(iv)(A)(4)). A company with only its founder and no employee needs a closer look if its products are true copyright licenses.

## 7. Form W-9 field map (Rev. March 2024)

| UI field | Line | Rule | Error |
|---|---|---|---|
| Name on the tax return | 1 | Required. For a disregarded entity, the owner's name | Enter the name shown on your income tax return. |
| Business or disregarded entity name | 2 | Optional | None |
| Tax classification | 3a | Required. An LLC also chooses C, S or P. An LLC with one owner and no election uses the owner's classification | Choose how the LLC is taxed. If it has one owner and made no election, enter the owner's details instead. |
| Foreign partners, owners or beneficiaries | 3b | Not collected. The box is for forms given to a partnership, trust or estate in which the payee has an interest. Mochi is a corporation | None |
| Exempt payee code | 4 | Optional, 1 to 13. Not for individuals | Individuals, including sole proprietors, are generally not exempt from backup withholding. Leave this blank. |
| FATCA exemption code | 4 | Left blank. It applies to accounts held outside the United States | None |
| Address | 5, 6 | Required. A foreign address is allowed | Enter your street address. |
| Account number | 7 | Mochi merchant ID, set by the system | None |
| SSN, ITIN or EIN | Part I | Required. "Applied For" is not accepted, because the 60-day waiting rule covers interest, dividends and certain readily tradable instruments, not these payments. An entity must use its EIN | Enter all 9 digits of your {SSN, ITIN or EIN}. |
| "Has the IRS told you that you are currently subject to backup withholding because you did not report all interest and dividends?" | Part II, item 2 | Required. "Yes" selects the certification with item 2 crossed out | Answer yes or no. |
| Certification | Part II | Section 9 | See section 12 |

A draft W-9 dated June 2026 is on irs.gov. It adds a certification for digital asset brokers and is not final. The form version is configuration, not code: see section 9.4.

## 8. Tax number rules

A format check never proves that a number belongs to the payee. U.S. numbers on a W-9 also go through IRS TIN Matching (section 14).

| Number | Accepted format | Checks | Notes |
|---|---|---|---|
| SSN | 9 digits | Not 000, 666 or 900 to 999 in the first group; no zero second or third group; known sample numbers rejected | |
| ITIN | 9 digits starting with 9 | Middle digits 50 to 65, 70 to 88, 90 to 92, 94 to 99 | |
| EIN | 9 digits | Not starting 00 | Prefix lists change, so TIN Matching decides |
| Vietnam, individual | 12-digit personal ID number (số định danh cá nhân) | Birth year compared with the date of birth; a mismatch goes to review | Used as the tax code since July 1, 2025 (Circular 86/2024/TT-BTC). An old 10-digit code goes to review, because it is still used by some individuals without a personal ID number |
| Vietnam, company | 10 digits | Check digit; a mismatch goes to review | 13 digits (10, hyphen, 3) means a dependent unit. The form must name the legal entity |
| India | PAN: 5 letters, 4 digits, 1 letter | Fourth letter P for an individual, C for a company | F, H, A, T and other holder types go to review, because the U.S. form may differ |
| Indonesia | 16 digits | Length | NIK for resident individuals, 16-digit NPWP for companies. The 15-digit NPWP is refused with an explanation |
| Philippines | 9 digits, optional 3 to 5 digit branch code | Length | The tax authority widened the branch field to 5 digits in its 2026 return package |
| Thailand | 13 digits | Check digit | National ID number for Thai individuals |
| Other countries | 4 to 20 letters or digits | None | Vendor is told that the format was not checked |

Country help text:

- **India:** "Enter your 10-character PAN, for example ABCPD1234E."
- **Indonesia, individual:** "Enter your 16-digit NIK, as shown on your KTP." **Company:** "Enter the company's 16-digit NPWP."
- **Philippines:** "Enter your 9-digit TIN. You may add the branch code after it."
- **Thailand:** "Enter your 13-digit Thai tax identification number."

The IRS list of jurisdictions that do not issue foreign TINs, as reviewed on August 17, 2026, contains Australia, Bermuda, the British Virgin Islands, the Cayman Islands and Japan. None of Vietnam, India, Indonesia, the Philippines and Malaysia is on it.

## 9. Certification text

### 9.1 Form W-8BEN, Part III (`w8ben-2021-10-v1`)

> Under penalties of perjury, I declare that I have examined the information on this form and to the best of my knowledge and belief it is true, correct, and complete. I further certify under penalties of perjury that:
>
> • I am the individual that is the beneficial owner (or am authorized to sign for the individual that is the beneficial owner) of all the income or proceeds to which this form relates or am using this form to document myself for chapter 4 purposes;
>
> • The person named on line 1 of this form is not a U.S. person;
>
> • This form relates to:
>
> (a) income not effectively connected with the conduct of a trade or business in the United States;
>
> (b) income effectively connected with the conduct of a trade or business in the United States but is not subject to tax under an applicable income tax treaty;
>
> (c) the partner's share of a partnership's effectively connected taxable income; or
>
> (d) the partner's amount realized from the transfer of a partnership interest subject to withholding under section 1446(f);
>
> • The person named on line 1 of this form is a resident of the treaty country listed on line 9 of the form (if any) within the meaning of the income tax treaty between the United States and that country; and
>
> • For broker transactions or barter exchanges, the beneficial owner is an exempt foreign person as defined in the instructions.
>
> Furthermore, I authorize this form to be provided to any withholding agent that has control, receipt, or custody of the income of which I am the beneficial owner or any withholding agent that can disburse or make payments of the income of which I am the beneficial owner. I agree that I will submit a new form within 30 days if any certification made on this form becomes incorrect.

Capacity checkbox: "I certify that I have the capacity to sign for the person identified on line 1 of this form."

### 9.2 Form W-8BEN-E, Part XXX (`w8bene-2021-10-v1`)

> Under penalties of perjury, I declare that I have examined the information on this form and to the best of my knowledge and belief it is true, correct, and complete. I further certify under penalties of perjury that:
>
> • The entity identified on line 1 of this form is the beneficial owner of all the income or proceeds to which this form relates, is using this form to certify its status for chapter 4 purposes, or is submitting this form for purposes of section 6050W or 6050Y;
>
> • The entity identified on line 1 of this form is not a U.S. person;
>
> • This form relates to: (a) income not effectively connected with the conduct of a trade or business in the United States, (b) income effectively connected with the conduct of a trade or business in the United States but is not subject to tax under an income tax treaty, (c) the partner's share of a partnership's effectively connected taxable income, or (d) the partner's amount realized from the transfer of a partnership interest subject to withholding under section 1446(f); and
>
> • For broker transactions or barter exchanges, the beneficial owner is an exempt foreign person as defined in the instructions.
>
> Furthermore, I authorize this form to be provided to any withholding agent that has control, receipt, or custody of the income of which the entity on line 1 is the beneficial owner or any withholding agent that can disburse or make payments of the income of which the entity on line 1 is the beneficial owner. I agree that I will submit a new form within 30 days if any certification on this form becomes incorrect.

Capacity checkbox: "I certify that I have the capacity to sign for the entity identified on line 1 of this form."

### 9.3 Form W-9, Part II (`w9-2024-03-v1`)

> Under penalties of perjury, I certify that:
>
> 1. The number shown on this form is my correct taxpayer identification number (or I am waiting for a number to be issued to me); and
>
> 2. I am not subject to backup withholding because (a) I am exempt from backup withholding, or (b) I have not been notified by the Internal Revenue Service (IRS) that I am subject to backup withholding as a result of a failure to report all interest or dividends, or (c) the IRS has notified me that I am no longer subject to backup withholding; and
>
> 3. I am a U.S. citizen or other U.S. person (defined in the instructions); and
>
> 4. The FATCA code(s) entered on this form (if any) indicating that I am exempt from FATCA reporting is correct.

Shown directly above the certification: **"The IRS does not require your consent to any provision of this document other than the certifications required to avoid backup withholding."**

If the payee has been notified by the IRS of underreporting, variant `w9-2024-03-item2-struck-v1` replaces item 2 with a crossed-out entry. The certification block is boxed and in bold type.

One permitted change from the paper form: item 3 says "defined in the instructions" instead of "defined below". The Instructions for the Requester of Form W-9 allow this when the instructions are supplied on request. The page links to them.

### 9.4 Version control

| Attestation | SHA-256 |
|---|---|
| `w8ben-2021-10-v1` | `260fa139e49ccc185588b7921a0727fedaac5c881fd1861daabec4cbe896eaa6` |
| `w8bene-2021-10-v1` | `b78b45c2fab918443fa356726595032547200ffca79fdbc8a8a11acbca78e3b4` |
| `w9-2024-03-v1` | `35cf126bd9cb87781ba6c32a3626064868132b8a068c218f3bc8f7897ef1d3cc` |
| `w9-2024-03-item2-struck-v1` | `58382686d70417cfb9da6637be92751fe42ac393687d7e4ae5a73e4321cde191` |

The hash covers the certification and capacity text. Tests pin each hash, so an accidental edit fails the build. When the IRS issues a new revision, add a new attestation and retire the old one on the date the revision must be used. Announcement 2026-20 allows an old W-9 version until the later of the end of the sixth month after the revision date and the end of the calendar year of that date. A signed form stays linked to the version that was signed.

## 10. Treaty claims

Claims are self-serve only for royalties, only for the country of residence, and only with a U.S. or foreign tax number (Treas. Reg. 1.1441-6(b)(1)).

| Country | Status on December 24, 2026 | Copyright royalties, including software | Patents and know-how | Equipment | Article | Limitation on benefits |
|---|---|---|---|---|---|---|
| Vietnam | Signed 2015, **not in force. Claims blocked** | 30% | 30% | 30% | None | None |
| India | In force | 15% | 15% | 10% | 12 | Article 24 |
| Indonesia | In force | 10% | 10% | 10% | 13(2) | Article 28 |
| Philippines | In force | 15% | 15% | 15% | 13(2) | No such article |
| Thailand | In force | 5% | 15% | 8% | 12(2) | Article 18 |
| Singapore, Malaysia, Hong Kong | No comprehensive treaty. Claims blocked | 30% | 30% | 30% | None | None |
| Other | Manual review | | | | | |

Rates are from IRS Tax Treaty Table 1 (Rev. May 2023). Before a claim is used for the first time for a country, the tax team compares the rate with the treaty text and protocols.

**Vietnam.** A protocol to the 2015 treaty was reported as agreed in principle in December 2026. Nothing changes until the treaty and any protocol are in force and effective. The switch is one table entry, and it needs a ticket with the Treasury notice attached.

**Limitation on benefits, W-8BEN-E line 14b.** Individuals skip this step.

| Test offered | India | Indonesia | Philippines | Thailand | Plain-language help |
|---|---|---|---|---|---|
| Ownership and base erosion | Yes | Yes | No | Yes | Mostly owned by qualifying residents, and income is not mostly paid out to others. The treaty sets the exact percentages. |
| Active trade or business | Yes | Review | No | Yes | Carries on a real business at home, and this income comes from that business. |
| Publicly traded | Yes | Yes | No | Yes | Shares are regularly traded on a recognized exchange. |
| No LOB article in treaty | No | No | Yes | No | The treaty has no such article. |
| Discretionary, derivative benefits, other | Review | Review | Review | Review | We will check this with you. |

**Always manual:** business-profits claims (line 10 or 15 must state that the profits are not attributable to a U.S. permanent establishment and name the article), fees for included services under the India treaty, related-party claims that may need Form 8833, and the remittance-based limits in the Thailand treaty.

## 11. Withholding decision matrix

Implemented in `decideWithholding`. Amounts are integer cents. Rates are basis points. Rounding is half up.

| Form on file | Character | Source | Result |
|---|---|---|---|
| Any | Unclassified | Any | Hold payout. Classify first |
| Valid W-8 | Copyrighted-article sale | Any | Pay. 0% |
| Valid W-8 | Service | Performed outside the United States | Pay. 0% |
| Valid W-8 | Service | Any part performed in the United States, or location unknown | Hold. 30% position on the U.S. part; check for W-8ECI or Form 8233 |
| Valid W-8 | Copyright license | Use outside the United States, documented | Pay. 0% on that part |
| Valid W-8 | Copyright license | Use in the United States, or unknown | Pay after withholding 30% of the U.S. part, or the accepted treaty rate |
| Valid W-9, TIN in order | Any classified | Any | Pay. 0% |
| Valid W-9, TIN missing or IRS notice unresolved | Service or license, reportable | Any | Pay after 24% backup withholding |
| Valid W-9, TIN missing or IRS notice unresolved | Not reportable, such as merchandise | Any | Pay. 0% |
| None, expired or unreliable | Any | Any | Hold. The statutory position is still computed: 24% if presumed U.S. and reportable; 30% of U.S.-source FDAP if presumed foreign |

Notes:

- **Holding is a contract right, not a tax rule.** It rests on Sections 9.4 and 14.5 of the Merchant Agreement. If a payment is made or treated as made, the presumption rules apply (Treas. Reg. 1.1441-1(b)(3)).
- **Unknown source** is treated as U.S. source.
- **Chapter 4 has no row.** Payments for services, the use of property and software licenses are "excluded nonfinancial payments" and so not withholdable payments (Treas. Reg. 1.1473-1(a)(4)(iii)). The chapter 4 status is still collected so that the W-8BEN-E is complete. Any other kind of payment is `unclassified` until the tax team has reviewed it.
- **Underreporting notices** ("C" notices) trigger backup withholding only on interest and dividends (IRC 3406(a)(1)(C) and (a)(2)). Mochi does not pay either. The answer is recorded so that the certification is correct.
- **Worked example.** A U.S.-source royalty of $1,000.00 to an Indian individual with an accepted claim: withholding $150.00, payout $850.00. To a Vietnamese individual: withholding $300.00, payout $700.00. The same $1,000.00 paid for hosted software run from Vietnam: withholding $0.

## 12. Signature requirements and evidence

| Legal requirement | Source | How the product meets it |
|---|---|---|
| Information received is the information sent | 1.1441-1(e)(4)(iv)(B); Instructions for the Requester of Form W-9 | Hash of the data shown at review compared with the data stored |
| Every access that leads to a submission, renewal or change is recorded | Same | Append-only access log for each submission |
| Reasonable certainty that the user is the person named | Same | Verified identity or company, authenticated session, second factor within 15 minutes before signing |
| Same information as the paper form | Same | Full form on screen 9, with a link to the instructions |
| Perjury statement in the words of the paper form, directly after the certifications and directly before the signature | Same | Fixed order on screen 11 |
| Signature is the final entry | Same; Announcement 2026-20 | Any later edit voids the signature and returns the form to collection |
| The form reasonably shows an electronic signature. A typed name alone is not enough | 1.1441-1(e)(4)(i)(B); Announcement 2026-20 | "Electronically signed by {name} on {time} (UTC)" is printed with the name |
| Hard copy on IRS request, with a statement that it was signed by the person named | 1.1441-1(e)(4)(iv)(B) | PDF rendered from the stored record and evidence |

Announcement 2026-20 applies to Forms W-9 submitted on or after December 7, 2026. It modifies Announcements 98-27 and 2001-91.

Signature errors:

| Condition | Copy |
|---|---|
| Name typed differently | The name does not match. Type **{name}** exactly as shown. |
| Capacity box not checked | Confirm that you have the capacity to sign. |
| Second factor too old | For your security, confirm your identity again, then sign. |
| Form changed after review | The form changed. Check it again before you sign. |

Evidence record (`SignatureRecord`): submission, merchant, user and session IDs; legal and typed name; title; capacity confirmation; form and revision; attestation ID and hash; consent ID and time; second-factor method and time; time of last edit; time of signature; IP address; user agent; display language; hash of the form data; printed signature statement; hash of the whole record. The record is stored in write-once storage and signed with a key held in a key management service, because a plain hash does not protect against someone who can rewrite it.

An entity form must be signed by a person with authority. The signer is a verified officer or gives a written authorization, which is stored.

## 13. Checks against other information

Before a form becomes valid, `assessIndicia` compares it with identity, company, payout and contact data. The detailed indicia lists in Treas. Reg. 1.1441-7(b) bind financial institutions. Mochi uses them as a checklist for the general standard: would a reasonably prudent person question the claim?

| Finding | What the vendor sends |
|---|---|
| Document showing U.S. citizenship or residence | Form W-9. The W-8 is refused |
| Line 1 company registered in the United States | Form W-9. The W-8 is refused |
| U.S. LLC disregarded into a foreign owner | Statement of single ownership and no election, and a document showing the owner's foreign residence |
| U.S. residence address in another record | Written explanation, non-U.S. passport or national ID, and proof of foreign residence |
| U.S. mailing address | Written explanation and proof of foreign residence |
| Born in the United States | Non-U.S. passport or ID, and a certificate of loss of nationality or a written explanation |
| Only a U.S. phone number | Written explanation |
| Payout account in the United States | Written explanation and proof of foreign residence |
| Residence country differs from verified data | Corrected profile or new form |

> **Copy:** We noticed a detail that does not match your form: {finding}. This is common and usually easy to fix. Send us {document} so that we can finish the check.

A document that proves the claim wrong is never "cured" by an explanation. The vendor starts again with the right form.

## 14. Year-end reporting and TIN Matching

| Payee and payment | Return | Threshold |
|---|---|---|
| U.S. payee, merchandise (copyrighted-article sale) | None. Payments for merchandise are excepted (Treas. Reg. 1.6041-3(c)) | |
| U.S. payee, services, not a corporation | Form 1099-NEC | $2,000 for 2026 payments (IRC 6041 as amended by Public Law 119-21). Indexed for later years |
| U.S. payee, royalties, not a corporation | Form 1099-MISC, box 2 | $10 (IRC 6050N) |
| U.S. payee, any backup withholding | Matching Form 1099, and Form 945 | None |
| Foreign payee with W-8, U.S.-source service or royalty income | Form 1042-S, and Form 1042 | None, even where the treaty rate is 0% |
| Foreign payee with W-8, sale or foreign-source income | None | |

The 2027 threshold for services was not found in this review. `informationReturn` stops with an error until the figure is added, so that a wrong figure cannot be used silently.

**Form 1099-K.** Counsel must confirm Mochi's filing position before the first payout to a U.S. vendor. The ledger keeps gross amount and transaction count for each vendor so that either outcome can be reported.

**TIN Matching.** Payers of listed Forms 1099 may check name and TIN pairs with the IRS before filing. Mochi must first be in the IRS payer file and register, so a new company may not have access in its first year.

| Result | Action |
|---|---|
| Match | Mark TIN as in order |
| No match | Ask the vendor to correct name or TIN and sign a new W-9. Do not start backup withholding only because of this result |
| CP2100 or CP2100A notice | Follow Publication 1281: first "B" notice within 15 business days, backup withholding no later than 30 business days after the notice until a valid W-9 is received; a second notice within three years needs IRS or Social Security Administration validation |

**Calendar.** Form 1042-S and Form 1042: March 15. Form 1099-NEC and Form 945: January 31. The IRS retired the FIRE system: 1042-S filing in the 2027 season uses IRIS. Withheld tax is deposited electronically under the schedules for Forms 1042 and 945, and is held in the `tax_payable` ledger account until then.

## 15. Validity, changes and renewal

- **W-8BEN and W-8BEN-E** are valid until the last day of the third calendar year after the year of signature. A form signed on December 24, 2026 expires on December 31, 2029. Some forms can stay valid longer when documentary evidence is on file. Mochi does not use that exception.
- **W-9** has no expiry date. It must be replaced if the name or TIN changes or the IRS sends a notice.
- **Change in circumstances.** The payee must tell Mochi and give a new form within 30 days. Triggers: new name or tax number, move to the United States, new U.S. status, change of entity or chapter 4 status, start of a U.S. trade or business. A move between two foreign countries counts only if there is a treaty claim.
- **Payouts during a change.** Payouts pause as soon as a change is reported and resume when the new form is valid. The regulations allow a withholding agent a grace period of up to 90 days in some cases. Mochi does not use it by default.
- **Reminders** go out 90, 60, 30 and 7 days before expiry, by email and in the dashboard. A renewal is a new form, never a one-click extension. The old form keeps working until the new one is valid or the old one expires.

> **Subject: Your U.S. tax form expires on {date}**
> Hello {name},
> Your Form {form} expires on {date}. To keep your payouts running, sign a new one before then. It takes about 5 minutes: sign in to your Mochi dashboard and open Settings, then Tax.
> We never ask for your tax number by email.

*Vietnamese help:* Biểu mẫu thuế {form} của bạn hết hạn ngày {date}. Để không gián đoạn thanh toán, hãy đăng nhập Mochi, mở Cài đặt, chọn Thuế và ký biểu mẫu mới. Chúng tôi không bao giờ hỏi mã số thuế qua email.

## 16. State machine

| State | Payouts | Event | Next state |
|---|---|---|---|
| `NOT_STARTED` | Paused | `START` | `COLLECTING` |
| `COLLECTING` | Paused | `FORM_READY` | `AWAITING_SIGNATURE` |
| | | `ROUTED_TO_MANUAL` | `IN_REVIEW` |
| `AWAITING_SIGNATURE` | Paused | `EDIT` | `COLLECTING` |
| | | `SIGNED_CLEAN` | `VALID` |
| | | `SIGNED_NEEDS_REVIEW` | `IN_REVIEW` |
| `IN_REVIEW` | Paused | `REVIEW_APPROVED` | `VALID` |
| | | `REVIEW_NEEDS_INFO` | `ACTION_REQUIRED` |
| | | `REVIEW_REJECTED` | `INVALID` |
| `ACTION_REQUIRED` | Paused | `INFO_PROVIDED` | `IN_REVIEW` |
| | | `EDIT` | `COLLECTING` |
| | | `REVIEW_REJECTED` | `INVALID` |
| `VALID` | **Open** | `CHANGE_IN_CIRCUMSTANCES` | `CHANGE_REPORTED` |
| | | `EXPIRED`, `FOUND_UNRELIABLE` | `INVALID` |
| `CHANGE_REPORTED` | Paused | `REPLACEMENT_OVERDUE`, `EXPIRED`, `FOUND_UNRELIABLE` | `INVALID` |
| `INVALID` | Paused | `START` | `COLLECTING` |

Each profile describes one form version. A renewal or replacement is a new profile that supersedes the old one when it becomes `VALID`. A reviewer cannot approve his or her own change, and a manual form (W-8IMY, W-8ECI, W-8EXP or 8233) is approved only by a member of the tax team.

An open tax gate is one condition for a payout. The other payout conditions in the Merchant Agreement still apply.

## 17. Storage, security and retention

- Encrypt full tax numbers field by field with a key for each merchant. Show only the last four characters. Keep a keyed hash for duplicate checks.
- Keep tax numbers out of logs, analytics, error reports, emails and support tickets.
- Give access by role, with a recorded reason for each view of a full number. Review access every quarter.
- Store signed forms, evidence and access logs in write-once storage.
- Do not use tax data for marketing or credit decisions. State the legal basis and any transfer to the United States in the privacy notice. A vendor in Vietnam is protected by the Law on Personal Data Protection (91/2025/QH15), in force since January 1, 2026.
- **Retention.** The regulations require a W-8 to be kept as long as it may be relevant to the withholding agent's liability. Mochi's policy is seven years after the filing date of the last return that relied on the form. A deletion request does not override this, and the vendor is told so.

## 18. Test cases

`npm test` runs the automated cases in `test/tax/`. The acceptance cases below also need a browser test.

| # | Case | Expected result |
|---|---|---|
| 1 | Vietnamese citizen in Hanoi, 12-digit ID, hosted SaaS run from Vietnam | W-8BEN, `VALID`, 0% |
| 2 | U.S. citizen living in Da Nang | W-9 with a Vietnamese address |
| 3 | Vietnamese LLC, last year fully operating income | W-8BEN-E, corporation, Active NFFE, `VALID` |
| 4 | Vietnamese LLC formed this year | W-8BEN-E, `IN_REVIEW` |
| 5 | Vietnamese resident tries to claim a treaty | No control on screen; a direct API request is refused with `TREATY_NOT_AVAILABLE` |
| 6 | Vietnamese resident names Thailand as treaty country | `TREATY_COUNTRY_MISMATCH`, manual review |
| 7 | Indian individual, U.S.-source royalty, PAN given | 15% |
| 8 | Same claim with no tax number | `TREATY_TIN_REQUIRED` |
| 9 | Indian company with no limitation-on-benefits test | `TREATY_LOB_REQUIRED` |
| 10 | Philippine company, "No LOB article in treaty" | 15% |
| 11 | Wyoming LLC, single Vietnamese owner, no election | Owner's W-8BEN; statement requested |
| 12 | Delaware LLC with two owners | W-9, partnership, EIN required |
| 13 | Company taxed as a partnership in its home form | Manual, W-8IMY |
| 14 | U.S. phone only | `cure-required`, written explanation |
| 15 | Indonesian company enters a 15-digit NPWP | `ID_LEGACY_NPWP` |
| 16 | Vendor edits the address after signing | Signature void, back to `COLLECTING` |
| 17 | Second factor confirmed 16 minutes before signing | `STEP_UP` error |
| 18 | One character of an attestation changed in code | Hash test fails |
| 19 | W-8 signed September 30, 2015 | Valid on December 31, 2018; expired on January 1, 2019 |
| 20 | Renewal signed 10 days before expiry | Payouts never pause |
| 21 | Screen reader user completes screens 1 to 12 | Every field, error and the certification are announced in order |
| 22 | Vietnamese help text on | Certification stays in English; translation opens in a separate panel |
| 23 | Services partly performed in the United States | Payout held, `us-source-services` |
| 24 | W-9 vendor with an unresolved IRS notice, services | 24% withheld |

## 19. Details to complete before launch

| Item | Needed from |
|---|---|
| Mochi's EIN and withholding agent contact for Forms 1042, 1042-S, 945 and 1099 | Finance |
| Confirmation that `tax@mochipayments.com` exists and is monitored | Operations |
| IRIS transmitter control code and TIN Matching registration | Finance |
| Name of the tax reviewer and of the approving counsel | Management |
| Section 6041 threshold for 2027 | Tax team |

## 20. Sources

- IRS Forms and instructions: [W-8BEN](https://www.irs.gov/pub/irs-pdf/fw8ben.pdf), [W-8BEN-E](https://www.irs.gov/pub/irs-pdf/fw8bene.pdf), [W-9](https://www.irs.gov/pub/irs-pdf/fw9.pdf), [Instructions for the Requester of Forms W-8](https://www.irs.gov/pub/irs-pdf/iw8.pdf), [Instructions for the Requester of Form W-9](https://www.irs.gov/pub/irs-pdf/iw9.pdf), [Form 1042-S instructions](https://www.irs.gov/pub/irs-pdf/i1042s.pdf), [Forms 1099-MISC and 1099-NEC instructions](https://www.irs.gov/pub/irs-pdf/i1099mec.pdf)
- IRS publications: [515](https://www.irs.gov/pub/irs-pdf/p515.pdf), [1179](https://www.irs.gov/pub/irs-pdf/p1179.pdf), [1281](https://www.irs.gov/pub/irs-pdf/p1281.pdf); Announcements 98-27, 2001-91 and 2026-20
- Treasury Regulations: [1.1441-1](https://www.law.cornell.edu/cfr/text/26/1.1441-1), [1.1441-2](https://www.law.cornell.edu/cfr/text/26/1.1441-2), [1.1441-6](https://www.law.cornell.edu/cfr/text/26/1.1441-6), [1.1441-7](https://www.law.cornell.edu/cfr/text/26/1.1441-7), [1.1472-1](https://www.law.cornell.edu/cfr/text/26/1.1472-1), [1.1473-1](https://www.law.cornell.edu/cfr/text/26/1.1473-1), [1.861-18](https://www.law.cornell.edu/cfr/text/26/1.861-18), [1.861-19](https://www.law.cornell.edu/cfr/text/26/1.861-19), [1.6041-3](https://www.law.cornell.edu/cfr/text/26/1.6041-3), [1.6050W-1](https://www.law.cornell.edu/cfr/text/26/1.6050W-1), [31.3406(h)-3](https://www.law.cornell.edu/cfr/text/26/31.3406(h)-3), [301.7701-3](https://www.law.cornell.edu/cfr/text/26/301.7701-3)
- Statutes: IRC [174](https://www.law.cornell.edu/uscode/text/26/174), [3406](https://www.law.cornell.edu/uscode/text/26/3406), [6041](https://www.law.cornell.edu/uscode/text/26/6041), [6050W](https://www.law.cornell.edu/uscode/text/26/6050W)
- Proposed cloud sourcing rules: [REG-107420-24, 90 Fed. Reg., January 14, 2025](https://www.govinfo.gov/content/pkg/FR-2025-01-14/html/2024-31373.htm)
- Treaties: [IRS Table 1](https://www.irs.gov/pub/irs-lbi/tax-treaty-table-1.pdf)
- Tax numbers: Vietnam Circular 86/2024/TT-BTC; OECD TIN pages for India, Indonesia and Thailand; [PwC Philippines Tax Alert 19 (2026)](https://www.pwc.com/ph/en/tax/tax-publications/tax-alerts/2026/tax-alert-19.html)
- State 1099-K thresholds (secondary): [Thomson Reuters](https://tax.thomsonreuters.com/blog/state-tax-information-reporting-what-changed-in-2025-and-what-to-expect-for-2026/)
