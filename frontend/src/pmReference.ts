// The private reference contains appointments only. Never post the file to the API.
export type ReferenceKey = {
  templateId:string; specialty:string; hall:string; memberCodes?:string[];
  family?:string; groupedSheet?:boolean;
};
type ReferenceRow = {templateId:string; hall:string; unit:string; code:string; row:number; weeks:number; slots:number[]};
const fa=(s:string)=>s.trim().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/آ/g,'ا').replace(/أ/g,'ا').replace(/[\s‌]/g,'');
const unitName=(v:string)=>({electrical:'برق', mechanical:'مکانیک', utilities:'تاسیسات'} as Record<string,string>)[v] || v;
export function lookupReference(input:unknown, detail:ReferenceKey, weeks:number | undefined):ReferenceRow {
 const file=input as {format?:string;rows?:ReferenceRow[]};
 if(file?.format!=='PAK-PM48-v1'||!Array.isArray(file.rows)||file.rows.length>5000)
   throw Error('فایل مرجع تقویم ۴۸ هفته‌ای معتبر نیست.');
 const found=file.rows.filter(r=>r?.templateId===detail.templateId);
 if(found.length!==1)throw Error('برای این برگه تطبیق یکتا و تأییدپذیر وجود ندارد. هفته‌ها را با اصل برگه بررسی کنید.');
 const r=found[0];
 if(!weeks||r.weeks!==weeks||!Number.isInteger(weeks)||weeks<1||48%weeks!==0
    ||!Number.isSafeInteger(r.row)||r.row<1||r.row>1048576
    ||typeof r.hall!=='string'||typeof r.unit!=='string'||typeof r.code!=='string'
    ||fa(r.hall)!==fa(detail.hall)||fa(r.unit)!==fa(unitName(detail.specialty))
    ||detail.groupedSheet||detail.family!=='equipment'||detail.memberCodes?.length!==1
    ||detail.memberCodes[0]!==r.code)
   throw Error('تطبیق کد، سالن، واحد، نوع یا دورهٔ برگه ممکن نیست. تنظیمات قبلی حفظ شد.');
 if(!Array.isArray(r.slots)||r.slots.length!==48/weeks||!Number.isInteger(r.slots[0])||
    r.slots[0]<1||r.slots[0]>weeks||r.slots.some((s,i)=>s!==r.slots[0]+i*weeks))
   throw Error('تعداد یا فاصلهٔ هفته‌ها با دوره نمی‌خواند. اصل تقویم را بررسی کنید.');
 return r;
}
export function referenceDraft(row:ReferenceRow,year:number) {
 const first=row.slots[0]-1;
 return {mode:'source-period' as const,unit:'week' as const,interval:row.weeks,
  anchorYear:year,anchorMonth:1+Math.floor(first/4),week:1+first%4,meterPolicy:'calendar-only' as const};
}
