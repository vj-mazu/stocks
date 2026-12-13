// Live browser test. Run ONLY against the test database copy (mother_india_reviewtest).
// The users 'reviewadmin' / 'reviewstaff' exist only in that copy, so this test
// cannot log in to (or change) the real database.
const { test, expect } = require('@playwright/test');

const UI = process.env.UI_URL || 'http://localhost:3055';
const API = process.env.API_URL || 'http://localhost:5055/api';
const PASSWORD = 'Review#2026';
const LOT_ID = 'ab92c3f0-387f-45f2-b106-e262082c34db';

const PAGES = [
  '/dashboard', '/arrivals', '/records', '/locations', '/ledger', '/rice-ledger',
  '/hamali', '/hamali-book', '/pending-approvals', '/sample-entry', '/rice-sample-entries',
  '/sample-entry-ledger', '/paddy-sample-reports', '/manager-sample-reports',
  '/rice-sample-reports', '/resample-allotment', '/allotting-supervisors',
  '/physical-inspection', '/cooking-book', '/inventory-entry', '/owner-financial',
  '/manager-financial', '/final-review', '/sample-workflow', '/egb-ledger',
  '/admin/users', '/admin/brokers', '/admin/varieties', '/admin/warehouses',
  '/admin/rice-stock-locations', '/admin/production', '/admin/kunchinittus',
  '/admin/weight-bridges', '/admin/packaging', '/admin/paddy-hamali', '/admin/rice-hamali'
];

async function loginInBrowser(page, username) {
  await page.goto(`${UI}/login`);
  await page.getByPlaceholder('Enter your username').fill(username);
  await page.getByPlaceholder('Enter your password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 });
}

async function authHeader(request, username) {
  const res = await request.post(`${API}/auth/login`, { data: { username, password: PASSWORD } });
  expect(res.status(), `login ${username}`).toBe(200);
  return { Authorization: `Bearer ${(await res.json()).token}` };
}

test('every screen opens for admin without crashes or server errors', async ({ page }) => {
  test.setTimeout(8 * 60 * 1000);
  let problems = [];
  page.on('pageerror', (err) => problems.push(`script error: ${err.message}`));
  page.on('response', (res) => {
    if (res.url().includes('/api/') && res.status() >= 500) {
      problems.push(`server ${res.status()}: ${res.url()}`);
    }
  });

  await loginInBrowser(page, 'reviewadmin');

  for (const path of PAGES) {
    problems = [];
    await page.goto(`${UI}${path}`);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    expect.soft(page.url(), `${path} sent us to login`).not.toContain('/login');
    expect.soft((await page.locator('body').innerText()).trim().length, `${path} is blank`).toBeGreaterThan(20);
    expect.soft(problems, `${path} had errors`).toEqual([]);
    console.log(`${problems.length ? 'PROBLEM' : 'ok     '} ${path}`);
  }
});

test('staff cannot see admin lists, approve production or save patti', async ({ request }) => {
  const admin = await authHeader(request, 'reviewadmin');
  const staff = await authHeader(request, 'reviewstaff');

  const adminList = await request.get(`${API}/sample-entries/tabs/edit-approvals`, { headers: admin });
  expect(adminList.status()).toBe(200);
  const staffList = await request.get(`${API}/sample-entries/tabs/edit-approvals`, { headers: staff });
  expect(staffList.status(), 'staff got the admin list from cache').toBe(403);

  const approve = await request.post(`${API}/rice-productions/bulk-approve`, { headers: staff, data: { productionIds: [1] } });
  expect(approve.status()).toBe(403);

  const patti = await request.post(`${API}/sample-entries/${LOT_ID}/patti`, { headers: staff, data: { grandTotal: 1 } });
  expect(patti.status()).toBe(403);
});

test('the same save sent twice at once is stored only once', async ({ request }) => {
  const admin = await authHeader(request, 'reviewadmin');
  const send = () => request.post(`${API}/sample-entries/${LOT_ID}/patti`, { headers: admin, data: { grandTotal: 100, totalAmount: 100 } });
  const statuses = (await Promise.all([send(), send()])).map((r) => r.status()).sort();
  expect(statuses).toEqual([200, 409]);
});

test('a missing photo gives "not found", not a server error', async ({ request }) => {
  const res = await request.get(`${API.replace(/\/api$/, '')}/uploads/does-not-exist.jpg`);
  expect(res.status()).toBe(404);
});
