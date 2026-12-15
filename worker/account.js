// Account API: profile and Pro status, sync of browser data, tools-used counts, data export,
// account deletion, and the encrypted file vault (QMS Tools Pro, Cloudflare R2).
//
// All routes need a session. Writes need a same-origin request (Origin header) as CSRF defence.
//   GET    /api/me
//   POST   /api/account/consent          { version }       record consent to the current notice
//   POST   /api/account/sync             { enabled }       turn sync on/off (off deletes synced data)
//   GET    /api/sync                                        [{ key, rev, updated_at, bytes }]
//   GET    /api/sync/:key                                   { key, rev, data }
//   PUT    /api/sync/:key                { data, baseRev }  409 { rev, data } on a conflict
//   DELETE /api/sync/:key                { baseRev }
//   POST   /api/usage                    { tool }
//   GET    /api/account/export                              everything we hold, as JSON
//   POST   /api/account/delete           { confirm: 'DELETE' }
//   GET | PUT | DELETE /api/vault        { salt, iterations, wrapped }  (wrapped key only; DELETE removes all files)
//   GET    /api/files                    list (encrypted names, sizes, dates)
//   POST   /api/files                    body = encrypted bytes, header x-file-meta = encrypted name
//   GET    /api/files/:id | DELETE /api/files/:id
import { json, error, nowIso, newId, sameOrigin, readJson, POLICY_VERSION, INACTIVE_DAYS, daysFrom } from './http.js';
import { currentUser, clearCookies, log } from './auth.js';
import { isSyncKey, MAX_DOC_BYTES, MAX_USER_BYTES } from '../src/lib/sync.js';
import { planById, signPass } from '../src/lib/pro.js';
import { forgetBookings, consultCleanup, ensureSlots, ensureSchema } from './consult.js';

const MB = 1024 * 1024;
const TOOL_RE = /^[a-z0-9-]{2,40}$/;
export const fileLimits = (env) => ({
  maxFile: Number(env.FILE_MAX_MB || 25) * MB,
  quota: Number(env.FILE_QUOTA_MB || 100) * MB,
  totalCap: Number(env.FILE_TOTAL_CAP_MB || 9000) * MB,
});

/** Active Pro entitlement for a user (latest expiry), or null. */
export async function activeEntitlement(env, userId, now = new Date()) {
  return env.DB.prepare('SELECT * FROM entitlements WHERE user_id = ? AND exp >= ? ORDER BY exp DESC LIMIT 1')
    .bind(userId, now.toISOString().slice(0, 10)).first();
}

/** File vault is for Pro accounts; FILES_OPEN=1 opens it to every signed-in user during the launch. */
async function filesAllowed(env, user, now) {
  if (!env.FILES) return { ok: false, reason: 'File storage is not switched on.' };
  if (env.FILES_OPEN === '1') return { ok: true };
  return (await activeEntitlement(env, user.id, now)) ? { ok: true } : { ok: false, reason: 'Encrypted file storage is part of QMS Tools Pro.' };
}

