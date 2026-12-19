// Build frontend/dist first. Run with node --test tests/oee-workspace.browser.cjs.
// Playwright can be supplied from a separate QA installation via PLAYWRIGHT_DIR.
// Every browser request is intercepted, including the simulated API.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright');
const dist = path.resolve(process.env.PAK_TEST_DIST || path.join(__dirname, '../dist'));
const source = fs.readFileSync(path.join(__dirname, '../src/compatibility.ts'), 'utf8');
const capabilities = [...source.split('requiredCapabilities = [')[1].split(']')[0].matchAll(/'([^']+)'/g)].map(x => x[1]);
const user = { id: 'planner', role: 'planner', code: 'QA', name: 'آزمایشی', specialty: '' };
const origin = 'http://127.0.0.1:55335';
const listing = (items, size = 25) => ({ items: items.slice(0, size), total: items.length, page: 1, pageSize: size, totalPages: Math.ceil(items.length / size) });
const line = {
  id: 'L', active: true, code: 'L1', name: 'خط نمونه', version: 1, assetId: 'machine0', hall: 'فرایند',
  profiles: [{ id: 'p', name: 'شیر', idealRate: 10 }],
  components: Array.from({ length: 100 }, (_, i) => ({ id: 'c' + i, name: 'جزء ' + i, assetId: 'machine' + (i + 1) }))
};
const metrics = { warnings: [], total: 1000, runMinutes: 480 };

async function workspace(t) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  const errors = [], writes = [], assetQueries = [], previews = [];
  let release, saved, dayRequests = 0;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(async () => { release(); await browser.close(); assert.deepEqual(errors, []); });
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1366, height: 960 } });
  page.setDefaultTimeout(7500);
  page.on('pageerror', err => errors.push(err.message));
  page.on('dialog', d => d.dismiss());
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (!p.startsWith('/api/')) {
      const file = path.resolve(dist, p === '/' ? 'index.html' : p.slice(1));
      return file.startsWith(dist + path.sep) && fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    }
    let json;
    switch (p) {
      case '/api/health':
        json = { status: 'ok', apiVersion: 8, databaseProvider: 'postgresql', databaseVersionNum: 180006, schemaVersion: 13, capabilities, productionAccepted: true };
        break;
      case '/api/auth/me': json = { user, csrfToken: 'synthetic' }; break;
      case '/api/bootstrap': json = { locations: ['فرایند'], locationAreas: [], assets: [], people: [], parts: [], specialties: [], catalogPaging: true, assetLines: [] }; break;
      case '/api/oee/lines': json = listing([line]); break;
      case '/api/oee/day':
        dayRequests++;
        saved ??= {
          id: 's', version: 1, lineId: line.id, lineSnapshot: line, state: 'draft', note: 'original',
          products: [{ profileId: 'p', total: 1000, rejected: 0 }], workDate: url.searchParams.get('date'),
          shift: 'morning', start: '08:00', end: '16:00', stops: [], metrics
        };
        json = { line, sheets: [saved] };
        if (saved.version === 2) await gate;
        break;
      case '/api/oee/preview':
        previews.push(req.postDataJSON());
        json = { metrics: { ...metrics, total: previews.at(-1).products[0].total } };
        break;
      case '/api/oee/sheets': {
        const input = req.postDataJSON();
        writes.push(input);
        if (input.version !== saved.version) return route.fulfill({ status: 409, json: { error: 'Conflict' } });
        saved = { ...saved, ...input, version: saved.version + 1, metrics };
        json = saved;
        break;
      }
      case '/api/catalog/assets': {
        const ids = (url.searchParams.get('ids') || 'other').split(',');
        assetQueries.push(ids);
        if (url.searchParams.get('ids') === 'other') await gate;
        json = listing(ids.map(id => ({ id, code: id, name: 'دستگاه', hall: 'فرایند', active: true })), Number(url.searchParams.get('pageSize') || 25));
        break;
      }
      default: return route.fulfill({ status: 404, json: { error: 'Unexpected request ' + p } });
    }
    return route.fulfill({ json });
  });
  await page.goto(origin + '/#oee');
  await page.locator('select[aria-label="خط"]').selectOption('L');
  const note = page.locator('textarea').first();
  await note.waitFor();
  const settings = page.getByRole('button', { name: 'تعریف و تنظیمات خط' });
  return { page, settings, note, writes, release, assetQueries, previews, dayCount: () => dayRequests };
}

test('formatting a count preserves the calculated preview without a duplicate request', async t => {
  const { page, previews } = await workspace(t);
  const cards = page.getByText('کارکرد محاسباتی (ساعت:دقیقه)', { exact: true });
  const total = page.getByLabel('کل تولید (عدد)', { exact: true });
  await cards.waitFor();
  await page.waitForTimeout(1000);
  const count = previews.length;
  await total.fill('1,000');
  await page.waitForTimeout(950);
  assert.equal(await cards.count(), 1);
  assert.equal(previews.length, count);
  await total.fill('۱٬۰۰۰');
  assert.equal(await cards.count(), 1);
  await total.fill('1,00');
  assert.equal(await cards.count(), 0);
  await total.fill('۱٬۰۰۱');
  await cards.waitFor();
  assert.equal(previews.at(-1).products[0].total, 1001);
});

test('second edit survives saving, uses the acknowledged version and clears the dirty guard on success', async t => {
  const { page, note, writes, release, settings, dayCount } = await workspace(t);
  const draft = page.getByRole('button', { name: 'ذخیره پیش‌نویس' });
  await note.fill('A');
  await draft.click();
  await page.waitForFunction(() => !document.querySelector('textarea').matches(':disabled'));
  await note.fill('B');
  release();
  await page.waitForTimeout(350);
  assert.equal(await note.inputValue(), 'B');
  assert.equal(await settings.isDisabled(), true);
  assert.equal(dayCount(), 1);
  await draft.click();
  await page.waitForFunction(() => !document.querySelector('textarea').matches(':disabled'));
  assert.deepEqual(writes.map(r => [r.note, r.version]), [['A', 1], ['B', 2]]);
  assert.equal(await settings.isEnabled(), true);
});

test('the 101 linked asset labels are shown in bounded catalog requests', async t => {
  const { page, settings, assetQueries, release } = await workspace(t);
  await settings.click();
  const pickers = page.locator('.picker-selected');
  await pickers.last().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.picker-selected')].every(b => b.innerText.includes('دستگاه')));
  assert.equal(await pickers.count(), 101);
  assert.match(await pickers.last().innerText(), /machine100/);
  assert.deepEqual(assetQueries.map(ids => ids.length).sort((a, b) => a - b), [1, 100]);
  assert.equal(new Set(assetQueries.flat()).size, 101);
  await pickers.last().click();
  const selection = page.waitForRequest(r => new URL(r.url()).searchParams.get('ids') === 'other');
  const hydrated = page.waitForResponse(r => new URL(r.url()).searchParams.get('ids') === 'other');
  await page.locator('.picker-list').getByRole('button', { name: /other — دستگاه/ }).click();
  await selection;
  // A slow validation response must not erase the selected label.
  const labelWhileLoading = await pickers.last().innerText();
  release();
  await hydrated;
  assert.match(labelWhileLoading, /other/);
  await page.waitForFunction(() => [...document.querySelectorAll('.picker-selected')].at(-1).innerText.includes('other'));
  assert.match(await pickers.last().innerText(), /other/);
});
