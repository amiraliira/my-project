// After a frontend build, run node --test tests/pm-workspace.browser.cjs.
// Playwright intercepts every request. Writes or unknown endpoints fail the test.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_DIR || 'playwright');
const dist = path.resolve(process.env.PAK_TEST_DIST || path.join(__dirname, '../dist'));
const origin = 'http://127.0.0.1:55335';
const source = fs.readFileSync(path.join(__dirname, '../src/compatibility.ts'), 'utf8');
const capabilities = [...source.split('requiredCapabilities = [')[1].split(']')[0].matchAll(/'([^']+)'/g)].map(x => x[1]);
const userFor=role=>({id:role,role,code:role==='technician'?'T-32':'S-11',name:role==='technician'?'تکنسین مکانیک':'سرپرست مکانیک',specialty:'مکانیک',active:true});
const technician=userFor('technician');
const tasks=[
 ['پمپ سیرکولاسیون','بازدید دوره‌ای پمپ سیرکولاسیون','فرایند','P-204','2026-12-12','2026-12-18'],
 ['مبدل حرارتی صفحه‌ای','کنترل آب‌بندی مبدل حرارتی','دریافت شیر','HX-102','2026-12-15','2026-12-21'],
 ['پرکن دوار','بازدید سیستم انتقال پرکن دوار','بسته‌بندی ماست','FL-316','2026-12-16','2026-12-22'],
];
const assets=tasks.map(([name,,hall,code],i)=>({id:'asset'+i,name,hall,code,line:['پاستوریزاسیون شیر','خنک‌کن شیر خام','پرکن لیوانی'][i],active:true}));
const checks=['کنترل نشتی آب‌بند مکانیکی و اتصالات پمپ','اندازه‌گیری دمای یاتاقان سمت محرک (°C)','اندازه‌گیری لرزش بدنه در راستای افقی (mm/s)','بررسی صدای غیرعادی و وضعیت حفاظ کوپلینگ'];
const cell=(id,text,activity=false,editable=false)=>({id,text,activity,editable,colSpan:1,rowSpan:1});
const sheet={id:'inspection',title:tasks[0][1],specialty:'مکانیک',hall:'فرایند',period:'ماهانه',version:2,formKind:'inspection',origin:'custom',isCustom:true,source:{kind:'custom',formCode:'PM-M-204'},
 tables:[{id:'pump-sheet',direction:'rtl',rows:[
  {id:'header',cells:[cell('heading-number','ردیف'),cell('heading-activity','شرح فعالیت'),cell('heading-result','نتیجه بررسی')]},
  ...checks.map((text,i)=>({id:'row-'+i,cells:[cell('number-'+i,String(i+1)),cell('act-'+i,text,true),cell('result-'+i,'',false,true)]}))
 ]}]};
