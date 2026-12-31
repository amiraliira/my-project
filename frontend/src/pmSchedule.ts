export const pmMonths = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
export interface ScheduleSlot { month: number; week: number; day?: number; startDate?: string; issued?: boolean; }
export interface WeekOverride { year:number; month:number; week:number; selected:boolean; }
export interface PmRecurrence { mode: 'annual-slots' | 'source-period'; unit?: 'week' | 'month' | 'day'; anchorDate?: string; overrides?: WeekOverride[]; interval?: number; anchorYear?: number; anchorMonth?: number; week?: number; meterPolicy?: 'calendar-only' | 'meter-only' | 'whichever-first'; }
export function persianYear(iso?: string) {
 const value = iso ? new Date(iso + 'T12:00:00Z') : new Date();
 return Number(new Intl.DateTimeFormat('en-US-u-ca-persian', {timeZone:'Asia/Tehran',year:'numeric'}).formatToParts(value).find(p=>p.type==='year')?.value);
}
export function persianMonth(iso: string) { return Number(new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'UTC',month:'numeric'}).formatToParts(new Date(iso+'T12:00:00Z')).find(p=>p.type==='month')?.value); }
// Same Persian year boundaries as backend/persian_year_starts.json, 1300..1601.
// A local calendar day is an integer; changing a browser timezone cannot move it.
const yearStarts = [-17818,-17452,-17087,-16722,-16357,-15991,-15626,-15261,-14896,-14531,-14165,-13800,-13435,-13070,-12704,-12339,-11974,-11609,-11243,-10878,-10513,-10148,-9782,-9417,-9052,-8687,-8321,-7956,-7591,-7226,-6860,-6495,-6130,-5765,-5399,-5034,-4669,-4304,-3938,-3573,-3208,-2843,-2478,-2112,-1747,-1382,-1017,-651,-286,79,444,810,1175,1540,1905,2271,2636,3001,3366,3732,4097,4462,4827,5193,5558,5923,6288,6654,7019,7384,7749,8115,8480,8845,9210,9575,9941,10306,10671,11036,11402,11767,12132,12497,12863,13228,13593,13958,14324,14689,15054,15419,15785,16150,16515,16880,17246,17611,17976,18341,18707,19072,19437,19802,20168,20533,20898,21263,21628,21994,22359,22724,23089,23455,23820,24185,24550,24916,25281,25646,26011,26377,26742,27107,27472,27838,28203,28568,28933,29299,29664,30029,30394,30760,31125,31490,31855,32221,32586,32951,33316,33681,34047,34412,34777,35142,35508,35873,36238,36603,36969,37334,37699,38064,38430,38795,39160,39525,39891,40256,40621,40986,41352,41717,42082,42447,42813,43178,43543,43908,44274,44639,45004,45369,45734,46100,46465,46830,47195,47561,47926,48291,48656,49022,49387,49752,50117,50483,50848,51213,51578,51944,52309,52674,53039,53405,53770,54135,54500,54866,55231,55596,55961,56326,56692,57057,57422,57787,58153,58518,58883,59248,59614,59979,60344,60709,61075,61440,61805,62170,62536,62901,63266,63631,63997,64362,64727,65092,65458,65823,66188,66553,66919,67284,67649,68014,68379,68745,69110,69475,69840,70206,70571,70936,71301,71667,72032,72397,72762,73128,73493,73858,74223,74589,74954,75319,75684,76050,76415,76780,77145,77511,77876,78241,78606,78972,79337,79702,80067,80433,80798,81163,81528,81893,82259,82624,82989,83354,83720,84085,84450,84815,85181,85546,85911,86276,86642,87007,87372,87737,88103,88468,88833,89198,89564,89929,90294,90659,91025,91390,91755,92120];
const dayMs = 86400000;
function isoDay(value?:string) {
 const ms = Date.parse((value || '') + 'T00:00:00Z');
 return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===value ? ms/dayMs : NaN;
}
export function validRule(rule:PmRecurrence) {
 if(rule.mode==='annual-slots')return true;
 const {unit,interval=0,anchorYear=0,anchorMonth=0,week=0}=rule;
 if(!Number.isInteger(interval))return false;
 if(unit==='day'){
  const d=isoDay(rule.anchorDate);
  return interval>=10 && interval<=3650 && d>=yearStarts[0] && d<yearStarts[301];
 }
 return (unit==='month'||unit==='week')&&interval>=1&&interval<=(unit==='week'?48:120)
  &&Number.isInteger(anchorYear)&&anchorYear>=1300&&anchorYear<=1600
  &&Number.isInteger(anchorMonth)&&anchorMonth>=1&&anchorMonth<=12
  &&Number.isInteger(week)&&week>=1&&week<=4;
}
function monthStart(year:number,month:number) {
 return yearStarts[year-1300] + (month<=7 ? (month-1)*31 : 186+(month-7)*30);
}
export function weekStart(year:number,month:number,week:number) {
 const first=monthStart(year,month);
 const saturday=(6-new Date(first*dayMs).getUTCDay()+7)%7;
 return new Date((first+saturday+7*(week-1))*dayMs).toISOString().slice(0,10);
}
export function firstWeekOnOrAfter(iso:string){
 const year=persianYear(iso),month=persianMonth(iso);
 for(let week=1;week<=4;week++){
  if(weekStart(year,month,week)>=iso)return {anchorYear:year,anchorMonth:month,week};
 }
 return {anchorYear:month===12?year+1:year,anchorMonth:month===12?1:month+1,week:1};
}
export function hasManualWeeks(rule:PmRecurrence,slots:ScheduleSlot[],start:string){
 return !!slots.length||!!rule.overrides?.some(s=>s.selected&&weekStart(s.year,s.month,s.week)>=start);
}
function exactDates(rule:PmRecurrence,year:number):ScheduleSlot[] {
 if(!validRule(rule)||!Number.isInteger(year)||year<1300||year>1600)return [];
 const first=yearStarts[year-1300],end=yearStarts[year-1299],anchor=isoDay(rule.anchorDate),step=rule.interval!;
 const result:ScheduleSlot[]=[];
 for(let d=anchor+Math.max(0,Math.ceil((first-anchor)/step))*step;d<end;d+=step){
  const n=d-first,month=n<186?Math.floor(n/31)+1:Math.floor((n-186)/30)+7;
  const day=d-monthStart(year,month)+1;
  result.push({month,week:Math.min(4,Math.ceil(day/7)),day,startDate:new Date(d*dayMs).toISOString().slice(0,10)});
 }
 return result;
}
export function toggleWeek(rule:PmRecurrence,year:number,month:number,week:number,manual:ScheduleSlot[]=[]):PmRecurrence {
 const matches=(item:WeekOverride)=>item.year===year&&item.month===month&&item.week===week;
 const overrides=(rule.overrides||[]).filter(item=>!matches(item));
 const base=recurrenceSlots({...rule,overrides:[]},manual,year).some(s=>s.month===month&&s.week===week);
 const selected=!(rule.overrides?.find(matches)?.selected??base);
 if(selected!==base)overrides.push({year,month,week,selected});
 return {...rule,overrides};
}
/** A preview of the company's four complete weeks per Persian month. Actual issuance stays on the server. */
export function recurrenceSlots(recurrence: PmRecurrence | undefined, manual: ScheduleSlot[], year: number): ScheduleSlot[] {
 if(!recurrence)return manual;
 const annual=recurrence.mode==='annual-slots',exact=!annual&&recurrence.unit==='day';
 if(annual||exact){
  if(exact&&!validRule(recurrence))return [];
  const base=annual?manual:exactDates(recurrence,year);
  const changes=recurrence.overrides?.filter(s=>s.year===year);
  if(!changes?.length)return base;
  const key=(s:ScheduleSlot)=>s.month*10+s.week;
  const slots=new Map(base.map(s=>[key(s),s]));
  for(const s of changes){
   if(!s.selected){slots.delete(key(s));continue;}
   const {month,week}=s,slot:ScheduleSlot={month,week};
   if(exact){
    slot.startDate=weekStart(year,month,week);
    slot.day=isoDay(slot.startDate)-monthStart(year,month)+1;
   }
   slots.set(key(s),slot);
  }
  return [...slots.values()].sort((a,b)=>key(a)-key(b));
 }
 const {unit,interval,anchorYear,anchorMonth,week}=recurrence;
 if ((unit!=='week'&&unit!=='month') || !interval || !Number.isInteger(interval) || interval<1 || interval>(unit==='week'?48:120) || !anchorYear || !Number.isInteger(anchorYear) || anchorYear<1 || !Number.isInteger(year) || year<1 || !anchorMonth || !Number.isInteger(anchorMonth) || anchorMonth<1 || anchorMonth>12 || !week || !Number.isInteger(week) || week<1 || week>4) return [];
 const anchorMonthKey=anchorYear*12+anchorMonth-1, anchorWeekKey=anchorMonthKey*4+week-1;
 const result: ScheduleSlot[]=[];
 for(let month=1;month<=12;month++) for(let w=1;w<=4;w++) {
  const key=year*12+month-1, delta=unit==='week' ? key*4+w-1-anchorWeekKey : key-anchorMonthKey;
  const override=recurrence.overrides?.find(item=>item.year===year&&item.month===month&&item.week===w);
  if(override?.selected ?? (delta>=0 && delta%interval===0 && (unit==='week'||w===week))) result.push({month,week:w});
 }
 return result;
}

