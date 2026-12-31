import {PmCalendarContext} from './pmCalendarContext';
import {memo, useContext, useMemo, useState} from 'react';
import {pmMonths} from './pmSchedule';
import './pm-master-calendar.css';

const teams = ['برق','مکانیک','تاسیسات'];
const teamLabel = (u:string)=>u==='تاسیسات'?'تأسیسات · انرژی':u;
const weekNumbers = Array.from({length:48},(_,index)=>index+1);
const fa = (n:number)=>String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[+d]);
const normalized = (s:string)=>s.toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s‌]/g,'');
type Master = {
  row:number; code:string; name:string; hall:string; label:string; weeks:number|null;
  units:string[]; slots:number[]; issue:string; note:string;
};
type Link = {row:number; templateId:string; unit:string; weeks:number; code:string; slots:number[]; hall?:string};
type Entry = Master & {links:Link[]; search:string; color:string};
const text = (value:unknown)=>typeof value==='string' && value.length<=300;
const ordered = (slots:number[])=>Array.isArray(slots)&&slots.length<=48&&slots.every((s,i)=>
  Number.isInteger(s)&&s>0&&s<=48&&(!i||s>slots[i-1]));
const color = (u:string[])=>u.length===2?'both':u[0]==='برق'?'electrical':u[0]==='مکانیک'?'mechanical':'energy';

export function readMasterCalendar(input:unknown):Entry[]{
  const data = input as {format?:string; master?:Master[]; rows?:Link[]};
  if(data?.format!=='PAK-PM48-v1'||!Array.isArray(data.master)||!data.master.length||
      data.master.length>1000||!Array.isArray(data.rows)||data.rows.length>2000) throw Error();
  const ids=new Set<number>(), byRow=new Map<number,Link[]>(), seen=new Set<string>(), repeated=new Set<string>();
  for(const item of data.rows){
    if(!item||!Number.isSafeInteger(item.row)||!teams.includes(item.unit)||!text(item.code)||
       !ordered(item.slots)||typeof item.templateId!=='string'||!/^[a-f0-9]{24}$/.test(item.templateId))throw Error();
    if(seen.has(item.templateId))repeated.add(item.templateId);
    seen.add(item.templateId);
    const links=byRow.get(item.row)??[];
    links.push(item);byRow.set(item.row,links);
  }
  return data.master.map(r=>{
    if(!r||!Number.isSafeInteger(r.row)||r.row<1||r.row>1048576||ids.has(r.row)||
       ![r.name,r.code,r.label,r.hall,r.issue,r.note].every(text)||!r.name.trim()||!r.hall.trim()||
       (r.weeks!==null&&(!Number.isInteger(r.weeks)||r.weeks<1||r.weeks>480))||!ordered(r.slots)||
       !Array.isArray(r.units)||r.units.length>2||r.units.some(u=>!teams.includes(u))||
       new Set(r.units).size!==r.units.length||(r.units.length===2&&r.units.includes('تاسیسات'))||
       (r.slots.length>0&&r.units.length===0))throw Error();
    ids.add(r.row);
    const candidates=byRow.get(r.row)??[];
    const links=candidates.filter(l=>!r.issue&&!r.note&&r.code&&r.weeks&&l.weeks===r.weeks&&
      l.code===r.code&&r.units.includes(l.unit)&&(!l.hall||l.hall===r.hall)&&!repeated.has(l.templateId)&&
      candidates.filter(c=>c.unit===l.unit).length===1&&l.slots.length===r.slots.length&&
      l.slots.every((s,i)=>s===r.slots[i])&&l.slots.length===48/l.weeks&&l.slots[0]<=l.weeks&&
      l.slots.every((s,i)=>s===l.slots[0]+i*l.weeks));
    return {...r,links,color:color(r.units),search:normalized([r.name,r.code,r.label,r.hall,r.row].join(' '))};
  });
}

const Line=memo(function Line({item,selected,toggle}:{item:Entry;selected:boolean;toggle:(id:number)=>void}){
  const label=item.units.map(teamLabel).join(' و ');
  const filled=new Set(item.slots);
  return <tr className={selected?'is-picked':''} onClick={()=>toggle(item.row)}>
    <th scope="row" className="mc-equipment">
      <button type="button" aria-expanded={selected} title={item.name}>
        <strong>{item.name}</strong>
        <span>{fa(item.row)} · {item.hall} {item.code&&<>· <bdi dir="ltr">{item.code}</bdi></>}</span>
      </button>
    </th>
    <td className="mc-period">{item.label||'—'}<small>{label||'نامشخص'}</small>
      {(item.issue||item.note)&&<span className="mc-alert">{item.issue||'یادداشت'}</span>}</td>
    {weekNumbers.map(n=><td key={n} className={filled.has(n)?'mc-fill mc-'+item.color:''}
      title={filled.has(n)?'هفتهٔ '+fa(n)+' · '+label:undefined}>
      {filled.has(n)&&<span aria-label={label}>●</span>}
    </td>)}
  </tr>;
});

