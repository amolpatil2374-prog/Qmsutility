# Switching on payments (Razorpay), test mode first

Payments stay closed until every step below is done. The Worker checks all of them itself
(`paymentsReady()` in worker/payments.js) and keeps checkout closed, with "Payments open soon"
on /pricing/, if any piece is missing. Nothing here changes prices: they come from PLANS in src/lib/pro.js.

## 1. Test mode (no real money)
1. In the Razorpay dashboard, switch to **Test mode** and create API keys (`rzp_test_…`).
2. Run `node scripts/make-pass-keys.mjs` on your own computer.
3. Cloudflare → Workers → qmsutility → Settings → Variables and secrets, add as **secrets**:
   `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (any long random text for now),
   `PASS_PRIVATE_KEY` (the private JWK from step 2).
4. A PR (Claude can make it) sets `PASS_PUBLIC_KEY` in src/lib/pro.js to the public key from step 2
   and `PAYMENTS_LIVE` to "1" in wrangler.jsonc (a test refuses PAYMENTS_LIVE without the public key).
   Pro stays free for visitors while the keys are test keys (`PRO_FREE = 'until-live'` in src/lib/pro.js).
5. Razorpay → Webhooks: URL `https://qmstools.flow360.tech/api/webhook`, events `payment.captured` and
   `order.paid`, secret = the `RAZORPAY_WEBHOOK_SECRET` value.
6. Check: `https://qmstools.flow360.tech/api/pay/config` shows `"live":true,"mode":"test"`, and /pricing/ shows
   the Test mode banner. Buy each plan with Razorpay's test card or test UPI id; check the pass on /pro/,
   the receipt on /account/, a refund in the dashboard, and /api/recover with the order and payment ids.

## 2. Live
First fill in src/lib/business.js (legal name, address, grievance officer, court city): the Worker refuses live keys
until they are published (E-Commerce Rules 2020). See content/legal-review-2026-12-09.md.
With `PRO_FREE = 'until-live'` (the default, Amol 2026-12-12: "free until Razorpay is active"), Pro stays free
until real payments work, then the paywall switches on by itself. To go live, replace the three Razorpay secrets
with the live ones (`rzp_live_…`) and a new webhook secret. Keep the same pass keys. `/api/pay/config` then shows
`"mode":"live"`, and every page stops treating Pro as free within about 10 minutes (browsers cache the answer).
Then a small PR updates the static "Free during launch" wording in the /pricing/ meta description.
`PRO_FREE = true` keeps Pro free and makes the Worker refuse live keys; `PRO_FREE = false` turns the paywall on now.

Automatic tests: `npm test` (signatures, catalogue prices, idempotency, captured-payment check, readiness)
and `npm run test:e2e` (the pricing page checkout against a fake Razorpay in test mode).
