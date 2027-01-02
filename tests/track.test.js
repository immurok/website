// Tests for functions/api/track.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// Minimal D1 stand-in over node:sqlite.
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { db.prepare(sql).run(...args); return { meta: {} }; },
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    exec: () => db.exec(sql),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => list.forEach((s) => s.exec()), raw: db };
}

// Cache API stand-in (caches.default): bodies kept as text, keyed by URL.
function fakeCache() {
  const m = new Map();
  return {
    match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined),
    put: async (k, res) => { m.set(k, await res.text()); },
    map: m,
  };
}

const KEY = 'test-hmac-key';
// Same construction as name_hmac() in shipping/sync_track_index.py.
const hmac = (part) => crypto.createHmac('sha256', KEY).update('name:' + part).digest('hex').slice(0, 16);
const names = (...parts) => JSON.stringify(parts.map(hmac));

let api;
test.before(async () => { api = await import('../functions/api/track.js'); });

// The forwarder, stubbed: answers per tracking number, records every call.
let calls;
const realFetch = globalThis.fetch;
function stubForwarder(answers) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const form = new URLSearchParams(init.body);
    const number = JSON.parse(form.get('paramsJson')).tracking_number;
    calls.push({ url, method: init.method, form, number });
    const a = answers[number];
    if (a === 'down') throw new Error('connect ETIMEDOUT');
    if (a === 'http500') return new Response('oops', { status: 500 });
    if (!a) return Response.json({ success: 0, cnmessage: '没有找到', enmessage: 'not found' });
    return Response.json({ success: 1, enmessage: 'Get Track successfully', data: [a] });
  };
}
test.afterEach(() => { globalThis.fetch = realFetch; delete globalThis.caches; });

const TRACK_A = {
  server_hawbcode: 'YWE0001', destination_country: 'US', track_status: 'NT', track_status_name: '转运中', track_status_enname: 'In transit',
  signatory_name: 'ALEX H', pod_url: 'http://example.com/pod.jpg',
  details: [
    { track_occur_date: '2026-10-30 10:00:00', track_location: '', track_description: '已收到', track_description_en: 'Shipment information received' },
    { track_occur_date: '2026-11-03 08:30:00', track_location: 'Los Angeles', track_description: '到达', track_description_en: 'Arrived at facility' },
  ],
};

async function setup() {
  const env = { CUSTOMS: fakeD1(), JHY_APP_TOKEN: 'tok', JHY_APP_KEY: 'key', TRACK_EMAIL_KEY: KEY };
  api.SCHEMA.forEach((sql) => env.CUSTOMS.raw.exec(sql));
  const ord = env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)');
  // What the sync script stores: every name part, each whole name run together.
  ord.run('PBID0001', names('alex', 'muller', 'hart', 'alexmullerhart'), 'shipped', '2026-10-30',
    JSON.stringify([{ n: 'YWE0001', d: '2026-10-30' }]));
  ord.run('PBID0002', names('alex', 'hart', 'alexhart'), 'pending', '', '[]');
  ord.run('PBID0003', names('山田太郎', '山', '山田', '山田太', '田太郎', '太郎', '郎'), 'shipped', '2026-11-16',
    JSON.stringify([{ n: 'OC0003', d: '2026-11-16' }, { n: 'OC0003B', d: '2026-11-18' }]));
  const num = env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d) VALUES (?, ?, ?, ?)');
  num.run('YWE0001', 'YWE0001', 'YWE0001', '2026-10-30');
  num.run('LP001234567CN', 'LP001234567CN', 'YWE0001', '2026-10-30');   // last-mile number
  num.run('OLD0001', 'YWE0001', 'YWE0001', '2026-10-30');               // replaced number
  num.run('OC0003', 'OC0003', 'OC0003', '2026-11-16');
  return env;
}

