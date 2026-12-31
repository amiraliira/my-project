import {useEffect,useState} from 'react';
import {PageControls,emptyPage,ServerTable} from './Catalog';
import type {PageResult} from './types';
import {Empty,ErrorBox,Icon,Loading,SearchInput,num,dateFa,useDebounce,useResource} from './ui';
import {pmMonths,persianYear,periodLabels,recurrenceLabel,formPeriodGroup,weekNumber,calendarSlot,weekStart,calendarTeam} from './pmSchedule';
import type {PmRecurrence,ScheduleSlot} from './pmSchedule';

export interface RegistryForm {
 templateId:string;planId:string;title:string;formCode?:string;specialty:string;hall?:string;period:string;periodClass:string;intervalMonths?:number;intervalDays?:number;intervalWeeks?:number;meterHours?:number;triggerKind?:string;
 formKind?:string;mappingStatus:string;issues:string[];calendarEligible?:boolean;version:number;planVersion:number;active:boolean;mappingConfirmed:boolean;
 association?:'source'|'confirmed'|'ambiguous';groupedSheet?:boolean;memberCount?:number;slots:ScheduleSlot[];dueSlots?:ScheduleSlot[];scheduleMode?:string;recurrence?:PmRecurrence;supervisorId?:string;candidateCodes?:string[];
 family?:string;familyLabel?:string;equipmentLabel?:string;memberCodes?:string[];assetCount?:number;supervisorLabel?:string|null;identityStatus?:string;periodLabel?:string;periodConflict?:boolean;
}
interface Facet {value:string;label:string;count:number;}
interface FormsPage extends PageResult<RegistryForm> {halls?:string[];families?:string[];periodClasses?:string[];facets?:{halls:Facet[];families:Facet[];periodClasses:Facet[]};summary?:{totalForms:number;executableForms:number;pumpGroups:number;activeForms:number;needsEquipmentReview:number};}
const familyLabels:Record<string,string>={pumps:'پمپ‌ها',tanks:'مخزن‌ها',lubrication:'سرویس و روانکاری',equipment:'دستگاه‌ها',control:'برگه‌های کنترلی'};
/** The catalogue follows physical forms: a shared pump sheet is displayed once. */
export function PmForms({refresh,openPlan,openTemplate,openArchive}:{refresh:number;openPlan:(id:string)=>void;openTemplate:(id:string)=>void;openArchive?:(form:RegistryForm)=>void}) {
 const[q,setQ]=useState(''),[hall,setHall]=useState(''),[periodClass,setPeriodClass]=useState(''),[specialty,setSpecialty]=useState(''),[family,setFamily]=useState(''),[page,setPage]=useState(1),search=useDebounce(q,220);
 useEffect(()=>setPage(1),[search,hall,periodClass,specialty,family]);
 const query=new URLSearchParams({q:search,hall,periodClass,specialty,family,page:String(page),pageSize:'25'});
 const resource=useResource<FormsPage>('/pm/registry/forms?'+query,emptyPage<RegistryForm>());
 useEffect(()=>{if(refresh)resource.reload();},[refresh,resource.reload]);
 const data=resource.data,filtered=!!(q||hall||periodClass||specialty||family);
 const hallFacets=hallFilters(data,hall),periodFacets=periodFilters(data,periodClass);
 const familyFacets=keepSelected(data.facets?.families??(data.families??[]).map(value=>({value,label:familyLabels[value]||value})),family,familyLabels[family]||family);
 const groups:Array<{hall:string;periods:Array<{key:string;label:string;forms:RegistryForm[]}>}>=[];
 for(const form of data.items){const hallName=form.hall||'سالن در برگه مشخص نشده';let group=groups.find(g=>g.hall===hallName);if(!group){group={hall:hallName,periods:[]};groups.push(group);}const heading=formPeriodGroup(form);let period=group.periods.find(p=>p.key===heading.key);if(!period){period={...heading,forms:[]};group.periods.push(period);}period.forms.push(form);}
 const reset=()=>{setQ('');setHall('');setPeriodClass('');setSpecialty('');setFamily('');setPage(1);};
 return <section className="pm-forms" aria-label="برگه‌های بازدید به ترتیب سالن و دوره">
  <div className="pm-forms-intro"><div><h2>برگه‌های بازدید</h2><p>سالن را انتخاب کنید؛ برگه‌ها به ترتیب دورهٔ بازدید و دستگاه نمایش داده می‌شوند.</p></div><button type="button" className="button ghost small" disabled={resource.loading} onClick={resource.reload}><Icon name="refresh" size={16}/>تازه‌سازی</button></div>
  <div className="pm-forms-filters"><SearchInput value={q} onChange={setQ} placeholder="نام دستگاه، کد یا نام برگه…"/>
   <label><span>۱. سالن</span><select aria-label="سالن برگه‌ها" value={hall} onChange={e=>setHall(e.target.value)}><option value="">همهٔ سالن‌ها</option>{hallFacets.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
   <label><span>۲. دورهٔ بازدید</span><select aria-label="دورهٔ بازدید برگه‌ها" value={periodClass} onChange={e=>setPeriodClass(e.target.value)}><option value="">همهٔ دوره‌ها</option>{periodFacets.map(f=><option key={f.value} value={f.value}>{f.label||periodLabels[f.value]||f.value}</option>)}</select></label>
   <label><span>۳. واحد مسئول</span><select aria-label="واحد مسئول برگه‌ها" value={specialty} onChange={e=>setSpecialty(e.target.value)}><option value="">همهٔ واحدها</option><option>مکانیک</option><option>برق</option><option value="تاسیسات">تأسیسات / انرژی</option></select></label>
  </div>
  <div className="pm-family-shortcuts" aria-label="نوع برگه"><span>نوع برگه:</span><button type="button" aria-pressed={!family} onClick={()=>setFamily('')}>همه</button>{familyFacets.map(f=><button type="button" key={f.value} aria-pressed={family===f.value} onClick={()=>setFamily(f.value)}>{f.label||familyLabels[f.value]||f.value}</button>)}</div>
  <div className="pm-forms-count"><span><b>{num(data.total,0)}</b> برگه {filtered?'در این انتخاب':'در کتابخانه'}{data.summary&&filtered&&data.summary.totalForms!==data.total?` از ${num(data.summary.totalForms,0)} برگه`:''}</span><p>هر ردیف یک برگهٔ اصلی است. برگهٔ گروهی پمپ‌ها یک بار نمایش داده می‌شود و همهٔ پمپ‌های همان سالن را پوشش می‌دهد.</p>{filtered&&<button type="button" className="text-button" onClick={reset}>نمایش همهٔ برگه‌ها</button>}</div>
  <ErrorBox text={resource.error} retry={resource.reload}/>
  {resource.loading?<Loading/>:data.items.length?<div className="pm-forms-groups">{groups.map(group=><section className="pm-hall-group" key={group.hall} aria-label={'برگه‌های '+group.hall}><header><Icon name="assets" size={20}/><h3>{group.hall}</h3></header>{group.periods.map(period=><div className="pm-period-group" key={period.key}><h4><Icon name="plans" size={16}/>{period.label}</h4><div className="pm-form-column-head" aria-hidden="true"><span>دستگاه / گروه</span><span>برگهٔ بازدید</span><span>واحد</span><span>دورهٔ روی برگه</span><span>برنامه</span><span>عملیات</span></div>{period.forms.map(form=><article className="pm-form-card" key={form.templateId} data-template-id={form.templateId}>
    <div className="pm-form-device"><small>دستگاه / گروه</small><strong>{form.equipmentLabel||form.familyLabel||form.title}</strong>{form.groupedSheet&&<span className="pm-group-label">یک برگهٔ گروهی{(form.memberCount||form.assetCount)?` · ${num(form.memberCount||form.assetCount,0)} دستگاه`:''}</span>}{form.memberCodes?.length?<details className="pm-roster-preview"><summary>کد دستگاه‌ها</summary><p><bdi dir="ltr">{form.memberCodes.join('، ')}</bdi></p></details>:form.identityStatus==='working-roster'?<span className="pm-period-check">فعالیت‌ها آماده؛ فهرست پمپ‌های سالن {form.hall||'شیر'} تکمیل شود.</span>:null}</div>
    <div className="pm-form-title"><small>برگهٔ بازدید</small><button type="button" className="pm-form-open" onClick={()=>openTemplate(form.templateId)}>{form.title}</button>{form.formCode&&<bdi className="pm-form-code" dir="ltr">{form.formCode}</bdi>}</div>
    <div className="pm-form-specialty"><small>واحد مسئول</small><span className={'pm-specialty '+(calendarTeam(form.specialty))}>{form.specialty}</span></div>
    <div className="pm-form-period"><small>دورهٔ روی برگه</small><strong>{form.intervalWeeks||form.periodClass==='weekly'?formPeriodGroup(form).label:form.periodLabel||form.period||'در اصل برگه مشخص نشده'}</strong>{form.period&&form.periodLabel&&form.period!==form.periodLabel&&!(form.periodClass==='weekly'&&form.period===formPeriodGroup(form).label)&&<span>{form.period}</span>}{form.periodConflict&&<span className="pm-period-check">دوره‌های درج‌شده نیازمند بررسی</span>}</div>
    <div className="pm-form-program"><small>برنامهٔ انجام</small><span className={'pm-program-status '+(form.active?'active':'')}>{form.active?'فعال':form.mappingConfirmed?'تأییدشده؛ غیرفعال':'برای تنظیم برنامه'}</span>{form.supervisorLabel&&<span>{form.supervisorLabel}</span>}{form.recurrence&&<span>{recurrenceLabel(form.recurrence)}</span>}</div>
    <div className="pm-form-actions"><button type="button" className="button secondary small" onClick={()=>openTemplate(form.templateId)}>مشاهدهٔ برگه</button>{openArchive&&<button type="button" className="button secondary small pm-form-archive" aria-label={'بایگانی '+form.title+' · '+form.specialty} onClick={()=>openArchive(form)}><Icon name="imports" size={14}/>بایگانی</button>}{form.planId&&<button type="button" className="button ghost small" onClick={()=>openPlan(form.planId)}>تنظیم برنامه</button>}</div>
   </article>)}</div>)}</section>)}</div>:<Empty title="برگه‌ای با این انتخاب پیدا نشد" detail="سالن، دوره یا واحد را تغییر دهید یا همهٔ برگه‌ها را نمایش دهید." icon="plans" action={filtered?<button className="button secondary" onClick={reset}>نمایش همهٔ برگه‌ها</button>:undefined}/>}
  {!resource.loading&&<PageControls page={data.page} total={data.total} pageSize={data.pageSize} change={setPage} busy={resource.loading}/>}
 </section>;
}
interface RegistryAsset {assetId:string;code:string;name:string;hall:string;line:string;forms:RegistryForm[];status:string;coverage?:Record<string,string>;}
interface RegistryPage extends PageResult<RegistryAsset> {summary?:{equipmentTotal:number;withForms:number;withoutForms:number;needsReview:number;templatesTotal:number;unlinkedTemplates:number};halls?:string[];periodClasses?:string[];facets?:{periodClasses?:Facet[];halls?:Facet[]};}
const monthsOfYear=pmMonths.map((name,index)=>({name,month:index+1}));
const weeks=[1,2,3,4];
const seasons=['کل سال','بهار','تابستان','پاییز','زمستان'];
function CalendarCells({form,months,year}:{form:RegistryForm|null;months:typeof monthsOfYear;year:number}){
 return <>{months.flatMap(({name,month})=>weeks.map(week=>{
  const slot=calendarSlot(form,month,week);
  const state=!slot?'':slot.issued?'issued':form?.active?'approved':'proposed';
  const date=slot&&(slot.startDate||weekStart(year,month,week));
  const hint=(form?.specialty?form.specialty+' · ':'')+name+'، هفتهٔ '+num(weekNumber(month,week),0)+' سال · '+
   (slot&&date?dateFa(date)+(slot.issued?' · صادرشده':form?.active?' · برنامه‌ریزی شده':' · پیشنهادی'):'بدون نوبت');
  const exactDay=slot?.day?num(slot.day,0):date&&form?.recurrence?.unit==='day'?dateFa(date).split(' ')[0]:null;
  return <td className={'pm-week-cell '+state} key={month+'-'+week} aria-label={hint} title={hint}>
   <span>{slot?.issued?'✓':exactDay||(slot?form?.active?'●':'○':'·')}</span>
  </td>;
 }))}</>;
}
// A change of unit may leave an active filter with no matches. Keep it visible and removable.
function keepSelected(options:{value:string;label:string}[],selected:string,label:string) {
 return !selected||options.some(f=>f.value===selected)?options:[...options,{value:selected,label:label+' · بدون نتیجه'}];
}
function hallFilters(data:FormsPage|RegistryPage,selected:string) {
 return keepSelected(data.facets?.halls??(data.halls??[]).map(value=>({value,label:value})),selected,selected);
}
function periodName(value:string) {
 const match=value.match(/^(weeks|days)-(\d+)$/);
 if(!match)return periodLabels[value]||value;
 const count=Number(match[2]);
 if(match[1]==='days')return 'هر '+num(count,0)+' روز';
 if(count%48===0)return 'هر '+num(count/48,0)+' سال';
 if(count%4===0)return 'هر '+num(count/4,0)+' ماه';
 return 'هر '+num(count,0)+' هفته';
}
function periodFilters(data:FormsPage|RegistryPage,selected:string) {
 const options=data.facets?.periodClasses??(data.periodClasses??Object.keys(periodLabels)).map(value=>({value,label:periodName(value)}));
 return keepSelected(options,selected,periodName(selected));
}
export function PmRegistry({refresh,openPlan,openTemplate}:{refresh:number;openPlan:(id:string,assetId?:string,calendarYear?:number)=>void;openTemplate:(id:string)=>void}) {
 const [q,setQ]=useState(''),[hall,setHall]=useState(''),[specialty,setSpecialty]=useState(''),[periodClass,setPeriodClass]=useState(''),[status,setStatus]=useState(''),[year,setYear]=useState(persianYear()),[page,setPage]=useState(1);
 const [byAsset,setByAsset]=useState(false),[season,setSeason]=useState(0);
 const search=useDebounce(q,220);
 useEffect(()=>setPage(1),[search,hall,specialty,periodClass,status,year,byAsset]);
 const query=new URLSearchParams({page:String(page),pageSize:'25',q:search,hall,specialty,periodClass,year:String(year)});
 if(byAsset)query.set('status',status);
 const resource=useResource<FormsPage|RegistryPage>((byAsset?'/pm/registry?':'/pm/registry/forms?')+query,emptyPage<RegistryForm>());
 useEffect(()=>{if(refresh)resource.reload();},[refresh,resource.reload]);
 const data=resource.data,summary=data.summary&&'equipmentTotal' in data.summary?data.summary:null,formFiltered=!!(specialty||periodClass);
 const months=season&&!byAsset?monthsOfYear.slice((season-1)*3,season*3):monthsOfYear;
 const halls=hallFilters(data,hall);
 const switchMode=(next:boolean)=>{if(byAsset===next)return;setByAsset(next);setStatus('');setSeason(0);setPage(1);};
 return <section className="pm-registry" aria-label="جدول تجهیزات و زمان‌بندی PM">
  <div className="pm-calendar-toolbar">
   <div className="pm-week-mode" role="group" aria-label="نمای تقویم">
    <button type="button" aria-pressed={!byAsset} onClick={()=>switchMode(false)}>بر اساس برگه</button>
    <button type="button" aria-pressed={byAsset} onClick={()=>switchMode(true)}>بر اساس تجهیز</button>
   </div>
   <span>{byAsset?'برگهٔ گروهی کنار هر تجهیز مرتبط دیده می‌شود.':num(data.total,0)+' برگه · هر برگهٔ گروهی یک ردیف دارد.'}</span>
  </div>
  {summary&&<div className="pm-registry-stats">
   <div><b>{num(summary.equipmentTotal,0)}</b><span>تجهیز در محدودهٔ جستجو</span></div><div><b>{num(summary.withForms,0)}</b><span>{formFiltered?'دارای برگهٔ منطبق با فیلتر':'دارای برگهٔ شناسایی‌شده'}</span></div>
   <div className="warning"><b>{num(summary.needsReview,0)}</b><span>نیازمند بررسی تطبیق</span></div><div><b>{num(summary.withoutForms,0)}</b><span>{formFiltered?'بدون برگهٔ منطبق با فیلتر':'برگهٔ متصل‌نشده'}</span></div><div><b>{num(summary.templatesTotal,0)}</b><span>{formFiltered?'برگه در واحد و دورهٔ انتخابی':'اصل برگه در کتابخانه'}</span></div>
  </div>}
  <div className="pm-registry-filters">
   <SearchInput value={q} onChange={setQ} placeholder="کد یا نام دستگاه، برگه یا سالن…"/>
   <label><span>سالن</span><select aria-label="سالن جدول PM" value={hall} onChange={e=>setHall(e.target.value)}><option value="">همه سالن‌ها</option>{halls.map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
   <label><span>واحد</span><select aria-label="واحد جدول PM" value={specialty} onChange={e=>setSpecialty(e.target.value)}><option value="">همه واحدها</option><option>مکانیک</option><option>برق</option><option value="تاسیسات">تأسیسات / انرژی</option></select></label>
   <label><span>دورهٔ برگه</span><select aria-label="دورهٔ جدول PM" value={periodClass} onChange={e=>setPeriodClass(e.target.value)}><option value="">همه دوره‌ها</option>{periodFilters(data,periodClass).map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
   {byAsset?<label><span>وضعیت برگه</span><select aria-label="وضعیت برگهٔ تجهیز" value={status} onChange={e=>setStatus(e.target.value)}><option value="">همه تجهیزات</option><option value="present">دارای برگهٔ شناسایی‌شده</option><option value="ambiguous">تطبیق مبهم</option><option value="missing">برگهٔ متصل‌نشده</option></select></label>:
    <label><span>نمایش ماه‌ها</span><select aria-label="بازهٔ تقویم" value={season} onChange={e=>setSeason(Number(e.target.value))}>
     {seasons.map((label,i)=><option key={label} value={i}>{label}</option>)}
    </select></label>}
   <label><span>سال تقویم</span><select aria-label="سال تقویم PM" value={year} onChange={e=>setYear(Number(e.target.value))}>{Array.from({length:301},(_,i)=><option key={i} value={1300+i}>{(1300+i).toLocaleString('fa-IR',{useGrouping:false})}</option>)}</select></label>
   <button className="button ghost small" onClick={resource.reload} disabled={resource.loading}><Icon name="refresh" size={16}/>تازه‌سازی</button>
  </div>
  {byAsset&&formFiltered&&<p className="pm-section-note">آمار برگه‌ها بر اساس واحد و دورهٔ انتخابی است. «بدون برگهٔ منطبق با فیلتر» به معنی نبودن سایر برگه‌های آن دستگاه نیست.</p>}
  <div className="pm-registry-legend">
   <span><i data-team="electrical"/>برق</span><span><i data-team="mechanical"/>مکانیک</span><span><i data-team="utilities"/>تأسیسات / انرژی</span>
   <span>✓ صادرشده</span><span>● برنامهٔ فعال</span><span>○ پیشنهادی</span>
   <small>۴ هفته در ماه · ۴۸ هفته در سال · در برنامهٔ روزشمار، عدد داخل خانه روز صدور است.</small>
  </div>
  <ErrorBox text={resource.error} retry={resource.reload}/>
  {resource.loading?<Loading/>:data.items.length?<>
   <div className="pm-registry-scroll" tabIndex={0} aria-label="تقویم برگه‌ها و تجهیزات">
    <table className={'pm-registry-table'+(months.length<12?' pm-calendar-quarter':'')} dir="rtl"><thead>
     <tr><th rowSpan={2} className="pm-sticky-equipment">{byAsset?'تجهیز و محل':'سالن و تجهیز'}</th>
      <th rowSpan={2} className="pm-sticky-form">برگه و زمان‌بندی</th><th rowSpan={2}>واحد</th>
      <th rowSpan={2}>دورهٔ برگه / اجرا</th><th rowSpan={2}>وضعیت</th>
      {months.map(({name})=><th key={name} colSpan={4} scope="colgroup">{name}</th>)}
     </tr>
     <tr>{months.flatMap(({name,month})=>weeks.map(week=><th className="pm-week-head" scope="col" key={name+week}
      title={name+' · هفتهٔ '+num(week,0)+' · '+dateFa(weekStart(year,month,week))}>{num(weekNumber(month,week),0)}</th>))}</tr>
    </thead>
    <tbody>{data.items.flatMap(row=>{
     const asset='forms' in row?row:null;
     const forms='forms' in row?(row.forms.length?row.forms:[null]):[row];
     return forms.map((form,index)=><tr key={(asset?.assetId||'form')+':'+(form?.templateId||'missing')} data-asset-id={asset?.assetId} data-template-id={form?.templateId} data-team={calendarTeam(form?.specialty)}>
     {!asset&&form&&<td className="pm-sticky-equipment"><strong>{form.hall||'سالن تعیین نشده'}</strong>
      <small>{form.equipmentLabel||form.familyLabel||'تجهیز تعیین نشده'}</small>
      {form.supervisorLabel&&<small>{form.supervisorLabel}</small>}
     </td>}
     {asset&&index===0&&<td rowSpan={forms.length} className="pm-sticky-equipment"><bdi dir="ltr" className="pm-equipment-code">{asset.code}</bdi><strong>{asset.name}</strong><small>{asset.hall||'سالن تعیین نشده'}{asset.line?' · '+asset.line:''}</small><span className={'pm-coverage '+asset.status}>{asset.status==='missing'?'برگهٔ متصل‌نشده':asset.status==='ambiguous'?'تطبیق نیازمند بررسی':`${num(asset.forms.length,0)} برگهٔ مرتبط`}</span>{asset.coverage&&<div className="pm-unit-coverage">{['مکانیک','برق','تاسیسات'].map(spec=><span key={spec} className={asset.coverage?.[spec]||'missing'}>{spec}: {asset.coverage?.[spec]==='present'?'شناسایی شد':asset.coverage?.[spec]==='ambiguous'?'نیازمند بررسی':'متصل نشده'}</span>)}</div>}</td>}
     <td className="pm-sticky-form">{form?<><button type="button" className="pm-form-open" onClick={()=>form.planId?openPlan(form.planId,asset?.assetId,year):openTemplate(form.templateId)}>{form.title}</button><small>کد فرم: <bdi dir="ltr">{form.formCode||'در منبع درج نشده'}</bdi>{form.groupedSheet?` · گروهی، ${num(form.memberCount||0,0)} تجهیز`:''}</small><div className="pm-inline-actions"><button className="button ghost small" onClick={()=>openTemplate(form.templateId)}>اصل برگه</button>{form.planId&&<button className="button secondary small" onClick={()=>openPlan(form.planId,asset?.assetId,year)}>اصلاح و زمان‌بندی</button>}</div></>:<><b>برگه‌ای به این تجهیز متصل نشده</b><small>کتابخانهٔ برگه‌های بدون تطبیق را بررسی کنید.</small></>}</td>
     <td><span className="pm-calendar-team">{form?.specialty||'—'}</span></td><td>{form?<><strong>{form.period||'دوره در منبع مشخص نشده'}</strong>{!!form.meterHours&&<small className="pm-meter-note">شرط {num(form.meterHours,0)} ساعت دستگاه</small>}
      <small>اجرا · {recurrenceLabel(form.recurrence)}</small>
      {form.recurrence?.unit==='day'&&!!form.intervalWeeks&&<small className="pm-meter-note">برنامهٔ روزشمار · بازبینی دوره</small>}</>:'—'}</td>
     <td>{form?<><span className={'pm-coverage '+(form.active?'present':'ambiguous')}>{form.active?'فعال':form.mappingConfirmed?'تأییدشده؛ غیرفعال':'موعد تأیید نشده'}</span>{byAsset&&form.association!=='confirmed'&&<small>ارتباط از متن منبع؛ بازبینی لازم</small>}{!!form.issues?.length&&<small className="pm-meter-note">{num(form.issues.length,0)} نکتهٔ منبع</small>}</>:'—'}</td>
     <CalendarCells form={form} months={months} year={year}/>
    </tr>);})}</tbody></table>
   </div><PageControls page={data.page} total={data.total} pageSize={data.pageSize} change={setPage} busy={resource.loading}/>
  </>:<Empty title={byAsset?'تجهیزی با این انتخاب‌ها پیدا نشد':'برگه‌ای با این انتخاب‌ها پیدا نشد'} detail="فیلتر سالن، واحد، دوره یا عبارت جستجو را تغییر دهید." icon="assets"/>}
 </section>;
}

export function PmUnlinked({refresh,openPlan,openTemplate}:{refresh:number;openPlan:(id:string)=>void;openTemplate:(id:string)=>void}) {
 const[q,setQ]=useState(''),[periodClass,setPeriodClass]=useState(''),[page,setPage]=useState(1),search=useDebounce(q,220);
 useEffect(()=>setPage(1),[search,periodClass]);
 const query=new URLSearchParams({q:search,periodClass,page:String(page),pageSize:'25'}),resource=useResource<PageResult<RegistryForm>>('/pm/registry/unlinked?'+query,emptyPage());
 useEffect(()=>{if(refresh)resource.reload();},[refresh,resource.reload]);
 return <><div className="pm-toolbar"><SearchInput value={q} onChange={setQ} placeholder="جستجوی برگهٔ بدون تطبیق، دوره یا سالن…"/><select aria-label="دورهٔ برگه‌های بدون تطبیق" value={periodClass} onChange={e=>setPeriodClass(e.target.value)}><option value="">همه دوره‌ها</option>{Object.entries(periodLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><button className="button ghost small" onClick={resource.reload}>تازه‌سازی</button></div>
  <p className="pm-unlinked-help">این برگه‌ها هنوز ارتباط قابل اتکایی با یک تجهیز ندارند. وجود برگهٔ مبهم به معنی نبودن برگه نیست؛ کد دستگاه و اصل فایل را در اصلاح رئیس بررسی کنید.</p><ErrorBox text={resource.error} retry={resource.reload}/>
  {resource.loading?<Loading/>:<ServerTable result={resource.data} changePage={setPage} rowKey={f=>f.templateId} columns={[
   {title:'برگه / کد فرم',cell:f=><><strong>{f.title}</strong><small><bdi dir="ltr">{f.formCode||'کد فرم درج نشده'}</bdi></small></>},
   {title:'سالن / واحد',cell:f=><>{f.hall||'سالن نامشخص'}<small>{f.specialty}</small></>},
   {title:'دورهٔ اصل برگه',cell:f=><>{f.period||'دوره نامشخص'}{!!f.meterHours&&<small>شرط {num(f.meterHours,0)} ساعت دستگاه</small>}</>},
   {title:'کدهای پیشنهادی منبع',cell:f=><bdi dir="ltr">{f.candidateCodes?.join('، ')||'کد قابل اتکا یافت نشد'}</bdi>},
   {title:'اصلاح رئیس',cell:f=><div className="pm-inline-actions"><button className="button ghost small" onClick={()=>openTemplate(f.templateId)}>اصل برگه و فعالیت‌ها</button>{f.planId&&<button className="button secondary small" onClick={()=>openPlan(f.planId)}>تعیین تجهیز و برنامه</button>}</div>}
  ]} empty={<Empty title="برگهٔ بدون تطبیقی در این فهرست نیست" detail="برای بررسی همه برگه‌ها، دفتر برگه‌ها را باز کنید." icon="plans"/>}/>}</>;
}
