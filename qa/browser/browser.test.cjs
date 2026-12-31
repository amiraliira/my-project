const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('playwright/test');
const { createApi } = require('./fixtures.cjs');

const dist = process.env.PAK_QA_DIST || path.resolve(__dirname, '../../frontend/dist');
const origin = 'http://127.0.0.1:4173';
const button = (parent, name) => parent.getByRole('button', { name, exact: true });
const checkbox = (parent, name) => parent.getByRole('checkbox', { name });
let browser;

before(async () => {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build frontend/dist before running browser QA');
  browser = await chromium.launch({
    executablePath: process.env.PAK_CHROMIUM_PATH || undefined,
    args: ['--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  console.log('Chromium ' + browser.version() + ' | ' + (process.env.PAK_QA_DIST ? 'temporary build' : 'frontend/dist') + ' | intercepted synthetic API');
});
after(async () => { await browser?.close(); });

async function openApp(t, hash, options) {
  const api = createApi(options);
  const errors = [];
  const context = await browser.newContext({
    locale: 'fa-IR', timezoneId: 'Asia/Tehran', viewport: { width: 1366, height: 720 },
    serviceWorkers: 'block',
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], 'Browser errors or unexpected traffic');
  });
  context.setDefaultTimeout(7500);
  context.on('weberror', error => errors.push(error.error().message));
  // Every request ends here. Never forward even a loopback URL to a running service.
  await context.routeWebSocket('**/*', socket => {
    errors.push('Blocked WebSocket ' + socket.url());
    return socket.close();
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    try {
      assert.equal(url.origin, origin, 'Blocked external request ' + url.origin);
      if (url.pathname.startsWith('/api/')) return await route.fulfill(api.respond(request, url));
      assert.equal(request.method(), 'GET');
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      assert.match(file, /^(?:assets\/)?[a-zA-Z0-9._-]+\.(?:html|css|js|woff2|png|svg|webmanifest)$/);
      return await route.fulfill({ path: path.join(dist, file) });
    } catch (error) {
      errors.push(error.message);
      await route.abort('blockedbyclient');
    }
  });
  const page = await context.newPage();
  const now = new Date('2026-12-26T09:00:00+03:30');
  // Keep the elapsed time below the polling interval during request-count assertions.
  if (options?.orders) await page.clock.setFixedTime(now);
  else await page.clock.install({ time: now });
  await page.goto(origin + '/#' + hash);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('main')).toHaveCSS('direction', 'rtl');
  return { page, api };
}

async function weekly(t, options) {
  const { page, api } = await openApp(t, 'pm-library', options);
  const summary = page.getByRole('region', { name: 'صدور هفتگی برگه‌های PM' });
  await expect(summary).toContainText('۲ آمادهٔ صدور');
  await button(summary, 'بررسی و صدور').click();
  const dialog = page.getByRole('dialog', { name: 'صدور هفتگی برگه‌های PM' });
  await expect(dialog).toHaveCSS('direction', 'rtl');
  await expect(dialog).toContainText('هفتهٔ اول دی');
  const pump = checkbox(dialog, /انتخاب بازدید پمپ/);
  const review = button(dialog, 'بررسی و صدور ۱ برگه');
  const confirm = button(page, 'تأیید و صدور ۱ برگه');
  return { page, api, summary, dialog, pump, review, confirm };
}

test('Incompatible health response blocks authentication and workspace startup', async t => {
  const { page, api } = await openApp(t, 'pm-library', { incompatible: true });
  await expect(page.getByRole('heading', { name: 'نسخه صفحه و برنامه با هم سازگار نیستند' })).toBeVisible();
  assert.deepEqual(api.calls, ['GET /api/health']);
});

