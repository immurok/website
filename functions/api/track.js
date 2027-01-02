// Parcel tracking lookup for backers and online store customers (/track/).
//
// POST /api/track   body: JSON { q, name? }
//   q = a tracking number ("LP001234567CN")            -> that one parcel
//   q = a PledgeBox ID ("PBID…") + name                -> every parcel of the order
//   q = an online store order number ("#1025") + name  -> every parcel of the order
//       name = first name, last name or full name on the order
//   q = digits alone ("1025")                          -> 400 asking for the #
//   -> 200 { ok: true, orders: [{ pledgebox_id, order, status, ship_date, parcels: [...] }] }
//        order: "#1025" or the PledgeBox ID for an order lookup, '' otherwise
//        parcel: { tracking_number, ship_date, status, status_text, country,
//                  last_mile_number,
//                  events: [{ time, location, text }], unavailable? }
//        last_mile_number: the delivering carrier's own number; '' when not
//        known (the page shows N/A). Neither API names that carrier.
//        pledgebox_id is '' for a tracking-number lookup.
//   -> 400 { ok: false, error, need? }   unusable q; need: 'name' when a PBID
//                                        came without one
//   -> 404 { ok: false, error }   unknown tracking number, or no order with
//                                 that PBID and name (same answer for a wrong
//                                 PBID and a wrong name)
//   -> 413 body too large, 415 not JSON, 429 rate limited, 503 not configured
//
// Two hops, neither of which the browser could make itself:
//   1. D1 (binding CUSTOMS), pushed from the private shipping database by
//      shipping/sync_track_index.py:
//        track_orders   order -> its live tracking numbers, plus HMACs of the
//                       name parts that unlock it (no plain names)
//        track_numbers  every number a backer may hold (forwarder number,
//                       last-mile number, replaced numbers) -> the forwarder
//                       number to ask about (n) and the parcel's last-mile
//                       number (a). A number that is not in this table is
//                       still looked up: it is sent to the carrier as typed
//                       (4PX when it starts with 4PX, otherwise the
//                       forwarder). Until 2026-12-11 the table was an
//                       allowlist and such a number got a 404 unasked; the
//                       per-IP rate limit is what bounds the open lookup.
//      The forwarder's gettrack stopped knowing its own OC/SC numbers for
//      orders created from 2026-11-23 on, while the last-mile number still
//      answers; a few last-mile numbers were changed outside the forwarder
//      and only the OC number answers. So a forwarder parcel is asked by its
//      last-mile number first and by n when that comes back empty.
//      The forwarder also swaps last-mile numbers on its own side and often
//      forgets the first one (WNBAA… -> a USPS number), so neither answers.
//      Its customer reference (r) survives the swap: it is asked second, and
//      the answer carries the new last-mile number.
//   2. The carrier's API returns the events for one tracking number. Most
//      parcels went through the forwarder (rtb56 TOMS, method gettrack; plain
//      HTTP). Parcels fulfilled from the 4PX warehouse are marked c = '4px'
//      in D1 and go to the 4PX open platform (tr.order.tracking.get, signed
//      with the app secret). Both need credentials, so they are called from
//      here and never from the page.
//
// The recipient's name (signatory_name) and the proof-of-delivery link are
// dropped from the answer.
//
// Env:
//   CUSTOMS          D1 database binding (required)
//   JHY_APP_TOKEN    forwarder API account (required, Pages secret)
//   JHY_APP_KEY      forwarder API password (required, Pages secret)
//   TRACK_EMAIL_KEY  HMAC key for the name parts (required for PBID lookups;
//                    must equal the key sync_track_index.py used). The name
//                    is historical: it keyed an email lookup before.
//   JHY_API_URL      override the forwarder endpoint (optional)
//   FPX_APP_KEY      4PX open platform AppKey (optional, Pages secret)
//   FPX_APP_SECRET   4PX open platform AppSecret (optional, Pages secret).
//                    Without both, 4PX parcels still show as shipped with
//                    their number, but without events.
//   FPX_API_URL      override the 4PX endpoint (optional)
//   LIKE_SALT        salt for hashing the client IP (shared with like.js)
//
// Neither the rate limit nor the cache uses KV: the free plan allows 1,000 KV
// writes a day, and a lookup used to cost two. The per-IP rate limit is one
// row in D1 (table track_rl); forwarder answers are kept in the Cache API
// (per data centre, no quota). Both fail open: a lookup is never refused
// because the counter or the cache is unavailable.

import rules from '../../js/customs-rules.js';

