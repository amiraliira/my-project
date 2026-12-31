import PmRelease from './PmRelease';
import {PmCalendarContext} from './pmCalendarContext';
import PmMasterCalendar from './PmMasterCalendar';
import PmActivityEditor from './PmActivityEditor';
import {lazy,Suspense,useCallback,useState} from 'react';
import {ApiError,download,post,put} from './api';
import {CatalogSelect} from './Catalog';
import PmSupervisorSelect from './PmSupervisorSelect';
import {JalaliDate} from './JalaliDate';
import type {PageProps} from './Orders';
import {CalendarEvidence,IssueList,SheetTables,SourceCellText} from './PmLibrary';
import type {PmTemplate,PmPlan} from './PmLibrary';
import {PmForms,PmRegistry,type RegistryForm} from './PmRegistry';
import PmScheduleEditor from './PmScheduleEditor';
import PmReference from './PmReferencePanel';
import {persianYear,hasManualWeeks,recurrenceLabel,initialRecurrence,validRule,periodChoice,periodChoices,changePeriod,sourceSuggestion} from './pmSchedule';
import type {PmRecurrence,ScheduleSlot} from './pmSchedule';
import {Empty,ErrorBox,Field,Icon,Loading,Modal,PageHeader,dateFa,errorText,num,todayIso,useResource} from './ui';
import './pm-workspace.css';
import {PmDesigner,PmRetire,PmRetired} from './PmDesigner';
import {PmSetup,PmSetupBanner} from './PmSetup';
import PmChanges from './PmChanges';
import {isChief,mayProposePm,mayViewPmArchive} from './permissions';
import {isPendingPmChange,usePmRequestKey} from './pmGovernance';
import type {PmMutation} from './pmGovernance';

interface PeriodInfo {periodClass?:string;unit?:'week'|'month'|'day';intervalDays?:number;interval?:number;intervalMonths?:number;meterHours?:number;triggerKind?:string;}
interface PlanDetail extends PmPlan {missingMemberCodes?:string[];period?:string;periodLabel?:string;periodInfo?:PeriodInfo;sourcePeriodSuggestion?:Partial<PmRecurrence>|null;recurrence?:PmRecurrence;nonCalendarBlockers?:string[];nonCalendarBlockerCodes?:string[];activityCount?:number;hasExecutableActivities?:boolean;assetLabel?:string;supervisorLabel?:string;family?:string;familyLabel?:string;equipmentLabel?:string;memberCodes?:string[];members?:{code:string;assetId?:string;name?:string;hall?:string}[];assetCount?:number;groupedSheet?:boolean;memberCount?:number;identityStatus?:string;groupRosterEditable?:boolean;}
interface Revision {version?:number;revision?:number;reason:string;actorName?:string;createdAt:string;changes?:{cellId:string;text?:string;before?:string;after?:string}[];}
const chief=isChief;
const PmArchive=lazy(()=>import('./PmArchive'));
const PmRoutingReview=lazy(()=>import('./PmRoutingReview'));
const PmTaskList=lazy(()=>import('./PmWork').then(module=>({default:module.PmTaskList})));

