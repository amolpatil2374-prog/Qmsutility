# Security and privacy
- No customer file leaves the browser. If a server step is ever needed, ask Amol first.
- Secrets only in GitHub secrets / Cloudflare Pages secrets. Never echo them.
- Payment webhook: verify HMAC signature, check amount and currency against the product
  catalogue, store order id + product only (no card or UPI details), idempotent on order id.
- Download links: signed, single product, expire within 24 hours.
- Privacy page states: what runs in the browser, what analytics collect, order data kept and why.
