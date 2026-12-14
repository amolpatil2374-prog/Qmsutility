# ISO consultation bookings: switch-on steps

Page: https://qmstools.flow360.tech/iso-consultant/ — admin: https://qmstools.flow360.tech/consult-admin/

`CONSULT_OPEN` is "1" in wrangler.jsonc. Bookings are open: until the
Razorpay secrets exist (step 3) visitors can book only their company's **free first hour**; paid hours
show "open soon". `consultReady()` in `worker/consult.js` checks all this.

## 1. Database tables
Nothing to do: the Worker creates `consult_slots`, `bookings` and `free_claims` itself on first use
(ensureSchema; same SQL as migrations/0002_consultations.sql, all IF NOT EXISTS).

## 2. Admin account
`ADMIN_EMAIL_SHA256` in wrangler.jsonc holds the SHA-256 (base64url) of Amol's Google email, so the public
repo has no address in it. To add an admin: append another hash (`node -e "console.log(require('crypto').createHash('sha256').update('name@example.com').digest('base64url'))"`),
or add a dashboard **secret** `ADMIN_EMAILS` with plain addresses. Sign in on /account/ with that Google account, then open /consult-admin/.

## Slots
`CONSULT.availability` in src/lib/consult.js (every day, 07:00–23:00 IST starts) is kept filled for the
next 30 days automatically (hourly on page loads, and by the daily job). Remove a time on /consult-admin/
and it stays removed; add extra or removed times back with the form there.

## 3. Payments (same Razorpay account as Pro)
- Secrets `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (shared with Pro; see content/payments-setup.md).
- Razorpay dashboard → Webhooks → add `https://qmstools.flow360.tech/api/consult/webhook`,
  events `payment.captured` and `order.paid`, same webhook secret.
- Test with `rzp_test_` keys first. Live keys only after the seller details on /privacy/ and /terms/ are complete.

## 4. Close bookings
To close bookings, set `CONSULT_OPEN` to `"0"` in wrangler.jsonc (or as a dashboard variable).

## Running a booking
1. A confirmed booking appears on /consult-admin/ with the booker's name, email, topic and question.
2. Click **Send invitation**: Google Calendar opens with the time and the booker as guest. Click
   *Add Google Meet video conferencing*, Save, and choose *Send* so Google emails the invitation.
3. Paste the Meet link into the booking row and click **Save link** (it then shows on the booker's page).
4. After the call, **Mark done**.

## Refunds
Bookings showing "Cancelled, refund in progress" need a refund: refund the payment in the Razorpay
dashboard (search the order id), then click **Mark refunded**. Cases: visitor cancels 24 h or more
ahead; consultant cancels (**Consultant cancels (refund)** button); payment finished after the
15-minute hold ran out and someone else took the time; account deleted before the call.

## Data
Stored per booking: account, time, length, topic, question, meeting link, Razorpay ids, status.
The question and topic are erased 90 days after the meeting by the daily job. See /privacy/.
