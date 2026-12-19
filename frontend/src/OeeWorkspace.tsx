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
type Line={id:string;code:string;name:string;hall:string;assetId?:string|null;version:number;active:boolean;profiles:Profile[];components:Part[]};
type Stop={start:string;end:string;kind:string;reason:string;componentIds:string[];rootCause?:string;action?:string;minutes?:number};
type Product={profileId:string;total:number|string|null;rejected:number|string|null};
type Metrics={warnings:string[];[key:string]:number|string|string[]|null};
type Sheet={id?:string;version:number;workDate:string;shift:string;state:string;start:string;end:string;products:Product[];stops:Stop[];note?:string;revisionReason?:string;lineSnapshot?:Line;metrics?:Metrics;updatedBy?:string};
type Day={line:Line;sheets:Sheet[]};
const shifts=[{id:'morning',name:'صبح'},{id:'night',name:'شب'}];
const kinds=[{id:'technical',name:'توقف فنی / خرابی'},{id:'nontechnical',name:'توقف غیرفنی'},{id:'planned',name:'برنامه‌ریزی‌شده؛ CIP / شست‌وشو / تعویض'}];
const initialLine=():Line=>({id:'',code:'',name:'',hall:'',assetId:null,version:0,active:true,profiles:[],components:[]});
function MetricCards({data,compact=false}:{data?:Metrics|null;compact?:boolean}) {
 if(!data)return null;
 const value=(key:string,suffix='',div=1)=>data[key]==null?'—':key==='runMinutes'?durationClock(Number(data[key])):num(Number(data[key])/div,2)+suffix;
 const items=[['کارکرد محاسباتی (ساعت:دقیقه)','runMinutes','',1],['کل تولید (عدد)','total','',1],['تولید سالم (عدد)','good','',1],['نامنطبق (عدد)','rejected','',1],['تعداد توقف فنی','failureCount','',1],['مجموع توقف فنی','technicalMinutes',' دقیقه',1],['توقف فنی / کارکرد','technicalStopToRunPercent','٪',1],['دسترس‌پذیری فنی','technicalAvailability','٪',1],['MTBF','mtbfMinutes',' ساعت',60],['میانگین بازگردانی MTTR','mttrRestorationMinutes',' دقیقه',1],['OEE فنی شرکت','technicalOee','٪',1]] as const;
 return <><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{items.map(([label,key,suffix,div])=><div className="panel !mb-0 !p-4" key={key}><div className="muted text-xs">{label}</div><strong className="mt-2 block text-xl">{value(key,suffix,div)}</strong></div>)}</div>{data.warnings?.map(x=><div className="alert" key={x}>{x}</div>)}{!compact&&<details className="mt-4"><summary>مبنای محاسبه و سایر شاخص‌ها</summary><div className="grid grid-cols-2 gap-3 p-3 md:grid-cols-4">{[['کل زمان شیفت (مبنای محاسبه)','productionMinutes',' دقیقه'],['CIP و برنامه‌ریزی‌شده (جزو کارکرد)','plannedMinutes',' دقیقه'],['غیرفنی (جزو کارکرد)','nontechnicalMinutes',' دقیقه'],['سرعت واقعی','actualRate',' عدد/دقیقه'],['کارایی سرعت','performance','٪'],['کیفیت تعدادی','countQuality','٪'],['کیفیت موزون محصول','quality','٪'],['دسترس‌پذیری تولید','availability','٪'],['OEE تولید','oee','٪']].map(([label,key,suffix])=><div key={key}><small>{label}</small><b className="block">{value(key,suffix)}</b></div>)}</div><p className="muted">مبنای محاسبه، کل زمان شیفت است. CIP، شست‌وشو، تعویض محصول و توقف غیرفنی جزو کارکرد حساب می‌شوند و از مبنا کسر نمی‌شوند. فقط توقف فنی، کارکرد و دسترس‌پذیری را کاهش می‌دهد: کارکرد = کل زمان شیفت − توقف فنی؛ دسترس‌پذیری فنی = کارکرد ÷ کل زمان شیفت. MTTR این فرم مدت توقف تا بازگردانی است. کیفیت موزون برای محصولات با سرعت متفاوت استفاده می‌شود. شاخص‌های ماهانه از جمع زمان و تعداد محاسبه می‌شوند.</p></details>}</>;
}

