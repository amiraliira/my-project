import {useRef, useState} from 'react';
import {currentSessionGeneration, post} from './api';
import {JalaliDate} from './JalaliDate';
import type {PageProps} from './Orders';
import {PmSheetView, type PmTemplate} from './PmLibrary';
import PmSupervisorSelect from './PmSupervisorSelect';
import {calendarTeam, pmMonths, weekNumber} from './pmSchedule';
import {dateFa, ErrorBox, errorText, Icon, Loading, Modal, num, SearchInput, useResource} from './ui';
import {issueRequest, matchesVisit, visitStatus, type Owner, type Status, type Visit, type Week} from './weeklyIssue';
import './pm-weekly-issue.css';

interface Props {
  context:PageProps;
  openPlan:(id:string)=>void;
  onIssued:()=>void;
  initialDate?:string;
  onDateChange?:(date:string)=>void;
}
const path = '/pm/weekly-issue';
const labels:Record<Status,string> = {
  ready:'آمادهٔ صدور', issued:'صادرشده', future:'موعد آینده', blocked:'نیازمند بررسی',
};
const ordinal = ['اول','دوم','سوم','چهارم'];
const title = (w:Week) => 'هفتهٔ '+ordinal[w.week-1]+' '+pmMonths[w.month-1]+' · هفتهٔ '+num(weekNumber(w.month,w.week),0)+' سال';
const teamName = (s:string) => s==='تاسیسات'?'تأسیسات':s||'بدون واحد';

export default function PmWeeklyIssue({context,initialDate,onDateChange,onIssued,openPlan}:Props) {
  const [date,setDate] = useState(initialDate||'');
  const [error,setError] = useState('');
  const allowed = context.user.role==='head';
  const report = useResource<Week|null>(path+(date?'?date='+encodeURIComponent(date):''),null,0,allowed);
  if (!allowed) return <div className="modal-body"><ErrorBox text="صدور هفتگی در اختیار رئیس فنی است."/></div>;
  const navigate = (next:string) => {
    setError('');
    if (next===date) report.reload();
    else setDate(next);
    onDateChange?.(next);
  };
  if (!report.data || report.refreshing || report.error) return <div className="modal-body">
    <ErrorBox text={report.error} retry={report.reload}/>
    {report.error && date && <button className="button secondary" onClick={()=>navigate('')}>بازگشت به هفتهٔ جاری</button>}
    {!report.error && <Loading/>}
  </div>;
  // Every new server snapshot starts with empty selections and no owner overrides.
  return <Review key={report.updatedAt} week={report.data} navigate={navigate} error={error}
    openPlan={openPlan} failed={message=>{setError(message);report.reload();}}
    done={message=>{setError('');context.notify(message);report.reload();onIssued();}}/>;
}

