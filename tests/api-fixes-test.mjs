// API test for the 2026-12-07 fixes. Runs ONLY against the test database copy.
// Needs: server on port 5055 with DB_NAME=mother_india_reviewtest, plus DB_USER / DB_PASSWORD set.
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const { Client } = require('pg');

const B = 'http://localhost:5055/api';
const ID = 'ab92c3f0-387f-45f2-b106-e262082c34db';
const db = new Client({ host: 'localhost', port: 5432, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: 'mother_india_reviewtest' });
await db.connect();

let failed = 0;
const ok = (c, m) => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const login = async (u) => {
  const r = await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: 'Review#2026' }) });
  return (await r.json()).token;
};
const A = await login('reviewadmin');
const S = await login('reviewstaff');
ok(A && S, 'login admin + staff');
const H = (t) => ({ Authorization: `Bearer ${t}` });
const J = (t) => ({ ...H(t), 'Content-Type': 'application/json' });

// 1. Permissions
let r = await fetch(`${B}/sample-entries/tabs/edit-approvals`, { headers: H(A) });
ok(r.status === 200, `admin sees edit approvals (${r.status})`);
r = await fetch(`${B}/sample-entries/tabs/edit-approvals`, { headers: H(S) });
ok(r.status === 403, `staff blocked right after admin, no cache leak (${r.status})`);
r = await fetch(`${B}/rice-productions/bulk-approve`, { method: 'POST', headers: J(S), body: JSON.stringify({ productionIds: [1] }) });
ok(r.status === 403, `staff cannot bulk-approve rice production (${r.status})`);
r = await fetch(`${B}/sample-entries/${ID}/patti`, { method: 'POST', headers: J(S), body: JSON.stringify({ grandTotal: 1 }) });
ok(r.status === 403, `staff cannot save patti (${r.status})`);

// 2. Resample: put the lot into "resample started" state
await db.query("update sample_entries set resample_triggered_at=now(), quality_attempt_details='[]', quality_report_attempts=1, workflow_status='LOT_SELECTION', lot_selection_decision=null where id=$1", [ID]);
const quality = async () => (await db.query('select cutting_1, bend_1, mix, moisture from quality_parameters where sample_entry_id=$1', [ID])).rows[0];
const attempts = async () => (await db.query('select quality_attempt_details a from sample_entries where id=$1', [ID])).rows[0].a || [];

// make sample 1 known and filled
await db.query("update quality_parameters set cutting_1=18, bend_1=2.5, mix='1.2', moisture=13.5 where sample_entry_id=$1", [ID]);
const form = (fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); return f; };
const base = { moisture: '11', grainsCount: '111', wbR: '11', wbBk: '11', wbEnabled: 'true', smellHas: 'false', smellAnswered: 'true', reportedBy: 'Second Sampler' };
const save = (fields) => fetch(`${B}/sample-entries/${ID}/quality-parameters`, { method: 'POST', headers: H(A), body: form(fields) });

const [r1, r2] = await Promise.all([save({ ...base, qualityEntryIntent: 'next' }), save({ ...base, qualityEntryIntent: 'next' })]);
const bodies = [await r1.text(), await r2.text()];
const statuses = [r1.status, r2.status].sort();
ok(statuses.includes(409) && statuses.some((s) => s < 300), `double click: one saved, one blocked ${JSON.stringify(statuses)} ${statuses.some((s) => s < 300) ? '' : bodies[0].slice(0, 150)}`);

let a = await attempts();
let q = await quality();
ok(a.length === 2, `two samples stored (${a.length})`);
ok(a[0] && Number(a[0].cutting1) === 18 && String(a[0].mix) === '1.2', `sample 1 kept its values (cutting ${a[0]?.cutting1}, mix ${a[0]?.mix})`);
ok(a[1] && Number(a[1].moisture) === 11 && !Number(a[1].cutting1) && !Number(a[1].mix), `sample 2 did NOT copy sample 1 (moisture ${a[1]?.moisture}, cutting ${a[1]?.cutting1}, mix ${a[1]?.mix})`);
ok(!Number(q.cutting_1) && Number(q.moisture) === 11, `current record is sample 2 (cutting ${q.cutting_1})`);

// 3. Full details for sample 2 must not touch sample 1
await new Promise((res) => setTimeout(res, 3500));
r = await save({ ...base, cutting1: '7', cutting2: '8', bend1: '1', bend2: '2', mix: '3', kandu: '1', oil: '1', sk: '1', qualityEntryIntent: 'auto' });
const text = await r.text();
a = await attempts();
ok(r.status < 300 && a.length === 2 && Number(a[1]?.cutting1) === 7 && Number(a[0]?.cutting1) === 18, `full save updates sample 2 only (${r.status}, s2 cutting ${a[1]?.cutting1}, s1 cutting ${a[0]?.cutting1}) ${r.status >= 300 ? text.slice(0, 150) : ''}`);

// 4. Bad input is rejected and changes nothing
const before = JSON.stringify(await quality());
r = await save({ moisture: 'abc', reportedBy: 'x' });
ok(r.status === 400 && JSON.stringify(await quality()) === before, `bad input rejected, nothing changed (${r.status})`);

