# Legal requirements check: privacy, terms, refunds (2026-12-09)

This compares the site's policies and code with the rules that apply to QMS Tools. It was done by Claude,
not by a lawyer. It finds gaps and fixes the wording where the facts are known. It is not legal advice.

Rules checked:
- India: DPDP Act 2023 and DPDP Rules 2025 (notified 13 Nov 2025; core duties from 13 May 2027).
- India: IT Act s.43A and the SPDI Rules 2011.
- India: Consumer Protection (E-Commerce) Rules 2020.
- UK and EU GDPR.
- Razorpay's website checks for activating an account.

## Fixed in this PR

| Requirement | Was | Now |
|---|---|---|
| DPDP Rules r.8(3): keep processing logs for at least 1 year | Deleting an account also deleted its security-log rows (PR 16) | Log rows are kept for 1 year, then the daily job removes them. The log holds no name or email. The privacy notice and confidentiality page say this |
| Notice must list each kind of data and its purpose (DPDP s.5, r.3; GDPR art.13) | The new technical request log was not listed | Added a row: what it holds, why, and that it's kept up to 7 days |
| Grievances: acknowledge within 48 h, resolve within 1 month (E-Commerce r.4(5)) | "Reply within 7 days" | 48 h acknowledgement, 30 days to resolve. Same wording on privacy, terms, refund and contact pages |
| Rights requests answered in a set time (DPDP r.14: up to 90 days; GDPR: 1 month) | No time given | 30 days |
| Breach report to the Data Protection Board within 72 h (DPDP r.7) | No time limit for the Board | 72 hours |
| Children (DPDP s.9) | Notice said "18+", but sign-in didn't ask | The consent box now says "I am 18 or over" |
| Legal basis for logs and receipts | Consent only | Legal obligation (DPDP s.7; GDPR 6(1)(c)), plus legitimate interest for the error log |
| International transfers (GDPR ch. V) | Not mentioned | Covered by the Standard Contractual Clauses in Cloudflare's and Google's data processing terms |
| Seller details, customer care and grievance officer published (E-Commerce r.4, r.6; SPDI r.5(9)) | Email only | New /contact/ page, plus a seller-details block on privacy, terms and refund pages, built from src/lib/business.js. Live payments stay closed until the required fields are filled (paymentsReady: BUSINESS_DETAILS) |
| Delivery or shipping policy (E-Commerce r.6; Razorpay check) | Missing | Delivery section added to the refund policy, terms and contact page |
| Price and payment shown before purchase (E-Commerce r.6(5)) | Pricing page only | Terms now say this; Razorpay's window shows the amount before payment |
| Consent again after a notice change | n/a | POLICY_VERSION bumped to 2026-12-09, so signed-in users agree again |
| Error monitoring without personal data | Logs off | Workers Logs on. Cloudflare's automatic invocation logs (headers, IP, query strings) stay off; each request writes one line with method, path, status, time and error |

The "Draft under legal review" labels are removed. The pages carry a version date and don't claim a lawyer has reviewed them.

## Needs Amol (payments stay closed until done)

1. **Legal name and type of business:** done. Amol Arjun Patil, sole proprietor (Dhruv Enterprises), trading online as Flow360.
2. **Geographic address:** done. Principal place of business from the GST registration certificate (REG-06).
3. **Grievance officer:** set to Amol Patil, Proprietor. Change it if someone else should be named.
4. **Court city:** done. Mumbai.
5. **GST:** done. Rupee prices include 18% GST (Amol, 2026-12-09). GSTIN 27BGCPP5500K1ZD (legal name Amol Arjun Patil, trade name Dhruv Enterprises), taken from the GSTR-3B Amol sent on 2026-12-11. Ask your CA whether "Flow360" should be added to the registration as an additional trade name.
6. **Optional:** a customer-care phone number.
7. **Optional but recommended:** a one-off review of the four pages by a lawyer before real-money sales.

Send these in the chat and Claude will fill in src/lib/business.js. The build then shows them on every policy page.

## Already fine

- No cookies beyond strictly necessary ones, so no cookie banner is needed. Analytics stay off.
- Data download and one-click deletion; withdrawing consent by turning sync off.
- Nominee right (DPDP s.14), and the Board, ICO and EU authority named for complaints.
- Refunds: 7 days, full amount. Duplicate charges refunded whenever reported.
- No card, UPI or bank data stored. Payment webhook is HMAC-verified.
- Encrypted vault: the server never sees keys or file names.

## Update 2026-12-15: proprietor name on the site

Amol asked to remove his name and keep trade names only. `showName` in src/lib/business.js now controls it.
Default `'grievance'`: the business row shows "Dhruv Enterprises (sole proprietorship)" and the name appears
once, as grievance officer. Consumer Protection (E-Commerce) Rules 2020 r.4(5) and the IT (SPDI) Rules 2011
r.5(9) ask for the grievance officer's name. r.4(1)(a) asks for the entity's legal name, which for a
proprietorship is the proprietor's name; the GSTIN shown on the page leads to it on the public GST portal.
`'none'` hides the name entirely, and live payments are then refused (BUSINESS_DETAILS) because the rules
are not met for selling. Another named person can be appointed grievance officer instead.
Amol chose (2026-12-15) to appoint Swapnil Mahajan, Sales and Marketing Head, as grievance officer, so the
proprietor's name no longer appears on the pages. He must answer complaints within 48 hours (acknowledge)
and 1 month (resolve).