function post(body, headers = {}) {
  return new Request('https://immurok.com/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const ask = (env, q, name) => api.onRequestPost({ request: post(name === undefined ? { q } : { q, name }), env });

test('name parts: accents fold, case and punctuation go, HMAC matches the sync script', async () => {
  assert.deepEqual(api.nameTokens('  Alex MÜLLER-Hart '), ['alex', 'muller', 'hart']);
  assert.deepEqual(api.nameTokens('Jack M. Maher'), ['jack', 'm', 'maher']);
  assert.deepEqual(api.nameTokens('山田 太郎'), ['山田', '太郎']);
  assert.equal(await api.nameHmac(KEY, 'alex'), hmac('alex'));
  // Pinned against shipping/sync_track_index.py name_hmac('test-hmac-key', 'lutz').
  assert.equal(await api.nameHmac(KEY, 'lutz'), '69280cffe6d889f6');
  assert.equal(api.normalizeNumber(' lp0012-34567 cn '), 'LP001234567CN');
});

test('tracking number lookup returns that parcel alone, events newest first, no personal data, no PBID', async () => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  const res = await ask(env, ' ywe0001 ');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.orders.length, 1);
  assert.equal(body.orders[0].pledgebox_id, '');
  assert.deepEqual(body.orders[0].parcels, [{
    tracking_number: 'YWE0001', ship_date: '2026-10-30', status: 'NT', status_text: 'In transit', country: 'US', last_mile_number: 'YWE0001',
    events: [
      { time: '2026-11-03 08:30:00', location: 'Los Angeles', text: 'Arrived at facility' },
      { time: '2026-10-30 10:00:00', location: '', text: 'Shipment information received' },
    ],
  }]);
  const text = JSON.stringify(body);
  assert.ok(!text.includes('ALEX H') && !text.includes('pod') && !text.includes('PBID'));

  // The forwarder was called the way its API document says.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].url, /ServiceInterfaceUTF8$/);
  assert.equal(calls[0].form.get('appToken'), 'tok');
  assert.equal(calls[0].form.get('appKey'), 'key');
  assert.equal(calls[0].form.get('serviceMethod'), 'gettrack');
});

test('last-mile and replaced numbers resolve to the forwarder number', async () => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  const lastMile = await (await ask(env, 'LP001234567CN')).json();
  assert.equal(lastMile.orders[0].parcels[0].tracking_number, 'LP001234567CN');
  assert.equal(lastMile.orders[0].parcels[0].events.length, 2);
  const old = await (await ask(env, 'old-0001')).json();
  assert.equal(old.orders[0].parcels[0].tracking_number, 'YWE0001');
  assert.deepEqual(calls.map((c) => c.number), ['YWE0001', 'YWE0001']);
});

// The allowlist was switched off on 2026-12-11: a number that was never
// synced is sent to the carrier as typed.
test('a number that is not in the index is looked up at the forwarder directly', async () => {
  const env = await setup();
  stubForwarder({ ZZ99999999: TRACK_A });
  const res = await ask(env, 'zz-9999 9999');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.orders[0].pledgebox_id, '');
  assert.equal(body.orders[0].parcels[0].tracking_number, 'ZZ99999999');
  assert.equal(body.orders[0].parcels[0].events.length, 2);
  assert.equal(JSON.stringify(body).includes('ALEX H'), false);
  assert.deepEqual(calls.map((c) => c.number), ['ZZ99999999']);
});

test('a number no carrier knows is a 404', async () => {
  const env = await setup();
  stubForwarder({});
  const res = await ask(env, 'ZZ00000000');
  assert.equal(res.status, 404);
  assert.equal(calls.length, 1);
});

test('PBID with first name, last name or full name returns the order', async () => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  for (const name of ['Alex', 'HART', 'Müller', 'alex hart', 'Hart, Alex', 'Alex Muller-Hart', 'alexmullerhart']) {
    const res = await ask(env, ' pbid 0001 ', name);
    assert.equal(res.status, 200, name);
    const o = (await res.json()).orders[0];
    assert.equal(o.pledgebox_id, 'PBID0001');
    assert.equal(o.parcels[0].tracking_number, 'YWE0001');
  }
  // Names written without spaces: family name, given name, or both.
  stubForwarder({ OC0003: TRACK_A, OC0003B: TRACK_A });
  for (const name of ['山田', '太郎', '山田太郎', '山田 太郎', '山']) {
    assert.equal((await ask(env, 'PBID0003', name)).status, 200, name);
  }
});