export default function PmMasterCalendar({openTemplate,openPlan}:{openTemplate:(id:string)=>void;openPlan:(id:string)=>void}){
  const {input,setInput}=useContext(PmCalendarContext);
  const rows=useMemo(()=>input?readMasterCalendar(input):[],[input]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [query,setQuery]=useState(''),[hall,setHall]=useState(''),[team,setTeam]=useState('');
  const [review,setReview]=useState(false),[selected,setSelected]=useState(0),[expanded,setExpanded]=useState(false);
  const halls=useMemo(()=>[...new Set(rows.map(r=>r.hall))],[rows]);
  const filtered=useMemo(()=>{
    const q=normalized(query);
    return rows.filter(r=>(!q||r.search.includes(q))&&(!hall||r.hall===hall)&&
      (!team||(team==='both'?r.units.length===2:r.units.includes(team)))&&(!review||r.issue||r.note));
  },[rows,query,hall,team,review]);
  const current=filtered.find(r=>r.row===selected);
  const toggle=useMemo(()=>(id:number)=>setSelected(prev=>prev===id?0:id),[]);
  function reset(){
    setQuery('');setHall('');setTeam('');setReview(false);setSelected(0);
  }
  return <details className="pm-master-calendar" onToggle={e=>setExpanded(e.currentTarget.open)}>
    <summary>مشاهدهٔ تقویم مرجع اکسل</summary>
    <div className="mc-file">
      <label className="mc-load">{busy?'در حال بررسی…':rows.length?'تغییر فایل مرجع':'انتخاب فایل مرجع'} <input type="file" accept=".json,application/json" disabled={busy}
        aria-label="انتخاب فایل تقویم مرجع" onChange={async e=>{
          const file=e.target.files?.[0];e.target.value='';if(!file)return;
          setBusy(true);setError(false);setInput(null);reset();
          try{
            if(file.size>1024*1024)throw Error();
            const parsed=JSON.parse(await file.text());
            readMasterCalendar(parsed);setInput(parsed);
          }catch{setError(true);}
          finally{setBusy(false);}
        }}/></label>
      <span><bdi dir="ltr">PM48-reference.json</bdi> {rows.length?'· مرجع «کل سالنها» باز است. تغییرات فقط پس از بررسی و ثبت هر برگه اعمال می‌شوند.':'· فقط در این صفحه خوانده می‌شود.'}</span>
    </div>
    {error&&<p className="mc-alert" role="alert">فایل مرجع معتبر نیست. نسخهٔ کامل شامل جدول هفته‌ها را انتخاب کنید.</p>}
    {expanded&&rows.length>0&&<>
      <div className="mc-filters">
        <input type="search" value={query} aria-label="جست‌وجو در تقویم مرجع" placeholder="نام، کد، دوره یا ردیف اکسل" onChange={e=>setQuery(e.target.value)}/>
        <select value={hall} aria-label="سالن مرجع" onChange={e=>setHall(e.target.value)}>
          <option value="">همهٔ سالن‌ها</option>{halls.map(h=><option key={h}>{h}</option>)}
        </select>
        <select value={team} aria-label="واحد مرجع" onChange={e=>setTeam(e.target.value)}>
          <option value="">همهٔ واحدها</option>{teams.map(u=><option key={u} value={u}>{teamLabel(u)}</option>)}
          <option value="both">فقط برق و مکانیک مشترک</option>
        </select>
        <label><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/> فقط مغایرت و یادداشت</label>
        <button type="button" className="button ghost small" onClick={reset}>پاک کردن فیلترها</button>
      </div>
      <div className="mc-legend">
        <strong>{fa(filtered.length)} از {fa(rows.length)} ردیف</strong>
        <span><i className="mc-electrical"/>برق</span><span><i className="mc-mechanical"/>مکانیک</span>
        <span><i className="mc-both"/>برق و مکانیک</span><span><i className="mc-energy"/>تأسیسات · انرژی</span>
      </div>
      {current?<div className="mc-detail" aria-live="polite">
        <strong>ردیف {fa(current.row)} · {current.name} · {current.label||'بدون دوره'}</strong>
        <span>هفته‌ها · {current.slots.map(fa).join('، ')||'بدون علامت'}</span>
        {(current.issue||current.note)&&<span className="mc-alert">{[current.issue,current.note].filter(Boolean).join(' · ')}</span>}
        {current.units.map(unit=>{
          const match=current.links.find(l=>l.unit===unit);
          return match?<span key={unit}><button type="button" className="button outline small" key={unit}
             onClick={()=>openTemplate(match.templateId)}>برگهٔ {teamLabel(unit)}</button> <button type="button" className="button outline small" onClick={()=>openPlan('plan-'+match.templateId)}>زمان‌بندی {teamLabel(unit)}</button></span>:
             <span key={unit}>{teamLabel(unit)} · نیازمند بررسی تطبیق</span>;
        })}
        <button type="button" className="button ghost small" onClick={()=>setSelected(0)}>بستن جزئیات</button>
      </div>:<p>{filtered.length?'برای بررسی هفته‌ها و برگه‌های مرتبط، یک ردیف را انتخاب کنید.':'ردیفی با این فیلترها یافت نشد.'}</p>}
      {!!filtered.length&&<div className="mc-scroll" role="region" aria-label="جدول ۴۸ هفته‌ای کل سالن‌ها" tabIndex={0} dir="rtl">
        <table className="mc-table"><thead>
          <tr><th rowSpan={2} className="mc-equipment">نام تجهیز · ردیف اکسل</th><th rowSpan={2} className="mc-period">دوره و واحد</th>
            {pmMonths.map(m=><th key={m} scope="colgroup" colSpan={4}>{m}</th>)}</tr>
          <tr>{weekNumbers.map(n=><th key={n} scope="col">{fa(n)}</th>)}</tr>
        </thead><tbody>
          {filtered.map(item=><Line key={item.row} item={item} selected={selected===item.row} toggle={toggle}/>)}
        </tbody></table>
      </div>}
    </>}
  </details>;
}
