import Time24 from './Time24';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, post, put } from './api';
import {PmExecution,PmOrderSheet} from './PmWork';
import { CatalogSelect, PageControls } from './Catalog';
import { WorkflowProgress } from './Workflow';
import { HeadGradeInputs, ParticipantGrades, SupervisorGradeInputs } from './Grading';
import { approvalParticipants, participantGradePayload } from './scoring';
import { mayViewGrades } from './permissions';
import ReviewCorrection from './ReviewCorrection';
import { addQuantity, validQuantity } from './quantities';
import type { Bootstrap, ChecklistItem, OrderPage, OrderPart, Part, Participant, User, WorkOrder } from './types';
import { LocationOptions } from './LocationOptions';
import { Badge, DataTable, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHeader, SearchInput, dateFa, duration, errorText, num, reportEquipment, requestId, statuses, todayIso, useDebounce, useResource, workTypes } from './ui';

export interface PageProps { user: User; boot: Bootstrap; refresh: () => Promise<void>; notify: (message: string) => void; }
const ActivityReport = lazy(() => import('./ActivityReport'));
const canAssign = (role: string) => ['supervisor', 'planner', 'head', 'manager'].includes(role);
const historyActions: Record<string, string> = {
 create: 'ثبت اولیه', edit: 'ویرایش گزارش', submit: 'ارسال برای تأیید', approve: 'تأیید',
 return: 'برگشت برای اصلاح', reject: 'رد گزارش', cancel: 'لغو گزارش',
 'generate-pm': 'ایجاد برگهٔ PM', 'generate-weekly-pm': 'صدور برگهٔ PM',
 'assign-weekly-pm': 'تخصیص برگهٔ PM', 'review-correction': 'اصلاح هنگام بررسی',
 'carry-supervisor-approval': 'حفظ تأیید سرپرست', 'transfer-weekly-pm-responsibility': 'اصلاح مسئول برگهٔ PM',
};

