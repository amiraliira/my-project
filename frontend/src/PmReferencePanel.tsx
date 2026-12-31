import {PmCalendarContext} from './pmCalendarContext';
import {useContext,useMemo,useState} from 'react';
import './pm-reference.css';
import {readMasterCalendar} from './PmMasterCalendar';
import {lookupReference,referenceDraft} from './pmReference';
import type {ReferenceKey} from './pmReference';
import {calendarWeeks,recurrenceSlots,weekNumber} from './pmSchedule';
import type {PmRecurrence,ScheduleSlot} from './pmSchedule';
import {num} from './ui';

type Props={detail:ReferenceKey; rule:PmRecurrence; manual:ScheduleSlot[]; year:number;
 suggestion?:Partial<PmRecurrence>|null; onDraft:(r:PmRecurrence)=>void; disabled:boolean};
const label=(slots:number[])=>slots.length?slots.map(x=>num(x,0)).join('، '):'بدون هفته';
export default function PmReference({detail,rule,manual,year,suggestion,onDraft,disabled}:Props){
 const {input,setInput}=useContext(PmCalendarContext);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const verified=useMemo(()=>input?readMasterCalendar(input).flatMap(r=>r.links):[],[input]);
 let row,problem='';
 if(input){
  try{row=lookupReference({format:'PAK-PM48-v1',rows:verified},detail,calendarWeeks(suggestion));}
  catch(e){problem=e instanceof Error?e.message:'مرجع قابل بررسی نیست.';}
 }
 const current=recurrenceSlots(rule,manual,year).map(s=>weekNumber(s.month,s.week));
 const overridden=!!rule.overrides?.length;
 const equal=row&&rule.unit!=='day'&&current.join()===row.slots.join()&&
    (rule.mode==='annual-slots'||calendarWeeks(rule)===row.weeks);
 return <details className="pm-reference">
  <summary>مقایسه با تقویم مرجع ۴۸ هفته‌ای</summary>
  <p>{input?'تقویم مرجع در این صفحه باز است.':'فایل PM48-reference.json را انتخاب کنید. فایل فقط در همین صفحه خوانده می‌شود.'}</p>
  <label className="mc-load">{loading?'در حال بررسی…':input?'تغییر فایل مرجع':'انتخاب فایل مرجع'}<input type="file"  accept=".json,application/json" aria-label="انتخاب فایل مرجع تقویم" disabled={loading||disabled}
   onChange={async e=>{
    const f=e.target.files?.[0];e.target.value='';setInput(null);setError('');
    if(!f)return;
    setLoading(true);
    try{
     if(f.size>1024*1024)throw Error();
     const raw=JSON.parse(await f.text());
     readMasterCalendar(raw);
     setInput(raw);
    }catch{setError('فایل JSON مرجع را بررسی کنید. حداکثر اندازه یک مگابایت است.');}
    finally{setLoading(false);}
   }}/></label>
  {(error||problem)&&<p role="alert">{error||problem}</p>}
  {row&&<div aria-live="polite">
   <b>کل سالنها · ردیف اکسل {num(row.row,0)} · {row.unit} · <bdi dir="ltr">{row.code}</bdi></b>
   <p>هفته‌های مرجع در سال کامل · {label(row.slots)}</p>
   <p>الگوی فعلی سال {year.toLocaleString('fa-IR',{useGrouping:false})} · {label(current)}</p>
   {overridden?<p>این برنامه اصلاحات سالانه دارد. برای حفظ آن‌ها، اختلاف‌ها را در جدول هفته‌ها جداگانه بررسی کنید.</p>
    :equal?<p>الگوی نمایش‌داده‌شده با مرجع یکسان است.</p>
    :<><p>پیشنهاد از اولین هفتهٔ مشخص‌شدهٔ سال انتخابی هر {num(row.weeks,0)} هفته تکرار می‌شود. پیش از ثبت، تاریخ شروع و نوبت‌های بعدی را بررسی کنید.</p>
    <button type="button" className="button outline small" disabled={disabled}
       onClick={()=>onDraft(referenceDraft(row,year))}>انتقال به پیش‌نویس این برگه</button></>}
  </div>}
 </details>;
}
