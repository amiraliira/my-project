import {lazy, Suspense, useState} from 'react';
import {Icon, Modal, Loading, dateFa, num, useResource} from './ui';
import type {PageProps} from './Orders';
import './pm-release.css';

const WeeklyIssue = lazy(()=>import('./PmWeeklyIssue'));
const PlanEditor = lazy(()=>import('./PmWorkspace').then(m=>({default:m.PlanWorkspace})));
type Week = {startDate:string; week:number; month:number; ready:number; issued:number; blocked:number};
type Summary = {current:Week;previous:Week;upcoming:Week};

export default function PmRelease({context,changed,revision=0}:{context:PageProps;changed:()=>void;revision?:number}) {
 const [selected,setSelected]=useState<string|null>(null);
 const [plan,setPlan]=useState('');
 const enabled=context.user.role==='head';
 const report=useResource<Summary|null>('/pm/weekly-issue-summary?refresh='+revision,null,120000,enabled);
 if (!enabled) return null;
 const data=report.data;
 function update(){changed();}
 return <section className="pm-release" aria-label="صدور هفتگی برگه‌های PM">
   <div className="pr-label"><Icon name="plans" size={20}/><b>صدور هفتگی PM</b>
    {data&&<span>از شنبه {dateFa(data.current.startDate)}</span>}</div>
   {data&&<div className="pr-stats">
    <strong>{num(data.current.ready,0)} آمادهٔ صدور</strong>
    <span>{num(data.current.issued,0)} صادرشده</span>
    {data.current.blocked>0&&<span>{num(data.current.blocked,0)} نیازمند بررسی</span>}
    {data.previous.ready>0&&<button className="text-button" onClick={()=>setSelected(data.previous.startDate)}>
      {num(data.previous.ready,0)} جامانده از هفتهٔ قبل</button>}
    {data.upcoming.ready>0&&<button className="text-button" onClick={()=>setSelected(data.upcoming.startDate)}>
      {num(data.upcoming.ready,0)} روزشمارِ سررسیدشده</button>}
   </div>}
   {report.error&&<button className="text-button" onClick={report.reload}>دریافت دوبارهٔ آمار</button>}
   <button className="button primary small" onClick={()=>setSelected('')}>بررسی و صدور<Icon name="arrow" size={15}/></button>
   {selected!==null&&!plan&&<Modal title="صدور هفتگی برگه‌های PM" wide close={()=>{setSelected(null);report.reload();}}>
    <Suspense fallback={<Loading/>}><WeeklyIssue context={context} onIssued={update} openPlan={setPlan}
     initialDate={selected} onDateChange={setSelected}/></Suspense>
   </Modal>}
   {plan&&<Suspense fallback={<Loading/>}><PlanEditor id={plan} context={context} close={()=>setPlan('')} saved={update}/></Suspense>}
 </section>;
}
