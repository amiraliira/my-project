export type OeeState = 'installed' | 'absent' | 'check';

export interface SchedulerState {
  enabled: boolean;
  failed: boolean;
  lastSuccessAt: string | null;
}

export function schedulerLabel(state: SchedulerState): string {
  if (!state.enabled) return 'غیرفعال';
  if (state.failed) return 'خطا در آخرین بررسی';
  return state.lastSuccessAt ? 'آخرین بررسی موفق بود' : 'در انتظار نخستین بررسی';
}

export function moduleLabel(state?: OeeState): string | null {
  switch (state) {
    case 'installed': return 'نصب شده';
    case 'absent': return 'نصب نشده';
    case 'check': return 'نیازمند بررسی توسط مدیر سامانه';
    default: return null;
  }
}

export function planIssue(issue?: string): string {
  switch (issue) {
    case 'invalid-plan-body': return 'اطلاعات برنامه نیاز به بررسی دارد';
    case 'invalid-due-date': return 'تاریخ موعد معتبر نیست';
    case 'invalid-interval': return 'دورهٔ اجرا معتبر نیست';
    default: return issue ? 'نیازمند بررسی' : '';
  }
}
