import {useRef,useState} from 'react';
import {post} from './api';
import PlanResponsibility from './PmPlanResponsibility';
import {recurrenceLabel} from './pmSchedule';
import type {PmRecurrence} from './pmSchedule';
import {JalaliDate} from './JalaliDate';
import type {PageProps} from './Orders';
import type {Role} from './types';
import {ErrorBox,Field,Icon,Loading,Modal,SearchInput,dateFa,errorText,num,requestId,todayIso,useResource} from './ui';

interface SetupItem {
 needsSupervisorTransfer?:boolean;
 supervisorId?:string|null;
 previousSupervisorName?:string;
 previousSupervisorCode?:string;
 mappingConfirmed:boolean;planId:string;templateId:string;version:number;title:string;hall:string;specialty:string;period:string;recurrence?:PmRecurrence;periodInfo?:{intervalDays?:number};missingMemberCodes?:string[];ready:boolean;active:boolean;supervisorName:string;slots:{month:number;week:number}[];blockedReasons:string[];dueThisWeek:number;openVisitStarts?:string[];startDate?:string;}
export interface SetupInfo {today:string;currentWeekStart:string;defaultStartDate:string;workerEnabled:boolean;summary:{supervisorBlocked?:number;total:number;active:number;ready:number;readyDueThisWeek:number;needsReview:number;issued:number;};items:SetupItem[];}
interface BannerProps {
 refresh:number;
 open:(review?:boolean)=>void;
 role:Role;
}

export function PmSetupBanner(props:BannerProps) {
 // Supervisors may propose a form but cannot read the plant-wide setup summary.
 if(!['head','manager','planner','admin'].includes(props.role))return null;
 return <SetupSummary {...props}/>;
}

