import {
  daysBetween,
  formatMilestoneLabel,
  formatThaiDate,
  isValidIsoDate,
} from './condoloan/dates.ts';
import {
  calculateLoanProjection,
  getAllLoanAccounts,
  MAIN_LOAN_ACCOUNT_ID,
  toAccountLoanState,
} from './condoloan/engine.ts';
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
export const EXPENSE_RENEWAL_REMINDER_DAYS = [30, 7, 0] as const;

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
  const accounts = getAllLoanAccounts(state);
  const hasMultipleAccounts = accounts.length > 1;
  const reminders: PendingPushNotification[] = [];
  const condoName = state.config.condoName.trim() || 'คอนโดของฉัน';
  const dueDaysBefore = clampDueDaysBefore(prefs.notifyCondoLoanDueDaysBefore);

  for (const account of accounts) {
    const accountState = toAccountLoanState(state, account.id);
    if (!accountState) continue;

    const projection = calculateLoanProjection(accountState, todayIso);
    const isMain = account.id === MAIN_LOAN_ACCOUNT_ID;
    const dedupAccountPrefix = isMain ? '' : `${account.id}:`;
    const accountSuffix = hasMultipleAccounts ? ` (${account.name})` : '';
    const scheduleUrl = isMain
      ? '/apps/condo-loan?tab=schedule'
      : `/apps/condo-loan?tab=schedule&account=${encodeURIComponent(account.id)}`;
    const simulatorUrl = isMain
      ? '/apps/condo-loan?tab=simulator'
      : `/apps/condo-loan?tab=simulator&account=${encodeURIComponent(account.id)}`;

    if (prefs.notifyCondoLoanDue) {
      const unpaidRows = projection.rows.filter(
        (row) => row.kind === 'scheduled' && row.status !== 'paid' && row.dueDate
      );

      for (const row of unpaidRows) {
        if (!row.dueDate || row.installmentNumber === null) continue;
        const daysUntil = daysBetween(todayIso, row.dueDate);
        // Use actual projected row.totalPaid so the final installment displays exact remaining payoff amount
        const amountLabel = `฿${formatThb(row.totalPaid)}`;
        const dueDateThai = formatThaiDate(row.dueDate);

        if (dueDaysBefore > 0 && daysUntil === dueDaysBefore) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:pre-${dueDaysBefore}d`,
            title: `CondoLoan · อีก ${daysUntil} วันครบกำหนดจ่ายงวดที่ ${row.installmentNumber}${accountSuffix}`,
            body: `${condoName} · ครบกำหนด ${dueDateThai} ยอดผ่อน ${amountLabel}`,
            url: scheduleUrl,
            tag: `condoloan-due-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        } else if (daysUntil === 0) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:today`,
            title: `CondoLoan · วันนี้ครบกำหนดจ่ายงวดที่ ${row.installmentNumber}${accountSuffix}`,
            body: `${condoName} · ยอดผ่อน ${amountLabel} แตะเพื่อบันทึกการจ่าย`,
            url: scheduleUrl,
            tag: `condoloan-due-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        } else if (daysUntil === -1) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:overdue-1d`,
            title: `CondoLoan · เลยกำหนดจ่ายงวดที่ ${row.installmentNumber} แล้ว 1 วัน${accountSuffix}`,
            body: `${condoName} · ครบกำหนดเมื่อ ${dueDateThai} ยอด ${amountLabel}`,
            url: scheduleUrl,
            tag: `condoloan-overdue-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        }
      }
    }

    if (prefs.notifyCondoLoanRefinance && projection.summary.remainingPrincipal > 0) {
      const { targetDate, daysRemaining, milestoneMonths } = projection.summary.refinance;
      if ((REFINANCE_MILESTONE_DAYS as readonly number[]).includes(daysRemaining)) {
        const milestoneLabel = formatMilestoneLabel(milestoneMonths);
        const balanceLabel = `฿${formatThb(projection.summary.remainingPrincipal)}`;
        const title =
          daysRemaining === 0
            ? `CondoLoan · ครบกำหนด ${milestoneLabel} Refinance / Retention แล้ววันนี้${accountSuffix}`
            : `CondoLoan · อีก ${daysRemaining} วันครบกำหนด ${milestoneLabel} Refinance${accountSuffix}`;

        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:refinance:${dedupAccountPrefix}${targetDate}:${daysRemaining}d`,
          title,
          body: `${condoName} · เงินต้นคงเหลือ ${balanceLabel} (เป้าหมาย ${formatThaiDate(targetDate)})`,
          url: simulatorUrl,
          tag: `condoloan-refinance-${account.id}-${targetDate}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }
    }
  }

  // Recurring condo expense renewals (property-level, e.g., annual common fee, 3-year fire insurance)
  if (prefs.notifyCondoLoanDue) {
    for (const exp of state.expenses) {
      if (!exp.nextDueDate || !isValidIsoDate(exp.nextDueDate)) continue;
      const daysUntil = daysBetween(todayIso, exp.nextDueDate);
      if ((EXPENSE_RENEWAL_REMINDER_DAYS as readonly number[]).includes(daysUntil)) {
        const dueThai = formatThaiDate(exp.nextDueDate);
        const amountLabel = `฿${formatThb(exp.amount)}`;
        const title =
          daysUntil === 0
            ? `CondoLoan · วันนี้ครบกำหนด ${exp.title}`
            : `CondoLoan · อีก ${daysUntil} วันครบกำหนด ${exp.title}`;
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:expense:${exp.id}:${exp.nextDueDate}:${daysUntil}d`,
          title,
          body: `${condoName} · กำหนด ${dueThai} (รอบก่อน ${amountLabel})`,
          url: '/apps/condo-loan?tab=expenses',
          tag: `condoloan-exp-${exp.id}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }
    }
  }

  return reminders;
}