test('PBID with a wrong or too-short name gets the same 404 as an unknown PBID', async () => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  const unknown = await ask(env, 'PBID9999', 'Alex');
  assert.equal(unknown.status, 404);
  const want = await unknown.json();
  for (const name of ['Sam', 'Alex Smith', 'a', 'al', '...', '太郎', 'x'.repeat(101)]) {
    const res = await ask(env, 'PBID0001', name);
    assert.equal(res.status, 404, name);
    assert.deepEqual(await res.json(), want);
  }
  assert.equal(calls.length, 0);
});

test('PBID without a name asks for one', async () => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  for (const name of [undefined, '', '   ']) {
    const res = await ask(env, 'PBID0001', name);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).need, 'name');
  }
  assert.equal(calls.length, 0);
});

test('an unshipped order makes no forwarder call', async () => {
  const env = await setup();
  stubForwarder({});
  const body = await (await ask(env, 'PBID0002', 'Hart')).json();
  assert.deepEqual(body.orders.map((o) => [o.pledgebox_id, o.status, o.parcels.length]), [['PBID0002', 'pending', 0]]);
  assert.equal(calls.length, 0);
});

test('an order with two parcels returns both; a parcel the forwarder cannot answer is marked unavailable', async () => {
  const env = await setup();
  stubForwarder({ OC0003: { ...TRACK_A, server_hawbcode: 'OC0003' }, OC0003B: 'down' });
  const body = await (await ask(env, 'PBID0003', '山田')).json();
  const [a, b] = body.orders[0].parcels;
  assert.equal(a.events.length, 2);
  assert.deepEqual(b, { tracking_number: 'OC0003B', ship_date: '2026-11-18', unavailable: true, status: '', status_text: '', country: '', last_mile_number: '', events: [] });

  stubForwarder({ OC0003: 'http500' });
  const again = await (await ask(env, 'PBID0003', '山田')).json();
  assert.deepEqual(again.orders[0].parcels.map((p) => !!p.unavailable), [true, true]);
});

test('status label: known codes are named in English, unknown ones are left blank', () => {
  assert.equal(api.shapeParcel({ track_status: 'CC', track_status_name: '派送妥投', track_status_enname: null }).status_text, 'Delivered');
  assert.equal(api.shapeParcel({ track_status: 'ND', track_status_name: '运输中' }).status_text, 'In transit');
  assert.equal(api.shapeParcel({ track_status: 'ZZ', track_status_name: '未知' }).status_text, '');
  assert.deepEqual(api.shapeParcel({ track_status: 'ND', details: null }).events, []);
});

test('bad input, bad bodies and missing configuration', async () => {
  const env = await setup();
  stubForwarder({});
  for (const q of ['', '   ', '12345', 'PBID', 'alex@example.com', 'no/id', 'x'.repeat(41)]) assert.equal((await ask(env, q)).status, 400, q);
  assert.equal((await api.onRequestPost({ request: post({ q: 5 }), env })).status, 400);
  assert.equal((await api.onRequestPost({ request: post('{'), env })).status, 400);
  assert.equal((await api.onRequestPost({ request: post('x'.repeat(2000)), env })).status, 413);
  assert.equal((await api.onRequestPost({ request: post({ q: 'YWE0001' }, { 'Content-Type': 'text/plain' }), env })).status, 415);

  assert.equal((await ask({ ...env, JHY_APP_KEY: '' }, 'YWE0001')).status, 503);
  assert.equal((await ask({ ...env, CUSTOMS: undefined }, 'YWE0001')).status, 503);
  // Without the HMAC key only the PBID path is off.
  assert.equal((await ask({ ...env, TRACK_EMAIL_KEY: '' }, 'PBID0001', 'Alex')).status, 503);
  stubForwarder({ YWE0001: TRACK_A });
  assert.equal((await ask({ ...env, TRACK_EMAIL_KEY: '' }, 'YWE0001')).status, 200);
});

