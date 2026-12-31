import {WorkbookPanel,FileStops} from './OeeWorkbookPanel';
import type {WorkbookSession} from './OeeWorkbookPanel';
import {normalizeCode} from './oeeWorkbook';
import type {WorkbookRow} from './oeeWorkbook';
import './oee-workspace.css';

import {MachineTable,type MachineSummary} from './OeeMachineTable';
import Time24 from './Time24';
import {useCallback,useEffect,useMemo,useState} from 'react';
import {api,post,put} from './api';
import {CatalogSelect,PageControls,ServerTable,emptyPage} from './Catalog';
import {JalaliDate} from './JalaliDate';
import type {PageProps} from './Orders';
import type {Asset,PageResult} from './types';
import {assetBatches} from './OeeAssets';
import {Empty,ErrorBox,Field,Loading,Modal,PageHeader,dateFa,errorText,num,requestId,todayIso,useDebounce,useResource} from './ui';
import {entryNumber,entryClock,durationClock,firstJalaliMonthDay} from './oeeEntry';

type Profile={id:string;name:string;idealRate:number|string|null};
type Part={id:string;name:string;assetId?:string|null};
type Line={shiftTimes?:Schedule;id:string;code:string;name:string;hall:string;assetId?:string|null;version:number;active:boolean;profiles:Profile[];components:Part[]};
type Stop={start:string;end:string;kind:string;reason:string;componentIds:string[];rootCause?:string;action?:string;minutes?:number};
type Product={profileId:string;total:number|string|null;rejected:number|string|null};
type Metrics={warnings:string[];[key:string]:number|string|string[]|null};
type Sheet={technicalOnly?:boolean;operator?:string;supervisor?:string;batch?:string;productLabel?:string;productionCount?:number|string|null;id?:string;version:number;workDate:string;shift:string;state:string;start:string;end:string;products:Product[];stops:Stop[];note?:string;revisionReason?:string;lineSnapshot?:Line;metrics?:Metrics;updatedBy?:string};
type Day={line:Line;sheets:Sheet[]};
const shifts=[{id:'morning',name:'صبح'},{id:'night',name:'شب'}];
const kinds=[{id:'technical',name:'توقف فنی / خرابی'},{id:'nontechnical',name:'توقف غیرفنی'},{id:'planned',name:'برنامه‌ریزی‌شده؛ CIP / شست‌وشو / تعویض'}];
const initialLine=():Line=>({id:'',code:'',name:'',hall:'',assetId:null,version:0,active:true,profiles:[],components:[]});
type ClockPair={start:string;end:string};
type Schedule=Record<string,ClockPair>;
function MetricCards({data}:{data?:Metrics|null}) {
 if(!data)return null;
 const value=(key:string,suffix='')=>data[key]==null?'—':key==='runMinutes'?durationClock(Number(data[key])):num(Number(data[key]),2)+suffix;
 const items=[['کارکرد · ساعت','runMinutes',''],['توقف فنی · دقیقه','technicalMinutes',''],['خرابی','failureCount',''],['دسترس‌پذیری','technicalAvailability','٪'],['تولید · عدد','total',''],['سرعت · عدد/دقیقه','actualRate',''],['MTBF · دقیقه','mtbfMinutes',''],['MTTR · دقیقه','mttrRestorationMinutes','']];
 return <div className="oe-summary"><div className="oe-tiles">{items.map(([label,key,suffix])=><div key={key}><span>{label}</span><b dir="ltr">{value(key,suffix)}</b></div>)}</div>
  <details><summary>توقف‌های دیگر و شاخص‌های تولید</summary>
   <p>فقط توقف فنی از زمان کارکرد کسر می‌شود. شست‌وشو (CIP) و توقف غیرفنی در کارکرد منظور می‌شوند.</p>
   <div className="oe-tiles">{[['شست‌وشو و برنامه‌ای','plannedMinutes',' دقیقه'],['غیرفنی','nontechnicalMinutes',' دقیقه'],['توقف به کارکرد','technicalStopToRunPercent','٪'],['کارایی سرعت','performance','٪'],['کیفیت تعدادی','countQuality','٪'],['OEE','oee','٪']].map(([label,key,suffix])=><div key={key}><span>{label}</span><b>{value(key,suffix)}</b></div>)}</div>
   <p>خط تیره یعنی اطلاعات کافی نیست. برای محاسبهٔ OEE به سرعت مبنا و اطلاعات کیفیت نیاز است.</p>
   {data.warnings?.map(x=><p key={x}>{x}</p>)}
  </details></div>;
}

function afterTwelveHours(value:string){
 const start=entryClock(value);
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start))return '';
 return String((Number(start.slice(0,2))+12)%24).padStart(2,'0')+start.slice(2);
}