async function me(env, user, now) {
  const ent = await activeEntitlement(env, user.id, now);
  let pass = null;
  if (ent && env.PASS_PRIVATE_KEY) {
    const plan = planById(ent.plan);
    try { pass = await signPass({ v: 1, plan: ent.plan, exp: ent.exp, ref: String(ent.order_id || ent.id).slice(-8), seats: ent.seats || plan?.seats || 1 }, JSON.parse(env.PASS_PRIVATE_KEY)); } catch { pass = null; }
  }
  const [receipts, usage, used, vault] = await Promise.all([
    env.DB.prepare('SELECT receipt_no, order_id, plan, currency, amount_minor, status, issued_at FROM receipts WHERE user_id = ? ORDER BY issued_at DESC LIMIT 50').bind(user.id).all(),
    env.DB.prepare('SELECT tool, SUM(count) AS count, MAX(last_at) AS last_at FROM usage WHERE user_id = ? GROUP BY tool ORDER BY last_at DESC').bind(user.id).all(),
    env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS bytes, COUNT(*) AS n FROM files WHERE user_id = ?').bind(user.id).first(),
    env.DB.prepare('SELECT 1 AS x FROM vault WHERE user_id = ?').bind(user.id).first(),
  ]);
  const allowed = await filesAllowed(env, user, now);
  const lim = fileLimits(env);
  return {
    user: {
      id: user.id, email: user.email, name: user.name, created: user.created_at, lastSeen: user.last_seen_at,
      consentVersion: user.consent_version, consentCurrent: user.consent_version === POLICY_VERSION,
      syncEnabled: !!user.sync_enabled, deleteAfter: daysFrom(new Date(user.last_seen_at), INACTIVE_DAYS).slice(0, 10),
    },
    policyVersion: POLICY_VERSION,
    pro: ent ? { active: true, plan: ent.plan, planName: planById(ent.plan)?.name || ent.plan, exp: ent.exp, source: ent.source, pass } : { active: false },
    receipts: receipts.results || [],
    usage: usage.results || [],
    files: { available: !!env.FILES, allowed: allowed.ok, reason: allowed.reason || null, vault: !!vault, usedBytes: used.bytes, count: used.n, quotaBytes: lim.quota, maxFileBytes: lim.maxFile },
  };
}

