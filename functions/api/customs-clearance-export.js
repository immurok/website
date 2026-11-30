// CSV download of the customs clearance submissions.
//
// GET /api/customs-clearance-export?key=<CUSTOMS_ADMIN_KEY>
//   -> 200 text/csv  newest submission per PledgeBox ID
//   ?all=1           every submission, including superseded ones
//   ?country=KR      only one country
//   -> 401 missing / wrong key, 503 no database or no key configured
//
// The key can also go in an `Authorization: Bearer <key>` header.
//
// The CSV starts with a UTF-8 BOM so Excel shows Korean / Spanish names
// correctly, and all-digit values with a leading zero (e.g. NPWP) are written
// as ="0123" so Excel keeps the zero. Cells that start with = + - @ are
// prefixed with ' so a submitted value can never run as a formula.
//
// Env:
//   CUSTOMS            D1 database binding
//   CUSTOMS_ADMIN_KEY  shared secret for this download (set as a Pages secret)

import { ensureSchema } from './customs-clearance.js';

const COLUMNS = [
  ['id', 'id'], ['submitted_at_utc', 'created_at'], ['country', 'country'],
  ['pledgebox_id', 'pledgebox_id'], ['email', 'email'], ['full_name', 'full_name'], ['phone', 'phone'],
  ['id_type', 'id_type'], ['id_number', 'id_number'],
  ['submissions_for_pbid', 'n'], ['request_country', 'cf_country'],
];

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^0\d+$/.test(s)) return '="' + s + '"';
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(rows) {
  const lines = [COLUMNS.map((c) => c[0]).join(',')];
  for (const r of rows) lines.push(COLUMNS.map((c) => csvCell(r[c[1]])).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

function text(body, status) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

export async function onRequestGet({ request, env }) {
  if (!env.CUSTOMS || !env.CUSTOMS_ADMIN_KEY) return text('not configured', 503);
  const url = new URL(request.url);
  const auth = request.headers.get('Authorization') || '';
  const key = url.searchParams.get('key') || (auth.startsWith('Bearer ') ? auth.slice(7) : '');
  if (!constantTimeEqual(key, env.CUSTOMS_ADMIN_KEY)) return text('unauthorized', 401);

  await ensureSchema(env.CUSTOMS);
  const all = url.searchParams.get('all') === '1';
  const country = (url.searchParams.get('country') || '').toUpperCase();
  const where = [];
  const args = [];
  if (!all) where.push('s.id = (SELECT MAX(id) FROM customs_submissions WHERE pledgebox_id = s.pledgebox_id)');
  if (/^[A-Z]{2}$/.test(country)) { where.push('s.country = ?'); args.push(country); }
  const sql = `SELECT s.*, (SELECT COUNT(*) FROM customs_submissions WHERE pledgebox_id = s.pledgebox_id) AS n
               FROM customs_submissions s
               ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY s.country, s.id`;
  const { results } = await env.CUSTOMS.prepare(sql).bind(...args).all();

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(toCsv(results || []), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="customs-clearance-${country || 'all'}-${stamp}${all ? '-history' : ''}.csv"`,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
