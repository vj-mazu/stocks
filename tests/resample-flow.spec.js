// Live test of the whole RESAMPLE flow, 10 lots, everything entered through the screens (nothing is
// inserted into the database by the test). Only two samples exist per lot: sample 1 and sample 2.
//
// Run ONLY against a test database. Needs the server on :5055 (DB mother_india_flowtest) and the
// web app on :3055, with users  admin / admin123  and  nitish / admin123  (location staff),
// brokers "Broker A", variety "Sum25 Rnr".
//
//   npx playwright test tests/resample-flow.spec.js --project=chromium
//
// Flow per lot:
//   admin   : new Mill sample + sample 1 quality (full)        -> LOT_SELECTION
//   admin   : Sample Selection > Pass                           -> FINAL_REPORT
//   admin   : Final Pass Lots > Re-sample                       -> back to STAFF_ENTRY (decision FAIL)
//   admin   : Final Pass Lots > Resample Allotment > assign Nitish
//   nitish  : Location Sample > Next > sample 2                 -> LOT_SELECTION, 2 samples
//   admin   : Sample Selection > Resample Pending > decision
const { test, expect } = require('@playwright/test');
const { createRequire } = require('module');
const path = require('path');

const requireFromServer = createRequire(path.join(__dirname, '..', 'server', 'package.json'));
const { Client } = requireFromServer('pg');

const UI = process.env.UI_URL || 'http://localhost:3055';
const DB = 'mother_india_flowtest';
const RUN = Date.now().toString().slice(-5);

// What sample 2 looks like for each lot.
const LOTS = [
  { n: 1, kind: '100g', decision: 'Pass' },
  { n: 2, kind: '100g', decision: 'Pass for Cook', doubleClick: true },
  { n: 3, kind: '100g', decision: 'Fail' },
  { n: 4, kind: '100g', decision: null },
  { n: 5, kind: '100g+strayCutting', decision: 'Pass' },     // the Harish case: a lone "1" typed in Cutting
  { n: 6, kind: '100g+strayCutting', decision: null },
  { n: 7, kind: '100g+strayBend', decision: null },
  { n: 8, kind: '100g+strayBoth', decision: 'Fail' },
  { n: 9, kind: 'full', decision: 'Pass' },
  { n: 10, kind: 'full', decision: null }
];
const party = (n) => `Flow${RUN}-${String(n).padStart(2, '0')}`;

let browser;
let admin;
let nitish;
let db;
const problems = [];
const results = [];

async function login(page, username) {
  await page.goto(`${UI}/login`);
  await page.getByPlaceholder('Enter your username').fill(username);
  await page.getByPlaceholder('Enter your password').fill('admin123');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 });
}

function watch(page, who) {
  page.on('pageerror', (e) => problems.push(`${who}: script error: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${who}: server ${r.status()} ${r.request().method()} ${r.url()}`);
  });
}

const confirmCreate = (p) => p.getByRole('button', { name: 'Save', exact: true }).last().click();

