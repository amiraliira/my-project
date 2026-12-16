import {useId,useState} from 'react';
import {post,put} from './api';
import {PageControls,emptyPage} from './Catalog';
import {SheetTables,SourceCellText} from './PmLibrary';
import type {PmTemplate,PmTemplateSummary,PmSheet} from './PmLibrary';
import type {PageProps} from './Orders';
import type {PageResult} from './types';
import {ErrorBox,Field,Icon,Loading,Modal,SearchInput,errorText,num,requestId,useDebounce,useResource} from './ui';
import './pm-designer.css';
import {isPendingPmChange,usePmRequestKey} from './pmGovernance';
import type {PmMutation} from './pmGovernance';
import {isChief} from './permissions';

const standardPeriods=['هفتگی','۱۵ روزه','۲۰ روزه','ماهانه','۴۵ روزه','دوماهه','سه‌ماهه','۱۵۰ روزه','شش‌ماهه','ده‌ماهه','سالانه'];
const periodUnits={
 day:{label:'روز',min:10,max:3650},
 week:{label:'هفته',min:1,max:48},
 month:{label:'ماه',min:1,max:120},
};
type PeriodUnit=keyof typeof periodUnits;
const unitKeys=Object.keys(periodUnits) as PeriodUnit[];

function periodDigits(value:string) {
 return value.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));
}
function readCustomPeriod(value:string) {
 if(standardPeriods.includes(value))return null;
 const match=/^(?:هر\s*)?(\d+)\s*(روز|هفته|ماه)(?:ه)?$/.exec(periodDigits(value.trim()));
 if(!match)return null;
 const unit=unitKeys.find(key=>periodUnits[key].label===match[2]);
 return unit?{unit,interval:Number(match[1])}:null;
}