function SetupSummary({refresh,open,role}:BannerProps) {
 const canActivate=role==='head';
 const resource=useResource<Omit<SetupInfo,'items'>|null>('/pm/setup?summary=true',null);
 // Component is remounted with a new key after every saved lifecycle/schedule.
 const d=resource.data;
 return <section className="pm-setup-banner" aria-label="وضعیت زمان‌بندی PM" data-refresh={refresh}>
  <div className="pm-setup-overview">
   <h3><Icon name="plans" size={22}/>وضعیت برنامه‌های بازدید</h3>
   <ErrorBox text={resource.error} retry={resource.reload}/>
   {!d && resource.loading && <p>در حال بررسی برنامه‌ها…</p>}
   {d && <dl className="pm-setup-counts">
    <div><dt>فعال</dt><dd>{num(d.summary.active,0)}</dd></div>
    <div><dt>برگهٔ صادرشده</dt><dd>{num(d.summary.issued,0)}</dd></div>
    <div><dt>آمادهٔ راه‌اندازی</dt><dd>{num(d.summary.ready,0)}</dd></div>
    <div className={d.summary.needsReview ? 'attention' : ''}><dt>نیازمند تنظیم</dt><dd>{num(d.summary.needsReview,0)}</dd></div>
    <div><dt>آمادهٔ این هفته</dt><dd>{num(d.summary.readyDueThisWeek,0)}</dd></div>
   </dl>}
   <button className="button primary" onClick={()=>open()} disabled={resource.loading}>
    {canActivate?'راه‌اندازی برنامه‌ها':'وضعیت برنامه‌ها'}<Icon name="arrow" size={16}/>
   </button>
  </div>
  {d && !d.summary.active && <p>برای شروع، رئیس فنی باید تاریخ شروع را تعیین و برنامه‌ها را فعال کند.</p>}
  {!!d?.summary.supervisorBlocked && <div className="pm-message warning" role="status">
   <Icon name="warning" size={20}/>
   <p>{num(d.summary.supervisorBlocked,0)} برنامهٔ فعال سرپرست معتبر ندارد. صدور نوبت‌های این برنامه‌ها متوقف است.</p>
   <button type="button" className="button secondary small" onClick={()=>open(true)}>
    {canActivate?'اصلاح مسئول برنامه‌ها':'مشاهدهٔ برنامه‌ها'}
   </button>
  </div>}
  {d&&!d.workerEnabled&&<p className="pm-message warning">صدور خودکار در تنظیمات سرور خاموش است. اجرای دستی فقط نوبت‌های فعلی را صادر می‌کند.</p>}
 </section>;
}
export function PmSetup({context,close,saved,openPlan,showNeedsReview=false,savedPlanId}:{context:PageProps;close:()=>void;saved:()=>void;openPlan:(id:string)=>void;showNeedsReview?:boolean;savedPlanId?:string}) {
 const resource=useResource<SetupInfo|null>('/pm/setup',null),[selected,setSelected]=useState<Set<string>|null>(null),[startDate,setStartDate]=useState(todayIso()),[activationConfirmed,setActivationConfirmed]=useState(false),[q,setQ]=useState(''),[visible,setVisible]=useState(50),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const[result,setResult]=useState<{activated:number;alreadyApplied:number;generated:number;issueFromDate:string;items:{id:string;status:string;error?:string}[]}|null>(null),key=useRef(requestId());
 const data=resource.data,ready=data?.items.filter(x=>x.ready&&!x.active)||[],checked=selected||new Set(ready.filter(x=>x.planId===savedPlanId).map(x=>x.planId)),filtered=ready.filter(x=>[x.title,x.hall,x.specialty,x.supervisorName].join(' ').includes(q)),chosen=ready.filter(x=>checked.has(x.planId));
 const excludedStarts=chosen.flatMap(item=>item.openVisitStarts||[]).filter(iso=>iso<startDate).sort();
 const canEdit=context.user.role==='head';
 const [needsReviewOpen,setNeedsReviewOpen]=useState(showNeedsReview);
 const savedItem=data?.items.find(item=>item.planId===savedPlanId);
 const saveStatus=savedItem
  ? `تنظیمات «${savedItem.title}» ذخیره شد. ${!savedItem.ready?'این برگه هنوز نیازمند تنظیم است.':savedItem.active?'برنامه فعال است.':'برگه آمادهٔ راه‌اندازی است.'}`
  : data?'تغییرات ذخیره شد. این برگه در فهرست فعلی راه‌اندازی نیست.':'تغییرات ذخیره شد. وضعیت برگه پس از دریافت فهرست مشخص می‌شود.';
 const [transfer,setTransfer]=useState<SetupItem|null>(null);
 if(transfer&&canEdit) {
  return <PlanResponsibility item={{
    id:transfer.planId,title:transfer.title,hall:transfer.hall,specialty:transfer.specialty,
    version:transfer.version,supervisorId:transfer.supervisorId,supervisorName:transfer.previousSupervisorName,
    supervisorCode:transfer.previousSupervisorCode,
   }} close={()=>setTransfer(null)} refresh={()=>{saved();resource.reload();}} saved={()=>{
    setTransfer(null);
    setActivationConfirmed(false);
    setResult(null);
    setError('');
    saved();
    resource.reload();
    context.notify('مسئول برنامه تغییر کرد. نوبت‌های قبلاً صادرشده تغییری نکردند.');
   }}/>;
 }
 const reviewSection=data&&<details className="pm-source-details pm-setup-blocked" open={needsReviewOpen} onToggle={event=>setNeedsReviewOpen(event.currentTarget.open)}>
  <summary>{num(data.summary.needsReview,0)} برگه نیازمند تنظیم جداگانه</summary>
  {data.items.filter(item=>!item.ready)
    .sort((a,b)=>Number(!!b.needsSupervisorTransfer)-Number(!!a.needsSupervisorTransfer))
    .map(item=><div key={item.planId} className="pm-retired-row">
   <div><strong>{item.title}</strong><small>{item.hall} · {item.specialty} · {item.period}</small><p>{item.blockedReasons.join(' ')}</p>
   {!!item.periodInfo?.intervalDays&&<small>برای فاصلهٔ دقیق، دورهٔ «هر {num(item.periodInfo.intervalDays,0)} روز» را انتخاب کنید.</small>}
   {!!item.missingMemberCodes?.length&&!item.mappingConfirmed&&<small>کدهای نیازمند بررسی در شناسنامه <bdi dir="ltr">{item.missingMemberCodes.join('، ')}</bdi></small>}</div>
   {item.needsSupervisorTransfer?
    canEdit?<button type="button" className="button secondary small" disabled={busy||resource.refreshing}
      onClick={()=>setTransfer(item)}>اصلاح مسئول برنامه</button>:<small>نیازمند تعیین سرپرست توسط رئیس</small>:
    <button className="button secondary small" disabled={busy} onClick={()=>openPlan(item.planId)}>تنظیم این برگه</button>}
  </div>)}
  {!data.summary.needsReview&&<p className="pm-section-note">هیچ برگه‌ای نیازمند تنظیم نیست.</p>}
 </details>;
 const dirty=()=>{key.current=requestId();setResult(null);setError('');setActivationConfirmed(false);};
 const activate=async()=>{if(busy||!canEdit||!chosen.length||!activationConfirmed)return;setBusy(true);setError('');try{const r=await post<NonNullable<typeof result>>('/pm/setup/activate',{requestKey:key.current,plans:chosen.map(p=>({id:p.planId,version:p.version})),startDate,includePast:true,reason:'راه‌اندازی برنامه‌های بررسی‌شده از صفحهٔ برنامهٔ PM'});setResult(r);saved();
  const failed=r.items.filter(x=>x.status==='failed');
  setSelected(new Set(failed.map(x=>x.id)));
  setActivationConfirmed(false);
  key.current=requestId();
  resource.reload();
  if(!failed.length){context.notify(`${num(r.activated+r.alreadyApplied,0)} برنامه راه‌اندازی شد؛ ${num(r.generated,0)} برگه صادر شد.`);}}catch(e){setError(errorText(e));}finally{setBusy(false);}};
 return <Modal title="راه‌اندازی برنامهٔ بازدید" close={close} wide locked={busy}><div className="modal-body"><ErrorBox text={resource.error} retry={resource.reload}/><ErrorBox text={error}/>{savedPlanId&&<p className="pm-section-note" role="status">{saveStatus}{savedItem&&!savedItem.ready&&savedItem.blockedReasons.length>0&&<> {savedItem.blockedReasons.join(' ')}</>}</p>}{resource.loading?<Loading/>:data&&<>
  {showNeedsReview&&reviewSection}
  <p className="pm-section-note">این فهرست فقط برگه‌هایی را پیشنهاد می‌کند که تطبیق دستگاه، موعد و سرپرستشان مشخص است. انتخاب را بررسی کنید؛ پس از فعال‌سازی، برگه‌های سررسید در کارتابل سرپرست قرار می‌گیرند.</p><div className="pm-setup-options"><Field label="شروع برنامه — شمسی"><JalaliDate value={startDate} onChange={v=>{setStartDate(v);dirty();}} disabled={busy||!canEdit}/></Field><Field label="اولین صدور"><div className="pm-single-assignee">از شروع برنامه، شامل تمام برگه‌های عقب‌افتاده</div></Field></div><p className="pm-section-note">فقط برنامه‌های انتخابی فعال می‌شوند. صدور از تاریخ شروع گروه یا تاریخ اختصاصی برگه، هرکدام دیرتر باشد، آغاز می‌شود. فاصلهٔ روزانه از مبنای هر برگه محاسبه می‌شود. برگهٔ انجام‌نشده پس از پایان مهلت، با هشدار تأخیر در کارتابل می‌ماند؛ موعد نوبت بعد تغییر نمی‌کند.</p>
  {!!excludedStarts.length&&<div className="pm-message warning" role="status">
   <p>{num(excludedStarts.length,0)} نوبت در مهلت انجام، قبل از تاریخ شروع انتخابی است و صادر نمی‌شود.</p>
   <button type="button" className="button secondary small" disabled={busy||!canEdit} onClick={()=>{setStartDate(excludedStarts[0]);dirty();}}>شروع از {dateFa(excludedStarts[0])}</button>
   <small>با تغییر تاریخ، همهٔ نوبت‌های سررسیدشدهٔ برنامه‌های انتخابی از این تاریخ صادر می‌شوند.</small>
  </div>}
  <SearchInput value={q} onChange={v=>{setQ(v);setVisible(50);}} placeholder="سالن، نام برگه یا سرپرست…"/><div className="pm-setup-all"><label className="checkbox"><input type="checkbox" disabled={busy||!canEdit||!filtered.length} checked={!!filtered.length&&filtered.slice(0,250).every(x=>checked.has(x.planId))} onChange={e=>{setSelected(e.target.checked?new Set(filtered.slice(0,250).map(x=>x.planId)):new Set());dirty();}}/><span>انتخاب همهٔ برنامه‌های نمایش‌داده‌شده</span></label><span>{num(chosen.length,0)} برنامه انتخاب شده</span></div><label className="checkbox"><input type="checkbox" checked={activationConfirmed} disabled={busy||!canEdit||!chosen.length} onChange={e=>setActivationConfirmed(e.target.checked)}/><span>تاریخ شروع و برنامه‌های انتخاب‌شده را بررسی کردم؛ برگه‌های سررسیدشده از این تاریخ صادر شوند.</span></label><div className="pm-setup-list">{filtered.slice(0,visible).map(item=><label className="pm-setup-item" key={item.planId}><input type="checkbox" checked={checked.has(item.planId)} disabled={busy||!canEdit||!checked.has(item.planId)&&checked.size>=250} onChange={e=>{const next=new Set(checked);if(e.target.checked)next.add(item.planId);else next.delete(item.planId);setSelected(next);dirty();}}/><span><strong>{item.title}</strong><small>{item.hall} · {item.specialty} · {item.period}</small><small>سرپرست: {item.supervisorName} · {item.recurrence?.mode==='source-period'?recurrenceLabel(item.recurrence):item.recurrence?.overrides?.length?'تقویم با اصلاحات سالانه':num(item.slots.length,0)+' نوبت سالانه'}{item.openVisitStarts?.map(iso=><span key={iso}> · {dateFa(iso)} {iso<startDate?'(پیش از شروع گروه)':'(در مهلت انجام)'}</span>)}{item.startDate&&item.startDate>startDate?' · شروع برگه '+dateFa(item.startDate):''}</small></span></label>)}</div>{filtered.length>visible&&<button className="button ghost small" onClick={()=>setVisible(n=>n+50)}>نمایش برنامه‌های بیشتر</button>}{!ready.length&&<p className="pm-section-note">برنامهٔ آمادهٔ غیرفعالی وجود ندارد. برگه‌های نیازمند تنظیم را بررسی کنید.</p>}{result&&<div className="pm-setup-result" role="status"><b>{num(result.activated,0)} برنامه فعال شد · {num(result.generated,0)} برگه صادر شد</b><p>برگه‌ها در کارتابل سرپرست هر واحد قابل تخصیص هستند. تکنسین پس از تخصیص، برگه را در زبانهٔ PM می‌بیند.</p>{result.items.filter(x=>x.status==='failed').map(x=><p key={x.id}>{data.items.find(p=>p.planId===x.id)?.title}: {x.error}</p>)}</div>}
  {!showNeedsReview&&reviewSection}
 </>}</div><div className="modal-footer"><button className="button ghost" disabled={busy} onClick={close}>بستن</button>{canEdit&&<button className="button primary" disabled={busy||resource.loading||!chosen.length||!activationConfirmed} onClick={()=>void activate()}>{busy?'راه‌اندازی و صدور برگه‌ها…':`فعال‌سازی ${num(chosen.length,0)} برنامه`}</button>}</div></Modal>;
}
