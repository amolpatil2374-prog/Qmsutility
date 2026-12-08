import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, pbkdf2Sync, createDecipheriv } from 'node:crypto';
import { createVault, openVault, rewrapVault, encryptBytes, decryptBytes, sealMeta, openMeta, ITERATIONS } from '../src/lib/vault.js';
import { b64urlDecode } from '../src/lib/pro.js';

const fast = { iterations: 1000 };

test('the vault opens only with its passphrase, and the server record holds no key', async () => {
  const { key, record } = await createVault('correct horse battery', fast);
  assert.deepEqual(Object.keys(record).sort(), ['iterations', 'salt', 'wrapped']);
  assert.equal(b64urlDecode(record.wrapped).length, 12 + 32 + 16, 'iv + wrapped 256-bit key + GCM tag');
  const file = new TextEncoder().encode('Cpk study for customer X: confidential');
  const blob = await encryptBytes(key, file);
  assert.ok(!Buffer.from(blob).includes(Buffer.from('confidential')), 'ciphertext does not contain the text');
  const k2 = await openVault(record, 'correct horse battery');
  assert.equal(new TextDecoder().decode(await decryptBytes(k2, blob)), 'Cpk study for customer X: confidential');
  await assert.rejects(openVault(record, 'wrong passphrase'), /does not open/);
  await assert.rejects(createVault('short'), /at least 10/);
});

test('changing the passphrase keeps every file readable', async () => {
  const { key, record } = await createVault('first passphrase', fast);
  const blob = await encryptBytes(key, new Uint8Array([1, 2, 3]));
  const rec2 = await rewrapVault(record, 'first passphrase', 'second passphrase', fast);
  await assert.rejects(openVault(rec2, 'first passphrase'));
  assert.deepEqual([...await decryptBytes(await openVault(rec2, 'second passphrase'), blob)], [1, 2, 3]);
});

test('tampered ciphertext is rejected (AES-GCM authentication)', async () => {
  const { key } = await createVault('a long passphrase', fast);
  const blob = await encryptBytes(key, new Uint8Array(64));
  blob[30] ^= 1;
  await assert.rejects(decryptBytes(key, blob), /could not be decrypted/);
});

test('file names are sealed too', async () => {
  const { key } = await createVault('a long passphrase', fast);
  const sealed = await sealMeta(key, { name: 'PPAP_CustomerX_PartY.xlsx', type: 'application/vnd.ms-excel', size: 1234 });
  assert.ok(!sealed.includes('PPAP'));
  assert.deepEqual(await openMeta(key, sealed), { name: 'PPAP_CustomerX_PartY.xlsx', type: 'application/vnd.ms-excel', size: 1234 });
});

test('key derivation matches an independent PBKDF2 + AES-256-GCM implementation (Node crypto)', async () => {
  assert.equal(ITERATIONS, 600000);
  const pass = 'independent check';
  const { record, key } = await createVault(pass, { iterations: 2000 });
  const kek = pbkdf2Sync(pass, Buffer.from(b64urlDecode(record.salt)), 2000, 32, 'sha256');
  const w = Buffer.from(b64urlDecode(record.wrapped));
  const d = createDecipheriv('aes-256-gcm', kek, w.subarray(0, 12));
  d.setAuthTag(w.subarray(w.length - 16));
  const raw = Buffer.concat([d.update(w.subarray(12, w.length - 16)), d.final()]);
  const blob = Buffer.from(await encryptBytes(key, new TextEncoder().encode('hello')));
  const d2 = createDecipheriv('aes-256-gcm', raw, blob.subarray(0, 12));
  d2.setAuthTag(blob.subarray(blob.length - 16));
  assert.equal(Buffer.concat([d2.update(blob.subarray(12, blob.length - 16)), d2.final()]).toString(), 'hello');
  assert.ok(webcrypto);
});
