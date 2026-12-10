# ISO consultation bookings: switch-on steps

Page: https://qmstools.flow360.tech/iso-consultant/ — admin: https://qmstools.flow360.tech/consult-admin/

`CONSULT_OPEN` is "1" in wrangler.jsonc. Bookings open as soon as steps 1 and 2 are done: until the
Razorpay secrets exist (step 3) visitors can book only their company's **free first hour**; paid hours
show "open soon". `consultReady()` in `worker/consult.js` checks all this.

## 1. Database tables (once)
Either run `npx wrangler d1 migrations apply qmstools --remote`, or open Cloudflare dashboard → Storage &
databases → D1 → qmstools → Console, paste the whole of migrations/0002_consultations.sql and run it.
This adds `consult_slots`, `bookings` and `free_claims`.

## 2. Admin account (Cloudflare dashboard → Workers → qmsutility → Settings → Variables and secrets)
- Add a **secret** `ADMIN_EMAILS` = the Google email you sign in with (several: comma-separated).
- Sign in on /account/ with that Google account, open /consult-admin/, and add slots.
  Default: every hour 07:00–23:00 IST, every day, for the dates you pick. Untick days you don't work.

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
