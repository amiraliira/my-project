import { useState } from 'react';
import { ApiError, post } from './api';
import { CatalogSelect } from './Catalog';
import PmSupervisorSelect, { pmSupervisorLabel } from './PmSupervisorSelect';
import type { PageProps } from './Orders';
import type { User, WorkOrder } from './types';
import { ErrorBox, Field, Loading, Modal, dateFa, errorText, useResource } from './ui';

interface ResponsibilityTransfer {
 id:string; fromSupervisorId:string; fromSupervisorName:string; toSupervisorId:string; toSupervisorName:string;
 actorName:string; reason:string; createdAt:string; orderVersion:number;
}
export interface PmResponsibilityPreview {
 orderId:string; version:number; number:string; title:string; specialty:string;
 originalSupervisorId:string; originalSupervisorName:string; supervisorId:string; supervisorName:string;
 approvalOnly?:boolean; approvalSpecialty?:string|null; assigneeId?:string|null;
 eligible:boolean; blockedReason?:string|null; history:ResponsibilityTransfer[];
}
export const mayTransferPmResponsibility = (role:string) => role==='head'||role==='manager';
type ProposedSupervisor = Pick<User,'id'|'name'|'code'|'specialty'>;

export default function PmResponsibility({id,context,close,saved,proposedSupervisor,reviewedSupervisorId,approvalOnly=false}:{id:string;context:PageProps;close:()=>void;saved:()=>void;proposedSupervisor?:ProposedSupervisor;reviewedSupervisorId?:string;approvalOnly?:boolean}) {
 const resource=useResource<PmResponsibilityPreview|null>('/pm/tasks/'+encodeURIComponent(id)+'/responsibility',null,0,mayTransferPmResponsibility(context.user.role));
 const [busy,setBusy]=useState(false);
 if(!mayTransferPmResponsibility(context.user.role))return null;
 const supervisorChanged=resource.data&&((reviewedSupervisorId&&resource.data.supervisorId!==reviewedSupervisorId)||approvalOnly!==!!resource.data.approvalOnly);
 return <Modal title={approvalOnly?'تعیین جانشین تأیید':'اصلاح مسئول برگهٔ صادرشده'} close={close} locked={busy}>
  <ErrorBox text={resource.error} retry={resource.reload}/>
  {resource.loading?<div className="modal-body"><Loading/></div>:
   supervisorChanged?<><div className="modal-body"><ErrorBox text="وضعیت یا مسئول برگه تغییر کرده است. فهرست را تازه و دوباره بررسی کنید."/></div><div className="modal-footer"><button className="button ghost" onClick={close}>بستن</button></div></>:
    resource.data?<ResponsibilityEditor key={resource.data.version} detail={resource.data} context={context} close={close} saved={saved} reload={resource.reload} onBusy={setBusy} proposedSupervisor={proposedSupervisor}/>:
     <div className="modal-footer"><button className="button ghost" onClick={close}>بستن</button></div>}
 </Modal>;
}

