import test from 'node:test';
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
 let data;
 export const provide=value=>{data=value};
 export const useResource=()=>({loading:false,error:'',data,reload:()=>{}});
 export const num=n=>String(n),todayIso=()=>'2026-10-10',dateFa=String,errorText=String,requestId=()=>'local';
 export const Icon=()=>null,ErrorBox=()=>null,Loading=()=>null,SearchInput=()=>null;
 export const Field=({children})=>h('label',null,children),Modal=({children})=>h('div',null,children);
`);
let source=ts.transpileModule(readFileSync(new URL('../src/PmSetup.tsx',import.meta.url),'utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}
}).outputText;
for(const [name,url] of Object.entries({
 'react':resolve('react'),'react/jsx-runtime':resolve('react/jsx-runtime'),'./ui':ui,
 './api':encode('export const post=()=>{throw Error("unexpected write")};'),
 './JalaliDate':encode('export const JalaliDate=()=>null;'),
 './pmSchedule':encode('export const recurrenceLabel=()=>"";'),
 './PmPlanResponsibility':encode('export default ()=>null;')
}))source=source.replaceAll(JSON.stringify(name),JSON.stringify(url)).replaceAll("'"+name+"'",JSON.stringify(url));
const {PmSetupBanner,PmSetup}=await import(encode(source));
const {provide}=await import(ui);
const sample={
 workerEnabled:true,summary:{active:1,issued:2,needsReview:1,ready:0,readyDueThisWeek:0,supervisorBlocked:1},
 items:[{planId:'p1',active:true,ready:false,title:'بازدید پمپ',supervisorId:'gone',previousSupervisorName:'سرپرست پیشین',
         blockedReasons:['مسئول در دسترس نیست'],needsSupervisorTransfer:true,slots:[]}]
};
test('blocked plans have an independent alert even if scheduling is enabled',()=>{
 provide(sample);
 assert.match(render(h(PmSetupBanner,{refresh:0,role:'head'})),/1 برنامه.+سرپرست/);
 provide({...sample,summary:{...sample.summary,supervisorBlocked:0}});
 assert.doesNotMatch(render(h(PmSetupBanner,{refresh:0,role:'head'})),/اصلاح مسئول/);
});
test('only setup readers get the banner and only the chief is offered reassignment',()=>{
 provide(sample);
 const banner=role=>render(h(PmSetupBanner,{refresh:0,role}));
 for(const role of ['supervisor','technician']) assert.equal(banner(role),'');
 for(const role of ['manager','admin','planner']) {
  assert.match(banner(role),/مشاهدهٔ برنامه‌ها/);
  assert.doesNotMatch(banner(role),/اصلاح مسئول/);
 }
 assert.match(banner('head'),/اصلاح مسئول برنامه‌ها/);
});
test('inactive ownership offers the chief the direct correction flow instead of an ordinary edit',()=>{
 provide(sample);
 const view=role=>render(h(PmSetup,{context:{user:{role}},showNeedsReview:true}));
 assert.match(view('head'),/اصلاح مسئول برنامه/);
 assert.doesNotMatch(view('head'),/تنظیم این برگه/);
 for(const role of ['manager','admin','planner'])assert.doesNotMatch(view(role),/اصلاح مسئول برنامه<\/button>/);
});