export default function OeeWorkspace(context:PageProps) {
 const editable=context.user.role==='planner';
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
 return <><PageHeader title="کارکرد خطوط و OEE" subtitle="ورود ساده برگه روزانه؛ تمرکز بر توقف فنی و تحلیل خرابی اجزای خط">{editable&&<button className="button ghost" disabled={dirty||saving||daily.refreshing} onClick={()=>setEdit(daily.data?.line||initialLine())}>{daily.data?'تعریف و تنظیمات خط':'تعریف خط جدید'}</button>}{editable&&lineId&&<button className="button ghost" disabled={dirty||saving||daily.refreshing} onClick={()=>setEdit(initialLine())}>خط جدید</button>}</PageHeader>
 <div className="panel !p-5"><div className="toolbar"><button className={'button '+(mode==='entry'?'primary':'ghost')} onClick={()=>mode!=='entry'&&guarded(()=>setMode('entry'))}>ثبت برگه روزانه</button><button className={'button '+(mode==='report'?'primary':'ghost')} onClick={()=>mode!=='report'&&guarded(()=>setMode('report'))}>گزارش و سوابق</button></div><ErrorBox text={lines.error} retry={lines.reload}/><div className="grid gap-4 md:grid-cols-3"><Field label="جستجوی خط"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="کد یا نام خط"/></Field><Field label="خط"><select aria-label="خط" value={lineId} onChange={e=>guarded(()=>setLineId(e.target.value))}><option value="">خط را انتخاب کنید</option>{lineId&&!lines.data.items.some(l=>l.id===lineId)&&daily.data&&<option value={lineId}>{daily.data.line.name}</option>}{lines.data.items.map(l=><option key={l.id} value={l.id}>{l.code} · {l.name}{!l.active?' (غیرفعال)':''}</option>)}</select></Field><Field label="تاریخ برگه"><JalaliDate value={day} onChange={value=>value!==day&&guarded(()=>setDay(value))}/></Field></div><PageControls page={linePage} total={lines.data.total} change={setLinePage} busy={lines.loading}/></div>
 {mode==='report'?<OeeReport lineId={lineId} day={day} open={s=>guarded(()=>{setLineId(s.lineId);setDay(s.workDate);setShift(s.shift);setMode('entry');})}/>:!lineId?<Empty title="یک خط را انتخاب کنید" detail="خط و محصولات آن یک‌بار تعریف می‌شوند؛ سپس برگه صبح و شب را وارد کنید."/>:<><ErrorBox text={daily.error} retry={()=>guarded(daily.reload)}/>{daily.loading||daily.refreshing?<Loading/>:daily.data&&<><div className="toolbar" role="tablist" aria-label="شیفت کار"><span className="muted">{daily.data.line.name} · {dateFa(day)}</span>{shifts.map(s=><button role="tab" aria-selected={shift===s.id} className={'button '+(shift===s.id?'primary':'ghost')} key={s.id} onClick={()=>shift!==s.id&&guarded(()=>setShift(s.id))}>شیفت {s.name} · {daily.data!.sheets.find(x=>x.shift===s.id)?.state==='final'?'ثبت نهایی':daily.data!.sheets.some(x=>x.shift===s.id)?'پیش‌نویس':'ثبت نشده'}</button>)}</div><ShiftEditor key={lineId+day+shift+String(current?.version||0)} line={daily.data.line} day={day} shift={shift} saved={current} editable={editable} dirty={changed} busy={saving} setBusy={setSaving} done={acceptSheet}/></>}</>}
 {edit&&<LineEditor initial={edit} close={()=>setEdit(null)} done={line=>{setEdit(null);setLineId(line.id);lines.reload();if(line.id===lineId)daily.reload();context.notify('تنظیمات خط ذخیره شد.');}}/>}</>;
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
  note:form.note,revisionReason:form.revisionReason
 });
}

