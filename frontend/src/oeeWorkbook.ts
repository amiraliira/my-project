import { normalizeTime24, time24Digits } from './clock24';
import { durationClock, entryNumber } from './oeeEntry';

export type WorkbookEvent = { start: string; end: string; minutes: number; reason: string };
export type WorkbookRow = {
  row: number; code: string; name: string; minutes: number | null; count: number | null;
  rawStart: string; rawEnd: string; reason: string; events: WorkbookEvent[]; issues: string[];
};
export type WorkbookDay = { day: number; date: string; rows: WorkbookRow[] };
export type WorkbookMachine = {
  code: string; name: string; ambiguous: boolean; dailyMinutes: number; dailyCount: number;
  monthlyMinutes: number | null; monthlyCount: number | null; runtimeMinutes: number | null;
};
export type OeeWorkbook = {
  year: number; month: number; machines: WorkbookMachine[]; days: WorkbookDay[]; issues: string[];
};

const MiB = 1024 * 1024;
const invalidFile = 'ساختار فایل اکسل معتبر نیست یا قالب آن پشتیبانی نمی‌شود.';
const tooLarge = 'حجم فایل یا تعداد داده‌ها بیش از حد مجاز است.';
class WorkbookError extends Error {}
function check(ok: unknown, message = invalidFile): asserts ok {
  if (!ok) throw new WorkbookError(message);
}

// Only read workbook metadata, shared strings and selected worksheet XML.
// Never extract files to disk, resolve URLs, execute macros or evaluate formulas.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

async function openPackage(file: File) {
  check(file.size <= 8 * MiB, 'حجم فایل اکسل باید حداکثر ۸ مگابایت باشد.');
  const buffer = await file.arrayBuffer(), view = new DataView(buffer);
  const u16 = (i: number) => view.getUint16(i, true), u32 = (i: number) => view.getUint32(i, true);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text = (offset: number, length: number) => decoder.decode(new Uint8Array(buffer, offset, length));
  // Single-disk ZIP32. Check the directory against the local headers before inflating.
  let end = buffer.byteLength - 22;
  const minEnd = Math.max(0, end - 65535);
  while (end >= minEnd && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)) end--;
  check(end >= minEnd && u32(end + 4) === 0 && u16(end + 8) === u16(end + 10));
  const count = u16(end + 10), directory = u32(end + 16);
  check(count <= 512 && directory + u32(end + 12) === end);
  const entries = new Map<string, { offset: number; start: number; packed: number; size: number; method: number; crc: number }>();
  let cursor = directory, total = 0;
  for (let n = 0; n < count; n++) {
    check(cursor + 46 <= end && u32(cursor) === 0x02014b50 && u16(cursor + 34) === 0);
    const flags = u16(cursor + 8), method = u16(cursor + 10), crc = u32(cursor + 16);
    const packed = u32(cursor + 20), size = u32(cursor + 24), length = u16(cursor + 28);
    const offset = u32(cursor + 42), name = text(cursor + 46, length);
    check(!(flags & ~0x080e) && (method === 8 || (method === 0 && packed === size)));
    check(name && !entries.has(name) && !/[:\\\0]|^\/|(?:^|\/)\.{1,2}(?:\/|$)/.test(name));
    check(offset + 30 <= directory && u32(offset) === 0x04034b50 && u16(offset + 6) === flags && u16(offset + 8) === method);
    check(length === u16(offset + 26) && text(offset + 30, length) === name);
    if (!(flags & 8)) check(u32(offset + 14) === crc && u32(offset + 18) === packed && u32(offset + 22) === size);
    const start = offset + 30 + length + u16(offset + 28);
    check(start + packed <= directory);
    total += size;
    check(total <= 32 * MiB, tooLarge);
    entries.set(name, { offset, start, packed, size, method, crc });
    cursor += 46 + length + u16(cursor + 30) + u16(cursor + 32);
  }
  check(cursor === end);
  let last = 0;
  for (const entry of [...entries.values()].sort((a, b) => a.offset - b.offset)) {
    check(entry.offset >= last);
    last = entry.start + entry.packed;
  }

  async function xml(path: string) {
    const entry = entries.get(path);
    check(entry);
    const { start, packed, size, method, crc } = entry;
    check(size <= 4 * MiB, tooLarge);
    let data = new Uint8Array(buffer, start, packed);
    if (method === 8) {
      check(typeof DecompressionStream !== 'undefined', 'برای خواندن فایل از مرورگر به‌روز استفاده کنید.');
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      data = new Uint8Array(size);
      let written = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          check(written + chunk.value.length <= size);
          data.set(chunk.value, written);
          written += chunk.value.length;
        }
        check(written === size);
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    }
    let sum = 0xffffffff;
    for (const byte of data) sum = (sum >>> 8) ^ crcTable[(sum ^ byte) & 255];
    check((~sum >>> 0) === crc);
    const source = decoder.decode(data);
    check(!/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|\0/i.test(source));
    // Highly repetitive markup can be small in bytes but enormous as a DOM.
    let tags = 0;
    for (let i = source.indexOf('<'); i >= 0; i = source.indexOf('<', i + 1)) check(++tags <= 150000, tooLarge);
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    check(!doc.getElementsByTagNameNS('*', 'parsererror').length);
    return doc;
  }
  return { xml, hasStrings: entries.has('xl/sharedStrings.xml') };
}

