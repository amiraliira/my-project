import PmActivityEditor from './PmActivityEditor';
import {lazy,Suspense,useCallback,useState} from 'react';
import {ApiError,download,post,put} from './api';
import {CatalogSelect} from './Catalog';
import PmSupervisorSelect from './PmSupervisorSelect';
import {JalaliDate} from './JalaliDate';
import type {PageProps} from './Orders';
import {CalendarEvidence,IssueList,SheetTables,SourceCellText} from './PmLibrary';
import type {PmTemplate,PmPlan} from './PmLibrary';
import {PmForms,PmRegistry} from './PmRegistry';
import {persianYear,persianMonth,pmMonths,recurrenceSlots,recurrenceLabel,initialRecurrence} from './pmSchedule';
import type {PmRecurrence,ScheduleSlot} from './pmSchedule';
import {Empty,ErrorBox,Field,Icon,Loading,Modal,PageHeader,dateFa,errorText,num,todayIso,useResource} from './ui';
import './pm-workspace.css';
import {PmDesigner,PmRetire,PmRetired} from './PmDesigner';
import {PmSetup,PmSetupBanner} from './PmSetup';
import PmChanges from './PmChanges';
import {isChief,mayProposePm,mayViewPmArchive} from './permissions';
import {isPendingPmChange,usePmRequestKey} from './pmGovernance';
import type {PmMutation} from './pmGovernance';

interface PeriodInfo {periodClass?:string;unit?:'week'|'month';interval?:number;intervalMonths?:number;meterHours?:number;triggerKind?:string;}
interface PlanDetail extends PmPlan {period?:string;periodLabel?:string;periodInfo?:PeriodInfo;sourcePeriodSuggestion?:Partial<PmRecurrence>|null;recurrence?:PmRecurrence;nonCalendarBlockers?:string[];nonCalendarBlockerCodes?:string[];activityCount?:number;hasExecutableActivities?:boolean;assetLabel?:string;supervisorLabel?:string;family?:string;familyLabel?:string;equipmentLabel?:string;memberCodes?:string[];members?:{code:string;assetId?:string;name?:string;hall?:string}[];assetCount?:number;groupedSheet?:boolean;memberCount?:number;identityStatus?:string;groupRosterEditable?:boolean;}
interface Revision {version?:number;revision?:number;reason:string;actorName?:string;createdAt:string;changes?:{cellId:string;text?:string;before?:string;after?:string}[];}
const chief=isChief;
const PmArchive=lazy(()=>import('./PmArchive'));
const PmRoutingReview=lazy(()=>import('./PmRoutingReview'));
const PmTaskList=lazy(()=>import('./PmWork').then(module=>({default:module.PmTaskList})));