function ShiftPresets({value,change}:{value:Schedule;change:(next:Schedule)=>void}){
 const update=(id:string,key:string,time:string)=>{
  const next={...value,[id]:{start:value[id]?.start||'',end:value[id]?.end||'',[key]:time}};
  if(!next[id].start&&!next[id].end)delete next[id];
  change(next);
 };
 function twelve(){
  const start=entryClock(value.morning?.start||'06:00');
  const middle=afterTwelveHours(start);
  if(!middle)return;
  change({morning:{start,end:middle},night:{start:middle,end:start}});
 }
 return <section className="oe-presets"><div className="toolbar"><h3>ساعت معمول همین دستگاه</h3>
  <button type="button" className="button secondary small" onClick={twelve}>دو شیفت ۱۲ ساعته از شروع صبح</button>
  <button type="button" className="button ghost small" onClick={()=>change({})}>پاک کردن ساعت‌ها</button></div>
  <p>ساعت شروع صبح را وارد کنید. اگر خالی باشد، پیشنهاد از ۰۶:۰۰ شروع می‌شود. ساعت‌ها در هر برگه قابل تغییرند.</p>
  <div className="oe-fields">{shifts.flatMap(s=>['start','end'].map(key=>{
   const label=(key==='start'?'آغاز ':'پایان ')+s.name+' دستگاه';
   return <Field label={label} key={s.id+key}><Time24 label={label} value={value[s.id]?.[key as keyof ClockPair]||''} onChange={v=>update(s.id,key,v)}/></Field>;
  }))}</div></section>;
}

