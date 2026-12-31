import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('../src/weeklyIssue.ts',import.meta.url),'utf8');
const code = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {visitStatus, matchesVisit, issueRequest} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

const row = {planId:'p1',token:'v1',title:'دیگ بخار ۱۲',hall:'تأسیسات',specialty:'انرژی',
  supervisorId:'s1',supervisorName:'مسئول اصلی',startDate:'2026-12-26',canIssue:true,issued:false};
const other = {...row,planId:'p2',token:'v2'};
const week = {date:'2026-12-29',today:'2026-12-29',startDate:'2026-12-26',items:[row,other]};
const owners = new Map([['p1',{id:'s2',name:'سرپرست جایگزین'}]]);

test('selection starts empty and posts only reviewed visits, anchored to the planning Saturday',()=>{
  assert.equal(issueRequest(week,new Set(),owners),null);
  assert.deepEqual(issueRequest(week,new Set(['p2']),owners),{
    date:'2026-12-26',items:[{planId:'p2',token:'v2'}]});
  assert.deepEqual(issueRequest(week,new Set(['p1','p2']),owners),{
    date:'2026-12-26',items:[{planId:'p1',token:'v1',supervisorId:'s2'},{planId:'p2',token:'v2'}]});
  assert.equal(row.supervisorId,'s1');
});

test('missing, ambiguous, blocked, issued and future rows prevent the whole submission',()=>{
  const selected=new Set(['p1','p2']);
  for(const change of [{issued:true},{canIssue:false},{startDate:'2026-12-30'},{token:''}])
    assert.equal(issueRequest({...week,items:[row,{...other,...change}]},selected,owners),null);
  for(const items of [[row],[row,row,other]])
    assert.equal(issueRequest({...week,items},selected,owners),null);
  assert.equal(issueRequest({...week,today:'2026-12-25'},selected,owners),null);
  assert.equal(issueRequest(week,selected,new Map([['p1',{id:'s3',name:''}]])),null);
});

test('a calendar-day visit can fall before the first Saturday of its planned week',()=>{
  const exact={...week,today:'2026-12-24',items:[{...row,startDate:'2026-12-24'},other]};
  assert.equal(visitStatus(exact.items[0],exact),'ready');
  assert.equal(visitStatus(other,exact),'future');
  assert.deepEqual(issueRequest(exact,new Set(['p1']),new Map()),{
    date:'2026-12-26',items:[{planId:'p1',token:'v1'}]});
});

test('a late selection is explicit and retains the original date, even after the month changes',()=>{
  const past={...week,today:'2027-02-01'};
  assert.equal(visitStatus(row,past),'ready');
  assert.equal(visitStatus({...row,issued:true},past),'issued');
  assert.equal(visitStatus({...row,canIssue:false},past),'blocked');
  assert.deepEqual(issueRequest(past,new Set(['p1']),new Map()),{
    date:'2026-12-26',items:[{planId:'p1',token:'v1'}]});
});

test('visits filter by owner, equipment and Persian or Latin digits',()=>{
  assert.ok(matchesVisit(row,'ديگ بخار12'));
  assert.ok(matchesVisit(row,'تاسیسات'));
  assert.ok(matchesVisit(row,'جایگزین',owners.get('p1')));
  assert.equal(matchesVisit(row,'جایگزین'),false);
});
