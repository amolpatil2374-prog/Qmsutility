# ISO consultation bookings: switch-on steps

Page: https://qmstools.flow360.tech/iso-consultant/ — admin: https://qmstools.flow360.tech/consult-admin/

Bookings stay closed ("Bookings open soon") until every item below is done. `consultReady()` in
`worker/consult.js` checks them; the admin page works before that, so slots can be added first.

## 1. Database table (once)
```
npx wrangler d1 migrations apply qmstools --remote
```
This adds `consult_slots` and `bookings` (migrations/0002_consultations.sql).

## 2. Admin account (Cloudflare dashboard → Workers → qmsutility → Settings → Variables and secrets)
- Add a **secret** `ADMIN_EMAILS` = the Google email you sign in with (several: comma-separated).
- Sign in on /account/ with that Google account, open /consult-admin/, and add slots.
  Default: every hour 07:00–23:00 IST, every day, for the dates you pick. Untick days you don't work.

## 3. Payments (same Razorpay account as Pro)
- Secrets `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (shared with Pro; see content/payments-setup.md).
- Razorpay dashboard → Webhooks → add `https://qmstools.flow360.tech/api/consult/webhook`,
  events `payment.captured` and `order.paid`, same webhook secret.
- Test with `rzp_test_` keys first. Live keys only after the seller details on /privacy/ and /terms/ are complete.

## 4. Open bookings
Set `CONSULT_OPEN` to `"1"` in wrangler.jsonc (in a PR) and merge.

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
