import { planIssue } from './operationalStatus';
import { passwordMaxLength, passwordMinLength, passwordPolicyError, validNewPassword } from './passwordPolicy';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CatalogSelect, ServerTable, emptyPage } from './Catalog';
import { LocationOptions } from './LocationOptions';
import { post, put } from './api';
import type { Asset, Consumption, LocationArea, PageResult, Part, Plan, User } from './types';
import type { PageProps } from './Orders';
import { AssetHistory, OrderDetail } from './Orders';
import { PartsImport } from './PartsImport';
import { DataTable, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHeader, SearchInput, dateFa, errorText, num, roles, todayIso, useDebounce, useResource } from './ui';

function permitted(role: string) { return ['admin', 'head', 'manager', 'planner'].includes(role); }

export function Assets(context: PageProps) {
 const canManage = permitted(context.user.role);
 const [view, setView] = useState<'equipment' | 'locations'>('equipment');
 const [archived, setArchived] = useState(false);
 const [q, setQ] = useState(''), [hall, setHall] = useState('');
 const [edit, setEdit] = useState<{ asset?: Asset; hall?: string } | null>(null);
 const [assetStatus, setAssetStatus] = useState<Asset | null>(null);
 const [locationEditor, setLocationEditor] = useState<LocationArea | 'new' | null>(null);
 const [history, setHistory] = useState('');
 const search = useDebounce(q);
 const [page, setPage] = useState(1);
 useEffect(() => { setPage(1); }, [search, hall, archived]);
 const equipmentQuery = new URLSearchParams({ q: search, physicalOnly: 'true', ...(hall ? { hall } : {}), active: String(!archived), page: String(page), pageSize: '25' });
 const equipment = useResource<PageResult<Asset>>('/catalog/assets?' + equipmentQuery, emptyPage(), 0, view === 'equipment');
 const locations = useResource<{ items: LocationArea[] }>('/locations', { items: [] }, 0, canManage && view === 'locations');
 const closeEdit = useCallback(() => setEdit(null), []), closeStatus = useCallback(() => setAssetStatus(null), []);
 const closeLocation = useCallback(() => setLocationEditor(null), []), closeHistory = useCallback(() => setHistory(''), []);
 const [showArchivedLocations, setShowArchivedLocations] = useState(false);
 const visibleLocations = locations.data.items.filter(location => showArchivedLocations || location.active);
 const knownAreas = context.boot.locationAreas || [];
 const equipmentAreas = archived
  ? { locations: [...new Set([...context.boot.locations, ...knownAreas.map(area => area.name)])], locationAreas: knownAreas }
  : context.boot;
 const reload = async () => {
  equipment.reload();
  locations.reload();
  try { await context.refresh(); } catch { /* The individual list can still be refreshed. */ }
 };
 return <>
  <PageHeader title="تجهیزات و شناسنامه" subtitle="محل‌ها، تجهیزات و سوابق تعمیرات">
   {canManage && (view === 'locations'
    ? <button className="button primary" onClick={() => setLocationEditor('new')}><Icon name="plus"/>محل جدید</button>
    : <button className="button primary" onClick={() => setEdit({ hall: !archived ? hall : undefined })}><Icon name="plus"/>تجهیز جدید</button>)}
  </PageHeader>
  {canManage && <div className="button-row" aria-label="مدیریت تجهیزات و محل‌ها">
   <button type="button" className={'button ' + (view === 'equipment' ? 'primary' : 'secondary')} aria-pressed={view === 'equipment'} onClick={() => setView('equipment')}>تجهیزات</button>
   <button type="button" className={'button ' + (view === 'locations' ? 'primary' : 'secondary')} aria-pressed={view === 'locations'} onClick={() => setView('locations')}>مدیریت محل‌ها</button>
  </div>}
  {view === 'equipment' ? <div className="panel">
   <div className="toolbar">
    <SearchInput value={q} onChange={setQ} placeholder="جستجوی کد، نام یا خط…"/>
    <select value={hall} onChange={event => setHall(event.target.value)} aria-label="محل">
     <LocationOptions boot={equipmentAreas} selected={hall} placeholder="همهٔ محل‌ها"/>
    </select>
    {canManage && <label className="checkbox"><input type="checkbox" checked={archived} onChange={event => { setArchived(event.target.checked); setHall(''); }}/>تجهیزات بایگانی‌شده</label>}
    {!equipment.loading && <span className="toolbar-note">{num(equipment.data.total, 0)} تجهیز در فهرست</span>}
   </div>
   <ErrorBox text={equipment.error} retry={equipment.reload}/>
   {equipment.loading ? <Loading/> : <ServerTable result={equipment.data} changePage={setPage} rowKey={asset => asset.id} onRow={asset => setHistory(asset.id)}
    empty={<Empty title="تجهیزی پیدا نشد" detail="جستجو یا فیلتر محل را تغییر دهید." icon="assets"/>}
    columns={[
     { title: 'کد / نام تجهیز', cell: asset => <><b>{asset.name}</b><small className="muted mono">{asset.code}</small></> },
     { title: 'محل / خط', cell: asset => <>{asset.hall}<small className="muted">{asset.line || 'بدون خط'}</small></> },
     { title: 'سازنده / مدل', cell: asset => <>{asset.manufacturer || '—'}<small className="muted">{asset.model || '—'}</small></> },
     { title: 'شماره سریال', cell: asset => <span className="mono">{asset.serial || '—'}</span> },
     { title: 'اهمیت', cell: asset => ({ normal: 'تعیین نشده', low: 'کم', medium: 'متوسط', high: 'زیاد', critical: 'بحرانی' }[asset.criticality || ''] || asset.criticality || 'ثبت نشده') },
     { title: 'عملیات', cell: asset => <div className="button-row">
      <button className="button ghost small" onClick={() => setHistory(asset.id)}>سابقه</button>
      {canManage && !archived && <button className="button ghost small" onClick={() => setEdit({ asset })}>ویرایش</button>}
      {canManage && asset.version !== undefined && <button className="button ghost small" onClick={() => setAssetStatus(asset)}>{archived ? 'بازگردانی' : 'بایگانی'}</button>}
     </div> }
    ]}/>}
  </div> : <div className="panel">
   <div className="toolbar">
    <label className="checkbox"><input type="checkbox" checked={showArchivedLocations} onChange={event => setShowArchivedLocations(event.target.checked)}/>نمایش محل‌های بایگانی‌شده</label>
   </div>
   <ErrorBox text={locations.error} retry={locations.reload}/>
   {locations.loading ? <Loading/> : <DataTable data={visibleLocations} rowKey={location => location.name}
    empty={<Empty title="محلی ثبت نشده است" detail="برای ثبت اولین محل، «محل جدید» را انتخاب کنید." icon="assets"/>}
    columns={[
     { title: 'نام محل', cell: location => <b>{location.name}</b> },
     { title: 'محدوده', cell: location => location.scope === 'offsite' ? 'خارج شرکت' : 'داخل شرکت' },
     { title: 'وضعیت', cell: location => location.active ? 'فعال' : 'بایگانی‌شده' },
     { title: 'عملیات', cell: location => <div className="button-row">
      <button className="button ghost small" onClick={() => setLocationEditor(location)}>ویرایش و وضعیت</button>
      {location.active && <button className="button secondary small" onClick={() => setEdit({ hall: location.name })}><Icon name="plus" size={15}/>افزودن تجهیز</button>}
     </div> }
    ]}/>}
  </div>}
  {edit && <AssetEditor context={context} existing={edit.asset} initialHall={edit.hall} close={closeEdit} saved={reload}/>}
  {assetStatus && <AssetStatusDialog asset={assetStatus} restore={archived} close={closeStatus} saved={reload}/>}
  {locationEditor && <LocationEditor existing={locationEditor === 'new' ? undefined : locationEditor} close={closeLocation} saved={reload}/>}
  {history && <AssetHistory assetId={history} close={closeHistory}/>}
 </>;
}