export default function OeeWorkspace(context:PageProps) {
 const editable=['head','planner'].includes(context.user.role);
 const [book,setBook]=useState<WorkbookSession|null>(null);
 const [mode,setMode]=useState('entry'),[lineId,setLineId]=useState(''),[day,setDay]=useState(todayIso),[shift,setShift]=useState('morning'),[dirty,setDirty]=useState(false),[edit,setEdit]=useState<Line|null>(null);
 const [saving,setSaving]=useState(false);
 const [query,setQuery]=useState(''),[linePage,setLinePage]=useState(1);const search=useDebounce(query);
 const lines=useResource<PageResult<Line>>('/oee/lines?'+new URLSearchParams({q:search,page:String(linePage),pageSize:'25'}),emptyPage());
 const daily=useResource<Day|null>('/oee/day?'+new URLSearchParams({lineId,date:day}),null,0,Boolean(lineId));
 const current=daily.data?.sheets.find(x=>x.shift===shift);
 const guarded=(change:()=>void)=>{
  if(saving||dirty&&!window.confirm('تغییرات ذخیره نشده است. بدون ذخیره خارج می‌شوید؟'))return;
  setDirty(false);
  change();
 };
 const changed=useCallback((value:boolean)=>setDirty(value),[]);
 const acceptSheet=(sheet:Sheet)=>{
  // The write response contains the authoritative snapshot and revised version.
  // A subsequent day GET could arrive after the next keystroke and discard it.
  daily.setData(previous=>{
   if(!previous||previous.line.id!==lineId||sheet.workDate!==day||sheet.shift!==shift)return previous;
   return {...previous,sheets:[...previous.sheets.filter(s=>s.shift!==sheet.shift),sheet]};
  });
  setDirty(false);
  context.notify('برگه ذخیره شد.');
 };
 useEffect(()=>{setLinePage(1);},[search]);
 useEffect(()=>{
  const before=(e:BeforeUnloadEvent)=>{
   if(dirty||saving){e.preventDefault();e.returnValue='';}
  };
  const navigate=(e:Event)=>{
   if(saving||dirty&&!window.confirm('تغییرات ذخیره نشده است. بدون ذخیره خارج می‌شوید؟'))e.preventDefault();
  };
  window.addEventListener('beforeunload',before);
  window.addEventListener('pak:before-navigation',navigate);
  return ()=>{
   window.removeEventListener('beforeunload',before);
   window.removeEventListener('pak:before-navigation',navigate);
  };
 },[dirty,saving]);
 return <section className="oe-workspace">
  <PageHeader title="کارکرد خطوط و OEE" subtitle="برای شروع، دستگاه را از فهرست یا فایل توقفات انتخاب کنید. ثبت زمان در دو شیفت مستقل انجام می‌شود.">
   {editable&&mode==='entry'&&daily.data&&lineId&&<button className="button secondary" disabled={dirty||saving||daily.refreshing} onClick={()=>setEdit(daily.data!.line)}>تنظیمات دستگاه</button>}
   {editable&&<button className="button primary" disabled={dirty||saving||daily.refreshing} onClick={()=>setEdit(initialLine())}>تعریف خط جدید</button>}
  </PageHeader>
  <div className="panel oe-switch">
   <div className="oe-tabs">
    {[['entry','ثبت برگه روزانه'],['report','گزارش و سوابق'],...(editable?[['excel','ورود از اکسل']]:[])].map(([id,title])=>
     <button key={id} className={mode===id?'selected':''} aria-pressed={mode===id} disabled={saving} onClick={()=>mode!==id&&guarded(()=>setMode(id))}>{title}</button>)}
   </div>
   <ErrorBox text={lines.error} retry={lines.reload}/>
   {mode!=='excel'&&(mode==='report'||lines.data.total>0||query||search||lineId)?<><div className="oe-filters">
    <Field label="جستجوی خط"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="کد یا نام دستگاه"/></Field>
    <Field label="خط"><select aria-label="خط" value={lineId} onChange={e=>guarded(()=>setLineId(e.target.value))}>
     <option value="">{mode==='report'?'همه خطوط':'خط را انتخاب کنید'}</option>
     {lineId&&!lines.data.items.some(l=>l.id===lineId)&&daily.data&&<option value={lineId}>{daily.data.line.code} · {daily.data.line.name}</option>}
     {lines.data.items.map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}{!l.active?' (غیرفعال)':''}</option>)}</select></Field>
    {mode==='entry'&&<Field label="تاریخ برگه"><JalaliDate value={day} onChange={value=>value!==day&&guarded(()=>setDay(value))}/></Field>}
    </div>{lines.data.total>25&&<PageControls page={linePage} total={lines.data.total} change={setLinePage} busy={lines.loading}/>}</>:null}
  </div>
  {mode==='excel'&&editable?<WorkbookPanel session={book} setSession={setBook} lock={setSaving}
    changed={()=>{setQuery('');setLinePage(1);lines.reload();}}
    select={(id,date)=>{setLineId(id);setDay(date);setShift('morning');setMode('entry');}}/>:
   mode==='report'?<OeeReport lineId={lineId} day={day} open={s=>guarded(()=>{setLineId(s.lineId);setDay(s.workDate);setShift(s.shift);setMode('entry');})}/>:
   !lineId?(!lines.error&&!lines.loading&&<div className="panel oe-welcome">
    {lines.data.total?<><h2>انتخاب دستگاه</h2><div className="oe-machines">{lines.data.items.map(l=><button key={l.id} onClick={()=>setLineId(l.id)}>
     <bdi dir="ltr">{l.code}</bdi><span>{l.name}</span><small>{!l.active?'غیرفعال':l.hall||'مشاهده شیفت‌ها'}</small></button>)}</div></>:
     search?<Empty title="نتیجه‌ای پیدا نشد" detail="کد یا نام دیگری را جستجو کنید."/>:
     <><h2>هنوز دستگاهی برای ثبت کارکرد تعریف نشده است</h2><p>فهرست دستگاه‌ها را از اکسل توقفات بگیرید یا یک خط را دستی تعریف کنید.</p>
      {editable&&<button className="button secondary" onClick={()=>setMode('excel')}>انتخاب فایل توقفات</button>}</>}
   </div>):<><ErrorBox text={daily.error} retry={()=>guarded(daily.reload)}/>{daily.loading||daily.refreshing?<Loading/>:daily.data&&<>
    <div className="toolbar oe-shifts" role="tablist" aria-label="شیفت کار"><b>{daily.data.line.name} · {dateFa(day)}</b>
     {shifts.map(s=><button role="tab" aria-selected={shift===s.id} className={'button '+(shift===s.id?'primary':'ghost')} key={s.id} onClick={()=>shift!==s.id&&guarded(()=>setShift(s.id))}>شیفت {s.name} · {daily.data!.sheets.find(x=>x.shift===s.id)?.state==='final'?'ثبت نهایی':daily.data!.sheets.some(x=>x.shift===s.id)?'پیش‌نویس':'ثبت نشده'}</button>)}
    </div>
    {!daily.data.line.active&&!current&&<p className="alert">دستگاه غیرفعال است. برای ثبت جدید از تنظیمات دستگاه استفاده کنید.</p>}
    <ShiftEditor key={lineId+day+shift+String(current?.version||0)+':'+daily.data.line.version} line={daily.data.line} day={day}
     row={book?.book.days.find(d=>d.date===day)?.rows.find(r=>r.code===normalizeCode(daily.data!.line.code))}
     shift={shift} saved={current} editable={editable&&(daily.data.line.active||!!current)} dirty={changed} busy={saving} setBusy={setSaving} done={acceptSheet}/>
   </>}</>}
  {edit&&<LineEditor initial={edit} close={()=>setEdit(null)} done={line=>{setEdit(null);setQuery('');setLineId(line.id);setMode('entry');lines.reload();if(line.id===lineId)daily.reload();context.notify('تنظیمات خط ذخیره شد.');}}/>}
 </section>;
}