test('forwarder answers are cached at the edge; failures are not', async () => {
  const cache = fakeCache();
  globalThis.caches = { default: cache };
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  await ask(env, 'YWE0001');
  const second = await (await ask(env, 'PBID0001', 'Alex')).json();
  assert.equal(calls.length, 1);
  assert.equal(second.orders[0].parcels[0].events.length, 2);
  assert.equal(cache.map.size, 1);
  assert.ok(![...cache.map.values()][0].includes('ALEX H'));

  stubForwarder({ OC0003: 'down', OC0003B: 'down' });
  await ask(env, 'PBID0003', '山田');
  await ask(env, 'PBID0003', '山田');
  assert.equal(calls.length, 4);
  assert.equal(cache.map.size, 1);
});

test('a broken cache does not break the lookup', async () => {
  globalThis.caches = { default: {
    match: async () => { throw new Error('cache down'); },
    put: async () => { throw new Error('cache down'); },
  } };
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  assert.equal((await ask(env, 'YWE0001')).status, 200);
});

test('per-IP rate limit: 20 per window, per client, resets in the next window', async (t) => {
  const env = await setup();
  stubForwarder({ YWE0001: TRACK_A });
  t.mock.timers.enable({ apis: ['Date'], now: 1795000000000 });
  for (let i = 0; i < 20; i++) assert.equal((await ask(env, 'YWE0001')).status, 200);
  assert.equal((await ask(env, 'YWE0001')).status, 429);
  const other = await api.onRequestPost({ request: post({ q: 'YWE0001' }, { 'CF-Connecting-IP': '5.6.7.8' }), env });
  assert.equal(other.status, 200);
  assert.equal(env.CUSTOMS.raw.prepare('SELECT COUNT(*) AS c FROM track_rl').get().c, 2);

  t.mock.timers.tick(600000);
  assert.equal((await ask(env, 'YWE0001')).status, 200);
  // Two windows on, a new lookup sweeps out the idle client's row.
  t.mock.timers.tick(1200000);
  assert.equal((await ask(env, 'YWE0001')).status, 200);
  assert.equal(env.CUSTOMS.raw.prepare('SELECT COUNT(*) AS c FROM track_rl').get().c, 1);
});

test('the rate limit fails open and writes nothing to KV', async () => {
  const env = await setup();
  env.LIKES = { get: async () => { throw new Error('KV used'); }, put: async () => { throw new Error('KV used'); } };
  env.CUSTOMS.raw.exec('DROP TABLE track_rl');
  const d1 = env.CUSTOMS;
  env.CUSTOMS = { ...d1, batch: async () => {}, raw: d1.raw };   // schema not recreated: the counter is broken
  stubForwarder({ YWE0001: TRACK_A });
  assert.equal((await ask(env, 'YWE0001')).status, 200);
});

// ---- 4PX warehouse parcels (c = '4px') ----

const FPX_DATA = {
  deliveryOrderNo: '4PX3000000000001CN', destinationCountry: 'ZA', serverName: 'x', serverNum: 'y',
  trackingList: [
    { businessLinkCode: 'FPX_L_RPIF', occurDatetime: '2026-11-23 23:37:29', trackingContent: 'Shipment information received', timeZone: 'UTC+08:00', occurLocation: ' ,,,' },
    { businessLinkCode: 'FPX_C_ADFF', occurDatetime: '2026-11-24 09:10:00', trackingContent: 'Depart from facility to service provider.', timeZone: 'UTC+08:00', occurLocation: 'Shatian Town,,,' },
  ],
};

// 4PX, stubbed: answers per deliveryOrderNo, records every call.
function stub4px(answers) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    const number = JSON.parse(init.body).deliveryOrderNo;
    calls.push({ u, init, number });
    const a = answers[number];
    if (a === 'down') throw new Error('connect ETIMEDOUT');
    if (!a) return Response.json({ result: '0', msg: 'fail', errors: [{ error_code: '0', error_msg: 'not found' }] });
    return Response.json({ result: '1', msg: 'success', data: a });
  };
}

