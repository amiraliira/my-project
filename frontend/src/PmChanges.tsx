import { useEffect, useRef, useState } from 'react';
import { ApiError, post } from './api';
import { PageControls, emptyPage } from './Catalog';
import type { PageProps } from './Orders';
import type { Asset, PageResult, User } from './types';
import { SheetTables, SourceCellText } from './PmLibrary';
import type { PmTemplate } from './PmLibrary';
import { isChief } from './permissions';
import { canConfirmReview, pmChangeNames, pmChangeStatuses } from './pmGovernance';
import { pmMonths, recurrenceLabel } from './pmSchedule';
import type {PmRecurrence} from './pmSchedule';
import type { PmChange, PlanReview, ReviewChoices, ReviewGroup } from './pmGovernance';
import { DataTable, Empty, ErrorBox, Field, Loading, Modal, dateFa, errorText, num, useResource } from './ui';
import './pm-governance.css';

export default function PmChanges({ context, revision, changed }: { context: PageProps; revision: number; changed: () => void }) {
 const [status, setStatus] = useState('pending'), [page, setPage] = useState(1), [selected, setSelected] = useState('');
 const chief = isChief(context.user.role);
 const resource = useResource<PageResult<PmChange>>('/pm/changes?' + new URLSearchParams({ status, page: String(page), pageSize: '25' }), emptyPage());
 useEffect(() => { if (revision) resource.reload(); }, [revision, resource.reload]);
 return <section className="pm-changes" aria-label={chief ? 'درخواست‌های تغییر برای تأیید رئیس' : 'درخواست‌های تغییر من'}><div className="pm-forms-intro"><div><h2>{chief ? 'درخواست‌های در انتظار تصمیم شما' : 'درخواست‌های تغییر من'}</h2><p>افزودن، اصلاح یا حذف برگه و تغییر برنامه پس از تأیید رئیس اعمال می‌شود؛ تا آن زمان برگهٔ منتشرشده حفظ می‌شود.</p></div><select aria-label="وضعیت درخواست تغییر" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="pending">در انتظار تأیید</option><option value="approved">تأییدشده</option><option value="rejected">ردشده</option><option value="">همهٔ درخواست‌ها</option></select></div><ErrorBox text={resource.error} retry={resource.reload}/>{resource.loading ? <Loading/> : <DataTable pagination={false} data={resource.data.items} rowKey={item => item.id} onRow={item => setSelected(item.id)} empty={<Empty title="درخواستی با این وضعیت وجود ندارد" detail={chief ? 'درخواست همکاران پس از ثبت در این بخش قرار می‌گیرد.' : 'در برگه یا برنامه، تغییر موردنیاز را ثبت کنید تا برای رئیس ارسال شود.'} icon="plans"/>} columns={[{ title: 'نوع درخواست / برگه', cell: item => <><b>{pmChangeNames[item.operation] || item.operation}</b><small>{String(item.payload?.title || item.result?.title || 'مشاهدهٔ جزئیات برگه')}</small></> }, ...(chief ? [{ title: 'درخواست‌کننده', cell: (item: PmChange) => item.requesterName }] : []), { title: 'وضعیت', cell: item => <span className={'pm-change-status ' + item.status}>{pmChangeStatuses[item.status]}</span> }, { title: 'زمان ثبت', cell: item => dateFa(item.createdAt, true) }, { title: 'عملیات', cell: item => <button className="button secondary small" onClick={() => setSelected(item.id)}>{chief && item.status === 'pending' ? 'بررسی و تصمیم' : 'مشاهدهٔ درخواست'}</button> }]}/>}<PageControls page={page} total={resource.data.total} change={setPage} busy={resource.loading}/>{selected && <ChangeDetail id={selected} context={context} close={() => setSelected('')} changed={changed}/>}</section>;
}

