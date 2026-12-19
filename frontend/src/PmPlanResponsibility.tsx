import {useState} from 'react';
import {ApiError,post} from './api';
import PmSupervisorSelect,{pmSupervisorLabel} from './PmSupervisorSelect';
import {ErrorBox,Field,Modal,errorText} from './ui';

interface Plan {
 id:string;
 title:string;
 hall:string;
 specialty:string;
 supervisorId?:string|null;
 supervisorName?:string;
 supervisorCode?:string;
 version?:number;
}

type Target = {id:string; name:string; code:string; specialty:string};

export default function PlanResponsibility({item,target,close,saved,refresh}: {
 item:Plan; target?:Target; close:()=>void; saved:()=>void; refresh:()=>void;
}) {
 const [reason,setReason]=useState(''), [busy,setBusy]=useState(false);
 const [error,setError]=useState(''), [stale,setStale]=useState(false);
 const [chosen,setChosen]=useState('');
 const targetId=target?.id||chosen;
 const invalid=!targetId||targetId===item.supervisorId||reason.trim().length<3;
 const save=async()=>{
  if(busy||stale||invalid)return;
  setBusy(true);setError('');
  try {
   await post('/pm/plans/'+encodeURIComponent(item.id)+'/responsibility',{
    version:item.version, previousSupervisorId:item.supervisorId??null, supervisorId:targetId, reason:reason.trim()
   });
   saved();
  } catch(cause) {
   setError(errorText(cause));
   setStale(cause instanceof ApiError&&cause.status===409);
  } finally {setBusy(false);}
 };
 return <Modal title="اصلاح مسئول نوبت‌های بعدی PM" close={close} locked={busy}>
  <form onSubmit={event=>{event.preventDefault();void save();}}>
   <div className="modal-body pm-detail">
    <h3>{item.title}</h3>
    <p>{[item.hall,item.specialty].filter(Boolean).join(' · ')}</p>
    <p>مسئول فعلی: <strong>{item.supervisorName||'بدون مسئول'}</strong>{item.supervisorCode&&<> · کد <bdi>{item.supervisorCode}</bdi></>}</p>
    {target?<p>سرپرست جدید: <strong>{pmSupervisorLabel(target)}</strong></p>:
     <PmSupervisorSelect label="سرپرست جدید *" value={chosen} onChange={setChosen} disabled={busy||stale}/>}
    <p className="pm-section-note">این انتخاب فقط در برگه‌هایی اعمال می‌شود که هنوز صادر نشده‌اند.</p>
    <ErrorBox text={error}/>
    <Field label="علت اصلاح مسئول *"><textarea required minLength={3} maxLength={2000} rows={3}
     value={reason} disabled={busy||stale} onChange={event=>setReason(event.target.value)}/></Field>
   </div>
   <div className="modal-footer">
    <button className="button ghost" type="button" disabled={busy} onClick={close}>بستن</button>
    {stale?<button className="button secondary" type="button" onClick={()=>{close();refresh();}}>بازبینی دوباره</button>:
     <button className="button primary" type="submit" disabled={busy||invalid}>{busy?'در حال ثبت…':'ثبت مسئول نوبت‌های بعدی'}</button>}
   </div>
  </form>
 </Modal>;
}
