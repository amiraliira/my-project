import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const ts=createRequire(import.meta.url)('typescript');
const code=ts.transpileModule(readFileSync(new URL('../src/pmSchedule.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {recurrenceSlots,recurrenceLabel,initialRecurrence,formPeriodGroup,validRule,toggleWeek,weekStart,firstWeekOnOrAfter,hasManualWeeks,periodChoice,periodChoices,changePeriod,weekNumber,calendarSlot,calendarWeeks}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const monthly={mode:'source-period',unit:'month',interval:10,anchorYear:1405,anchorMonth:7,week:2,meterPolicy:'calendar-only'};
test('ten-month preview continues across Persian years from its first due month',()=>{
 assert.deepEqual(recurrenceSlots(monthly,[],1404),[]);
 assert.deepEqual(recurrenceSlots(monthly,[],1405),[{month:7,week:2}]);
 assert.deepEqual(recurrenceSlots(monthly,[],1406),[{month:5,week:2}]);
 assert.deepEqual(recurrenceSlots(monthly,[],1407),[{month:3,week:2}]);
 assert.deepEqual(recurrenceSlots(monthly,[],1408),[{month:1,week:2},{month:11,week:2}]);
 assert.equal(recurrenceLabel(monthly),'هر ۱۰ ماه');
});
test('monthly and annual schedules retain chosen week and first month',()=>{
 const annual={...monthly,interval:12,week:4};
 assert.deepEqual(recurrenceSlots(annual,[],1406),[{month:7,week:4}]);
 const slots=recurrenceSlots({...monthly,interval:1},[],1405);
 assert.equal(slots.length,6);assert.deepEqual(slots[0],{month:7,week:2});assert.deepEqual(slots.at(-1),{month:12,week:2});
 assert.equal(recurrenceSlots({...monthly,interval:1},[],1406).length,12);
});
test('weekly preview follows four complete company weeks per month',()=>{
 const weekly={...monthly,unit:'week',interval:1,week:1};
 assert.equal(recurrenceSlots(weekly,[],1405).length,24);
 for(let year=1406;year<=1605;year++){
  const slots=recurrenceSlots(weekly,[],year);assert.equal(slots.length,48);
  assert.equal(new Set(slots.map(s=>s.month+':'+s.week)).size,48);
 }
 assert.equal(recurrenceSlots({...weekly,interval:2},[],1406).length,24);
});
test('manual calendar preserves original selections and invalid cadence shows no fabricated slots',()=>{
 const original=[{month:1,week:1},{month:12,week:4}];
 assert.strictEqual(recurrenceSlots(undefined,original,1405),original);
 assert.strictEqual(recurrenceSlots({mode:'annual-slots'},original,1405),original);
 for(const bad of [{interval:0},{interval:1.5},{interval:121},{anchorYear:1405.5},{anchorMonth:13},{anchorMonth:1.5},{week:0},{week:1.5},{unit:'day'}])assert.deepEqual(recurrenceSlots({...monthly,...bad},[],1405),[]);
 assert.deepEqual(recurrenceSlots(monthly,[],1405.5),[]);
});
test('initial form period suggestion never replaces source calendar or approved chief cadence',()=>{
 const suggestion={unit:'month',interval:1,anchorYear:1405,anchorMonth:7,week:1};
 const base={slots:[],version:1,mappingConfirmed:false,recurrence:{mode:'annual-slots'},sourcePeriodSuggestion:suggestion,startDate:'2026-09-23'};
 assert.deepEqual(initialRecurrence(base,'2026-10-05'),{mode:'source-period',...suggestion,meterPolicy:'calendar-only'});
 assert.deepEqual(initialRecurrence({...base,slots:[{month:1,week:1},{month:2,week:3}]},'2026-10-05'),{mode:'annual-slots'});
 assert.deepEqual(initialRecurrence({...base,version:2},'2026-10-05'),{mode:'annual-slots'});
 assert.deepEqual(initialRecurrence({...base,mappingConfirmed:true},'2026-10-05'),{mode:'annual-slots'});
 assert.deepEqual(initialRecurrence({...base,recurrence:monthly},'2026-10-05'),monthly);
 assert.deepEqual(initialRecurrence({...base,sourcePeriodSuggestion:null},'2026-10-05'),{mode:'annual-slots'});
 assert.deepEqual(initialRecurrence({...base,sourcePeriodSuggestion:{unit:'day',interval:45}},'2026-10-05'),
   {mode:'source-period',unit:'week',interval:6,...firstWeekOnOrAfter('2026-10-05'),meterPolicy:'calendar-only'});
 assert.deepEqual(initialRecurrence({...base,slots:[{month:1,week:2}],sourcePeriodSuggestion:{unit:'day',interval:15}},'2026-10-05'),{mode:'annual-slots'});
});
test('form groups retain distinct day, month and year intervals',()=>{
 const fifteen=formPeriodGroup({periodClass:'day-interval',intervalDays:15}),fortyFive=formPeriodGroup({periodClass:'day-interval',intervalDays:45});
 assert.notEqual(fifteen.key,fortyFive.key);assert.match(fifteen.label,/۱۵ روزه/);assert.match(fortyFive.label,/۴۵ روزه/);
 const four=formPeriodGroup({periodClass:'other-monthly',intervalMonths:4}),seven=formPeriodGroup({periodClass:'other-monthly',intervalMonths:7});
 assert.notEqual(four.key,seven.key);assert.equal(four.label,'چهارماهه');assert.equal(seven.label,'هفت‌ماهه');
 assert.equal(formPeriodGroup({periodClass:'other-monthly',intervalMonths:18}).label,'هر ۱۸ ماه');
 assert.equal(formPeriodGroup({periodClass:'multi-year',intervalMonths:120}).label,'هر ۱۰ سال');
 assert.equal(formPeriodGroup({periodClass:'monthly',intervalMonths:1,period:'ماهانه / ۴۰۰ ساعت'}).label,'ماهانه');
 assert.equal(formPeriodGroup({periodClass:'weekly'}).label,'هفتگی');
});

test('day rules use Tehran calendar dates across Persian month ends and leap years',()=>{
 const day={mode:'source-period',unit:'day',interval:15,anchorDate:'2026-03-21',meterPolicy:'calendar-only'};
 assert.equal(recurrenceLabel(day),'هر ۱۵ روز تقویمی');
 assert.equal(weekStart(1405,7,1),'2026-09-26');
 assert.deepEqual(recurrenceSlots(day,[],1405).slice(0,3),[
  {month:1,week:1,day:1,startDate:'2026-03-21'},
  {month:1,week:3,day:16,startDate:'2026-04-05'},
  {month:1,week:4,day:31,startDate:'2026-04-20'}]);
 for(const interval of [10,15,20,45,150]){
  let previous;
  for(let year=1404;year<=1414;year++){
   const dates=recurrenceSlots({...day,interval},[],year);
   assert.equal(new Set(dates.map(s=>s.month+'-'+s.week)).size,dates.length);
   for(const date of dates){
    if(previous)assert.equal((Date.parse(date.startDate)-Date.parse(previous))/86400000,interval);
    previous=date.startDate;
   }
  }
 }
 for(const invalid of [{interval:9},{interval:1.5},{interval:3651},{anchorDate:'2026-02-31'},{anchorDate:''}]){
  assert.equal(validRule({...day,...invalid}),false);
  assert.deepEqual(recurrenceSlots({...day,...invalid},[],1405),[]);
 }
});
test('isolated week changes can be undone and do not reset the base recurrence',()=>{
 const rule={...monthly,interval:12};
 const move=toggleWeek(toggleWeek(rule,1405,7,2),1405,7,3);
 assert.deepEqual(recurrenceSlots(move,[],1405),[{month:7,week:3}]);
 assert.deepEqual(recurrenceSlots(move,[],1406),[{month:7,week:2}]);
 assert.deepEqual(toggleWeek(toggleWeek(move,1405,7,2),1405,7,3).overrides,[]);
});
test('year boundaries match the reference calendar used by the backend',()=>{
 const rows=JSON.parse(readFileSync(new URL('../../backend/src/pak_maintenance/persian_year_starts.json',import.meta.url),'utf8'));
 for(let year=1300;year<=1600;year++){
  const first=new Date((rows[year-1]-719163)*86400000).toISOString().slice(0,10);
  const firstSlot=recurrenceSlots({mode:'source-period',unit:'day',interval:15,anchorDate:first},[],year)[0];
  assert.deepEqual(firstSlot,{month:1,week:1,day:1,startDate:first});
 }
});

test('new ten-month plans suggest the next available Saturday even near a month end',()=>{
 assert.deepEqual(firstWeekOnOrAfter('2026-03-22'),{anchorYear:1405,anchorMonth:1,week:2});
 assert.deepEqual(firstWeekOnOrAfter('2026-04-19'),{anchorYear:1405,anchorMonth:2,week:1});
 const rule=initialRecurrence({slots:[],startDate:'2026-03-21',sourcePeriodSuggestion:{unit:'month',interval:10}},'2026-03-22');
 assert.equal(rule.week,2);
 assert.deepEqual(recurrenceSlots(rule,[],1405),[{month:1,week:2},{month:11,week:2}]);
});
test('a manual plan can contain one dated week only and is not reset when opened',()=>{
 const single=toggleWeek({mode:'annual-slots'},1405,1,2);
 assert.equal(hasManualWeeks(single,[],'2026-03-28'),true);
 assert.equal(hasManualWeeks(single,[],'2026-03-29'),false);
 assert.deepEqual(recurrenceSlots(single,[],1405),[{month:1,week:2}]);
 assert.deepEqual(recurrenceSlots(single,[],1406),[]);
 assert.deepEqual(initialRecurrence({slots:[],recurrence:single,sourcePeriodSuggestion:{unit:'month',interval:10}},'2026-03-21'),single);
 const pattern=[{month:1,week:1}];
 const changed=toggleWeek(single,1405,1,1,pattern);
 assert.deepEqual(recurrenceSlots(changed,pattern,1405),[{month:1,week:2}]);
 assert.deepEqual(recurrenceSlots(changed,pattern,1406),pattern);
});
test('day schedule moves a single visit to Saturday without shifting later dates',()=>{
 const base={mode:'source-period',unit:'day',interval:15,anchorDate:'2026-03-21'};
 const moved=toggleWeek(toggleWeek(base,1405,1,1),1405,1,2);
 assert.deepEqual(recurrenceSlots(moved,[],1405).slice(0,3).map(s=>s.startDate),['2026-03-28','2026-04-05','2026-04-20']);
 assert.deepEqual(recurrenceSlots(moved,[],1406),recurrenceSlots(base,[],1406));
});
test('weekly selection toggles off even when a changed base agrees with an existing exception',()=>{
 const changed={...monthly,interval:1,week:2,overrides:[{year:1405,month:7,week:2,selected:true}]};
 const toggled=toggleWeek(changed,1405,7,2);
 assert.equal(recurrenceSlots(toggled,[],1405).some(s=>s.month===7&&s.week===2),false);
});

test('custom three-week templates are distinguished from weekly inspections',()=>{
 const custom=formPeriodGroup({periodClass:'weekly',period:'هر ۳ هفته'});
 assert.equal(custom.label,'هر ۳ هفته');
 assert.notEqual(custom.key,formPeriodGroup({periodClass:'weekly'}).key);
});

test('each company preset repeats from its assigned week across year boundaries',()=>{
 const anchor={...monthly,anchorMonth:12,week:4};
 const keys=periodChoices.map(([id])=>id);
 for(const key of ['week:1','week:2','week:6',...Array.from({length:12},(_,i)=>'month:'+(i+1))]){
  assert.ok(keys.includes(key),key);
  const rule=changePeriod(anchor,key,'2026-03-21');
  assert.equal(periodChoice(rule),key);
  const actual=[];
  for(let y=1405;y<1409;y++)for(const s of recurrenceSlots(rule,[],y))actual.push((y-1405)*48+weekNumber(s.month,s.week));
  const step=calendarWeeks(rule);
  assert.deepEqual(actual,Array.from({length:1+Math.floor(144/step)},(_,i)=>48+i*step));
 }
 assert.ok(!keys.includes('day:15')&&!keys.includes('day:45'));
});

test('nominal day labels and company weeks agree while exact custom days stay separate',()=>{
 for(const [days,weeks] of [[15,2],[30,4],[45,6],[60,8],[90,12]]){
  const source={unit:'day',interval:days};
  const rule=initialRecurrence({slots:[],sourcePeriodSuggestion:source},'2026-03-21');
  assert.equal(calendarWeeks(rule),weeks);
  assert.equal(recurrenceSlots(rule,[],1405).length,48/weeks);
  assert.deepEqual(formPeriodGroup({intervalDays:days}),formPeriodGroup({intervalWeeks:weeks}));
 }
 for(const interval of [20,150]){
  const rule=initialRecurrence({slots:[],sourcePeriodSuggestion:{unit:'day',interval}},'2026-03-21');
  assert.equal(rule.unit,'day');assert.equal(calendarWeeks(rule),undefined);
 }
});

test('saved exact dates survive opening, switching cadence keeps overrides and deliberate anchor',()=>{
 const overrides=[{year:1406,month:2,week:1,selected:false}];
 const old={mode:'source-period',unit:'day',interval:15,anchorDate:'2026-03-28',overrides};
 const initial=initialRecurrence({slots:[],recurrence:old,sourcePeriodSuggestion:{unit:'week',interval:2}},'2026-12-10');
 assert.deepEqual(initial,old);assert.equal(periodChoice(initial),'custom');
 const changed=changePeriod(initial,'week:2','2026-12-10');
 assert.equal(changed.week,2);assert.equal(changed.anchorMonth,1);assert.equal(changed.anchorYear,1405);
 assert.deepEqual(changed.overrides,overrides);
 assert.deepEqual(changePeriod(changed,'manual','2026-12-10').overrides,overrides);
 assert.equal(old.unit,'day');
});

test('issued dates supersede weekly patterns and explicitly empty due calendars stay empty',()=>{
 const slots=[{month:1,week:1},{month:1,week:2}];
 const issued={month:1,week:2,startDate:'2026-03-25',issued:true};
 assert.equal(calendarSlot({slots,dueSlots:[]},1,1),undefined);
 assert.equal(calendarSlot({slots,dueSlots:[issued]},1,1),undefined);
 assert.deepEqual(calendarSlot({slots,dueSlots:[issued]},1,2),issued);
 assert.deepEqual(calendarSlot({slots},1,1),slots[0]);
});
