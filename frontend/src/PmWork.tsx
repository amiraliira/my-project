import Time24 from './Time24';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, download, post, put } from './api';
import { CatalogSelect, PageControls, emptyPage } from './Catalog';
import type { PageProps } from './Orders';
import { OrderDetail } from './Orders';
import type { PageResult, WorkOrder } from './types';
import { PmSheetView } from './PmLibrary';
import { JalaliDate } from './JalaliDate';
import { Badge, ErrorBox, Field, Icon, Loading, Modal, dateFa, duration, errorText, num, todayIso, useResource } from './ui';
import './pm-inbox.css';
import { pmIsOverdue } from './pmAlarm';
import { createLatestRequest } from './latestRequest';
import PmResponsibility, { mayTransferPmResponsibility } from './PmResponsibility';

export const pmStates:Record<string,string>={'unassigned':'در انتظار تخصیص سرپرست','unassigned-overdue':'پایان هفته؛ تخصیص انجام نشده','assigned':'در انتظار انجام مجری','unperformed':'پایان هفته؛ انجام گزارش نشده','awaiting-approval':'انجام گزارش شده؛ منتظر تأیید','returned':'برگشت برای اصلاح','completed':'تأیید نهایی','cancelled':'لغوشده'};
interface PmTaskPage extends PageResult<WorkOrder>{counts?:{pending:number;current:number;submitted:number;completed:number;overdue:number;total:number;unassignedOverdue?:number;assignedOverdue?:number;lateExecuted?:number};}
export function PmTaskList({context,initialOverdue=false}:{context:PageProps;initialOverdue?:boolean}) {
 const [page,setPage]=useState(1),[overdue,setOverdue]=useState(initialOverdue),[view,setView]=useState('pending'),[detail,setDetail]=useState(''),[assignment,setAssignment]=useState<WorkOrder|null>(null),[full,setFull]=useState<WorkOrder|null>(null),[error,setError]=useState(''),[editorBusy,setEditorBusy]=useState(false);
 const [responsibility,setResponsibility]=useState<{id:string;approvalOnly:boolean}|null>(null);
 const tasks=useResource<PmTaskPage>('/pm/tasks?'+new URLSearchParams({page:String(page),pageSize:'25',overdue:String(overdue),view}),emptyPage(),5000);
 const previousCounts=useRef<NonNullable<PmTaskPage['counts']>>({pending:0,current:0,submitted:0,completed:0,overdue:0,total:0});if(tasks.data.counts)previousCounts.current=tasks.data.counts;const counts=previousCounts.current;
 useEffect(()=>{if(!tasks.loading&&!tasks.error&&tasks.updatedAt&&tasks.data.page===page){const lastPage=Math.max(1,tasks.data.totalPages);if(page>lastPage)setPage(lastPage);}},[tasks.loading,tasks.error,tasks.updatedAt,tasks.data.page,tasks.data.totalPages,page]);
 const close=useCallback(()=>setDetail(''),[]);
 const assignmentRequest=useRef(createLatestRequest()),[openingAssignment,setOpeningAssignment]=useState('');
 useEffect(()=>()=>assignmentRequest.current.cancel(),[]);
 async function assign(order:WorkOrder){setError('');setOpeningAssignment(order.id);try{const result=await assignmentRequest.current.run(signal=>api<WorkOrder>('/orders/'+order.id,{signal}));if(result.current){setAssignment(result.value);setOpeningAssignment('');}}catch(e){setError(errorText(e));setOpeningAssignment('');}}
 return <section className="panel management-card pm-management-inbox"><div className="management-section-heading"><h2><Icon name="orders" size={20}/>پیگیری بازدیدها</h2><span>{num(tasks.data.total,0)} برگه</span></div>
  {counts.overdue>0&&<div className="pm-overdue-alarm" role="alert"><Icon name="warning" size={23}/><div><b>هشدار: {num(counts.overdue,0)} برگهٔ PM عقب‌افتاده</b><p>مهلت انجام گذشته و گزارش کار هنوز ارسال نشده یا برای اصلاح برگشته است.</p>{counts.unassignedOverdue!==undefined&&counts.assignedOverdue!==undefined&&<p>{num(counts.unassignedOverdue,0)} برگه بدون تخصیص مجری · {num(counts.assignedOverdue,0)} برگه تخصیص‌یافته در انتظار انجام یا اصلاح</p>}</div><button type="button" className="button secondary small" onClick={()=>{setOverdue(true);setView('pending');setPage(1);}}>دیدن برگه‌های عقب‌افتاده</button></div>}
  <div className="toolbar"><select aria-label="وضعیت برگه‌های PM" value={view} onChange={event=>{setView(event.target.value);setOverdue(false);setPage(1);}}>
   <option value="pending">در انتظار تخصیص یا انجام ({num(counts.pending,0)})</option>
   <option value="current">در مهلت انجام ({num(counts.current,0)})</option>
   <option value="submitted">گزارش ارسال‌شده ({num(counts.submitted,0)})</option>
   {context.user.role==='head'&&
   <option value="needs-reviewer">نیازمند جانشین تأیید</option>}
   <option value="completed">تأیید یا لغوشده ({num(counts.completed,0)})</option>
   <option value="all">همهٔ برگه‌ها و سوابق ({num(counts.total,0)})</option>
  </select>{view==='pending'&&<label className="checkbox"><input type="checkbox" checked={overdue} onChange={e=>{setOverdue(e.target.checked);setPage(1);}}/>فقط عقب‌افتاده‌ها</label>}<button className="button ghost small" onClick={tasks.reload}>تازه‌سازی</button></div>
  <p className="pm-inbox-guidance">{view==='needs-reviewer'?'سرپرست مسئول دیگر مجاز به تأیید این گزارش‌ها نیست. برای هر گزارش، جانشینی از واحد مجری تعیین کنید.':view==='current'?'برگه‌های باز به ترتیب پایان مهلت نمایش داده می‌شوند.':'برگه‌های باز تا ثبت نتیجه در کارتابل می‌مانند.'}</p><ErrorBox text={tasks.error||error} retry={tasks.reload}/>
  {tasks.loading && !tasks.data.items.length ? <Loading/> : tasks.data.items.map(order => {
   const late = pmIsOverdue(order);
   const person = order.participants[0]?.personName || order.assigneeName;
   const state = order.status === 'returned' ? 'نیاز به اصلاح' : pmStates[order.pmExecutionState||''];
   const canAssign = context.user.role === 'supervisor' && (order.pmEffectiveSupervisorId||order.pmSupervisorId) === context.user.id
    && order.status === 'draft' && !order.participants.length;
   return <article key={order.id} className={'management-task pm-management-task' + (late ? ' overdue' : '')}>
    <div className="pm-task-copy">
     <div className="pm-task-heading"><h3>{order.title}</h3>
      <b className="pm-management-state" data-state={order.pmExecutionState}>{late && <Icon name="warning" size={15}/>}{state}</b>
     </div>
     <p className="pm-task-site"><Icon name="location" size={16}/>{order.hall} · {order.pmSpecialty}
      {order.pmExecutionSpecialty && order.pmExecutionSpecialty !== order.pmSpecialty && ' · واحد اجرا ' + order.pmExecutionSpecialty}
      <bdi>{order.pmAssetCodes?.length ? order.pmAssetCodes.join('، ') : order.assetCode}</bdi>
     </p>
     <div className="pm-task-facts">
      <span><Icon name="plans" size={16}/>{dateFa(order.pmWindow?.startDate)} تا {dateFa(order.pmWindow?.endDate || order.dueDate)}</span>
      <span><Icon name="users" size={16}/>{person ? 'مجری · ' + person : 'بدون مجری'}</span>
     </div>
     {late && <p className="pm-management-late-hint">{order.assigneeId ? 'مهلت ثبت نتیجه گذشته است.' : 'مهلت تخصیص مجری گذشته است.'}
      {order.pmOverdueDays!==undefined && order.pmOverdueDays>0 && ' · '+num(order.pmOverdueDays,0)+' روز تأخیر'}</p>}
     {order.pmLateExecution && <p className="pm-management-late-hint">انجام کار پس از مهلت ثبت شده است.</p>}
     {context.user.role==='supervisor'&&order.status==='supervisor'&&order.pmApprovalReviewerId===context.user.id&&order.pmEffectiveSupervisorId!==context.user.id&&
       <p className="pm-section-note">جانشین تأیید این گزارش هستید. فقط نمره‌گذاری و تأیید مجاز است.</p>}
    </div>
    <div className="button-row">
     {canAssign && <button className="button primary small" disabled={openingAssignment===order.id} aria-busy={openingAssignment===order.id} onClick={()=>void assign(order)}>{order.assigneeId?'تغییر مجری':'تخصیص مجری'}</button>}
     <button className="button secondary small" onClick={()=>setDetail(order.id)}>برگه و سابقه</button>
     {mayTransferPmResponsibility(context.user.role) && order.status==='draft' && order.pmCanTransferResponsibility && <button className="button secondary small" onClick={()=>setResponsibility({id:order.id,approvalOnly:false})}>اصلاح مسئول برگه</button>}
     {context.user.role==='head'&&order.status==='supervisor'&&order.pmCanDelegateApproval===true&&
       <button type="button" className="button secondary small" onClick={()=>setResponsibility({id:order.id,approvalOnly:true})}>تعیین جانشین تأیید</button>}
    </div>
   </article>;
  })}
  {!tasks.loading&&!tasks.error&&!tasks.data.total&&<p className="muted">{overdue?'برگهٔ عقب‌افتاده‌ای در حوزهٔ شما نیست.':view==='current'?'در مهلت جاری برگه‌ای برای انجام ندارید.':view==='pending'?'برگه‌ای در انتظار تخصیص یا انجام نیست. برای دیدن برگه‌های ارسال‌شده و سوابق، وضعیت فهرست را تغییر دهید.':'در این وضعیت برگه‌ای وجود ندارد.'}</p>}<PageControls page={page} total={tasks.data.total} change={setPage} busy={tasks.loading}/>
  {responsibility&&<PmResponsibility {...responsibility} context={context} close={()=>setResponsibility(null)} saved={tasks.reload}/>}
  {assignment&&<Assignment key={assignment.id+':'+assignment.version} order={assignment} context={context} close={()=>setAssignment(null)} saved={tasks.reload}/>} {detail&&!full&&<OrderDetail id={detail} context={context} close={close} changed={tasks.reload} edit={setFull}/>} {full&&<Modal title="ثبت اجرای برگه اصلی" wide locked={editorBusy} close={()=>setFull(null)}><PmExecution order={full} onBusy={setEditorBusy} context={context} saved={tasks.reload} reset={()=>{setFull(null);setDetail('');}}/></Modal>}</section>;
}
function Assignment({order,context,close,saved}:{order:WorkOrder;context:PageProps;close:()=>void;saved:()=>void}){
 const [person,setPerson]=useState(order.assigneeId||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Modal title="تخصیص برگه به یک تکنسین" close={close} locked={busy}><form onSubmit={async e=>{e.preventDefault();if(busy||!person)return;setBusy(true);setError('');try{await post('/pm/tasks/'+order.id+'/assign',{version:order.version,assigneeId:person});saved();context.notify('برگه به یک مجری تخصیص یافت.');close();}catch(e){setError(errorText(e));}finally{setBusy(false);}}}><div className="modal-body"><p>{order.title} · تخصص برگه: {order.pmSpecialty}</p><p className="pm-section-note">واحد انجام‌دهنده: {context.user.specialty}</p><ErrorBox text={error}/><Field label="تکنسین مسئول *"><CatalogSelect kind="people" value={person} onChange={setPerson} filters={{role:'technician',specialty:context.user.specialty,active:'true'}} placeholder="انتخاب تکنسین از واحد مسئول انجام"/></Field></div><div className="modal-footer"><button type="button" className="button ghost" disabled={busy} onClick={close}>بستن</button><button className="button primary" disabled={busy||!person}>ثبت تخصیص</button></div></form></Modal>;
}
export function PmExecution({order,context,saved,reset,onBusy}:{order:WorkOrder;context:PageProps;saved:()=>void;reset:()=>void;onBusy?:(busy:boolean)=>void}){
 const [current,setCurrent]=useState(order),[results,setResults]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(order.pmResults||{}).map(([key,value])=>[key,String(value??'')]))),[date,setDate]=useState((order.durationMinutes||Object.keys(order.pmResults||{}).length||order.description||order.startTime?order.workDate:todayIso()).slice(0,10)),[start,setStart]=useState(order.startTime?.slice(0,5)||''),[end,setEnd]=useState(order.endTime?.slice(0,5)||''),[description,setDescription]=useState(order.description||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const minutes=duration(start,end), editable=current.canEdit===true&&order.assigneeId===context.user.id&&context.user.role==='technician';
 const resultCells=order.pmSheet?.tables.flatMap(table=>table.rows.flatMap(row=>row.cells)).filter(cell=>cell.editable)||[],filledResults=resultCells.filter(cell=>(results[cell.id]||'').trim()).length;
 const returnedReason=order.status==='returned'?[...(order.approvals||[])].reverse().find(approval=>approval.decision==='return'&&approval.reason):undefined;
 async function save(submit:boolean){
  if(busy||!editable)return;setError('');
  if(!order.pmSheet){setError('قالب این برگه دریافت نشده است؛ برگه را ببندید و دوباره باز کنید.');return;}
  if(submit&&filledResults!==resultCells.length){setError('نتیجهٔ همهٔ خانه‌های بازدید را کامل کنید؛ '+num(resultCells.length-filledResults,0)+' خانه باقی مانده است.');return;}
  if(submit&&(!start||!end||!minutes)){setError('زمان شروع و پایان واقعی کار را وارد کنید؛ مدت کار باید بیشتر از صفر باشد.');return;}
  if(submit&&description.trim().length<3){setError('شرح کوتاهی از کاری که انجام داده‌اید بنویسید.');return;}
  if(submit&&(date<(order.pmWindow?.startDate||date)||date>todayIso())){setError('تاریخ انجام باید از شروع مهلت این برگه تا امروز باشد.');return;}
  setBusy(true);onBusy?.(true);
  try{
   const next=await put<WorkOrder>('/orders/'+order.id,{version:current.version,type:'PM',assetId:order.assetId,title:order.title,description,workDate:date,dueDate:order.dueDate,assigneeId:order.assigneeId,startTime:start,endTime:end,participants:minutes>0?[{personId:order.assigneeId,minutes}]:[],parts:order.parts,checklist:[],pmResults:results,downtimeMinutes:order.downtimeMinutes,productionStopped:order.productionStopped,note:order.note,noteType:order.noteType,component:order.component});setCurrent(next);saved();
   if(submit){
    try{await post('/orders/'+order.id+'/submit',{version:next.version});}
    catch(submitError){
     // A lost response must not invite a second submission of an already sent sheet.
     try{const actual=await api<WorkOrder>('/orders/'+order.id);setCurrent(actual);if(!['draft','returned'].includes(actual.status)){saved();context.notify('برگه برای تأیید ارسال شده است.');reset();return;}}catch{/* Keep the saved version and entered results for a safe retry. */}
     throw submitError;
    }
    saved();context.notify('برگه برای تأیید سرپرست ارسال شد.');reset();
   }else context.notify('پیش‌نویس برگه ذخیره شد.');
  }catch(e){setError(errorText(e));}finally{setBusy(false);onBusy?.(false);}
 }
 const execution = useRef<HTMLDivElement>(null);
 function focusNext() {
  const inputs = execution.current?.querySelectorAll<HTMLTextAreaElement>('.pm-result-input');
  const next = inputs && Array.from(inputs).find(input => !input.value.trim());
  next?.focus({preventScroll:true});
  next?.scrollIntoView({block:'center', inline:'nearest'});
 }
 const late = pmIsOverdue(order);
 const equipment = order.pmAssetCodes?.length ? order.pmAssetCodes.join('، ') : order.assetCode;
 return <div ref={execution} className="registration-card pm-detail pm-execution">
  <header className="pm-execution-header">
   <div className="pm-identity">
    <span className="pm-header-icon"><Icon name="orders" size={27}/></span>
    <div><h2>{order.title}</h2>
     <p>{[order.hall,order.pmSpecialty].filter(Boolean).join('  ·  ')}{equipment && <>  ·  <bdi>{equipment}</bdi></>}</p>
    </div>
   </div>
   <button type="button" className="pm-back" disabled={busy} onClick={reset}>بازگشت به فهرست<Icon name="arrow" size={16}/></button>
   <div className="pm-period"><div className="pm-window"><span><Icon name="plans" size={17}/>مهلت انجام</span>
    <b>{dateFa(order.pmWindow?.startDate)} تا {dateFa(order.pmWindow?.endDate || order.dueDate)}</b></div>
    <span className="pm-execution-status"><Badge status={current.status}/>{late ? 'مهلت گذشته' : pmStates[current.pmExecutionState||'']}</span>
   </div>
  </header>
  {returnedReason && <div className="pm-message warning"><b>علت برگشت · {returnedReason.actorName}</b><p>{returnedReason.reason}</p></div>}
  {resultCells.length > 0 && <div className="pm-progress">
   <div className="pm-progress-summary">
    <strong>نتایج بازدید</strong>
    <span aria-live="polite">{num(filledResults,0)} از {num(resultCells.length,0)} مورد</span>
    <progress aria-label="تعداد نتایج تکمیل‌شده" value={filledResults} max={resultCells.length}/>
   </div>
   {filledResults === resultCells.length ? <span className="pm-check-done"><Icon name="check" size={17}/>نتایج کامل است</span>
    : editable && <button type="button" className="pm-next" onClick={focusNext} disabled={busy}>اولین مورد خالی<Icon name="arrow" size={15}/></button>}
  </div>}
  <ErrorBox text={error}/>
  <fieldset disabled={busy||!editable}>
   {order.pmSheet ? <PmSheetView sheet={order.pmSheet} results={results} onResults={editable?setResults:undefined}/> : <ErrorBox text="قالب برگه دریافت نشده است؛ برگه را ببندید و دوباره باز کنید."/>}
   <div className="pm-execution-time">
    <h3><Icon name="clock" size={19}/>گزارش اجرا</h3>
    <div className="form-grid pm-execution-row">
     <Field label="انجام‌دهنده"><input value={order.participants[0]?.personName||order.assigneeName||context.user.name} readOnly/></Field>
     <Field label="تاریخ انجام"><JalaliDate value={date} onChange={setDate}/></Field>
     <Field label="شروع"><Time24 label="ساعت شروع" value={start} disabled={busy||!editable} onChange={setStart}/></Field>
     <Field label="پایان"><Time24 label="ساعت پایان" value={end} disabled={busy||!editable} onChange={setEnd}/></Field>
     <Field label="مدت کار"><input value={num(minutes,0)+' دقیقه'} readOnly/></Field>
    </div>
    {start&&end&&end<start&&<p className="registration-hint">پایان کار در روز بعد محاسبه می‌شود.</p>}
    <Field label="شرح کار *"><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} placeholder="شرح فعالیت"/></Field>
   </div>
  </fieldset>
  <div className="pm-execution-footer">
   <button className="button primary" disabled={busy||!editable||!order.pmSheet} onClick={()=>void save(true)}><Icon name="check" size={18}/>{busy?'در حال ذخیره…':'ثبت و ارسال'}</button>
   <button className="button secondary" disabled={busy||!editable||!order.pmSheet} onClick={()=>void save(false)}>ذخیره پیش‌نویس</button>
   <button className="button ghost" disabled={busy} onClick={reset}>بستن برگه</button>
  </div>
 </div>;
}
export function PmOrderSheet({order}:{order:WorkOrder}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!order.pmSheet)return null;
 const originalPath=order.pmSheet.source?.path;
 return <div className="pm-detail"><h3>قالب برگهٔ صادرشده · نسخه {num(order.pmSheet.version,0)}</h3><p>{pmStates[order.pmExecutionState||'']}</p><PmSheetView sheet={order.pmSheet} results={order.pmResults||{}}/><ErrorBox text={error}/>{originalPath&&<button className="button ghost small" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await download('/pm/tasks/'+order.id+'/original',originalPath.split(/[\\/]/).pop()||'PM-original');}catch(e){setError(errorText(e));}finally{setBusy(false);}}}>دریافت فایل اصلی برگه</button>}</div>;
}