/** Deletes a user and everything tied to them. Receipts stay for tax records, without the user link. */
async function deleteFiles(env, userId) {
  if (!env.FILES) return;
  let cursor;
  do {
    const list = await env.FILES.list({ prefix: `u/${userId}/`, cursor, limit: 1000 });
    const keys = list.objects.map((o) => o.key);
    if (keys.length) await env.FILES.delete(keys);
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

export async function deleteUser(env, userId, reason = 'account_deleted', now = new Date()) {
  await deleteFiles(env, userId);
  await env.DB.batch([
    ...(await forgetBookings(env, userId, now)),
    env.DB.prepare('DELETE FROM files WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM vault WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM docs WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM usage WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM entitlements WHERE user_id = ?').bind(userId),
    env.DB.prepare('UPDATE receipts SET user_id = NULL WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
  // The security log (internal user id, time, event; no name or email) is kept for one year, as
  // DPDP Rules 2025 rule 8(3) requires for processing logs, then removed by dailyCleanup().
  // The privacy notice says so. After deletion the id no longer links to any person in our data.
  await log(env, userId, reason);
}

export async function handleAccount(request, env, { now = () => new Date() } = {}) {
  const url = new URL(request.url);
  const path = url.pathname, method = request.method;
  if (!env.DB) return error(503, 'accounts_off', 'Accounts are not switched on yet.');
  if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(request)) return error(403, 'bad_origin', 'Request blocked.');
  const user = await currentUser(request, env, now());
  if (!user) return new Response(JSON.stringify({ error: 'signed_out', message: 'Please sign in.' }), { status: 401, headers: clearCookies(new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })) });
  const t = nowIso(now());
  const consented = user.consent_version === POLICY_VERSION;

  try {
    if (path === '/api/me' && method === 'GET') return json(await me(env, user, now()));

    if (path === '/api/account/consent' && method === 'POST') {
      const b = await readJson(request, 1000);
      if (b.version !== POLICY_VERSION) return error(400, 'old_version', 'Please reload the page and read the current notice.');
      await env.DB.prepare('UPDATE users SET consent_at = ?, consent_version = ? WHERE id = ?').bind(t, POLICY_VERSION, user.id).run();
      return json({ ok: true });
    }

    if (path === '/api/account/export' && method === 'GET') {
      await ensureSchema(env);
      const all = (sql) => env.DB.prepare(sql).bind(user.id).all().then((r) => r.results || []);
      const [docs, usage, ents, receipts, files, bookings] = await Promise.all([
        all('SELECT key, rev, updated_at, data FROM docs WHERE user_id = ?'), all('SELECT tool, month, count, last_at FROM usage WHERE user_id = ?'),
        all('SELECT plan, starts, exp, seats, source, order_id FROM entitlements WHERE user_id = ?'),
        all('SELECT receipt_no, order_id, payment_id, plan, currency, amount_minor, status, issued_at FROM receipts WHERE user_id = ?'),
        all('SELECT id, bytes, created_at FROM files WHERE user_id = ?'),
        all('SELECT id, starts_at, minutes, status, topic, details, contact_name, designation, phone, company_name, city, gstin, cin, udyam, free_hour, meet_link, order_id, payment_id, amount_minor, currency, created_at, paid_at, cancelled_at FROM bookings WHERE user_id = ?'),
      ]);
      const out = {
        exported: t, account: { id: user.id, email: user.email, name: user.name, created: user.created_at, lastSeen: user.last_seen_at, consentAt: user.consent_at, consentVersion: user.consent_version, syncEnabled: !!user.sync_enabled },
        syncedData: docs.map((d) => ({ key: d.key, rev: d.rev, updated: d.updated_at, value: safeParse(d.data) })),
        toolsUsed: usage, proPlans: ents, receipts, consultations: bookings, encryptedFiles: files.map((f) => ({ ...f, note: 'Encrypted on your device; download it from the account page and open it with your passphrase.' })),
      };
      return new Response(JSON.stringify(out, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="qmstools-account-${t.slice(0, 10)}.json"`, 'cache-control': 'no-store' } });
    }

    if (path === '/api/account/delete' && method === 'POST') {
      const b = await readJson(request, 1000);
      if (b.confirm !== 'DELETE') return error(400, 'confirm', 'Type DELETE to confirm.');
      await deleteUser(env, user.id, 'account_deleted', now());
      return new Response(JSON.stringify({ ok: true }), { headers: clearCookies(new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })) });
    }

    if (path === '/api/account/sync' && method === 'POST') {
      const b = await readJson(request, 1000);
      const on = b.enabled === true;
      const stmts = [env.DB.prepare('UPDATE users SET sync_enabled = ? WHERE id = ?').bind(on ? 1 : 0, user.id)];
      if (!on) stmts.push(env.DB.prepare('DELETE FROM docs WHERE user_id = ?').bind(user.id));
      await env.DB.batch(stmts);
      await log(env, user.id, on ? 'sync_on' : 'sync_off_deleted');
      return json({ ok: true, syncEnabled: on });
    }

    if (path === '/api/usage' && method === 'POST') {
      const b = await readJson(request, 1000);
      if (!TOOL_RE.test(String(b.tool || ''))) return error(400, 'tool', 'Unknown tool.');
      if (!consented) return json({ ok: false, skipped: 'consent' });
      await env.DB.prepare(`INSERT INTO usage (user_id, tool, month, count, last_at) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (user_id, tool, month) DO UPDATE SET count = count + 1, last_at = excluded.last_at`).bind(user.id, b.tool, t.slice(0, 7), t).run();
      return json({ ok: true });
    }

    if (path === '/api/sync' || path.startsWith('/api/sync/')) {
      if (!consented) return error(403, 'consent_required', 'Please accept the current privacy notice on your account page.');
      if (!user.sync_enabled) return error(403, 'sync_off', 'Sync is turned off for this account.');
      if (path === '/api/sync' && method === 'GET') {
        const r = await env.DB.prepare('SELECT key, rev, updated_at, bytes FROM docs WHERE user_id = ?').bind(user.id).all();
        return json({ docs: r.results || [] });
      }
      const key = decodeURIComponent(path.slice('/api/sync/'.length));
      if (!isSyncKey(key)) return error(404, 'key', 'This data is not synced.');
      const row = await env.DB.prepare('SELECT rev, data FROM docs WHERE user_id = ? AND key = ?').bind(user.id, key).first();
      if (method === 'GET') return row ? json({ key, rev: row.rev, data: row.data }) : error(404, 'none', 'Nothing saved yet.');
      const b = await readJson(request, MAX_DOC_BYTES + 10_000);
      const cur = row ? row.rev : 0;
      if (Number(b.baseRev || 0) !== cur) return json({ error: 'conflict', rev: cur, data: row ? row.data : null }, 409);
      if (method === 'DELETE') {
        await env.DB.prepare('DELETE FROM docs WHERE user_id = ? AND key = ?').bind(user.id, key).run();
        return json({ ok: true, rev: 0 });
      }
      if (method === 'PUT') {
        if (typeof b.data !== 'string' || safeParse(b.data) === undefined) return error(400, 'data', 'Data must be a JSON string.');
        const bytes = new TextEncoder().encode(b.data).length;
        if (bytes > MAX_DOC_BYTES) return error(413, 'too_large', 'This item is too large to sync. Delete old studies or download a backup instead.');
        const total = await env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS b FROM docs WHERE user_id = ? AND key != ?').bind(user.id, key).first();
        if (total.b + bytes > MAX_USER_BYTES) return error(413, 'quota', 'Your synced data is over the 6 MB limit. Delete old studies first.');
        const res = await env.DB.prepare(`INSERT INTO docs (user_id, key, data, rev, updated_at, bytes) VALUES (?, ?, ?, 1, ?, ?)
          ON CONFLICT (user_id, key) DO UPDATE SET data = excluded.data, rev = docs.rev + 1, updated_at = excluded.updated_at, bytes = excluded.bytes
          WHERE docs.rev = ?`).bind(user.id, key, b.data, t, bytes, cur).run();
        if (!res.meta || res.meta.changes === 0) return json({ error: 'conflict', rev: cur, data: null }, 409);
        return json({ ok: true, rev: cur + 1 });
      }
      return error(405, 'method', 'Method not allowed.');
    }

    if (path === '/api/vault' || path === '/api/files' || path.startsWith('/api/files/')) {
      if (!consented) return error(403, 'consent_required', 'Please accept the current privacy notice on your account page.');
      return await files(request, env, user, path, method, now());
    }
    return error(404, 'not_found', 'Not found.');
  } catch (e) {
    if (e.status) return error(e.status, 'request', e.status === 413 ? 'Too large.' : 'Bad request.');
    return error(500, 'server', 'Something went wrong. Please try again.');
  }
}

function safeParse(s) { try { return JSON.parse(s); } catch { return undefined; } }

async function files(request, env, user, path, method, now) {
  const allowed = await filesAllowed(env, user, now);
  const lim = fileLimits(env);
  if (path === '/api/vault') {
    if (method === 'GET') {
      const v = await env.DB.prepare('SELECT salt, iterations, wrapped_key FROM vault WHERE user_id = ?').bind(user.id).first();
      return v ? json({ salt: v.salt, iterations: v.iterations, wrapped: v.wrapped_key }) : json({ vault: null });
    }
    if (method === 'PUT') {
      if (!allowed.ok) return error(403, 'not_allowed', allowed.reason);
      const b = await readJson(request, 2000);
      const b64 = /^[A-Za-z0-9_-]{16,200}$/;
      if (!b64.test(b.salt) || !b64.test(b.wrapped) || !(b.iterations >= 100_000 && b.iterations <= 5_000_000)) return error(400, 'vault', 'Bad vault record.');
      await env.DB.prepare(`INSERT INTO vault (user_id, salt, iterations, wrapped_key, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET salt = excluded.salt, iterations = excluded.iterations, wrapped_key = excluded.wrapped_key`)
        .bind(user.id, b.salt, b.iterations, b.wrapped, nowIso(now)).run();
      await log(env, user.id, 'vault_key_set');
      return json({ ok: true });
    }
    if (method === 'DELETE') { // delete every file and the vault key
      await deleteFiles(env, user.id);
      await env.DB.batch([env.DB.prepare('DELETE FROM files WHERE user_id = ?').bind(user.id), env.DB.prepare('DELETE FROM vault WHERE user_id = ?').bind(user.id)]);
      await log(env, user.id, 'vault_deleted');
      return json({ ok: true });
    }
    return error(405, 'method', 'Method not allowed.');
  }
  if (!env.FILES) return error(503, 'files_off', 'File storage is not switched on.');
  if (path === '/api/files' && method === 'GET') {
    const r = await env.DB.prepare('SELECT id, meta, bytes, created_at FROM files WHERE user_id = ? ORDER BY created_at DESC').bind(user.id).all();
    return json({ files: r.results || [] });
  }
  if (path === '/api/files' && method === 'POST') {
    if (!allowed.ok) return error(403, 'not_allowed', allowed.reason);
    const vault = await env.DB.prepare('SELECT 1 AS x FROM vault WHERE user_id = ?').bind(user.id).first();
    if (!vault) return error(400, 'no_vault', 'Set up your vault passphrase first.');
    const meta = request.headers.get('x-file-meta') || '';
    if (!/^[A-Za-z0-9_-]{20,1200}$/.test(meta)) return error(400, 'meta', 'Bad file details.');
    const size = Number(request.headers.get('content-length'));
    if (!Number.isFinite(size) || size <= 28) return error(411, 'length', 'File size is missing.');
    if (size > lim.maxFile) return error(413, 'too_large', `Files can be up to ${lim.maxFile / MB} MB.`);
    const [mine, all] = await Promise.all([
      env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS b FROM files WHERE user_id = ?').bind(user.id).first(),
      env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS b FROM files').first(),
    ]);
    if (mine.b + size > lim.quota) return error(413, 'quota', `Your vault is full (${lim.quota / MB} MB). Delete files you no longer need.`);
    if (all.b + size > lim.totalCap) return error(507, 'capacity', 'File storage is full for now. Please try again later.');
    const id = newId('f');
    const obj = await env.FILES.put(`u/${user.id}/${id}`, request.body, { httpMetadata: { contentType: 'application/octet-stream' } });
    await env.DB.prepare('INSERT INTO files (id, user_id, meta, bytes, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, meta, obj.size, nowIso(now)).run();
    return json({ ok: true, id, bytes: obj.size });
  }
  const id = path.slice('/api/files/'.length);
  if (!/^f_[A-Za-z0-9_-]{8,40}$/.test(id)) return error(404, 'not_found', 'Not found.');
  const row = await env.DB.prepare('SELECT id FROM files WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (!row) return error(404, 'not_found', 'Not found.');
  const key = `u/${user.id}/${id}`;
  if (method === 'GET') {
    const obj = await env.FILES.get(key);
    if (!obj) return error(404, 'not_found', 'Not found.');
    return new Response(obj.body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-length': String(obj.size) } });
  }
  if (method === 'DELETE') {
    await env.FILES.delete(key);
    await env.DB.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    return json({ ok: true });
  }
  return error(405, 'method', 'Method not allowed.');
}

/** Daily clean-up (cron): expired sessions, inactive accounts, year-old security logs. */
export async function dailyCleanup(env, now = new Date()) {
  if (!env.DB) return { skipped: true };
  const t = nowIso(now);
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(t).run();
  const cutoff = daysFrom(now, -INACTIVE_DAYS);
  const today = t.slice(0, 10);
  const stale = await env.DB.prepare(`SELECT id FROM users WHERE last_seen_at < ?
    AND NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.user_id = users.id AND e.exp >= ?) LIMIT 50`).bind(cutoff, today).all();
  for (const u of stale.results || []) await deleteUser(env, u.id, 'inactive_deleted', now);
  await env.DB.prepare('DELETE FROM security_log WHERE at < ?').bind(daysFrom(now, -366)).run();
  await consultCleanup(env, now);
  await ensureSlots(env, now, { force: true });
  return { deleted: (stale.results || []).length };
}