export function ResponsibilityEditor({detail,context,close,saved,reload,onBusy,proposedSupervisor}:{detail:PmResponsibilityPreview;context:PageProps;close:()=>void;saved:()=>void;reload:()=>void;onBusy:(busy:boolean)=>void;proposedSupervisor?:ProposedSupervisor}) {
 const [supervisor,setSupervisor]=useState(proposedSupervisor?.id||''),[supervisorLabel,setSupervisorLabel]=useState(proposedSupervisor?pmSupervisorLabel(proposedSupervisor):''),[reason,setReason]=useState(''),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
 const approvalOnly=detail.approvalOnly===true;
 const allowed=detail.eligible&&(approvalOnly
  ? context.user.role==='head'&&!!detail.approvalSpecialty&&!proposedSupervisor
  : mayTransferPmResponsibility(context.user.role));
 const ready=allowed&&!!supervisor&&!!supervisorLabel&&supervisor!==detail.supervisorId&&
  (!approvalOnly||supervisor!==detail.assigneeId)&&reason.trim().length>=3;
 function choose(value:string){setSupervisor(value);setSupervisorLabel('');setReview(false);}
 async function save(){
  if(!ready||!review||busy||conflict)return;
  setBusy(true);onBusy(true);setError('');
  try{
   await post<WorkOrder>('/pm/tasks/'+encodeURIComponent(detail.orderId)+'/responsibility',{
    version:detail.version,supervisorId:supervisor,reason:reason.trim(),...(approvalOnly?{approvalOnly:true}:{})
   });
   saved();context.notify(approvalOnly?'گزارش برای تأیید به کارتابل جانشین فرستاده شد.':'مسئول برگه اصلاح شد و برگه به کارتابل سرپرست انتخاب‌شده منتقل شد.');close();
  }catch(e){setError(errorText(e));setConflict(e instanceof ApiError&&e.status===409);}
  finally{setBusy(false);onBusy(false);}
 }
 return <form onSubmit={event=>{event.preventDefault();void save();}}>
  <div className="modal-body pm-detail"><h3>{detail.title}</h3><p>{detail.specialty}</p>
   <p>سرپرست مسئول فعلی: <b>{detail.supervisorName}</b></p><p className="pm-section-note">سرپرست هنگام صدور: {detail.originalSupervisorName}</p>
   <ErrorBox text={error}/>{conflict&&<div className="pm-conflict">وضعیت این برگه تغییر کرده است. آخرین وضعیت را دریافت و انتقال را دوباره بررسی کنید.<button type="button" className="button ghost small" disabled={busy} onClick={()=>{setConflict(false);setReview(false);reload();}}>دریافت آخرین وضعیت</button></div>}
   {!allowed?<p className="pm-message warning">{detail.blockedReason||(approvalOnly?'تعیین جانشین تأیید برای این برگه مجاز نیست.':'فقط برگهٔ پیش‌نویسی که ثبت اجرای آن شروع نشده است قابل انتقال است.')}</p>:<fieldset disabled={busy||conflict}>
    {approvalOnly?<Field label="جانشین تأیید *">
      <CatalogSelect kind="people" value={supervisor} placeholder="انتخاب سرپرست از واحد مجری"
       filters={{active:'true',role:'supervisor',specialty:detail.approvalSpecialty!,excludeId:detail.assigneeId||''}}
       onChange={choose} onSelected={item=>setSupervisorLabel('role' in item&&item.role==='supervisor'&&item.specialty===detail.approvalSpecialty&&item.active!==false?pmSupervisorLabel(item):'')}/>
     </Field>:proposedSupervisor?<p>سرپرست جدید مسئول انجام: <strong>{supervisorLabel}</strong></p>:
     <PmSupervisorSelect label="سرپرست جدید مسئول انجام *" value={supervisor} onChange={choose} onSelected={item=>setSupervisorLabel(pmSupervisorLabel(item))}/>}
    {supervisor===detail.supervisorId&&<p className="pm-message warning">سرپرست جدید باید با مسئول فعلی متفاوت باشد.</p>}
    {approvalOnly&&supervisor&&supervisor===detail.assigneeId&&<p className="pm-message warning">مجری نمی‌تواند گزارش خودش را تأیید کند.</p>}
    <Field label={approvalOnly?'علت تعیین جانشین *':'علت اصلاح مسئول *'}><textarea rows={3} maxLength={2000} value={reason} onChange={event=>{setReason(event.target.value);setReview(false);}} placeholder="علت ارجاع را بنویسید"/></Field>
    {approvalOnly?<p className="pm-section-note">جانشین از واحد {detail.approvalSpecialty} فقط می‌تواند همین گزارش را نمره‌گذاری و تأیید کند. مجری، مسئول اجرا و گزارش ثبت‌شده تغییر نمی‌کنند.</p>:
     <p className="pm-section-note">پس از انتقال، تخصیص قبلی مجری پاک می‌شود و سرپرست جدید مجری را از واحد خود تعیین می‌کند. تخصص برگه، مسئول هنگام صدور و سابقهٔ این اصلاح حفظ می‌شوند. برای تعیین مسئول نوبت‌های بعدی، برنامهٔ بازدید را جداگانه اصلاح کنید.</p>}
    {review&&<div className="pm-review"><h4>{approvalOnly?'بررسی جانشین تأیید':'انتقال آمادهٔ ثبت'}</h4><p>از: {detail.supervisorName}</p><p>به: {supervisorLabel}</p><p>علت: {reason.trim()}</p>{!approvalOnly&&<p>این برگه از کارتابل مسئول فعلی خارج و وارد کارتابل سرپرست جدید می‌شود.</p>}</div>}
   </fieldset>}
   <details className="pm-source-details"><summary>سابقهٔ اصلاح مسئول</summary>{detail.history.length?detail.history.map(transfer=><article className="pm-revisions" key={transfer.id}><p>{transfer.fromSupervisorName} ← {transfer.toSupervisorName}</p><p>{transfer.reason}</p><small>{transfer.actorName} · {dateFa(transfer.createdAt,true)}</small></article>):<p className="pm-section-note">مسئول این برگه از زمان صدور تغییر نکرده است.</p>}</details>
  </div><div className="modal-footer"><button type="button" className="button ghost" disabled={busy} onClick={close}>بستن</button>{allowed&&<>
   <button type="button" className="button secondary" disabled={busy||conflict||!ready} onClick={()=>setReview(true)}>{approvalOnly?'بررسی جانشین':'بررسی انتقال'}</button>
   <button className="button primary" disabled={busy||conflict||!ready||!review}>{busy?'در حال ثبت…':approvalOnly?'ثبت جانشین تأیید':'ثبت انتقال مسئول'}</button></>}</div>
 </form>;
}