test('Technician reset and keyboard tab changes cancel slow openings without discarding form input', async t => {
  const { page } = await openApp(t, 'registration', { role: 'technician', orders: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const task = page.getByRole('button', { name: /بازرسی آزمایشی/ });
  const registration = page.getByRole('tab', { name: 'ثبت کار' });
  const pm = page.getByRole('tab', { name: /برگه‌های PM/ });
  const requests = [];
  await page.route(origin + '/api/orders/work', route => { requests.push(route); });
  await task.click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(task).toBeDisabled();
  await button(page, 'پاک کردن فرم').click();
  await expect(task).toBeEnabled();
  await button(page, 'امور محوله').click();
  await page.getByRole('combobox', { name: /محل انجام کار/ }).selectOption('سالن نمونه');
  const description = page.getByPlaceholder('شرح مختصر کار انجام‌شده…');
  await description.fill('ورودی حفظ شود');
  await expect(task).toBeEnabled();
  await task.press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  const late = { json: { id: 'work', type: 'GENERAL', hall: 'سالن نمونه', canEdit: true, participants: [], parts: [] } };
  await requests[0].fulfill(late);
  await expect(task).toBeDisabled();
  await registration.press('ArrowLeft');
  await expect(pm).toBeFocused();
  await requests[1].fulfill(late);
  await expect(page.getByText('برگه‌ای برای انجام ندارید')).toBeVisible();
  await expect(pm).toHaveAttribute('aria-selected', 'true');
  await registration.click();
  await expect(task).toBeEnabled();
  await expect(description).toHaveValue('ورودی حفظ شود');
});

test('Technician refreshes once after partial submission and reuses the saved draft for a retry', async t => {
  const { page, api } = await openApp(t, 'registration', { role: 'technician', orders: true });
  await button(page, 'امور محوله').click();
  await page.getByRole('combobox', { name: /محل انجام کار/ }).selectOption('سالن نمونه');
  await page.getByPlaceholder('شرح مختصر کار انجام‌شده…').fill('مرتب کردن ابزار');
  await page.getByRole('textbox', { name: 'ساعت شروع' }).fill('۰۸:۰۰');
  await page.getByRole('textbox', { name: 'ساعت پایان' }).fill('۰۹:۰۰');
  await expect(page.locator('.performance-content')).toHaveAttribute('aria-busy', 'false');
  const reads = ['GET /api/orders', 'GET /api/performance', 'GET /api/pm/tasks'];
  const start = api.calls.length;
  await button(page, 'ثبت و ارسال').click();
  await expect(page.getByRole('alert')).toContainText('ارسال آزمایشی ناموفق بود.');
  await expect.poll(() => api.calls.slice(start)).toContain('GET /api/performance');
  await expect(page.locator('.performance-content')).toHaveAttribute('aria-busy', 'false');
  assert.deepEqual(api.calls.slice(start).sort(), [
    'POST /api/orders', 'POST /api/orders/draft/submit', 'GET /api/orders/draft', ...reads,
  ].sort());
  const retry = api.calls.length;
  await button(page, 'ذخیره پیش‌نویس').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(button(page, 'ذخیره پیش‌نویس')).toBeDisabled();
  await expect.poll(() => api.calls.slice(retry)).toContain('GET /api/performance');
  await expect(page.locator('.performance-content')).toHaveAttribute('aria-busy', 'false');
  assert.deepEqual(api.calls.slice(retry).sort(), ['PUT /api/orders/draft', ...reads].sort());
});

test('Orders reads once after draft save and final approval updates the row and activity totals', async t => {
  const { page, api } = await openApp(t, 'orders', { orders: true });
  const totals = page.locator('.activity-report-totals');
  await expect(totals).toContainText('۰ فعالیت نهایی');
  await button(page, 'ثبت گزارش کار').click();
  const editor = page.getByRole('dialog', { name: 'ثبت گزارش کار' });
  await editor.getByRole('combobox', { name: /ماهیت کار/ }).selectOption('GENERAL');
  await editor.getByRole('combobox', { name: /محل/ }).selectOption('سالن نمونه');
  await editor.getByRole('textbox', { name: /عنوان کار/ }).fill('مرتب کردن ابزار');
  const start = api.calls.length;
  await button(editor, 'ذخیره پیش‌نویس').click();
  await expect(button(page, 'مرتب کردن ابزار')).toBeVisible();
  assert.deepEqual(api.calls.slice(start), ['POST /api/orders', 'GET /api/orders']);
  await button(page, 'بازرسی آزمایشی').click();
  const detail = page.getByRole('dialog', { name: 'جزئیات دستورکار' });
  await button(detail, 'تأیید').click();
  await detail.getByRole('textbox', { name: /نمره رئیس برای مجری نمونه/ }).fill('۰');
  const decision = api.calls.length;
  await button(detail, 'ثبت تصمیم').click();
  await expect(detail).toContainText('تکمیل نهایی');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('row', { name: /بازرسی آزمایشی/ })).toContainText('تکمیل نهایی');
  await expect(totals).toContainText('۱ فعالیت نهایی');
  await expect(totals).toContainText('۶۰ دقیقه کار');
  const changes = api.calls.slice(decision);
  for (const action of ['POST /api/orders/work/decision', 'GET /api/orders', 'GET /api/reports/activities']) {
    assert.equal(changes.filter(call => call === action).length, 1, action);
  }
});

test('PM selection skips blocked and issued visits and resets after changing weeks on mobile', async t => {
  const { page, api, dialog, pump } = await weekly(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth));
  const all = checkbox(dialog, /انتخاب همه/);
  await expect(checkbox(dialog, /تسمه/)).toBeDisabled();
  await expect(checkbox(dialog, /موتور/)).toBeDisabled();
  await all.check();
  await expect(pump).toBeChecked();
  await expect(checkbox(dialog, /فن/)).toBeChecked();
  await expect(dialog.getByRole('status')).toContainText('۲ برگه انتخاب شده');
  await dialog.getByPlaceholder('نام برگه، سالن یا سرپرست').fill('پمپ 1');
  await expect(pump).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('۱ مورد خارج از فیلتر');
  await button(dialog, 'هفتهٔ بعد').click();
  await expect(dialog).toContainText('هفتهٔ دوم دی');
  await expect(all).toBeDisabled();
  await expect(button(dialog, 'بررسی و صدور ۰ برگه')).toBeDisabled();
  await button(dialog, 'هفتهٔ جاری').click();
  await expect(dialog).toContainText('هفتهٔ اول دی');
  await expect(all).toBeEnabled();
  await expect(pump).not.toBeChecked();
  assert.deepEqual(api.issues, []);
});