// Send editable values only. Keep the historical line definition and computed
// fields on the server, including when a line has hundreds of linked records.
function shiftBody(form:Sheet,line:Line,day:string,shift:string){
 return JSON.stringify({
  version:form.version,lineId:line.id,lineVersion:line.version,workDate:day,shift,
  start:entryClock(form.start),end:entryClock(form.end),
  stops:form.stops.map(({start,end,kind,reason,componentIds,rootCause,action})=>({
   start:entryClock(start),end:entryClock(end),kind,reason,componentIds,rootCause,action
  })),
  products:form.products.map(({profileId,total,rejected})=>({
   profileId,total:entryNumber(total),rejected:entryNumber(rejected)
  })),
  technicalOnly:form.technicalOnly||undefined,
  operator:form.operator||undefined,supervisor:form.supervisor||undefined,batch:form.batch||undefined,
  productLabel:form.products.length?undefined:form.productLabel||undefined,productionCount:entryNumber(form.productionCount)??undefined,
  note:form.note,revisionReason:form.revisionReason
 });
}

function stopKind(reason:string,fallback:string){
 const value=reason.trim();
 if(/^(CIP|CIP \/ شست‌وشو|شست‌وشو|شستشو|تعویض محصول)$/iu.test(value))return 'planned';
 if(['انتظار محصول','انتظار بسته‌بندی'].includes(value))return 'nontechnical';
 if(['خرابی مکانیکی','خرابی برق','خرابی پنوماتیک'].includes(value))return 'technical';
 return fallback;
}

function toMinute(value:string){const s=entryClock(value);return /^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):NaN;}

type EditorProps={
 row?:WorkbookRow;
 line:Line;day:string;shift:string;saved?:Sheet;editable:boolean;
 dirty:(v:boolean)=>void;busy:boolean;setBusy:(value:boolean)=>void;done:(sheet:Sheet)=>void
};

