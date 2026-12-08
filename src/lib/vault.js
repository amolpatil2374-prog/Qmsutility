// Encrypted file vault (QMS Tools Pro), browser side. Files are encrypted on the user's device
// before upload, so the server and Cloudflare only ever hold ciphertext.
//
// Keys:
//   passphrase --PBKDF2-SHA256 (salt, 600,000 rounds)--> wrapping key (AES-GCM 256)
//   vault key: random AES-GCM 256 key, made once on this device, stored on the server only
//              in wrapped (encrypted) form: { salt, iterations, wrapped: iv || AES-GCM(raw vault key) }
//   each file: iv (12 random bytes) || AES-GCM(vault key, file bytes)
//   file name and type: iv || AES-GCM(vault key, JSON {name, type, size}), base64url
// Without the passphrase nobody, including us, can decrypt the files. A lost passphrase cannot be
// recovered. Runs on WebCrypto, so the same code is tested in Node.
import { b64urlEncode, b64urlDecode } from './pro.js';

export const ITERATIONS = 600_000; // OWASP 2023 guidance for PBKDF2-HMAC-SHA256
export const MIN_PASSPHRASE = 10;
const enc = new TextEncoder(), dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const join = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a, 0); out.set(b, a.length); return out; };

async function wrappingKey(passphrase, salt, iterations) {
  const base = await subtle().importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Make a new vault. Returns { key (CryptoKey), record: { salt, iterations, wrapped } } to store on the server. */
export async function createVault(passphrase, { iterations = ITERATIONS } = {}) {
  if (String(passphrase || '').length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
  const raw = rand(32);
  const record = await wrap(raw, passphrase, iterations);
  const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  raw.fill(0);
  return { key, record };
}

async function wrap(raw, passphrase, iterations) {
  const salt = rand(16), iv = rand(12);
  const wk = await wrappingKey(passphrase, salt, iterations);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, wk, raw));
  return { salt: b64urlEncode(salt), iterations, wrapped: b64urlEncode(join(iv, ct)) };
}

async function unwrapRaw(record, passphrase) {
  const wk = await wrappingKey(passphrase, b64urlDecode(record.salt), record.iterations);
  const blob = b64urlDecode(record.wrapped);
  try {
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12) }, wk, blob.slice(12)));
  } catch { throw new Error('That passphrase does not open this vault.'); }
}

/** Open a vault with its passphrase. Throws "That passphrase does not open this vault." when wrong. */
export async function openVault(record, passphrase) {
  const raw = await unwrapRaw(record, passphrase);
  const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  raw.fill(0);
  return key;
}

/** Change the passphrase: the vault key stays the same, so files do not need re-uploading. */
export async function rewrapVault(record, oldPassphrase, newPassphrase, { iterations = ITERATIONS } = {}) {
  if (String(newPassphrase || '').length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
  const raw = await unwrapRaw(record, oldPassphrase);
  const out = await wrap(raw, newPassphrase, iterations);
  raw.fill(0);
  return out;
}

export async function encryptBytes(key, bytes) {
  const iv = rand(12);
  return join(iv, new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes)));
}
export async function decryptBytes(key, blob) {
  const b = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
  try { return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12))); }
  catch { throw new Error('This file could not be decrypted with your vault key.'); }
}

/** Encrypt a file's name, type and size into a short opaque string for the server. */
export async function sealMeta(key, meta) {
  return b64urlEncode(await encryptBytes(key, enc.encode(JSON.stringify({ name: String(meta.name || 'file').slice(0, 200), type: String(meta.type || ''), size: meta.size || 0 }))));
}
export async function openMeta(key, sealed) {
  try { return JSON.parse(dec.decode(await decryptBytes(key, b64urlDecode(sealed)))); }
  catch { return { name: '(cannot read name)', type: '', size: 0 }; }
}