async function setup4px() {
  const env = { ...(await setup()), FPX_APP_KEY: 'app-key', FPX_APP_SECRET: 'app-secret' };
  env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d, c) VALUES (?, ?, ?, ?, ?)')
    .run('4PX3000000000001CN', '4PX3000000000001CN', '4PX3000000000001CN', '2026-11-24', '4px');
  env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)')
    .run('PBID0004', names('sam', 'lee', 'samlee'), 'shipped', '2026-11-24',
      JSON.stringify([{ n: '4PX3000000000001CN', d: '2026-11-24', c: '4px' }]));
  return env;
}

test('md5 matches the reference implementation, including multi-byte text and block edges', () => {
  for (const t of ['', 'abc', '한글 ✓', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(120)]) {
    assert.equal(api.md5(t), crypto.createHash('md5').update(t).digest('hex'), `length ${t.length}`);
  }
});

test('4PX signature: sorted name+value pairs, then body, then secret (the example in the 4PX guide)', () => {
  const params = { method: 'ds.xms.order.create', app_key: 'KEY', v: '1.0', timestamp: '1532592413187', format: 'json' };
  const want = crypto.createHash('md5')
    .update('app_keyKEYformatjsonmethodds.xms.order.createtimestamp1532592413187v1.0{"aa":"bb"}SECRET').digest('hex');
  assert.equal(api.fpxSign(params, '{"aa":"bb"}', 'SECRET'), want);
});

test('a 4PX number is asked of 4PX with a valid signature, and never of the forwarder', async () => {
  const env = await setup4px();
  stub4px({ '4PX3000000000001CN': FPX_DATA });
  const res = await ask(env, '4px3000000000001cn');
  assert.equal(res.status, 200);
  const p = (await res.json()).orders[0].parcels[0];
  assert.equal(p.tracking_number, '4PX3000000000001CN');
  assert.equal(p.status_text, 'In transit');
  assert.equal(p.country, 'ZA');
  assert.deepEqual(p.events.map((e) => e.text), ['Depart from facility to service provider.', 'Shipment information received']);
  assert.deepEqual(Object.keys(p.events[0]).sort(), ['location', 'text', 'time']);
  assert.deepEqual(p.events.map((e) => e.location), ['Shatian Town', '']);

  assert.equal(calls.length, 1);
  const { u, init } = calls[0];
  assert.equal(u.origin + u.pathname, 'https://open.4px.com/router/api/service');
  assert.equal(u.searchParams.get('method'), 'tr.order.tracking.get');
  assert.equal(u.searchParams.get('language'), 'en');
  assert.equal(init.body, '{"deliveryOrderNo":"4PX3000000000001CN"}');
  const signed = {};
  for (const k of ['app_key', 'format', 'method', 'timestamp', 'v']) signed[k] = u.searchParams.get(k);
  assert.equal(u.searchParams.get('sign'), api.fpxSign(signed, init.body, 'app-secret'));
  assert.ok(!u.search.includes('app-secret'));
});

test('a 4PX order looked up by PBID and name goes to 4PX too', async () => {
  const env = await setup4px();
  stub4px({ '4PX3000000000001CN': FPX_DATA });
  const body = await (await ask(env, 'PBID0004', 'Sam Lee')).json();
  assert.equal(body.orders[0].parcels[0].events.length, 2);
  assert.equal(calls[0].u.hostname, 'open.4px.com');
});

test('4PX parcels without credentials, or that 4PX cannot answer, are shown as unavailable', async () => {
  const env = await setup4px();
  stub4px({});
  let p = (await (await ask(env, '4PX3000000000001CN')).json()).orders[0].parcels[0];
  assert.equal(p.unavailable, true);
  stub4px({ '4PX3000000000001CN': 'down' });
  p = (await (await ask(env, '4PX3000000000001CN')).json()).orders[0].parcels[0];
  assert.equal(p.unavailable, true);

  stub4px({ '4PX3000000000001CN': FPX_DATA });
  p = (await (await ask({ ...env, FPX_APP_SECRET: '' }, '4PX3000000000001CN')).json()).orders[0].parcels[0];
  assert.equal(p.unavailable, true);
  assert.equal(calls.length, 0);
});