test('PM preview, one-visit reassignment and cancellation precede one confirmed issue', async t => {
  const { page, api, summary, dialog, pump, review, confirm } = await weekly(t);
  await button(dialog, 'بررسی برگه').first().click();
  const preview = page.getByRole('dialog', { name: 'بررسی برگهٔ بازدید' });
  await expect(preview).toContainText('کنترل نشتی پمپ');
  await preview.getByRole('button', { name: /^تغییر سرپرست فقط برای این نوبت/ }).click();
  await preview.getByRole('button', { name: /^سرپرست جایگزین/ }).click();
  await button(preview, 'اعمال در فهرست').click();
  await pump.check();
  await review.click();
  await expect(page.getByText('سرپرست جایگزین (فقط این نوبت)')).toBeVisible();
  await button(page, 'بازگشت').click();
  await expect(confirm).toHaveCount(0);
  assert.deepEqual(api.issues, []);
  await review.click();
  await confirm.click();
  await expect(summary).toContainText('۲ صادرشده');
  await expect(pump).toBeDisabled();
  await expect(dialog.getByRole('status')).toContainText('۰ برگه انتخاب شده');
  assert.deepEqual(api.issues, [{
    date: '2026-12-26', items: [{ planId: 'pump', token: 'pump-v1', supervisorId: 'alternate' }],
  }]);
});

test('PM 409 refreshes the snapshot and requires fresh selection before retry', async t => {
  const { api, dialog, pump, review, confirm } = await weekly(t, { conflict: true });
  await pump.check();
  await review.click();
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('برنامه تغییر کرده است.');
  await expect(button(dialog, 'بررسی و صدور ۰ برگه')).toBeDisabled();
  await expect(pump).not.toBeChecked();
  assert.equal(api.issues.length, 1);
  await pump.check();
  await review.click();
  await confirm.click();
  await expect(pump).toBeDisabled();
  assert.deepEqual(api.issues, ['pump-v1', 'pump-v2'].map(token => ({
    date: '2026-12-26', items: [{ planId: 'pump', token }],
  })));
});