function elements(node: XMLDocument | Element, tag: string) {
  return Array.from(node.getElementsByTagNameNS('*', tag));
}
function children(node: Element, tag: string) {
  return Array.from(node.children).filter(child => child.localName === tag);
}
function richText(node: Element) {
  return elements(node, 't').map(t => t.textContent).join('');
}

export function normalizeCode(value: string) {
  return time24Digits(value).replace(/[\s\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, '').toUpperCase();
}
function label(value: string) {
  return value.replace(/[ك]/g, 'ک').replace(/[يى]/g, 'ی').replace(/\s+/g, ' ').trim();
}

// The workbook encodes only the day in each sheet name. Require one unambiguous
// Jalali year/month in the filename and use the UI's Persian calendar for leap days.
function period(filename: string) {
  check(/\.xlsx$/i.test(filename), 'فایل با پسوند xlsx انتخاب کنید.');
  const matches = [...time24Digits(filename).matchAll(/(?:^|[^\d])(1\d{3})[._-](\d{1,2})(?!\d)/g)];
  const year = Number(matches[0]?.[1]), month = Number(matches[0]?.[2]);
  check(matches.length === 1 && month >= 1 && month <= 12, 'سال و ماه شمسی را در نام فایل مشخص کنید. نمونه ۱۴۰۳.۰۷.xlsx');
  const calendar = new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
  const dates = new Map<number, string>();
  const date = new Date(Date.UTC(year + 621, 2, 1 + (month - 1) * 30));
  for (let i = 0; i < 70; i++, date.setUTCDate(date.getUTCDate() + 1)) {
    const parts = calendar.formatToParts(date);
    const number = (key: string) => Number(parts.find(p => p.type === key)?.value);
    if (number('year') === year && number('month') === month) dates.set(number('day'), date.toISOString().slice(0, 10));
  }
  check(dates.size >= 29 && dates.size <= 31);
  return { year, month, dates };
}

type SheetRow = { row: number; values: string[] };
function sheetData(doc: XMLDocument, strings: string[], summary: boolean, budget: { remaining: number }) {
  const rows: SheetRow[] = [];
  let previous = 0;
  const data = children(doc.documentElement, 'sheetData');
  check(data.length === 1);
  for (const item of children(data[0], 'row')) {
    const row = Number(item.getAttribute('r'));
    check(Number.isSafeInteger(row) && row > previous && row <= 1048576);
    check(rows.length < 1000, tooLarge);
    previous = row;
    const values: string[] = Array(7).fill('');
    let last = -1;
    for (const cell of children(item, 'c')) {
      const ref = /^([A-G])(\d+)$/.exec(cell.getAttribute('r') || '');
      if (!ref) continue;
      const column = ref[1].charCodeAt(0) - 65;
      check(column > last && Number(ref[2]) === row);
      last = column;
      const type = cell.getAttribute('t');
      let value = elements(cell, 'v')[0]?.textContent ?? '';
      if (type === 's') {
        check(/^\d+$/.test(value) && Number(value) < strings.length);
        value = strings[Number(value)];
      } else if (type === 'inlineStr') {
        value = richText(cell);
      } else if (type === 'e' || type === 'b' || (!value && elements(cell, 'f').length)) {
        value = '#ERROR!';
      }
      budget.remaining -= value.length;
      check(value.length <= 8192 && budget.remaining >= 0, tooLarge);
      values[column] = value.replace(/_x000D_\n?/gi, '\n').replace(/\r\n?/g, '\n');
    }
    rows.push({ row, values });
  }
  // The template uses a two-row heading. G on older daily sheets can have
  // a stale clock label, but it contains failure counts, never runtime.
  const header = rows.find(r => r.row === 3)?.values.map(label);
  check(header && header[0].includes('دستگاه') && /شماره|کد/.test(header[1]) &&
    (summary ? header[2].includes('توقف') && header[4].includes('تعداد')
      : header[2].includes('شروع') && header[3].includes('پایان') && header[4].includes('توقف')),
  'ستون‌های برگه با قالب گزارش روزانه توقفات مطابقت ندارند.');
  return rows.filter(r => r.row >= 5);
}

function amount(value: string) {
  const n = entryNumber(value);
  return n !== null && Number.isSafeInteger(n) && n <= 1_000_000_000 ? n : null;
}
function clock(raw: string): string | null {
  const text = time24Digits(raw.trim()).replace(/٫/g, '.');
  // Excel also serializes some small fractions of a day in scientific notation.
  if (/^(?:0|0?\.\d+|\d+(?:\.\d+)?e-\d+)$/i.test(text)) {
    const value = Number(text) * 1440;
    if (Math.round(value) < 1440 && Math.abs(value - Math.round(value)) < 0.00001) return durationClock(Math.round(value));
    return null;
  }
  return normalizeTime24(text.replace(/^(\d{1,2}:\d\d):00$/, '$1'));
}
function minutesOfDay(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
function dailyRow(row: number, code: string, name: string, values: string[]): WorkbookRow | null {
  const [, , from, to, total, reason, failures] = values;
  const minutes = amount(total), count = amount(failures);
  if (!from.trim() && !to.trim() && !reason.trim() && (!total.trim() || minutes === 0) && (!failures.trim() || count === 0)) return null;
  // Preserve blank lines so a missing middle time cannot shift subsequent pairs.
  const starts = from.split('\n'), ends = to.split('\n'), reasons = reason.split('\n');
  const length = Math.max(starts.length, ends.length);
  check(length <= 100 && reasons.length <= 100, tooLarge);
  const issues: string[] = [], events: WorkbookEvent[] = [];
  if (minutes === null || minutes > 1440) issues.push('مجموع دقیقه توقف روزانه خالی یا نامعتبر است.');
  if (count === null) issues.push('تعداد خرابی خالی یا نامعتبر است.');
  const intervals: [number, number][] = [];
  for (let i = 0; i < length; i++) {
    const start = clock(starts[i] ?? ''), end = clock(ends[i] ?? '');
    if (!start || !end || start === end) {
      issues.push('ساعت شروع یا پایان توقف ' + (i + 1) + ' خالی یا نامعتبر است.');
      continue;
    }
    const a = minutesOfDay(start), b = minutesOfDay(end);
    const why = reasons[i]?.trim() ?? '';
    events.push({ start, end, minutes: (b - a + 1440) % 1440, reason: why });
    if (b < a) intervals.push([a, 1440], [0, b]);
    else intervals.push([a, b]);
  }
  if (events.length) {
    const elapsed = events.reduce((n, event) => n + event.minutes, 0);
    intervals.sort((a, b) => a[0] - b[0]);
    if (intervals.some(([a], i) => i > 0 && a < intervals[i - 1][1])) issues.push('زمان توقف‌ها هم‌پوشانی دارد.');
    if (minutes !== null && elapsed !== minutes) issues.push('جمع ساعت‌ها ' + elapsed + ' دقیقه است و با عدد ثبت‌شده ' + minutes + ' تفاوت دارد.');
    if (count !== null && count !== events.length) issues.push('تعداد بازه‌ها ' + events.length + ' و تعداد خرابی ثبت‌شده ' + count + ' است.');
    if (reasons.length !== length || events.some(e => !e.reason || e.reason.length > 300 || e.reason === '#ERROR!')) issues.push('علت هر توقف را بررسی کنید.');
  }
  const display = (lines: string[]) => lines.map(value => clock(value) ?? value.trim()).join('\n');
  return { row, code, name, minutes, count, rawStart: display(starts), rawEnd: display(ends), reason: reason.trim(), events, issues };
}

export async function readWorkbook(file: File): Promise<OeeWorkbook> {
  try {
    const { year, month, dates } = period(file.name);
    const { xml, hasStrings } = await openPackage(file);
    const workbook = await xml('xl/workbook.xml'), relations = await xml('xl/_rels/workbook.xml.rels');
    const paths = new Map<string, string>();
    for (const rel of elements(relations, 'Relationship')) {
      if (!rel.getAttribute('Type')?.endsWith('/worksheet')) continue;
      const id = rel.getAttribute('Id'), path = rel.getAttribute('Target')?.replace(/^\/xl\//, '');
      check(id && !paths.has(id) && path && /^worksheets\/[\w.-]+\.xml$/i.test(path) && rel.getAttribute('TargetMode') !== 'External');
      paths.set(id, 'xl/' + path);
    }
    const strings = hasStrings ? children((await xml('xl/sharedStrings.xml')).documentElement, 'si').map(richText) : [];
    const issues: string[] = [], days: WorkbookDay[] = [];
    const machines = new Map<string, WorkbookMachine>(), names = new Map<string, Set<string>>();
    const seen = new Set<number>(), used = new Set<string>(), budget = { remaining: 4 * MiB };
    const dailyCodes = new Set<string>(), monthlyCodes = new Set<string>();
    let reviewItems = 0;
    for (const sheet of elements(workbook, 'sheet')) {
      const tab = time24Digits(label(sheet.getAttribute('name') ?? '')), summary = tab === 'کل';
      if (!summary && !/^\d+$/.test(tab)) continue;
      const day = summary ? -1 : Number(tab), date = dates.get(day);
      check(!seen.has(day), 'نام برگه تکراری است. ' + tab);
      seen.add(day);
      if (!summary && !date) {
        issues.push('روز ' + tab + ' در این ماه معتبر نیست و وارد نشد.');
        continue;
      }
      const id = Array.from(sheet.attributes).find(a => a.localName === 'id')?.value;
      const path = id && paths.get(id);
      check(path && !used.has(path));
      used.add(path);
      const rows: WorkbookRow[] = [], codes = new Set<string>();
      for (const { row, values } of sheetData(await xml(path), strings, summary, budget)) {
        const name = label(values[0]), code = normalizeCode(values[1]);
        const where = 'برگه ' + tab + '، ردیف ' + row + '، ';
        if (!code && (/^جمع(?:\s|$)/.test(name) || (!name && (summary || !values.some(v => v.trim()))))) continue;
        if (!name || !code || [name, code].includes('#ERROR!') || name.length > 100 || code.length > 60) {
          issues.push(where + 'نام یا کد دستگاه خالی یا نامعتبر است.');
          continue;
        }
        let machine = machines.get(code);
        if (!machine) {
          machine = { name, code, ambiguous: false, dailyMinutes: 0, dailyCount: 0, monthlyMinutes: null, monthlyCount: null, runtimeMinutes: null };
          machines.set(code, machine);
          names.set(code, new Set());
        }
        names.get(code)!.add(name);
        const duplicate = codes.has(code);
        if (duplicate) {
          machine.ambiguous = true;
          issues.push(where + 'کد تکراری ' + code + ' به چند ردیف تعلق دارد.');
        }
        codes.add(code);
        if (summary) {
          monthlyCodes.add(code);
          machine.name = name;
          machine.monthlyMinutes = duplicate ? null : amount(values[2]);
          machine.monthlyCount = duplicate ? null : amount(values[4]);
          machine.runtimeMinutes = duplicate ? null : amount(values[6]);
          if (!duplicate && [machine.monthlyMinutes, machine.monthlyCount, machine.runtimeMinutes].includes(null)) {
            issues.push(where + code + '، مقدار ماهانه خالی، نامعتبر یا بدون نتیجه ذخیره‌شده است.');
          }
        } else {
          dailyCodes.add(code);
          const record = dailyRow(row, code, name, values);
          if (!record) continue;
          reviewItems += 1 + record.events.length + record.issues.length;
          check(reviewItems <= 30000, tooLarge);
          machine.dailyMinutes += record.minutes ?? 0;
          machine.dailyCount += record.count ?? 0;
          rows.push(record);
        }
      }
      if (date) days.push({ day, date, rows });
    }
    check(days.length && machines.size, 'برگه روزانه با کد و نام دستگاه پیدا نشد.');
    days.sort((a, b) => a.day - b.day);
    if (!seen.has(-1)) issues.push('برگه کل برای مقایسه ماهانه پیدا نشد.');
    if (days.length !== dates.size) issues.push('برگه این روزها در فایل نیست. ' + [...dates.keys()].filter(d => !seen.has(d)).join('، '));
    for (const day of days) {
      for (const record of day.rows) {
        if (machines.get(record.code)?.ambiguous) record.issues.push('کد تکراری است و دستگاه به‌طور قطعی مشخص نیست.');
        for (const issue of record.issues) issues.push('روز ' + day.day + '، ردیف ' + record.row + '، ' + record.code + '، ' + issue);
      }
    }
    for (const m of machines.values()) {
      const variants = names.get(m.code)!;
      if (variants.size > 1) issues.push(m.code + '، چند نام برای یک کد ثبت شده است. ' + [...variants].join(' / '));
      if (seen.has(-1) && !monthlyCodes.has(m.code)) issues.push(m.code + ' در برگه کل پیدا نشد.');
      if (!dailyCodes.has(m.code)) issues.push(m.code + ' در برگه‌های روزانه پیدا نشد.');
      if (m.monthlyMinutes !== null && m.dailyMinutes !== m.monthlyMinutes) issues.push(m.code + '، توقف روزها ' + m.dailyMinutes + ' و برگه کل ' + m.monthlyMinutes + ' دقیقه است.');
      if (m.monthlyCount !== null && m.dailyCount !== m.monthlyCount) issues.push(m.code + '، تعداد خرابی روزها ' + m.dailyCount + ' و برگه کل ' + m.monthlyCount + ' است.');
      if (m.runtimeMinutes !== null && m.runtimeMinutes + (m.monthlyMinutes ?? 0) > dates.size * 1440) issues.push(m.code + '، کارکرد ' + m.runtimeMinutes + ' دقیقه با مدت ماه سازگار نیست.');
    }
    return { year, month, machines: [...machines.values()], days, issues };
  } catch (error) {
    if (error instanceof WorkbookError) throw error;
    throw new WorkbookError(invalidFile);
  }
}