interface Activity {id?:string;text:string;key:string;}
export function PmDesigner({template,context,close,saved}:{template?:PmTemplate;context:PageProps;close:()=>void;saved:(template?:PmTemplate)=>void}) {
 const[title,setTitle]=useState(template?.title||''),[hall,setHall]=useState(template?.hall||''),[specialty,setSpecialty]=useState(template?.specialty||context.user.specialty||''),[formCode,setFormCode]=useState(template?.source?.formCode||'');
 const originalPeriod=template?.period||'ماهانه';
 const originalCustom=readCustomPeriod(originalPeriod);
 const [choice,setChoice]=useState(originalCustom?'custom':originalPeriod);
 const [unit,setUnit]=useState<PeriodUnit>(originalCustom?.unit||'day');
 const [amount,setAmount]=useState(originalCustom?String(originalCustom.interval):'');
 const {label,min,max}=periodUnits[unit],interval=Number(periodDigits(amount.trim()));
 const custom=choice==='custom';
 const validInterval=/^\d+$/.test(periodDigits(amount.trim()))&&interval>=min&&interval<=max;
 // A label-only change invalidates the plan mapping on the server. Keep the saved label when the cadence is unchanged.
 const period=!custom?choice:!validInterval?'':originalCustom?.unit===unit&&originalCustom.interval===interval
  ?originalPeriod:'هر '+interval.toLocaleString('fa-IR',{useGrouping:false})+' '+label;
 const intervalHint='عدد صحیح از '+num(min,0)+' تا '+num(max,0)+' '+label;
 const[activities,setActivities]=useState<Activity[]>(()=>template?template.tables.flatMap(t=>t.rows.flatMap(r=>r.cells.filter(c=>c.activity).map(c=>({id:c.id,text:c.text,key:c.id})))):[{key:requestId(),text:''}]);
 const[reason,setReason]=useState(''),[preview,setPreview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const requestPayload=usePmRequestKey(),proposed=!isChief(context.user.role),halls=context.boot.locations;
 const unitListId=useId();
 const unitLocked=context.user.role==='supervisor';
 const units=[...new Set([...(context.boot.specialties||[]),'مکانیک','برق','تاسیسات',template?.specialty||''].filter(Boolean))];
 const sheet:PmSheet={tables:[{id:'preview',direction:'rtl',rows:[{id:'header',cells:['ردیف','شرح فعالیت','نتیجهٔ بازدید'].map((text,i)=>({id:'header-'+i,text,colSpan:1,editable:false,activity:false}))},...activities.map((a,i)=>({id:a.key,cells:[{id:a.key+'-n',text:num(i+1,0),colSpan:1,editable:false,activity:false},{id:a.key+'-a',text:a.text,colSpan:1,editable:false,activity:true},{id:a.key+'-r',text:'',colSpan:1,editable:true,activity:false}]}))]}]};
 const save=async()=>{if(busy)return;setError('');if(custom&&!validInterval){setError('فاصلهٔ بازدید را وارد کنید. '+intervalHint);setPreview(false);return;}if(!title.trim()||!hall.trim()||!specialty.trim()||!period.trim()||!activities.length||activities.some(a=>!a.text.trim())){setError('نام برگه، سالن، واحد فنی، دوره و متن همهٔ فعالیت‌ها را کامل کنید.');setPreview(false);return;}if(template&&reason.trim().length<3){setError('علت اصلاح برگه را وارد کنید.');setPreview(false);return;}setBusy(true);try{const payload=requestPayload({version:template?.version,title:title.trim(),hall:hall.trim(),specialty:specialty.trim(),period,formCode:formCode.trim(),activities:activities.map(a=>({id:a.id,text:a.text.trim()})),reason:template?reason.trim():'طراحی برگهٔ جدید: '+title.trim()});const result=template?await put<PmMutation<PmTemplate>>('/pm/templates/'+encodeURIComponent(template.id)+'/design',payload):await post<PmMutation<PmTemplate>>('/pm/templates',payload);if(isPendingPmChange(result)){saved();context.notify('درخواست برای تأیید رئیس ثبت شد؛ تا تأیید، برگهٔ منتشرشده تغییر نمی‌کند.');}else{saved(result);context.notify(template?'برگه اصلاح شد؛ اجرای قبلی محفوظ است.':'برگه ساخته شد؛ زمان‌بندی و سرپرست را تعیین کنید.');}}catch(e){setError(errorText(e));}finally{setBusy(false);}};
 return <Modal title={template?'ویرایش برگهٔ طراحی‌شده':'طراحی برگهٔ جدید PM'} close={close} wide locked={busy}><form onSubmit={e=>{e.preventDefault();void save();}}><div className="modal-body pm-designer"><ErrorBox text={error}/>{proposed&&<div className="pm-proposal-note">این تغییر برای بررسی به رئیس ارسال می‌شود و پس از تأیید او در برنامه قرار می‌گیرد.</div>}<div className="pm-designer-tabs" role="tablist" aria-label="طراحی برگه"><button type="button" role="tab" aria-selected={!preview} onClick={()=>setPreview(false)}>مشخصات و فعالیت‌ها</button><button type="button" role="tab" aria-selected={preview} onClick={()=>setPreview(true)}>پیش‌نمایش برگه</button></div>
  {preview?<><div className="pm-designer-paper"><h3>{title||'نام برگه'}</h3><p>{hall||'سالن'} · {specialty} · {period||'فاصلهٔ بازدید را بررسی کنید'}</p>{formCode&&<bdi dir="ltr">{formCode}</bdi>}<SheetTables sheet={sheet} renderCell={cell=><SourceCellText cell={cell}/>}/><p>مجری: یک نفر · تاریخ انجام · ساعت شروع و پایان</p></div><p className="pm-section-note">نتیجهٔ هر فعالیت و زمان کار را تکنسین هنگام انجام تکمیل می‌کند.</p></>:<fieldset disabled={busy}><div className={custom?"pm-form-grid pm-custom-grid":"pm-form-grid"}><Field label="نام برگه *"><input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="مثلاً بازدید پمپ‌های سالن ماست"/></Field><Field label="سالن *"><input required list="pm-designer-halls" maxLength={120} value={hall} onChange={e=>setHall(e.target.value)} placeholder="سالن را انتخاب یا وارد کنید"/><datalist id="pm-designer-halls">{halls.map(h=><option key={h} value={h}/>)}</datalist></Field><Field label="واحد فنی برگه *" hint="سرپرست انجام را در مرحلهٔ تنظیم برنامه تعیین کنید."><input required maxLength={200} value={specialty} readOnly={unitLocked} list={unitLocked?undefined:unitListId} onChange={e=>setSpecialty(e.target.value)} placeholder="واحد را انتخاب یا وارد کنید"/><datalist id={unitListId}>{units.map(unit=><option key={unit} value={unit}/>)}</datalist></Field>
    <Field label="دورهٔ بازدید">
     <select value={choice} onChange={e=>setChoice(e.target.value)}>
      {standardPeriods.map(p=><option key={p}>{p}</option>)}
      {!originalCustom&&!standardPeriods.includes(originalPeriod)&&<option>{originalPeriod}</option>}
      <option value="custom">دورهٔ دیگر</option>
     </select>
    </Field>
    {custom&&<>
     <Field label="واحد دوره">
      <select value={unit} onChange={e=>setUnit(e.target.value as PeriodUnit)}>
       {unitKeys.map(key=><option key={key} value={key}>{periodUnits[key].label}</option>)}
      </select>
     </Field>
     <Field label={'هر چند '+label+'؟'} hint={intervalHint}>
      <input required inputMode="numeric" maxLength={4} value={amount} aria-invalid={!!amount&&!validInterval}
       onChange={e=>setAmount(e.target.value)} placeholder={unit==='day'?'مثلاً ۶۰':unit==='week'?'مثلاً ۳':'مثلاً ۷'}/>
     </Field>
    </>}
    <Field label="کد برگه — اختیاری"><input dir="ltr" maxLength={80} value={formCode} onChange={e=>setFormCode(e.target.value)}/></Field></div><div className="pm-designer-activity-head"><h3>فعالیت‌های بازدید</h3><span>{num(activities.length,0)} فعالیت</span></div><div className="pm-designer-activities">{activities.map((a,i)=><div className="pm-designer-row" key={a.key}><span>{num(i+1,0)}</span><textarea required rows={2} maxLength={2000} aria-label={'شرح فعالیت '+num(i+1,0)} value={a.text} onChange={e=>setActivities(current=>current.map(x=>x.key===a.key?{...x,text:e.target.value}:x))} placeholder="شرح دقیق کاری که باید انجام شود"/><button type="button" className="button ghost small" aria-label={'حذف فعالیت '+num(i+1,0)} disabled={activities.length===1} onClick={()=>setActivities(current=>current.filter(x=>x.key!==a.key))}><Icon name="close" size={18}/></button></div>)}</div><button type="button" className="button secondary" disabled={activities.length>=200} onClick={()=>setActivities(current=>[...current,{key:requestId(),text:''}])}><Icon name="plus"/>افزودن فعالیت</button>{template&&<Field label="علت اصلاح *"><textarea required minLength={3} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></Field>}<p className="pm-section-note">برگه پس از ساخت، پیش‌نویس است. در مرحلهٔ بعد، تجهیز، سرپرست و موعد انجام را مشخص کنید.</p></fieldset>}
 </div><div className="modal-footer"><button type="button" className="button ghost" disabled={busy} onClick={close}>انصراف</button><button className="button primary" disabled={busy}>{busy?'ثبت…':proposed?'ارسال برای تأیید رئیس':template?'ذخیرهٔ برگه':'ساخت برگه و تنظیم برنامه'}</button></div></form></Modal>;
}

export function PmRetire({template,context,close,saved}:{template:PmTemplate;context:PageProps;close:()=>void;saved:()=>void}) {
 const[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),requestPayload=usePmRequestKey(),proposed=!isChief(context.user.role);
 return <Modal title="حذف برگه از برنامهٔ آینده" close={close} locked={busy}><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{const result=await post<PmMutation<PmTemplate>>('/pm/templates/'+encodeURIComponent(template.id)+'/retire',requestPayload({version:template.version,reason:reason.trim()}));saved();context.notify(isPendingPmChange(result)?'درخواست حذف برای تأیید رئیس ثبت شد.':'برگه حذف شد؛ سوابق قبلی محفوظ است.');}catch(ex){setError(errorText(ex));}finally{setBusy(false);}}}><div className="modal-body"><ErrorBox text={error}/><h3>{template.title}</h3><p>صدور جدید این برگه متوقف می‌شود و از فهرست معمول کنار می‌رود. برگه‌های تخصیص‌یافته و گزارش‌های قبلی باقی می‌مانند. در بخش «برگه‌های حذف‌شده» امکان بازگرداندن آن وجود دارد.</p><Field label="علت حذف *"><textarea required minLength={3} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></Field></div><div className="modal-footer"><button type="button" className="button ghost" disabled={busy} onClick={close}>انصراف</button><button className="button danger" disabled={busy}>{busy?'ثبت…':proposed?'درخواست حذف برای رئیس':'حذف برگه'}</button></div></form></Modal>;
}

