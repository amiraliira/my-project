import {useMemo,useState} from 'react';
import {Field,Icon,dateFa,num,todayIso} from './ui';
import {JalaliDate} from './JalaliDate';
import {pmMonths,recurrenceLabel,recurrenceSlots,toggleWeek,validRule,weekStart,persianYear} from './pmSchedule';
import type {PmRecurrence,ScheduleSlot} from './pmSchedule';

export const periodChoices = [
 ['week:1','هفتگی'],['day:15','هر ۱۵ روز'],['day:20','هر ۲۰ روز'],['month:1','ماهانه'],
 ['day:45','هر ۴۵ روز'],['month:2','دوماهه'],['month:3','سه‌ماهه'],['day:150','هر ۱۵۰ روز'],
 ['month:6','شش‌ماهه'],['month:10','ده‌ماهه'],['month:12','سالانه']
] as const;

export function periodChoice(rule:PmRecurrence) {
 if(rule.mode==='annual-slots')return 'manual';
 const value=rule.unit+':'+rule.interval;
 return periodChoices.some(([id])=>id===value)?value:'custom';
}

interface EditorProps {
 rule:PmRecurrence; manual:ScheduleSlot[]; active:boolean; start:string; year:number;
 custom:boolean; requiresConsent:boolean; sourceDays?:number; setYear:(year:number)=>void;
 update:(rule:Partial<PmRecurrence>)=>void; changeUnit:(unit:string)=>void;
 changeManual:(slots:ScheduleSlot[])=>void; useManual:()=>void;
}