test('4PX status is read from the event codes', () => {
  const ev = (code, time) => ({ businessLinkCode: code, occurDatetime: time, trackingContent: code });
  assert.equal(api.shapeParcel4px({ trackingList: [ev('FPX_L_RPIF', '2026-11-23 10:00:00')] }).status_text, 'Label created');
  const done = api.shapeParcel4px({ trackingList: [ev('FPX_L_RPIF', '2026-11-23 10:00:00'), ev('FPX_S_OK', '2026-12-01 10:00:00')] });
  assert.equal(done.status, 'CC');
  assert.equal(done.status_text, 'Delivered');
  assert.deepEqual(api.shapeParcel4px({ trackingList: null }), { status: '', status_text: '', country: '', last_mile_number: '', events: [] });
});

test('a track_numbers table from before the carrier column still answers forwarder lookups', async () => {
  const env = { CUSTOMS: fakeD1(), JHY_APP_TOKEN: 'tok', JHY_APP_KEY: 'key', TRACK_EMAIL_KEY: KEY };
  env.CUSTOMS.raw.exec("CREATE TABLE track_numbers (num TEXT PRIMARY KEY, shown TEXT NOT NULL DEFAULT '', n TEXT NOT NULL DEFAULT '', d TEXT NOT NULL DEFAULT '', synced_at TEXT NOT NULL DEFAULT '')");
  env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d) VALUES (?, ?, ?, ?)').run('YWE0001', 'YWE0001', 'YWE0001', '2026-10-30');
  stubForwarder({ YWE0001: TRACK_A });
  const res = await ask(env, 'YWE0001');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).orders[0].parcels[0].events.length, 2);
});

test('last-mile number: the hand-over or service-provider number; blank until there is one', () => {
  // Forwarder: the hand-over number when there is one, else the service provider's.
  assert.equal(api.shapeParcel({ destination_country: 'FR', server_hawbcode: 'SBDLG0000000001YQ', channel_hawbcode: 'GFFR00000000000001' }).last_mile_number, 'GFFR00000000000001');
  assert.equal(api.shapeParcel({ destination_country: 'US', server_hawbcode: 'YWE00000000000001', channel_hawbcode: '' }).last_mile_number, 'YWE00000000000001');
  assert.equal(api.shapeParcel({ destination_country: 'US' }).last_mile_number, '');
  // 4PX: serverNum, unless it only repeats the 4PX number.
  assert.equal(api.shapeParcel4px({ deliveryOrderNo: '311376177367', serverNum: '4200743824489214490323596330440070', trackingList: [] }).last_mile_number, '4200743824489214490323596330440070');
  assert.equal(api.shapeParcel4px({ deliveryOrderNo: '4PX3000000000001CN', serverNum: '4PX3000000000001CN', trackingList: [] }).last_mile_number, '');
  assert.ok(!('last_mile_carrier' in api.shapeParcel({})));
});

