import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const require=createRequire(import.meta.url),ts=require('typescript');
const {createElement:h}=require('react'),{renderToStaticMarkup:render}=require('react-dom/server');
const encode=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const resolve=name=>pathToFileURL(require.resolve(name)).href;
const ui=encode(`
 import {createElement as h} from ${JSON.stringify(resolve('react'))};
 let data,requested;
 export const provide=value=>{data=value};
 export const path=()=>requested;
 export const useResource=url=>{requested=url;return {loading:false,error:'',data,reload:()=>{}}};
 export const useDebounce=v=>v,num=n=>String(n),todayIso=()=>'2026-03-21',dateFa=String;
 export const Icon=()=>null,ErrorBox=()=>null,Empty=()=>null,Loading=()=>null,SearchInput=()=>null;
 export const Field=({children})=>h('label',null,children);
`);
const modules={
 'react':resolve('react'),'react/jsx-runtime':resolve('react/jsx-runtime'),'./ui':ui,
 './Catalog':encode('export const PageControls=()=>null, ServerTable=()=>null, emptyPage=()=>({items:[]});'),
 './JalaliDate':encode('export const JalaliDate=()=>null;')
};
function compile(file){
 let js=ts.transpileModule(readFileSync(new URL('../src/'+file,import.meta.url),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}
 }).outputText;
 for(const [key,url] of Object.entries(modules)){
  js=js.replaceAll(JSON.stringify(key),JSON.stringify(url)).replaceAll("'"+key+"'",JSON.stringify(url));
 }
 return encode(js);
}
modules['./pmSchedule']=compile('pmSchedule.ts');
const {PmRegistry}=await import(compile('PmRegistry.tsx'));
const {default:Editor}=await import(compile('PmScheduleEditor.tsx'));
const {provide,path}=await import(ui);
const sample={templateId:'check',planId:'p',title:'پمپ',specialty:'برق',hall:'فرایند',period:'۱۵ روزه',
 intervalDays:15,intervalWeeks:2,active:true,groupedSheet:true,memberCount:6,issues:[],
 slots:[{month:1,week:1},{month:1,week:3}],dueSlots:[{month:1,week:3,startDate:'2026-04-04',issued:true}]};

const facets={halls:[{value:'ماست',label:'ماست'}],families:[{value:'tanks',label:'مخازن'}],periodClasses:[
 {value:'days-20',label:'هر ۲۰ روز'},{value:'days-150',label:'هر ۱۵۰ روز'},
 {value:'weeks-72',label:'هر ۱۸ ماه'},{value:'weeks-80',label:'هر ۲۰ ماه'},
 {value:'weeks-480',label:'هر ۱۰ سال'}
]};
const empty={items:[],total:0,page:1,pageSize:25,periodClasses:['multi-year','day-interval'],facets};
test('calendar prefers distinct day and long-cycle options to generic backend classes',()=>{
 provide(empty);
 const html=render(h(PmRegistry,{refresh:0}));
 for(const {value,label} of facets.periodClasses)assert.ok(html.includes('value="'+value+'">'+label));
 assert.doesNotMatch(html,/value="(multi-year|day-interval)"/);
});