function ShiftEditor({line,day,shift,row,saved,editable,dirty,busy,setBusy,done}:EditorProps) {
 const definition=saved?.lineSnapshot||line;
 const [form,setForm]=useState<Sheet>(()=>saved?{...saved,revisionReason:undefined,
  technicalOnly:saved.technicalOnly||(saved.state==='draft'&&!saved.products.some(p=>p.rejected!=null))}:({
  version:0,workDate:day,shift,state:'draft',start:line.shiftTimes?.[shift]?.start||'',end:line.shiftTimes?.[shift]?.end||'',products:[],stops:[],technicalOnly:true
 }));
 const [error,setError]=useState('');
 const update=(patch:Partial<Sheet>)=>{
  setForm(v=>({...v,...patch}));
  setError('');
  dirty(true);
 };
 const invalidCounts=[form.productionCount,...form.products.flatMap(p=>[p.total,p.rejected])].some(x=>{
  const n=entryNumber(x);
  return n!==null&&(!Number.isInteger(n)||n<0||n>1_000_000_000);
 });
 const payload=shiftBody(form,line,day,shift);
 // Compare the normalized request, not the user's display formatting. Invalid
 // counts stringify to null and must never reuse a valid unknown-count result.
 const key=!invalidCounts&&form.start&&form.end&&form.products.every(p=>p.profileId&&entryNumber(p.total)!==null)&&form.stops.every(s=>s.reason.trim()&&s.start&&s.end)?payload:'';
 const [preview,setPreview]=useState(()=>({
  key:saved?.metrics?key:'',metrics:saved?.metrics??null,error:''
 }));
 const calculating=Boolean(key&&preview.key!==key);
 const metrics=key&&preview.key===key?preview.metrics:null;
 const previewError=invalidCounts?'تعداد باید عدد صحیح معتبر باشد. جداکنندهٔ هزارگان را درست وارد کنید.':
  key&&preview.key===key?preview.error:'';
 useEffect(()=>{
  if(!calculating)return;
  const controller=new AbortController();
  const timer=setTimeout(()=>{
   api<{metrics:Metrics}>('/oee/preview',{method:'POST',body:key,signal:controller.signal})
    .then(r=>{if(!controller.signal.aborted)setPreview({key,metrics:r.metrics,error:''});})
    .catch(e=>{if(!controller.signal.aborted)setPreview({key,metrics:null,error:errorText(e)});});
  },650);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[key,calculating]);
 async function save(state:string){
  if(busy)return;
  if(invalidCounts){setError('تعداد تولید باید عدد صحیح معتبر باشد.');return;}
  if(form.technicalOnly&&form.products.length===0&&entryNumber(form.productionCount)===null&&!form.stops.length&&state==='final'&&!window.confirm('هیچ عدد تولید یا توقفی وارد نشده است. کل این شیفت به عنوان کارکرد بدون توقف فنی ثبت شود؟'))return;
  setBusy(true);
  setError('');
  try{
   const next=await post<Sheet>('/oee/sheets',{...JSON.parse(payload),state});
   if(next.shift!==shift||next.workDate!==day||!Number.isInteger(next.version)||next.version<form.version){
    throw new Error('نسخهٔ ذخیره‌شده قابل تأیید نیست. پیش از تلاش دوباره وضعیت برگه را بررسی کنید.');
   }
   setForm(next);
   done(next);
  }catch(e){setError(errorText(e));}
  finally{setBusy(false);}
 }
 const stop=(i:number,patch:Partial<Stop>)=>update({stops:form.stops.map((s,n)=>n===i?{...s,...patch}:s)});
 const product=(i:number,patch:Partial<Product>)=>update({products:form.products.map((p,n)=>n===i?{...p,...patch}:p)});
 const applyEvents=(events:WorkbookRow['events'])=>{
  const start=toMinute(form.start),end=toMinute(form.end);
  if(!Number.isFinite(start+end)||start===end){setError('ابتدا ساعت شروع و پایان این شیفت را مشخص کنید.');return;}
  const delta=(s:string)=>(toMinute(s)-start+1440)%1440;
  const length=delta(form.end);
  const chosen=events.filter(e=>delta(e.start)+e.minutes<=length);
  if(!chosen.length){setError('در محدودهٔ این شیفت توقف جدیدی در فایل نیست. ساعت‌ها و شیفت را بررسی کنید.');return;}
  if(form.stops.length+chosen.length>100){setError('تعداد توقف‌های یک شیفت از ۱۰۰ بیشتر می‌شود.');return;}
  if(chosen.some(e=>form.stops.some(s=>!Number.isFinite(delta(s.start)+delta(s.end))||delta(s.start)<delta(e.end)&&delta(s.end)>delta(e.start)))){
    setError('ابتدا توقف‌های ناقص یا هم‌پوشان را بررسی کنید.');return;
  }
  update({stops:[...form.stops,...chosen.map(e=>({...e,kind:stopKind(e.reason,'technical'),componentIds:[]}))]});
  setFileNote(num(chosen.length,0)+' توقف به فرم اضافه شد. '+(events.length>chosen.length?num(events.length-chosen.length,0)+' توقف خارج از شیفت کنار گذاشته شد. ':'')+'پیش از ثبت، ساعت و نوع توقف‌ها را کنترل کنید.');
 };
 const [fileNote,setFileNote]=useState('');
 const oldQuality=!!saved&&!saved.technicalOnly&&saved.products.some(p=>p.rejected!=null);
 return <div className="panel oe-editor">
  <fieldset disabled={!editable||busy} className="min-w-0 border-0 p-0">
   <div className="toolbar oe-caption"><h2>برگه شیفت {shift==='morning'?'صبح':'شب'}</h2>
    {editable&&!form.end&&afterTwelveHours(form.start)&&<button type="button" className="button secondary small"
      onClick={()=>update({end:afterTwelveHours(form.start)})}>پایان ۱۲ ساعت بعد · <bdi dir="ltr">{afterTwelveHours(form.start)}</bdi></button>}
    {toMinute(form.end)<toMinute(form.start)&&<span>پایان در روز بعد</span>}</div>
   <div className="oe-fields">
    <Field label="شروع شیفت"><Time24 label="ساعت شروع شیفت" value={form.start} disabled={!editable||busy} onChange={value=>update({start:value})}/></Field>
    <Field label="پایان شیفت"><Time24 label="ساعت پایان شیفت" value={form.end} disabled={!editable||busy} onChange={value=>update({end:value})}/></Field>
    {!form.products.length&&<>
     <Field label="کل تولید (عدد)"><input inputMode="numeric" placeholder="اختیاری" value={form.productionCount??''} onChange={e=>update({productionCount:e.target.value})}/></Field>
     <Field label="نوع محصول"><input maxLength={100} placeholder="نام محصول" value={form.productLabel||''} onChange={e=>update({productLabel:e.target.value})}/></Field>
    </>}
   </div>
   <div className="toolbar oe-subhead oe-product-tools">
    {definition.profiles.length>0&&<button type="button" className="button ghost small" disabled={form.products.length>=30} onClick={()=>{
     const first=!form.products.length;
     const single=first&&definition.profiles.length===1?definition.profiles[0]:undefined;
     update({products:[...form.products,{profileId:single?.id||'',total:first?form.productionCount??'':'',rejected:null}],productionCount:null});
    }}>+ محصول</button>}
    {!definition.profiles.length&&<small>برای محاسبهٔ کارایی سرعت، محصول و سرعت مبنا را در تنظیمات دستگاه ثبت کنید.</small>}
   </div>
   {form.products.map((p,i)=><div className="oe-fields oe-product" key={i}>
    <Field label={'محصول '+num(i+1,0)}><select value={p.profileId} onChange={e=>product(i,{profileId:e.target.value})}>
     <option value="">انتخاب محصول</option>{definition.profiles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
    </select></Field>
    <Field label="کل تولید (عدد)"><input inputMode="numeric" value={p.total??''} onChange={e=>product(i,{total:e.target.value})}/></Field>
    {oldQuality&&<Field label="نامنطبق (عدد)"><input inputMode="numeric" value={p.rejected??''} onChange={e=>product(i,{rejected:e.target.value})}/></Field>}
    <button type="button" className="button ghost small" onClick={()=>update({products:form.products.filter((_,n)=>n!==i)})}>حذف محصول</button>
   </div>)}
   <details className="oe-extra"><summary>اپراتور، سرپرست، شماره تانک و توضیحات</summary>
    <div className="oe-fields">
     <Field label="نام اپراتور"><input maxLength={100} value={form.operator||''} onChange={e=>update({operator:e.target.value})}/></Field>
     <Field label="نام سرپرست"><input maxLength={100} value={form.supervisor||''} onChange={e=>update({supervisor:e.target.value})}/></Field>
     <Field label="شماره تانک"><input maxLength={100} value={form.batch||''} onChange={e=>update({batch:e.target.value})}/></Field>
     <Field label="یادداشت"><textarea rows={1} maxLength={1000} value={form.note||''} onChange={e=>update({note:e.target.value})}/></Field>
    </div>
   </details>
   <div className="toolbar oe-subhead"><h3>توقف‌های دستگاه</h3>
    <button type="button" className="button secondary small" disabled={form.stops.length>=100} onClick={()=>update({stops:[...form.stops,{start:'',end:'',kind:'technical',reason:'',componentIds:[]}]})}>+ توقف</button>
   </div>
   {row&&<FileStops row={row} apply={applyEvents} known={(a,b)=>form.stops.some(s=>s.start===a&&s.end===b)}/>}
   {fileNote&&<p role="status">{fileNote}</p>}
   {form.stops.map((s,i)=><div className="oe-stop" key={i}>
    <div className="oe-stop-fields">
     <Field label={'توقف '+num(i+1,0)}><select value={s.kind} onChange={e=>stop(i,{kind:e.target.value})}>{kinds.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
     <Field label="شروع توقف"><Time24 label={'ساعت شروع توقف '+num(i+1,0)} value={s.start} disabled={!editable||busy} onChange={value=>stop(i,{start:value})}/></Field>
     <Field label="شروع مجدد"><Time24 label={'ساعت پایان توقف '+num(i+1,0)} value={s.end} disabled={!editable||busy} onChange={value=>stop(i,{end:value})}/></Field>
     <Field label="علت توقف"><input list={'oee-reasons-'+i} maxLength={300} value={s.reason} onChange={e=>{
       const reason=e.target.value;
       const kind=stopKind(reason,s.kind);
       stop(i,{reason,kind});
      }}/>
      <datalist id={'oee-reasons-'+i}>{['خرابی مکانیکی','خرابی برق','خرابی پنوماتیک','CIP / شست‌وشو','تعویض محصول','انتظار محصول','انتظار بسته‌بندی'].map(x=><option value={x} key={x}/>)}</datalist>
     </Field>
     <b>{Number.isFinite(toMinute(s.start)+toMinute(s.end))?num((toMinute(s.end)-toMinute(s.start)+1440)%1440,0)+' دقیقه':'—'}</b>
     <button type="button" className="button ghost small" onClick={()=>update({stops:form.stops.filter((_,n)=>n!==i)})}>حذف توقف</button>
    </div>
    <details><summary>اجزای درگیر و تحلیل علت ریشه‌ای</summary>
     <div className="mt-2 flex flex-wrap gap-3">{definition.components.map(c=><label className="flex items-center gap-2 text-sm" key={c.id}><input type="checkbox" checked={s.componentIds.includes(c.id)} onChange={e=>stop(i,{componentIds:e.target.checked?[...s.componentIds,c.id]:s.componentIds.filter(x=>x!==c.id)})}/>{c.name}</label>)}</div>
     <div className="grid gap-3 md:grid-cols-2"><Field label="علت ریشه‌ای"><textarea maxLength={1000} value={s.rootCause||''} onChange={e=>stop(i,{rootCause:e.target.value})}/></Field><Field label="اقدام اصلاحی"><textarea maxLength={1000} value={s.action||''} onChange={e=>stop(i,{action:e.target.value})}/></Field></div>
    </details>
   </div>)}
   {saved?.state==='final'&&<Field label="علت اصلاح گزارش نهایی"><input maxLength={500} value={form.revisionReason||''} onChange={e=>update({revisionReason:e.target.value})}/></Field>}
  </fieldset>
  <ErrorBox text={previewError}/>{calculating&&<small className="muted">در حال محاسبه…</small>}
  <MetricCards data={metrics}/><ErrorBox text={error}/>
  <div className="toolbar oe-footer">{editable&&<>
   <button className="button primary" disabled={busy} onClick={()=>save('final')}>{busy?'در حال ذخیره…':'ثبت نهایی شیفت'}</button>
   <button className="button ghost" disabled={busy} onClick={()=>save('draft')}>ذخیره پیش‌نویس</button>
  </>}<span className="muted">{saved?'آخرین ثبت توسط '+(saved.updatedBy||''):'هنوز ثبت نشده'}</span></div>
 </div>;
}

function useLinkedAssets(initial:Line) {
 const groups=useMemo(
  ()=>assetBatches([initial.assetId,...initial.components.map(part=>part.assetId)]),
  [initial]
 );
 const pending=useMemo(()=>new Map<string,Asset|null|undefined>(
  groups.flat().map(id=>[id,undefined])
 ),[groups]);
 const [assets,setAssets]=useState(pending);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!groups.length)return;
  const controller=new AbortController();
  setAssets(pending);
  setError('');
  async function load(){
   try{
    const rows=await Promise.all(groups.map(ids=>
     api<PageResult<Asset>>('/catalog/assets?pageSize=100&ids='+encodeURIComponent(ids.join(',')),
      {signal:controller.signal})
    ));
    if(controller.signal.aborted)return;
    const found=new Map(rows.flatMap(r=>r.items).map(asset=>[asset.id,asset]));
    // An omitted ID stays linked until explicitly changed. It is never cleared silently.
    setAssets(new Map([...pending.keys()].map(id=>[id,found.get(id)??null])));
   }catch(e){
    if(!controller.signal.aborted)setError(errorText(e));
   }
  }
  void load();
  return ()=>controller.abort();
 },[groups,pending,attempt]);
 return {assets,error,retry:()=>setAttempt(n=>n+1)};
}

