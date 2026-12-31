import { useCallback, useEffect, useState } from 'react';
import { CatalogSelect, PageControls, emptyPage } from './Catalog';
import { JalaliDate } from './JalaliDate';
import type { PageProps } from './Orders';
import { mayViewPmArchive } from './permissions';
import { archiveCalendar, archivePath, archiveSlot, archiveStatus, archiveStatuses, archiveWeeks, emptyArchiveFilters } from './pmArchiveModel';
import { pmMonths } from './pmSchedule';
import type { PmArchiveDetail, PmArchiveEntry, PmArchiveFilters, PmArchivePage } from './pmArchiveModel';
import PmArchiveDocument from './PmArchiveDocument';
import { Empty, ErrorBox, Field, Icon, Loading, Modal, SearchInput, dateFa, num, todayIso, useDebounce, useResource } from './ui';
import './pm-archive.css';

import type { RegistryForm } from './PmRegistry';
type Props = { context: PageProps; form?: RegistryForm };

export default function PmArchive({ context, form }: Props) {
 if (!mayViewPmArchive(context.user.role)) return <Empty title="دسترسی به بایگانی مجاز نیست" icon="lock"/>;
 if (form && !form.templateId?.trim()) return <Empty title="شناسهٔ برگه مشخص نیست" icon="warning"/>;
 return <ArchiveList key={context.user.role+':'+(form?.templateId||'')} context={context} form={form}/>;
}
function ArchivePeriod({ filters, counts, update }: {
 filters: PmArchiveFilters; counts?: number[] | null; update: (patch: Partial<PmArchiveFilters>) => void;
}) {
 const [current] = useState(() => archiveCalendar(todayIso()));
 const monthly = !!filters.scheduledMonth;
 const month = Number(filters.scheduledMonth || current.scheduledMonth);
 const value = filters.scheduledYear || current.scheduledYear;
 const [years] = useState(() => {
  const latest = Number(current.scheduledYear);
  const format = new Intl.NumberFormat('fa-IR', { useGrouping: false });
  return Array.from({ length: Math.max(1, latest - 1299) }, (_, i) => <option value={latest - i} key={i}>{format.format(latest - i)}</option>);
 });
 const sum = counts?.reduce((total, count) => total + count, 0);
 return <section className="pm-archive-period" aria-label="هفتهٔ برنامه">
  <div className="pm-archive-month">
   <Field label="سال برنامه"><select value={value} onChange={event => update({ scheduledYear: event.target.value, scheduledMonth: String(month), scheduledWeek: '' })}>
    {years}
   </select></Field>
   <Field label="ماه برنامه"><select value={monthly ? month : ''} onChange={event => update({ scheduledYear: value, scheduledMonth: event.target.value, scheduledWeek: '' })}>
    {!monthly && <option value="" disabled>انتخاب ماه</option>}
    {pmMonths.map((name, i) => <option value={i + 1} key={name}>{name}</option>)}
   </select></Field>
  </div>
  <div className="pm-archive-weeks" role="group" aria-label="انتخاب هفته">
   {['کل ماه', ...archiveWeeks.map(week => 'هفتهٔ ' + week + ' ' + pmMonths[month - 1])].map((label, index) => {
    const week = index ? String(index) : '';
    const count = index ? counts?.[index - 1] : sum;
    return <button type="button" key={week} aria-pressed={monthly && filters.scheduledWeek === week}
     onClick={() => update({ scheduledYear: value, scheduledMonth: String(month), scheduledWeek: week })}>
     {label}{monthly && <b>{count == null ? '—' : num(count, 0)}</b>}
    </button>;
   })}
   <button type="button" aria-pressed={!monthly} onClick={() => update({ scheduledYear: '', scheduledMonth: '', scheduledWeek: '' })}>همهٔ ماه‌ها</button>
  </div>
 </section>;
}
function ArchiveList({ context, form }: Props) {
 const planner = !form && context.user.role === 'planner';
 const [filters, setFilters] = useState(() => ({ ...emptyArchiveFilters(), ...(form ? {} : archiveCalendar(todayIso())), status: 'completed' }));
 const [page, setPage] = useState(1), [selected, setSelected] = useState('');
 // Apply filters as one value: changing search while on a later page never fetches that later page.
 const applied = useDebounce(filters, 220), [previousFilters, setPreviousFilters] = useState(applied);
 const effectivePage = previousFilters === applied ? page : 1;
 useEffect(() => { if (previousFilters !== applied) { setPreviousFilters(applied); setPage(1); } }, [applied, previousFilters]);
 const invalidRange = !!(applied.from && applied.to && applied.from > applied.to);
 const records = useResource<PmArchivePage>(archivePath(applied, effectivePage, form?.templateId), emptyPage(), 0, !invalidRange);
 const change = <K extends keyof PmArchiveFilters>(name: K, value: PmArchiveFilters[K]) => setFilters(current => ({ ...current, [name]: value }));
 const close = useCallback(() => setSelected(''), []);
 const filtered = !!(filters.q || filters.hall || filters.assetId || filters.personId || filters.from || filters.to || filters.scheduledMonth || filters.status !== 'completed');
 const loading = filters !== applied || records.loading;
 useEffect(() => { if (!records.loading && !records.error && records.updatedAt && records.data.page === effectivePage && effectivePage > Math.max(1, records.data.totalPages)) setPage(Math.max(1, records.data.totalPages)); }, [records.loading, records.error, records.updatedAt, records.data.page, records.data.totalPages, effectivePage]);
 return <div className="pm-archive">
  <div className="pm-archive-heading"><div><h2><Icon name="imports"/>{form?.title || 'بایگانی برگه‌های انجام‌شده'}</h2>
   <p>{form ? [form.hall, form.specialty, form.periodLabel||form.period, form.formCode].filter(Boolean).join(' · ') :
     'هر برگه در هفتهٔ تعیین‌شده در برنامه بایگانی می‌شود، حتی اگر دیرتر انجام شود.'}</p></div><button type="button" className="button secondary small" disabled={loading || invalidRange} onClick={records.reload}><Icon name="refresh" size={16}/>تازه‌سازی</button></div>
  <ArchivePeriod filters={filters} counts={loading || invalidRange || records.error ? null : records.data.weekCounts} update={patch => setFilters(current => ({ ...current, ...patch }))}/>
  <div className="pm-archive-search"><SearchInput value={filters.q} onChange={value => change('q', value)} placeholder={form?"شماره، دستگاه یا انجام‌دهنده…":"جستجوی برگه، شماره، دستگاه یا انجام‌دهنده…"}/>{!form&&<Field label="سالن"><select value={filters.hall} onChange={event => { change('hall', event.target.value); change('assetId', ''); }}><option value="">همهٔ سالن‌ها</option>{context.boot.locations.map(hall => <option key={hall} value={hall}>{hall}</option>)}</select></Field>}
   {planner ? <Field label="وضعیت نسخه"><select value={filters.status} onChange={event => change('status', event.target.value)}><option value="">همهٔ وضعیت‌ها</option>{Object.entries(archiveStatuses).filter(([key]) => !['supervisor', 'head'].includes(key)).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></Field> : <span className="pm-archive-final">برگه‌های دارای تأیید نهایی</span>}
  </div>
  <details className="pm-archive-advanced"><summary><Icon name="search" size={16}/>جستجوی دقیق با دستگاه، مجری و تاریخ</summary><div className="pm-archive-filter-grid"><Field label="دستگاه"><CatalogSelect kind="assets" value={filters.assetId} onChange={value => change('assetId', value)} filters={filters.hall ? { hall: filters.hall } : {}} placeholder="همهٔ دستگاه‌ها / جستجوی نام یا کد"/></Field><Field label="انجام‌دهنده"><CatalogSelect kind="people" value={filters.personId} onChange={value => change('personId', value)} filters={{ role: 'technician' }} placeholder="همهٔ انجام‌دهندگان / جستجوی نام"/></Field><ArchiveDate label="از تاریخ انجام (شمسی)" value={filters.from} change={value => change('from', value)}/><ArchiveDate label="تا تاریخ انجام (شمسی)" value={filters.to} change={value => change('to', value)}/></div></details>
  <div className="pm-archive-list-summary"><span role="status">{invalidRange ? 'بازهٔ تاریخ را اصلاح کنید.' : loading ? 'در حال جستجو…' : num(records.data.total, 0) + (filters.status === 'completed' ? ' برگهٔ تأییدشده' : ' نسخهٔ ثبت‌شده')}</span>{filtered && <button type="button" className="text-button" onClick={() => { setFilters({ ...emptyArchiveFilters(), status: 'completed' }); setPage(1); }}>پاک کردن فیلترها</button>}</div>
  <ErrorBox text={invalidRange ? 'تاریخ آغاز بازه باید قبل از تاریخ پایان یا برابر آن باشد.' : records.error} retry={invalidRange ? undefined : records.reload}/>
  {!invalidRange && (loading ? <Loading/> : records.error ? null : records.data.items.length ? <div className="pm-archive-records">{records.data.items.map(entry => <ArchiveCard key={entry.id} entry={entry} open={() => setSelected(entry.id)}/>)}</div> : <Empty title={filtered ? 'برگه‌ای با این مشخصات پیدا نشد' : 'هنوز برگه‌ای تأیید نهایی نشده است'} detail={filtered ? 'هفته، ماه یا فیلترهای جستجو را تغییر دهید.' : 'پس از تأیید نهایی، برگهٔ تکمیل‌شده در این بخش در دسترس است.'} icon="imports"/>)}
  {!invalidRange && <PageControls page={effectivePage} total={records.data.total} change={setPage} busy={loading}/>}
  {selected && <ArchiveDetail key={selected} id={selected} close={close} select={setSelected}/>}
 </div>;
}
function ArchiveDate({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
 return <div className="field"><label className="checkbox"><input type="checkbox" checked={!!value} onChange={event => change(event.target.checked ? todayIso() : '')}/>{label}</label><JalaliDate value={value || todayIso()} onChange={change} disabled={!value}/></div>;
}
export function ArchiveCard({ entry, open }: { entry: PmArchiveEntry; open: () => void }) {
 const corrected = entry.evidenceSource === 'supervisor-correction-snapshot';
 return <article className="pm-archive-record"><div className="pm-archive-record-title"><span className="pm-archive-record-icon"><Icon name="audit" size={23}/></span><div><h3>{entry.title}</h3><p>{corrected ? 'نسخهٔ اصلاح سرپرست' : 'نسخهٔ ارسال'} {num(entry.workflowRevision, 0)} · {entry.hall}{entry.specialty ? ' · ' + entry.specialty : ''}</p></div><span className={'pm-archive-status ' + entry.status}>{archiveStatus(entry.status)}</span></div>{archiveSlot(entry) && <p className="pm-archive-schedule">{archiveSlot(entry)}{entry.scheduledStart && <> · شروع بازدید {dateFa(entry.scheduledStart)}</>}</p>}<dl><div><dt>انجام‌دهنده</dt><dd>{entry.performerName || 'ثبت نشده'}</dd></div><div><dt>تاریخ انجام</dt><dd>{dateFa(entry.workDate)}</dd></div><div><dt>دستگاه</dt><dd>{entry.assetName} <small><bdi>{entry.assetCode}</bdi></small></dd></div><div><dt>{corrected ? 'زمان اصلاح سرپرست' : 'زمان ارسال'}</dt><dd>{dateFa(entry.submittedAt, true)}</dd></div></dl><button type="button" className="button secondary small" onClick={open}>مشاهدهٔ برگه و مسیر تأیید<Icon name="arrow" size={16}/></button></article>;
}
function ArchiveDetail({ id, close, select }: { id: string; close: () => void; select: (id: string) => void }) {
 const record = useResource<PmArchiveDetail | null>('/pm/archive/' + encodeURIComponent(id), null);
 return <Modal title="برگهٔ بایگانی‌شدهٔ PM" close={close} wide><div className="modal-body pm-archive-detail">{record.loading ? <Loading/> : record.error ? <ErrorBox text={record.error} retry={record.reload}/> : record.data && <><div className="pm-archive-detail-tools pm-archive-hide-print"><p>نسخهٔ ثبت‌شده · فقط خواندنی</p><button type="button" className="button secondary small" onClick={() => window.print()}><Icon name="reports" size={16}/>چاپ همین نسخه</button></div><PmArchiveDocument detail={record.data} openRevision={select}/>{record.data.revisions.length > 1 && <details className="pm-archive-revisions pm-archive-hide-print"><summary>نسخه‌های ثبت‌شدهٔ همین برگه ({num(record.data.revisionsTotal ?? record.data.revisions.length, 0)})</summary>{record.data.revisionsHasMore && <p>۵۰ نسخهٔ آخر نمایش داده می‌شود. برای یافتن نسخه‌های قدیمی‌تر، شمارهٔ همین برگه را در فهرست بایگانی جستجو کنید.</p>}{record.data.revisions.map(revision => <button key={revision.id} type="button" className="button ghost small" aria-current={revision.id === id ? 'true' : undefined} disabled={revision.id === id} onClick={() => select(revision.id)}>{revision.evidenceSource === 'supervisor-correction-snapshot' ? 'نسخهٔ اصلاح سرپرست' : 'نسخهٔ ارسال'} {num(revision.workflowRevision, 0)} · {dateFa(revision.submittedAt, true)} · {archiveStatus(revision.status)}</button>)}</details>}</>}</div><div className="modal-footer pm-archive-hide-print"><button type="button" className="button ghost" onClick={close}>بستن برگه</button></div></Modal>;
}