// Keep hook state across direct renders so filters, request and displayed choices can be compared together.
async function interactive(name){
 const react=modules.react;
 modules.react=encode(`
  let state=[],index=0;
  export function reset(){index=0;state=[]}
  export function begin(){index=0}
  export function useEffect(){}
  export function useState(initial){
   const i=index++;
   if(!(i in state))state[i]=initial;
   return [state[i],value=>{state[i]=value}];
  }
 `);
 const hooks=await import(modules.react);
 const component=(await import(compile('PmRegistry.tsx')))[name];
 modules.react=react;
 hooks.reset();
 return ()=>{
  hooks.begin();
  const tree=component({refresh:0});
  const all=[];
  function visit(el){
   if(Array.isArray(el))return el.forEach(visit);
   if(!el?.props)return;
   all.push(el);visit(el.props.children);
  }
  visit(tree);
  return {html:render(tree),
   choose:(label,value)=>all.find(e=>e.props['aria-label']===label).props.onChange({target:{value}}),
   click:text=>all.find(e=>e.type==='button'&&e.props.children===text).props.onClick(),
   params:new URL(path(),'http://localhost').searchParams};
 };
}
test('a change of specialty cannot make an applied hall, period or family filter invisible',async()=>{
 for(const [name,hall,period,team] of [
  ['PmForms','سالن برگه‌ها','دورهٔ بازدید برگه‌ها','واحد مسئول برگه‌ها'],
  ['PmRegistry','سالن جدول PM','دورهٔ جدول PM','واحد جدول PM']
 ]){
  provide(empty);
  const draw=await interactive(name);
  draw().choose(hall,'ماست');
  draw().choose(period,'days-150');
  if(name==='PmForms')draw().click('مخازن');
  draw().choose(team,'تاسیسات');
  provide({...empty,facets:{halls:[],families:[],periodClasses:[]}});
  const {params,html}=draw();
  assert.equal(params.get('specialty'),'تاسیسات');
  for(const key of ['hall','periodClass'])if(params.get(key)){
   assert.ok(html.includes('value="'+params.get(key)+'" selected=""'));
  }
  if(params.get('family'))assert.match(html,/aria-pressed="true"[^>]*>مخ(ازن|زن)/);
 }
});
test('calendar display modes start with clean scoped filters and preserve the selected year',async()=>{
 provide(empty);
 const draw=await interactive('PmRegistry');
 draw().choose('سال تقویم PM','1406');
 draw().choose('بازهٔ تقویم','3');
 draw().click('بر اساس تجهیز');
 draw().choose('وضعیت برگهٔ تجهیز','missing');
 draw().click('بر اساس برگه');
 assert.match(draw().html,/value="0" selected="">کل سال/);
 draw().click('بر اساس تجهیز');
 assert.equal(draw().params.get('status'),'');
 assert.equal(draw().params.get('year'),'1406');
});

test('annual calendar uses one row per team sheet and shows actual due slots or unassigned proposals',()=>{
 provide({total:3,page:1,pageSize:25,periodClasses:['biweekly'],items:[
  sample,
  {...sample,templateId:'m',specialty:'مکانیک',dueSlots:[{month:1,week:3,issued:false}]},
  {...sample,templateId:'u',specialty:'تأسیسات',active:false,dueSlots:[{month:2,week:1,issued:false}]}
 ]});
 const html=render(h(PmRegistry,{refresh:0}));
 assert.match(path(),/^\/pm\/registry\/forms\?/);
 assert.match(path(),/year=\d{4}/);
 assert.equal(html.match(/class="pm-week-head"/g)?.length,48);
 assert.match(html,/class="pm-week-head"[^>]*>48<\/th>/);
 assert.equal(html.match(/data-template-id=/g)?.length,3);
 for(const team of ['electrical','mechanical','utilities'])assert.ok(html.includes('data-team="'+team+'"'));
 for(const state of ['issued','approved','proposed'])assert.equal(html.match(new RegExp('class="pm-week-cell '+state+'"','g'))?.length,1);
 assert.match(html,/دوهفته‌ای/);
 assert.match(html,/تأسیسات \/ انرژی/);
});

test('editor identifies exact legacy dates and never calls them a two-week pattern',()=>{
 const props={manual:[],year:1405,start:'2026-03-21',active:false,suggestion:{unit:'week',interval:2}};
 const old=render(h(Editor,{...props,rule:{mode:'source-period',unit:'day',interval:15,anchorDate:props.start}}));
 assert.match(old,/این برنامه روزشمار است/);
 const current=render(h(Editor,{...props,rule:{mode:'source-period',unit:'week',interval:2,anchorYear:1405,anchorMonth:1,week:1}}));
 assert.doesNotMatch(current,/این برنامه روزشمار است/);
 assert.match(current,/هفتهٔ 48 سال/);
 assert.equal(current.match(/aria-pressed="true"/g)?.length,24);
 assert.equal(current.match(/aria-pressed="false"/g)?.length,24);
});