function LineEditor({initial,close,done}:{initial:Line;close:()=>void;done:(line:Line)=>void}) {
 const linked=useLinkedAssets(initial);
 const [form,setForm]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const profile=(i:number,patch:Partial<Profile>)=>setForm({...form,profiles:form.profiles.map((p,n)=>n===i?{...p,...patch}:p)});
 const part=(i:number,patch:Partial<Part>)=>setForm({...form,components:form.components.map((p,n)=>n===i?{...p,...patch}:p)});
 async function save(){setBusy(true);setError('');try{if(form.profiles.some(p=>Number.isNaN(entryNumber(p.idealRate))))throw new Error('سرعت استاندارد باید عدد باشد.');const body={...form,profiles:form.profiles.map(p=>({...p,idealRate:entryNumber(p.idealRate)}))};done(await(initial.id?put<Line>('/oee/lines/'+initial.id,body):post<Line>('/oee/lines',body)));}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <Modal title={initial.id?'تنظیمات خط و اجزا':'تعریف خط جدید'} close={close} wide locked={busy}><ErrorBox text={linked.error} retry={linked.retry}/><fieldset disabled={busy} className="min-w-0 border-0 p-0"><div className="grid gap-3 md:grid-cols-3"><Field label="کد خط"><input maxLength={60} value={form.code} onChange={e=>setForm({...form,code:e.target.value})}/></Field><Field label="نام خط"><input maxLength={100} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></Field><Field label="سالن"><input maxLength={100} value={form.hall} onChange={e=>setForm({...form,hall:e.target.value})}/></Field></div><Field label="اتصال به تجهیز موجود؛ اختیاری"><CatalogSelect kind="assets" linkedAssets={linked.assets} value={form.assetId||''} onChange={id=>setForm({...form,assetId:id})}/></Field><label className="flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={e=>setForm({...form,active:e.target.checked})}/>خط فعال است</label>
 <ShiftPresets value={form.shiftTimes||{}} change={shiftTimes=>setForm({...form,shiftTimes})}/>
 <div className="toolbar mt-5"><h3>محصول و سرعت استاندارد</h3><button type="button" className="button ghost small" disabled={form.profiles.length>=100} onClick={()=>setForm({...form,profiles:[...form.profiles,{id:requestId(),name:'',idealRate:''}]})}>+ محصول</button></div><p className="muted">سرعت بر حسب تعداد بسته در دقیقه است. اگر هنوز مشخص نیست خالی بگذارید؛ OEE تا تکمیل سرعت ناقص نمایش داده می‌شود.</p>{form.profiles.map((p,i)=><div className="mb-3 grid items-end gap-3 md:grid-cols-3" key={p.id}><Field label="نام محصول"><input maxLength={100} value={p.name} onChange={e=>profile(i,{name:e.target.value})}/></Field><Field label="سرعت ایده‌آل (عدد/دقیقه)"><input inputMode="decimal" value={p.idealRate??''} onChange={e=>profile(i,{idealRate:e.target.value})}/></Field><button type="button" className="button ghost small" onClick={()=>setForm({...form,profiles:form.profiles.filter((_,n)=>n!==i)})}>حذف از تنظیمات آینده</button></div>)}
 <div className="toolbar mt-5"><h3>اجزای خط برای تحلیل خرابی</h3><button type="button" className="button ghost small" disabled={form.components.length>=100} onClick={()=>setForm({...form,components:[...form.components,{id:requestId(),name:'',assetId:null}]})}>+ جزء</button></div>{form.components.map((p,i)=><div className="mb-3 grid items-end gap-3 md:grid-cols-3" key={p.id}><Field label="نام جزء"><input maxLength={100} value={p.name} onChange={e=>part(i,{name:e.target.value})}/></Field><Field label="اتصال به تجهیز؛ اختیاری"><CatalogSelect kind="assets" linkedAssets={linked.assets} value={p.assetId||''} onChange={id=>part(i,{assetId:id})}/></Field><button type="button" className="button ghost small" onClick={()=>setForm({...form,components:form.components.filter((_,n)=>n!==i)})}>حذف از تنظیمات آینده</button></div>)}<p className="muted">سوابق قدیمی با نام اجزا و سرعت زمان ثبت حفظ می‌شوند. برای کنار گذاشتن خط دارای سابقه، آن را غیرفعال کنید.</p><ErrorBox text={error}/><div className="toolbar"><button className="button primary" disabled={busy} onClick={save}>{busy?'در حال ذخیره…':'ذخیره تنظیمات'}</button><button className="button ghost" disabled={busy} onClick={close}>بستن</button></div></fieldset></Modal>;
}

function OeeReport({lineId,day,open}:{lineId:string;day:string;open:(sheet:Sheet&{lineId:string})=>void}) {
 const [from,setFrom]=useState(()=>firstJalaliMonthDay(day)),[to,setTo]=useState(day),[page,setPage]=useState(1);
 const report=useResource<PageResult<Sheet&{lineId:string}>&{metrics?:Metrics;finalCount?:number;machines?:MachineSummary[]}>('/oee/report?'+new URLSearchParams({from,to,view:'summary',...(lineId?{lineId}:{}),page:String(page),pageSize:'25'}),emptyPage());
 useEffect(()=>{setPage(1);},[from,to,lineId]);
 return <div className="panel !p-5"><h2>گزارش و سوابق کارکرد</h2><div className="grid gap-4 md:grid-cols-2"><Field label="از تاریخ"><JalaliDate value={from} onChange={setFrom}/></Field><Field label="تا تاریخ"><JalaliDate value={to} onChange={setTo}/></Field></div><p className="muted">{lineId?'خط انتخاب‌شده':'همه خطوط'} · شاخص‌ها فقط از شیفت‌های نهایی محاسبه می‌شوند. برای دیدن برگه روی ردیف شیفت بزنید.</p><ErrorBox text={report.error} retry={report.reload}/>{report.loading?<Loading/>:<>{report.data.finalCount?<><MetricCards data={report.data.metrics}/><MachineTable machines={report.data.machines||[]} from={from} to={to}/></>:<p className="oe-file">در این بازه شیفت نهایی ثبت نشده است.</p>}<ServerTable result={report.data} changePage={setPage} rowKey={s=>s.id!} openWholeRow onRow={open} columns={[{title:'تاریخ',cell:s=>dateFa(s.workDate)},{title:'خط',cell:s=>s.lineSnapshot?.name},{title:'شیفت',cell:s=>s.shift==='morning'?'صبح':'شب'},{title:'وضعیت',cell:s=>s.state==='final'?'نهایی':'پیش‌نویس'},{title:'کارکرد (ساعت:دقیقه)',cell:s=>s.metrics?durationClock(Number(s.metrics.runMinutes)):'—'},{title:'توقف فنی (دقیقه)',cell:s=>num(s.metrics?.technicalMinutes,0)},{title:'تعداد خرابی',cell:s=>num(s.metrics?.failureCount,0)}]}/></>}</div>;
}