function LocationEditor({ existing, close, saved }: { existing?: LocationArea; close: () => void; saved: () => Promise<void> }) {
 const [name, setName] = useState(existing?.name || '');
 const [scope, setScope] = useState<LocationArea['scope']>(existing?.scope || 'onsite');
 const [active, setActive] = useState(existing?.active ?? true);
 const [busy, setBusy] = useState(false), [error, setError] = useState('');
 async function submit(event: FormEvent) {
  event.preventDefault();
  if (busy) return;
  setBusy(true); setError('');
  try {
   if (existing) await put('/locations', { previousName: existing.name, name: name.trim(), scope, active, version: existing.version });
   else await post('/locations', { name: name.trim(), scope });
   await saved(); close();
  } catch (problem) { setError(errorText(problem)); }
  finally { setBusy(false); }
 }
 return <Modal title={existing ? 'ویرایش محل' : 'افزودن محل'} close={close} locked={busy}>
  <form onSubmit={submit}>
   <div className="modal-body">
    <ErrorBox text={error}/>
    <div className="form-grid">
     <Field label="نام محل"><input required maxLength={100} value={name} onChange={event => setName(event.target.value)}/></Field>
     <Field label="محدوده"><select value={scope} onChange={event => setScope(event.target.value === 'offsite' ? 'offsite' : 'onsite')}><option value="onsite">داخل شرکت</option><option value="offsite">خارج شرکت</option></select></Field>
     {existing && <Field label="وضعیت"><select value={active ? 'active' : 'archived'} onChange={event => setActive(event.target.value === 'active')}><option value="active">فعال</option><option value="archived">بایگانی‌شده</option></select></Field>}
    </div>
    {existing && !active && <p className="info-note">محل از فهرست ثبت جدید کنار می‌رود. سوابق قبلی همراه نام محل قابل مشاهده می‌ماند.</p>}
   </div>
   <div className="modal-footer"><button type="button" className="button ghost" onClick={close} disabled={busy}>انصراف</button><button type="submit" className="button primary" disabled={busy || !name.trim()}>{busy ? 'در حال ذخیره…' : 'ذخیرهٔ محل'}</button></div>
  </form>
 </Modal>;
}

