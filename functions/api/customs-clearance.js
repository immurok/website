// Customs clearance data from Kickstarter backers (/customs-clearance-data/).
//
// POST /api/customs-clearance   body: JSON
//   { country, pledgebox_id, email, full_name, phone?, name_confirmed?, id_type?, id_number }
//   (South Korea only: phone is required and stored; name_confirmed: true is
//   required and not stored)
//   -> 200 { ok: true, id }
//   -> 400 { ok: false, errors: { field: message } }   (rules: js/customs-rules.js)
//   -> 413 body too large, 415 not JSON, 429 rate limited, 503 no database
//
// Storage: D1 binding CUSTOMS, table customs_submissions (created on first
// use). Every submission is a new row; a backer who resubmits gets a second
// row and the export keeps the newest one per PledgeBox ID. Nothing is ever
// overwritten, so a mistyped PBID cannot clobber someone else's record.
//
// Download: GET /api/customs-clearance-export (functions/api/customs-clearance-export.js).
//
// Env:
//   CUSTOMS     D1 database binding (required)
//   LIKES       KV binding (optional), used for the per-IP rate limit under cc_rl:
//   LIKE_SALT   salt for hashing the client IP (shared with like.js)

import rules from '../../js/customs-rules.js';

const MAX_BODY = 8 * 1024;
const RATE_LIMIT = 8; // per IP per 10 minutes

export const SCHEMA = `CREATE TABLE IF NOT EXISTS customs_submissions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at   TEXT    NOT NULL,
  country      TEXT    NOT NULL,
  pledgebox_id TEXT    NOT NULL,
  email        TEXT    NOT NULL,
  full_name    TEXT    NOT NULL,
  id_type      TEXT    NOT NULL,
  id_number    TEXT    NOT NULL,
  cf_country   TEXT    NOT NULL DEFAULT '',
  ip_hash      TEXT    NOT NULL DEFAULT '',
  phone        TEXT    NOT NULL DEFAULT ''
)`;
export const INDEX = 'CREATE INDEX IF NOT EXISTS customs_pbid ON customs_submissions (pledgebox_id, id)';

export async function ensureSchema(db) {
  await db.batch([db.prepare(SCHEMA), db.prepare(INDEX)]);
  // Tables created before the phone column existed get it added here.
  const { results } = await db.prepare('PRAGMA table_info(customs_submissions)').all();
  if (!(results || []).some((c) => c.name === 'phone')) {
    try {
      await db.prepare("ALTER TABLE customs_submissions ADD COLUMN phone TEXT NOT NULL DEFAULT ''").run();
    } catch (e) {
      // Two requests can race to add it; the loser's error is harmless.
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  if (!env.CUSTOMS) return json({ ok: false, error: 'storage unavailable' }, 503);

  const type = request.headers.get('Content-Type') || '';
  if (!type.includes('application/json')) return json({ ok: false, error: 'expected JSON' }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'too large' }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad JSON' }, 400); }
  if (!input || typeof input !== 'object') return json({ ok: false, error: 'bad JSON' }, 400);

  const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  const ipHash = (await sha256Hex((env.LIKE_SALT || 'immurok-like-v1') + ':cc:' + ip)).slice(0, 16);

  if (env.LIKES) {
    // Fails open: a KV outage or an exhausted daily KV quota must not stop a
    // backer from submitting the form.
    let hits = 0;
    const key = `cc_rl:${ipHash}:${Math.floor(Date.now() / 600000)}`;
    try { hits = parseInt((await env.LIKES.get(key)) || '0', 10); } catch { /* count as 0 */ }
    if (hits >= RATE_LIMIT) return json({ ok: false, error: 'Too many submissions. Try again in a few minutes.' }, 429);
    try { await env.LIKES.put(key, String(hits + 1), { expirationTtl: 1200 }); }
    catch (e) { console.log(`customs: rate limit write failed: ${e && e.message}`); }
  }

  const r = rules.validate(input);
  if (!r.ok) return json({ ok: false, errors: r.errors }, 400);
  const v = r.value;

  await ensureSchema(env.CUSTOMS);
  const res = await env.CUSTOMS.prepare(
    `INSERT INTO customs_submissions
       (created_at, country, pledgebox_id, email, full_name, phone, id_type, id_number, cf_country, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    new Date().toISOString(), v.country, v.pledgebox_id, v.email, v.full_name, v.phone,
    v.id_type, v.id_number, (request.cf && request.cf.country) || '', ipHash
  ).run();

  return json({ ok: true, id: res.meta && res.meta.last_row_id });
}