export default function PmScheduleEditor({rule,manual,active,start,year,custom,requiresConsent,sourceDays,setYear,update,changeUnit,changeManual,useManual}:EditorProps) {
 const periodic=rule.mode==='source-period',exact=periodic&&rule.unit==='day';
 const [expanded,setExpanded]=useState(!periodic);
 const [onlyYear,setOnlyYear]=useState(!!rule.overrides?.length);
 const annualPattern=!periodic&&!onlyYear;
 const selected=annualPattern?manual:recurrenceSlots(rule,manual,year);
 const baseDays=exact?recurrenceSlots({...rule,overrides:[]},[],year):[];
 const currentChanges=(rule.overrides||[]).filter(s=>s.year===year);
 const today=todayIso();
 const anchor=rule.anchorDate||start;
 const showDates=validRule(rule);
 const future=useMemo(()=>{
  const dates:string[]=[];
  if(!validRule(rule))return dates;
  const firstYear=Math.max(year,persianYear(start),active?persianYear(today):year);
  for(let y=firstYear;y<=Math.min(1600,firstYear+30)&&dates.length<3;y++){
   for(const s of recurrenceSlots(rule,manual,y)){
    const iso=s.startDate||weekStart(y,s.month,s.week);
    if(iso>=start&&(!active||iso>today))dates.push(iso);
    if(dates.length===3)break;
   }
  }
  return dates;
 },[rule,year,manual,start,active,today]);
 const toggle=(month:number,week:number)=>{
  if(!annualPattern){update(toggleWeek(rule,year,month,week,manual));return;}
  const others=manual.filter(s=>s.month!==month||s.week!==week);
  changeManual(others.length===manual.length?[...others,{month,week}].sort((a,b)=>a.month-b.month||a.week-b.week):others);
 };
 const yearControl=<div className="pm-year-select">
  <button type="button" className="button ghost small" aria-label="سال قبل" disabled={year<=1300} onClick={()=>setYear(year-1)}>سال قبل</button>
  <b>{year.toLocaleString('fa-IR',{useGrouping:false})}</b>
  <button type="button" className="button ghost small" aria-label="سال بعد" disabled={year>=1600} onClick={()=>setYear(year+1)}>سال بعد</button>
 </div>;
 return <>
  {custom&&<div className="pm-form-grid">
   <Field label="واحد دوره"><select value={rule.unit} onChange={e=>changeUnit(e.target.value)}>
    <option value="day">روز</option><option value="week">هفته</option><option value="month">ماه</option>
   </select></Field>
   <Field label={exact?'هر چند روز؟':rule.unit==='week'?'هر چند هفته؟':'هر چند ماه؟'}>
    <input type="number" min={exact?10:1} max={exact?3650:rule.unit==='week'?48:120} value={rule.interval||''} onChange={e=>update({interval:Number(e.target.value)})}/>
   </Field>
  </div>}
  {periodic&&<div className="pm-first-visit">
   {exact?<div className="pm-exact-head">
    <Field label="تاریخ اولین نوبت — شمسی"><JalaliDate value={anchor} onChange={value=>{update({anchorDate:value});setYear(persianYear(value));}}/></Field>
    <div><strong>{recurrenceLabel(rule)}</strong>
     <p>صدور در تاریخ مشخص‌شده، با هفت روز مهلت انجام. تأخیر در انجام، نوبت بعد را جابه‌جا نمی‌کند.</p>
    </div>
   </div>:<>
    <h4>مبنای تکرار</h4>
    <div className="pm-form-grid pm-first-visit-fields">
     <Field label="سال"><input type="number" min="1300" max="1600" value={rule.anchorYear||''} onChange={e=>{const y=Number(e.target.value);update({anchorYear:y});if(Number.isInteger(y)&&y>=1300&&y<=1600)setYear(y);}}/></Field>
     <Field label="ماه"><select value={rule.anchorMonth} onChange={e=>update({anchorMonth:Number(e.target.value)})}>{pmMonths.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></Field>
     <Field label="هفته"><select value={rule.week} onChange={e=>update({week:Number(e.target.value)})}>{[1,2,3,4].map(w=><option key={w} value={w}>هفتهٔ {num(w,0)}</option>)}</select></Field>
    </div>
   </>}
   {!validRule(rule)&&<p role="alert" className="pm-message warning">{exact?'فاصله باید عدد صحیح بین ۱۰ و ۳۶۵۰ روز باشد.':'فاصله، سال، ماه و هفته را بررسی کنید.'}</p>}
  </div>}
  {showDates&&<div className="pm-visit-preview"><small>نوبت‌های برنامه از سال انتخابی</small>
    <div className="pm-exact-dates">{future.length?future.map(iso=><b key={iso}>{dateFa(iso)}</b>):'نوبتی در بازهٔ نمایش تعیین نشده است.'}</div>
    {exact&&anchor<start&&<p className="pm-message warning">نوبت‌های قبل از شروع برنامه صادر نمی‌شوند. فاصله از تاریخ اولین نوبت محاسبه می‌شود.</p>}
    {active&&<p className="pm-section-note">اصلاح برنامهٔ فعال فقط برای نوبت‌های آینده است.</p>}
  </div>}
  {!!sourceDays&&(!exact||sourceDays!==rule.interval)&&<p className="pm-message warning">دورهٔ روی برگه هر {num(sourceDays,0)} روز است. زمان‌بندی فعلی این فاصلهٔ دقیق را تضمین نمی‌کند.</p>}
  {exact&&<button type="button" className="button secondary small" onClick={useManual}>انتخاب دستی هفته‌ها</button>}
  {requiresConsent&&(!periodic||rule.meterPolicy!=='calendar-only')&&<label className="checkbox pm-calendar-consent">
   <input type="checkbox" checked={rule.meterPolicy==='calendar-only'} onChange={e=>update({meterPolicy:e.target.checked?'calendar-only':undefined})}/>
   <span>مبنای تقویمی را بررسی کردم. صدور فقط طبق تقویم انجام شود، حتی اگر برگه شرط ساعت کارکرد دارد.</span>
  </label>}
  <details key={periodic?exact?'exact':'periodic':'manual'} className="pm-source-details pm-edit-dates"
   open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
   <summary>{periodic?'اصلاح هفته‌های انجام در یک سال':'تنظیم هفته‌های انجام'} · {num(selected.length,0)} نوبت</summary>
   <div className="pm-schedule-row">{yearControl}
    {!periodic&&<div className="pm-week-mode" role="group" aria-label="دامنهٔ تغییر هفته‌ها">
     <button type="button" aria-pressed={annualPattern} onClick={()=>setOnlyYear(false)}>الگوی هر سال</button>
     <button type="button" aria-pressed={onlyYear} onClick={()=>setOnlyYear(true)}>فقط سال انتخابی</button>
    </div>}
    {!!currentChanges.length&&<button type="button" className="button ghost small" onClick={()=>update({overrides:rule.overrides?.filter(s=>s.year!==year)})}>بازگشت به الگوی این سال</button>}
   </div>
   {exact&&<div className="pm-exact-year">{pmMonths.map((name,i)=><div key={name}><b>{name}</b>
     <span>{selected.filter(s=>s.month===i+1).map(s=>num(s.day,0)).join('، ')||'—'}</span>
    </div>)}</div>}
   <p className="pm-section-note">{annualPattern?'هفته‌های این الگو هر سال تکرار می‌شوند. اصلاحات هر سال اولویت دارند.':
     'برای جابه‌جایی، نوبت فعلی را بردارید و هفتهٔ جدید را بزنید. فقط سال انتخابی تغییر می‌کند.'}</p>
   <p className="pm-section-note">{exact?'عدد هر خانه روز ماه است. نوبت‌های اصلی در تاریخ دقیق خود می‌مانند. نوبت جدید از شنبهٔ هفتهٔ انتخابی شروع می‌شود.':
    'هر ماه چهار هفتهٔ برنامه دارد. عدد داخل خانه روز شروع هفته، از شنبه تا جمعه، است.'}</p>
   <div className="pm-calendar-edit-wrap"><table className="pm-calendar-edit"><thead><tr><th>ماه</th>{[1,2,3,4].map(w=><th key={w}>هفتهٔ {num(w,0)}</th>)}</tr></thead>
    <tbody>{pmMonths.map((name,i)=><tr key={name}><th>{name}</th>{[1,2,3,4].map(week=>{
     const month=i+1,slot=selected.find(s=>s.month===month&&s.week===week),changed=!annualPattern&&currentChanges.some(s=>s.month===month&&s.week===week);
     const original=exact?baseDays.find(s=>s.month===month&&s.week===week):undefined;
     const iso=slot?.startDate||original?.startDate||weekStart(year,month,week);
     const locked=!annualPattern&&((active&&iso<=today)||iso<start);
     return <td key={week}><button type="button" aria-label={name+' هفتهٔ '+num(week,0)} title={dateFa(iso)} disabled={locked} aria-pressed={!!slot}
       className={(slot?'selected ':'')+(changed?'adjusted':'')} onClick={()=>toggle(month,week)}>
       {slot?<Icon name="check" size={16}/>:'＋'} <span>{dateFa(iso).split(' ')[0]}</span>
      </button></td>;
    })}</tr>)}</tbody>
   </table></div>
   {!annualPattern&&<p className="pm-section-note">نوبت‌های قبل از شروع برنامه و نوبت‌های گذشتهٔ برنامهٔ فعال قابل تغییر نیستند.</p>}
  </details>
 </>;
}