function ChangeDetail({ id, context, close, changed }: { id: string; context: PageProps; close: () => void; changed: () => void }) {
 const resource = useResource<PmChange | null>('/pm/changes/' + encodeURIComponent(id), null), request = resource.data;
 const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
 const original = request?.before && Array.isArray(request.before.tables) ? request.before as unknown as PmTemplate : null;
 const chief = isChief(context.user.role), payload = request?.payload || {};
 const activityChanges = Array.isArray(payload.changes) ? payload.changes as { cellId: string; text: string }[] : [];
 const activities = Array.isArray(payload.activities) ? payload.activities as { id?: string; text: string }[] : [];
 const currentCells = new Map(original?.tables.flatMap(table => table.rows.flatMap(row => row.cells.map(cell => [cell.id, cell.text] as const))) || []);
 const [confirmed, setConfirmed] = useState(false);
 const [choices, setChoices] = useState<ReviewChoices>({});
 const [needsRefresh, setNeedsRefresh] = useState(false);
 const bodyRef = useRef<HTMLDivElement>(null);
 const review = chief && request?.status === 'pending' ? request.planReview : undefined;
 const canDecide = !!request && chief && request.status === 'pending' && !busy && !resource.refreshing &&
  !resource.error && reason.trim().length >= 3;
 const canApprove = canDecide && !needsRefresh && (!review || (confirmed && canConfirmReview(review, choices)));
 const refresh = () => {
  setConfirmed(false); setChoices({}); setError(''); setNeedsRefresh(false);
  resource.reload();
 };
 const act = async (decision: 'approve' | 'reject') => {
  if (!request || !canDecide || (decision === 'approve' && !canApprove)) return;
  setBusy(true);
  setError('');
  const planReview = decision === 'approve' && review && !('blockedReason' in review)
   ? {currentVersion: review.currentVersion, templateVersion: review.templateVersion, choices} : undefined;
  try {
   await post('/pm/changes/' + encodeURIComponent(id) + '/decision', {
    version: request.version, decision, reason: reason.trim(), planReview,
   });
   context.notify(decision === 'reject' ? 'درخواست رد شد. برنامه تغییری نکرد.'
    : review && 'alreadyApplied' in review && review.alreadyApplied ? 'درخواست تأیید شد. تغییرات از قبل در برنامه وجود داشت.'
    : 'درخواست تأیید و تغییرات اعمال شد.');
   changed(); close();
  } catch (e) {
   setError(errorText(e));
   if (e instanceof ApiError && e.status === 409) {
    setNeedsRefresh(true);
    setConfirmed(false);
    setChoices({});
   }
   bodyRef.current?.scrollTo({top: 0});
  } finally { setBusy(false); }
 };
 const duplicate = review && 'alreadyApplied' in review && review.alreadyApplied;
 return <Modal title="بررسی درخواست تغییر PM" close={close} wide locked={busy}>
  <div className="modal-body pm-change-review" ref={bodyRef}>
   <ErrorBox text={resource.error} retry={refresh}/>
   <ErrorBox text={error}/>
   {resource.loading ? <Loading/> : request && <>
    <div className="pm-detail-head">
     <div><h3>{request.title || String(request.before?.title || pmChangeNames[request.operation])}</h3>
      <small>{pmChangeNames[request.operation]} · {request.requesterName} · {dateFa(request.createdAt, true)}</small>
     </div>
     <span className={'pm-change-status ' + request.status}>{pmChangeStatuses[request.status]}</span>
    </div>
    <p>{String(payload.reason || request.reason || 'علتی ثبت نشده است.')}</p>
    {needsRefresh && <button className="button secondary pm-review-refresh" disabled={resource.refreshing} onClick={refresh}>
     دریافت آخرین وضعیت و بازبینی
    </button>}
    {review ? <PlanComparison review={review} context={context} base={request.baseVersion}
      choices={choices} choose={(key, value) => { setChoices({...choices, [key]: value}); setConfirmed(false); }}
      locked={busy || resource.refreshing || needsRefresh}/>
     : request.baseVersion != null && request.baseVersion > 0 && <p className="pm-section-note">نسخهٔ مبنای درخواست {num(request.baseVersion, 0)}</p>}
    {request.status === 'approved' && request.result?.reviewedPlan && <>
     <h4>{request.result.alreadyApplied ? 'تأیید بدون تغییر برنامه' : 'برنامه پس از بازبینی رئیس'}</h4>
     <ChangeFields payload={request.result} context={context} label="نتیجهٔ ثبت‌شده"/>
    </>}
    {review || request.result?.reviewedPlan ? <details className="pm-source-details">
     <summary>درخواست اولیه و برنامهٔ آن زمان</summary>
     <ChangeFields payload={payload} before={request.before} context={context}/>
    </details> : <ChangeFields payload={payload} before={request.before} context={context}/>}
    {activityChanges.length > 0 && <section><h4>تغییر فعالیت‌ها</h4>{activityChanges.map((change, index) => <article className="pm-change-diff" key={change.cellId}><b>فعالیت {num(index + 1, 0)}</b><div><small>متن پیش از درخواست</small><p>{currentCells.get(change.cellId) || 'متن پیشین در دسترس نیست'}</p></div><div><small>متن پیشنهادی</small><p>{change.text}</p></div></article>)}</section>}{activities.length > 0 && <section><h4>فعالیت‌های پیشنهادی برگه</h4><ol>{activities.map((activity, index) => <li key={activity.id || index}>{activity.text}</li>)}</ol></section>}{original && <details className="pm-source-details"><summary>مشاهدهٔ برگه پیش از درخواست</summary><SheetTables sheet={original} renderCell={cell => <SourceCellText cell={cell}/>}/></details>}{request.decisionReason && <div className="info-note"><b>علت تصمیم رئیس</b><p>{request.decisionReason}</p></div>}
    {chief && request.status === 'pending' && <>
     <Field label="توضیح تصمیم *" hint="حداقل ۳ حرف وارد کنید.">
      <textarea rows={2} minLength={3} maxLength={2000} disabled={busy} value={reason} onChange={e => setReason(e.target.value)}/>
     </Field>
     {review && !('blockedReason' in review) && <label className="checkbox pm-review-check">
      <input id="pm-confirm-review" type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}
       disabled={busy || resource.refreshing || needsRefresh || !canConfirmReview(review, choices)}/>
      برنامهٔ فعلی و نتیجهٔ تصمیم را بررسی کردم.
     </label>}
    </>}
   </>}
  </div>
  <div className="modal-footer">
   <button className="button ghost" disabled={busy} onClick={close}>بستن</button>
   {chief && request?.status === 'pending' && <>
    <button className="button secondary" disabled={!canDecide} onClick={() => void act('reject')}>رد درخواست</button>
    <button className="button primary" disabled={!canApprove} onClick={() => void act('approve')}>
     {busy ? 'ثبت تصمیم…' : duplicate ? 'تأیید بدون تغییر برنامه' : review ? 'تأیید نتیجهٔ بازبینی' : 'تأیید و اعمال تغییر'}
    </button>
   </>}
  </div>
 </Modal>;
}