export default function PmWorkspace(context:PageProps) {
 const[tab,setTab]=useState<'forms'|'calendar'|'changes'|'archive'|'tasks'|'routing'>('forms'),[refresh,setRefresh]=useState(0),[templateId,setTemplateId]=useState(''),[plan,setPlan]=useState<{id:string;assetId?:string;fromSetup?:boolean}|null>(null),[importBusy,setImportBusy]=useState(false),[error,setError]=useState('');
 const reload=useCallback(()=>setRefresh(n=>n+1),[]),closeTemplate=useCallback(()=>setTemplateId(''),[]);
 const openPlan=(id:string,assetId?:string)=>setPlan({id,assetId});
 const[design,setDesign]=useState(false),[setup,setSetup]=useState<{showNeedsReview?:boolean;savedPlanId?:string}|null>(null),[retired,setRetired]=useState(false);
 const closePlan=(savedPlanId?:string)=>{
  if(plan?.fromSetup)setSetup({showNeedsReview:true,savedPlanId});
  setPlan(null);
 };
 if(!mayProposePm(context.user.role)&&context.user.role!=='admin')return <Empty title="تنظیم برنامه PM در اختیار رئیس یا مدیر فنی است" icon="lock"/>;
 return <div className="pm-library pm-workspace">
  <PageHeader title="برگه‌ها و برنامهٔ بازدید PM" subtitle="سالن ← دورهٔ بازدید ← دستگاه یا گروه دستگاه‌ها ← تخصص برگه">{mayProposePm(context.user.role)&&<button className="button primary" onClick={()=>setDesign(true)}><Icon name="plus"/>برگهٔ جدید</button>}</PageHeader><ErrorBox text={error}/>
   <PmSetupBanner key={refresh} refresh={refresh} canActivate={chief(context.user.role)} open={()=>setSetup({})}/>{!chief(context.user.role)&&context.user.role!=='admin'&&<div className="pm-proposal-note">برگه‌ها و برنامه‌ها را بررسی کنید؛ تغییر یا افزودن برگه به‌صورت درخواست برای تأیید رئیس ثبت می‌شود.</div>}
  <section className="panel pm-panel"><div className="tabs pm-workspace-tabs"><button className={tab==='forms'?'active':''} onClick={()=>setTab('forms')}>برگه‌ها</button><button className={tab==='calendar'?'active':''} onClick={()=>setTab('calendar')}>تقویم سالانه</button>{(context.user.role==='head'||context.user.role==='manager')&&<button className={tab==='tasks'?'active':''} onClick={()=>setTab('tasks')}>برگه‌های صادرشده و مسئول</button>}{(context.user.role==='head'||context.user.role==='manager')&&<button className={tab==='routing'?'active':''} onClick={()=>setTab('routing')}>بازبینی ارجاع PM</button>}{mayViewPmArchive(context.user.role)&&<button className={tab==='archive'?'active':''} onClick={()=>setTab('archive')}><Icon name="imports" size={16}/>بایگانی برگه‌های انجام‌شده</button>}{context.user.role!=='admin'&&<button className={tab==='changes'?'active':''} onClick={()=>setTab('changes')}>{chief(context.user.role)?'تأیید تغییرات':'درخواست‌های من'}</button>}</div>
   {tab==='forms'?<PmForms refresh={refresh} openPlan={openPlan} openTemplate={setTemplateId}/>:tab==='calendar'?<PmRegistry refresh={refresh} openPlan={openPlan} openTemplate={setTemplateId}/>:tab==='tasks'&&(context.user.role==='head'||context.user.role==='manager')?<><p className="pm-section-note">برای اصلاح کارتابل برگه‌های صادرشده‌ای که اجرای آن‌ها شروع نشده، «اصلاح مسئول برگه» را انتخاب کنید. تعیین مسئول نوبت‌های بعدی در برنامهٔ بازدید انجام می‌شود.</p><Suspense fallback={<Loading/>}><PmTaskList context={context}/></Suspense></>:tab==='routing'&&(context.user.role==='head'||context.user.role==='manager')?<Suspense fallback={<Loading/>}><PmRoutingReview context={context} revision={refresh} changed={reload}/></Suspense>:tab==='archive'&&mayViewPmArchive(context.user.role)?<Suspense fallback={<Loading/>}><PmArchive context={context}/></Suspense>:<PmChanges context={context} revision={refresh} changed={reload}/>}
  </section>
  {(chief(context.user.role)||context.user.role==='admin')&&<details className="pm-source-details pm-import-tools"><summary>مدیریت فایل‌های اصلی</summary><p className="pm-section-note">برگه‌های واردشده در فهرست بالا نمایش داده می‌شوند. ورود مجدد فایل‌ها، برنامه‌های تأییدشدهٔ قبلی را تغییر نمی‌دهد.</p><button className="button secondary small" disabled={importBusy} onClick={async()=>{if(importBusy)return;setImportBusy(true);setError('');try{await post('/pm/stage-import',{});reload();context.notify('برگه‌های اصلی بررسی و وارد شدند.');}catch(e){setError(errorText(e));}finally{setImportBusy(false);}}}><Icon name="imports" size={16}/>{importBusy?'ورود برگه‌ها…':'بررسی و ورود فایل‌ها'}</button></details>}
  {templateId&&<TemplateWorkspace id={templateId} context={context} close={closeTemplate} saved={reload}/>}
   {plan&&<PlanWorkspace id={plan.id} suggestedAsset={plan.assetId} fromSetup={plan.fromSetup} context={context} close={closePlan} saved={reload}/>}
  {design&&<PmDesigner context={context} close={()=>setDesign(false)} saved={template=>{setDesign(false);reload();if(template?.planId)openPlan(template.planId);else if(!chief(context.user.role))setTab('changes');}}/>}
   {setup&&<PmSetup context={context} close={()=>setSetup(null)} saved={reload} showNeedsReview={setup.showNeedsReview} savedPlanId={setup.savedPlanId} openPlan={id=>{setSetup(null);setPlan({id,fromSetup:true});}}/>}
  {mayProposePm(context.user.role)&&<details className="pm-source-details"><summary>برگه‌های حذف‌شده</summary><button className="button ghost small" onClick={()=>setRetired(true)}>مشاهده و بازگرداندن برگه‌های حذف‌شده</button></details>}
  {retired&&<PmRetired context={context} close={()=>setRetired(false)} saved={reload}/>}
 </div>;
}
function TemplateWorkspace({id,context,close,saved}:{id:string;context:PageProps;close:()=>void;saved:()=>void}) {
 const[busy,setBusy]=useState(false);
 return <Modal title="برگه و فعالیت‌ها" close={close} wide locked={busy}><div className="modal-body pm-detail"><ActivitiesPanel id={id} context={context} canEdit={mayProposePm(context.user.role)} saved={saved} notify={context.notify} onBusy={setBusy}/></div><div className="modal-footer"><button className="button ghost" disabled={busy} onClick={close}>بستن</button></div></Modal>;
}
function ActivitiesPanel({id,context,canEdit,saved,onBusy}:{id:string;context:PageProps;canEdit:boolean;saved:()=>void;notify:PageProps['notify'];onBusy:(value:boolean)=>void}) {
 const resource=useResource<PmTemplate|null>('/pm/templates/'+encodeURIComponent(id),null),detail=resource.data;
 const[editing,setEditing]=useState(false),[designer,setDesigner]=useState(false),[retiring,setRetiring]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const activityCount=detail?.tables.reduce((sum,table)=>sum+table.rows.reduce((n,row)=>n+row.cells.filter(cell=>cell.activity).length,0),0)||0;
 const fetched=async(pdf=false)=>{if(busy||!detail)return;setBusy(true);onBusy(true);setError('');try{if(pdf)await download('/pm/templates/'+encodeURIComponent(id)+'/pdf?version='+detail.version,'PM-'+id+'-v'+detail.version+'.pdf');else await download('/pm/templates/'+encodeURIComponent(id)+'/original',(detail.source.path||'PM-original').split(/[\\/]/).pop()||'PM-original');}catch(e){setError(errorText(e));}finally{setBusy(false);onBusy(false);}};
 const changed=()=>{setEditing(false);resource.reload();saved();};
 return <div className="pm-activities"><ErrorBox text={resource.error} retry={resource.reload}/><ErrorBox text={error}/>{resource.loading?<Loading/>:detail&&<>
  <div className="pm-detail-head"><div><h3>{detail.title}</h3><small>{detail.hall} · {detail.specialty}</small></div><div className="pm-inline-actions"><button className="button secondary small" disabled={busy||editing} onClick={()=>void fetched(true)}><Icon name="download" size={16}/>دریافت PDF نسخهٔ {num(detail.version,0)}</button>{detail.source?.path&&<button className="button ghost small" disabled={busy} onClick={()=>void fetched()}><Icon name="download" size={16}/>دریافت فایل اصلی</button>}</div></div>
  <div className="pm-meta"><div><small>دورهٔ بازدید روی برگه</small><b>{detail.period||'در منبع مشخص نشده'}</b></div><div><small>سالن</small><b>{detail.hall||'در اصل برگه بررسی شود'}</b></div><div><small>تخصص برگه</small><b>{detail.specialty}</b></div></div>
  {editing?<PmActivityEditor key={detail.version} template={detail} context={context} cancel={()=>setEditing(false)} saved={changed} onBusy={value=>{setBusy(value);onBusy(value);}}/>:<><div className="pm-paper-preview"><SheetTables sheet={detail} renderCell={cell=><SourceCellText cell={cell}/>}/></div>{canEdit&&<div className="pm-inline-actions"><button className="button primary" disabled={!activityCount||busy||detail.lifecycleState==='retired'} onClick={()=>{if(detail.isCustom){setDesigner(true);onBusy(true);}else setEditing(true);}}>{detail.isCustom?'ویرایش مشخصات و فعالیت‌ها':'افزودن، حذف و اصلاح فعالیت‌های برگه'}</button></div>}</>}
  <details className="pm-source-details"><summary>سابقهٔ تغییرات و اطلاعات فایل</summary><p className="pm-section-note">نسخهٔ {num(detail.version,0)} · کد فرم: <bdi dir="ltr">{detail.source.formCode||'در منبع درج نشده'}</bdi></p><DeferredRevisionList path={'/pm/templates/'+encodeURIComponent(id)+'/history'}/><details><summary>جزئیات بررسی منبع</summary><IssueList issues={detail.issues}/><CalendarEvidence source={detail}/></details></details>
  {canEdit&&detail.lifecycleState!=='retired'&&!editing&&<div className="pm-template-lifecycle"><button className="button ghost small" disabled={busy} onClick={()=>{setRetiring(true);onBusy(true);}}>حذف این برگه</button></div>}
  {designer&&<PmDesigner template={detail} context={context} close={()=>{setDesigner(false);onBusy(false);}} saved={()=>{setDesigner(false);onBusy(false);resource.reload();saved();}}/>}
  {retiring&&<PmRetire template={detail} context={context} close={()=>{setRetiring(false);onBusy(false);}} saved={()=>{setRetiring(false);onBusy(false);resource.reload();saved();}}/>}
 </>}</div>;
}
function PlanWorkspace({id,suggestedAsset,fromSetup,context,close,saved}:{id:string;suggestedAsset?:string;fromSetup?:boolean;context:PageProps;close:(savedPlanId?:string)=>void;saved:()=>void}) {
 const resource=useResource<PlanDetail|null>('/pm/plans/'+encodeURIComponent(id),null);
 return resource.data&&!resource.loading?<PlanWorkspaceEditor key={resource.data.version} detail={resource.data} suggestedAsset={suggestedAsset} fromSetup={fromSetup} context={context} close={close} saved={saved} reload={resource.reload}/>:<Modal title="اصلاح برنامهٔ دستگاه" close={()=>close()} wide><div className="modal-body"><ErrorBox text={resource.error} retry={resource.reload}/>{resource.loading&&<Loading/>}</div></Modal>;
}
function PlanWorkspaceEditor({detail,suggestedAsset,fromSetup,context,close,saved,reload}:{detail:PlanDetail;suggestedAsset?:string;fromSetup?:boolean;context:PageProps;close:(savedPlanId?:string)=>void;saved:()=>void;reload:()=>void}) {
 const[pane,setPane]=useState<'calendar'|'activities'>('calendar'),[assetId,setAssetId]=useState(detail.assetId||suggestedAsset||''),[supervisorId,setSupervisorId]=useState(detail.supervisorId||''),[startDate,setStartDate]=useState(detail.startDate||todayIso()),[slots,setSlots]=useState<ScheduleSlot[]>(detail.slots.map(s=>({...s}))),[active,setActive]=useState(detail.active),[confirmed,setConfirmed]=useState(detail.mappingConfirmed),[reason,setReason]=useState(''),[recurrence,setRecurrence]=useState<PmRecurrence>(()=>initialRecurrence(detail,todayIso())),[year,setYear]=useState(persianYear(detail.startDate)),[busy,setBusy]=useState(false),[activityBusy,setActivityBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[review,setReview]=useState(false),[groupMembers,setGroupMembers]=useState(detail.memberCodes||[]);
 const requestPayload=usePmRequestKey(),canEdit=mayProposePm(context.user.role),selected=recurrenceSlots(recurrence,slots,year),meterSource=!!detail.periodInfo?.meterHours,grouped=detail.groupedSheet||detail.family==='pumps',rosterReady=grouped&&groupMembers.length>0,rosterCompleted=detail.groupRosterEditable&&groupMembers.length>0;
 const blockingCodes=detail.nonCalendarBlockerCodes?.filter(code=>!(rosterCompleted&&code==='missing-group-members'));
 const hasNonCalendarBlockers=blockingCodes?blockingCodes.length>0:(detail.nonCalendarBlockers||[]).length>0;
 const periodic=recurrence.mode==='source-period',recurrenceReady=!periodic||['week','month'].includes(recurrence.unit||'')&&Number.isInteger(recurrence.interval)&&(recurrence.interval||0)>=1&&(recurrence.interval||0)<=(recurrence.unit==='week'?48:120)&&Number.isInteger(recurrence.anchorYear)&&(recurrence.anchorYear||0)>=1300&&(recurrence.anchorYear||0)<=1600&&Number.isInteger(recurrence.anchorMonth)&&(recurrence.anchorMonth||0)>=1&&(recurrence.anchorMonth||0)<=12&&Number.isInteger(recurrence.week)&&(recurrence.week||0)>=1&&(recurrence.week||0)<=4;
 const calendarRecurrenceRequired=meterSource||detail.calendarEligible===false;
 const blockedRecurrence=periodic?recurrence.meterPolicy!=='calendar-only':calendarRecurrenceRequired;
 const settingsReady=(grouped?rosterReady:!!assetId)&&!!supervisorId&&!!startDate&&!hasNonCalendarBlockers&&!blockedRecurrence&&recurrenceReady&&(periodic||slots.length>0);
 const ready=settingsReady&&confirmed;
 const prepareFromSetup=!!fromSetup&&chief(context.user.role)&&!detail.active;
 const dirty=()=>{setConfirmed(false);setActive(false);setReview(false);};
 const updateRecurrence=(value:Partial<PmRecurrence>)=>{setRecurrence(r=>({...r,...value}));dirty();};
 const usePeriod=(fromSource=true)=>{
  const info=detail.periodInfo,s=detail.sourcePeriodSuggestion;
  if(fromSource&&!s&&!info?.intervalMonths&&info?.periodClass!=='weekly'){
   if(calendarRecurrenceRequired){setError('دورهٔ تقویمی را در فهرست «دورهٔ انجام» تعیین کنید.');return;}
   if(detail.slots.length){setSlots(detail.slots.map(slot=>({...slot})));setRecurrence({mode:'annual-slots'});setError('');setPane('calendar');dirty();return;}
   setError('برای این دوره نوبت تقویمی در فایل زمان‌بندی ثبت نشده است. هفته‌های انجام را در تقویم مشخص کنید.');return;
  }
  const months=info?.intervalMonths||s?.interval||1;
  setRecurrence({mode:'source-period',unit:s?.unit||((info?.periodClass==='weekly')?'week':'month'),interval:s?.interval||months,anchorYear:persianYear(startDate),anchorMonth:persianMonth(startDate),week:slots[0]?.week||s?.week||1,meterPolicy:'calendar-only'});setPane('calendar');setError('');dirty();
 };
 const toggle=(month:number,week:number)=>{if(periodic)return;setSlots(current=>current.some(s=>s.month===month&&s.week===week)?current.filter(s=>s.month!==month||s.week!==week):[...current,{month,week}].sort((a,b)=>a.month-b.month||a.week-b.week));dirty();};
 const periodChoices=[['week:1','هفتگی'],['month:1','ماهانه'],['month:2','دوماهه'],['month:3','سه‌ماهه'],['month:6','شش‌ماهه'],['month:10','ده‌ماهه'],['month:12','سالانه']] as const;
 const periodChoice=periodic?(periodChoices.some(([value])=>value===recurrence.unit+':'+recurrence.interval)?recurrence.unit+':'+recurrence.interval:'custom'):'manual';
 const choosePeriod=(value:string)=>{setError('');if(value==='manual'){updateRecurrence({mode:'annual-slots'});return;}if(value==='custom'){usePeriod(false);return;}const[unit,interval]=value.split(':');setRecurrence({mode:'source-period',unit:unit as 'week'|'month',interval:Number(interval),anchorYear:recurrence.anchorYear||persianYear(startDate),anchorMonth:recurrence.anchorMonth||persianMonth(startDate),week:recurrence.week||slots[0]?.week||1,meterPolicy:'calendar-only'});dirty();};
 const save=async(confirmSettings=false)=>{
  if(busy||activityBusy||!canEdit||!review||confirmSettings&&!prepareFromSetup)return;
  if(reason.trim().length<3){setError('علت اصلاح یا تأیید را وارد کنید.');return;}
  if(!recurrenceReady){setError('فاصلهٔ تکرار و سال، ماه و هفتهٔ اولین نوبت باید معتبر باشند.');return;}
  if(confirmSettings&&!settingsReady){setError('موارد مشخص‌شده در برنامه را تکمیل کنید تا بتوانید تنظیمات را تأیید کنید.');return;}
  if(active&&!ready){setError('برای فعال‌سازی، دستگاه‌های برگه، سرپرست، دوره و تأیید برنامه را تکمیل کنید.');return;}
  const groupHasReference=detail.members?.some(member=>member.assetId===assetId&&groupMembers.includes(member.code));
  const referenceAssetId=prepareFromSetup&&grouped&&!groupHasReference?null:assetId||null;
  setBusy(true);setError('');setConflict(false);
  try{
   const result=await put<PmMutation<PlanDetail>>('/pm/plans/'+encodeURIComponent(detail.id),requestPayload({
    version:detail.version,assetId:referenceAssetId,supervisorId:supervisorId||null,startDate,slots,recurrence,
    active:prepareFromSetup?false:active,mappingConfirmed:confirmSettings||confirmed,reason:reason.trim(),
    ...(detail.groupRosterEditable?{groupMemberCodes:groupMembers}:{})
   }));
   saved();
   const pending=isPendingPmChange(result);
   if(pending)context.notify('اصلاح برنامه برای تأیید رئیس ارسال شد.');
   else if(!fromSetup)context.notify('برنامهٔ برگه با سابقهٔ اصلاح ذخیره شد.');
   close(fromSetup&&!pending?detail.id:undefined);
  }catch(e){setError(errorText(e));setConflict(e instanceof ApiError&&e.status===409);}finally{setBusy(false);}
 };
 const lock=busy||activityBusy;
 return <Modal title={canEdit?'برگهٔ بازدید و برنامهٔ انجام':'مشاهدهٔ برگه و برنامه'} close={()=>close()} wide locked={lock}>
  <div className="modal-body pm-detail pm-chief-editor"><div className="pm-detail-head"><div><h3>{detail.title}</h3><small>{detail.hall} · {detail.specialty}</small></div><span className={'pm-coverage '+(detail.active?'present':'draft')}>{detail.active?'در حال اجرا':'صدور خودکار غیرفعال'}</span></div>
   <div className="pm-editor-tabs" role="tablist" aria-label="بخش‌های برگه">{([['activities','۱. مشاهدهٔ برگه و فعالیت‌ها'],['calendar','۲. زمان‌بندی و مسئول']] as const).map(([key,label])=><button type="button" role="tab" aria-selected={pane===key} key={key} disabled={lock} onClick={()=>setPane(key)}>{label}</button>)}</div>
   <ErrorBox text={error}/>{conflict&&<div className="pm-conflict">برنامه هم‌زمان اصلاح شده است. انتخاب‌های شما حفظ شده‌اند.<button className="button ghost small" onClick={reload}>کنارگذاشتن تغییرات و دریافت آخرین نسخه</button></div>}
   {pane==='activities'?<ActivitiesPanel id={detail.templateId} context={context} canEdit={canEdit} saved={saved} notify={context.notify} onBusy={setActivityBusy}/>:<fieldset disabled={!canEdit||lock}>
     <div className="pm-period-source"><div><small>دورهٔ بازدید روی برگه</small><strong>{detail.periodLabel||detail.period||'در اصل برگه بررسی شود'}</strong>{detail.periodLabel&&detail.period&&detail.periodLabel!==detail.period&&<span>{detail.period}</span>}</div><button type="button" className="button secondary small" onClick={()=>usePeriod()}>{!calendarRecurrenceRequired&&!detail.sourcePeriodSuggestion&&!detail.periodInfo?.intervalMonths&&detail.slots.length?'نوبت‌های تقویم ارسالی':'استفاده از دورهٔ برگه'}</button></div>
    {grouped&&<GroupRoster detail={detail} members={groupMembers} change={members=>{setGroupMembers(members);dirty();}} error={setError}/>}
    <div className="pm-form-grid">
     {!grouped&&<Field label="دستگاه مربوط به برگه *"><CatalogSelect kind="assets" value={assetId} fallbackLabel={detail.assetLabel} placeholder="انتخاب نام یا کد دستگاه" onChange={v=>{setAssetId(v);dirty();}}/></Field>}
     <PmSupervisorSelect value={supervisorId} fallbackLabel={detail.supervisorLabel} onChange={v=>{setSupervisorId(v);dirty();}}/>
     <Field label="شروع برنامه — شمسی"><JalaliDate value={startDate} onChange={v=>{setStartDate(v);dirty();}}/></Field>
      <Field label="دورهٔ انجام"><select value={periodChoice} onChange={e=>choosePeriod(e.target.value)}>{periodChoices.map(([value,label])=><option key={value} value={value}>{label}</option>)}<option value="manual" disabled={calendarRecurrenceRequired}>هفته‌های مشخص در تقویم</option><option value="custom">دورهٔ دیگر</option></select></Field>
    </div>
    {periodic&&<><div className="pm-first-visit"><h4>اولین نوبت انجام</h4><div className="pm-form-grid pm-first-visit-fields"><Field label="سال"><input type="number" min="1300" max="1600" value={recurrence.anchorYear??persianYear(startDate)} onChange={e=>updateRecurrence({anchorYear:Number(e.target.value)})}/></Field><Field label="ماه"><select value={recurrence.anchorMonth??persianMonth(startDate)} onChange={e=>updateRecurrence({anchorMonth:Number(e.target.value)})}>{pmMonths.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></Field><Field label="هفته"><select value={recurrence.week??1} onChange={e=>updateRecurrence({week:Number(e.target.value)})}>{[1,2,3,4].map(w=><option key={w} value={w}>هفتهٔ {num(w,0)}</option>)}</select></Field></div><p className="pm-section-note">پس از این نوبت، برنامه به‌صورت {recurrenceLabel(recurrence)} در سال‌های بعد ادامه دارد.</p></div>{periodChoice==='custom'&&<div className="pm-form-grid"><Field label="واحد دوره"><select value={recurrence.unit||'month'} onChange={e=>updateRecurrence({unit:e.target.value as 'week'|'month'})}><option value="month">ماه</option><option value="week">هفته</option></select></Field><Field label={recurrence.unit==='week'?'هر چند هفته؟':'هر چند ماه؟'}><input type="number" min="1" max={recurrence.unit==='week'?48:120} value={recurrence.interval??1} onChange={e=>updateRecurrence({interval:Number(e.target.value)})}/></Field></div>}</>}
    {meterSource&&periodic&&<p className="pm-message warning">این برگه شرط ساعت دستگاه هم دارد. این برنامه بر اساس دورهٔ تقویمی صادر می‌شود؛ تصمیم دربارهٔ شرط ساعت را در علت تغییر بنویسید.</p>}
    <details className="pm-source-details" open={!periodic}><summary>{periodic?'مشاهدهٔ نوبت‌های سالانه':'انتخاب هفته‌های انجام'}</summary><Field label="سال نمایش"><input type="number" min="1300" max="1600" value={year} onChange={e=>{const v=Number(e.target.value);if(Number.isInteger(v)&&v>=1300&&v<=1600)setYear(v);}}/></Field><div className="pm-calendar-edit-wrap"><table className="pm-calendar-edit"><thead><tr><th>ماه {num(year,0)}</th>{[1,2,3,4].map(w=><th key={w}>هفتهٔ {num(w,0)}</th>)}</tr></thead><tbody>{pmMonths.map((m,index)=><tr key={m}><th>{m}</th>{[1,2,3,4].map(w=>{const chosen=selected.some(s=>s.month===index+1&&s.week===w);return <td key={w}><button type="button" aria-label={m+' هفتهٔ '+num(w,0)} aria-pressed={chosen} className={chosen?'selected':''} disabled={periodic||!canEdit||lock} onClick={()=>toggle(index+1,w)}>{chosen?<Icon name="check" size={17}/>:'—'}</button></td>;})}</tr>)}</tbody></table></div><p className="pm-section-note">هر ماه چهار هفتهٔ کامل از اولین شنبه دارد؛ فرصت انجام هر نوبت تا پایان جمعه است.</p></details>
     {prepareFromSetup?<p className="pm-section-note">با «ثبت و تأیید تنظیمات» دستگاه، سرپرست و دوره را تأیید می‌کنید. صدور برگه پس از راه‌اندازی برنامه انجام می‌شود.</p>:<div className="pm-plan-approval"><label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);if(!e.target.checked)setActive(false);setReview(false);}}/><span>برگه، دستگاه، سرپرست و دورهٔ انجام را بررسی و تأیید کردم.</span></label><Field label="وضعیت صدور خودکار"><select value={active?'active':'draft'} onChange={e=>{setActive(e.target.value==='active');setReview(false);}}><option value="draft">غیرفعال — ذخیره برای تکمیل</option><option value="active" disabled={!ready&&!active}>فعال — ارسال در موعد به سرپرست</option></select></Field></div>}
     {hasNonCalendarBlockers&&<p className="pm-message warning">{blockingCodes&&rosterCompleted?'شرایط اجرای این برگه هنوز تکمیل نشده است.':detail.nonCalendarBlockers?.join(' ')||'شرایط اجرای این برگه هنوز تکمیل نشده است.'}</p>}
     {blockedRecurrence&&<p className="pm-message warning">برای این برگه، یک دورهٔ تکرار هفتگی یا ماهانه در «دورهٔ انجام» انتخاب کنید.</p>}
     {(!assetId&&!grouped||grouped&&!rosterReady||!supervisorId||prepareFromSetup&&!periodic&&!slots.length)&&<p className="pm-message warning">{grouped&&!rosterReady?'فهرست دستگاه‌های برگه تکمیل نشده است. ':!assetId&&!grouped?'دستگاه انتخاب نشده است. ':''}{!supervisorId?'سرپرست انتخاب نشده است. ':''}{prepareFromSetup&&!periodic&&!slots.length?'حداقل یک هفتهٔ انجام در تقویم انتخاب کنید.':''}</p>}
    <Field label="علت تغییر یا تأیید *"><textarea rows={2} value={reason} maxLength={2000} placeholder="مثلاً تأیید بازدید ماهانه و تعیین سرپرست مسئول" onChange={e=>{setReason(e.target.value);setReview(false);}}/></Field>
     {review&&<div className="pm-review"><h4>بررسی برنامه</h4><p>دورهٔ اجرا: {recurrenceLabel(recurrence)} · اعتبار از {dateFa(startDate)} · {active?'فعال':'غیرفعال'}{!prepareFromSetup&&(confirmed?' · تطبیق تأییدشده':' · تطبیق تأییدنشده')}</p><p>{periodic?`اولین نوبت: ${num(recurrence.anchorYear,0)}/${num(recurrence.anchorMonth,0)} هفتهٔ ${num(recurrence.week,0)}`:`${num(slots.length,0)} نوبت سالانه انتخاب شده`}</p><p>علت: {reason}</p><small>برگه‌های صادرشدهٔ قبلی، نسخهٔ فعالیت و برنامهٔ قبلی خود را نگه می‌دارند.</small></div>}
    <details className="pm-source-details"><summary>سابقهٔ تغییر برنامه و بررسی منبع</summary><DeferredRevisionList path={'/pm/plans/'+encodeURIComponent(detail.id)+'/history'}/><details><summary>جزئیات فایل زمان‌بندی</summary><IssueList issues={detail.issues}/><CalendarEvidence source={detail}/></details></details>
   </fieldset>}
   </div><div className="modal-footer">
    <button type="button" className="button ghost" disabled={lock} onClick={()=>close()}>{fromSetup?'بازگشت به راه‌اندازی':'بستن'}</button>
    {pane==='activities'&&<button className="button secondary" disabled={lock} onClick={()=>setPane('calendar')}>زمان‌بندی و مسئول</button>}
    {canEdit&&pane==='calendar'&&<>
     <button className="button secondary" disabled={lock||reason.trim().length<3} onClick={()=>setReview(true)}>بررسی قبل از ثبت</button>
     {prepareFromSetup&&<button className="button secondary" disabled={lock||!review||reason.trim().length<3} onClick={()=>void save()}>ذخیرهٔ پیش‌نویس</button>}
     <button className="button primary" disabled={lock||!review||reason.trim().length<3||prepareFromSetup&&!settingsReady} onClick={()=>void save(prepareFromSetup)}>{busy?'ثبت…':prepareFromSetup?'ثبت و تأیید تنظیمات':chief(context.user.role)?'ثبت برنامه':'ارسال برنامه برای رئیس'}</button>
    </>}
   </div>
 </Modal>;
}
function GroupRoster({detail,members,change,error}:{detail:PlanDetail;members:string[];change:(members:string[])=>void;error:(text:string)=>void}) {
 const[picker,setPicker]=useState(''),[text,setText]=useState(members.join('\n')),[labels,setLabels]=useState<Record<string,{name?:string;hall?:string}>>(()=>Object.fromEntries((detail.members||[]).map(member=>[member.code,{name:member.name,hall:member.hall}])));
 const update=(next:string[])=>{setText(next.join('\n'));change(next);error('');};
 return <section className="pm-group-roster"><h4>{detail.equipmentLabel||detail.familyLabel||'دستگاه‌های این برگهٔ گروهی'}</h4><p>این گروه یک برگهٔ بازدید دارد؛ نتیجهٔ بازدید هر دستگاه در ردیف خودش ثبت می‌شود.</p>
  {members.length?<details open={detail.groupRosterEditable||members.length<=8}><summary>{num(members.length,0)} دستگاه در این برگه — مشاهدهٔ فهرست</summary><div className="pm-member-chips">{members.map(code=><span key={code}><span><bdi dir="ltr">{code}</bdi>{labels[code]?.name&&<small>{labels[code].name}</small>}</span>{detail.groupRosterEditable&&<button type="button" aria-label={'حذف پمپ '+code} onClick={()=>update(members.filter(member=>member!==code))}>×</button>}</span>)}</div></details>:<p className="pm-message warning">فعالیت‌ها آماده؛ فهرست پمپ‌های سالن {detail.hall||'شیر'} تکمیل شود.</p>}
  {detail.groupRosterEditable&&<><Field label="افزودن پمپ واقعی این سالن" hint="پمپ را از فهرست تجهیزات انتخاب کنید؛ کدهای سایر دستگاه‌ها پذیرفته نمی‌شوند."><CatalogSelect kind="assets" value={picker} placeholder="جستجوی نام یا کد پمپ" onChange={setPicker} onSelected={item=>{setPicker('');if(!('hall' in item)||!item.code.startsWith('39-')){error('فقط تجهیز دارای کد پمپ (۳۹) را برای این برگه انتخاب کنید.');return;}setLabels(current=>({...current,[item.code]:{name:item.name,hall:item.hall}}));update(members.includes(item.code)?members:[...members,item.code]);}}/></Field>
   <details><summary>ورود گروهی کد پمپ‌ها</summary><Field label="کدهای پمپ، هر کد یک خط" hint="نام و کدها هنگام ثبت با فهرست تجهیزات بررسی می‌شوند."><textarea dir="ltr" rows={4} value={text} onChange={e=>{setText(e.target.value);change([...new Set(e.target.value.split(/[\s,،;؛]+/).filter(Boolean))]);}}/></Field></details>
  </>}
 </section>;
}
function DeferredRevisionList({path}:{path:string}) {
 const [open,setOpen]=useState(false);
 return <details className="pm-source-details" onToggle={event=>setOpen(event.currentTarget.open)}><summary>نمایش سوابق ثبت‌شده</summary>{open&&<RevisionList path={path}/>}</details>;
}
function RevisionList({path}:{path:string}) {
 const resource=useResource<{items:Revision[]}>(path,{items:[]});
 return <div className="pm-revisions"><ErrorBox text={resource.error} retry={resource.reload}/>{resource.loading?<Loading/>:resource.data.items.length?resource.data.items.map((r,i)=><article key={r.version||r.revision||i}><div><b>نسخهٔ {num(r.version||r.revision||i+1,0)}</b><small>{r.actorName||'ثبت‌کننده'} · {dateFa(r.createdAt,true)}</small></div><p>{r.reason}</p>{r.changes?.length?<details><summary>{num(r.changes.length,0)} فعالیت تغییرکرده</summary>{r.changes.map((c,n)=><p key={c.cellId||n}>{c.after||c.text}</p>)}</details>:null}</article>):<p className="pm-section-note">سابقه‌ای برای نمایش وجود ندارد.</p>}</div>;
}