// 5. SL No and photos
r = await fetch(`${B}/arrivals/next-sl-no`, { headers: H(A) });
const sl = await r.json();
ok(r.status === 200 && /^A\d+/.test(sl.slNo), `next SL No ${JSON.stringify(sl)}`);
r = await fetch('http://localhost:5055/uploads/does-not-exist.jpg');
ok(r.status === 404, `missing photo gives 404 (${r.status})`);

// 6. Money: a patti total that does not add up is refused
const send = async (method, url, token, body) => {
  const res = await fetch(`${B}${url}`, { method, headers: J(token), body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
let x = await send('POST', `/sample-entries/${ID}/patti`, A, { totalAmount: 1000, hamaliAmount: 50, lessWb: 20, grandTotal: 5000 });
ok(x.status === 400, `wrong patti total refused (${x.status})`);
x = await send('POST', `/sample-entries/${ID}/patti`, A, { totalAmount: 1000, hamaliAmount: 50, lessWb: 20, grandTotal: 1030 });
ok(x.status === 200, `correct patti total saved (${x.status} ${x.body.error || ''})`);

// 7. Staff cannot change rates, weight bridges, or delete records
for (const [method, url] of [['POST', '/weight-bridges'], ['POST', '/rice-hamali-rates'], ['DELETE', '/outturns/999999'],
  ['DELETE', '/rice-stock-management/movements/999999'], ['PATCH', '/rice-stock-management/movements/999999/status']]) {
  x = await send(method, url, S, { status: 'approved' });
  ok(x.status === 403, `staff blocked: ${method} ${url} (${x.status})`);
}

// 8. Saves that are now one transaction still work
const stamp = Date.now() % 100000;
x = await send('POST', '/locations/brokers', A, { name: `ZZTEST ${stamp}` });
const brokerId = x.body.broker?.id;
ok(x.status < 300 && brokerId, `add broker (${x.status} ${x.body.error || ''})`);
x = await send('PUT', `/locations/brokers/${brokerId}`, A, { name: `ZZTEST ${stamp} B` });
const saved = (await db.query('select name from brokers where id=$1', [brokerId])).rows[0];
ok(x.status === 200 && saved?.name.endsWith(' B'), `edit broker is stored (${x.status} ${x.body.error || ''})`);

for (const [table, url, body] of [
  ['varieties', '/locations/varieties', (r) => ({ name: r.name, code: r.code })],
  ['packagings', '/packagings', (r) => ({ brandName: r.brandName, code: r.code, allottedKg: r.allottedKg })],
  ['outturns', '/outturns', (r) => ({ code: r.code, allottedVariety: r.allottedVariety, type: r.type })]
]) {
  const row = (await db.query(`select * from ${table} order by id limit 1`)).rows[0];
  if (!row) { console.log(`SKIP edit ${table}: no rows in the test copy`); continue; }
  x = await send('PUT', `${url}/${row.id}`, A, body(row));
  ok(x.status === 200, `edit ${table} (${x.status} ${x.body.error || ''})`);
}

// 9. Resample 100g save with a stray first digit in the cutting box (the Nitish / Harish case)
await new Promise((res) => setTimeout(res, 3500));
await db.query("update sample_entries set resample_triggered_at=now(), quality_attempt_details='[]', quality_report_attempts=1, workflow_status='QUALITY_CHECK', lot_selection_decision='FAIL' where id=$1", [ID]);
await db.query("update quality_parameters set cutting_1=1, cutting_1_raw='1', cutting_2=12, cutting_2_raw='12', moisture=12 where sample_entry_id=$1", [ID]);
r = await save({ ...base, moisture: '10', grainsCount: '10', wbR: '10', wbBk: '10', cutting1: '1', cutting2: '', bend1: '', bend2: '', resampleCookingPrepOnly: 'true', qualityEntryIntent: 'next' });
const lone = await r.text();
a = await attempts();
const last = a[a.length - 1] || {};
const clientSees100g = (at) => {
  const given = (raw, v) => String(raw ?? '').trim() !== '' || Number(v) > 0;
  const detailed = given(at.cutting1Raw, at.cutting1) || given(at.cutting2Raw, at.cutting2) || given(at.bend1Raw, at.bend1) || given(at.bend2Raw, at.bend2)
    || given(at.mixRaw, at.mix) || given(at.kanduRaw, at.kandu) || given(at.oilRaw, at.oil) || given(at.skRaw, at.sk);
  return given(at.moistureRaw, at.moisture) && given(at.wbRRaw, at.wbR) && given(at.wbBkRaw, at.wbBk) && given(at.grainsCountRaw, at.grainsCount) && !detailed;
};
ok(r.status < 300 && a.length === 2, `stray digit save accepted, 2 samples (${r.status}, ${a.length}) ${r.status >= 300 ? lone.slice(0, 150) : ''}`);
ok(String(last.cutting1Raw ?? '') === '' && !Number(last.cutting1), `stray digit not stored (cutting1 ${last.cutting1}, raw "${last.cutting1Raw}")`);
ok(clientSees100g(last), 'screen rule: sample 2 counts as "100-Gms Completed" (no red Next button)');

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
await db.end();
process.exit(failed ? 1 : 0);