const groupNames: Record<ReviewGroup, string> = {
 calendar: 'زمان‌بندی و هفته‌ها', supervisor: 'سرپرست', equipment: 'تجهیزات', activation: 'صدور و تطبیق',
};

function PlanComparison({review, context, base, choices, choose, locked}: {
 review: PlanReview; context: PageProps; base?: number | null; choices: ReviewChoices;
 choose: (key: ReviewGroup, value: 'current' | 'proposed') => void; locked: boolean;
}) {
 if ('blockedReason' in review) return <p className="pm-message warning" role="alert">{review.blockedReason}</p>;
 const groups = review.alreadyApplied ? [] : [...review.conflicts, ...review.proposedGroups, ...review.preservedGroups];
 const keepingAll = review.conflicts.length > 0 && !review.proposedGroups.length && review.conflicts.every(key => choices[key] === 'current');
 return <section className="pm-reconcile" aria-label="بازبینی تغییر برنامه">
  <div className="pm-reconcile-banner">
   <strong>برنامه از نسخهٔ {num(base ?? 0, 0)} به {num(review.currentVersion, 0)} تغییر کرده است.</strong>
   <span>{review.alreadyApplied ? 'تغییرات پیشنهادی قبلاً اعمال شده‌اند. با تأیید شما فقط درخواست بسته می‌شود.'
    : review.conflicts.length ? 'برای هر مورد مشترک، مشخص کنید کدام مقدار باقی بماند.'
    : 'تغییرات جدیدی که به این درخواست مربوط نیستند حفظ می‌شوند.'}</span>
  </div>
  {review.alreadyApplied && <ChangeFields context={context} payload={review.current} label="برنامهٔ فعلی"/>}
  {groups.map(key => {
   const conflict = review.conflicts.includes(key);
   const keep = review.preservedGroups.includes(key);
   return <fieldset key={key} className="pm-review-group" disabled={locked}>
    <legend>{groupNames[key]} · {conflict ? 'نیاز به انتخاب' : keep ? 'حفظ وضعیت فعلی' : 'اعمال پیشنهاد'}</legend>
    <div className="pm-review-options">
     {(['current','proposed'] as const).map(value => {
      if (keep && value === 'proposed') return null;
      const selected = conflict ? choices[key] === value : keep || value === 'proposed';
      const label = value === 'current' ? 'برنامهٔ فعلی' : 'پیشنهاد درخواست';
      return <div key={value} data-selected={selected}>
       {conflict ? <label className="checkbox">
        <input type="radio" name={'plan-'+key} value={value} checked={selected} onChange={() => choose(key, value)}/>{label}
       </label> : <b>{label}</b>}
       <GroupValue group={key} data={review[value]} context={context}/>
      </div>;
     })}
    </div>
   </fieldset>;
  })}
  {keepingAll && <p role="status">برای حفظ همهٔ مقادیر فعلی، «رد درخواست» را بزنید.</p>}
 </section>;
}

