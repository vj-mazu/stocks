// LIVE end-to-end test of the whole paddy workflow, 20 lots, everything typed in through the screens.
// Nothing is inserted into the database by the test (the database is only READ to check results).
//
// Needs (test database only!): server on :5055 (DB mother_india_flowtest), web app on :3055, and these
// users (all password admin123): admin, nitish (location staff / loading supervisor), manager1, inventory1.
// Master data (created once through the Master Creation screens): broker "Broker A", variety "Sum25 Rnr",
// warehouse "Mill Godown 1", kunchinittu "KN-1", weight bridge "MILL WEIGHT BRIDGE 1".
//
//   npx playwright test tests/full-workflow.spec.js --project=chromium
//   LOTS=3 npx playwright test ...        (only the first 3 lots)
//   ONLY=1,2,17,18,19,20 npx playwright test ...  (one lot of every kind)
//   VIEW=phone npx playwright test ...    (390px touch screen instead of desktop)
//
// One test per STAGE, each stage loops over all lots. A lot that fails a stage is marked and skipped by
// later stages; the final table shows lot x stage.
const { test, expect } = require('@playwright/test');
const { createRequire } = require('module');
const path = require('path');

const requireFromServer = createRequire(path.join(__dirname, '..', 'server', 'package.json'));
const { Client } = requireFromServer('pg');

const UI = process.env.UI_URL || 'http://localhost:3055';
const DB = process.env.FLOW_DB || 'mother_india_flowtest';
const RUN = Date.now().toString().slice(-5);
const party = (n) => `E2E${RUN}-${String(n).padStart(2, '0')}`;
const lorryNo = (n) => `KA${RUN.slice(-2)}AB${String(1000 + n)}`;

// kind: how the lot ends up
//   full  : goes all the way to arrivals and patti
//   fail  : admin Fail on Sample Selection (final)
//   cancel: admin Cancel on Final Pass Lots
//   cook  : Pass for Cook -> Cooking Book (Cooking Done By, Add Report = Pass) -> then the whole chain
//   park  : left waiting in Sample Selection
//   resample : Pass -> Re-sample -> assign supervisor -> sample 2 -> Pass -> then the whole chain
//   reject   : Godown and weighbridge are rejected, entered again, approved -> then the patti
const ALL = [];
for (let n = 1; n <= 16; n++) ALL.push({ n, kind: { 3: 'resample', 4: 'reject' }[n] || 'full', entry: n % 2 ? 'mill' : 'location', offer: [2, 4, 6].includes(n) });
ALL.push({ n: 17, kind: 'fail', entry: 'mill' });
ALL.push({ n: 18, kind: 'cancel', entry: 'location' });
ALL.push({ n: 19, kind: 'cook', entry: 'mill' });
ALL.push({ n: 20, kind: 'park', entry: 'location' });
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean).map(Number);
const LOTS = ONLY.length ? ALL.filter((l) => ONLY.includes(l.n)) : ALL.slice(0, Number(process.env.LOTS || 20));
const flows = (l) => ['full', 'cook', 'resample', 'reject'].includes(l.kind);   // lots that go all the way to the patti
const apiTimes = [];       // { key, ms } for every API call made by the screens

let browser; let db;
let admin; let nitish; let manager; let inventory;
const problems = [];
const grid = {};          // grid[n][stage] = 'ok' | 'FAIL: ...'
const notes = [];

