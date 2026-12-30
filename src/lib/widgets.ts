import { evaluateHousingBenefit } from './condoloan/benefit.ts';
import { daysBetween } from './condoloan/dates.ts';
import { calculatePortfolioProjection } from './condoloan/engine.ts';
import type { CondoLoanState } from './condoloan/types.ts';
import {
  CYCLE_MONTHLY_FACTOR,
  DEFAULT_EXCHANGE_RATES as DEFAULT_RATES,
  type GunkeyAlertInput,
  type HubAlert,
  type HubAlertsSummary,
  type HubSourceStatus,
  type SubtrackAlertInput,
} from './hub-alerts.ts';
import type { Locale } from './i18n/types.ts';
import { trLocale } from './i18n/types.ts';

export type WidgetStatus = HubSourceStatus;

export type GunkeySummaryInput = GunkeyAlertInput;

export interface GunkeySummary {
  status: WidgetStatus;
  message?: string;
  condoName: string;
  roomNumber: string;
  activeTenantName: string | null;
  activeMonthlyRent: number;
  leaseDaysRemaining: number | null;
  unpaidInvoicesCount: number;
  unpaidInvoicesAmount: number;
  overdueInvoicesCount: number;
  openMaintenanceCount: number;
  upcomingRemindersCount: number;
}

export type SubtrackSummaryInput = SubtrackAlertInput;

export interface SubtrackUpcomingItem {
  name: string;
  nextBillingDate: string;
  daysUntil: number;
  amountThb: number;
}

export interface SubtrackSummary {
  status: WidgetStatus;
  message?: string;
  activeCount: number;
  monthlyNetThb: number;
  monthlyBudgetThb: number;
  unpaidMembersCount: number;
  upcomingRenewals: SubtrackUpcomingItem[];
}

export interface NotesSummary {
  status: WidgetStatus;
  message?: string;
  totalCount: number;
  pinnedCount: number;
  latestTitle: string | null;
}

export interface CondoLoanSummary {
  status: WidgetStatus;
  message?: string;
  condoName: string;
  remainingPrincipal: number;
  initialLoanAmount: number;
  payoffProgressPercent: number;
  estimatedInterestSaved: number;
  nextDueDate: string | null;
  nextDueDaysUntil?: number | null;
  dueTodayCount?: number;
  dueSoonCount?: number;
  refinanceDaysRemaining: number | null;
  refinanceMilestoneMonths: number;
  refinanceStatus: 'upcoming' | 'soon' | 'due';
  paidInstallmentsCount: number;
  remainingInstallmentsCount: number;
  overdueCount: number;
  dailyInterestNow: number;
  accountsCount?: number;
  housingBenefitEnabled?: boolean;
  housingBenefitMonthlyRate?: number;
  housingBenefitCumulative?: number;
  monthlyInstallmentTotal?: number;
  monthlyOutOfPocket?: number;
}

export interface HubWidgetBundle {
  generatedAt: string;
  todayIso: string;
  gunkey: GunkeySummary;
  subtrack: SubtrackSummary;
  notes: NotesSummary;
  condoLoan: CondoLoanSummary;
  alerts: HubAlert[];
  alertsSummary: HubAlertsSummary;
}

function parseIsoDayMs(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return Date.UTC(y, m - 1, d);
}

function diffDays(targetDateStr: string | null | undefined, todayStr: string): number | null {
  const targetMs = parseIsoDayMs(targetDateStr);
  const todayMs = parseIsoDayMs(todayStr);
  if (targetMs === null || todayMs === null) return null;
  return Math.round((targetMs - todayMs) / 86_400_000);
}