test('Head creates the first machine manually and its shift presets carry across midnight', async t => {
  const { page, api } = await openApp(t, 'oee', { role: 'head', emptyLines: true });
  await expect(page.getByRole('heading', { name: /هنوز دستگاهی/ })).toBeVisible();
  await expect(button(page, 'انتخاب فایل توقفات')).toBeVisible();
  await button(page, 'تعریف خط جدید').click();
  const editor = page.getByRole('dialog', { name: 'تعریف خط جدید' });
  await editor.getByLabel('کد خط').fill('QA-12');
  await editor.getByLabel('نام خط').fill('دستگاه آزمایشی');
  await editor.getByLabel('سالن', { exact: true }).fill('سالن نمونه');
  await editor.getByRole('textbox', { name: 'آغاز صبح دستگاه' }).fill('۰۶:۳۰');
  await button(editor, 'دو شیفت ۱۲ ساعته از شروع صبح').click();
  await expect(editor.getByRole('textbox', { name: 'پایان شب دستگاه' })).toHaveValue('06:30');
  await button(editor, 'ذخیره تنظیمات').click();
  await expect(page.getByRole('combobox', { name: 'خط', exact: true })).toHaveValue('manual-line');
  assert.equal(api.calls.filter(action => action === 'POST /api/oee/lines').length, 1);
  assert.equal(api.lines[0].code, 'QA-12');
  assert.deepEqual(api.lines[0].shiftTimes, {
    morning: { start: '06:30', end: '18:30' }, night: { start: '18:30', end: '06:30' },
  });
  const start = page.getByRole('textbox', { name: 'ساعت شروع شیفت' });
  const end = page.getByRole('textbox', { name: 'ساعت پایان شیفت' });
  await expect(start).toHaveValue('06:30');
  await expect(end).toHaveValue('18:30');
  await page.getByRole('tab', { name: /شیفت شب/ }).click();
  await expect(start).toHaveValue('18:30');
  await expect(end).toHaveValue('06:30');
  await expect(page.getByText('12:00', { exact: true })).toBeVisible();
  assert.deepEqual(api.previews.at(-1), {
    lineId: 'manual-line', lineVersion: 1, version: 0, workDate: '2026-12-26', shift: 'night',
    start: '18:30', end: '06:30', technicalOnly: true, stops: [], products: [],
  });
  assert.deepEqual(api.saves, []);
});

test('Planner cannot release PM and can preview and save Persian production counts without quality input', async t => {
  const { page, api } = await openApp(t, 'pm-library', { role: 'planner' });
  await expect(page.getByRole('heading', { name: 'برگه‌های بازدید', exact: true })).toBeVisible();
  await expect(button(page, 'بررسی و صدور')).toHaveCount(0);
  await button(page, 'کارکرد خطوط و OEE').click();
  await expect(page).toHaveURL(origin + '/#oee');
  await page.getByRole('combobox', { name: 'خط', exact: true }).selectOption('test-line');
  await button(page, '+ محصول').click();
  await page.getByRole('combobox', { name: /محصول ۱/ }).selectOption('test-product');
  const total = page.getByLabel('کل تولید (عدد)', { exact: true });
  await total.fill('۱٬۲۳');
  await expect(page.getByLabel(/نامنطبق|ضایعات/)).toHaveCount(0);
  const start = page.getByRole('textbox', { name: 'ساعت شروع شیفت' });
  await expect(start).toHaveCSS('direction', 'ltr');
  await start.fill('۰۷۰۰');
  await page.getByRole('textbox', { name: 'ساعت پایان شیفت' }).fill('۱۵:۰۰');
  await button(page, 'ثبت نهایی شیفت').click();
  await expect(page.getByText(/تعداد تولید.*باید عدد صحیح معتبر باشد/)).toBeVisible();
  assert.deepEqual(api.saves, []);
  assert.deepEqual(api.previews, []);
  await total.fill('۱٬۲۳۴');
  await expect(page.getByText('08:00', { exact: true })).toBeVisible();
  const payload = {
    lineId: 'test-line', lineVersion: 3, version: 0, workDate: '2026-12-26', shift: 'morning',
    start: '07:00', end: '15:00', technicalOnly: true, stops: [], products: [{ profileId: 'test-product', total: 1234, rejected: null }],
  };
  assert.deepEqual(api.previews, [payload]);
  await button(page, 'ذخیره پیش‌نویس').click();
  await expect(page.getByRole('tab', { name: /شیفت صبح.*پیش‌نویس/ })).toBeVisible();
  await button(page, 'ثبت نهایی شیفت').click();
  await expect(page.getByRole('tab', { name: /شیفت صبح.*ثبت نهایی/ })).toBeVisible();
  assert.deepEqual(api.saves, [{ ...payload, state: 'draft' }, { ...payload, version: 1, state: 'final' }]);
});

