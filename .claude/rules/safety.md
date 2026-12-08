# Security and privacy
- Files a visitor opens in a tool are parsed in the browser and never uploaded.
- Accounts (approved by Amol 2026-12-08): Google sign-in; D1 holds only what /privacy/ lists. Sync covers
  only the keys in src/lib/sync.js SYNC_KEYS; adding a key or a new kind of stored data needs Amol's OK
  and a privacy notice update (bump POLICY_VERSION in worker/http.js so users re-consent).
- Pro file vault: encrypt in the browser (src/lib/vault.js) before upload; the server never sees keys,
  passphrases or file names. Never add server-side decryption.
- Every account query filters by the session's user id. Writes require a same-origin Origin header.
- Secrets only in GitHub secrets / Cloudflare Worker secrets. Never echo them.
- Payment webhook: verify HMAC signature, check amount and currency against the product
  catalogue, store order id + product only (no card or UPI details), idempotent on order id.
- Download links: signed, single product, expire within 24 hours.
- Privacy page states: what runs in the browser, what accounts store and why, cookies, processors,
  retention, rights, grievance contact, breach notice. Keep it in step with the code.