function Review({week,navigate,error,openPlan,failed,done}:{
  week:Week; navigate:(date:string)=>void; error:string; openPlan:Props['openPlan'];
  failed:(message:string)=>void; done:(message:string)=>void;
}) {
  const [query,setQuery] = useState('');
  const [unit,setUnit] = useState('');
  const [status,setStatus] = useState<Status|''>('');
  const [selected,setSelected] = useState(new Set<string>());
  const [owners,setOwners] = useState(new Map<string,Owner>());
  const [preview,setPreview] = useState<Visit|null>(null);
  const [confirm,setConfirm] = useState(false);
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const units = new Map<string,number>();
  const counts = {ready:0,issued:0,blocked:0,future:0};
  for (const row of week.items) {
    units.set(row.specialty,(units.get(row.specialty)||0)+1);
    counts[visitStatus(row,week)]++;
  }
  const visible = week.items.filter(row=>(!unit||row.specialty===unit)
    && (!status||visitStatus(row,week)===status) && matchesVisit(row,query,owners.get(row.planId)));
  const eligible = visible.filter(row=>visitStatus(row,week)==='ready');
  const chosen = week.items.filter(row=>selected.has(row.planId));
  const hidden = chosen.length-visible.filter(row=>selected.has(row.planId)).length;
  const payload = issueRequest(week,selected,owners);
  const past = week.today>week.endDate;
  const future = week.startDate>week.today;
  function select(rows:Visit[],value:boolean){
    const next = new Set(selected);
    for(const row of rows) {
      if(value) next.add(row.planId);
      else next.delete(row.planId);
    }
    setSelected(next);
  }
  async function submit(){
    if(!confirm || !payload || lock.current) return;
    lock.current=true;
    setBusy(true);
    const generation=currentSessionGeneration();
    let result:{generated:number; alreadyIssued:number};
    try {
      result=await post(path,payload);
    } catch (e) {
      if(generation===currentSessionGeneration()) failed(errorText(e)+' پیش از اقدام دوباره وضعیت صدور را بررسی کنید.');
      return;
    } finally {
      lock.current=false;
      setBusy(false);
      setConfirm(false);
    }
    if (generation===currentSessionGeneration()) done(num(result.generated,0)+' برگه صادر شد.'+
      (result.alreadyIssued?' '+num(result.alreadyIssued,0)+' برگه قبلاً صادر شده بود.':''));
  }
  return <>
    <div className="modal-body pm-weekly">
      <ErrorBox text={error}/>
      <div className="pw-nav">
        <div><h3><Icon name="plans" size={18}/>{title(week)}</h3>
          <span>شنبه {dateFa(week.startDate)} تا جمعه {dateFa(week.endDate)}</span></div>
        <div className="pw-date" role="group" aria-label="تاریخ شمسی">
          <JalaliDate value={week.date} onChange={navigate}/>
        </div>
        <div className="pw-controls">
          <button type="button" className="button small secondary" disabled={!week.previousDate} onClick={()=>navigate(week.previousDate)}>هفتهٔ قبل</button>
          <button type="button" className="button small secondary" onClick={()=>navigate('')}>هفتهٔ جاری</button>
          <button type="button" className="button small secondary" disabled={!week.nextDate} onClick={()=>navigate(week.nextDate)}>هفتهٔ بعد</button>
        </div>
      </div>
      {past && <p className="pw-note">بازهٔ این هفته گذشته است. تاریخ برنامه و مهلت اصلی برگه‌ها پس از صدور حفظ می‌شود.</p>}
      {future && <p className="pw-note">صدور از تاریخ درج‌شده روی هر برگه امکان‌پذیر است. نوبت‌های روزشمار ممکن است زودتر از شنبه سررسید شوند.</p>}
      <details className="pw-guide"><summary>مبنای هفته و تاریخ صدور</summary>
        در هر ماه چهار شنبهٔ نخست، شروع هفته‌های برنامه‌اند. تاریخ انتخابی، آخرین هفتهٔ شروع‌شده تا آن روز را نشان می‌دهد.
        برنامه‌های روزشمار تاریخ اختصاصی خود را دارند. فقط برگه‌های انتخابی پس از تأیید شما به کارتابل سرپرست می‌روند.
      </details>
      <div className="pw-stats" aria-label="فیلتر وضعیت">
        <button type="button" aria-pressed={!status} onClick={()=>setStatus('')}>همه<b>{num(week.items.length,0)}</b></button>
        {(Object.keys(counts) as Status[]).map(key=>
          <button type="button" key={key} aria-pressed={status===key} disabled={!counts[key]}
            onClick={()=>setStatus(status===key?'':key)}>{labels[key]}<b>{num(counts[key],0)}</b></button>)}
      </div>
      <div className="pw-filter">
        <SearchInput value={query} onChange={setQuery} placeholder="نام برگه، سالن یا سرپرست"/>
        {[...units].map(([key,count])=><button type="button" key={key} data-team={calendarTeam(key)}
          aria-pressed={unit===key} onClick={()=>setUnit(unit===key?'':key)}>{teamName(key)} <b>{num(count,0)}</b></button>)}
        {(unit||query||status)&&<button type="button" className="text-button" onClick={()=>{setUnit('');setQuery('');setStatus('');}}>حذف فیلترها</button>}
      </div>
      <div className="pw-table">
        <div className="pw-row pw-header">
          <label><input type="checkbox" disabled={!eligible.length} aria-label="انتخاب همهٔ برگه‌های قابل صدور در این فهرست"
            checked={!!eligible.length&&eligible.every(row=>selected.has(row.planId))}
            ref={el=>{if(el) el.indeterminate=!el.checked&&eligible.some(row=>selected.has(row.planId));}}
            onChange={e=>select(eligible,e.target.checked)}/>انتخاب همهٔ موارد مجاز ({num(eligible.length,0)})</label>
          <span>واحد و سرپرست</span><span>وضعیت و تاریخ</span><span>عملیات</span>
        </div>
        {visible.map(row=>{
          const state=visitStatus(row,week);
          const owner=owners.get(row.planId);
          return <div key={row.planId} className="pw-row" data-picked={selected.has(row.planId)}>
            <label><input type="checkbox" aria-label={'انتخاب '+row.title+' · '+row.specialty}
              disabled={state!=='ready'} checked={selected.has(row.planId)} onChange={e=>select([row],e.target.checked)}/>
              <span><strong>{row.title}</strong><small>{row.hall}</small></span></label>
            <div><span>{teamName(row.specialty)}</span><small>{owner?.name||row.supervisorName||'بدون سرپرست'}</small>
              {owner&&<em>فقط این نوبت</em>}</div>
            <div><span className={'pw-state pw-'+state}>{labels[state]}</span>
              <small>{dateFa(row.startDate)}</small>
              {state==='blocked'&&<small>{row.reason}</small>}</div>
            <div className="pw-actions">
              <button type="button" className="button secondary small" onClick={()=>setPreview(row)}>بررسی برگه</button>
              {!row.issued&&<button type="button" className="text-button" onClick={()=>openPlan(row.planId)}>اصلاح برنامه</button>}
            </div>
          </div>;
        })}
        {!visible.length&&<p className="pw-empty">{week.items.length?'برگه‌ای با این فیلترها پیدا نشد.':'برای این هفته برگه‌ای در فهرست صدور نیست.'}</p>}
      </div>
    </div>
    <div className="modal-footer pw-footer">
      <span role="status">{num(selected.size,0)} برگه انتخاب شده
        {!!hidden&&<> · {num(hidden,0)} مورد خارج از فیلتر</>}
        {selected.size>500&&<> · حداکثر ۵۰۰ برگه در هر بار</>}</span>
      {!!selected.size&&<button type="button" className="button ghost small" onClick={()=>setSelected(new Set())}>لغو انتخاب‌ها</button>}
      <button type="button" className="button primary" disabled={!payload} onClick={()=>setConfirm(true)}>بررسی و صدور {num(selected.size,0)} برگه</button>
    </div>
    {preview&&<Preview row={preview} week={week} owner={owners.get(preview.planId)} close={()=>setPreview(null)}
      apply={owner=>{
        const next=new Map(owners);
        if(owner) next.set(preview.planId,owner);
        else next.delete(preview.planId);
        setOwners(next);
        setPreview(null);
      }}/>}
    {confirm&&payload&&<Modal title="تأیید صدور برگه‌ها" locked={busy} close={()=>setConfirm(false)}>
      <div className="modal-body pm-weekly">
        <h3>{title(week)} · {dateFa(week.startDate)}</h3>
        <p>{num(chosen.length,0)} برگه به کارتابل سرپرستان زیر ارسال می‌شود.</p>
        {chosen.some(row=>row.endDate<week.today)&&<p className="pw-note">مهلت یک یا چند برگه گذشته است. صدور با همان مهلت قبلی انجام می‌شود.</p>}
        <ol className="pw-confirm-list">
          {chosen.map(row=><li key={row.planId}>
            <strong>{row.title}</strong>
            <small>{row.hall} · {teamName(row.specialty)} · {dateFa(row.startDate)}</small>
            <span>{owners.get(row.planId)?.name||row.supervisorName}{owners.has(row.planId)&&' (فقط این نوبت)'}</span>
          </li>)}
        </ol>
      </div>
      <div className="modal-footer">
        <button type="button" className="button secondary" onClick={()=>setConfirm(false)}>بازگشت</button>
        <button type="button" className="button primary" onClick={()=>void submit()} disabled={busy}>
          {busy?'در حال صدور…':'تأیید و صدور '+num(chosen.length,0)+' برگه'}</button>
      </div>
    </Modal>}
  </>;
}