function OrderHistory({ history }: { history: WorkOrder['history'] }) {
 return <ul className="order-history-events">{history?.map((entry, index) => {
  const action = typeof entry.action === 'string' ? entry.action : '';
  const actor = typeof entry.actorName === 'string' && entry.actorName || 'سامانه';
  const stamp = typeof entry.createdAt === 'string' ? entry.createdAt : '';
  const details = entry.details as { reason?: unknown } | undefined;
  const reason = typeof details?.reason === 'string' ? details.reason : '';
  return <li key={index}>
   <b>{historyActions[action] || 'تغییر گزارش'}</b>
   <span>{actor}{stamp && ' · ' + dateFa(stamp, true)}</span>
   {reason && <p>{reason}</p>}
  </li>;
 })}</ul>;
}
export function recordedStopText(order: Pick<WorkOrder, 'productionStopped' | 'downtimeMinutes'>) {
 if (order.productionStopped === false) return 'بدون توقف ثبت‌شده';
 if (order.productionStopped !== true) return 'وضعیت توقف ثبت نشده';
 const minutes = order.downtimeMinutes;
 return typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440
  ? num(minutes, 0) + ' دقیقه' : 'مدت توقف ثبت نشده';
}
export function initialReportParticipants(user: User, existing?: WorkOrder, assignmentMode = false): Participant[] {
 if (existing) return existing.participants;
 if (assignmentMode || !['technician', 'supervisor'].includes(user.role)) return [];
 return [{ personId: user.id, personName: user.name, specialty: user.specialty, minutes: 0 }];
}
export function OrderEditor(props:Parameters<typeof OrdinaryOrderEditor>[0]) {
 const [pmBusy,setPmBusy]=useState(false);
 if(props.existing?.pmWeeklyPlanId)return <Modal title="ثبت اجرای برگه اصلی" wide locked={pmBusy} close={props.close}><PmExecution order={props.existing} onBusy={setPmBusy} context={props.context} saved={props.saved} reset={props.close}/> </Modal>;
 return <OrdinaryOrderEditor {...props}/>;
}
function OrdinaryOrderEditor({ existing, context, close, saved, defaultType = 'EM', assignmentMode = false, onSubmitted }: { existing?: WorkOrder; context: PageProps; close: () => void; saved: () => void; defaultType?: string; assignmentMode?: boolean; onSubmitted?: (order: WorkOrder) => void }) {
 const { user, notify } = context;
 const createKey = useRef(requestId()); const [selectedPartRecord, setSelectedPartRecord] = useState<Part | null>(null); const [savedOrder, setSavedOrder] = useState<WorkOrder | undefined>(existing);
 const structureLocked = !!existing && (!!existing.planId || user.role === 'technician' && existing.createdBy !== user.id);
 const assignmentLocked = !!existing && user.role === 'technician' && existing.createdBy !== user.id;
 const [type, setType] = useState(existing?.type || defaultType), [assetId, setAssetId] = useState(existing?.assetId || ''), [title, setTitle] = useState(existing?.title || ''), [description, setDescription] = useState(existing?.description || ''), [workDate, setWorkDate] = useState(existing?.workDate?.slice(0, 10) || todayIso()), [startTime, setStart] = useState(existing?.startTime?.slice(0, 5) || ''), [endTime, setEnd] = useState(existing?.endTime?.slice(0, 5) || ''), [dueDate, setDue] = useState(existing?.dueDate?.slice(0, 10) || ''), [assigneeId, setAssignee] = useState(existing?.assigneeId || ''), [participants, setParticipants] = useState<Participant[]>(initialReportParticipants(user, existing, assignmentMode)), [parts, setParts] = useState<OrderPart[]>(existing?.parts || []), [noteType, setNoteType] = useState(existing?.noteType || ''), [note, setNote] = useState(existing?.note || ''), [component, setComponent] = useState(existing?.component || ''), [productionStopped, setStopped] = useState(existing?.productionStopped || false), [downtimeMinutes, setDowntime] = useState(existing?.downtimeMinutes || 0), [checklist, setChecklist] = useState<ChecklistItem[]>(existing?.checklist || []), [selectedPart, selectPart] = useState(''), [partQty, setPartQty] = useState(1), [busy, setBusy] = useState(false), [error, setError] = useState('');
 const minutes = duration(startTime, endTime);
 const [hall, setHall] = useState(existing?.hall || '');
 const [projectWithoutAsset, setProjectWithoutAsset] = useState(existing?.workTarget === 'location');
 const locationOnly = type === 'GENERAL' || (type === 'PROJECT' && projectWithoutAsset);
 const locationReady = locationOnly ? Boolean(hall) : Boolean(assetId);
 function changeType(value: string) {
  if (type === value) return;
  setType(value);
  if (locationOnly || value === 'GENERAL') setAssetId('');
  setProjectWithoutAsset(false);
 }
 function updateTime(value: string, end = false) { if (end) setEnd(value); else setStart(value); const n = duration(end ? startTime : value, end ? value : endTime); if (!existing && n > 0) setParticipants(ps => ps.map(p => ({ ...p, minutes: n }))); }
 function addPart() { if (!selectedPart || !validQuantity(partQty)) { setError('مقدار قطعه باید مثبت، حداکثر یک میلیارد و با حداکثر شش رقم اعشار باشد.'); return; } const found = parts.find(p => p.partId === selectedPart); const quantity = found ? addQuantity(found.quantity, partQty) : partQty; if (quantity == null) { setError('مجموع مقدار این قطعه از حد مجاز بیشتر است.'); return; } setParts(ps => found ? ps.map(p => p.partId === selectedPart ? { ...p, quantity } : p) : [...ps, { partId: selectedPart, quantity, code: selectedPartRecord?.code, name: selectedPartRecord?.name, unit: selectedPartRecord?.unit }]); selectPart(''); setPartQty(1); }
 async function save(event: FormEvent, submit = false) {
  event.preventDefault(); if (busy) return; setError('');
  if (!locationReady || !title.trim()) {
   setError(locationOnly ? 'محل و عنوان کار را وارد کنید.' : 'دستگاه و عنوان کار را وارد کنید.');
   return;
  }
  if (assignmentMode && !assigneeId) { setError('برای تخصیص PM، مجری را انتخاب کنید.'); return; }
  if (assignmentMode && description.trim().length < 3) { setError('شرح کار موردنیاز را کامل کنید.'); return; }
  if (new Set(participants.map(p => p.personId)).size !== participants.length) { setError('هر انجام‌دهنده را فقط یک بار انتخاب کنید.'); return; }
  if (participants.length > 20 || participants.some(p => p.minutes < 0 || p.minutes > 1440 || !Number.isInteger(p.minutes) || minutes > 0 && p.minutes > minutes)) { setError('زمان هر فرد باید عدد صحیح بین ۱ تا ۱۴۴۰ دقیقه و حداکثر برابر مدت کار باشد.'); return; }
  if (submit && (!startTime || !endTime || !minutes || !participants.length || participants.some(p => !p.personId || !(p.minutes > 0)))) { setError('برای ارسال، زمان کار و دقیقه مشارکت هر انجام‌دهنده باید کامل و مثبت باشد.'); return; }
  if (submit && description.trim().length < 3) { setError('شرح کار انجام‌شده را کامل کنید (حداقل سه نویسه).'); return; }
  if (submit && type === 'PM' && checklist.some(item => !item.done)) { setError('پیش از ارسال کار PM، همه بندهای چک‌لیست را بررسی و علامت‌گذاری کنید.'); return; }
  setBusy(true);
  try { const payload = { version: savedOrder?.version, type, ...(locationOnly ? { hall } : { assetId }), title: title.trim(), description, workDate, startTime: startTime || null, endTime: endTime || null, dueDate: dueDate || null, assigneeId: assigneeId || null, participants: participants.filter(p => p.personId && p.minutes > 0).map(p => ({ personId: p.personId, minutes: p.minutes })), parts: parts.map(p => ({ partId: p.partId, quantity: p.quantity })), noteType, note: noteType ? note : '', component, productionStopped, downtimeMinutes: productionStopped ? downtimeMinutes : 0, checklist }; const result = savedOrder ? await put<WorkOrder>('/orders/' + savedOrder.id, payload) : await post<WorkOrder>('/orders', payload, { 'X-Idempotency-Key': createKey.current }); setSavedOrder(result); saved(); let submittedOrder: WorkOrder | undefined; if (submit) { try { submittedOrder = await post<WorkOrder>('/orders/' + result.id + '/submit', { version: result.version }); } catch (submitError) { try { const current = await api<WorkOrder>('/orders/' + result.id); setSavedOrder(current); if (!['draft', 'returned'].includes(current.status)) { notify('گزارش برای تأیید ارسال شده است.'); saved(); close(); if (!assignmentMode) onSubmitted?.(current); return; } } catch { /* Keep the saved id so a retry cannot create another order. */ } throw submitError; } } notify(assignmentMode ? 'کار PM به مجری انتخاب‌شده تخصیص یافت.' : submit ? 'گزارش ثبت و برای تأیید ارسال شد.' : 'پیش‌نویس کار ذخیره شد.'); saved(); close(); if (submittedOrder && !assignmentMode) onSubmitted?.(submittedOrder); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
 }
 if (assignmentMode) return <Modal title="تخصیص کار PM جدید" close={close} locked={busy} wide><form onSubmit={save}><div className="modal-body"><ErrorBox text={error}/><div className="form-grid"><Field label="ماهیت کار"><input value="PM · نگهداری پیشگیرانه" readOnly/></Field><Field label="دستگاه یا تجهیز *"><CatalogSelect kind="assets" value={assetId} onChange={setAssetId} filters={{ workType: 'PM' }} placeholder="جستجوی دستگاه با کد یا نام" required/></Field><Field label="عنوان کار *" wide><input required minLength={3} maxLength={250} value={title} onChange={event => setTitle(event.target.value)} placeholder="مثلاً بازدید و سرویس پمپ برگشت"/></Field><Field label="شرح فعالیت *" wide><textarea required minLength={3} value={description} onChange={event => setDescription(event.target.value)} rows={3} placeholder="شرح فعالیت"/></Field><Field label="مجری تخصیص *"><CatalogSelect kind="people" value={assigneeId} filters={{ active: 'true', hasSpecialty: 'true', ...(user.role === 'supervisor' ? { specialty: user.specialty } : {}) }} onChange={setAssignee} placeholder="انتخاب مجری" required/></Field><Field label="موعد انجام" hint={dueDate ? dateFa(dueDate) : undefined}><input type="date" value={dueDate} onChange={event => setDue(event.target.value)}/></Field></div><div className="form-section-label"><span>✓</span>چک‌لیست کار موردنیاز · اختیاری</div>{checklist.map((item, index) => <div className="checklist-row" key={index}><input aria-label={'شرح بند چک‌لیست ' + (index + 1)} value={item.text} onChange={event => setChecklist(current => current.map((entry, i) => i === index ? { ...entry, text: event.target.value, done: false } : entry))}/><button type="button" className="icon-button" aria-label="حذف بند چک‌لیست" onClick={() => setChecklist(current => current.filter((_, i) => i !== index))}><Icon name="close" size={16}/></button></div>)}<button type="button" className="text-button" onClick={() => setChecklist(current => [...current, { text: '', done: false }])}><Icon name="plus" size={16}/>افزودن بند چک‌لیست</button></div><div className="modal-footer"><button className="button ghost" type="button" onClick={close} disabled={busy}>انصراف</button><button className="button primary" type="submit" disabled={busy}>{busy ? 'در حال تخصیص…' : 'تخصیص کار PM'}</button></div></form></Modal>;
 return <Modal title={assignmentMode ? 'تخصیص کار PM جدید' : existing ? 'ویرایش گزارش کار' : 'ثبت گزارش کار'} close={close} locked={busy} wide><form onSubmit={save}><div className="modal-body"><ErrorBox text={error}/>{structureLocked && <div className="info-note">مشخصات برگه ثابت است؛ نتیجهٔ چک‌لیست قابل ثبت است.</div>}{savedOrder && !existing && <div className="info-note">پیش‌نویس ذخیره شد. ارسال مجدد از همین فرم انجام شود.</div>}<div className="form-section-label"><span>۱</span> مشخصات کار</div><div className="form-grid"><Field label="ماهیت کار"><select disabled={structureLocked || assignmentMode} value={type} onChange={e => changeType(e.target.value)}>{Object.entries(workTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>{type === 'PROJECT' && <Field label="ثبت پروژه"><select value={projectWithoutAsset ? 'location' : 'equipment'} disabled={structureLocked} onChange={event => { setProjectWithoutAsset(event.target.value === 'location'); setAssetId(''); }}><option value="equipment">برای تجهیز</option><option value="location">برای محل، بدون تجهیز</option></select></Field>}{locationOnly ? (
    <Field label="محل *">
     <select value={hall} disabled={structureLocked} required onChange={event => setHall(event.target.value)}>
      <LocationOptions boot={context.boot} selected={hall}/>
     </select>
    </Field>
   ) : (
    <Field label="دستگاه یا تجهیز *">
     <CatalogSelect kind="assets" disabled={structureLocked} value={assetId} onChange={setAssetId}
      filters={{ workType: type }} fallbackLabel={existing && reportEquipment(existing)}
      placeholder="جستجوی دستگاه با کد یا نام" required/>
    </Field>
   )}<Field label="عنوان کار *" wide><input required minLength={3} maxLength={250} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلاً تعویض آب‌بند پمپ برگشت"/></Field><Field label="شرح کار انجام‌شده" wide><textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}/></Field>{canAssign(user.role) && (existing || user.role !== 'supervisor') && <><Field label="تخصیص به"><CatalogSelect kind="people" value={assigneeId} filters={{ active: 'true', hasSpecialty: 'true', ...(user.role === 'supervisor' ? { specialty: user.specialty } : {}) }} onChange={setAssignee} placeholder="انتخاب مجری / اختیاری"/></Field><Field label="موعد انجام"><input type="date" disabled={assignmentLocked} value={dueDate} onChange={e => setDue(e.target.value)}/></Field></>}</div><div className="form-section-label"><span>۲</span> زمان و انجام‌دهندگان</div><div className="form-grid"><Field label="تاریخ انجام *" hint={dateFa(workDate)}><input type="date" required value={workDate} onChange={e => setWorkDate(e.target.value)}/></Field><div className="form-grid compact"><Field label="شروع"><Time24 label="ساعت شروع" value={startTime} disabled={busy} onChange={value => updateTime(value)}/></Field><Field label="پایان"><Time24 label="ساعت پایان" value={endTime} disabled={busy} onChange={value => updateTime(value, true)}/></Field></div></div><p className="form-hint">مدت کار: <b>{num(minutes, 0)} دقیقه</b>{startTime && endTime && endTime < startTime ? ' · پایان در روز بعد محاسبه می‌شود.' : ''} · زمان هر نفر جدا ثبت می‌شود.</p><div className="form-grid production-stop-fields"><label className="checkbox"><input type="checkbox" checked={productionStopped} onChange={e => setStopped(e.target.checked)}/>توقف تولید</label>{productionStopped && <Field label="مدت توقف تولید (دقیقه)"><input type="number" required min="0" max="1440" step="1" value={downtimeMinutes} onChange={e => setDowntime(Number(e.target.value))}/></Field>}</div>{participants.map((p, i) => <div className="form-row" key={i}><CatalogSelect kind="people" value={p.personId} onChange={id => setParticipants(ps => ps.map((x, j) => j === i ? { ...x, personId: id } : x))} filters={{ active: 'true' }} fallbackLabel={p.personName} placeholder="انتخاب انجام‌دهنده"/><input type="number" min="0" step="1" max="1440" aria-label="دقیقه مشارکت" value={p.minutes} onChange={e => setParticipants(ps => ps.map((x, j) => j === i ? { ...x, minutes: Number(e.target.value) } : x))}/><span className="muted">دقیقه</span><button className="icon-button" type="button" onClick={() => setParticipants(ps => ps.filter((_, j) => i !== j))} aria-label="حذف انجام‌دهنده"><Icon name="close"/></button></div>)}<button type="button" className="text-button" onClick={() => setParticipants(ps => [...ps, { personId: '', minutes }])}><Icon name="plus" size={16}/>افزودن انجام‌دهنده</button><div className="form-section-label"><span>۳</span> مصرف قطعات</div><div className="form-row"><CatalogSelect kind="parts" value={selectedPart} onChange={selectPart} onSelected={item => setSelectedPartRecord(item as Part)} placeholder="جستجو در کاتالوگ قطعات"/><input type="number" min="0.000001" max="1000000000" step="0.000001" aria-label="مقدار مصرف" value={partQty} onChange={e => setPartQty(Number(e.target.value))}/><button type="button" className="button secondary small" onClick={addPart} disabled={!selectedPart || partQty <= 0}>افزودن</button></div>{parts.map(p => { return <div className="selected-line" key={p.partId}><span>{p.name || 'قطعه ثبت‌شده'} <small className="muted">{p.code}</small></span><b>{num(p.quantity, 6)} {p.unit}</b><button className="icon-button" type="button" aria-label="حذف قطعه" onClick={() => setParts(ps => ps.filter(x => x.partId !== p.partId))}><Icon name="close" size={16}/></button></div>; })}<div className="info-note">مصرف قطعات پس از تأیید نهایی گزارش به مجموع مصرف هر کد اضافه می‌شود.</div><div className="form-section-label"><span>۴</span> یادداشت و چک‌لیست</div><div className="form-grid"><Field label="نوع یادداشت"><select value={noteType} onChange={e => { setNoteType(e.target.value); if (!e.target.value) setNote(''); }}><option value="">بدون یادداشت</option><option value="technical">نکته فنی / روش اجرا</option><option value="pm-change">پیشنهاد اصلاح برنامه PM</option></select></Field><Field label="بخش / جزء دستگاه"><input value={component} onChange={e => setComponent(e.target.value)}/></Field>{noteType && <Field label="متن یادداشت" wide><textarea value={note} onChange={e => setNote(e.target.value)} rows={2}/></Field>}</div>{checklist.map((item, i) => <div className="checklist-row" key={i}><input type="checkbox" aria-label="انجام شد" checked={item.done} onChange={e => setChecklist(cs => cs.map((c, j) => j === i ? { ...c, done: e.target.checked } : c))}/><input disabled={structureLocked} aria-label="شرح بند چک‌لیست" value={item.text} onChange={e => setChecklist(cs => cs.map((c, j) => j === i ? { ...c, text: e.target.value } : c))}/><button type="button" disabled={structureLocked} className="icon-button" aria-label="حذف بند" onClick={() => setChecklist(cs => cs.filter((_, j) => i !== j))}><Icon name="close" size={16}/></button></div>)}<button type="button" disabled={structureLocked} className="text-button" onClick={() => setChecklist(cs => [...cs, { text: '', done: false }])}><Icon name="plus" size={16}/>افزودن بند چک‌لیست</button></div><div className="modal-footer"><button className="button ghost" type="button" onClick={close} disabled={busy}>انصراف</button><button className="button secondary" type="submit" disabled={busy}>{busy ? 'در حال ذخیره…' : assignmentMode ? 'ذخیره و تخصیص کار' : 'ذخیره پیش‌نویس'}</button>{!assignmentMode && <button className="button primary" type="button" disabled={busy} onClick={e => { const form = e.currentTarget.form; if (form?.reportValidity()) void save(e, true); }}><Icon name="check" size={18}/>ثبت و ارسال</button>}</div></form></Modal>;
}

export function OrderDetail({ id, context, close, edit, changed }: { id: string; context: PageProps; close: () => void; edit: (order: WorkOrder) => void; changed: () => void }) {
 const [correction, setCorrection] = useState(false);
 const [historyPage, setHistoryPage] = useState(1), [historyOpen, setHistoryOpen] = useState(false);
 const { data: order, loading, error, reload } = useResource<WorkOrder | null>('/orders/' + id + '?historyPage=' + historyPage + '&historyPageSize=50', null);
 const [decision, setDecision] = useState<'approve' | 'cancel' | null>(null), [personCoefficients, setPersonCoefficients] = useState<Record<string, string>>({}), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [actionError, setActionError] = useState('');
 useEffect(() => {
  setHistoryPage(1); setHistoryOpen(false); setCorrection(false);
  setDecision(null); setReason(''); setPersonCoefficients({}); setActionError('');
 }, [id]);
 const { user, notify, refresh } = context;
 const canEdit = order?.canEdit === true, canDecide = order?.canDecide === true;
 const supervisorDecision = order?.decisionStage === 'supervisor';
 const gradeStage = supervisorDecision && user.role === 'supervisor' ? 'supervisor'
  : order?.decisionStage === 'head' && user.role === 'head' ? 'head' : null;
 const gradePeople = order && gradeStage ? approvalParticipants(order, gradeStage) : [];
 const selfGradeConflict = gradePeople.some(person => person.personId === user.id);
 const approvalBlocked = selfGradeConflict
  ? supervisorDecision ? 'تأیید این گزارش باید با سرپرست دیگری از همین تخصص انجام شود.' : 'تأیید این گزارش به رئیس مجاز دیگری نیاز دارد.'
  : canDecide && !gradePeople.length ? 'فهرست انجام‌دهندگانِ این مرحله در دسترس نیست. گزارش را دوباره بارگیری کنید.' : '';
 const gradePayload = order && gradeStage && canDecide ? participantGradePayload(order, personCoefficients, gradeStage, user.id) : null;
 const approvalValid = gradePayload !== null;
 async function act(kind: 'submit' | 'approve' | 'cancel') {
  if (!order || busy) return;
  if (kind === 'approve' && !approvalValid) {
   setActionError(approvalBlocked || 'نمرهٔ معتبر همهٔ انجام‌دهندگانِ این مرحله را تکمیل کنید.');
   return;
  }
  setBusy(true); setActionError('');
  try {
   if (kind === 'submit') await post('/orders/' + id + '/submit', { version: order.version });
   else if (kind === 'cancel') await post('/orders/' + id + '/cancel', { version: order.version, reason });
   else await post('/orders/' + id + '/decision', { version: order.version, decision: kind, ...(kind === 'approve' ? gradePayload : {}), reason });
   notify(kind === 'submit' ? 'گزارش برای تأیید ارسال شد.' : kind === 'approve' && supervisorDecision ? 'نمره هر انجام‌دهنده و تأیید تخصص شما ثبت شد.' : 'تصمیم شما ثبت شد.');
   setDecision(null); setReason(''); setPersonCoefficients({}); reload(); changed(); await refresh().catch(() => {});
  } catch (e) { setActionError(errorText(e)); } finally { setBusy(false); }
 }
 return <Modal title={user.role === 'technician' ? 'جزئیات گزارش کار' : 'جزئیات دستورکار'} close={close} locked={busy} wide><div className="modal-body">{loading ? <Loading/> : error ? <ErrorBox text={error} retry={reload}/> : order && <>
  <div className="detail-title"><div><h2>{order.title}</h2><p>{reportEquipment(order) || order.hall}</p></div><div><Badge type={order.type}/> <Badge status={order.status}/></div></div>
  {user.role !== 'technician' && <WorkflowProgress order={order}/>}
  <div className="detail-grid"><div><small>تاریخ انجام</small><b>{dateFa(order.workDate)}</b></div><div><small>مدت کار</small><b>{num(order.durationMinutes, 0)} دقیقه · <span dir="ltr">{order.startTime || '—'} — {order.endTime || '—'}</span></b></div><div><small>توقف تولید</small><b>{recordedStopText(order)}</b></div><div><small>موعد</small><b>{dateFa(order.dueDate)}</b></div><div><small>ثبت‌کننده</small><b>{order.createdByName}</b></div></div>
  <PmOrderSheet order={order}/>
  <p className="description">{order.description || 'شرحی ثبت نشده است.'}</p>
  <h3 className="section-title">انجام‌دهندگان</h3>{order.participants.length ? order.participants.map(person => <div className="selected-line" key={person.personId}><span>{person.personName || context.boot.people.find(entry => entry.id === person.personId)?.name}<small className="muted"> · {person.specialty}</small></span><b>{num(person.minutes, 0)} دقیقه</b></div>) : <p className="muted">مجری هنوز گزارش انجام کار ثبت نکرده است.</p>}
  {mayViewGrades(user.role) && !!order.participants.length && <ParticipantGrades order={order} context={context}/>}
  <h3 className="section-title">قطعات مصرفی</h3>{order.parts.length ? order.parts.map(part => <div className="selected-line" key={part.partId}><span>{part.code} — {part.name || context.boot.parts.find(entry => entry.id === part.partId)?.name}</span><b>{num(part.quantity, 6)} {part.unit}</b></div>) : <p className="muted">قطعه‌ای ثبت نشده است.</p>}
  {order.note && <div className="info-note"><b>{order.component}</b><p>{order.note}</p></div>}
  {!!order.checklist?.length && <><h3 className="section-title">چک‌لیست</h3>{order.checklist.map((item, index) => <div className="checklist-display" key={index}><Icon name={item.done ? 'check' : 'orders'} size={16}/>{item.text}</div>)}</>}
  <h3 className="section-title">گردش تأیید</h3>{order.approvals?.length ? <div className="timeline">{order.approvals.map(approval => <div className="timeline-item" key={approval.id}><b>{approval.actorName} · {approval.specialty || statuses[approval.stage] || approval.stage}</b><span className="muted">{dateFa(approval.createdAt, true)} · {approval.decision === 'approve' ? 'تأیید' : 'برگشت'} {(user.role === 'head' || user.role === 'supervisor' && approval.stage === 'supervisor' && approval.specialty === user.specialty) && approval.coefficient != null ? '· ضریب ' + num(approval.coefficient, 12) : ''}</span>{approval.carriedFromApprovalId && <small className="muted">تأیید ثبت‌شدهٔ نسخهٔ {num(approval.carriedFromRevision, 0)} برای نفرات بدون تغییر حفظ شده است{approval.carriedByName ? " · همراه اصلاح " + approval.carriedByName : ""}{approval.carriedAt ? " · " + dateFa(approval.carriedAt, true) : ""}.</small>}{approval.reason && <p>{approval.reason}</p>}</div>)}</div> : <p className="muted">هنوز تصمیمی برای این نسخه ثبت نشده است.</p>}
  {user.role !== 'technician' && !!order.historyTotal && <details className="history" open={historyOpen} onToggle={event => setHistoryOpen(event.currentTarget.open)}><summary>تاریخچه تغییرات ({num(order.historyTotal, 0)})</summary><div className="button-row"><button className="button ghost small" disabled={busy || historyPage <= 1} onClick={() => setHistoryPage(page => Math.max(1, page - 1))}>رویدادهای جدیدتر</button><span>صفحه {num(historyPage, 0)}</span><button className="button ghost small" disabled={busy || !order.historyHasMore} onClick={() => setHistoryPage(page => page + 1)}>رویدادهای قدیمی‌تر</button></div><OrderHistory history={order.history}/></details>}
  <ErrorBox text={actionError} retry={reload}/>
  {approvalBlocked && <ErrorBox text={approvalBlocked}/>}
  {decision && (decision !== 'approve' || canDecide && !approvalBlocked) && <div className="action-panel"><h3>{decision === 'approve' ? supervisorDecision ? 'نمره‌گذاری و تأیید انجام‌دهنده‌های تخصص من' : 'ثبت تأیید نهایی' : 'لغو دستورکار'}</h3>
   {decision === 'approve' && supervisorDecision && <SupervisorGradeInputs order={order} context={context} values={personCoefficients} setValues={setPersonCoefficients} busy={busy}/>}
   {decision === 'approve' && order.decisionStage === 'head' && user.role === 'head' && <HeadGradeInputs order={order} context={context} values={personCoefficients} setValues={setPersonCoefficients} busy={busy}/>}
   <Field label={decision === 'approve' ? 'توضیح / اختیاری' : 'علت — الزامی'}><textarea value={reason} onChange={event => setReason(event.target.value)} rows={2} disabled={busy}/></Field>
   {decision === 'approve' && <p className="grade-form-status" aria-live="polite">{!approvalValid && 'برای فعال‌شدن ثبت تصمیم، همهٔ نمره‌های این مرحله را کامل کنید.'}</p>}
   <div className="button-row"><button className="button primary" disabled={busy || decision !== 'approve' && !reason.trim() || decision === 'approve' && !approvalValid} onClick={() => void act(decision)}>ثبت تصمیم</button><button className="button ghost" onClick={() => setDecision(null)} disabled={busy}>انصراف</button></div>
  </div>}
  <div className="button-row detail-actions">{canEdit && <button className="button secondary" onClick={() => edit(order)} disabled={busy}>ویرایش گزارش</button>}{order.canReviewCorrect === true && user.role === 'supervisor' && !approvalBlocked && <button className="button secondary" disabled={busy} onClick={() => { setDecision(null); setCorrection(true); }}>اصلاح زمان و قطعات</button>}{order.canSubmit && <button className="button primary" onClick={() => void act('submit')} disabled={busy}>ارسال برای تأیید</button>}{canDecide && !approvalBlocked && <button className="button primary" onClick={() => setDecision('approve')} disabled={busy}><Icon name="check" size={18}/>تأیید</button>}{order.canCancel && <button className="button danger" onClick={() => setDecision('cancel')} disabled={busy}>لغو کار</button>}</div>
  {correction && <ReviewCorrection key={order.id + ':' + order.version} order={order} context={context} close={() => setCorrection(false)} saved={() => { setCorrection(false); setDecision(null); setPersonCoefficients({}); setReason(''); reload(); changed(); void refresh().catch(() => {}); }}/>}
 </>}</div></Modal>;
}

export default function Orders(context: PageProps) {
 const [q, setQ] = useState(''), [type, setType] = useState(''), [status, setStatus] = useState(''), [editor, setEditor] = useState<WorkOrder | 'new' | null>(null), [detail, setDetail] = useState(''); const search = useDebounce(q); const [page, setPage] = useState(1); useEffect(() => { setPage(1); }, [search, type, status]); const { data: result, loading, error, reload } = useResource<OrderPage>('/orders?' + new URLSearchParams({ q: search, type, status, paged: 'true', page: String(page), pageSize: '25' }).toString(), { orders: [], total: 0, page: 1, pageSize: 25, totalPages: 0 }); const data = result.orders; const closeEditor = useCallback(() => setEditor(null), []), closeDetail = useCallback(() => setDetail(''), []);
 return <><PageHeader title="دستورکارها" subtitle=""><button className="button primary" onClick={() => setEditor('new')}><Icon name="plus"/>ثبت گزارش کار</button></PageHeader><Suspense fallback={<Loading/>}><ActivityReport context={context}/></Suspense><div className="panel"><div className="toolbar"><SearchInput value={q} onChange={setQ} placeholder="جستجوی عنوان یا دستگاه…"/><select aria-label="نوع کار" value={type} onChange={e => setType(e.target.value)}><option value="">همه ماهیت‌ها</option>{Object.entries(workTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><select value={status} onChange={e => setStatus(e.target.value)} aria-label="وضعیت"><option value="">همه وضعیت‌ها</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button className="icon-button" onClick={reload} aria-label="تازه‌سازی"><Icon name="refresh"/></button></div><ErrorBox text={error} retry={reload}/>{loading ? <Loading/> : <DataTable pagination={false} data={data} rowKey={o => o.id} onRow={o => setDetail(o.id)} empty={<Empty title={q || type || status ? 'کاری با این فیلتر پیدا نشد' : 'نخستین دستورکار را ثبت کنید'} detail="ثبت پیش‌نویس، تخصیص به مجری و ارسال گزارش از همین بخش انجام می‌شود."/>} columns={[{ title: 'عنوان گزارش', cell: o => <><b className="cell-title">{o.title}</b></> }, { title: 'تجهیز / سالن', cell: o => <>{reportEquipment(o) || o.hall}{reportEquipment(o) && o.hall && <small>{o.hall}</small>}</> }, { title: 'ماهیت', cell: o => <Badge type={o.type}/> }, { title: 'وضعیت', cell: o => <Badge status={o.status}/> }, { title: 'تاریخ', cell: o => dateFa(o.workDate) }, { title: 'مدت کار', cell: o => num(o.durationMinutes, 0) + ' دقیقه' }]}/>}<PageControls page={page} total={result.total} change={setPage} busy={loading}/></div>{editor && <OrderEditor context={context} existing={editor === 'new' ? undefined : editor} close={closeEditor} saved={reload}/>} {detail && !editor && <OrderDetail id={detail} context={context} close={closeDetail} changed={reload} edit={o => { setDetail(''); setEditor(o); }}/>}</>;
}

export function AssetHistory({ assetId, close }: { assetId: string; close: () => void }) {
 const [page, setPage] = useState(1); const { data: result, error, loading, reload } = useResource<OrderPage>('/orders?' + new URLSearchParams({ assetId, paged: 'true', page: String(page), pageSize: '25' }), { orders: [], total: 0, page: 1, pageSize: 25, totalPages: 0 }); const data = result.orders;
 return <Modal title="سابقه نگهداری و تعمیرات تجهیز" close={close} wide><div className="modal-body"><ErrorBox text={error} retry={reload}/>{loading ? <Loading/> : <DataTable pagination={false} data={data} rowKey={o => o.id} columns={[{ title: 'کار', cell: o => <><b>{o.title}</b></> }, { title: 'نوع', cell: o => <Badge type={o.type}/> }, { title: 'وضعیت', cell: o => <Badge status={o.status}/> }, { title: 'تاریخ', cell: o => dateFa(o.workDate) }, { title: 'تعمیر', cell: o => num(o.durationMinutes, 0) + ' دقیقه' }, { title: 'توقف تولید', cell: o => recordedStopText(o) }]}/>}<PageControls page={page} total={result.total} change={setPage} busy={loading}/></div></Modal>;
}


