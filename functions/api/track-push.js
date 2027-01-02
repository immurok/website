// Server-to-server only. The client sends index records, never SQL.
import { SCHEMA } from './track.js';

const LIMIT = 8 * 1024 * 1024;
const statuses = new Set(['pending', 'packed', 'hold', 'returned', 'cancelled', 'shipped']);
const reply = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

async function authorized(request, key) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const digest = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a, b] = await Promise.all([digest(key), digest(auth.slice(7))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const string = v => typeof v === 'string' && v.length <= 128 && !/[\x00-\x1f]/.test(v);
const date = v => string(v) && (!v || /^\d{4}-\d\d-\d\d$/.test(v));
function parcel(t) {
  return t && string(t.n) && t.n.trim() && date(t.d) &&
    ['', '4px'].includes(t.c ?? '') && string(t.a ?? '') && string(t.r ?? '');
}

function order(o) {
  return o && string(o.pbid) && /^(PBID[A-Z0-9]{3,24}|#\d+)$/.test(o.pbid) &&
    statuses.has(o.status) && date(o.ship_date) &&
    Array.isArray(o.names) && o.names.every(h => typeof h === 'string' && /^[a-f0-9]{16}$/.test(h)) &&
    Array.isArray(o.tracks) && o.tracks.every(t => parcel(t) &&
      Object.keys(t).every(k => ['n', 'd', 'a', 'r', 'c'].includes(k)));
}

function number(t) {
  return parcel(t) && string(t.num) && /^[A-Z0-9_]{6,40}$/.test(t.num) && string(t.shown);
}

// Bind JSON in chunks below D1's per-value limit. Only fixed column names
// from this module enter the statement. Both tables commit in one D1 batch.
function inserts(db, table, columns, rows, stamp) {
  const fields = columns.map(k => "coalesce(json_extract(value, '$." + k + "'), '')");
  const sql = 'INSERT OR REPLACE INTO ' + table + ' (' + columns.join(',') +
    ',synced_at) SELECT ' + fields.join(',') + ', ? FROM json_each(?)';
  const statements = [];
  let chunk = [], size = 0;
  function flush() {
    statements.push(db.prepare(sql).bind(stamp, '[' + chunk.join(',') + ']'));
    chunk = [];
    size = 0;
  }
  for (const row of rows) {
    const item = JSON.stringify(row);
    if (item.length > 200000) throw new RangeError();
    if (size + item.length > 200000) flush();
    chunk.push(item);
    size += item.length + 1;
  }
  if (chunk.length) flush();
  return statements;
}

export async function onRequestPost({ request, env }) {
  const db = env.CUSTOMS, key = env.TRACK_PUSH_KEY;
  if (!db || typeof key !== 'string' || key.length < 32) return reply(503, { error: 'Push disabled' });
  if (!await authorized(request, key)) return reply(401, { error: 'Unauthorized' });
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
    return reply(415, { error: 'Expected JSON' });
  if (Number(request.headers.get('Content-Length')) > LIMIT) return reply(413, { error: 'Too large' });
  let body;
  try {
    const raw = await request.arrayBuffer();
    if (raw.byteLength > LIMIT) return reply(413, { error: 'Too large' });
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch { return reply(400, { error: 'Invalid JSON' }); }

  const { mode = 'upsert', orders = [], numbers = [] } = body ?? {};
  if (!['upsert', 'replace'].includes(mode) || !Array.isArray(orders) || !Array.isArray(numbers) ||
      !(orders.length || numbers.length) || (mode === 'replace' && !(orders.length && numbers.length)) ||
      !orders.every(order) || !numbers.every(number) ||
      new Set(orders.map(o => o.pbid)).size !== orders.length ||
      new Set(numbers.map(t => t.num)).size !== numbers.length)
    return reply(400, { error: 'Invalid tracking index' });

  const stamp = new Date().toISOString();
  try {
    const batch = SCHEMA.map(sql => db.prepare(sql));
    if (mode === 'replace') {
      batch.push(db.prepare('DELETE FROM track_orders'), db.prepare('DELETE FROM track_numbers'));
    }
    batch.push(...inserts(db, 'track_orders', ['pbid', 'names', 'status', 'ship_date', 'tracks'], orders, stamp),
      ...inserts(db, 'track_numbers', ['num', 'shown', 'n', 'd', 'c', 'a', 'r'], numbers, stamp));
    await db.batch(batch);
  } catch (e) {
    if (e instanceof RangeError) return reply(413, { error: 'Record too large' });
    return reply(500, { error: 'Index update failed' });
  }
  return reply(200, { ok: true, orders: orders.length, numbers: numbers.length, synced_at: stamp });
}