function Preview({row,week,owner,close,apply}:{
  row:Visit; week:Week; owner?:Owner; close:()=>void; apply:(owner?:Owner)=>void;
}) {
  const query = new URLSearchParams({date:week.startDate,token:row.token});
  const sheet = useResource<PmTemplate|null>(path+'/'+encodeURIComponent(row.planId)+'?'+query,null);
  const [id,setId] = useState(owner?.id||'');
  const [person,setPerson] = useState(owner);
  const editable=visitStatus(row,week)==='ready';
  return <Modal title="بررسی برگهٔ بازدید" close={close} wide>
    <div className="modal-body pm-weekly">
      <h3>{row.title}</h3>
      <p>{row.hall} · {teamName(row.specialty)} · {dateFa(row.startDate)} تا {dateFa(row.endDate)}</p>
      <p>سرپرست برنامه · {row.supervisorName||'تعیین نشده'}</p>
      {editable&&<PmSupervisorSelect label="تغییر سرپرست فقط برای این نوبت (اختیاری)" value={id}
        fallbackLabel={owner?.name} onChange={value=>{setId(value);setPerson(undefined);}}
        onSelected={p=>setPerson({id:p.id,name:p.name})}/>}
      {editable && !!id && id!==row.supervisorId && <p className="pw-note">پس از اعمال تغییر، برگه را در فهرست برای صدور انتخاب کنید. سرپرست نوبت‌های دیگر تغییر نمی‌کند.</p>}
      <ErrorBox text={sheet.error} retry={sheet.reload}/>
      {sheet.loading?<Loading/>:sheet.data&&<PmSheetView sheet={sheet.data} results={{}}/>}
    </div>
    <div className="modal-footer">
      <button type="button" className="button secondary" onClick={close}>بستن</button>
      {editable && <button type="button" className="button primary" disabled={!!id&&person?.id!==id}
        onClick={()=>apply(id&&id!==row.supervisorId?person:undefined)}>اعمال در فهرست</button>}
    </div>
  </Modal>;
}
