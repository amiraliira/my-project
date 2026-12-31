// Build frontend/dist, then run node --test tests/pm-change-review.browser.cjs.
// Responses are local fixtures. Never send a real request or accept an unexpected write.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright');
const dist = path.resolve(process.env.PAK_TEST_DIST || path.join(__dirname, '../dist'));
const origin = 'http://127.0.0.1:55335';
const source = fs.readFileSync(path.join(__dirname, '../src/compatibility.ts'), 'utf8');
const capabilities = [...source.split('requiredCapabilities = [')[1].split(']')[0].matchAll(/'([^']+)'/g)].map(x => x[1]);
const chief = { id:'head', role:'head', code:'H1', name:'رئیس فنی', specialty:'', active:true };
const people = ['سرپرست پیشین', 'سرپرست جدید', 'سرپرست جایگزین'].map((name, i) => ({
 id:'team'+i, name, role:'supervisor', code:'S'+i, specialty:'مکانیک', active:true,
}));
const asset = { id:'pump', name:'پمپ فرایند', code:'P-01', hall:'فرایند', line:'', active:true };
const before = {
 id:'plan1', version:4, title:'بازدید پمپ فرایند', active:true, mappingConfirmed:true,
 startDate:'2026-12-05', supervisorId:people[0].id, assetId:asset.id,
 slots:[{month:10,week:1}], recurrence:{mode:'annual-slots'},
};
const payload = { ...before, slots:[{month:10,week:2}], reason:'تغییر هفتهٔ بازدید' };
const pending = {
 id:'proposal', operation:'edit-plan', title:before.title, entityId:before.id, version:1,
 baseVersion:4, requesterId:people[0].id, requesterName:people[0].name, createdAt:'2026-12-10T09:00:00Z',
 status:'pending', before, payload,
};
const detailPath = '/api/pm/changes/' + pending.id;
const reason = 'تأیید هفتهٔ دوم با حفظ مسئول فعلی';
const listing = items => ({ items, page:1, pageSize:25, total:items.length, totalPages:items.length ? 1 : 0 });

function detail(version, competing = false) {
 const current = { ...before, slots:competing ? [{month:10,week:3}] : before.slots, version, supervisorId:people[version === 5 ? 1 : 2].id };
 return { ...pending, planReview:{
  currentVersion:version, templateVersion:1, current, proposed:{...current,slots:payload.slots},
  proposedGroups:competing ? [] : ['calendar'], preservedGroups:['supervisor'], conflicts:competing ? ['calendar'] : [], alreadyApplied:false,
 }};
}

function expectedDecision(currentVersion, competing) {
 return { version:1, decision:'approve', reason, planReview:{ currentVersion, templateVersion:1, choices:competing ? {calendar:'proposed'} : {} } };
}

for (const competing of [false, true]) test(competing
 ? 'conflicting weeks require a fresh selection and a fresh confirmation after another edit'
 : 'chief must review a changed PM schedule again after a 409 and keep the decision reason', async () => {
 const browser = await chromium.launch({ executablePath:process.env.CHROME_BIN, headless:true });
 try {
  const page = await browser.newPage({ serviceWorkers:'block', timezoneId:'Asia/Tehran', locale:'fa-IR', reducedMotion:'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-17T09:30:00+03:30'));
  page.setDefaultTimeout(5000);
  const errors = [], decisions = [], revisions = [];
  let version = 5, approved = false;
  const conflict = 'برنامه هم‌زمان تغییر کرده است؛ دوباره بررسی کنید.';
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', async route => {
   const req = route.request(), url = new URL(req.url()), p = url.pathname;
   const block = () => { errors.push('Unexpected request '+req.method()+' '+p); return route.abort(); };
   if (url.origin !== origin) return block();
   if (req.method() === 'POST' && p === detailPath+'/decision') {
    decisions.push(req.postDataJSON());
    if (decisions.length === 1) {
     version = 6;
     return route.fulfill({ status:409, json:{error:conflict} });
    }
    if (decisions.length !== 2) return block();
    approved = true;
    return route.fulfill({json:{...pending,status:'approved',version:2,decisionReason:reason,result:{...detail(6).planReview.proposed,version:7}}});
   }
   if (req.method() !== 'GET') return block();
   if (!p.startsWith('/api/')) {
    const file = path.resolve(dist, p === '/' ? 'index.html' : p.slice(1));
    if (file.startsWith(dist+path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({path:file});
    return route.fulfill({status:404});
   }
   const reply = json => route.fulfill({json});
   switch (p) {
    case '/api/health': return reply({status:'ok',version:'2.0.0rc13',packageRevision:7,apiVersion:8,databaseProvider:'postgresql',databaseVersionNum:180006,schemaVersion:13,capabilities,productionAccepted:true});
    case '/api/auth/me': return reply({user:chief,csrfToken:'simulated'});
    case '/api/bootstrap': return reply({assets:[asset],locations:[asset.hall],locationAreas:[],assetLines:[],specialties:['مکانیک'],people,parts:[],catalogPaging:true});
    case '/api/pm/setup': return reply({today:'2026-12-17',workerEnabled:true,summary:{total:1,active:1,issued:0,ready:0,readyDueThisWeek:0,needsReview:0,supervisorBlocked:0}});
    case '/api/pm/registry/forms': return reply({...listing([]),halls:[asset.hall],periodClasses:[],families:[],summary:{totalForms:0,activeForms:0,needsEquipmentReview:0,executableForms:0,pumpGroups:0}});
    case '/api/pm/changes': return reply(listing(approved ? [] : [pending]));
    case detailPath:
     revisions.push(version);
     return reply(detail(version, competing));
    default: return block();
   }
  });

  await page.goto(origin+'/#pm-library');
  await page.getByRole('button',{name:'تأیید تغییرات',exact:true}).click();
  await page.getByRole('button',{name:'بررسی و تصمیم',exact:true}).click();
  const confirm = page.locator('input#pm-confirm-review');
  const note = page.locator('.pm-change-review textarea');
  const approve = page.locator('.modal-footer button.primary');
  await note.fill(reason);
  const proposed = page.locator('input[name=plan-calendar][value=proposed]');
  if (competing) {
   await page.locator('input[name=plan-calendar][value=current]').check();
   assert.equal(await confirm.isDisabled(), true);
   await proposed.check();
  }
  assert.equal(await confirm.isChecked(),false);
  assert.equal(await approve.isDisabled(),true);
  await confirm.check();
  await approve.click();
  await page.getByText(conflict,{exact:true}).waitFor();
  assert.deepEqual(decisions,[expectedDecision(5, competing)]);
  assert.deepEqual(revisions,[5]);

  await Promise.all([
   page.waitForResponse(response => response.url() === origin+detailPath && response.request().method() === 'GET'),
   page.locator('.pm-review-refresh').click(),
  ]);
  await page.locator('input#pm-confirm-review:not(:checked)').waitFor();
  assert.deepEqual(revisions,[5,6]);
  assert.deepEqual(decisions,[expectedDecision(5, competing)]);
  assert.equal(await note.inputValue(),reason);
  if (competing) {
   assert.equal(await proposed.isChecked(),false);
   assert.equal(await confirm.isDisabled(),true);
   await proposed.check();
  }
  assert.equal(await approve.isDisabled(),true);
  await confirm.check();
  await approve.click();
  await page.locator('.pm-change-review').waitFor({state:'detached'});
  assert.deepEqual(decisions,[expectedDecision(5, competing),expectedDecision(6, competing)]);
  assert.deepEqual(errors,[]);
 } finally {
  await browser.close();
 }
});
