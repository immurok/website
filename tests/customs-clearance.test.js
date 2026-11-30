// Tests for js/customs-rules.js and functions/api/customs-clearance*.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const rules = require('../js/customs-rules.js');

const BASE = { pledgebox_id: 'pbid12345', email: 'a@b.co', full_name: '  Ana   Pérez ' };

test('PledgeBox ID must start with PBID; case and spaces are normalized', () => {
  assert.equal(rules.normalizePledgeboxId(' pbid 12ab '), 'PBID12AB');
  assert.equal(rules.validPledgeboxId('PBID12AB'), true);
  for (const bad of ['', 'PB12345', '12345', 'PBID', 'PBID1', 'PBID12$']) {
    assert.equal(rules.validPledgeboxId(rules.normalizePledgeboxId(bad)), false, bad);
  }
});

test('Brazil CPF check digits, formatted on the way out', () => {
  assert.equal(rules.cpfOk('52998224725'), true);
  assert.equal(rules.cpfOk('52998224724'), false);
  assert.equal(rules.cpfOk('11111111111'), false);
  const r = rules.validate({ ...BASE, country: 'BR', id_number: '529.982.247-25' });
  assert.equal(r.ok, true);
  assert.equal(r.value.id_type, 'CPF');
  assert.equal(r.value.id_number, '529.982.247-25');
});

test('Chile RUT check digit, formatted on the way out', () => {
  const ok = rules.validate({ ...BASE, country: 'CL', id_number: '12.345.678-5' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.id_number, '12.345.678-5');
  assert.equal(rules.validate({ ...BASE, country: 'cl', id_number: '123456785' }).value.id_number, '12.345.678-5');
  assert.equal(rules.validate({ ...BASE, country: 'CL', id_number: '12.345.678-4' }).ok, false);
});

test('one document per country, no document picker needed', () => {
  for (const c of Object.keys(rules.COUNTRIES)) assert.equal(Object.keys(rules.COUNTRIES[c].docs).length, 1, c);
  assert.deepEqual(Object.keys(rules.COUNTRIES).sort(), ['BR', 'CL', 'ID', 'IN', 'KR', 'MX']);
});

test('India PAN, Korea PCCC, Mexico RFC, Indonesia NPWP', () => {
  assert.equal(rules.validate({ ...BASE, country: 'IN', id_number: 'abcde1234f' }).value.id_number, 'ABCDE1234F');
  assert.equal(rules.validate({ ...BASE, country: 'IN', id_number: '234123412346' }).ok, false); // Aadhaar no longer accepted
  assert.equal(rules.validate({ ...BASE, full_name: ' 홍  길동 ', name_confirmed: true, phone: '010-1234-5678', country: 'KR', id_number: 'p123456789012' }).value.id_number, 'P123456789012');
  assert.equal(rules.validate({ ...BASE, full_name: '홍길동', name_confirmed: true, phone: '01012345678', country: 'KR', id_number: 'P12345' }).ok, false);
  assert.equal(rules.validate({ ...BASE, country: 'MX', id_number: 'GODE561231GR8' }).ok, true);
  assert.equal(rules.validate({ ...BASE, country: 'MX', id_number: 'GODE561231HDFRRN09' }).ok, false); // CURP not accepted
  assert.equal(rules.validate({ ...BASE, country: 'ID', id_number: '01.234.567.8-901.234' }).value.id_number, '012345678901234');
  assert.equal(rules.validate({ ...BASE, country: 'ID', id_number: '3171234567890123' }).ok, true);
  assert.equal(rules.validate({ ...BASE, country: 'ID', id_number: '12345' }).ok, false);
  assert.equal(rules.validate({ ...BASE, country: 'PE', id_number: '12345678' }).ok, false);
});

test('Korea: name all Hangul or all Latin as registered with the PCCC, and confirmed', () => {
  const kr = (full_name, extra) => rules.validate({ ...BASE, full_name, name_confirmed: true, phone: '010-1234-5678', country: 'KR', id_number: 'P123456789012', ...extra });
  assert.equal(kr('홍길동').value.full_name, '홍길동');
  assert.equal(kr(' 남궁  민수 ').value.full_name, '남궁 민수');
  // Latin names keep their capitalization: customs compare it as typed.
  assert.equal(kr('ZHANG SAN').value.full_name, 'ZHANG SAN');
  assert.equal(kr("Mary-Jane O'Neil Jr.").value.full_name, "Mary-Jane O'Neil Jr.");
  for (const bad of ['홍길동 Hong', '洪吉童', 'ㅎㄱㄷ', '홍길동1', '홍', 'José Pérez']) {
    assert.deepEqual(Object.keys(kr(bad).errors), ['full_name'], bad);
  }
  for (const v of [false, undefined, 'true', 1]) {
    assert.deepEqual(Object.keys(kr('홍길동', { name_confirmed: v }).errors), ['name_confirmed'], String(v));
  }
  // Other countries take any script and have no box to tick.
  assert.equal(rules.validate({ ...BASE, full_name: '홍길동', country: 'BR', id_number: '529.982.247-25' }).ok, true);
});

test('Korea: phone number is required and stored as national digits', () => {
  const kr = (phone) => rules.validate({ ...BASE, full_name: '홍길동', name_confirmed: true, phone, country: 'KR', id_number: 'P123456789012' });
  for (const ok of ['010-1234-5678', '010 1234 5678', '01012345678', '+82 10-1234-5678', '+82 (0)10 1234 5678', '821012345678']) {
    assert.equal(kr(ok).value.phone, '01012345678', ok);
  }
  assert.equal(kr('02-123-4567').value.phone, '021234567');
  for (const bad of ['', undefined, '1012345678', '010-1234', '010-1234-56789', '+1 415 555 0100', 'abc']) {
    assert.deepEqual(Object.keys(kr(bad).errors), ['phone'], String(bad));
  }
  // Other countries are not asked and store nothing.
  assert.equal(rules.validate({ ...BASE, phone: '123', country: 'BR', id_number: '529.982.247-25' }).value.phone, '');
});

test('unknown country and common field errors', () => {
  assert.deepEqual(rules.validate({ country: 'OTHER' }).errors, { country: 'Choose your country.' });
  const r = rules.validate({ country: 'CL', pledgebox_id: 'x', email: 'nope', full_name: '', id_number: '123456785' });
  assert.deepEqual(Object.keys(r.errors).sort(), ['email', 'full_name', 'pledgebox_id']);
});

// Minimal D1 stand-in over node:sqlite.
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { last_row_id: Number(r.lastInsertRowid) } }; },
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    exec: () => db.exec(sql),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => list.forEach((s) => s.exec()) };
}

