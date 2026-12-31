import {useRef,useState} from 'react';
import {post} from './api';
import {readWorkbook,normalizeCode} from './oeeWorkbook';
import type {OeeWorkbook,WorkbookRow} from './oeeWorkbook';
import {ErrorBox,errorText,num} from './ui';

type Match = {id:string;code:string;name:string;active:boolean;created:boolean};
export type WorkbookSession = {book:OeeWorkbook;matches:Match[]};
type Props = {
 session:WorkbookSession|null; setSession:(session:WorkbookSession|null)=>void;
 select:(line:string,day:string)=>void; changed:()=>void; lock:(value:boolean)=>void;
};

export function WorkbookPanel({session,setSession,select,changed,lock}:Props){
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const [selected,setSelected]=useState<string[]>([]),[filter,setFilter]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const busy=useRef(false);
 const book=session?.book;
 async function run(fn:()=>Promise<void>){
  if(busy.current)return;
  busy.current=true;lock(true);setLoading(true);setError('');
  try{await fn();}catch(e){setError(errorText(e));}
  finally{lock(false);busy.current=false;setLoading(false);}
 }
 function load(file?:File){
  if(!file)return;
  void run(async()=>{
   setSession(null);setSelected([]);setFilter('');
   const data=await readWorkbook(file);
   setSession({book:data,matches:[]});
   setSelected(data.machines.filter(m=>!m.ambiguous).slice(0,100).map(m=>m.code));
  });
 }
 async function connect(){
  if(!book||!session)return;
  const lines=book.machines.filter(m=>!m.ambiguous&&selected.includes(m.code)).map(({code,name})=>({code,name}));
  if(!lines.length||lines.length>100)return;
  if(!window.confirm('برای '+num(lines.length,0)+' دستگاه، کدهای موجود تطبیق داده می‌شوند و فقط دستگاه‌های جدید ساخته می‌شوند. ادامه می‌دهید؟'))return;
  await run(async()=>{
   const result=await post<{items:Match[];created:number}>('/oee/lines/import',{lines});
   setSession({book,matches:[...session.matches.filter(m=>!selected.includes(m.code)),...result.items]});
   setSelected([]);changed();
  });
 }
 const found=new Map(session?.matches.map(m=>[m.code,m]));
 const candidates=book?.machines.filter(m=>!m.ambiguous&&!found.has(m.code))||[];
 const pending=book?.days.flatMap(d=>d.rows.map(row=>({row,date:d.date,day:d.day})))||[];
 return <section className="panel oe-import">
  <div className="oe-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();load(e.dataTransfer.files[0]);}}>
   <div><h2>ورود از اکسل توقفات</h2>
    <p>فایل ماهانه را اینجا رها کنید. نام فایل باید شامل سال و ماه، مثل ۱۴۰۵.۰۸ باشد.</p></div>
   <input ref={input} type="file" hidden accept=".xlsx" aria-label="فایل اکسل توقفات" onChange={e=>{load(e.target.files?.[0]);e.target.value='';}}/>
   <button className="button primary" disabled={loading} onClick={()=>input.current?.click()}>{loading?'در حال بررسی…':'انتخاب فایل'}</button>
  </div>
  <ErrorBox text={error}/>
  {book&&session&&<>
   <div className="oe-tiles">
    <div><span>دستگاه</span><b>{num(book.machines.length,0)}</b></div>
    <div><span>توقف فنی · دقیقه</span><b>{num(book.machines.reduce((n,m)=>n+m.dailyMinutes,0),0)}</b></div>
    <div><span>تعداد خرابی</span><b>{num(book.machines.reduce((n,m)=>n+m.dailyCount,0),0)}</b></div>
    <div><span>موارد بررسی</span><b>{num(book.issues.length,0)}</b></div>
   </div>
   <p>آمار بالا از برگه‌های روزانه است. فایل فقط در همین صفحه می‌ماند. با خروج از بخش، پیش‌نمایش پاک می‌شود.</p>
   {book.issues.length>0&&<details className="oe-issues"><summary>مشاهده مغایرت‌ها و ردیف‌های ناقص</summary><ul>{book.issues.map((msg,i)=><li key={i}>{msg}</li>)}</ul></details>}
   <div className="toolbar"><h3>تطبیق با دستگاه‌های سامانه</h3>
    {candidates.length>0&&<button className="button primary" disabled={loading||!selected.length} onClick={connect}>تطبیق و افزودن {num(selected.length,0)} دستگاه</button>}</div>
   <p>کدهای موجود و برگه‌های قبلی تغییر نمی‌کنند. زمان کارکرد ماهانه به شیفت‌های فرضی تبدیل نمی‌شود.</p>
   <div className="oe-table"><table><thead><tr><th><input type="checkbox" aria-label="انتخاب همه دستگاه‌ها" disabled={loading||!candidates.length} checked={!!selected.length&&selected.length===Math.min(100,candidates.length)} onChange={e=>setSelected(e.target.checked?candidates.slice(0,100).map(m=>m.code):[])}/></th><th>کد</th><th>دستگاه</th><th>توقف (دقیقه)</th><th>خرابی</th><th>کارکرد فایل (دقیقه)</th><th>وضعیت</th></tr></thead>
    <tbody>{book.machines.map(m=>{
     const matched=found.get(m.code), chosen=selected.includes(m.code);
     return <tr key={m.code}><td><input type="checkbox" aria-label={'انتخاب '+m.code} disabled={loading||m.ambiguous||!!matched||(!chosen&&selected.length>=100)} checked={chosen} onChange={()=>setSelected(chosen?selected.filter(c=>c!==m.code):[...selected,m.code])}/></td>
      <td dir="ltr">{m.code}</td><td>{m.name}</td><td>{num(m.dailyMinutes,0)}</td><td>{num(m.dailyCount,0)}</td>
      <td>{m.runtimeMinutes===null?'—':num(m.runtimeMinutes,0)}</td><td>{m.ambiguous?'کد مبهم':!matched?'بررسی نشده':!matched.active?'غیرفعال':matched.created?'افزوده شد':matched.name!==m.name?'موجود · '+matched.name:'موجود'}</td></tr>;
    })}</tbody></table></div>
   <div className="toolbar"><h3>توقفات روزانه</h3><input aria-label="جستجوی توقفات فایل" placeholder="کد دستگاه یا علت" value={filter} onChange={e=>setFilter(e.target.value)}/></div>
   <div className="oe-table"><table><thead><tr><th>روز</th><th>دستگاه</th><th>از</th><th>تا</th><th>دقیقه</th><th>علت</th><th>ورود به شیفت</th></tr></thead>
    <tbody>{pending.filter(({row:r})=>!filter||r.code.includes(normalizeCode(filter))||r.reason.includes(filter)||r.name.includes(filter)).map(({row:r,date,day})=>{
     const line=found.get(r.code);
     return <tr key={date+'-'+r.row}><td>{num(day,0)}</td><td><bdi dir="ltr">{r.code}</bdi> · {r.name}</td><td dir="ltr">{r.rawStart||'—'}</td><td dir="ltr">{r.rawEnd||'—'}</td><td>{r.minutes==null?'—':num(r.minutes,0)}</td><td>{r.reason}</td><td>
      <button className="button secondary small" disabled={loading||!line?.active} onClick={()=>line&&select(line.id,date)}>{r.issues.length?'بررسی مغایرت':'باز کردن روز'}</button></td></tr>;
    })}</tbody></table></div>
  </>}
 </section>;
}

export function FileStops({row,apply,known}:{row:WorkbookRow;apply:(stops:WorkbookRow['events'])=>void;known:(a:string,b:string)=>boolean}){
 const available=row.events.filter(e=>!known(e.start,e.end));
 const blocked=row.issues.length>0||!row.events.length;
 return <div className={blocked?'oe-issues':'oe-file'}>
  <b>توقف‌های فایل در این روز · ردیف {num(row.row,0)}</b>
  <div>{row.rawStart||'—'} ← {row.rawEnd||'—'} · {row.reason}</div>
  {blocked?<><div>{row.issues.join(' · ')}</div><small>اطلاعات را بررسی و زمان صحیح را دستی ثبت کنید.</small></>:
   <div className="toolbar"><span>فقط بازه‌های داخل شیفت انتخاب‌شده اضافه می‌شوند.</span>
    <button className="button secondary small" disabled={!available.length} onClick={()=>apply(available)}>انتقال به فرم این شیفت</button></div>}
 </div>;
}