test('Downtime file previews locally, only confirmed codes are sent and clean intervals stay in the selected shift', async t => {
  const { zip, workbook } = require('../../frontend/tests/oee-workbook-fixture.cjs');
  const { page, api } = await openApp(t, 'oee', { role: 'head', emptyLines: true });
  await button(page, 'ورود از اکسل').click();
  const row = ['پرکن نمونه', 'QA-2'];
  const buffer = zip(workbook([
    ['کل', [[...row, 90, null, 3, null, 1440]]],
    ['1', [[...row, '07:30\n20:15', '08:00\n20:30', 45, 'خرابی مکانیکی\nخرابی برق', 2]]],
    ['2', [[...row, '06:30', '07:30', 45, 'آزمون مغایرت', 1]]],
  ]));
  await page.getByLabel('فایل اکسل توقفات').setInputFiles({
    name: '1405.08.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer
  });
  const match = button(page, 'تطبیق و افزودن ۱ دستگاه');
  await expect(match).toBeEnabled();
  assert.equal(api.lines.length, 0);
  page.once('dialog', d => d.dismiss());
  await match.click();
  assert.equal(api.lines.length, 0);
  page.once('dialog', d => d.accept());
  await match.click();
  await button(page, 'بررسی مغایرت').click();
  await expect(page.getByText(/زمان صحیح را دستی ثبت کنید/)).toBeVisible();
  await expect(button(page, 'انتقال به فرم این شیفت')).toHaveCount(0);
  await button(page, 'ورود از اکسل').click();
  await button(page, 'باز کردن روز').click();
  await page.getByRole('textbox', { name: 'ساعت شروع شیفت' }).fill('۰۶:۰۰');
  await page.getByRole('button', { name: /پایان ۱۲ ساعت بعد/ }).click();
  await expect(page.getByRole('textbox', { name: 'ساعت پایان شیفت' })).toHaveValue('18:00');
  await button(page, 'انتقال به فرم این شیفت').click();
  await expect(page.getByText(/۱ توقف خارج از شیفت/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'ساعت شروع توقف ۱' })).toHaveValue('07:30');
  await expect.poll(() => api.previews.at(-1)?.stops.length).toBe(1);
  assert.equal(api.previews.at(-1).workDate, '2026-10-23');
  assert.equal(api.previews.at(-1).stops[0].reason, 'خرابی مکانیکی');
  assert.equal(api.calls.filter(c => c === 'POST /api/oee/lines/import').length, 1);
  assert.deepEqual(api.saves, []);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test('OEE report exports machine metrics and opens the selected day', async t => {
  const { page } = await openApp(t, 'oee', { role: 'head' });
  await button(page, 'گزارش و سوابق').click();
  const machines = page.getByRole('region', { name: 'عملکرد دستگاه‌ها' });
  await expect(machines).toContainText('۹۵٫۸۳');
  const download = page.waitForEvent('download');
  await button(page, 'خروجی CSV برای اکسل').click();
  const file = await download;
  assert.match(file.suggestedFilename(), /\.csv$/);
  const data = fs.readFileSync(await file.path(), 'utf8');
  assert.ok(data.startsWith('\ufeff'));
  assert.match(data, /"TEST","خط آزمایشی",1,690,30,1,30,690/);
  await page.getByText('نهایی', { exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'خط', exact: true })).toHaveValue('test-line');
  await expect(page.getByRole('tab', { name: /شیفت صبح/ })).toHaveAttribute('aria-selected','true');
});
