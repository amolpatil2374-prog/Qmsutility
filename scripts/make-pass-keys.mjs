// Generates the Pro pass signing key pair (ECDSA P-256). Run once, locally:
//   node scripts/make-pass-keys.mjs
// Put the PRIVATE key into Cloudflare as the Worker secret PASS_PRIVATE_KEY (dashboard or
// `wrangler secret put`), and paste the PUBLIC key into PASS_PUBLIC_KEY in src/lib/pro.js.
// Never commit or share the private key.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = await crypto.subtle.exportKey('jwk', pair.publicKey);
const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log('PUBLIC key for src/lib/pro.js (safe to commit):\n' + JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }));
console.log('\nPRIVATE key for the PASS_PRIVATE_KEY secret (keep secret, do not commit):\n' + JSON.stringify(priv));