// From 2026-11-23 the forwarder's gettrack no longer knows its own OC/SC
// numbers, only the last-mile number; a few last-mile numbers were changed
// outside the forwarder and only the OC number answers there.
test('a forwarder parcel is asked by its last-mile number first, then by the forwarder number', async () => {
  const env = await setup();
  const num = env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d, a) VALUES (?, ?, ?, ?, ?)');
  num.run('OC0009', 'OC0009', 'OC0009', '2026-12-08', 'WNB0009YQ');
  num.run('WNB0009YQ', 'WNB0009YQ', 'OC0009', '2026-12-08', 'WNB0009YQ');
  num.run('POST0010', 'POST0010', 'OC0010', '2026-11-20', 'POST0010');   // changed outside the forwarder
  stubForwarder({ WNB0009YQ: { ...TRACK_A, server_hawbcode: 'WNB0009YQ' }, OC0010: TRACK_A });

  for (const q of ['WNB0009YQ', 'OC0009']) {
    const p = (await (await ask(env, q)).json()).orders[0].parcels[0];
    assert.equal(p.tracking_number, q);
    assert.equal(p.events.length, 2);
    assert.equal(p.last_mile_number, 'WNB0009YQ');
  }
  assert.deepEqual(calls.map((c) => c.number), ['WNB0009YQ', 'WNB0009YQ']);

  calls.length = 0;
  const p = (await (await ask(env, 'POST0010')).json()).orders[0].parcels[0];
  assert.equal(p.events.length, 2);
  assert.ok(!p.unavailable);
  assert.deepEqual(calls.map((c) => c.number), ['POST0010', 'OC0010']);

  calls.length = 0;
  num.run('OC0011', 'OC0011', 'OC0011', '2026-12-08', 'WNB0011YQ');
  const none = (await (await ask(env, 'OC0011')).json()).orders[0].parcels[0];
  assert.equal(none.unavailable, true);
  assert.deepEqual(calls.map((c) => c.number), ['WNB0011YQ', 'OC0011']);
});

test('a PBID lookup asks each parcel by its last-mile number first too', async () => {
  const env = await setup();
  env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)')
    .run('PBID0009', names('sam'), 'shipped', '2026-12-05', JSON.stringify([{ n: 'SC0009', d: '2026-12-05', a: 'ZS0009' }]));
  stubForwarder({ ZS0009: TRACK_A });
  const p = (await (await ask(env, 'PBID0009', 'Sam')).json()).orders[0].parcels[0];
  assert.equal(p.tracking_number, 'SC0009');
  assert.equal(p.events.length, 2);
  assert.deepEqual(calls.map((c) => c.number), ['ZS0009']);
});

test('a 4PX parcel ignores the last-mile column and is never asked of the forwarder', async () => {
  const env = await setup();
  env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d, c, a) VALUES (?, ?, ?, ?, ?, ?)')
    .run('4PX0009CN', '4PX0009CN', '4PX0009CN', '2026-12-08', '4px', 'LM0009');
  stubForwarder({ LM0009: TRACK_A });
  const p = (await (await ask(env, '4PX0009CN')).json()).orders[0].parcels[0];
  assert.equal(p.unavailable, true);   // no 4PX credentials in this env
  assert.deepEqual(calls.map((c) => c.number), []);
});

// Online store (Shopify) orders: "#1025" plus a name, stored under "#1025".
test('an online store order number with # and a name returns that order', async () => {
  const env = await setup();
  env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)')
    .run('#1025', names('jamie', 'lee', 'jamielee'), 'shipped', '2026-12-08',
      JSON.stringify([{ n: 'OC0025', d: '2026-12-08', a: 'WNB0025YQ' }]));
  stubForwarder({ WNB0025YQ: TRACK_A });
  for (const q of ['#1025', ' # 1025 ', '#01025']) {
    for (const name of ['Jamie', 'lee', 'Jamie Lee']) {
      const res = await ask(env, q, name);
      assert.equal(res.status, 200, q + ' / ' + name);
      const o = (await res.json()).orders[0];
      assert.equal(o.order, '#1025');
      assert.equal(o.pledgebox_id, '');
      assert.equal(o.parcels[0].tracking_number, 'OC0025');
      assert.equal(o.parcels[0].events.length, 2);
    }
  }
  // A wrong name or an unknown number: the same 404, nothing asked of the forwarder.
  calls.length = 0;
  const want = await (await ask(env, '#9999', 'Jamie')).json();
  const wrong = await ask(env, '#1025', 'Sam');
  assert.equal(wrong.status, 404);
  assert.deepEqual(await wrong.json(), want);
  assert.equal(calls.length, 0);
  // No name: asked for one.
  const noName = await ask(env, '#1025');
  assert.equal(noName.status, 400);
  assert.equal((await noName.json()).need, 'name');
});