const API_URL = 'http://szjhy.rtb56.com/webservice/PublicService.asmx/ServiceInterfaceUTF8';
const FPX_API_URL = 'https://open.4px.com/router/api/service';
const FPX_METHOD = 'tr.order.tracking.get';
const FPX_VERSION = '1.0.0';
const MAX_BODY = 1024;
const RATE_LIMIT = 20;      // lookups per IP per 10 minutes
const RATE_WINDOW = 600000; // ms
const CACHE_TTL = 1800;     // seconds a forwarder answer is reused
const UPSTREAM_TIMEOUT = 8000;
const MAX_PARCELS = 8;      // parcels per lookup (up to two forwarder calls each)

const MAX_NAME = 100;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS track_orders (
  pbid       TEXT PRIMARY KEY,
  names      TEXT NOT NULL DEFAULT '[]',
  status     TEXT NOT NULL DEFAULT 'pending',
  ship_date  TEXT NOT NULL DEFAULT '',
  tracks     TEXT NOT NULL DEFAULT '[]',
  synced_at  TEXT NOT NULL DEFAULT ''
)`,
  `CREATE TABLE IF NOT EXISTS track_numbers (
  num        TEXT PRIMARY KEY,
  shown      TEXT NOT NULL DEFAULT '',
  n          TEXT NOT NULL DEFAULT '',
  d          TEXT NOT NULL DEFAULT '',
  synced_at  TEXT NOT NULL DEFAULT '',
  c          TEXT NOT NULL DEFAULT '',
  a          TEXT NOT NULL DEFAULT '',
  r          TEXT NOT NULL DEFAULT ''
)`,
  // c = carrier to ask about n: '' the forwarder, '4px' the 4PX warehouse.
  // a = the parcel's last-mile number, asked of the forwarder before n; empty
  // for 4PX parcels and for parcels without one.
  // r = our reference for the parcel at the forwarder, asked between a and n;
  // empty when it does not single out one parcel. It names the order, so it
  // is never part of an answer. A table created before a column existed gets
  // it from the sync script; until then that number is simply not asked.
  // One row per client: k = hashed IP, win = the 10-minute window the count
  // belongs to. A row from an older window is reset in place.
  `CREATE TABLE IF NOT EXISTS track_rl (
  k     TEXT PRIMARY KEY,
  win   INTEGER NOT NULL,
  hits  INTEGER NOT NULL
)`,
];

// Forwarder status codes seen on live parcels (2026-11-18 sample: only ND and
// CC; NT is the one in the API document). track_status_name is Chinese and
// track_status_enname comes back null, so the English label is ours. An
// unknown code gets no label and the page shows the latest event alone.
const STATUS_EN = { ND: 'In transit', NT: 'In transit', CC: 'Delivered' };

const ADD_HASH = 'If this is your order number from our online store, put # in front of it, like #1025.';
const NO_NUMBER = 'We could not find that tracking number. Check it, or look up with your order number or PledgeBox ID and your name instead. ' + ADD_HASH;
const NO_ORDER = 'We could not find an order with that number and name. Use the name on your shipping address.';
const BAD_INPUT = 'Enter your tracking number, your order number (like #1025) or your PledgeBox ID (it starts with PBID).';
const NEED_NAME = 'Enter your first name, last name or full name to look up an order.';

// Online store (Shopify) orders are looked up as "#1025" plus a name. The
// sync script stores them in track_orders under that same key ("#1025"),
// which can never collide with a PledgeBox ID. Without the # a short run of
// digits is far more likely an order number than a tracking number, so it
// gets a hint instead of a lookup.
export function shopOrderKey(q) {
  const m = /^#\s*0*(\d{3,7})$/.exec(String(q || '').trim());
  return m ? '#' + m[1] : '';
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(s) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

// Tracking numbers are compared without case, spaces or hyphens.
export function normalizeNumber(s) {
  return String(s || '').toUpperCase().replace(/[\s-]+/g, '');
}

// A name as comparable parts: accents folded, lower case, split on anything
// that is not a letter or a digit. Same steps as name_tokens() in
// shipping/sync_track_index.py.
export function nameTokens(s) {
  return String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// HMAC-SHA256(key, "name:" + part), first 16 hex digits. Same as name_hmac()
// in the sync script.
export async function nameHmac(key, part) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('name:' + part))).slice(0, 16);
}

// Does what the visitor typed unlock an order? `stored` holds the HMAC of
// every part of the names on the order, of each whole name run together, and
// (for names written without spaces, e.g. 山田太郎) of each leading and
// trailing piece. Typed parts must all be on the order, or run together they
// must be one stored entry. One Latin letter is not enough.
export async function nameMatches(key, stored, typed) {
  const parts = nameTokens(typed).slice(0, 8);
  const joined = parts.join('');
  if (!joined || (joined.length < 2 && !/[\u2E80-\uFFFF]/.test(joined))) return false;
  const have = new Set(stored);
  if (have.has(await nameHmac(key, joined))) return true;
  for (const p of parts) {
    if (!have.has(await nameHmac(key, p))) return false;
  }
  return true;
}

// What the page needs from one gettrack answer, newest event first.
export function shapeParcel(d) {
  const events = (Array.isArray(d.details) ? d.details : []).map((e) => ({
    time: String(e.track_occur_date || ''),
    location: String(e.track_location || '').trim(),
    text: String(e.track_description_en || e.track_description || '').trim(),
  })).filter((e) => e.text || e.time);
  events.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  const country = String(d.destination_country || '');
  // channel_hawbcode is the number after a hand-over; mostly empty, and then
  // the service provider's number is the one the last mile uses.
  const lastMile = String(d.channel_hawbcode || d.server_hawbcode || '').trim();
  return {
    status: String(d.track_status || ''),
    status_text: STATUS_EN[d.track_status] || String(d.track_status_enname || '').trim(),
    country,
    last_mile_number: lastMile,
    events,
  };
}

// MD5 as lower-case hex. The 4PX signature is an MD5, and WebCrypto in Node
// (the tests) has no MD5, so it is done here.
export function md5(str) {
  const bytes = new TextEncoder().encode(str);
  const n = bytes.length;
  const words = new Uint32Array((((n + 8) >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[n >> 2] |= 0x80 << ((n % 4) * 8);
  words[words.length - 2] = (n * 8) >>> 0;
  words[words.length - 1] = Math.floor(n / 0x20000000);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < words.length; o += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const x = (a + f + K[i] + words[o + g]) >>> 0;
      const r = S[(i >> 4) * 4 + (i % 4)];
      a = d; d = c; c = b;
      b = (b + ((x << r) | (x >>> (32 - r)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
}

// 4PX request signature: the signed parameters sorted by name and written as
// name+value with nothing between them, then the body, then the app secret;
// MD5 of that, lower case. access_token and language are not signed.
export function fpxSign(params, body, secret) {
  return md5(Object.keys(params).sort().map((k) => k + params[k]).join('') + body + secret);
}

// What the page needs from one 4PX tracking answer, newest event first. 4PX
// has no overall status field, so it is read from the event codes: FPX_S_OK*
// is delivered, a lone "information received" means it has not moved yet.
// status uses the forwarder's codes (CC delivered, ND in transit) because
// that is what the page styles.
export function shapeParcel4px(d) {
  const list = Array.isArray(d && d.trackingList) ? d.trackingList : [];
  const events = list.map((e) => ({
    time: String(e.occurDatetime || ''),
    // 4PX pads missing parts with commas: "Shatian Town,,," or just ",,,".
    location: String(e.occurLocation || '').split(',').map((x) => x.trim()).filter(Boolean).join(', '),
    text: String(e.trackingContent || '').trim(),
    code: String(e.businessLinkCode || ''),
  })).filter((e) => e.text || e.time);
  events.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  const delivered = events.some((e) => /^FPX_S_OK/.test(e.code));
  const moving = events.some((e) => e.code && e.code !== 'FPX_L_RPIF');
  const country = String((d && d.destinationCountry) || '');
  // serverNum repeats the 4PX number until a last-mile carrier has its own.
  const own = normalizeNumber(d && d.deliveryOrderNo);
  const serverNum = String((d && d.serverNum) || '').trim();
  const lastMile = serverNum && normalizeNumber(serverNum) !== own ? serverNum : '';
  return {
    status: delivered ? 'CC' : events.length ? 'ND' : '',
    status_text: delivered ? 'Delivered' : moving ? 'In transit' : events.length ? 'Label created' : '',
    country,
    last_mile_number: lastMile,
    events: events.map(({ time, location, text }) => ({ time, location, text })),
  };
}

// Asks 4PX about one number. Returns the shaped parcel, or null.
async function fetch4px(env, number) {
  if (!env.FPX_APP_KEY || !env.FPX_APP_SECRET) return null;
  const body = JSON.stringify({ deliveryOrderNo: number });
  const signed = { app_key: env.FPX_APP_KEY, format: 'json', method: FPX_METHOD, timestamp: String(Date.now()), v: FPX_VERSION };
  const qs = new URLSearchParams({ ...signed, sign: fpxSign(signed, body, env.FPX_APP_SECRET), language: 'en' });
  let ans;
  try {
    const res = await fetch((env.FPX_API_URL || FPX_API_URL) + '?' + qs.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
    });
    if (!res.ok) { console.log(`track: 4PX HTTP ${res.status} for ${number}`); return null; }
    ans = await res.json();
  } catch (e) {
    console.log(`track: 4PX unreachable for ${number}: ${e && e.message}`);
    return null;
  }
  if (!ans || String(ans.result) !== '1' || !ans.data) {
    console.log(`track: no 4PX data for ${number}: ${ans && (ans.msg || JSON.stringify(ans.errors || ''))}`);
    return null;
  }
  return shapeParcel4px(ans.data);
}

// One tracking number -> shaped parcel, or null when the carrier has nothing
// or cannot be reached. Good answers are cached; failures are not.
// With isRef, number is our own reference and the answer must be for exactly
// that reference.
async function fetchTrack(env, number, carrier, isRef = false) {
  const cache = edgeCache();
  // Never served to a browser: .invalid cannot be requested from outside.
  // v3: answers cached in an older shape are not reused.
  const cacheKey = 'https://track-cache.invalid/v3/' + (isRef ? 'ref/' : carrier ? carrier + '/' : '') + encodeURIComponent(number);
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return await hit.json();
    } catch { /* refetch */ }
  }
  const parcel = carrier === '4px' ? await fetch4px(env, number) : await fetchForwarder(env, number, isRef);
  if (parcel && cache) {
    try {
      await cache.put(cacheKey, new Response(JSON.stringify(parcel), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CACHE_TTL}` },
      }));
    } catch (e) { console.log(`track: cache put failed for ${number}: ${e && e.message}`); }
  }
  return parcel;
}