function post(body, headers = {}) {
  return new Request('https://immurok.com/api/customs-clearance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

let api, exp;
test.before(async () => {
  api = await import('../functions/api/customs-clearance.js');
  exp = await import('../functions/api/customs-clearance-export.js');
});

test('POST stores a valid submission and rejects bad ones', async () => {
  const env = { CUSTOMS: fakeD1() };
  let res = await api.onRequestPost({ request: post({ ...BASE, full_name: '홍길동', name_confirmed: true, phone: '010-1234-5678', country: 'KR', id_number: 'P123456789012', }), env });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);

  res = await api.onRequestPost({ request: post({ ...BASE, country: 'KR', id_number: 'bad' }), env });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).errors.id_number);

  res = await api.onRequestPost({ request: post('{', {}), env });
  assert.equal(res.status, 400);
  res = await api.onRequestPost({ request: post('x'.repeat(9000)), env });
  assert.equal(res.status, 413);
  res = await api.onRequestPost({ request: post(BASE, { 'Content-Type': 'text/plain' }), env });
  assert.equal(res.status, 415);
  res = await api.onRequestPost({ request: post(BASE), env: {} });
  assert.equal(res.status, 503);
});

test('a table from before the phone column gets it added, and the export shows it', async () => {
  const env = { CUSTOMS: fakeD1(), CUSTOMS_ADMIN_KEY: 'k3y' };
  await env.CUSTOMS.prepare(api.SCHEMA.replace(/,\s*phone[^\n]*/, '')).run();
  await env.CUSTOMS.prepare("INSERT INTO customs_submissions (created_at, country, pledgebox_id, email, full_name, id_type, id_number) VALUES ('2026-11-01', 'KR', 'PBIDOLD', 'o@b.co', 'Old Row', 'PCCC', 'P000000000001')").run();
  const res = await api.onRequestPost({ request: post({ ...BASE, full_name: '홍길동', name_confirmed: true, phone: '+82 10-1234-5678', country: 'KR', id_number: 'P123456789012' }), env });
  assert.equal(res.status, 200);
  const csv = await (await exp.onRequestGet({ request: new Request('https://immurok.com/api/customs-clearance-export?key=k3y'), env })).text();
  const lines = csv.trim().split('\r\n');
  assert.ok(lines[0].includes('full_name,phone,id_type'));
  assert.ok(lines.find((l) => l.includes('PBIDOLD')).includes('Old Row,,PCCC'));
  assert.ok(lines.find((l) => l.includes('PBID12345')).includes('홍길동,="01012345678",PCCC'));
});

test('export needs the key, keeps the newest row per PBID, and escapes CSV', async () => {
  const env = { CUSTOMS: fakeD1(), CUSTOMS_ADMIN_KEY: 'k3y' };
  const send = (b) => api.onRequestPost({ request: post(b), env });
  await send({ ...BASE, country: 'ID', id_number: '012345678901234' });
  await send({ ...BASE, country: 'ID', id_number: '076543210987654' });
  await send({ ...BASE, pledgebox_id: 'PBID999', full_name: '=HYPERLINK("x")', country: 'CL', id_number: '12345678-5' });

  const get = (q, h = {}) => exp.onRequestGet({ request: new Request('https://immurok.com/api/customs-clearance-export' + q, { headers: h }), env });
  assert.equal((await get('')).status, 401);
  assert.equal((await get('?key=nope')).status, 401);

  const res = await get('?key=k3y');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Disposition'), /customs-clearance-all-\d{4}-\d{2}-\d{2}\.csv/);
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]); // UTF-8 BOM for Excel
  const csv = new TextDecoder().decode(bytes);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3); // header + newest ID row + CL row
  assert.ok(lines.some((l) => l.includes('="076543210987654"') && l.includes(',2,')));
  assert.ok(!csv.includes('012345678901234'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));

  const hist = await (await get('?all=1', { Authorization: 'Bearer k3y' })).text();
  assert.equal(hist.trim().split('\r\n').length, 4);
  const kr = await (await get('?key=k3y&country=CL')).text();
  assert.equal(kr.trim().split('\r\n').length, 2);
});