function AssetStatusDialog({ asset, restore, close, saved }: { asset: Asset; restore: boolean; close: () => void; saved: () => Promise<void> }) {
 const [busy, setBusy] = useState(false), [error, setError] = useState('');
 const label = restore ? 'بازگردانی تجهیز' : 'بایگانی تجهیز';
 async function apply() {
  if (busy) return;
  setBusy(true); setError('');
  try {
   await put('/assets/' + encodeURIComponent(asset.id) + '/status', { active: restore, version: asset.version });
   await saved(); close();
  } catch (problem) { setError(errorText(problem)); }
  finally { setBusy(false); }
 }
 return <Modal title={label} close={close} locked={busy}>
  <div className="modal-body">
   <ErrorBox text={error}/>
   <p>{asset.code} · {asset.name}</p>
   <p>{restore ? 'تجهیز دوباره در فهرست انتخاب‌های ثبت جدید قرار می‌گیرد.' : 'تجهیز از فهرست انتخاب‌های ثبت جدید کنار می‌رود و سوابق آن در دسترس می‌ماند.'}</p>
  </div>
  <div className="modal-footer"><button type="button" className="button ghost" onClick={close} disabled={busy}>انصراف</button><button type="button" className="button primary" onClick={() => void apply()} disabled={busy}>{busy ? 'در حال ذخیره…' : label}</button></div>
 </Modal>;
}

function AssetEditor({ context, existing, initialHall, close, saved }: { context: PageProps; existing?: Asset; initialHall?: string; close: () => void; saved: () => Promise<void> }) {
 const [form, set] = useState({ code: existing?.code || '', name: existing?.name || '', hall: existing?.hall || initialHall || '', line: existing?.line || '', manufacturer: existing?.manufacturer || '', model: existing?.model || '', serial: existing?.serial || '', criticality: existing?.criticality || '' });
 const [busy, setBusy] = useState(false), [error, setError] = useState('');
 async function submit(event: FormEvent) {
  event.preventDefault();
  if (busy) return;
  setBusy(true); setError('');
  try {
   if (existing) await put('/assets/' + encodeURIComponent(existing.id), { ...form, version: existing.version });
   else await post('/assets', form);
   await saved(); context.notify('اطلاعات تجهیز ذخیره شد.'); close();
  } catch (problem) { setError(errorText(problem)); }
  finally { setBusy(false); }
 }
 const field = (key: 'code' | 'name' | 'line' | 'manufacturer' | 'model' | 'serial', label: string, required = false) =>
  <Field label={label}><input value={form[key]} required={required} onChange={event => set({ ...form, [key]: event.target.value })}/></Field>;
 return <Modal title={existing ? 'ویرایش تجهیز' : 'افزودن تجهیز'} close={close} locked={busy}>
  <form onSubmit={submit}>
   <div className="modal-body">
    <ErrorBox text={error}/>
    <div className="form-grid">
     {field('code', 'کد تجهیز', true)}{field('name', 'نام تجهیز', true)}
     <Field label="محل"><select value={form.hall} required onChange={event => set({ ...form, hall: event.target.value })}><LocationOptions boot={context.boot} selected={form.hall}/></select></Field>
     {field('line', 'خط')}{field('manufacturer', 'سازنده')}{field('model', 'مدل')}{field('serial', 'شماره سریال')}
     <Field label="اهمیت تجهیز"><select value={form.criticality} onChange={event => set({ ...form, criticality: event.target.value })}><option value="">نامشخص</option><option value="normal">تعیین نشده</option><option value="low">کم</option><option value="medium">متوسط</option><option value="high">زیاد</option><option value="critical">بحرانی</option></select></Field>
    </div>
   </div>
   <div className="modal-footer"><button type="button" className="button ghost" onClick={close} disabled={busy}>انصراف</button><button className="button primary" disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیرهٔ تجهیز'}</button></div>
  </form>
 </Modal>;
}