// Asks the forwarder about one number. Returns the shaped parcel, or null.
async function fetchForwarder(env, number, isRef) {
  let body;
  try {
    const res = await fetch(env.JHY_API_URL || API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        appToken: env.JHY_APP_TOKEN,
        appKey: env.JHY_APP_KEY,
        serviceMethod: 'gettrack',
        paramsJson: JSON.stringify({ tracking_number: number }),
      }).toString(),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
    });
    if (!res.ok) { console.log(`track: forwarder HTTP ${res.status} for ${number}`); return null; }
    body = await res.json();
  } catch (e) {
    console.log(`track: forwarder unreachable for ${number}: ${e && e.message}`);
    return null;
  }
  const d = body && Number(body.success) === 1 && Array.isArray(body.data) ? body.data[0] : null;
  if (!d) { console.log(`track: no data for ${number}: ${body && (body.enmessage || body.cnmessage)}`); return null; }
  if (isRef && String(d.shipper_hawbcode || '').trim().toUpperCase() !== number.toUpperCase()) {
    console.log(`track: asked for ${number}, got ${d.shipper_hawbcode}`);
    return null;
  }
  return shapeParcel(d);
}

function edgeCache() {
  return typeof caches !== 'undefined' && caches.default ? caches.default : null;
}

// Counts this lookup against the caller's IP and says whether it is over the
// limit. One atomic upsert; a D1 failure lets the lookup through.
async function rateLimited(env, request) {
  try {
    const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    const k = (await sha256Hex((env.LIKE_SALT || 'immurok-like-v1') + ':trk:' + ip)).slice(0, 16);
    const win = Math.floor(Date.now() / RATE_WINDOW);
    const row = ((await env.CUSTOMS.prepare(
      `INSERT INTO track_rl (k, win, hits) VALUES (?, ?, 1)
       ON CONFLICT(k) DO UPDATE SET
         hits = CASE WHEN win = excluded.win THEN hits + 1 ELSE 1 END,
         win = excluded.win
       RETURNING hits`).bind(k, win).all()).results || [])[0];
    const hits = row ? Number(row.hits) : 0;
    // A client's first lookup in a window also sweeps out long-idle rows.
    if (hits === 1) await env.CUSTOMS.prepare('DELETE FROM track_rl WHERE win < ?').bind(win - 1).run();
    return hits > RATE_LIMIT;
  } catch (e) {
    console.log(`track: rate limit unavailable: ${e && e.message}`);
    return false;
  }
}