export function PmRetired({context,close,saved}:{context:PageProps;close:()=>void;saved:()=>void}) {
 const[q,setQ]=useState(''),[page,setPage]=useState(1),[selected,setSelected]=useState<PmTemplateSummary|null>(null),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),search=useDebounce(q,250),requestPayload=usePmRequestKey();
 const resource=useResource<PageResult<PmTemplateSummary>>('/pm/templates?retired=true&page='+page+'&pageSize=25&q='+encodeURIComponent(search),emptyPage());
 return <Modal title="برگه‌های حذف‌شده" close={close} wide locked={busy}><div className="modal-body"><ErrorBox text={resource.error} retry={resource.reload}/><ErrorBox text={error}/><SearchInput value={q} onChange={v=>{setQ(v);setPage(1);}} placeholder="نام برگهٔ حذف‌شده…"/>{resource.loading?<Loading/>:!resource.data.total?<p className="pm-section-note">برگهٔ حذف‌شده‌ای با این انتخاب وجود ندارد.</p>:resource.data.items.map(t=><div className="pm-retired-row" key={t.id}><div><strong>{t.title}</strong><small>{t.hall} · {t.specialty} · {t.period}</small></div><button className="button secondary small" disabled={busy} onClick={()=>{setSelected(t);setReason('');setError('');}}>بازگرداندن</button></div>)}{selected&&<form className="pm-retired-restore" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');try{const result=await post<PmMutation<PmTemplate>>('/pm/templates/'+encodeURIComponent(selected.id)+'/restore',requestPayload({version:selected.version,reason:reason.trim()}));setSelected(null);resource.reload();saved();context.notify(isPendingPmChange(result)?'درخواست بازگرداندن برای رئیس ثبت شد.':'برگه بازگردانده شد؛ برای صدور، برنامه را دوباره تأیید کنید.');}catch(ex){setError(errorText(ex));}finally{setBusy(false);}}}><h4>بازگرداندن {selected.title}</h4><Field label="علت بازگرداندن *"><textarea required minLength={3} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></Field><div className="pm-inline-actions"><button className="button primary" disabled={busy}>بازگرداندن برگه</button><button type="button" className="button ghost" disabled={busy} onClick={()=>setSelected(null)}>انصراف</button></div></form>}<PageControls page={resource.data.page} total={resource.data.total} pageSize={25} change={setPage} busy={busy||resource.loading}/></div><div className="modal-footer"><button className="button ghost" disabled={busy} onClick={close}>بستن</button></div></Modal>;
}