// Source labels describe a company planning cycle. Explicit day rules already
// saved in a plan are real dates and must never be reinterpreted while reading.
const nominalDays:Readonly<Record<number,number>>={15:2,30:4,45:6,60:8,90:12};
const monthNames=['ماهانه','دوماهه','سه‌ماهه','چهارماهه','پنج‌ماهه','شش‌ماهه','هفت‌ماهه','هشت‌ماهه','نه‌ماهه','ده‌ماهه','یازده‌ماهه','سالانه'];
const monthClasses=['monthly','bimonthly','quarterly','four-monthly','five-monthly','six-monthly','seven-monthly','eight-monthly','nine-monthly','ten-monthly','eleven-monthly','annual'];
const format=(value:number)=>value.toLocaleString('fa-IR',{useGrouping:false});
export function weekNumber(month:number,week:number){return (month-1)*4+week;}
export function calendarWeeks(rule?:Partial<PmRecurrence>|null){
 if(!rule?.interval||rule.mode==='annual-slots')return undefined;
 return rule.unit==='month'?rule.interval*4:rule.unit==='week'?rule.interval:undefined;
}
export function calendarTeam(specialty?:string){
 const label=specialty?.trim().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/أ/g,'ا');
 return label==='برق'?'electrical':label==='مکانیک'?'mechanical':label==='تاسیسات'||label==='انرژی'?'utilities':'other';
}
export function calendarSlot(form:{slots:ScheduleSlot[];dueSlots?:ScheduleSlot[]}|null,month:number,week:number) {
 return (form?.dueSlots??form?.slots)?.find(s=>s.month===month&&s.week===week);
}
function companyLabel(weeks:number) {
 if(weeks===1)return 'هفتگی';
 if(weeks===2)return 'دوهفته‌ای (۱۵ روزه)';
 if(weeks===6)return 'شش‌هفته‌ای (۴۵ روزه)';
 if(weeks%4===0){
  const months=weeks/4;
  return monthNames[months-1]||(months%12===0?'هر '+format(months/12)+' سال':'هر '+format(months)+' ماه');
 }
 return 'هر '+format(weeks)+' هفته';
}
export const periodChoices:[string,string][]=[
 ['week:1',companyLabel(1)],['week:2',companyLabel(2)],['month:1',companyLabel(4)],['week:6',companyLabel(6)],
 ...monthNames.slice(1).map((name,i):[string,string]=>['month:'+(i+2),name]),
 ['day:20','هر ۲۰ روز تقویمی'],['day:150','هر ۱۵۰ روز تقویمی']
];
export const templatePeriods=periodChoices.map(([key,label])=>({
 label,value:({'week:2':'۱۵ روزه','week:6':'۴۵ روزه','day:20':'۲۰ روزه','day:150':'۱۵۰ روزه'} as Record<string,string>)[key]||label
}));
export function periodChoice(rule:PmRecurrence) {
 if(rule.mode==='annual-slots')return 'manual';
 const weeks=calendarWeeks(rule);
 const value=weeks&&weeks%4===0?'month:'+weeks/4:rule.unit+':'+rule.interval;
 return periodChoices.some(([id])=>id===value)?value:'custom';
}
export function recurrenceLabel(value?: PmRecurrence) {
 if (!value || value.mode==='annual-slots') return 'هفته‌های انتخابی';
 const interval=value.interval||1;
 if(value.unit==='day')return 'هر '+format(interval)+' روز تقویمی';
 if(value.unit==='week')return companyLabel(interval);
 return interval===1?'ماهانه':interval===12?'سالانه':'هر '+format(interval)+' ماه';
}
export function sourceSuggestion(value?:Partial<PmRecurrence>|null){
 if(value?.unit==='day'&&value.interval&&nominalDays[value.interval]){
  return {unit:'week' as const,interval:nominalDays[value.interval]};
 }
 return value;
}
/** Change only the requested cadence. Never discard week edits or re-anchor an existing pattern to today. */
export function changePeriod(rule:PmRecurrence,choice:string,fallbackDate:string,manual:ScheduleSlot[]=[]):PmRecurrence {
 const edits=rule.overrides?.length?{overrides:rule.overrides}:{};
 if(choice==='manual')return {mode:'annual-slots',...edits};
 const [unit,amount]=choice.split(':') as [NonNullable<PmRecurrence['unit']>,string];
 const base:PmRecurrence={mode:'source-period',unit,interval:Number(amount),meterPolicy:'calendar-only',...edits};
 const previous=rule.mode==='source-period'&&validRule(rule);
 const date=previous&&rule.unit==='day'?rule.anchorDate!:fallbackDate;
 if(unit==='day')return {...base,anchorDate:date};
 if(previous&&rule.unit!=='day')return {...base,anchorYear:rule.anchorYear,anchorMonth:rule.anchorMonth,week:rule.week};
 if(rule.mode==='annual-slots'&&manual.length){
  const first=[...manual].sort((a,b)=>weekNumber(a.month,a.week)-weekNumber(b.month,b.week))[0];
  return {...base,anchorYear:persianYear(fallbackDate),anchorMonth:first.month,week:first.week};
 }
 return {...base,...firstWeekOnOrAfter(date)};
}
/** Existing source calendar slots and approved chief changes take precedence over an initial period suggestion. */
export function initialRecurrence(plan:{recurrence?:PmRecurrence;slots:ScheduleSlot[];sourcePeriodSuggestion?:Partial<PmRecurrence>|null;startDate?:string;version?:number;mappingConfirmed?:boolean}, fallbackDate:string):PmRecurrence {
 const existing=plan.recurrence||{mode:'annual-slots'};
 if(existing.mode==='source-period'||existing.overrides?.length||plan.slots.length||(plan.version||1)>1||plan.mappingConfirmed)return {...existing};
 const suggestion=sourceSuggestion(plan.sourcePeriodSuggestion);
 if(suggestion?.unit==='day'){
  const rule:PmRecurrence={mode:'source-period',unit:'day',interval:suggestion.interval,anchorDate:plan.startDate||fallbackDate,meterPolicy:'calendar-only'};
  return validRule(rule)?rule:{...existing};
 }
 if(!suggestion||(suggestion.unit!=='week'&&suggestion.unit!=='month')||!Number.isInteger(suggestion.interval)||(suggestion.interval||0)<1)return {...existing};
 const start=plan.startDate||fallbackDate;
 const first=firstWeekOnOrAfter(start>fallbackDate?start:fallbackDate);
 return {mode:'source-period',unit:suggestion.unit,interval:suggestion.interval,anchorYear:suggestion.anchorYear||first.anchorYear,anchorMonth:suggestion.anchorMonth||first.anchorMonth,week:suggestion.week||first.week,meterPolicy:'calendar-only'};
}
export const periodLabels: Record<string,string>={
 weekly:companyLabel(1),biweekly:companyLabel(2),monthly:companyLabel(4),'six-weekly':companyLabel(6),
 ...Object.fromEntries(monthClasses.slice(1).map((key,i)=>[key,monthNames[i+1]])),
 'day-interval':'دوره برحسب روز','multi-year':'چندساله','other-monthly':'سایر دوره‌های ماهیانه',other:'سایر دوره‌ها',unknown:'دوره نامشخص'
};
export function formPeriodGroup(form:{periodClass?:string;periodLabel?:string;period?:string;intervalMonths?:number;intervalDays?:number;intervalWeeks?:number}) {
 const kind=form.periodClass||'unknown',months=form.intervalMonths,days=form.intervalDays;
 const weeks= form.intervalWeeks || (days?nominalDays[days]:months?months*4:undefined);
 if(weeks&&Number.isInteger(weeks)&&weeks>0)return {key:'weeks:'+weeks,label:companyLabel(weeks)};
 if(days&&Number.isInteger(days)&&days>0)return {key:'days:'+days,label:'هر '+format(days)+' روز تقویمی'};
 if(kind==='weekly'){
  const text=(form.period||'').replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16));
  const n=Number(text.match(/(\d+)\s*هفته/)?.[1])||1;
  return {key:'weeks:'+n,label:companyLabel(n)};
 }
 const label=form.periodLabel||form.period||periodLabels[kind]||'دوره در برگه مشخص نشده';return {key:kind+':'+label,label};
}