test('an online store order that has not shipped shows its status', async () => {
  const env = await setup();
  env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)')
    .run('#2001', names('kim'), 'packed', '', '[]');
  stubForwarder({});
  const o = (await (await ask(env, '#2001', 'Kim')).json()).orders[0];
  assert.deepEqual([o.order, o.status, o.parcels.length], ['#2001', 'packed', 0]);
  assert.equal(calls.length, 0);
});

test('digits alone get a hint to put # in front; an unknown tracking number mentions it too', async () => {
  const env = await setup();
  stubForwarder({});
  for (const q of ['1025', '3201', '12']) {
    const res = await ask(env, q);
    assert.equal(res.status, 400, q);
    assert.match((await res.json()).error, /put # in front of it, like #1025/);
  }
  const res = await ask(env, 'ZZ99999999');
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /put # in front of it/);
  assert.equal(calls.length, 1);   // asked of the forwarder once; the digit-only inputs never are
});

// ---- our reference at the forwarder (r) ----

// The forwarder swapped WNBAA0001YQ for a USPS number and knows neither the
// old number nor its own OC number any more; only the reference answers.
async function setupRef() {
  const env = await setup();
  env.CUSTOMS.raw.prepare('INSERT INTO track_numbers (num, shown, n, d, a, r) VALUES (?, ?, ?, ?, ?, ?)')
    .run('WNBAA0001YQ', 'WNBAA0001YQ', 'OC0009', '2026-12-11', 'WNBAA0001YQ', 'HZWB-SHOPIFY1211');
  env.CUSTOMS.raw.prepare('INSERT INTO track_orders (pbid, names, status, ship_date, tracks) VALUES (?, ?, ?, ?, ?)')
    .run('#1211', names('sam', 'lee', 'samlee'), 'shipped', '2026-12-11',
      JSON.stringify([{ n: 'OC0009', d: '2026-12-11', a: 'WNBAA0001YQ', r: 'HZWB-SHOPIFY1211' }]));
  return env;
}
const SWAPPED = { ...TRACK_A, shipper_hawbcode: 'HZWB-SHOPIFY1211', server_hawbcode: '9219790427700400085882' };

test('a last-mile number the forwarder has replaced is found by reference and shows the new number', async () => {
  const env = await setupRef();
  stubForwarder({ 'HZWB-SHOPIFY1211': SWAPPED });
  const body = await (await ask(env, 'WNBAA0001YQ')).json();
  const p = body.orders[0].parcels[0];
  assert.equal(p.tracking_number, 'WNBAA0001YQ');
  assert.equal(p.last_mile_number, '9219790427700400085882');
  assert.equal(p.events.length, 2);
  assert.ok(!p.unavailable);
  assert.deepEqual(calls.map((c) => c.number), ['WNBAA0001YQ', 'HZWB-SHOPIFY1211']);
  // The reference names the order: a number lookup must not give it away.
  assert.ok(!JSON.stringify(body).includes('SHOPIFY'));

  const order = await (await ask(env, '#1211', 'Sam')).json();
  assert.equal(order.orders[0].parcels[0].last_mile_number, '9219790427700400085882');
});

test('the reference is not asked while the last-mile number still answers', async () => {
  const env = await setupRef();
  stubForwarder({ WNBAA0001YQ: TRACK_A, 'HZWB-SHOPIFY1211': SWAPPED });
  await ask(env, 'WNBAA0001YQ');
  assert.deepEqual(calls.map((c) => c.number), ['WNBAA0001YQ']);
});

test('an answer for another reference is dropped, and the forwarder number is tried', async () => {
  const env = await setupRef();
  stubForwarder({ 'HZWB-SHOPIFY1211': { ...SWAPPED, shipper_hawbcode: 'HZWB-SHOPIFY1211AS' } });
  const p = (await (await ask(env, 'WNBAA0001YQ')).json()).orders[0].parcels[0];
  assert.equal(p.unavailable, true);
  assert.deepEqual(calls.map((c) => c.number), ['WNBAA0001YQ', 'HZWB-SHOPIFY1211', 'OC0009']);
});