export function PartsConsumption(context: PageProps) {
 const [tab, setTab] = useState<'parts' | 'consumption'>('parts'), [q, setQ] = useState(''), [edit, setEdit] = useState<Part | 'new' | null>(null);
 const [report, setReport] = useState('');
 const closeReport = useCallback(() => setReport(''), []);
 const [importing, setImporting] = useState(false); const closeImport = useCallback(() => setImporting(false), []);
 const close = useCallback(() => setEdit(null), []), search = useDebounce(q);
 const [page, setPage] = useState(1);
 useEffect(() => { setPage(1); }, [search, tab]);
 const query = new URLSearchParams({ q: search, page: String(page), pageSize: '25' });
 const consumption = useResource<PageResult<Consumption>>('/consumption?' + query, emptyPage(), 0, tab === 'consumption');
 const catalog = useResource<PageResult<Part>>('/catalog/parts?' + query, emptyPage(), 0, tab === 'parts');
 const reload = () => { consumption.reload(); catalog.reload(); };
 return <><PageHeader title="قطعات و مصرف" subtitle="مجموع مصرف تأییدشدهٔ هر کد، همراه سابقهٔ گزارش‌های مربوط به آن">{permitted(context.user.role) && <><button className="button secondary" onClick={() => setImporting(true)}>ورود اکسل انبار</button><button className="button primary" onClick={() => setEdit('new')}><Icon name="plus"/>قطعه جدید</button></>}</PageHeader>
  <div className="info-banner"><Icon name="stock"/><div><b>مصرف تجمعی قطعات</b><span>مقدار هر کد پس از تأیید نهایی گزارش به مجموع مصرف اضافه می‌شود. این سابقه مبنای تحلیل مصرف و تعیین نقطه سفارش در مرحلهٔ بعد است.</span></div></div>
  <div className="panel"><div className="tabs"><button className={tab === 'parts' ? 'active' : ''} onClick={() => { setTab('parts'); setPage(1); }}>قطعات <span>{num(context.boot.catalogCounts?.parts, 0)}</span></button><button className={tab === 'consumption' ? 'active' : ''} onClick={() => { setTab('consumption'); setPage(1); }}>سوابق مصرف</button></div>
   <div className="toolbar"><SearchInput value={q} onChange={setQ} placeholder={tab === 'parts' ? 'جستجوی نام یا کد انبار…' : 'جستجوی نام، کد انبار یا شماره گزارش…'}/><button className="icon-button" aria-label="تازه‌سازی" onClick={reload}><Icon name="refresh"/></button></div>
   {tab === 'parts' ? <><ErrorBox text={catalog.error} retry={catalog.reload}/>{catalog.loading ? <Loading/> : <ServerTable result={catalog.data} changePage={setPage} rowKey={p => p.id} columns={[
    { title: 'کد انبار / نام قطعه', cell: p => <><b>{p.name}</b><small className="mono muted">{p.code}</small></> },
    { title: 'مشخصات', cell: p => p.specification || '—' },
    { title: 'واحد', cell: p => p.unit || 'ثبت نشده' },
    { title: 'بهای واحد — ریال', cell: p => p.unitCost == null ? 'ثبت نشده' : num(p.unitCost, 2) },
    { title: 'مجموع مصرف تأییدشده', cell: p => <b className={p.consumedQuantity != null && p.consumedQuantity > 0 ? 'positive' : 'muted'}>{p.consumedQuantity == null ? '—' : num(p.consumedQuantity, 6)}</b> },
    { title: 'عملیات', cell: p => <div className="button-row"><button className="button ghost small" onClick={() => { setQ(p.code); setTab('consumption'); setPage(1); }}>سوابق مصرف</button>{permitted(context.user.role) && <button className="button ghost small" onClick={() => setEdit(p)}>ویرایش مشخصات</button>}</div> }
   ]} empty={<Empty title="قطعه‌ای پیدا نشد" detail="نام یا کد دیگری جستجو کنید." icon="stock"/>}/>}</> : <><ErrorBox text={consumption.error} retry={consumption.reload}/>{consumption.loading ? <Loading/> : <ServerTable result={consumption.data} changePage={setPage} rowKey={c => c.id} columns={[
    { title: 'کد انبار / قطعه', cell: c => <><b>{c.partName}</b><small className="muted mono">{c.partCode}</small></> },
    { title: 'مقدار مصرف', cell: c => <><b>{num(c.quantity, 6)}</b><small className="muted">{c.unit || 'واحد ثبت نشده'}</small></> },
    { title: 'گزارش کار', cell: c => <button type="button" className="text-button" onClick={() => setReport(c.orderId)}>مشاهده گزارش</button> },
    { title: 'تاریخ انجام کار', cell: c => dateFa(c.executedAt) },
    { title: 'تأییدکننده نهایی', cell: c => c.actorName },
    { title: 'زمان تأیید نهایی', cell: c => dateFa(c.approvedAt, true) }
   ]} empty={<Empty title="مصرف تأییدشده‌ای ثبت نشده" detail="قطعات گزارش‌ها پس از تأیید نهایی در اینجا نمایش داده می‌شوند." icon="stock"/>}/>}</>}
  </div>{edit && <PartEditor context={context} existing={edit === 'new' ? undefined : edit} close={close} saved={reload}/>} {importing && <PartsImport close={closeImport} saved={async () => { reload(); await context.refresh(); }} notify={context.notify}/>}
  {report && <OrderDetail id={report} context={context} close={closeReport} changed={reload} edit={() => {}}/>}
 </>;
}
function PartEditor({ context, existing, close, saved }: { context: PageProps; existing?: Part; close: () => void; saved: () => void }) {
 const [form, set] = useState({ code: existing?.code || '', name: existing?.name || '', specification: existing?.specification || '', unit: existing?.unit || '', unitCost: existing?.unitCost == null ? '' : String(existing.unitCost) }), [busy, setBusy] = useState(false), [error, setError] = useState('');
 return <Modal title={existing ? 'ویرایش مشخصات قطعه' : 'قطعه جدید'} close={close} locked={busy}><form onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); setError(''); try { const body = { ...form, version: existing?.version, unitCost: form.unitCost === '' ? null : Number(form.unitCost) }; if (existing) await put('/parts/' + existing.id, body); else await post('/parts', body); await context.refresh().catch(() => {}); saved(); context.notify('مشخصات قطعه ذخیره شد.'); close(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); } }}><div className="modal-body"><ErrorBox text={error}/><div className="form-grid"><Field label="کد انبار *"><input required value={form.code} onChange={e => set({ ...form, code: e.target.value })}/></Field><Field label="واحد اندازه‌گیری"><input value={form.unit} onChange={e => set({ ...form, unit: e.target.value })} placeholder="عدد، متر، کیلوگرم…"/></Field><Field label="نام قطعه *" wide><input required value={form.name} onChange={e => set({ ...form, name: e.target.value })}/></Field><Field label="مشخصات فنی" wide><textarea rows={2} value={form.specification} onChange={e => set({ ...form, specification: e.target.value })}/></Field><Field label="بهای واحد — واحد پول شرکت"><input type="number" min="0" max="1000000000000" step="0.01" value={form.unitCost} onChange={e => set({ ...form, unitCost: e.target.value })}/></Field></div><p className="info-note">مجموع مصرف از گزارش‌های تأیید نهایی‌شده محاسبه می‌شود؛ ویرایش مشخصات قطعه، مقدار مصرف را تغییر نمی‌دهد.</p></div><div className="modal-footer"><button className="button ghost" type="button" disabled={busy} onClick={close}>انصراف</button><button className="button primary" disabled={busy}>{busy ? 'ذخیره…' : 'ذخیره مشخصات'}</button></div></form></Modal>;
}