function visits(role){
 return tasks.map(([assetName,title,hall,assetCode,startDate,endDate],i)=>{
  const assigned=role==='technician'||i!==0, returned=i===2;
  const assigneeId=assigned?technician.id:null,assigneeName=assigned?technician.name:null;
  return {id:'visit'+i,number:'PM-'+(204+i),title,hall,assetName,assetCode,assetId:assets[i].id,line:assets[i].line,type:'PM',
   workDate:'2026-12-17',dueDate:endDate,pmWeeklyPlanId:'plan'+i,pmSpecialty:'مکانیک',pmSupervisorId:'supervisor',
   pmEffectiveSupervisorId:'supervisor',pmExecutionSpecialty:'مکانیک',pmSupervisorName:'سرپرست مکانیک',pmAssetCodes:[assetCode],
   pmWindow:{year:1405,month:9,week:4,startDate,endDate,startUtc:startDate+'T00:00:00+03:30',endUtc:endDate+'T23:59:59+03:30'},
   pmExecutionState:returned?'returned':assigned?'assigned':'unassigned',pmOverdue:false,pmOverdueDays:0,version:3,
   assigneeId,assigneeName,canEdit:role==='technician',status:returned?'returned':'draft',
   participants:returned?[{personName:technician.name,personId:technician.id,minutes:25}]:[],
   approvals:returned?[{decision:'return',actorName:'سرپرست مکانیک',reason:'مقدار کشش زنجیر ثبت شود.'}]:[],
   description:'',durationMinutes:0,parts:[],checklist:[],pmResults:{},downtimeMinutes:0,productionStopped:false};
 });
}
const listing=(items,size=25)=>({items:items.slice(0,size),page:1,pageSize:size,total:items.length,totalPages:Math.ceil(items.length/size)});
function fixture(url,role){
 const p=url.pathname.slice(4),user=userFor(role),rows=visits(role);
 const size=Number(url.searchParams.get('pageSize')||25);
 switch(p){
 case '/health':return {status:'ok',version:'2.0.0rc13',packageRevision:6,apiVersion:8,databaseProvider:'postgresql',databaseVersionNum:180006,schemaVersion:13,capabilities,productionAccepted:true};
 case '/auth/me':return {user,csrfToken:'local-fixture'};
 case '/bootstrap':return {assets,locations:assets.map(a=>a.hall),locationAreas:[],assetLines:[],specialties:['مکانیک','برق'],people:[technician,userFor('supervisor')],parts:[],catalogPaging:true};
 case '/performance':return {period:{kind:'monthly',year:1405,month:9,label:'آذر ۱۴۰۵'},years:[1405],scope:'own',people:[],details:[],detailPage:1,detailTotal:0,detailPageSize:20,totals:{peopleCount:1,minutes:2850,hours:47.5,activityCount:26,score:86.25}};
 case '/orders':case '/inbox':return {...listing([],size),orders:[],counts:{total:0,overdue:0,pm:0,em:0,project:0}};
 case '/pm/tasks':return {...listing(rows,size),counts:{pending:3,current:3,submitted:2,completed:18,overdue:0,total:23}};
 case '/orders/visit0':return {...rows[0],pmSheet:sheet,pmResults:{'result-0':'نشتی مشاهده نشد.','result-1':'۴۲ °C'},startTime:'08:15'};
 case '/dashboard':return {total:43,completed:32,open:11,overdue:0,byType:[],byAsset:[],byStatus:[],repair:[],recent:[]};
 case '/reports/activities':return {...listing([]),totalGroups:0,totalOrders:0,totals:{workMinutes:0,unknownDowntimeCount:0}};
 case '/catalog/assets':return listing(assets);
 case '/catalog/people':return listing([technician]);
 case '/catalog/parts':return listing([]);
 default:throw Error('Missing fixture '+p);
 }
}
async function render(browser,role,device,viewport){
 const page=await browser.newPage({serviceWorkers:'block',viewport,timezoneId:'Asia/Tehran',locale:'fa-IR',reducedMotion:'reduce'});
 await page.clock.setFixedTime(new Date('2026-12-17T09:30:00+03:30'));
 const errors=[],requests=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(5000);
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==origin||req.method()!=='GET'){errors.push('Blocked '+req.method()+' '+p);return route.abort();}
  if(!p.startsWith('/api/')){
   const file=path.resolve(dist,p==='/'?'index.html':p.slice(1));
   if(file.startsWith(dist+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
   return route.fulfill({status:404});
  }
  requests.push(p);
  try{return route.fulfill({json:fixture(url,role)});}
  catch(err){errors.push(err.message);return route.fulfill({status:404,json:{error:err.message}});}
 });
 async function checkLayout(){
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), role+' '+device+' page overflow');
 }
 async function checkResults(){
  const fields = page.locator('.pm-result-input');
  const progress = page.locator('.pm-progress progress');
  const next = page.locator('.pm-next');
  const focused = field => field.evaluate(el => el === document.activeElement);
  assert.ok(await fields.evaluateAll(nodes => nodes.every(el => {
   const {left,right,width} = el.getBoundingClientRect();
   return left >= 0 && right <= innerWidth && width > 0;
  })));
  assert.equal(await progress.getAttribute('value'),'2');
  await next.click();
  assert.ok(await focused(fields.nth(2)));
  await fields.nth(2).fill('۰');
  await fields.last().fill('سالم');
  assert.equal(await progress.getAttribute('value'),'4');
  assert.equal(await page.locator('.pm-check-done').count(),1);
  assert.equal(await next.count(),0);
  await fields.first().fill('  ');
  assert.equal(await progress.getAttribute('value'),'3');
  await next.click();
  assert.ok(await focused(fields.first()));
  assert.equal(await fields.nth(2).inputValue(),'۰');
 }
 try{
  await page.goto(origin+'/#'+(role==='technician'?'registration':'inbox'));
  if(role==='technician'){
   await page.locator('#technician-tab-pm').click();
   await page.locator('.technician-pm-card').nth(2).waitFor();
   await checkLayout();
   await page.locator('.technician-pm-card').first().getByRole('button').first().click();
   await page.locator('.pm-result-input').nth(3).waitFor();
   assert.equal(await page.locator('.pm-result-input').count(),4);
   assert.equal(await page.locator('.pm-result-input').first().inputValue(),'نشتی مشاهده نشد.');
   assert.equal(await page.locator('.pm-result-input').last().isEditable(),true);
   await checkResults();
  }else{
   await page.locator('.overview-metric').nth(1).click();
   await page.locator('.pm-management-task').nth(2).waitFor();

  }
  await checkLayout();
  assert.deepEqual(errors,[]);
 }catch(err){
  console.error(role,device,err.message,errors,requests,(await page.locator('body').innerText()).slice(0,440));
  throw err;
 }finally{await page.close();}
}
test('PM inbox, result editing and missing-field navigation', async t => {
 const browser = await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true});
 try {
  for (const [device,viewport] of Object.entries({
   desktop:{width:1366,height:850}, mobile:{width:390,height:844}, narrow:{width:320,height:700},
  })) {
   for (const role of ['technician','supervisor']) {
    await t.test(role+' '+device, () => render(browser,role,device,viewport));
   }
  }
 } finally {
  await browser.close();
 }
});