const wait = (p, ms) => p.waitForTimeout(ms);
const PHONE = process.env.VIEW === 'phone';
async function ctx(who) {
  const p = await (await browser.newContext(PHONE
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1500, height: 1100 } })).newPage();
  p.on('requestfinished', (rq) => {
    if (!rq.url().includes('/api/')) return;
    const ms = rq.timing().responseEnd;
    if (ms >= 0) apiTimes.push({ key: `${rq.method()} ${rq.url().replace(/.*\/api/, '').split('?')[0].replace(/[0-9a-f-]{36}|\/\d+(?=\/|$)/g, (m) => (m[0] === '/' ? '/:n' : ':id'))}`, ms });
  });
  p.setDefaultTimeout(30000);
  p.on('pageerror', (e) => problems.push(`${who}: script error: ${e.message}`));
  p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${who}: server ${r.status()} ${r.request().method()} ${r.url().replace(/.*\/api/, '')}`); });
  await p.goto(`${UI}/login`);
  await p.getByPlaceholder('Enter your username').fill(who);
  await p.getByPlaceholder('Enter your password').fill('admin123');
  await p.locator('button[type="submit"]').click();
  await p.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 });
  return p;
}
async function lotRow(n) {
  const r = await db.query('select id, workflow_status, lot_selection_decision, entry_type, bags from sample_entries where lower(party_name) = lower($1)', [party(n)]);
  return r.rows[0];
}
async function expectStatus(n, status, label) {
  const row = await lotRow(n);
  expect(row && row.workflow_status, label || `status of lot ${n}`).toBe(status);
  return row;
}
// run one stage over every lot that is still alive
async function stage(name, fn, { only } = {}) {
  for (const lot of LOTS) {
    grid[lot.n] = grid[lot.n] || {};
    if (only && !only(lot)) { grid[lot.n][name] = '-'; continue; }
    if (Object.values(grid[lot.n]).some((v) => String(v).startsWith('FAIL'))) { grid[lot.n][name] = 'skipped'; continue; }
    try {
      await fn(lot);
      grid[lot.n][name] = 'ok';
      if (PHONE) {
        for (const [who, p] of Object.entries({ admin, nitish, manager, inventory })) {
          const w = await p.evaluate(() => document.documentElement.scrollWidth).catch(() => 0);
          if (w > 392) notes.push(`lot ${lot.n} ${name}: ${who} screen is ${w}px wide at ${p.url().replace(UI, '')}`);
        }
      }
    } catch (e) {
      if (process.env.SHOTS) for (const [k, p] of Object.entries({ admin, nitish, manager, inventory })) await p.screenshot({ path: `${process.env.SHOTS}/lot${lot.n}-${name.replace(/\W+/g, '_')}-${k}.png` }).catch(() => {});
      notes.push(`lot ${lot.n} ${name} detail: ${String(e.message).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 700)}`);
      grid[lot.n][name] = `FAIL: ${String(e.message).split('\n')[0].slice(0, 160)}`;
      // leave any open dialog behind
      for (const p of [admin, nitish, manager, inventory]) { try { await p.keyboard.press('Escape'); } catch (_) { /* ignore */ } }
    }
  }
}

// ---------------------------------------------------------------------------------------------------
// shared screen helpers
const confirmSave = (p) => p.getByRole('button', { name: 'Save', exact: true }).last().click();

async function createLot(p, lot) {
  await p.goto(`${UI}/sample-entry`);
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.getByRole('button', { name: lot.entry === 'mill' ? '+ New Mill Sample' : '+ Location Sample' }).click();
  const sel = p.locator('select:visible');
  await sel.nth(0).selectOption({ label: 'Broker A' });
  const txt = p.locator('input[type=text]:visible');
  await txt.nth(0).fill('500');
  await sel.nth(1).selectOption({ label: 'Sum25 Rnr' });
  await txt.nth(1).fill(party(lot.n));
  await txt.nth(2).fill('Manvi');
  await confirmSave(p);
  await expect(p.getByText(/Are you sure you want to save this entry/)).toBeVisible();
  const created = p.waitForResponse((r) => r.url().endsWith('/api/sample-entries') && r.request().method() === 'POST');
  await confirmSave(p);
  expect((await created).status()).toBe(201);
}
async function fullQuality(page, v) {
  const num = page.locator('input[type=number]:visible');
  const txt = page.locator('input[type=text]:visible');
  await num.nth(0).fill(v.moisture);
  await num.nth(1).fill(v.grains);
  await txt.nth(0).fill(v.cutting);
  await txt.nth(1).fill(v.bend);
  for (const [i, x] of [[2, v.mix], [3, v.sk], [4, v.kandu], [5, v.oil]]) await txt.nth(i).fill(x);
  const reporter = page.locator('label:has-text("Sample Reported By")').locator('xpath=..').locator('select');
  if (await reporter.count()) await reporter.selectOption({ index: 1 });
  await page.locator('label:has-text("Smell")').locator('xpath=..').getByText('No', { exact: true }).first().click();
  if (v.wb) {
    await page.locator('text=WB (R) & WB (BK)').locator('xpath=..').getByText('Yes', { exact: true }).click();
    const c = await num.count();
    await num.nth(c - 3).fill('10');
    await num.nth(c - 2).fill('10');
  }
}
async function saveQuality(page) {
  await page.getByRole('button', { name: /^((Save|Update)( 100g)?|Submit Quality)$/ }).last().click();
  await expect(page.getByText(/Are you sure you want to (save|update)/)).toBeVisible();
  const statuses = [];
  const on = (r) => { if (r.url().includes('/quality-parameters') && ['POST', 'PUT'].includes(r.request().method())) statuses.push(r.status()); };
  page.on('response', on);
  await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();
  await expect.poll(() => statuses.length, { timeout: 20000 }).toBeGreaterThan(0);
  page.off('response', on);
  expect(statuses[0]).toBeLessThan(300);
  await wait(page, 800);
}
async function openSampleEntry(p, tab) {
  await p.goto(`${UI}/sample-entry`);
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.getByRole('button', { name: new RegExp(`^${tab}`) }).click();
  await wait(p, 600);
}
async function openReports(p, tabRe) {
  await p.goto(`${UI}/${p === manager ? 'manager-sample-reports' : 'paddy-sample-reports'}`);
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.getByRole('button', { name: tabRe }).first().click();
  await wait(p, 1200);
}
// on a phone Arrivals shows cards instead of table rows, and the desktop table is hidden
const rowOf = (p, n) => p.locator(PHONE ? 'tr:visible, .mobile-cards-view > div:visible' : 'tr', { hasText: party(n) }).first();

// long lists show 20 lots per page: press Next until the lot is there
async function turnToPage(p, n) {
  const next = p.getByRole('button', { name: 'Next', exact: true });
  for (let i = 0; i < 20 && !(await rowOf(p, n).isVisible()); i++) {
    if (!(await next.count()) || !(await next.last().isEnabled())) break;
    await next.last().click();
    await wait(p, 800);
  }
}

// the loading-sampling popup (same layout for Lot Avg / Nit Avg / Half Lorry / Full Avg / Balanced Lot)
async function fillSamplingAndSave(p, { bags = 500, nit = '12' } = {}) {
  const bagsBox = p.getByPlaceholder(/^Max:/);
  if (await bagsBox.count()) await bagsBox.last().fill(String(bags));
  const nitBox = p.getByPlaceholder('ENTER NIT');
  if (await nitBox.count()) await nitBox.last().fill(nit);
  const txt = p.locator('input[type=text]:visible');
  const n = await txt.count();
  let start = 0;
  for (; start < n; start++) {
    const ph = (await txt.nth(start).getAttribute('placeholder')) || '';
    if (!(ph === 'ENTER LORRY NUMBER' || ph === 'ENTER NIT' || /^Max:/.test(ph))) break;
  }
  const v = ['14', '144', '4', '4', '4', '4', '4', '4'];   // Cutting / Bend boxes are "1×N": only N is typed
  for (let i = 0; i < 8; i++) await txt.nth(start + i).fill(v[i]);
  const sel = p.locator('select:visible').filter({ hasText: 'Select discolor' }).last();
  await sel.selectOption({ index: 1 });
  // the required Yes/No next to Paddy Discolor: "No" (found by its label, so it works on any screen size)
  await p.locator('label:visible', { hasText: 'ಕಡಿಗಾ' }).last().locator('xpath=..').getByText('No', { exact: true }).click();
  await p.getByRole('button', { name: 'Save', exact: true }).last().click();
}
async function approveAllLoadingQuality() {
  await admin.goto(`${UI}/paddy-sample-reports`);
  await admin.waitForLoadState('networkidle').catch(() => {});
  await admin.getByRole('button', { name: /Paddy Approvals/ }).first().click();
  await wait(admin, 800);
  await admin.getByRole('button', { name: /Loading Quality Approvals/ }).click();
  await wait(admin, 1500);
  let guard = 0;
  while (guard++ < 60) {
    const btn = admin.getByRole('button', { name: 'Approve', exact: true });
    if (!(await btn.count())) {
      // the list may simply still be reloading: wait for it before calling it empty
      await admin.waitForLoadState('networkidle').catch(() => {});
      await wait(admin, 1500);
      if (!(await btn.count())) break;
    }
    const done = admin.waitForResponse((r) => r.url().includes('/approve-stage'), { timeout: 15000 });
    await btn.first().click();
    expect((await done).status()).toBe(200);
    await wait(admin, 500);
  }
}

// ---------------------------------------------------------------------------------------------------
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser: b }) => {
  browser = b;
  db = new Client({ host: 'localhost', port: 5432, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: DB });
  await db.connect();
  admin = await ctx('admin');
  nitish = await ctx('nitish');
  manager = await ctx('manager1');
  inventory = await ctx('inventory1');
});

test.afterAll(async () => {
  const stages = [...new Set(LOTS.flatMap((l) => Object.keys(grid[l.n] || {})))];
  console.log('\n===== FULL WORKFLOW RESULTS =====');
  console.log(['lot', 'kind', ...stages].join(' | '));
  for (const l of LOTS) {
    const g = grid[l.n] || {};
    console.log([String(l.n).padStart(2), `${l.kind}/${l.entry}`, ...stages.map((s) => (g[s] || '').slice(0, 60))].join(' | '));
  }
  for (const x of notes) console.log('NOTE:', x);
  const by = {};
  for (const t of apiTimes) (by[t.key] = by[t.key] || []).push(t.ms);
  const slow = Object.entries(by).map(([k, v]) => { v.sort((x, y) => x - y); return [k, v.length, Math.round(v[Math.floor(v.length / 2)]), Math.round(v[v.length - 1])]; }).sort((x, y) => y[3] - x[3]);
  console.log(`\nSLOWEST API CALLS (calls | median ms | worst ms), ${apiTimes.length} calls in total`);
  for (const x of slow.slice(0, 15)) console.log(x.join(' | '));
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'No script errors and no server errors during the whole run.');
  await db.end();
});

test('1. create the lots (Mill by admin, Location by admin) and enter Sample 1', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('1 create+sample1', async (lot) => {
    await createLot(lot.entry === 'mill' ? admin : nitish, lot);
    if (lot.entry === 'mill') {
      await openSampleEntry(admin, 'MILL SAMPLE');
      const r = rowOf(admin, lot.n);
      await expect(r).toBeVisible({ timeout: 15000 });
      await r.getByRole('button', { name: /^Next/ }).click();
      await fullQuality(admin, { moisture: '14', grains: '144', cutting: '4', bend: '4', mix: '4', sk: '4', kandu: '4', oil: '4', wb: lot.kind === 'cook' });
      await saveQuality(admin);
    } else {
      await openSampleEntry(nitish, 'LOCATION SAMPLE');
      const r = rowOf(nitish, lot.n);
      await expect(r).toBeVisible({ timeout: 15000 });
      await r.getByRole('button', { name: /^Next/ }).click();
      await fullQuality(nitish, { moisture: '14', grains: '144', cutting: '4', bend: '4', mix: '4', sk: '4', kandu: '4', oil: '4' });
      await saveQuality(nitish);
    }
    await expectStatus(lot.n, 'LOT_SELECTION', 'after sample 1');
  });
});

test('2. Sample Selection: Pass / Fail / Pass for Cook', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('2 selection', async (lot) => {
    if (lot.kind === 'park') { await expectStatus(lot.n, 'LOT_SELECTION'); return; }
    await admin.goto(`${UI}/paddy-sample-reports`);
    await admin.waitForLoadState('networkidle').catch(() => {});
    await admin.getByRole('button', { name: /Sample Selection/ }).click();
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    const done = admin.waitForResponse((x) => x.url().includes('/lot-selection') && x.request().method() === 'POST');
    if (lot.kind === 'fail') {
      await r.getByRole('button', { name: /Fail/ }).click();
      await admin.getByPlaceholder(/reason for failing/).fill('e2e fail');
      await admin.getByRole('button', { name: 'Yes (Fail Lot)' }).click();
    } else if (lot.kind === 'cook') {
      await r.getByRole('button', { name: /Pass for Cook/ }).click();
    } else {
      await r.getByRole('button', { name: '✅ Pass' }).click();
    }
    expect((await done).status()).toBe(200);
    const want = { fail: 'FAILED', cook: 'COOKING_REPORT' }[lot.kind] || 'FINAL_REPORT';
    await expectStatus(lot.n, want, 'after selection');
  });
});

test('2a. Resample: Re-sample, assign supervisor, sample 2, Pass again', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('2a resample', async (lot) => {
    await openReports(admin, /Final Pass Lots/);
    let done = admin.waitForResponse((x) => x.url().includes('/lot-selection') && x.request().method() === 'POST');
    await rowOf(admin, lot.n).getByRole('button', { name: 'Re-sample' }).click();
    expect((await done).status()).toBe(200);
    await expectStatus(lot.n, 'STAFF_ENTRY', 'after Re-sample');
    await admin.getByRole('button', { name: /Resample Allotment/ }).click();
    await rowOf(admin, lot.n).locator('select').selectOption({ label: 'Nitish Kumar' });
    done = admin.waitForResponse((x) => x.request().method() === 'PUT' && x.url().includes('/api/sample-entries/'));
    await rowOf(admin, lot.n).getByRole('button', { name: 'Assign' }).click();
    expect((await done).status()).toBe(200);
    await openSampleEntry(nitish, 'LOCATION SAMPLE');
    await rowOf(nitish, lot.n).getByRole('button', { name: /^Next/ }).click();
    await fullQuality(nitish, { moisture: '14', grains: '144', cutting: '4', bend: '4', mix: '4', sk: '4', kandu: '4', oil: '4' });
    await saveQuality(nitish);
    const row = await expectStatus(lot.n, 'LOT_SELECTION', 'after sample 2');
    const q = await db.query('select jsonb_array_length(quality_attempt_details::jsonb) c from sample_entries where id = $1', [row.id]);
    expect(q.rows[0].c, 'two samples stored').toBe(2);
    await admin.goto(`${UI}/paddy-sample-reports`);
    await admin.waitForLoadState('networkidle').catch(() => {});
    await admin.getByRole('button', { name: /Sample Selection/ }).click();
    await admin.getByRole('button', { name: /Resample Pending/ }).click();
    done = admin.waitForResponse((x) => x.url().includes('/lot-selection') && x.request().method() === 'POST');
    await rowOf(admin, lot.n).getByRole('button', { name: '✅ Pass' }).click();
    expect((await done).status()).toBe(200);
    await expectStatus(lot.n, 'FINAL_REPORT', 'after resample Pass');
  }, { only: (l) => l.kind === 'resample' });
});

test('2b. Cooking Book: supervisor adds Cooking Done By, admin adds the report (Pass)', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('2b cooking', async (lot) => {
    await nitish.goto(`${UI}/cooking-book`);
    await nitish.waitForLoadState('networkidle').catch(() => {});
    await rowOf(nitish, lot.n).getByRole('button', { name: /Add Cooking Done By/ }).click();
    await wait(nitish, 900);
    await nitish.locator('select:visible').last().selectOption({ index: 1 });
    const a = nitish.waitForResponse((x) => x.url().includes('/cooking-report') && x.request().method() === 'POST');
    await confirmSave(nitish);
    expect((await a).status()).toBe(201);
    await openReports(admin, /Cooking Book/);
    await rowOf(admin, lot.n).getByRole('button', { name: 'Add Report' }).click();
    await wait(admin, 900);
    await admin.locator('select:visible').last().selectOption({ label: 'Pass' });
    await admin.getByText('Harish', { exact: true }).last().click();
    const b = admin.waitForResponse((x) => x.url().includes('/cooking-report') && x.request().method() === 'POST');
    await confirmSave(admin);
    expect((await b).status()).toBe(201);
    await expectStatus(lot.n, 'FINAL_REPORT', 'after cooking report Pass');
  }, { only: (l) => l.kind === 'cook' });
});

test('3. Final Pass Lots: Add Offer (some lots), Add Final price, Cancel', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('3 final price', async (lot) => {
    await openReports(admin, /Final Pass Lots/);
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    if (lot.kind === 'cancel') {
      await r.getByRole('button', { name: 'Cancel' }).click();
      await wait(admin, 600);
      await admin.getByPlaceholder('Enter reason for cancellation...').fill('e2e cancel');
      const gone = admin.waitForResponse((x) => x.request().method() !== 'GET' && x.url().includes('/api/sample-entries'));
      await admin.getByRole('button', { name: 'Confirm Cancel' }).click();
      expect((await gone).status()).toBeLessThan(300);
      await expectStatus(lot.n, 'CANCELLED', 'after Cancel');
      const c = await db.query('select cancel_remarks from sample_entries where lower(party_name) = lower($1)', [party(lot.n)]);
      expect(c.rows[0].cancel_remarks).toContain('e2e cancel');
      return;
    }
    if (lot.offer) {
      await r.getByRole('button', { name: 'Add Offer' }).click();
      await wait(admin, 600);
      await admin.getByPlaceholder('Rate').fill('1900');
      await admin.getByPlaceholder('Sute value').fill('5');
      await admin.getByPlaceholder('Moisture %').fill('14');
      const d = admin.waitForResponse((x) => x.url().includes('/offering-price') && x.request().method() === 'POST');
      await admin.getByRole('button', { name: 'Save Offering Price' }).click();
      expect((await d).status()).toBe(200);
      await wait(admin, 800);
    }
    await rowOf(admin, lot.n).getByRole('button', { name: 'Add Final' }).click();
    await wait(admin, 600);
    await admin.getByPlaceholder('Rate').fill('2000');
    await admin.getByPlaceholder('Sute').fill('5');
    await admin.getByPlaceholder('Moisture %').fill('14');
    const done = admin.waitForResponse((x) => x.url().includes('/final-price') && x.request().method() === 'POST');
    await admin.getByRole('button', { name: 'Save Final Price' }).click();
    expect((await done).status()).toBe(200);
    await expectStatus(lot.n, 'LOT_ALLOTMENT', 'after final price');
  }, { only: (l) => flows(l) || l.kind === 'cancel' });
});

test('4. Loading Lots: Fill Values (hamali, brokerage, LF)', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('4 fill values', async (lot) => {
    await openReports(admin, /Loading Lots/);
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    await r.getByRole('button', { name: 'Fill Values' }).click();
    await wait(admin, 600);
    await admin.getByPlaceholder('Enter hamali').fill('2');
    await admin.getByPlaceholder('Enter brokerage').fill('10');
    await admin.getByPlaceholder('Enter LF').fill('1');
    await admin.getByRole('button', { name: 'Save Values' }).click();
    await expect(admin.getByText(/Values saved successfully/)).toBeVisible({ timeout: 10000 });
  }, { only: flows });
});

test('5. Manager: Allot Supervisor', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('5 allot supervisor', async (lot) => {
    await openReports(manager, /Loading Lots/);
    await manager.getByRole('button', { name: /^Allot Supervisor/ }).click();
    await wait(manager, 1200);
    const r = rowOf(manager, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    await r.locator('select').selectOption({ index: 1 });
    const done = manager.waitForResponse((x) => x.url().includes('/lot-allotment') && x.request().method() === 'POST');
    await r.getByRole('button', { name: /Assign|Allot/ }).click();
    expect((await done).status()).toBe(201);
    await expectStatus(lot.n, 'PHYSICAL_INSPECTION', 'after allotment');
  }, { only: flows });
});

// ---- the loading samplings: Lot Avg -> Nit Avg -> Half Lorry -> Full Avg (bags) -> Balanced Lot -------
for (const [i, kind] of ['Lot Avg', 'Nit Avg', 'Half Lorry', 'Full Avg Lorry', 'Balanced Lot'].entries()) {
  test(`6.${i + 1} Supervisor (nitish): ${kind} sampling, then admin approves`, async () => {
    test.setTimeout(90 * 60 * 1000);
    await stage(`6.${i + 1} ${kind}`, async (lot) => {
      await nitish.goto(`${UI}/physical-inspection`);
      await nitish.waitForLoadState('networkidle').catch(() => {});
      await wait(nitish, 800);
      const r = rowOf(nitish, lot.n);
      await expect(r).toBeVisible({ timeout: 15000 });
      if (kind === 'Balanced Lot') {
        await r.getByRole('button', { name: /Trip/ }).click();
        await wait(nitish, 500);
        await nitish.getByRole('button', { name: '⚖️ Balanced Lot' }).first().click();
      } else {
        await r.getByRole('button', { name: i === 0 ? 'Add Lorry Load' : 'Add Sample' }).click();
        await wait(nitish, 600);
        if (i === 0) await nitish.locator('select:visible').first().selectOption({ index: 1 });
        else if (i === 1) await nitish.getByPlaceholder('ENTER LORRY NUMBER').last().fill(lorryNo(lot.n));
        await nitish.getByRole('button', { name: 'Submit' }).last().click();
      }
      await wait(nitish, 900);
      const done = nitish.waitForResponse((x) => x.url().includes('/physical-inspection') && x.request().method() === 'POST');
      await fillSamplingAndSave(nitish);
      expect((await done).status()).toBe(201);
      await wait(nitish, 600);
    }, { only: flows });
    await approveAllLoadingQuality();
  });
}

test('7. Manager: link the rate to the lorry, then Complete Lot', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('7 link rate+complete', async (lot) => {
    await openReports(manager, /Loading Lots/);
    await manager.getByRole('button', { name: /Allotted Loading Lots/ }).click();
    await wait(manager, 1200);
    await turnToPage(manager, lot.n);
    const r = rowOf(manager, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    await r.getByRole('button', { name: /Trip/ }).click();
    await wait(manager, 600);
    await manager.getByText('Add Final Rate').first().click();
    await wait(manager, 1200);
    await manager.getByRole('button', { name: 'Link Rate' }).first().click();
    await expect(manager.getByText(/Patti Rate manually linked/)).toBeVisible({ timeout: 10000 });
    await manager.getByRole('button', { name: 'Close', exact: true }).last().click();
    await wait(manager, 600);
    await openReports(manager, /Loading Lots/);
    await manager.getByRole('button', { name: /Allotted Loading Lots/ }).click();
    await wait(manager, 1200);
    await turnToPage(manager, lot.n);
    await rowOf(manager, lot.n).getByRole('button', { name: /Completed/ }).click();
    await wait(manager, 600);
    const done = manager.waitForResponse((x) => x.url().includes('/complete-loading'));
    await manager.getByRole('button', { name: 'Complete Lot' }).click();
    expect((await done).status()).toBe(200);
    await expectStatus(lot.n, 'INVENTORY_ENTRY', 'after Complete Lot');
  }, { only: flows });
});

async function openInTransit(p, lot) {
  await p.goto(`${UI}/arrivals`);
  await p.waitForLoadState('networkidle').catch(() => {});
  await wait(p, 1000);
  await p.locator('select:visible').first().selectOption({ label: '100 records' }).catch(() => {});
  await wait(p, 600);
  await expect(rowOf(p, lot.n)).toBeVisible({ timeout: 15000 });
}
async function enterGodown(lot) {
  await rowOf(inventory, lot.n).getByRole('button', { name: /Godown/ }).click();
    await wait(inventory, 600);
    await inventory.locator('select:visible').filter({ hasText: '-- Select Destination --' }).selectOption({ label: 'Kunchinittu' });
    await inventory.locator('select:visible').filter({ hasText: 'Choose Warehouse' }).selectOption({ index: 1 });
    await inventory.locator('select:visible').filter({ hasText: 'Choose Kunchinittu' }).selectOption({ index: 1 });
    const g = inventory.waitForResponse((x) => x.url().includes('/place') && x.request().method() === 'POST');
    await inventory.getByRole('button', { name: 'Save Godown' }).click();
    expect((await g).status()).toBe(200);
    await wait(inventory, 800);
}
async function enterWb(lot) {
    await rowOf(inventory, lot.n).getByRole('button', { name: /WB/ }).first().click();
    await wait(inventory, 700);
    await inventory.locator('select:visible').filter({ hasText: 'Select Weight Bridge' }).selectOption({ index: 1 });
    await inventory.getByPlaceholder('WB number').fill(`WB${2000 + lot.n}`);
    await inventory.getByPlaceholder('Gross Weight').fill('38000');
    await inventory.getByPlaceholder('Tare Weight').fill('500');
    await inventory.getByText('No', { exact: true }).last().click();
    const w = inventory.waitForResponse((x) => x.url().includes('/wb') && x.request().method() === 'POST');
    await inventory.getByRole('button', { name: 'Save Weight Bridge' }).click();
    expect((await w).status()).toBe(200);
    await wait(inventory, 600);
}
async function reject(p, button) {
  await button.click();
  await p.getByPlaceholder('Enter rejection reason...').fill('e2e reject');
  const done = p.waitForResponse((x) => x.url().includes('/reject-') && x.request().method() !== 'GET');
  await p.getByRole('button', { name: 'Confirm Reject' }).click();
  expect((await done).status()).toBe(200);
  await wait(p, 800);
}

test('8. Arrivals (inventory): Godown + weighbridge for each lorry', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('8 godown+wb', async (lot) => {
    await openInTransit(inventory, lot);
    await enterGodown(lot);
    await enterWb(lot);
  }, { only: flows });
});

test('8b. Admin rejects the Godown, inventory enters it again', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('8b reject godown', async (lot) => {
    await openInTransit(admin, lot);
    await reject(admin, rowOf(admin, lot.n).getByRole('button', { name: /✖ Reject/ }).first());
    const r = await db.query('select "placeStatus" s, "placeRejectReason" why from lorry_transit_details where sample_entry_id = $1', [(await lotRow(lot.n)).id]);
    expect(r.rows[0].s, 'godown is removed after reject').toBe('none');
    expect(r.rows[0].why, 'reason kept').toBe('e2e reject');
    await openInTransit(inventory, lot);
    await enterGodown(lot);
  }, { only: (l) => l.kind === 'reject' });
});

test('9. Arrivals (admin): approve Godown, approve weighbridge, mill quality sampling', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('9 approve godown', async (lot) => {
    await admin.goto(`${UI}/arrivals`);
    await admin.waitForLoadState('networkidle').catch(() => {});
    await wait(admin, 1000);
    await admin.locator('select:visible').first().selectOption({ label: '100 records' }).catch(() => {});
    await wait(admin, 600);
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    const done = admin.waitForResponse((x) => x.url().includes('/approve-place'));
    await r.getByRole('button', { name: /^✅ Approve( Godown)?$/ }).click();
    expect((await done).status()).toBe(200);
    await wait(admin, 800);
  }, { only: flows });
  await stage('9a reject WB+redo', async (lot) => {
    const bmb = async (p) => {
      await p.goto(`${UI}/arrivals`);
      await p.waitForLoadState('networkidle').catch(() => {});
      await p.getByRole('button', { name: /Band Mall Book/ }).click();
      await wait(p, 1500);
      await p.getByPlaceholder(/Search Party/).fill(party(lot.n));
      await wait(p, 1200);
      return rowOf(p, lot.n);
    };
    const row = await bmb(admin);
    admin.once('dialog', (d) => d.accept('e2e reject'));   // this screen asks with a browser prompt
    const gone = admin.waitForResponse((x) => x.url().includes('/reject-wb'));
    await row.getByRole('button', { name: /Reject WB/ }).click();
    expect((await gone).status()).toBe(200);
    await wait(admin, 800);
    const r = await db.query('select "wbStatus" s from lorry_transit_details where sample_entry_id = $1', [(await lotRow(lot.n)).id]);
    expect(r.rows[0].s, 'weighbridge status after reject').toBe('rejected');
    await bmb(inventory);
    await enterWb(lot);
  }, { only: (l) => l.kind === 'reject' });
  await stage('9 approve WB', async (lot) => {
    await admin.goto(`${UI}/arrivals`);
    await admin.waitForLoadState('networkidle').catch(() => {});
    await admin.getByRole('button', { name: /Band Mall Book/ }).click();
    await wait(admin, 1500);
    await admin.getByPlaceholder(/Search Party/).fill(party(lot.n));
    await wait(admin, 1200);
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    await r.getByRole('button', { name: 'Approve WB' }).click();
    const done = admin.waitForResponse((x) => x.url().includes('/approve-wb'));
    await admin.getByRole('button', { name: 'Confirm Approve' }).click();
    expect((await done).status()).toBe(200);
    await wait(admin, 800);
  }, { only: flows });
});

test('10. Completed Lots: Pending Patti -> Patti saved -> Completed Patti (amounts checked)', async () => {
  test.setTimeout(90 * 60 * 1000);
  await stage('10 patti', async (lot) => {
    await openReports(admin, /Completed Lots/);
    const r = rowOf(admin, lot.n);
    await expect(r).toBeVisible({ timeout: 15000 });
    await r.getByRole('button', { name: 'Patti', exact: true }).click();
    await wait(admin, 1200);
    const body = await admin.locator('body').innerText();
    // 37,500 net - (5 x 500 bags) = 35,000 -> 35,000 / 75 x 2,000 = 9,33,333 ; hamali 1,000 ; LF 500 ; DF 150
    expect(body).toMatch(/9,33,333/);
    expect(body).toMatch(/9,38,433/);
    const done = admin.waitForResponse((x) => x.url().includes('/patti') && x.request().method() === 'POST');
    await admin.getByRole('button', { name: /Save & Complete Mill Patti/ }).click();
    expect((await done).status()).toBeLessThan(300);
    await wait(admin, 1000);
    await openReports(admin, /Completed Lots/);
    await admin.getByRole('button', { name: /Completed Patti/ }).first().click();
    await wait(admin, 1200);
    await expect(rowOf(admin, lot.n), 'lot is listed under Completed Patti').toBeVisible({ timeout: 15000 });
  }, { only: flows });
});

test('11. final check of every lot (database read) and tab counts', async () => {
  const exp = { full: null, fail: 'FAILED', cancel: 'CANCELLED', cook: null, park: 'LOT_SELECTION' };
  const lines = [];
  for (const l of LOTS) {
    const row = await lotRow(l.n);
    lines.push(`lot ${String(l.n).padStart(2)} ${l.kind.padEnd(6)} ${l.entry.padEnd(8)} -> ${row ? row.workflow_status : 'MISSING'}`);
    if (exp[l.kind]) expect(row.workflow_status).toBe(exp[l.kind]);
  }
  notes.push(`final statuses:\n${lines.join('\n')}`);

  // read back: what is stored must be what was typed on the screens
  for (const l of LOTS.filter(flows)) {
    if (Object.values(grid[l.n] || {}).some((v) => String(v).startsWith('FAIL'))) continue;
    const id = (await lotRow(l.n)).id;
    const one = async (sql) => (await db.query(sql, [id])).rows[0] || {};
    const same = (got, want, what) => {
      for (const [k, v] of Object.entries(want)) {
        const g = got[k];
        const eq = typeof v === 'number' ? g !== null && g !== undefined && Number(g) === v : g === v;
        expect.soft(eq, `lot ${l.n} ${what}.${k}: typed ${v}, stored ${g}`).toBe(true);
      }
    };
    same(await one('select * from sample_entries where id = $1'), { bags: 500, variety: 'Sum25 Rnr', location: 'Manvi', broker_name: 'Broker A' }, 'lot');
    same(await one('select * from quality_parameters where sample_entry_id = $1'), { moisture: 14, grains_count: 144, cutting_2: 4, bend_2: 4, mix_raw: '4', sk_raw: '4', kandu_raw: '4', oil_raw: '4' }, 'quality');
    same(await one('select * from sample_entry_offerings where sample_entry_id = $1'), { final_base_rate: 2000, final_sute: 5, moisture_value: 14 }, 'price');
    same(await one('select * from lorry_transit_details where sample_entry_id = $1'), { wbNo: `WB${2000 + l.n}`, grossWeight: 38000, tareWeight: 500, netWeight: 37500, wbStatus: 'approved', placeStatus: 'approved' }, 'weighbridge');
    same(await one('select * from patti_records where sample_entry_id = $1'), { hamali_rate: 2, hamali_amount: 1000, brokerage_rate: 10, brokerage_amount: 3750, lf_rate: 1, lf_amount: 500, less_df: 150, total_amount: 933333, grand_total: 938433 }, 'patti');
    const stages = await one('select sampling_stages s, lorry_number from physical_inspections where sample_entry_id = $1');
    for (const k of ['lot_avg', 'nit_avg', 'half_lorry', 'full_avg', 'balanced_lot']) {
      same((stages.s || {})[k] || {}, { grainsCount: 144, cutting1: 1, cutting2: 4, bend1: 1, bend2: 4, mix: '4', sk: '4', kandu: '4', oil: '4', approvalStatus: 'approved' }, `sampling ${k}`);
    }
    expect.soft(stages.lorry_number, `lot ${l.n} lorry number`).toBe(lorryNo(l.n));
  }
  const failed = [];
  for (const l of LOTS) for (const [s, v] of Object.entries(grid[l.n] || {})) if (String(v).startsWith('FAIL')) failed.push(`lot ${l.n} ${s}: ${v}`);
  expect(failed, 'stage failures').toEqual([]);
});
