const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const key = 'test'.repeat(10);
const order = { pbid: '#1025', names: ['abcdef1234567890'], status: 'shipped', ship_date: '',
  tracks: [{ n: 'OC123456', d: '', a: 'ALT123456' }] };
const number = { num: 'ALT123456', shown: 'ALT123456', n: 'OC123456', d: '' };
const snapshot = { mode: 'replace', orders: [order], numbers: [number] };

function database() {
  const db = new DatabaseSync(':memory:');
  function prepare(sql, args = []) {
    return { bind: (...values) => prepare(sql, values), run: () => db.prepare(sql).run(...args) };
  }
  return { db, prepare, batch(list) {
    db.exec('BEGIN');
    try { list.forEach(s => s.run()); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}

async function push(db, body, token = key, secret = key) {
  const api = await import('../functions/api/track-push.js');
  const request = new Request('https://example.org/api/track-push', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
  });
  return api.onRequestPost({ request, env: { CUSTOMS: db, TRACK_PUSH_KEY: secret } });
}

test('authentication and validation happen before writes', async () => {
  const db = database();
  assert.equal((await push(db, snapshot, key, '')).status, 503);
  assert.equal((await push(db, snapshot, 'wrong')).status, 401);
  for (const body of [{}, { mode: 'replace', orders: [order] }, { numbers: [number, number] },
    { orders: [{ ...order, names: ['Plain name'] }] }, { numbers: [{ ...number, c: 'other' }] }])
    assert.equal((await push(db, body)).status, 400);
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM sqlite_master').get().n, 0);
});

test('snapshot, partial upsert, rollback and replacement', async () => {
  const db = database();
  const read = sql => db.db.prepare(sql).get();
  const result = await (await push(db, snapshot)).json();
  assert.equal(result.ok, true);
  assert.equal(result.orders, 1);
  assert.equal(result.numbers, 1);
  const row = read('SELECT * FROM track_orders');
  assert.deepEqual(JSON.parse(row.names), order.names);
  assert.deepEqual(JSON.parse(row.tracks), order.tracks);
  assert.equal((await push(db, { numbers: [{ ...number, num: 'OLD123456' }] })).status, 200);
  assert.equal(read('SELECT count(*) AS n FROM track_numbers').n, 2);
  assert.equal(read('SELECT pbid FROM track_orders').pbid, order.pbid);
  db.db.exec("CREATE TRIGGER fail BEFORE INSERT ON track_numbers BEGIN SELECT RAISE(ABORT,'fail'); END");
  assert.equal((await push(db, { ...snapshot, orders: [{ ...order, pbid: '#1026' }] })).status, 500);
  assert.equal(read('SELECT pbid FROM track_orders').pbid, order.pbid);
  assert.equal(read('SELECT count(*) AS n FROM track_numbers').n, 2);
  db.db.exec('DROP TRIGGER fail');
  assert.equal((await push(db, snapshot)).status, 200);
  assert.equal(read('SELECT count(*) AS n FROM track_numbers').n, 1);
});