export default function PmWorkspace(context:PageProps) {
 const [input,setInput]=useState<unknown>(null);
 const [archivedForm,setArchivedForm]=useState<RegistryForm|null>(null);
 const[tab,setTab]=useState<'forms'|'calendar'|'changes'|'archive'|'tasks'|'routing'>('forms'),[refresh,setRefresh]=useState(0),[templateId,setTemplateId]=useState(''),[plan,setPlan]=useState<{id:string;assetId?:string;fromSetup?:boolean;calendarYear?:number}|null>(null),[importBusy,setImportBusy]=useState(false),[error,setError]=useState('');
 const reload=useCallback(()=>setRefresh(n=>n+1),[]),closeTemplate=useCallback(()=>setTemplateId(''),[]);
 const openPlan=(id:string,assetId?:string,calendarYear?:number)=>setPlan({id,assetId,calendarYear});
 const[design,setDesign]=useState(false),[setup,setSetup]=useState<{showNeedsReview?:boolean;savedPlanId?:string}|null>(null),[retired,setRetired]=useState(false);
 const closePlan=(savedPlanId?:string)=>{
  if(plan?.fromSetup)setSetup({showNeedsReview:true,savedPlanId});
  setPlan(null);
 };
 if(!mayProposePm(context.user.role)&&context.user.role!=='admin')return <Empty title="تنظیم برنامه PM در اختیار رئیس یا مدیر فنی است" icon="lock"/>;
 return <PmCalendarContext.Provider value={{input,setInput}}><div className="pm-library pm-workspace">
  <PageHeader title="برگه‌ها و برنامهٔ بازدید PM" subtitle="سالن ← دورهٔ بازدید ← دستگاه یا گروه دستگاه‌ها ← تخصص برگه">{mayProposePm(context.user.role)&&<button className="button primary" onClick={()=>setDesign(true)}><Icon name="plus"/>برگهٔ جدید</button>}</PageHeader><ErrorBox text={error}/>
  {chief(context.user.role)&&<PmRelease context={context} changed={reload} revision={refresh}/>}
  <PmSetupBanner key={refresh} refresh={refresh} role={context.user.role} open={showNeedsReview=>setSetup({showNeedsReview})}/>
  {!chief(context.user.role)&&context.user.role!=='admin'&&<div className="pm-proposal-note">برگه‌ها و برنامه‌ها را بررسی کنید؛ تغییر یا افزودن برگه به‌صورت درخواست برای تأیید رئیس ثبت می‌شود.</div>}
  <section className="panel pm-panel"><div className="tabs pm-workspace-tabs"><button className={tab==='forms'?'active':''} onClick={()=>setTab('forms')}>برگه‌ها</button><button className={tab==='calendar'?'active':''} onClick={()=>setTab('calendar')}>تقویم سالانه</button>{(context.user.role==='head'||context.user.role==='manager')&&<button className={tab==='tasks'?'active':''} onClick={()=>setTab('tasks')}>برگه‌های صادرشده و مسئول</button>}{(context.user.role==='head'||context.user.role==='manager')&&<button className={tab==='routing'?'active':''} onClick={()=>setTab('routing')}>بازبینی ارجاع PM</button>}{mayViewPmArchive(context.user.role)&&<button className={tab==='archive'?'active':''} onClick={()=>setTab('archive')}><Icon name="imports" size={16}/>بایگانی برگه‌های انجام‌شده</button>}{context.user.role!=='admin'&&<button className={tab==='changes'?'active':''} onClick={()=>setTab('changes')}>{chief(context.user.role)?'تأیید تغییرات':'درخواست‌های من'}</button>}</div>
   {tab==='forms'?<PmForms refresh={refresh} openPlan={openPlan} openTemplate={setTemplateId} openArchive={mayViewPmArchive(context.user.role)?setArchivedForm:undefined}/>:tab==='calendar'?<>{mayProposePm(context.user.role)&&<PmMasterCalendar openTemplate={setTemplateId} openPlan={openPlan}/>}<PmRegistry refresh={refresh} openPlan={openPlan} openTemplate={setTemplateId}/></>:tab==='tasks'&&(context.user.role==='head'||context.user.role==='manager')?<><p className="pm-section-note">برای اصلاح کارتابل برگه‌های صادرشده‌ای که اجرای آن‌ها شروع نشده، «اصلاح مسئول برگه» را انتخاب کنید. تعیین مسئول نوبت‌های بعدی در برنامهٔ بازدید انجام می‌شود.</p><Suspense fallback={<Loading/>}><PmTaskList context={context}/></Suspense></>:tab==='routing'&&(context.user.role==='head'||context.user.role==='manager')?<Suspense fallback={<Loading/>}><PmRoutingReview context={context} revision={refresh} changed={reload}/></Suspense>:tab==='archive'&&mayViewPmArchive(context.user.role)?<Suspense fallback={<Loading/>}><PmArchive context={context}/></Suspense>:<PmChanges context={context} revision={refresh} changed={reload}/>}
  </section>
  {(chief(context.user.role)||context.user.role==='admin')&&<details className="pm-source-details pm-import-tools"><summary>مدیریت فایل‌های اصلی</summary><p className="pm-section-note">برگه‌های واردشده در فهرست بالا نمایش داده می‌شوند. ورود مجدد فایل‌ها، برنامه‌های تأییدشدهٔ قبلی را تغییر نمی‌دهد.</p><button className="button secondary small" disabled={importBusy} onClick={async()=>{if(importBusy)return;setImportBusy(true);setError('');try{await post('/pm/stage-import',{});reload();context.notify('برگه‌های اصلی بررسی و وارد شدند.');}catch(e){setError(errorText(e));}finally{setImportBusy(false);}}}><Icon name="imports" size={16}/>{importBusy?'ورود برگه‌ها…':'بررسی و ورود فایل‌ها'}</button></details>}
  {archivedForm&&mayViewPmArchive(context.user.role)&&<Modal title="بایگانی این برگه" wide close={()=>setArchivedForm(null)}>
    <div className="modal-body pm-single-archive"><Suspense fallback={<Loading/>}>
     <PmArchive context={context} form={archivedForm}/>
    </Suspense></div>
    <div className="modal-footer"><button type="button" className="button secondary" onClick={()=>setArchivedForm(null)}>بازگشت به برگه‌ها</button></div>
  </Modal>}
  {templateId&&<TemplateWorkspace id={templateId} context={context} close={closeTemplate} saved={reload}/>}
   {plan&&<PlanWorkspace calendarYear={plan.calendarYear} id={plan.id} suggestedAsset={plan.assetId} fromSetup={plan.fromSetup} context={context} close={closePlan} saved={reload}/>}
  {design&&<PmDesigner context={context} close={()=>setDesign(false)} saved={template=>{setDesign(false);reload();if(template?.planId)openPlan(template.planId);else if(!chief(context.user.role))setTab('changes');}}/>}
   {setup&&<PmSetup context={context} close={()=>setSetup(null)} saved={reload} showNeedsReview={setup.showNeedsReview} savedPlanId={setup.savedPlanId} openPlan={id=>{setSetup(null);setPlan({id,fromSetup:true});}}/>}
  {mayProposePm(context.user.role)&&<details className="pm-source-details"><summary>برگه‌های حذف‌شده</summary><button className="button ghost small" onClick={()=>setRetired(true)}>مشاهده و بازگرداندن برگه‌های حذف‌شده</button></details>}
  {retired&&<PmRetired context={context} close={()=>setRetired(false)} saved={reload}/>}
 </div></PmCalendarContext.Provider>;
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
export function PlanWorkspace({id,suggestedAsset,fromSetup,calendarYear,context,close,saved}:{id:string;suggestedAsset?:string;fromSetup?:boolean;calendarYear?:number;context:PageProps;close:(savedPlanId?:string)=>void;saved:()=>void}) {
 const resource=useResource<PlanDetail|null>('/pm/plans/'+encodeURIComponent(id),null);
 return resource.data&&!resource.loading?<PlanWorkspaceEditor key={resource.data.id+':'+resource.data.version} detail={resource.data} calendarYear={calendarYear} suggestedAsset={suggestedAsset} fromSetup={fromSetup} context={context} close={close} saved={saved} reload={resource.reload}/>:<Modal title="اصلاح برنامهٔ دستگاه" close={()=>close()} wide><div className="modal-body"><ErrorBox text={resource.error} retry={resource.reload}/>{resource.loading&&<Loading/>}</div></Modal>;
}
function PlanWorkspaceEditor({detail,suggestedAsset,fromSetup,calendarYear,context,close,saved,reload}:{detail:PlanDetail;suggestedAsset?:string;fromSetup?:boolean;calendarYear?:number;context:PageProps;close:(savedPlanId?:string)=>void;saved:()=>void;reload:()=>void}) {
 const[pane,setPane]=useState<'calendar'|'activities'>('calendar'),[assetId,setAssetId]=useState(detail.assetId||suggestedAsset||''),[supervisorId,setSupervisorId]=useState(detail.supervisorId||''),[startDate,setStartDate]=useState(detail.startDate||todayIso()),[slots,setSlots]=useState<ScheduleSlot[]>(detail.slots.map(s=>({...s}))),[active,setActive]=useState(detail.active),[confirmed,setConfirmed]=useState(detail.mappingConfirmed),[reason,setReason]=useState(''),[recurrence,setRecurrence]=useState<PmRecurrence>(()=>initialRecurrence(detail,todayIso())),[year,setYear]=useState(calendarYear??Math.max(persianYear(),persianYear(detail.startDate))),[busy,setBusy]=useState(false),[activityBusy,setActivityBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[review,setReview]=useState(false),[groupMembers,setGroupMembers]=useState(detail.memberCodes||[]);
 const requestPayload=usePmRequestKey(),canEdit=mayProposePm(context.user.role),meterSource=!!detail.periodInfo?.meterHours,grouped=detail.groupedSheet||detail.family==='pumps',rosterReady=grouped&&groupMembers.length>0&&(detail.groupRosterEditable||!detail.missingMemberCodes?.length),rosterCompleted=detail.groupRosterEditable&&groupMembers.length>0;
 const blockingCodes=detail.nonCalendarBlockerCodes?.filter(code=>!(rosterCompleted&&code==='missing-group-members'));
 const hasNonCalendarBlockers=blockingCodes?blockingCodes.length>0:(detail.nonCalendarBlockers||[]).length>0;
 const [custom,setCustom]=useState(()=>periodChoice(recurrence)==='custom');
 const periodic=recurrence.mode==='source-period',recurrenceReady=validRule(recurrence);
 const calendarRecurrenceRequired=meterSource||detail.calendarEligible===false;
 const [meterApproved,setMeterApproved]=useState(detail.mappingConfirmed&&detail.recurrence?.meterPolicy==='calendar-only');
 const blockedRecurrence=(periodic||calendarRecurrenceRequired)&&recurrence.meterPolicy!=='calendar-only'||(meterSource&&!meterApproved);
 const scheduled=periodic||hasManualWeeks(recurrence,slots,startDate);
 const settingsReady=(grouped?rosterReady:!!assetId)&&!!supervisorId&&!!startDate&&!hasNonCalendarBlockers&&!blockedRecurrence&&recurrenceReady&&scheduled;
 const ready=settingsReady&&confirmed;
 const prepareFromSetup=!!fromSetup&&chief(context.user.role)&&!detail.active;
 const dirty=()=>{setConfirmed(false);setReview(false);setError('');};
 const updateRecurrence=(value:Partial<PmRecurrence>)=>{setRecurrence(r=>({...r,...value}));dirty();};
 const suggestion=sourceSuggestion(detail.sourcePeriodSuggestion);
 const choosePeriod=(value:string,customInput=false)=>{
  const today=todayIso(),fallback=value.startsWith('day:')||!periodic&&slots.length||startDate>today?startDate:today;
  const next=changePeriod(recurrence,value,fallback,slots);
  setRecurrence(next);
  setCustom(customInput);
  setMeterApproved(false);
  if(calendarYear===undefined&&next.mode==='source-period')setYear(Math.max(persianYear(),next.anchorYear||persianYear(next.anchorDate),persianYear(startDate)));
  dirty();
 };
 const usePeriod=()=>{
  if(suggestion?.unit&&suggestion.interval){
   const choice=periodChoice({...suggestion,mode:'source-period'});
   choosePeriod(choice==='custom'?suggestion.unit+':'+suggestion.interval:choice,choice==='custom');
  }else choosePeriod('manual');
 };
 const save=async(confirmSettings=false)=>{
  if(busy||activityBusy||!canEdit||!review||confirmSettings&&!prepareFromSetup)return;
  if(reason.trim().length<3){setError('علت اصلاح یا تأیید را وارد کنید.');return;}
  if(!recurrenceReady){setError('فاصله و تاریخ اولین نوبت را بررسی کنید.');return;}
  if(confirmSettings&&!settingsReady){setError('موارد مشخص‌شده در برنامه را تکمیل کنید تا بتوانید تنظیمات را تأیید کنید.');return;}
  if(!confirmSettings&&confirmed&&blockedRecurrence){setError('مبنای تقویم را تأیید کنید.');return;}
  if(active&&!ready){setError('برای فعال‌سازی، دستگاه‌های برگه، سرپرست، دوره و تأیید برنامه را تکمیل کنید.');return;}
  const groupHasReference=detail.members?.some(member=>member.assetId===assetId&&groupMembers.includes(member.code));
  const referenceAssetId=grouped&&!groupHasReference?null:assetId||null;
  setBusy(true);setError('');setConflict(false);
  try{
   const result=await put<PmMutation<PlanDetail>>('/pm/plans/'+encodeURIComponent(detail.id),requestPayload({
    version:detail.version,assetId:referenceAssetId,supervisorId:supervisorId||null,startDate,slots,recurrence:meterSource&&!meterApproved?(periodic?{...recurrence,meterPolicy:'meter-only'}:{...recurrence,meterPolicy:undefined}):recurrence,
    active:prepareFromSetup?false:active,mappingConfirmed:confirmSettings||confirmed,reason:reason.trim(),
    ...(detail.groupRosterEditable?{groupMemberCodes:groupMembers}:{})
   }));
   saved();
   const pending=isPendingPmChange(result);
   if(pending)context.notify('اصلاح برنامه برای تأیید رئیس ارسال شد.');
   else if(!fromSetup)context.notify('برنامهٔ برگه با سابقهٔ اصلاح ذخیره شد.');
   close(fromSetup&&!pending?detail.id:undefined);
  }catch(e){setError(errorText(e));setConflict(e instanceof ApiError&&e.status===409&&e.message.includes('هم‌زمان'));}finally{setBusy(false);}
 };
 const lock=busy||activityBusy;
 return <Modal title={canEdit?'برگهٔ بازدید و برنامهٔ انجام':'مشاهدهٔ برگه و برنامه'} close={()=>close()} wide locked={lock}>
  <div className="modal-body pm-detail pm-chief-editor"><div className="pm-detail-head"><div><h3>{detail.title}</h3><small>{detail.hall} · {detail.specialty}</small></div><span className={'pm-coverage '+(detail.active?'present':'draft')}>{detail.active?'در حال اجرا':'برنامه غیرفعال'}</span></div>
   <div className="pm-editor-tabs" role="tablist" aria-label="بخش‌های برگه">{([['activities','۱. مشاهدهٔ برگه و فعالیت‌ها'],['calendar','۲. زمان‌بندی و مسئول']] as const).map(([key,label])=><button type="button" role="tab" aria-selected={pane===key} key={key} disabled={lock} onClick={()=>setPane(key)}>{label}</button>)}</div>
   <ErrorBox text={error}/>{conflict&&<div className="pm-conflict">برنامه هم‌زمان اصلاح شده است. انتخاب‌های شما حفظ شده‌اند.<button className="button ghost small" onClick={reload}>کنارگذاشتن تغییرات و دریافت آخرین نسخه</button></div>}
   {pane==='activities'?<ActivitiesPanel id={detail.templateId} context={context} canEdit={canEdit} saved={saved} notify={context.notify} onBusy={setActivityBusy}/>:<fieldset disabled={!canEdit||lock}>
     <div className="pm-period-source"><div><small>دورهٔ بازدید روی برگه</small><strong>{detail.periodLabel||detail.period||'در اصل برگه بررسی شود'}</strong>{detail.periodLabel&&detail.period&&detail.periodLabel!==detail.period&&<span>{detail.period}</span>}</div><button type="button" className="button secondary small" onClick={()=>usePeriod()}>{suggestion?'استفاده از دورهٔ برگه':detail.slots.length?'هفته‌های ثبت‌شده':'انتخاب هفته‌های انجام'}</button></div>
    {grouped&&<GroupRoster detail={detail} members={groupMembers} change={members=>{setGroupMembers(members);dirty();}} error={setError}/>}
    <div className="pm-form-grid">
     {!grouped&&<Field label="دستگاه مربوط به برگه *"><CatalogSelect kind="assets" value={assetId} fallbackLabel={detail.assetLabel} placeholder="انتخاب نام یا کد دستگاه" onChange={v=>{setAssetId(v);dirty();}}/></Field>}
     <PmSupervisorSelect value={supervisorId} fallbackLabel={detail.supervisorLabel} onChange={v=>{setSupervisorId(v);dirty();}}/>
     <Field label="شروع برنامه — شمسی"><JalaliDate value={startDate} onChange={v=>{if(recurrence.unit==='day'&&recurrence.anchorDate===startDate)updateRecurrence({anchorDate:v});setYear(Math.max(persianYear(),persianYear(v)));setStartDate(v);dirty();}}/></Field>
     <Field label="دورهٔ انجام">
      <select aria-label="دورهٔ انجام" value={custom?'custom':periodChoice(recurrence)} onChange={e=>{
       if(e.target.value==='custom'){if(periodic)setCustom(true);else choosePeriod('week:2',true);}
       else choosePeriod(e.target.value);
      }}>
       {periodChoices.map(([value,label])=><option key={value} value={value}>{label}</option>)}
       <option value="manual">هفته‌های مشخص در تقویم</option><option value="custom">دورهٔ سفارشی</option>
      </select>
     </Field>
    </div>
    {canEdit&&!meterSource&&!grouped&&detail.family==='equipment'&&<PmReference key={detail.templateId}
     detail={detail} rule={recurrence} manual={slots} suggestion={suggestion} year={year}
     disabled={busy||activityBusy||conflict||!!(assetId&&!detail.members?.some(m=>m.assetId===assetId))}
     onDraft={next=>{setRecurrence(next);setCustom(periodChoice(next)==='custom');dirty();}}/>}
    <PmScheduleEditor key={periodic?recurrence.unit:'manual'} rule={recurrence} manual={slots} start={startDate} active={detail.active} year={year}
     setYear={setYear} custom={custom} requiresConsent={!meterSource&&calendarRecurrenceRequired} suggestion={suggestion}
     update={updateRecurrence} changeUnit={unit=>choosePeriod(unit+':'+(unit==='day'?20:1),true)}
     changeManual={next=>{setSlots(next);dirty();}} useManual={()=>choosePeriod('manual')}/>
    {meterSource&&<label className="checkbox pm-calendar-consent">
     <input type="checkbox" checked={meterApproved} onChange={e=>{setMeterApproved(e.target.checked);updateRecurrence({meterPolicy:e.target.checked?'calendar-only':periodic?'meter-only':undefined});}}/>
     <span>شرط {num(detail.periodInfo?.meterHours,0)} ساعت کارکرد را بررسی کردم. صدور فقط بر اساس تقویم انجام شود.</span>
    </label>}
    {!!detail.recurrence?.overrides?.length&&!recurrence.overrides?.length&&<p className="pm-message warning">اصلاحات سالانهٔ قبلی حذف می‌شوند. قبل از ثبت، تقویم را بازبینی کنید.</p>}
    {grouped&&!detail.groupRosterEditable&&!!detail.missingMemberCodes?.length&&<p className="pm-message warning">این کدها در شناسنامهٔ تجهیزات غیرفعال یا ناموجودند. ابتدا شناسنامه را بررسی کنید. <bdi dir="ltr">{detail.missingMemberCodes.join('، ')}</bdi></p>}
     {prepareFromSetup?<p className="pm-section-note">با «ثبت و تأیید تنظیمات» دستگاه، سرپرست و دوره را تأیید می‌کنید. پس از راه‌اندازی، رئیس برگه را در بخش صدور هفتگی بررسی می‌کند.</p>:<div className="pm-plan-approval"><label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setReview(false);}}/><span>برگه، دستگاه، سرپرست و دورهٔ انجام را بررسی و تأیید کردم.</span></label><Field label="وضعیت برنامه"><select value={active?'active':'draft'} onChange={e=>{setActive(e.target.value==='active');setReview(false);}}><option value="draft">غیرفعال — ذخیره برای تکمیل</option><option value="active" disabled={!ready&&!active}>فعال — نمایش در فهرست صدور هفتگی</option></select></Field></div>}
     {hasNonCalendarBlockers&&<p className="pm-message warning">{blockingCodes&&rosterCompleted?'شرایط اجرای این برگه هنوز تکمیل نشده است.':detail.nonCalendarBlockers?.join(' ')||'شرایط اجرای این برگه هنوز تکمیل نشده است.'}</p>}
     {blockedRecurrence&&<p className="pm-message warning">برای این برگه تأیید مبنای تقویمی لازم است.</p>}
     {(!assetId&&!grouped||grouped&&!rosterReady||!supervisorId||prepareFromSetup&&!scheduled)&&<p className="pm-message warning">{grouped&&!rosterReady?'فهرست دستگاه‌های برگه تکمیل نشده است. ':!assetId&&!grouped?'دستگاه انتخاب نشده است. ':''}{!supervisorId?'سرپرست انتخاب نشده است. ':''}{prepareFromSetup&&!scheduled?'حداقل یک هفتهٔ انجام در تقویم انتخاب کنید.':''}</p>}
    <Field label="علت تغییر یا تأیید *"><textarea rows={2} value={reason} maxLength={2000} placeholder="مثلاً تأیید بازدید ماهانه و تعیین سرپرست مسئول" onChange={e=>{setReason(e.target.value);setReview(false);}}/></Field>
    {detail.active&&!active&&<p className="pm-message warning">با ثبت این تغییر، صدور نوبت‌های جدید متوقف می‌شود.</p>}
    {active&&!ready&&<p className="pm-message warning">برای ادامهٔ صدور، مشخصات را کامل کنید و تأیید برنامه را دوباره بزنید.</p>}
     {review&&<div className="pm-review"><h4>بررسی برنامه</h4><p>دورهٔ اجرا: {recurrenceLabel(recurrence)} · اعتبار از {dateFa(startDate)} · {active?'فعال':'غیرفعال'}{!prepareFromSetup&&(confirmed?' · تطبیق تأییدشده':' · تطبیق تأییدنشده')}</p><p>{periodic&&recurrence.unit==="day"?"اولین نوبت "+dateFa(recurrence.anchorDate):periodic?`مبنای تکرار ${num(recurrence.anchorYear,0)}/${num(recurrence.anchorMonth,0)} هفتهٔ ${num(recurrence.week,0)}`:`${num(slots.length,0)} نوبت سالانه انتخاب شده`}</p>{!!recurrence.overrides?.length&&<p>اصلاحات هفتگی {recurrence.overrides.map(s=>[s.year,s.month,s.week].map(n=>n.toLocaleString('fa-IR',{useGrouping:false})).join('/')+(s.selected?' افزوده':' حذف')).join('، ')}</p>}<p>علت: {reason}</p><small>برگه‌های صادرشدهٔ قبلی، نسخهٔ فعالیت و برنامهٔ قبلی خود را نگه می‌دارند.</small></div>}
    <details className="pm-source-details"><summary>سابقهٔ تغییر برنامه و بررسی منبع</summary><DeferredRevisionList path={'/pm/plans/'+encodeURIComponent(detail.id)+'/history'}/><details><summary>جزئیات فایل زمان‌بندی</summary><IssueList issues={detail.issues}/><CalendarEvidence source={detail}/></details></details>
   </fieldset>}
   </div><div className="modal-footer">
    <button type="button" className="button ghost" disabled={lock} onClick={()=>close()}>{fromSetup?'بازگشت به راه‌اندازی':'بستن'}</button>
    {pane==='activities'&&<button className="button secondary" disabled={lock} onClick={()=>setPane('calendar')}>زمان‌بندی و مسئول</button>}
    {canEdit&&pane==='calendar'&&<>
     <button className="button secondary" disabled={lock||reason.trim().length<3} onClick={()=>setReview(true)}>بررسی قبل از ثبت</button>
     {prepareFromSetup&&<button className="button secondary" disabled={lock||!review||reason.trim().length<3} onClick={()=>void save()}>ذخیرهٔ پیش‌نویس</button>}
     <button className="button primary" disabled={lock||!review||reason.trim().length<3||!recurrenceReady||meterSource&&!meterApproved||prepareFromSetup&&!settingsReady||active&&!ready} onClick={()=>void save(prepareFromSetup)}>{busy?'ثبت…':prepareFromSetup?'ثبت و تأیید تنظیمات':chief(context.user.role)?'ثبت برنامه':'ارسال برنامه برای رئیس'}</button>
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
