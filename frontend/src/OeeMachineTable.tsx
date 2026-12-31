import {num} from './ui';

export type MachineSummary={
 id:string;code:string;name:string;shifts:number;
 metrics:Record<string,number|string|null|string[]>;
};
const columns=[
 ['runMinutes','کارکرد (دقیقه)'],['technicalMinutes','توقف فنی (دقیقه)'],
 ['failureCount','خرابی'],['mttrRestorationMinutes','MTTR (دقیقه)'],
 ['mtbfMinutes','MTBF (دقیقه)'],['technicalAvailability','دسترس‌پذیری (%)'],
 ['technicalStopToRunPercent','توقف به کارکرد (%)'],['total','تولید (عدد)'],
 ['actualRate','سرعت (عدد/دقیقه)'],['performance','کارایی (%)'],
] as const;

function quote(value:string){
 const safe=/^[\s\u200b-\u200f\ufeff]*[=+\-@]/u.test(value)?"'"+value:value;
 return '"'+safe.replace(/"/g,'""')+'"';
}
function exportCsv(machines:MachineSummary[],from:string,to:string){
 const rows=[
  ['کد','دستگاه','شیفت',...columns.map(([,label])=>label)].map(quote),
  ...machines.map(m=>[quote(m.code),quote(m.name),m.shifts,...columns.map(([key])=>{
   const n=m.metrics[key];
   return typeof n==='number'&&Number.isFinite(n)?n:'';
  })])
 ];
 const csv='\ufeff'+rows.map(r=>r.join(',')).join('\r\n');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 link.download='PAK-lines-'+from+'_'+to+'.csv';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),1500);
}

export function MachineTable({machines,from,to}:{machines:MachineSummary[];from:string;to:string}){
 if(!machines.length)return null;
 return <section className="oe-breakdown">
  <div className="toolbar"><h3>عملکرد به تفکیک دستگاه</h3>
   <button type="button" className="button secondary small" onClick={()=>exportCsv(machines,from,to)}>خروجی CSV برای اکسل</button>
  </div>
  <div className="oe-table" tabIndex={0} role="region" aria-label="عملکرد دستگاه‌ها">
   <table><thead><tr><th>دستگاه</th><th>شیفت</th>{columns.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead>
   <tbody>{machines.map(m=><tr key={m.id}><th scope="row">{m.name} <bdi dir="ltr">{m.code}</bdi></th>
    <td>{num(m.shifts,0)}</td>
    {columns.map(([key])=><td key={key} dir="ltr">{typeof m.metrics[key]==='number'?num(Number(m.metrics[key]),2):'—'}</td>)}
   </tr>)}</tbody></table>
  </div>
  <h3>ریز شیفت‌ها</h3>
 </section>;
}