export function Plans(context: PageProps) {
 const canEdit = context.user.role === 'head';
 const [page, setPage] = useState(1); const { data: result, error, loading, reload } = useResource<PageResult<Plan>>('/plans?' + new URLSearchParams({ paged: 'true', page: String(page), pageSize: '25' }), emptyPage()); const [edit, setEdit] = useState<Plan | 'new' | null>(null), [busy, setBusy] = useState(false), [generateError, setGenerateError] = useState(''); const close = useCallback(() => setEdit(null), []);
 return <><PageHeader title="برنامه نگهداری پیشگیرانه" subtitle="وضعیت برنامه‌های تقویمی و صدور دستورکار">{(permitted(context.user.role) || context.user.role === 'supervisor') && <><button className="button secondary" disabled={busy} onClick={async () => { setBusy(true); setGenerateError(''); try { await post('/plans/generate', {}); reload(); context.notify('بررسی سررسیدها تمام شد. برنامه‌های دارای خطا را در فهرست بررسی کنید.'); } catch (e) { setGenerateError(errorText(e)); } finally { setBusy(false); } }}><Icon name="refresh"/>{busy ? 'در حال صدور…' : 'صدور کارهای موعدرسیده'}</button>{canEdit && <button className="button primary" onClick={() => setEdit('new')}><Icon name="plus"/>برنامه جدید</button>}</>}</PageHeader><div className="info-banner"><Icon name="plans"/><div><b>دوره تقویمی</b><span>فاصله اجرای این نسخه بر حسب روز است. کارهای صادرشده در بخش دستورکارها به مجری تخصیص می‌یابند.</span></div></div><div className="panel"><ErrorBox text={error || generateError} retry={reload}/>{loading ? <Loading/> : <ServerTable result={result} changePage={setPage} rowKey={p => p.id} columns={[{ title: 'برنامه', cell: p => <><b>{p.title}</b>{p.issue && <div className="negative">{planIssue(p.issue)}</div>}</> }, { title: 'تجهیز', cell: p => p.assetName || context.boot.assets.find(a => a.id === p.assetId)?.name }, { title: 'دوره', cell: p => num(p.intervalDays, 0) + ' روز' }, { title: 'موعد بعدی', cell: p => p.issue === 'invalid-due-date' ? <bdi>{p.nextDueDate || '—'}</bdi> : <span className={p.nextDueDate < todayIso() && p.active ? 'negative' : ''}>{dateFa(p.nextDueDate)}</span> }, { title: 'مجری', cell: p => p.assigneeName || 'تعیین نشده' }, { title: 'وضعیت', cell: p => <span className={'badge ' + (p.active ? 'completed' : 'cancelled')}>{p.active ? 'فعال' : 'غیرفعال'}</span> }, { title: 'عملیات', cell: p => canEdit ? <button className="button ghost small" onClick={() => setEdit(p)}>ویرایش</button> : '—' }]} empty={<Empty title="برنامه دوره‌ای ثبت نشده" detail="تجهیز، دوره، موعد و چک‌لیست را برای صدور منظم کارهای PM مشخص کنید." icon="plans"/>}/>}</div>{edit && <PlanEditor existing={edit === 'new' ? undefined : edit} context={context} close={close} saved={reload}/>}</>;
}
function PlanEditor({ context, existing, close, saved }: { context: PageProps; existing?: Plan; close: () => void; saved: () => void }) {
 const [assetId, setAsset] = useState(existing?.assetId || ''), [title, setTitle] = useState(existing?.title || ''), [intervalDays, setDays] = useState(existing?.intervalDays || 30), [nextDueDate, setDue] = useState(existing?.nextDueDate?.slice(0, 10) || todayIso()), [assigneeId, setAssignee] = useState(existing?.assigneeId || ''), [active, setActive] = useState(existing?.active ?? true), [checklistText, setChecklist] = useState(existing?.checklist?.map(x => x.text).join('\n') || ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
 return <Modal title={existing ? 'ویرایش برنامه PM' : 'برنامه PM جدید'} close={close} locked={busy}><form onSubmit={async e => { e.preventDefault(); if (busy) return; if (!assetId) { setError('تجهیز را انتخاب کنید.'); return; } setBusy(true); setError(''); try { const payload = { version: existing?.version, assetId, title, description: existing?.description || '', intervalDays, nextDueDate, assigneeId: assigneeId || null, active, checklist: checklistText.split('\n').map(x => x.trim()).filter(Boolean).map(text => ({ text, done: false })) }; if (existing) await put('/plans/' + existing.id, payload); else await post('/plans', payload); saved(); context.notify('برنامه نگهداری ذخیره شد.'); close(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); } }}><div className="modal-body"><ErrorBox text={error}/><Field label="تجهیز *"><CatalogSelect kind="assets" value={assetId} onChange={setAsset} fallbackLabel={existing?.assetName} required/></Field><Field label="عنوان برنامه *"><input required value={title} onChange={e => setTitle(e.target.value)}/></Field><div className="form-grid"><Field label="فاصله اجرا — روز *"><input type="number" min="1" max="3660" step="1" required value={intervalDays} onChange={e => setDays(Number(e.target.value))}/></Field><Field label="موعد بعدی — میلادی ISO *" hint={dateFa(nextDueDate)}><input required type="date" min={active ? "2000-01-01" : undefined} max={active ? "9998-12-31" : undefined} value={nextDueDate} onChange={e => setDue(e.target.value)}/></Field></div><Field label="مجری *"><CatalogSelect kind="people" filters={{ active: 'true' }} value={assigneeId} onChange={setAssignee} fallbackLabel={existing?.assigneeName}/></Field><Field label="چک‌لیست — هر بند در یک خط *"><textarea required rows={4} value={checklistText} onChange={e => setChecklist(e.target.value)}/></Field><label className="checkbox"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)}/>برنامه فعال است</label></div><div className="modal-footer"><button className="button ghost" type="button" disabled={busy} onClick={close}>انصراف</button><button className="button primary" disabled={busy}>{busy ? 'ذخیره…' : 'ذخیره برنامه'}</button></div></form></Modal>;
}