function parseList(s) {
  try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

function parseTracks(s) {
  return parseList(s).filter((t) => t && typeof t.n === 'string' && t.n);
}

// A forwarder parcel is asked by its last-mile number (alt) first, then by
// our reference (ref), then by the forwarder number n; see the note at the top.
async function parcel(env, shown, n, d, carrier, alt, ref) {
  const base = { tracking_number: shown, ship_date: d || '' };
  const fpx = carrier === '4px';
  let p = null;
  if (!fpx && alt && alt !== n) p = await fetchTrack(env, alt, '');
  if (!p && !fpx && ref) p = await fetchTrack(env, ref, '', true);
  if (!p) p = await fetchTrack(env, n, fpx ? '4px' : '');
  return p ? { ...base, ...p } : { ...base, unavailable: true, status: '', status_text: '', country: '', last_mile_number: '', events: [] };
}

export async function onRequestPost({ request, env }) {
  if (!env.CUSTOMS || !env.JHY_APP_TOKEN || !env.JHY_APP_KEY) {
    return json({ ok: false, error: 'Tracking is not available right now. Please try again later.' }, 503);
  }

  const type = request.headers.get('Content-Type') || '';
  if (!type.includes('application/json')) return json({ ok: false, error: 'expected JSON' }, 415);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'too large' }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad JSON' }, 400); }
  const q = input && typeof input.q === 'string' ? input.q.trim() : '';
  const name = input && typeof input.name === 'string' ? input.name.trim() : '';
  if (!q) return json({ ok: false, error: BAD_INPUT }, 400);

  const shop = shopOrderKey(q);
  const pbid = shop || rules.normalizePledgeboxId(q);
  const byOrder = Boolean(shop) || rules.validPledgeboxId(pbid);
  const num = normalizeNumber(q);
  if (byOrder) {
    if (!name) return json({ ok: false, error: NEED_NAME, need: 'name' }, 400);
    if (name.length > MAX_NAME) return json({ ok: false, error: NO_ORDER }, 404);
    if (!env.TRACK_EMAIL_KEY) {
      return json({ ok: false, error: 'Order lookup is not available right now. Use your tracking number instead.' }, 503);
    }
  } else if (/^#?\d{1,5}$/.test(num)) {
    return json({ ok: false, error: ADD_HASH }, 400);
  } else if (!/^[A-Z0-9]{6,40}$/.test(num) || /^PBID/.test(num)) {
    return json({ ok: false, error: BAD_INPUT }, 400);
  }

  await env.CUSTOMS.batch(SCHEMA.map((sql) => env.CUSTOMS.prepare(sql)));

  if (await rateLimited(env, request)) {
    return json({ ok: false, error: 'Too many lookups. Try again in a few minutes.' }, 429);
  }

  if (!byOrder) {
    const hit = ((await env.CUSTOMS.prepare('SELECT * FROM track_numbers WHERE num = ?').bind(num).all()).results || [])[0];
    if (!hit) {
      // Not one we synced: ask the carrier directly. Nothing found is a 404.
      const direct = await fetchTrack(env, num, /^4PX/.test(num) ? '4px' : '');
      if (!direct) return json({ ok: false, error: NO_NUMBER }, 404);
      const p = { tracking_number: num, ship_date: '', ...direct };
      return json({ ok: true, orders: [{ pledgebox_id: '', order: '', status: 'shipped', ship_date: '', parcels: [p] }] });
    }
    const p = await parcel(env, hit.shown || num, hit.n, hit.d, hit.c, hit.a, hit.r);
    return json({ ok: true, orders: [{ pledgebox_id: '', order: '', status: 'shipped', ship_date: hit.d || '', parcels: [p] }] });
  }

  const row = ((await env.CUSTOMS.prepare('SELECT pbid, names, status, ship_date, tracks FROM track_orders WHERE pbid = ?')
    .bind(pbid).all()).results || [])[0];
  const stored = row ? parseList(row.names).filter((h) => typeof h === 'string') : [];
  // Checked even when the PBID is unknown, so both misses cost the same.
  const allowed = await nameMatches(env.TRACK_EMAIL_KEY, stored, name);
  if (!row || !allowed) return json({ ok: false, error: NO_ORDER }, 404);

  const tracks = parseTracks(row.tracks).slice(0, MAX_PARCELS);
  const parcels = await Promise.all(tracks.map((t) => parcel(env, t.n, t.n, t.d, t.c, t.a, t.r)));
  // order: what the page shows as the heading (#1025 or the PledgeBox ID).
  return json({ ok: true, orders: [{ pledgebox_id: shop ? '' : row.pbid, order: row.pbid, status: row.status,
    ship_date: row.ship_date, parcels }] });
}