type EditorProps={
 line:Line;day:string;shift:string;saved?:Sheet;editable:boolean;
 dirty:(v:boolean)=>void;busy:boolean;setBusy:(value:boolean)=>void;done:(sheet:Sheet)=>void
};

function ShiftEditor({line,day,shift,saved,editable,dirty,busy,setBusy,done}:EditorProps) {
 const definition=saved?.lineSnapshot||line;
 const [form,setForm]=useState<Sheet>(()=>saved||{
  version:0,workDate:day,shift,state:'draft',start:'',end:'',products:[],stops:[]
 });
 const [error,setError]=useState('');
 const update=(patch:Partial<Sheet>)=>{
  setForm(v=>({...v,...patch}));
  setError('');
  dirty(true);
 };
 const invalidCounts=form.products.some(p=>[p.total,p.rejected].some(x=>{
  const n=entryNumber(x);
  return n!==null&&(!Number.isInteger(n)||n<0||n>1_000_000_000);
 }));
 const payload=shiftBody(form,line,day,shift);
 // Compare the normalized request, not the user's display formatting. Invalid
 // counts stringify to null and must never reuse a valid unknown-count result.
 const key=!invalidCounts&&form.start&&form.end?payload:'';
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
  if(invalidCounts){setError('تعداد تولید و نامنطبق باید عدد صحیح معتبر باشد.');return;}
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
 return <div className="panel !p-5"><h2>برگه شیفت {shift==='morning'?'صبح':'شب'}</h2><p className="muted">پایانِ پیش از شروع، روز بعد محسوب می‌شود.</p><fieldset disabled={!editable||busy} className="min-w-0 border-0 p-0"><div className="grid gap-4 md:grid-cols-2"><Field label="شروع شیفت"><Time24 label="ساعت شروع شیفت" value={form.start} disabled={!editable||busy} onChange={value=>update({start:value})}/></Field><Field label="پایان شیفت"><Time24 label="ساعت پایان شیفت" value={form.end} disabled={!editable||busy} onChange={value=>update({end:value})}/></Field></div>
 <div className="toolbar mt-6"><h3>تولید و کیفیت؛ تعداد بسته</h3><button type="button" className="button ghost small" disabled={form.products.length>=30} onClick={()=>update({products:[...form.products,{profileId:'',total:'',rejected:''}]})}>+ محصول</button></div>{!definition.profiles.length&&<p className="muted">ابتدا محصول و سرعت استاندارد را در تنظیمات خط تعریف کنید.</p>}
 {form.products.map((p,i)=><div className="mb-3 grid items-end gap-3 rounded-xl border border-slate-600 p-3 md:grid-cols-4" key={i}><Field label={'محصول '+num(i+1,0)}><select value={p.profileId} onChange={e=>product(i,{profileId:e.target.value})}><option value="">انتخاب محصول</option>{definition.profiles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="کل تولید (عدد)"><input inputMode="numeric" value={p.total??''} onChange={e=>product(i,{total:e.target.value})}/></Field><Field label="نامنطبق / ضایعات (عدد)" hint="اگر ضایعات ندارید، صفر وارد کنید."><input inputMode="numeric" value={p.rejected??''} onChange={e=>product(i,{rejected:e.target.value})}/></Field><button type="button" className="button ghost small" onClick={()=>update({products:form.products.filter((_,n)=>n!==i)})}>حذف محصول</button></div>)}
 <div className="toolbar mt-6"><h3>توقف‌های خط</h3><button type="button" className="button ghost small" disabled={form.stops.length>=100} onClick={()=>update({stops:[...form.stops,{start:'',end:'',kind:'technical',reason:'',componentIds:[]}]})}>+ توقف</button></div>{!form.stops.length&&<p className="muted">اگر توقفی ثبت نشده، ردیف اضافه نکنید.</p>}
 {form.stops.map((s,i)=><div className="mb-4 rounded-xl border border-slate-600 p-4" key={i}><div className="grid items-end gap-3 md:grid-cols-4"><Field label={'توقف '+num(i+1,0)}><select value={s.kind} onChange={e=>stop(i,{kind:e.target.value})}>{kinds.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></Field><Field label="شروع توقف"><Time24 label={'ساعت شروع توقف '+num(i+1,0)} value={s.start} disabled={!editable||busy} onChange={value=>stop(i,{start:value})}/></Field><Field label="پایان / شروع مجدد"><Time24 label={'ساعت پایان توقف '+num(i+1,0)} value={s.end} disabled={!editable||busy} onChange={value=>stop(i,{end:value})}/></Field><button type="button" className="button ghost small" onClick={()=>update({stops:form.stops.filter((_,n)=>n!==i)})}>حذف توقف</button></div><div className="mt-3 grid gap-3 md:grid-cols-2"><Field label="علت توقف"><input list={'oee-reasons-'+i} maxLength={300} value={s.reason} onChange={e=>stop(i,{reason:e.target.value})}/><datalist id={'oee-reasons-'+i}>{['خرابی مکانیکی','خرابی برق','خرابی پنوماتیک','CIP / شست‌وشو','تعویض محصول','انتظار محصول','انتظار بسته‌بندی'].map(x=><option value={x} key={x}/>)}</datalist></Field><div><span className="text-sm">اجزای درگیر؛ اختیاری</span><div className="mt-2 flex flex-wrap gap-3">{definition.components.map(c=><label className="flex items-center gap-2 text-sm" key={c.id}><input type="checkbox" checked={s.componentIds.includes(c.id)} onChange={e=>stop(i,{componentIds:e.target.checked?[...s.componentIds,c.id]:s.componentIds.filter(x=>x!==c.id)})}/>{c.name}</label>)}{!definition.components.length&&<small className="muted">در تنظیمات خط تعریف شود.</small>}</div></div></div><details className="mt-3"><summary>تحلیل ریشه‌ای RCA؛ اختیاری</summary><div className="mt-3 grid gap-3 md:grid-cols-2"><Field label="علت ریشه‌ای"><textarea maxLength={1000} value={s.rootCause||''} onChange={e=>stop(i,{rootCause:e.target.value})}/></Field><Field label="اقدام اصلاحی"><textarea maxLength={1000} value={s.action||''} onChange={e=>stop(i,{action:e.target.value})}/></Field></div></details></div>)}
 <Field label="یادداشت"><textarea maxLength={1000} value={form.note||''} onChange={e=>update({note:e.target.value})}/></Field>{saved?.state==='final'&&<Field label="علت اصلاح گزارش نهایی"><input maxLength={500} value={form.revisionReason||''} onChange={e=>update({revisionReason:e.target.value})}/></Field>}</fieldset>
 <div className="mt-5"><ErrorBox text={previewError}/>{calculating&&<small className="muted">در حال محاسبه…</small>}<MetricCards data={metrics}/></div><ErrorBox text={error}/><div className="toolbar mt-6">{editable&&<><button className="button primary" disabled={busy} onClick={()=>save('final')}>{busy?'در حال ذخیره…':'ثبت نهایی شیفت'}</button><button className="button ghost" disabled={busy} onClick={()=>save('draft')}>ذخیره پیش‌نویس</button></>}<span className="muted">{saved?'آخرین ثبت: '+(saved.updatedBy||''):'هنوز ثبت نشده'} · مبنای تاریخی سرعت در برگه حفظ می‌شود.</span></div></div>;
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
 <div className="toolbar mt-5"><h3>محصول و سرعت استاندارد</h3><button type="button" className="button ghost small" disabled={form.profiles.length>=100} onClick={()=>setForm({...form,profiles:[...form.profiles,{id:requestId(),name:'',idealRate:''}]})}>+ محصول</button></div><p className="muted">سرعت بر حسب تعداد بسته در دقیقه است. اگر هنوز مشخص نیست خالی بگذارید؛ OEE تا تکمیل سرعت ناقص نمایش داده می‌شود.</p>{form.profiles.map((p,i)=><div className="mb-3 grid items-end gap-3 md:grid-cols-3" key={p.id}><Field label="نام محصول"><input maxLength={100} value={p.name} onChange={e=>profile(i,{name:e.target.value})}/></Field><Field label="سرعت ایده‌آل (عدد/دقیقه)"><input inputMode="decimal" value={p.idealRate??''} onChange={e=>profile(i,{idealRate:e.target.value})}/></Field><button type="button" className="button ghost small" onClick={()=>setForm({...form,profiles:form.profiles.filter((_,n)=>n!==i)})}>حذف از تنظیمات آینده</button></div>)}
 <div className="toolbar mt-5"><h3>اجزای خط برای تحلیل خرابی</h3><button type="button" className="button ghost small" disabled={form.components.length>=100} onClick={()=>setForm({...form,components:[...form.components,{id:requestId(),name:'',assetId:null}]})}>+ جزء</button></div>{form.components.map((p,i)=><div className="mb-3 grid items-end gap-3 md:grid-cols-3" key={p.id}><Field label="نام جزء"><input maxLength={100} value={p.name} onChange={e=>part(i,{name:e.target.value})}/></Field><Field label="اتصال به تجهیز؛ اختیاری"><CatalogSelect kind="assets" linkedAssets={linked.assets} value={p.assetId||''} onChange={id=>part(i,{assetId:id})}/></Field><button type="button" className="button ghost small" onClick={()=>setForm({...form,components:form.components.filter((_,n)=>n!==i)})}>حذف از تنظیمات آینده</button></div>)}<p className="muted">سوابق قدیمی با نام اجزا و سرعت زمان ثبت حفظ می‌شوند. برای کنار گذاشتن خط دارای سابقه، آن را غیرفعال کنید.</p><ErrorBox text={error}/><div className="toolbar"><button className="button primary" disabled={busy} onClick={save}>{busy?'در حال ذخیره…':'ذخیره تنظیمات'}</button><button className="button ghost" disabled={busy} onClick={close}>بستن</button></div></fieldset></Modal>;
}

function OeeReport({lineId,day,open}:{lineId:string;day:string;open:(sheet:Sheet&{lineId:string})=>void}) {
 const [from,setFrom]=useState(()=>firstJalaliMonthDay(day)),[to,setTo]=useState(day),[page,setPage]=useState(1);
 const report=useResource<PageResult<Sheet&{lineId:string}>&{metrics?:Metrics;finalCount?:number}>('/oee/report?'+new URLSearchParams({from,to,...(lineId?{lineId}:{}),page:String(page),pageSize:'25'}),emptyPage());
 useEffect(()=>{setPage(1);},[from,to,lineId]);
 return <div className="panel !p-5"><h2>گزارش و سوابق کارکرد</h2><div className="grid gap-4 md:grid-cols-2"><Field label="از تاریخ"><JalaliDate value={from} onChange={setFrom}/></Field><Field label="تا تاریخ"><JalaliDate value={to} onChange={setTo}/></Field></div><p className="muted">{lineId?'خط انتخاب‌شده':'همه خطوط'} · شاخص‌های بالا فقط از ثبت‌های نهایی محاسبه می‌شوند؛ پیش‌نویس‌ها در فهرست مشخص‌اند.</p><ErrorBox text={report.error} retry={report.reload}/>{report.loading?<Loading/>:<><MetricCards data={report.data.metrics}/><ServerTable result={report.data} changePage={setPage} rowKey={s=>s.id!} onRow={open} columns={[{title:'تاریخ',cell:s=>dateFa(s.workDate)},{title:'خط',cell:s=>s.lineSnapshot?.name},{title:'شیفت',cell:s=>s.shift==='morning'?'صبح':'شب'},{title:'وضعیت',cell:s=>s.state==='final'?'نهایی':'پیش‌نویس'},{title:'کارکرد (ساعت:دقیقه)',cell:s=>s.metrics?durationClock(Number(s.metrics.runMinutes)):'—'},{title:'توقف فنی (دقیقه)',cell:s=>num(s.metrics?.technicalMinutes,0)},{title:'تعداد خرابی',cell:s=>num(s.metrics?.failureCount,0)}]}/></>}</div>;
}
