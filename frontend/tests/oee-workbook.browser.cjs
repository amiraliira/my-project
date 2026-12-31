// node --test tests/oee-workbook.browser.cjs
// PLAYWRIGHT_DIR and CHROME_BIN can point to an existing local QA installation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { zip, workbook } = require('./oee-workbook-fixture.cjs');
const ts = require('typescript');
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright');

test('offline downtime workbook reader', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block', offline: true });
  const requests = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://workbook.test') {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Test</title>' });
      if (['/oeeWorkbook', '/clock24', '/oeeEntry'].includes(url.pathname)) {
        const source = readFileSync(path.join(__dirname, '../src', url.pathname.slice(1) + '.ts'), 'utf8');
        const body = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
        return route.fulfill({ contentType: 'text/javascript', body });
      }
    }
    requests.push(url.href);
    return route.abort();
  });
  await page.goto('http://workbook.test/');
  await page.evaluate(async () => { window.reader = await import('/oeeWorkbook'); });
  const parse = (data, name = '۱۴۰۴.۰۸.xlsx') => page.evaluate(async ({ bytes, name }) => {
    const file = new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], name);
    return window.reader.readWorkbook(file);
  }, { bytes: data.toString('base64'), name });

  await t.test('links sheets by relationship, pairs multiline times, and keeps monthly runtime separate', async () => {
    const name = { xml: 't="s"><v>0</v>' };
    const data = zip(workbook([
      ['کل', [[name, 'X-2', { xml: '><f>SUM(1)</f><v>45</v>' }, null, 2, null, 256]]],
      ['۳۱', [[name, 'X-2', '8:00', '9:00', 60, 'آزمون', 1]]],
      ['۲', [[name, ' x - ۲ ', '۰۷:۳۰\n١٣:٠٠', '۸:۰۰\n13:15', 45, 'الف\nب', 2], ['جمع کل', null, null, null, 45, null, 2]]],
      ['1', [[name, 'X-2']]],
    ]));
    const result = await parse(data);
    assert.deepEqual(result.days.map(d => d.date), ['2025-10-23', '2025-10-24']);
    assert.deepEqual(result.machines, [{ name: 'آزمایش', code: 'X-2', ambiguous: false, dailyMinutes: 45, dailyCount: 2, monthlyMinutes: 45, monthlyCount: 2, runtimeMinutes: 256 }]);
    assert.deepEqual(result.days[1].rows[0].events, [
      { start: '07:30', end: '08:00', minutes: 30, reason: 'الف' },
      { start: '13:00', end: '13:15', minutes: 15, reason: 'ب' },
    ]);
    assert.deepEqual(result.days[1].rows[0].issues, []);
    assert.match(result.issues.join(' '), /31/);
  });

  await t.test('preserves missing times and counts, detects overlapping events, mismatches and duplicate codes', async () => {
    const rows = [
      ['الف', 'A', 23 / 24, { xml: '><v>4.166666666666667E-2</v>' }, 120, 'نمونه', 1],
      ['ب', 'B', null, null, 10, 'متن', null],
      ['پ', 'C', '8:00\n8:20', '8:30\n9:00', 70, 'الف\nب', 2],
      ['ت', 'D', '8:00', '9:00', 40, 'علت', 2],
      ['ث', 'D ', '9:00', '10:00', 60, 'علت', 1],
      ['ج', 'E', '7:00\n\n9:00', '7:05\n8:05\n9:05', 15, 'الف\nب\nپ', 3],
    ];
    const result = await parse(zip(workbook([['30', rows], ['کل', [['الف', 'A', 10, null, 0, null, 99999]]]])), '1403-12.xlsx');
    assert.equal(result.days[0].date, '2025-03-20');
    const [a, b, c, d, duplicate, e] = result.days[0].rows;
    assert.deepEqual(a.events, [{ start: '23:00', end: '01:00', minutes: 120, reason: 'نمونه' }]);
    assert.equal(b.reason, 'متن');
    assert.equal(b.count, null);
    assert.deepEqual(b.events, []);
    for (const row of [b, c, d, duplicate, e]) assert.ok(row.issues.length);
    assert.equal(result.machines.find(m => m.code === 'D').ambiguous, true);
    assert.deepEqual(e.events.map(v => v.reason), ['الف', 'پ']);
    assert.ok(result.issues.some(v => v.includes('A') && v.includes('120') && v.includes('10')));
    assert.ok(result.issues.some(v => v.includes('کارکرد') && v.includes('99999')));
    assert.ok(result.issues.some(v => v.includes('B') && v.includes('برگه کل')));
  });

  await t.test('rejects invalid archives, invalid structure, ambiguous dates and oversized expansion', async () => {
    const sample = ['1', [['نمونه', 'X']]];
    const parts = workbook([sample]);
    for (const [file, name] of [
      [Buffer.from('bad')], [zip(parts), 'undated.xlsx'], [zip(parts), '1404.13.xlsx'],
      [zip(workbook([sample, ['۰۱', sample[1]]]))],
      [zip([...parts, ['../file', 'bad']])], [zip([...parts, parts[0]])],
      [zip([[parts[0][0], parts[0][1], { crc: 0 }], ...parts.slice(1)])],
      [zip([[parts[0][0], parts[0][1].repeat(500), { size: 12 }], ...parts.slice(1)])],
      [zip([[parts[0][0], parts[0][1].replace('</worksheet>', '<x/>'.repeat(150000) + '</worksheet>')], ...parts.slice(1)])],
      [zip([[parts[0][0], '<!DOCTYPE x [<!ENTITY x SYSTEM "https://invalid.test/">]>' + parts[0][1]], ...parts.slice(1)])],
      [zip([[parts[0][0], '<worksheet><sheetData /></worksheet>'], ...parts.slice(1)])],
      [zip([[parts[0][0], '<broken>'], ...parts.slice(1)])],
    ]) await assert.rejects(parse(file, name));
  });
  assert.deepEqual(requests, []);
});
