export interface Visit {
  planId: string;
  templateId: string;
  version: number;
  templateVersion: number;
  title: string;
  hall: string;
  specialty: string;
  supervisorId: string;
  supervisorName: string;
  startDate: string;
  endDate: string;
  issued: boolean;
  canIssue: boolean;
  reason: string;
  token: string;
}

export interface Week {
  today: string;
  date: string;
  startDate: string;
  endDate: string;
  previousDate: string;
  nextDate: string;
  year: number;
  month: number;
  week: number;
  items: Visit[];
}

export type Owner = {id:string; name:string};
export type Status = 'ready' | 'issued' | 'future' | 'blocked';

export function visitStatus(row: Visit, week: Week): Status {
  if (row.issued) return 'issued';
  // Exact-day visits may fall before their numbered planning Saturday.
  if (row.startDate > week.today) return 'future';
  return row.canIssue && row.token ? 'ready' : 'blocked';
}

const normalize = (s:string) => s.toLowerCase().replace(/ك/g,'ک').replace(/ي/g,'ی')
  .replace(/[أإ]/g,'ا').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s‌]/g,'');

export function matchesVisit(row:Visit, query:string, owner?:Owner) {
  return normalize([row.title,row.hall,row.specialty,row.supervisorName,owner?.name].join(' ')).includes(normalize(query));
}

// Selection is scoped to the displayed week. The server verifies each version token again.
export function issueRequest(week:Week, selected:ReadonlySet<string>, overrides:ReadonlyMap<string,Owner>) {
  if (!selected.size || selected.size > 500) return null;
  const items = [];
  const seen = new Set<string>();
  for (const row of week.items) {
    if (!selected.has(row.planId)) continue;
    if (visitStatus(row,week) !== 'ready' || seen.has(row.planId)) return null;
    seen.add(row.planId);
    const owner = overrides.get(row.planId);
    if (owner && (!owner.id || !owner.name)) return null;
    items.push({
      planId:row.planId, token:row.token,
      ...(owner && owner.id !== row.supervisorId ? {supervisorId:owner.id} : {}),
    });
  }
  return items.length === selected.size ? {date:week.startDate,items} : null;
}