function GroupValue({group, data, context}: {group: ReviewGroup; data: Record<string, unknown>; context: PageProps}) {
 switch (group) {
  case 'calendar': {
   const manual = (data.recurrence as {mode?: string} | undefined)?.mode !== 'source-period';
   return <><div>شروع از {dateFa(String(data.startDate))}</div>
    <div><RecurrenceSummary recurrence={data.recurrence}/></div>
    {manual && <div><SlotsSummary slots={data.slots}/></div>}</>;
  }
  case 'supervisor': return <div><ReviewValue name="supervisorId" value={data.supervisorId} context={context}/></div>;
  case 'equipment': return <><div><ReviewValue name="assetId" value={data.assetId} context={context}/></div>
   {Array.isArray(data.groupMemberCodes) && <bdi>{data.groupMemberCodes.join('، ')}</bdi>}</>;
  case 'activation': return <div>{data.active ? 'صدور فعال' : 'صدور غیرفعال'} · {data.mappingConfirmed ? 'تطبیق تأیید شده' : 'تطبیق تأیید نشده'}</div>;
 }
}

function ChangeFields({ payload, before, context, label: valueLabel = 'پیشنهادی' }: { label?: string; payload: Record<string, unknown>; before?: Record<string, unknown> | null; context: PageProps }) {
 const labels: Record<string, string> = { title: 'نام برگه', hall: 'سالن', specialty: 'واحد مسئول', period: 'دورهٔ بازدید', formCode: 'کد فرم', startDate: 'شروع اعتبار', issueFromDate: 'شروع صدور', active: 'فعال بودن برنامه', mappingConfirmed: 'تأیید تطبیق', assetId: 'تجهیز', supervisorId: 'سرپرست' };
 const fields = Object.entries(labels).filter(([key]) => key in payload);
 return <>{fields.length > 0 && <div className="table-wrap"><table className="pm-change-fields"><thead><tr><th>مشخصه</th>{before && <th>پیش از درخواست</th>}<th>{valueLabel}</th></tr></thead><tbody>{fields.map(([key, label]) => <tr key={key}><th>{label}</th>{before && <td><ReviewValue name={key} value={before[key]} context={context}/></td>}<td><ReviewValue name={key} value={payload[key]} context={context}/></td></tr>)}</tbody></table></div>}{payload.recurrence != null && <div className="pm-change-diff"><b>دورهٔ انجام</b>{before && <div><small>پیش از درخواست</small><div><RecurrenceSummary recurrence={before.recurrence}/></div></div>}<div><small>{valueLabel}</small><div><RecurrenceSummary recurrence={payload.recurrence}/></div></div></div>}{Array.isArray(payload.slots) && <div className="pm-change-diff"><b>نوبت‌های سالانه</b>{before && <div><small>پیش از درخواست</small><p><SlotsSummary slots={before.slots}/></p></div>}<div><small>{valueLabel}</small><p><SlotsSummary slots={payload.slots}/></p></div></div>}{Array.isArray(payload.groupMemberCodes) && <details className="pm-source-details" open><summary>دستگاه‌های گروه ({num(payload.groupMemberCodes.length, 0)})</summary><p dir="ltr">{payload.groupMemberCodes.join('، ')}</p></details>}</>;
}
function ReviewValue({ name, value, context }: { name: string; value: unknown; context: PageProps }) {
 if (name === 'assetId' || name === 'supervisorId') return <ReferenceName kind={name === 'assetId' ? 'assets' : 'people'} id={typeof value === 'string' ? value : ''} context={context}/>;
 return <>{typeof value === 'boolean' ? value ? 'فعال / تأییدشده' : 'غیرفعال / تأییدنشده' : (name === 'startDate' || name === 'issueFromDate') && typeof value === 'string' ? dateFa(value) : String(value || '—')}</>;
}
function ReferenceName({ kind, id, context }: { kind: 'assets' | 'people'; id: string; context: PageProps }) {
 const known = (kind === 'assets' ? context.boot.assets : context.boot.people).find(item => item.id === id);
 const resource = useResource<PageResult<Asset | User>>('/catalog/' + kind + '?' + new URLSearchParams({ ids: id, pageSize: '1' }), emptyPage(), 0, !!id && !known);
 const item = known || resource.data.items.find(item => item.id === id);
 return <>{!id ? 'تعیین نشده' : item ? item.code + ' — ' + item.name : resource.loading ? 'دریافت مشخصات…' : 'مشخصات مرجع در دسترس نیست'}</>;
}
function SlotsSummary({ slots }: { slots: unknown }) {
 if (!Array.isArray(slots) || !slots.length) return <>نوبتی ثبت نشده</>;
 return <>{slots.map(slot => pmMonths[Number(slot.month) - 1] + '، هفتهٔ ' + num(slot.week, 0)).join(' · ')}</>;
}
function RecurrenceSummary({ recurrence }: { recurrence: unknown }) {
 if (!recurrence || typeof recurrence !== 'object') return <>تعیین نشده</>;
 const value = recurrence as Record<string, unknown>;
 return <>
  {value.mode!=='source-period'?<>هفته‌های مشخص تقویم سالانه{value.meterPolicy==='calendar-only'?' · مبنای تقویمی تأیید شده است':''}</>:
   value.unit==='day'?<>هر {num(value.interval,0)} روز تقویمی · اولین نوبت {dateFa(String(value.anchorDate))}</>:
   <>{recurrenceLabel(value as unknown as PmRecurrence)} · سال {Number(value.anchorYear).toLocaleString('fa-IR',{useGrouping:false})}، ماه {pmMonths[Number(value.anchorMonth)-1]}، هفتهٔ {num(value.week,0)}</>}
  {value.mode==='source-period' && !!value.meterPolicy && <div>{value.meterPolicy==='calendar-only' ? 'مبنای تقویمی' : value.meterPolicy==='meter-only' ? 'ساعت کارکرد' : 'اولین موعد تقویمی یا ساعت کارکرد'}</div>}
  {Array.isArray(value.overrides)&&value.overrides.map(item=><div key={[item.year,item.month,item.week].join('-')}>{Number(item.year).toLocaleString('fa-IR',{useGrouping:false})}، {pmMonths[Number(item.month)-1]}، هفتهٔ {num(item.week,0)} · {item.selected?'افزودن':'حذف'}</div>)}
 </>;
}
