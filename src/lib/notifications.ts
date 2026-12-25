import { daysBetween, formatThaiDate } from './condoloan/dates.ts';
import { calculateLoanProjection } from './condoloan/engine.ts';
import type { CondoLoanState } from './condoloan/types.ts';

export interface PushNotificationPreferences {
  notifyCondoLoanDue: boolean;
  notifyCondoLoanDueDaysBefore: number;
  notifyCondoLoanRefinance: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushNotificationPreferences = {
  notifyCondoLoanDue: true,
  notifyCondoLoanDueDaysBefore: 3,
  notifyCondoLoanRefinance: true,
};

export interface PendingPushNotification {
  appSlug: string;
  dedupKey: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  deviceLabel: string;
  enabled: boolean;
  notifyCondoLoanDue: boolean;
  notifyCondoLoanDueDaysBefore: number;
  notifyCondoLoanRefinance: boolean;
  lastNotifiedAt: string | null;
  createdAt: string;
}

export const REFINANCE_MILESTONE_DAYS = [90, 60, 30, 7, 0] as const;

const formatThb = (amount: number) =>
  new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(
    Math.round(amount)
  );

export function clampDueDaysBefore(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_PUSH_PREFERENCES.notifyCondoLoanDueDaysBefore;
  return Math.min(14, Math.max(0, Math.round(num)));
}

export function isValidPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function detectDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'อุปกรณ์เว็บ';
}

export function evaluateCondoLoanReminders(
  state: CondoLoanState,
  todayIso: string,
  prefs: PushNotificationPreferences = DEFAULT_PUSH_PREFERENCES
): PendingPushNotification[] {
  const projection = calculateLoanProjection(state, todayIso);
  const reminders: PendingPushNotification[] = [];
  const condoName = state.config.condoName.trim() || 'คอนโดของฉัน';
  const dueDaysBefore = clampDueDaysBefore(prefs.notifyCondoLoanDueDaysBefore);

  if (prefs.notifyCondoLoanDue) {
    const unpaidRows = projection.rows.filter(
      (row) => row.kind === 'scheduled' && row.status !== 'paid' && row.dueDate
    );

    for (const row of unpaidRows) {
      if (!row.dueDate || row.installmentNumber === null) continue;
      const daysUntil = daysBetween(todayIso, row.dueDate);
      const amountLabel = `฿${formatThb(row.scheduledPayment)}`;
      const dueDateThai = formatThaiDate(row.dueDate);

      if (dueDaysBefore > 0 && daysUntil === dueDaysBefore) {
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:due:${row.installmentNumber}:${row.dueDate}:pre-${dueDaysBefore}d`,
          title: `CondoLoan · อีก ${daysUntil} วันครบกำหนดจ่ายงวดที่ ${row.installmentNumber}`,
          body: `${condoName} · ครบกำหนด ${dueDateThai} ยอดผ่อน ${amountLabel}`,
          url: '/apps/condo-loan',
          tag: `condoloan-due-${row.installmentNumber}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      } else if (daysUntil === 0) {
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:due:${row.installmentNumber}:${row.dueDate}:today`,
          title: `CondoLoan · วันนี้ครบกำหนดจ่ายงวดที่ ${row.installmentNumber}`,
          body: `${condoName} · ยอดผ่อน ${amountLabel} แตะเพื่อบันทึกการจ่าย`,
          url: '/apps/condo-loan',
          tag: `condoloan-due-${row.installmentNumber}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      } else if (daysUntil === -1) {
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:due:${row.installmentNumber}:${row.dueDate}:overdue-1d`,
          title: `CondoLoan · เลยกำหนดจ่ายงวดที่ ${row.installmentNumber} แล้ว 1 วัน`,
          body: `${condoName} · ครบกำหนดเมื่อ ${dueDateThai} ยอด ${amountLabel}`,
          url: '/apps/condo-loan',
          tag: `condoloan-overdue-${row.installmentNumber}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }
    }
  }

  if (prefs.notifyCondoLoanRefinance && projection.summary.remainingPrincipal > 0) {
    const { targetDate, daysRemaining, milestoneMonths } = projection.summary.refinance;
    if (
      (REFINANCE_MILESTONE_DAYS as readonly number[]).includes(daysRemaining)
    ) {
      const yearsLabel =
        milestoneMonths % 12 === 0
          ? `${milestoneMonths / 12} ปี`
          : `${milestoneMonths} เดือน`;
      const balanceLabel = `฿${formatThb(projection.summary.remainingPrincipal)}`;
      const title =
        daysRemaining === 0
          ? `CondoLoan · ครบกำหนด ${yearsLabel} Refinance / Retention แล้ววันนี้`
          : `CondoLoan · อีก ${daysRemaining} วันครบกำหนด ${yearsLabel} Refinance`;

      reminders.push({
        appSlug: 'condo-loan',
        dedupKey: `condo-loan:refinance:${targetDate}:${daysRemaining}d`,
        title,
        body: `${condoName} · เงินต้นคงเหลือ ${balanceLabel} (เป้าหมาย ${formatThaiDate(targetDate)})`,
        url: '/apps/condo-loan',
        tag: `condoloan-refinance-${targetDate}`,
        icon: '/icons/shortcut-condoloan.png',
      });
    }
  }

  return reminders;
}