export function getBangkokDateString(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function summarizeGunkeyData(
  input: GunkeySummaryInput,
  todayStr: string,
  locale: Locale = 'th'
): GunkeySummary {
  const setting = input.propertySettings[0];
  const activeContract =
    input.contracts.find((c) => c.status === 'active' || c.status === 'month_to_month') ??
    null;

  const unpaidInvoices = input.invoices.filter(
    (inv) => inv.status !== 'paid' && inv.status !== 'cancelled'
  );
  const unpaidInvoicesAmount = unpaidInvoices.reduce(
    (sum, inv) => sum + Number(inv.total_amount ?? 0),
    0
  );
  const overdueInvoicesCount = unpaidInvoices.filter((inv) => {
    const days = diffDays(inv.due_date, todayStr);
    return days !== null && days < 0;
  }).length;

  const openMaintenanceCount = input.maintenanceLogs.filter(
    (log) => log.status !== 'resolved' && log.status !== 'closed'
  ).length;

  const upcomingRemindersCount = input.reminders.filter((rem) => {
    const completed = rem.is_completed === 1 || rem.is_completed === true;
    if (completed) return false;
    const days = diffDays(rem.due_date, todayStr);
    return days !== null && days <= 7;
  }).length;

  return {
    status: 'ready',
    condoName:
      setting?.condo_name?.trim() ||
      trLocale(locale, 'คอนโดของคุณ', 'Your Condo', '您的公寓'),
    roomNumber: setting?.room_number?.trim() || '',
    activeTenantName: activeContract?.tenant_name?.trim() || null,
    activeMonthlyRent: Number(activeContract?.monthly_rent ?? 0),
    leaseDaysRemaining: activeContract?.end_date
      ? diffDays(activeContract.end_date, todayStr)
      : null,
    unpaidInvoicesCount: unpaidInvoices.length,
    unpaidInvoicesAmount: Math.round(unpaidInvoicesAmount * 100) / 100,
    overdueInvoicesCount,
    openMaintenanceCount,
    upcomingRemindersCount,
  };
}

export function summarizeSubtrackData(
  input: SubtrackSummaryInput,
  todayStr: string
): SubtrackSummary {
  const rates: Record<string, number> = {
    ...DEFAULT_RATES,
    ...(input.userSettings?.usd_to_thb ? { USD: Number(input.userSettings.usd_to_thb) } : {}),
    ...(input.userSettings?.exchange_rates ?? {}),
  };

  let activeCount = 0;
  let monthlyNetThb = 0;
  let unpaidMembersCount = 0;
  const upcomingRenewals: SubtrackUpcomingItem[] = [];

  for (const sub of input.subscriptions) {
    if (sub.status !== 'active' && sub.status !== 'trial') continue;
    activeCount += 1;

    const currency = (sub.currency ?? 'THB').toUpperCase();
    const rate = Number(rates[currency] ?? DEFAULT_RATES[currency] ?? 1);
    const grossThb = Number(sub.price ?? 0) * rate;
    const factor = CYCLE_MONTHLY_FACTOR[sub.billing_cycle ?? 'monthly'] ?? 1;

    let myCycleThb = grossThb;
    if (sub.share_role === 'host') {
      const slots = Math.max(1, Number(sub.total_slots ?? 1));
      if (sub.split_mode === 'custom' && sub.my_custom_share !== null && sub.my_custom_share !== undefined) {
        myCycleThb = Number(sub.my_custom_share) * rate;
      } else {
        myCycleThb = grossThb / slots;
      }
      for (const member of sub.subscription_members ?? []) {
        if (!member.is_paid_current_cycle) unpaidMembersCount += 1;
      }
    }

    monthlyNetThb += myCycleThb * factor;

    const daysUntil = diffDays(sub.next_billing_date, todayStr);
    if (daysUntil !== null && daysUntil >= 0 && daysUntil <= 7 && sub.next_billing_date) {
      upcomingRenewals.push({
        name: sub.name?.trim() || 'Subscription',
        nextBillingDate: sub.next_billing_date,
        daysUntil,
        amountThb: Math.round(grossThb * 100) / 100,
      });
    }
  }

  upcomingRenewals.sort((a, b) => a.daysUntil - b.daysUntil);

  return {
    status: 'ready',
    activeCount,
    monthlyNetThb: Math.round(monthlyNetThb * 100) / 100,
    monthlyBudgetThb: Number(input.userSettings?.monthly_budget_thb ?? 0),
    unpaidMembersCount,
    upcomingRenewals: upcomingRenewals.slice(0, 5),
  };
}

export function summarizeCondoLoanState(
  state: CondoLoanState,
  todayStr: string
): CondoLoanSummary {
  const portfolio = calculatePortfolioProjection(state, todayStr);
  const { summary } = portfolio;
  const refMonthlyInstallment =
    summary.totalScheduledMonthlyPayment > 0
      ? summary.totalScheduledMonthlyPayment
      : state.config.scheduledPayment;
  const benefitEval = evaluateHousingBenefit({
    state,
    rows: portfolio.rows,
    summary,
    selectedAccountId: portfolio.accounts.length > 1 ? 'all' : 'main',
    referenceMonthlyInstallment: refMonthlyInstallment,
    todayIso: todayStr,
  });

  const nextDueDaysUntil = summary.nextDueRow?.dueDate
    ? daysBetween(todayStr, summary.nextDueRow.dueDate)
    : null;
  let dueTodayCount = 0;
  let dueSoonCount = 0;
  for (const item of summary.nextDueByAccount) {
    if (!item.row.dueDate) continue;
    const d = daysBetween(todayStr, item.row.dueDate);
    if (d === 0) dueTodayCount += 1;
    else if (d >= 1 && d <= 7) dueSoonCount += 1;
  }

  return {
    status: 'ready',
    condoName: state.config.condoName,
    remainingPrincipal: summary.remainingPrincipal,
    initialLoanAmount: summary.initialLoanAmount,
    payoffProgressPercent: summary.payoffProgressPercent,
    estimatedInterestSaved: summary.estimatedInterestSaved,
    nextDueDate: summary.nextDueRow?.dueDate ?? null,
    nextDueDaysUntil,
    dueTodayCount,
    dueSoonCount,
    refinanceDaysRemaining: summary.refinance.daysRemaining,
    refinanceMilestoneMonths: summary.refinance.milestoneMonths,
    refinanceStatus: summary.refinance.status,
    paidInstallmentsCount: summary.paidInstallmentsCount,
    remainingInstallmentsCount: summary.remainingInstallmentsCount,
    overdueCount: summary.overdueCount,
    dailyInterestNow: summary.dailyInterestNow,
    accountsCount: summary.totalAccountsCount,
    housingBenefitEnabled: benefitEval.summary.enabled,
    housingBenefitMonthlyRate: benefitEval.summary.currentMonthlyRate,
    housingBenefitCumulative: benefitEval.summary.cumulativeBenefit,
    monthlyInstallmentTotal: benefitEval.summary.referenceMonthlyInstallment,
    monthlyOutOfPocket: benefitEval.summary.referenceMonthlyOutOfPocket,
  };
}