export function Users(context: PageProps) {
 const [page, setPage] = useState(1), [q, setQ] = useState(''); const search = useDebounce(q); useEffect(() => { setPage(1); }, [search]); const { data: result, error, loading, reload } = useResource<PageResult<User>>('/users?' + new URLSearchParams({ paged: 'true', q: search, page: String(page), pageSize: '25' }), emptyPage()); const [edit, setEdit] = useState<User | 'new' | null>(null), [reset, setReset] = useState<User | null>(null); const close = useCallback(() => setEdit(null), []), closeReset = useCallback(() => setReset(null), []);
 return <><PageHeader title="کاربران و دسترسی‌ها" subtitle="هویت مستقل از فایل اکسل؛ رمزها و دسترسی‌ها در سرور مدیریت می‌شوند"><button className="button primary" onClick={() => setEdit('new')}><Icon name="plus"/>کاربر جدید</button></PageHeader><div className="panel"><div className="toolbar"><SearchInput value={q} onChange={setQ} placeholder="جستجوی نام یا کد پرسنلی…"/></div><ErrorBox text={error} retry={reload}/>{loading ? <Loading/> : <ServerTable result={result} changePage={setPage} rowKey={u => u.id} columns={[{ title: 'نام / کد پرسنلی', cell: u => <><b>{u.name}</b><small className="muted mono">{u.code}</small></> }, { title: 'نقش', cell: u => roles[u.role] || u.role }, { title: 'تخصص', cell: u => u.specialty || '—' }, { title: 'وضعیت', cell: u => <span className={'badge ' + (u.active ? 'completed' : 'cancelled')}>{u.active ? 'فعال' : 'غیرفعال'}</span> }, { title: 'عملیات', cell: u => <div className="button-row"><button className="button ghost small" onClick={() => setEdit(u)}>ویرایش</button><button className="button ghost small" onClick={() => setReset(u)}>بازنشانی رمز</button></div> }]}/>}</div>{edit && <UserEditor existing={edit === 'new' ? undefined : edit} context={context} close={close} saved={reload}/>} {reset && <ResetPassword user={reset} context={context} close={closeReset}/>}</>;
}
function UserEditor({ context, existing, close, saved }: { context: PageProps; existing?: User; close: () => void; saved: () => void }) {
 const [form, set] = useState({ code: existing?.code || '', name: existing?.name || '', role: existing?.role || 'technician', specialty: existing?.specialty || '', active: existing?.active ?? true, password: '' }), [busy, setBusy] = useState(false), [error, setError] = useState('');
 return <Modal title={existing ? 'ویرایش کاربر' : 'کاربر جدید'} close={close} locked={busy}><form onSubmit={async e => { e.preventDefault(); if (busy) return; if ((!existing || form.password) && !validNewPassword(form.password)) { setError(passwordPolicyError); return; } setBusy(true); setError(''); try { const payload = { ...form, version: existing?.version, password: form.password || undefined }; if (existing) await put('/users/' + existing.id, payload); else await post('/users', payload); await context.refresh().catch(() => {}); saved(); context.notify('اطلاعات کاربر ذخیره شد.'); close(); } catch (x) { setError(errorText(x)); } finally { setBusy(false); } }}><div className="modal-body"><ErrorBox text={error}/><div className="form-grid"><Field label="کد پرسنلی *"><input required value={form.code} onChange={e => set({ ...form, code: e.target.value })}/></Field><Field label="نام و نام خانوادگی *"><input required value={form.name} onChange={e => set({ ...form, name: e.target.value })}/></Field><Field label="نقش"><select value={form.role} onChange={e => set({ ...form, role: e.target.value as User['role'] })}>{Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field><Field label="تخصص"><input list="specialty-options" value={form.specialty} onChange={e => set({ ...form, specialty: e.target.value })}/><datalist id="specialty-options">{context.boot.specialties.map(s => <option key={s} value={s}/>)}</datalist></Field>{!existing && <Field label="رمز اولیه — ۱۲ تا ۲۰۰ نویسه *" wide><input type="password" autoComplete="new-password" required minLength={passwordMinLength} maxLength={passwordMaxLength * 2} value={form.password} onChange={e => set({ ...form, password: e.target.value })}/></Field>}</div><label className="checkbox"><input type="checkbox" checked={form.active} onChange={e => set({ ...form, active: e.target.checked })}/>کاربر فعال است</label><div className="info-note">مدیر سامانه مدیریت کاربران و تنظیمات را انجام می‌دهد؛ تصمیم حرفه‌ای گردش کار با نقش سرپرست، کارشناس نت یا رئیس انجام می‌شود.</div></div><div className="modal-footer"><button className="button ghost" type="button" disabled={busy} onClick={close}>انصراف</button><button className="button primary" disabled={busy}>{busy ? 'ذخیره…' : 'ذخیره کاربر'}</button></div></form></Modal>;
}
function ResetPassword({ user, context, close }: { user: User; context: PageProps; close: () => void }) {
 const [password, setPassword] = useState(''), [confirm, setConfirm] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
 return <Modal title={'بازنشانی رمز ' + user.name} close={close} locked={busy}><form onSubmit={async e => { e.preventDefault(); if (busy) return; if (!validNewPassword(password)) { setError(passwordPolicyError); return; } if (password !== confirm) { setError('تکرار رمز مطابقت ندارد.'); return; } setBusy(true); setError(''); try { await post('/users/' + user.id + '/reset-password', { password }); context.notify('رمز کاربر بازنشانی شد.'); close(); if (user.id === context.user.id) window.dispatchEvent(new Event('pak:password-changed')); } catch (x) { setError(errorText(x)); } finally { setBusy(false); } }}><div className="modal-body"><ErrorBox text={error}/><Field label="رمز جدید — ۱۲ تا ۲۰۰ نویسه"><input type="password" required minLength={passwordMinLength} maxLength={passwordMaxLength * 2} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}/></Field><Field label="تکرار رمز جدید"><input type="password" required minLength={passwordMinLength} maxLength={passwordMaxLength * 2} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)}/></Field></div><div className="modal-footer"><button className="button ghost" type="button" disabled={busy} onClick={close}>انصراف</button><button className="button primary" disabled={busy}>{busy ? 'ذخیره…' : 'بازنشانی رمز'}</button></div></form></Modal>;
}