async function openSampleEntry(page, tab) {
  await page.goto(`${UI}/sample-entry`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.getByRole('button', { name: new RegExp(`^${tab}`) }).click();
}

// ---- admin steps -------------------------------------------------------------------------------
async function createMillLot(n) {
  await admin.goto(`${UI}/sample-entry`);
  await admin.waitForLoadState('networkidle').catch(() => {});
  await admin.getByRole('button', { name: '+ New Mill Sample' }).click();
  const sel = admin.locator('select:visible');
  await sel.nth(0).selectOption({ label: 'Broker A' });
  const txt = admin.locator('input[type=text]:visible');
  await txt.nth(0).fill('500');
  await sel.nth(1).selectOption({ label: 'Sum25 Rnr' });
  await txt.nth(1).fill(party(n));
  await txt.nth(2).fill('Manvi');
  await confirmCreate(admin);
  await expect(admin.getByText(/Are you sure you want to save this entry/)).toBeVisible();
  const created = admin.waitForResponse((r) => r.url().endsWith('/api/sample-entries') && r.request().method() === 'POST');
  await confirmCreate(admin);
  expect((await created).status()).toBe(201);
}

async function fillFullQuality(page, v) {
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
}

// Click the form's Save, then the "Are you sure" Save. Returns the status of the quality save.
async function saveQuality(page, { doubleClick = false } = {}) {
  await page.getByRole('button', { name: /^(Save|Update)( 100g)?$/ }).last().click();
  const confirmBox = page.getByText(/Are you sure you want to (save|update)/);
  if (!(await confirmBox.isVisible({ timeout: 5000 }).catch(() => false))) {
    const msg = await page.locator('[class*=otif], [role=alert], [class*=oast]').allInnerTexts();
    console.log('NO CONFIRM BOX. Screen messages:', JSON.stringify(msg));
    await page.screenshot({ path: 'test-results/no-confirm.png', fullPage: true });
  }
  await expect(confirmBox).toBeVisible();
  const statuses = [];
  page.on('response', function onResponse(r) {
    if (r.url().includes('/quality-parameters') && ['POST', 'PUT'].includes(r.request().method())) statuses.push(r.status());
  });
  const confirm = page.getByRole('button', { name: /^(Save|Update)$/ }).last();
  if (doubleClick) await confirm.dblclick({ delay: 20 }).catch(() => {});
  else await confirm.click();
  await expect.poll(() => statuses.length, { timeout: 20000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  return statuses;
}

async function adminSampleSelection(tab) {
  await admin.goto(`${UI}/paddy-sample-reports`);
  await admin.waitForLoadState('networkidle').catch(() => {});
  await admin.getByRole('button', { name: /Sample Selection/ }).click();
  if (tab) await admin.getByRole('button', { name: tab }).click();
}

async function adminPass(n) {
  await adminSampleSelection();
  const row = admin.locator('tr', { hasText: party(n) });
  await expect(row).toBeVisible({ timeout: 15000 });
  const done = admin.waitForResponse((r) => r.url().includes('/lot-selection') && r.request().method() === 'POST');
  await row.getByRole('button', { name: '✅ Pass' }).click();
  expect((await done).status()).toBe(200);
}

async function adminResample(n) {
  await admin.getByRole('button', { name: /Final Pass Lots/ }).click();
  const row = admin.locator('tr', { hasText: party(n) });
  await expect(row).toBeVisible({ timeout: 15000 });
  const done = admin.waitForResponse((r) => r.url().includes('/lot-selection') && r.request().method() === 'POST');
  await row.getByRole('button', { name: 'Re-sample' }).click();
  expect((await done).status()).toBe(200);
}

async function adminAssign(n) {
  await admin.getByRole('button', { name: /Resample Allotment/ }).click();
  const row = admin.locator('tr', { hasText: party(n) });
  await expect(row).toBeVisible({ timeout: 15000 });
  await row.locator('select').selectOption({ label: 'Nitish Kumar' });
  const done = admin.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/sample-entries/'));
  await row.getByRole('button', { name: 'Assign' }).click();
  expect((await done).status()).toBe(200);
}

// ---- nitish steps ------------------------------------------------------------------------------
async function nitishSample2(n, lot) {
  await openSampleEntry(nitish, 'LOCATION SAMPLE');
  const row = nitish.locator('tr', { hasText: party(n) });
  await expect(row).toBeVisible({ timeout: 15000 });
  await expect(row.getByRole('button', { name: /^Next/ })).toBeVisible();
  await row.getByRole('button', { name: /^Next/ }).click();

  const num = nitish.locator('input[type=number]:visible');
  if (lot.kind === 'full') {
    await fillFullQuality(nitish, { moisture: '15', grains: '150', cutting: '5', bend: '3', mix: '6', sk: '7', kandu: '8', oil: '9' });
  } else {
    await num.nth(0).fill('12');
    await num.nth(1).fill('120');
    await nitish.locator('text=WB (R) & WB (BK)').locator('xpath=..').getByText('Yes', { exact: true }).click();
    const boxes = nitish.locator('input[type=number]:visible');
    const c = await boxes.count();
    await boxes.nth(c - 3).fill('10');
    await boxes.nth(c - 2).fill('10');
    // A single digit typed in the Cutting / Bend box (the screen adds the "x" by itself)
    if (['100g+strayCutting', '100g+strayBoth'].includes(lot.kind)) await nitish.locator('input[placeholder="1×"]').nth(0).pressSequentially('1');
    if (['100g+strayBend', '100g+strayBoth'].includes(lot.kind)) await nitish.locator('input[placeholder="1×"]').nth(1).pressSequentially('2');
  }
  if (lot.kind.includes('stray')) {
    // The screen must refuse a half-filled Cutting / Bend (no confirm box, an error shows) ...
    await nitish.getByRole('button', { name: /^(Save|Update)( 100g)?$/ }).last().click();
    await expect(nitish.getByText(/are you sure you want to (save|update)/i)).toHaveCount(0);
    await expect(nitish.getByText(/required/i).first()).toBeVisible({ timeout: 4000 });
    // ... and after the user clears the stray digit the 100g saves normally.
    const boxes2 = nitish.locator('input[placeholder="1×"]');
    for (let i = 0; i < await boxes2.count(); i++) await boxes2.nth(i).fill('');
  }
  return saveQuality(nitish, { doubleClick: !!lot.doubleClick });
}

// ---- database checks (read only) ---------------------------------------------------------------
async function lotRow(n) {
  const r = await db.query(
    `select workflow_status, lot_selection_decision, entry_type, quality_report_attempts,
            quality_attempt_details as attempts
       from sample_entries where party_name = $1`, [party(n)]);
  return r.rows[0];
}
const blank = (v) => v === null || v === undefined || String(v).trim() === '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser: b }) => {
  browser = b;
  db = new Client({ host: 'localhost', port: 5432, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: DB });
  await db.connect();
  admin = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
  nitish = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage();
  watch(admin, 'admin');
  watch(nitish, 'nitish');
  await login(admin, 'admin');
  await login(nitish, 'nitish');
});

test.afterAll(async () => {
  console.log('\n===== RESAMPLE FLOW RESULTS =====');
  for (const line of results) console.log(line);
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'No script errors and no server errors during the whole run.');
  await db.end();
});

for (const lot of LOTS) {
  test(`lot ${lot.n}: ${lot.kind}${lot.decision ? ` -> ${lot.decision}` : ''}`, async () => {
    test.setTimeout(4 * 60 * 1000);
    const n = lot.n;

    // 1. admin: new Mill sample + sample 1 (full quality)
    await createMillLot(n);
    await openSampleEntry(admin, 'MILL SAMPLE');
    const millRow = admin.locator('tr', { hasText: party(n) });
    await expect(millRow).toBeVisible({ timeout: 15000 });
    await millRow.getByRole('button', { name: /^Next/ }).click();
    await fillFullQuality(admin, { moisture: '14', grains: '144', cutting: '4', bend: '4', mix: '4', sk: '4', kandu: '4', oil: '4' });
    expect((await saveQuality(admin))[0]).toBeLessThan(300);
    let row = await lotRow(n);
    expect(row.workflow_status, 'after sample 1').toBe('LOT_SELECTION');
    expect(row.attempts).toHaveLength(1);
    const SAMPLE1_KEYS = ['moistureRaw', 'grainsCountRaw', 'cutting1Raw', 'cutting2Raw', 'bend1Raw', 'bend2Raw', 'mixRaw', 'skRaw', 'kanduRaw', 'oilRaw'];
    const sample1Before = Object.fromEntries(SAMPLE1_KEYS.map((k) => [k, row.attempts[0][k]]));
    expect(String(sample1Before.moistureRaw), 'sample 1 stored').toBe('14');

    // 2. admin: Pass -> Re-sample -> assign Nitish
    await adminPass(n);
    expect((await lotRow(n)).workflow_status, 'after Pass').toBe('FINAL_REPORT');
    await adminResample(n);
    row = await lotRow(n);
    expect(row.workflow_status, 'after Re-sample').toBe('STAFF_ENTRY');
    expect(row.lot_selection_decision).toBe('FAIL');
    await adminAssign(n);
    row = await lotRow(n);
    expect(row.entry_type, 'after assign the lot belongs to location staff').toBe('LOCATION_SAMPLE');

    // 3. nitish: sample 2
    const statuses = await nitishSample2(n, lot);
    expect(statuses.some((s) => s < 300), `sample 2 save statuses ${statuses}`).toBe(true);

    // 4. what is stored
    row = await lotRow(n);
    expect(row.attempts, 'exactly two samples').toHaveLength(2);
    const [s1, s2] = row.attempts;
    expect(Object.fromEntries(SAMPLE1_KEYS.map((k) => [k, s1[k]])), 'sample 1 untouched by sample 2').toEqual(sample1Before);
    expect(row.workflow_status, 'after sample 2').toBe('LOT_SELECTION');
    expect(row.lot_selection_decision).toBe('FAIL');
    if (lot.kind === 'full') {
      expect(Number(s2.moisture)).toBe(15);
      expect(String(s2.cutting2Raw)).toBe('5');
      expect(String(s2.mixRaw)).toBe('6');
    } else {
      expect(Number(s2.moisture)).toBe(12);
      expect(String(s2.wbRRaw)).toBe('10');
      for (const k of ['cutting1Raw', 'cutting2Raw', 'bend1Raw', 'bend2Raw', 'mixRaw', 'kanduRaw', 'oilRaw', 'skRaw']) {
        expect(blank(s2[k]), `sample 2 has no ${k} (got "${s2[k]}") - a 100g sample must stay a 100g sample`).toBe(true);
      }
    }

    // 5. nitish's screen: row shows the new status, not the red Next button
    await openSampleEntry(nitish, 'LOCATION SAMPLE');
    const nrow = nitish.locator('tr', { hasText: party(n) });
    if (lot.kind === 'full') {
      // fully done: nothing is left for the location staff, the row must not show a red Next button
      const shown = await nrow.count();
      if (shown) await expect(nrow).toContainText(/Quality Completed/);
    } else {
      await expect(nrow).toContainText(/100-Gms Completed/);
    }
    await expect(nrow.getByRole('button', { name: /^Next/ }), 'no red Next button any more').toHaveCount(0);

    // 6. admin sees it under Resample Pending
    await adminSampleSelection(/Resample Pending/);
    const arow = admin.locator('tr', { hasText: party(n) });
    await expect(arow).toBeVisible({ timeout: 15000 });
    await expect(arow.getByRole('button', { name: '✅ Pass' })).toBeVisible();

    // 7. admin decision
    let after = 'waiting for decision';
    if (lot.decision) {
      const done = admin.waitForResponse((r) => r.url().includes('/lot-selection') && r.request().method() === 'POST');
      if (lot.decision === 'Fail') {
        await arow.getByRole('button', { name: /Fail/ }).click();
        await admin.getByPlaceholder(/reason for failing/).fill('flow test');
        await admin.getByRole('button', { name: 'Yes (Fail Lot)' }).click();
      } else if (lot.decision === 'Pass') {
        await arow.getByRole('button', { name: '✅ Pass' }).click();
      } else {
        await arow.getByRole('button', { name: /Pass for Cook/ }).click();
      }
      expect((await done).status()).toBe(200);
      row = await lotRow(n);
      after = `${row.workflow_status} / ${row.lot_selection_decision}`;
      const expected = { Pass: 'PASS_WITHOUT_COOKING', 'Pass for Cook': 'PASS_WITH_COOKING', Fail: 'FAIL' }[lot.decision];
      expect(row.lot_selection_decision, 'decision stored').toBe(expected);
      expect(row.attempts, 'still exactly two samples after the decision').toHaveLength(2);
    }
    results.push(`lot ${String(n).padStart(2)}  ${lot.kind.padEnd(18)} sample2 saved OK, screen shows "${lot.kind === 'full' ? 'Quality Completed' : '100-Gms Completed'}", ${after}`);
  });
}
