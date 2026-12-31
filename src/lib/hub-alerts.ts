import {
  getEffectiveBenefitRateForMonth,
  getEffectiveHousingBenefitConfig,
  sortHousingBenefitRates,
} from './condoloan/benefit.ts';
import {
  addMonthsClamped,
  daysBetween,
  formatMilestoneLabel,
  formatThaiDate,
  formatThaiMonthYearFromYm,
  getIsoParts,
  isValidIsoDate,
} from './condoloan/dates.ts';
import {
  calculateLoanProjection,
  getAllLoanAccounts,
  MAIN_LOAN_ACCOUNT_ID,
  round2,
  toAccountLoanState,
} from './condoloan/engine.ts';
import type { CondoLoanState } from './condoloan/types.ts';
import { localizeKnownDefaultLabel } from './i18n/messages/condoloan.ts';
import { trLocale, type Locale } from './i18n/types.ts';

export type HubSourceStatus = 'ready' | 'preview' | 'unconfigured' | 'error';

export type HubAlertSource = 'condo-loan' | 'gunkey-condo' | 'subtrack' | 'carfleet';

export type HubAlertSeverity = 'urgent' | 'warning' | 'info';

export type HubAlertTiming = 'overdue' | 'today' | 'soon' | 'upcoming' | 'action';

export type HubAlertCategory =
  | 'loan_payment'
  | 'loan_refinance'
  | 'loan_rate_step'
  | 'loan_expense'
  | 'loan_baac_claim'
  | 'loan_baac_rate'
  | 'rental_invoice'
  | 'rental_lease'
  | 'rental_maintenance'
  | 'rental_reminder'
  | 'subscription_renewal'
  | 'subscription_trial'
  | 'subscription_split'
  | 'subscription_budget'
  | 'carfleet_installment'
  | 'carfleet_payout'
  | 'carfleet_document'
  | 'carfleet_service';

export interface HubAlert {
  id: string;
  source: HubAlertSource;
  sourceName: string;
  category: HubAlertCategory;
  severity: HubAlertSeverity;
  timing: HubAlertTiming;
  title: string;
  detail: string;
  dueDate: string | null;
  daysUntil: number | null;
  amountThb: number | null;
  amountNote?: string | null;
  href: string | null;
  external: boolean;
  actionLabel: string;
}

export interface HubPushLogEntry {
  id: string;
  appSlug: string;
  dedupKey: string;
  title: string;
  body: string;
  targetUrl: string;
  sentAt: string;
}

export interface HubAlertsSummary {
  total: number;
  urgent: number;
  warning: number;
  info: number;
  dueTodayCount: number;
  overdueCount: number;
  bySource: Record<HubAlertSource, number>;
}

export interface HubAlertsBundle {
  generatedAt: string;
  todayIso: string;
  alerts: HubAlert[];
  summary: HubAlertsSummary;
  pushLogs: HubPushLogEntry[];
  sources: {
    condoLoan: HubSourceStatus;
    gunkey: HubSourceStatus;
    subtrack: HubSourceStatus;
    carfleet: HubSourceStatus;
  };
}

export interface GunkeyAlertInput {
  propertySettings: Array<{
    condo_name?: string | null;
    room_number?: string | null;
  }>;
  contracts: Array<{
    status?: string | null;
    tenant_name?: string | null;
    end_date?: string | null;
    monthly_rent?: number | null;
  }>;
  invoices: Array<{
    id?: string | number | null;
    invoice_no?: string | null;
    billing_month?: string | null;
    status?: string | null;
    due_date?: string | null;
    total_amount?: number | null;
  }>;
  maintenanceLogs: Array<{
    id?: string | number | null;
    title?: string | null;
    category?: string | null;
    status?: string | null;
    priority?: string | null;
    reported_date?: string | null;
  }>;
  reminders: Array<{
    id?: string | number | null;
    title?: string | null;
    category?: string | null;
    is_completed?: number | boolean | null;
    due_date?: string | null;
    notify_days_before?: number | null;
    notes?: string | null;
  }>;
}

export interface SubtrackAlertMemberInput {
  id?: string | null;
  name?: string | null;
  share_amount?: number | null;
  is_paid_current_cycle?: boolean | null;
}

export interface SubtrackAlertInput {
  subscriptions: Array<{
    id?: string | null;
    name?: string | null;
    billing_cycle?: string | null;
    price?: number | null;
    currency?: string | null;
    next_billing_date?: string | null;
    status?: string | null;
    share_role?: string | null;
    split_mode?: string | null;
    total_slots?: number | null;
    my_custom_share?: number | null;
    remind_days_before?: number | null;
    manage_url?: string | null;
    subscription_members?: SubtrackAlertMemberInput[] | null;
  }>;
  userSettings: {
    usd_to_thb?: number | null;
    exchange_rates?: Record<string, number> | null;
    monthly_budget_thb?: number | null;
    default_yearly_remind_days?: number | null;
    default_monthly_remind_days?: number | null;
  } | null;
}

export const HUB_ALERTS_UPDATED_EVENT = 'myhub:alerts-updated';

const ALERT_ACK_PREFIX = 'myhub-alerts-ack:';

export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
  THB: 1,
  USD: 35,
  JPY: 0.23,
  EUR: 38,
  SGD: 26,
};

export const CYCLE_MONTHLY_FACTOR: Record<string, number> = {
  monthly: 1,
  yearly: 1 / 12,
  semiannual: 1 / 6,
  quarterly: 1 / 3,
  weekly: 52 / 12,
};

const SEVERITY_RANK: Record<HubAlertSeverity, number> = {
  urgent: 0,
  warning: 1,
  info: 2,
};

const TIMING_RANK: Record<HubAlertTiming, number> = {
  overdue: 0,
  today: 1,
  soon: 2,
  action: 3,
  upcoming: 4,
};

function formatThbAmount(amount: number): string {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(
    Math.round(amount)
  );
}

function extractIsoDay(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(iso) ? iso : null;
}

export function getAlertAckStorageKey(todayIso: string): string {
  return `${ALERT_ACK_PREFIX}${todayIso}`;
}

export function dispatchHubAlertsUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(HUB_ALERTS_UPDATED_EVENT));
  } catch {
    // Ignore dispatch errors in restricted environments
  }
}

export function readAcknowledgedAlertIds(todayIso: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getAlertAckStorageKey(todayIso));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

export function writeAcknowledgedAlertIds(todayIso: string, ids: string[]): void {
  if (typeof window === 'undefined') return;
  const targetKey = getAlertAckStorageKey(todayIso);
  try {
    // Prune stale acknowledgment keys from previous days
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(ALERT_ACK_PREFIX) && key !== targetKey) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }

    const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)));
    if (unique.length === 0) {
      window.localStorage.removeItem(targetKey);
    } else {
      window.localStorage.setItem(targetKey, JSON.stringify(unique));
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
  dispatchHubAlertsUpdated();
}

export function evaluateCondoLoanHubAlerts(
  state: CondoLoanState,
  todayIso: string,
  locale: Locale = 'th'
): HubAlert[] {
  const alerts: HubAlert[] = [];
  const sourceName = 'CondoLoan Tracker';
  const accounts = getAllLoanAccounts(state, locale);
  const hasMultipleAccounts = accounts.length > 1;
  const rawCondoName = state.config.condoName.trim();
  const condoName = rawCondoName
    ? localizeKnownDefaultLabel(rawCondoName, locale)
    : trLocale(locale, 'คอนโดของฉัน', 'My Condo', '我的公寓');

  const benefitConfig = getEffectiveHousingBenefitConfig(state, locale);
  const sortedBenefitRates = sortHousingBenefitRates(benefitConfig.rateHistory);
  const docs = state.documents ?? [];

  const getMainBenefitInfo = (
    yearMonth: string,
    totalPaid: number
  ): { benefitAmount: number; netOutOfPocket: number; note: string | null } => {
    if (!benefitConfig.enabled || benefitConfig.monthlyClaimOverrides[yearMonth] === false) {
      return { benefitAmount: 0, netOutOfPocket: totalPaid, note: null };
    }
    const { rate } = getEffectiveBenefitRateForMonth(sortedBenefitRates, yearMonth);
    if (rate <= 0) {
      return { benefitAmount: 0, netOutOfPocket: totalPaid, note: null };
    }
    const benefitAmount = Math.min(rate, totalPaid);
    if (benefitAmount <= 0) {
      return { benefitAmount: 0, netOutOfPocket: totalPaid, note: null };
    }
    const netOutOfPocket = Math.max(0, totalPaid - benefitAmount);
    return {
      benefitAmount,
      netOutOfPocket,
      note: trLocale(
        locale,
        `จ่ายเอง ฿${formatThbAmount(netOutOfPocket)} (ธ.ก.ส. ช่วย ฿${formatThbAmount(benefitAmount)})`,
        `Out-of-pocket ฿${formatThbAmount(netOutOfPocket)} (BAAC ฿${formatThbAmount(benefitAmount)})`,
        `自付 ฿${formatThbAmount(netOutOfPocket)}（BAAC 补贴 ฿${formatThbAmount(benefitAmount)}）`
      ),
    };
  };

  for (const account of accounts) {
    const accountState = toAccountLoanState(state, account.id);
    if (!accountState) continue;

    const projection = calculateLoanProjection(accountState, todayIso, locale);
    const isMain = account.id === MAIN_LOAN_ACCOUNT_ID;
    const accountSuffix = hasMultipleAccounts ? ` (${account.name})` : '';
    const scheduleUrl = isMain
      ? '/apps/condo-loan?tab=schedule'
      : `/apps/condo-loan?tab=schedule&account=${encodeURIComponent(account.id)}`;
    const simulatorUrl = isMain
      ? '/apps/condo-loan?tab=simulator'
      : `/apps/condo-loan?tab=simulator&account=${encodeURIComponent(account.id)}`;

    // 1. Unpaid scheduled installments (overdue grouped per account + earliest due today/soon)
    const unpaidRows = projection.rows.filter(
      (row) =>
        row.kind === 'scheduled' &&
        row.status !== 'paid' &&
        row.dueDate !== null &&
        row.installmentNumber !== null
    );

    const overdueRows = unpaidRows.filter(
      (row) => row.dueDate !== null && daysBetween(todayIso, row.dueDate) < 0
    );

    if (overdueRows.length === 1) {
      const row = overdueRows[0];
      const dueDate = row.dueDate!;
      const daysUntil = daysBetween(todayIso, dueDate);
      const overdueDays = Math.abs(daysUntil);
      const baac = isMain
        ? getMainBenefitInfo(dueDate.slice(0, 7), row.totalPaid)
        : { benefitAmount: 0, netOutOfPocket: row.totalPaid, note: null };

      alerts.push({
        id: `condoloan:overdue:${account.id}:${row.installmentNumber}`,
        source: 'condo-loan',
        sourceName,
        category: 'loan_payment',
        severity: 'urgent',
        timing: 'overdue',
        title: trLocale(
          locale,
          `เลยกำหนดจ่ายงวดที่ ${row.installmentNumber}${accountSuffix}`,
          `Installment #${row.installmentNumber} overdue${accountSuffix}`,
          `第 ${row.installmentNumber} 期已逾期${accountSuffix}`
        ),
        detail: trLocale(
          locale,
          `${condoName} · ครบกำหนดเมื่อ ${formatThaiDate(dueDate, locale)} (เลย ${overdueDays} วัน)`,
          `${condoName} · Was due ${formatThaiDate(dueDate, locale)} (${overdueDays}d overdue)`,
          `${condoName} · 原到期日 ${formatThaiDate(dueDate, locale)}（已逾期 ${overdueDays} 天）`
        ),
        dueDate,
        daysUntil,
        amountThb: round2(row.totalPaid),
        amountNote: baac.note,
        href: scheduleUrl,
        external: false,
        actionLabel: trLocale(locale, 'บันทึกการจ่าย', 'Record Payment', '记录还款'),
      });
    } else if (overdueRows.length > 1) {
      const sortedOverdue = [...overdueRows].sort((a, b) =>
        (a.dueDate ?? '').localeCompare(b.dueDate ?? '')
      );
      const firstRow = sortedOverdue[0];
      const lastRow = sortedOverdue[sortedOverdue.length - 1];
      const earliestDue = firstRow.dueDate!;
      const daysUntil = daysBetween(todayIso, earliestDue);
      const sumTotal = round2(
        sortedOverdue.reduce((acc, row) => acc + row.totalPaid, 0)
      );
      const minInst = Math.min(...sortedOverdue.map((r) => r.installmentNumber!));
      const maxInst = Math.max(...sortedOverdue.map((r) => r.installmentNumber!));

      alerts.push({
        id: `condoloan:overdue-group:${account.id}:${minInst}-${maxInst}`,
        source: 'condo-loan',
        sourceName,
        category: 'loan_payment',
        severity: 'urgent',
        timing: 'overdue',
        title: trLocale(
          locale,
          `เลยกำหนดจ่าย ${overdueRows.length} งวด (#${minInst}–#${maxInst})${accountSuffix}`,
          `${overdueRows.length} overdue installments (#${minInst}–#${maxInst})${accountSuffix}`,
          `已逾期 ${overdueRows.length} 期（#${minInst}–#${maxInst}）${accountSuffix}`
        ),
        detail: trLocale(
          locale,
          `${condoName} · งวดแรกครบกำหนด ${formatThaiDate(earliestDue, locale)} ถึง ${formatThaiDate(lastRow.dueDate, locale)}`,
          `${condoName} · Earliest due ${formatThaiDate(earliestDue, locale)} through ${formatThaiDate(lastRow.dueDate, locale)}`,
          `${condoName} · 最早到期日 ${formatThaiDate(earliestDue, locale)} 至 ${formatThaiDate(lastRow.dueDate, locale)}`
        ),
        dueDate: earliestDue,
        daysUntil,
        amountThb: sumTotal,
        amountNote: null,
        href: scheduleUrl,
        external: false,
        actionLabel: trLocale(locale, 'บันทึกการจ่าย', 'Record Payment', '记录还款'),
      });
    }

    const upcomingRows = unpaidRows
      .filter((row) => row.dueDate !== null && daysBetween(todayIso, row.dueDate) >= 0)
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));

    const nextRow = upcomingRows[0];
    if (nextRow && nextRow.dueDate && nextRow.installmentNumber !== null) {
      const daysUntil = daysBetween(todayIso, nextRow.dueDate);
      if (daysUntil <= 7) {
        const baac = isMain
          ? getMainBenefitInfo(nextRow.dueDate.slice(0, 7), nextRow.totalPaid)
          : { benefitAmount: 0, netOutOfPocket: nextRow.totalPaid, note: null };
        const isToday = daysUntil === 0;

        alerts.push({
          id: `condoloan:due:${account.id}:${nextRow.installmentNumber}:${nextRow.dueDate}`,
          source: 'condo-loan',
          sourceName,
          category: 'loan_payment',
          severity: isToday ? 'urgent' : 'warning',
          timing: isToday ? 'today' : 'soon',
          title: isToday
            ? trLocale(
                locale,
                `ครบกำหนดจ่ายงวดที่ ${nextRow.installmentNumber} วันนี้${accountSuffix}`,
                `Installment #${nextRow.installmentNumber} due today${accountSuffix}`,
                `第 ${nextRow.installmentNumber} 期今日到期${accountSuffix}`
              )
            : trLocale(
                locale,
                `อีก ${daysUntil} วันครบกำหนดจ่ายงวดที่ ${nextRow.installmentNumber}${accountSuffix}`,
                `Installment #${nextRow.installmentNumber} due in ${daysUntil}d${accountSuffix}`,
                `第 ${nextRow.installmentNumber} 期将在 ${daysUntil} 天后到期${accountSuffix}`
              ),
          detail: trLocale(
            locale,
            `${condoName} · ครบกำหนด ${formatThaiDate(nextRow.dueDate, locale)}`,
            `${condoName} · Due ${formatThaiDate(nextRow.dueDate, locale)}`,
            `${condoName} · 到期日 ${formatThaiDate(nextRow.dueDate, locale)}`
          ),
          dueDate: nextRow.dueDate,
          daysUntil,
          amountThb: round2(nextRow.totalPaid),
          amountNote: baac.note,
          href: scheduleUrl,
          external: false,
          actionLabel: trLocale(locale, 'บันทึกการจ่าย', 'Record Payment', '记录还款'),
        });
      }
    }

    // 2. Refinance / Retention milestone
    if (projection.summary.remainingPrincipal > 0) {
      const { targetDate, daysRemaining, milestoneMonths } = projection.summary.refinance;
      if (daysRemaining <= 90) {
        const milestoneLabel = formatMilestoneLabel(milestoneMonths, locale);
        const severity: HubAlertSeverity =
          daysRemaining <= 0 ? 'urgent' : daysRemaining <= 30 ? 'warning' : 'info';
        const timing: HubAlertTiming =
          daysRemaining < 0
            ? 'overdue'
            : daysRemaining === 0
              ? 'today'
              : daysRemaining <= 30
                ? 'soon'
                : 'upcoming';

        alerts.push({
          id: `condoloan:refinance:${account.id}:${targetDate}`,
          source: 'condo-loan',
          sourceName,
          category: 'loan_refinance',
          severity,
          timing,
          title:
            daysRemaining <= 0
              ? trLocale(
                  locale,
                  `ถึงรอบรีไฟแนนซ์ ${milestoneLabel} แล้ว${accountSuffix}`,
                  `${milestoneLabel} Refinance milestone reached${accountSuffix}`,
                  `已到 ${milestoneLabel} 转贷 / 续约节点${accountSuffix}`
                )
              : trLocale(
                  locale,
                  `อีก ${daysRemaining} วันครบกำหนดรีไฟแนนซ์ ${milestoneLabel}${accountSuffix}`,
                  `${daysRemaining}d until ${milestoneLabel} Refinance${accountSuffix}`,
                  `距离 ${milestoneLabel} 转贷节点还有 ${daysRemaining} 天${accountSuffix}`
                ),
          detail: trLocale(
            locale,
            `${condoName} · เป้าหมาย ${formatThaiDate(targetDate, locale)}`,
            `${condoName} · Target ${formatThaiDate(targetDate, locale)}`,
            `${condoName} · 目标日期 ${formatThaiDate(targetDate, locale)}`
          ),
          dueDate: targetDate,
          daysUntil: daysRemaining,
          amountThb: round2(projection.summary.remainingPrincipal),
          amountNote: trLocale(locale, 'เงินต้นคงเหลือ', 'Remaining principal', '剩余本金'),
          href: simulatorUrl,
          external: false,
          actionLabel: trLocale(locale, 'ดูจำลองรีไฟแนนซ์', 'Open Simulator', '查看转贷模拟'),
        });
      }

      // 3. Interest rate tier step-ups (skip exact refinance milestone date to avoid duplicates)
      const sortedTiers = [...account.config.rateSchedule].sort(
        (a, b) => a.fromMonth - b.fromMonth
      );
      const { year: startY, month: startM, day: startD } = getIsoParts(
        account.config.startDate
      );
      for (let idx = 1; idx < sortedTiers.length; idx += 1) {
        const prevTier = sortedTiers[idx - 1];
        const tier = sortedTiers[idx];
        if (Math.abs(tier.annualRate - prevTier.annualRate) < 0.001) continue;
        const effectiveDate = addMonthsClamped(
          startY,
          startM,
          startD,
          Math.max(0, Math.round(tier.fromMonth) - 1)
        );
        if (effectiveDate === targetDate) continue;
        const daysUntil = daysBetween(todayIso, effectiveDate);
        if (daysUntil >= 0 && daysUntil <= 30) {
          alerts.push({
            id: `condoloan:rate-step:${account.id}:${tier.fromMonth}:${effectiveDate}`,
            source: 'condo-loan',
            sourceName,
            category: 'loan_rate_step',
            severity: daysUntil <= 7 ? 'warning' : 'info',
            timing: daysUntil === 0 ? 'today' : daysUntil <= 7 ? 'soon' : 'upcoming',
            title:
              daysUntil === 0
                ? trLocale(
                    locale,
                    `ดอกเบี้ยปรับเป็น ${tier.annualRate.toFixed(2)}% วันนี้${accountSuffix}`,
                    `Interest rate steps to ${tier.annualRate.toFixed(2)}% today${accountSuffix}`,
                    `今日利率调整为 ${tier.annualRate.toFixed(2)}%${accountSuffix}`
                  )
                : trLocale(
                    locale,
                    `อีก ${daysUntil} วันดอกเบี้ยปรับเป็น ${tier.annualRate.toFixed(2)}%${accountSuffix}`,
                    `Interest rate steps to ${tier.annualRate.toFixed(2)}% in ${daysUntil}d${accountSuffix}`,
                    `${daysUntil} 天后利率将调整为 ${tier.annualRate.toFixed(2)}%${accountSuffix}`
                  ),
            detail: trLocale(
              locale,
              `${condoName} · ${localizeKnownDefaultLabel(tier.label, locale)} (${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%) เริ่ม ${formatThaiDate(effectiveDate, locale)}`,
              `${condoName} · ${localizeKnownDefaultLabel(tier.label, locale)} (${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%) starting ${formatThaiDate(effectiveDate, locale)}`,
              `${condoName} · ${localizeKnownDefaultLabel(tier.label, locale)}（${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%）自 ${formatThaiDate(effectiveDate, locale)} 起生效`
            ),
            dueDate: effectiveDate,
            daysUntil,
            amountThb: null,
            href: simulatorUrl,
            external: false,
            actionLabel: trLocale(locale, 'ดูจำลองรีไฟแนนซ์', 'Open Simulator', '查看转贷模拟'),
          });
        }
      }
    }

    // 4. BAAC Housing Benefit claim receipt reminder (main loan only, paid 0..7d ago without baac_claim doc)
    if (isMain && benefitConfig.enabled) {
      const paidMainRows = projection.rows.filter(
        (row) =>
          row.kind === 'scheduled' &&
          row.status === 'paid' &&
          row.paidDate !== null &&
          row.installmentNumber !== null
      );
      for (const row of paidMainRows) {
        const daysSincePaid = daysBetween(row.paidDate!, todayIso);
        if (daysSincePaid < 0 || daysSincePaid > 7) continue;
        const benefitMonth = (row.dueDate ?? row.paidDate!).slice(0, 7);
        const { benefitAmount } = getMainBenefitInfo(benefitMonth, row.totalPaid);
        if (benefitAmount <= 0) continue;

        const hasBaacDoc = docs.some(
          (doc) =>
            doc.category === 'baac_claim' &&
            (doc.linkedInstallmentNumber === row.installmentNumber ||
              Boolean(doc.documentDate && doc.documentDate.startsWith(benefitMonth)))
        );
        if (hasBaacDoc) continue;

        const ymLabel = formatThaiMonthYearFromYm(benefitMonth, locale);
        alerts.push({
          id: `condoloan:baac-claim:${benefitMonth}:${row.installmentNumber}`,
          source: 'condo-loan',
          sourceName,
          category: 'loan_baac_claim',
          severity: 'warning',
          timing: 'action',
          title: trLocale(
            locale,
            `อย่าลืมแนบใบเสร็จเบิกสวัสดิการ ธ.ก.ส. (${ymLabel})`,
            `Attach BAAC housing benefit receipt (${ymLabel})`,
            `请上传 BAAC 购房补贴收据（${ymLabel}）`
          ),
          detail: trLocale(
            locale,
            `${condoName} · ชำระงวดที่ ${row.installmentNumber} เมื่อ ${formatThaiDate(row.paidDate, locale)} ยังไม่พบเอกสารเบิกสิทธิ์`,
            `${condoName} · Installment #${row.installmentNumber} paid ${formatThaiDate(row.paidDate, locale)} — claim receipt missing`,
            `${condoName} · 第 ${row.installmentNumber} 期已于 ${formatThaiDate(row.paidDate, locale)} 还款，暂未上传申领收据`
          ),
          dueDate: row.paidDate,
          daysUntil: null,
          amountThb: round2(benefitAmount),
          amountNote: trLocale(locale, 'ยอดเบิกสิทธิ์', 'Claimable benefit', '可申领金额'),
          href: '/apps/condo-loan?tab=documents',
          external: false,
          actionLabel: trLocale(locale, 'แนบใบเสร็จ', 'Attach Receipt', '上传收据'),
        });
      }
    }
  }

  // 5. BAAC benefit rate adjustments (0..14 days ahead)
  if (benefitConfig.enabled && sortedBenefitRates.length > 1) {
    for (let idx = 1; idx < sortedBenefitRates.length; idx += 1) {
      const entry = sortedBenefitRates[idx];
      const effectiveIso = `${entry.effectiveMonth}-01`;
      if (!isValidIsoDate(effectiveIso)) continue;
      const daysUntil = daysBetween(todayIso, effectiveIso);
      if (daysUntil >= 0 && daysUntil <= 14) {
        const ymLabel = formatThaiMonthYearFromYm(entry.effectiveMonth, locale);
        alerts.push({
          id: `condoloan:baac-rate:${entry.effectiveMonth}`,
          source: 'condo-loan',
          sourceName,
          category: 'loan_baac_rate',
          severity: 'info',
          timing: daysUntil === 0 ? 'today' : 'upcoming',
          title:
            daysUntil === 0
              ? trLocale(
                  locale,
                  `สวัสดิการ ธ.ก.ส. ปรับเป็นอัตราใหม่เริ่มเดือนนี้ (${ymLabel})`,
                  `BAAC housing benefit rate updates this month (${ymLabel})`,
                  `BAAC 购房补贴本月起调整为新标准（${ymLabel}）`
                )
              : trLocale(
                  locale,
                  `อีก ${daysUntil} วันสวัสดิการ ธ.ก.ส. ปรับอัตรา (${ymLabel})`,
                  `BAAC housing benefit rate updates in ${daysUntil}d (${ymLabel})`,
                  `${daysUntil} 天后 BAAC 购房补贴将调整（${ymLabel}）`
                ),
          detail: trLocale(
            locale,
            `${condoName} · มีผลตั้งแต่ ${ymLabel}${entry.note ? ` (${localizeKnownDefaultLabel(entry.note, locale)})` : ''}`,
            `${condoName} · Effective ${ymLabel}${entry.note ? ` (${localizeKnownDefaultLabel(entry.note, locale)})` : ''}`,
            `${condoName} · 自 ${ymLabel} 起生效${entry.note ? `（${localizeKnownDefaultLabel(entry.note, locale)}）` : ''}`
          ),
          dueDate: effectiveIso,
          daysUntil,
          amountThb: round2(entry.monthlyAmount),
          amountNote: trLocale(locale, 'ต่อเดือน', 'per month', '每月'),
          href: '/apps/condo-loan?tab=dashboard',
          external: false,
          actionLabel: trLocale(locale, 'ดูภาพรวม', 'View Overview', '查看概览'),
        });
      }
    }
  }

  // 6. Recurring condo expenses
  for (const exp of state.expenses) {
    const dueIso = extractIsoDay(exp.nextDueDate);
    if (!dueIso) continue;
    const daysUntil = daysBetween(todayIso, dueIso);
    if (daysUntil > 30) continue;

    const severity: HubAlertSeverity =
      daysUntil <= 0 ? 'urgent' : daysUntil <= 7 ? 'warning' : 'info';
    const timing: HubAlertTiming =
      daysUntil < 0
        ? 'overdue'
        : daysUntil === 0
          ? 'today'
          : daysUntil <= 7
            ? 'soon'
            : 'upcoming';

    alerts.push({
      id: `condoloan:expense:${exp.id}:${dueIso}`,
      source: 'condo-loan',
      sourceName,
      category: 'loan_expense',
      severity,
      timing,
      title:
        daysUntil < 0
          ? trLocale(
              locale,
              `เลยกำหนด${exp.title}`,
              `${exp.title} overdue`,
              `${exp.title} 已逾期`
            )
          : daysUntil === 0
            ? trLocale(
                locale,
                `ครบกำหนด${exp.title} วันนี้`,
                `${exp.title} due today`,
                `${exp.title} 今日到期`
              )
            : trLocale(
                locale,
                `อีก ${daysUntil} วันครบกำหนด${exp.title}`,
                `${exp.title} due in ${daysUntil}d`,
                `${exp.title} 将于 ${daysUntil} 天后到期`
              ),
      detail: trLocale(
        locale,
        `${condoName} · กำหนด ${formatThaiDate(dueIso, locale)}`,
        `${condoName} · Due ${formatThaiDate(dueIso, locale)}`,
        `${condoName} · 到期日 ${formatThaiDate(dueIso, locale)}`
      ),
      dueDate: dueIso,
      daysUntil,
      amountThb: round2(exp.amount),
      href: '/apps/condo-loan?tab=expenses',
      external: false,
      actionLabel: trLocale(locale, 'ดูค่าใช้จ่าย', 'View Expenses', '查看支出'),
    });
  }

  return alerts;
}

export function evaluateGunkeyHubAlerts(
  input: GunkeyAlertInput,
  todayIso: string,
  gunkeyUrl: string | null,
  locale: Locale = 'th'
): HubAlert[] {
  const alerts: HubAlert[] = [];
  const sourceName = 'GunKey Condo';
  const href = gunkeyUrl?.trim() || null;
  const external = Boolean(href);
  const setting = input.propertySettings[0];
  const rawCondo = setting?.condo_name?.trim() || '';
  const condoLabel = rawCondo
    ? setting?.room_number?.trim()
      ? trLocale(
          locale,
          `${rawCondo} ห้อง ${setting.room_number.trim()}`,
          `${rawCondo} Room ${setting.room_number.trim()}`,
          `${rawCondo} ${setting.room_number.trim()}室`
        )
      : rawCondo
    : trLocale(locale, 'คอนโดปล่อยเช่า', 'Rental Condo', '出租公寓');
  const openActionLabel = trLocale(locale, 'เปิด GunKey', 'Open GunKey', '打开 GunKey');

  // 1. Unpaid invoices
  input.invoices.forEach((inv, idx) => {
    if (inv.status === 'paid' || inv.status === 'cancelled') return;
    const dueIso = extractIsoDay(inv.due_date);
    const daysUntil = dueIso ? daysBetween(todayIso, dueIso) : null;
    const amount = round2(Number(inv.total_amount ?? 0));
    const invoiceLabel = inv.invoice_no?.trim() || inv.billing_month?.trim() || `#${idx + 1}`;
    const invoiceKey = inv.id !== undefined && inv.id !== null ? String(inv.id) : `${invoiceLabel}-${idx}`;

    let severity: HubAlertSeverity = 'warning';
    let timing: HubAlertTiming = 'upcoming';
    if (daysUntil !== null && daysUntil < 0) {
      severity = 'urgent';
      timing = 'overdue';
    } else if (daysUntil === 0) {
      severity = 'urgent';
      timing = 'today';
    } else if (daysUntil !== null && daysUntil <= 7) {
      severity = 'warning';
      timing = 'soon';
    }

    alerts.push({
      id: `gunkey:invoice:${invoiceKey}`,
      source: 'gunkey-condo',
      sourceName,
      category: 'rental_invoice',
      severity,
      timing,
      title:
        daysUntil !== null && daysUntil < 0
          ? trLocale(
              locale,
              `บิลค่าเช่าค้างชำระเกินกำหนด (${invoiceLabel})`,
              `Overdue rental invoice (${invoiceLabel})`,
              `租金账单已逾期（${invoiceLabel}）`
            )
          : daysUntil === 0
            ? trLocale(
                locale,
                `บิลค่าเช่าครบกำหนดวันนี้ (${invoiceLabel})`,
                `Rental invoice due today (${invoiceLabel})`,
                `租金账单今日到期（${invoiceLabel}）`
              )
            : trLocale(
                locale,
                `บิลค่าเช่ารอชำระ (${invoiceLabel})`,
                `Unpaid rental invoice (${invoiceLabel})`,
                `待缴租金账单（${invoiceLabel}）`
              ),
      detail: dueIso
        ? trLocale(
            locale,
            `${condoLabel} · กำหนดชำระ ${formatThaiDate(dueIso, locale)}`,
            `${condoLabel} · Due ${formatThaiDate(dueIso, locale)}`,
            `${condoLabel} · 应缴日期 ${formatThaiDate(dueIso, locale)}`
          )
        : trLocale(
            locale,
            `${condoLabel} · ยังไม่ระบุวันครบกำหนด`,
            `${condoLabel} · No due date specified`,
            `${condoLabel} · 未指定到期日`
          ),
      dueDate: dueIso,
      daysUntil,
      amountThb: amount > 0 ? amount : null,
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  // 2. Incomplete reminders
  input.reminders.forEach((rem, idx) => {
    const completed = rem.is_completed === 1 || rem.is_completed === true;
    if (completed) return;
    const dueIso = extractIsoDay(rem.due_date);
    if (!dueIso) return;
    const daysUntil = daysBetween(todayIso, dueIso);
    const windowDays = Math.max(7, Number(rem.notify_days_before ?? 7) || 7);
    if (daysUntil > windowDays) return;

    const severity: HubAlertSeverity =
      daysUntil <= 0 ? 'urgent' : daysUntil <= 7 ? 'warning' : 'info';
    const timing: HubAlertTiming =
      daysUntil < 0
        ? 'overdue'
        : daysUntil === 0
          ? 'today'
          : daysUntil <= 7
            ? 'soon'
            : 'upcoming';
    const titleText =
      rem.title?.trim() ||
      trLocale(locale, 'รายการเตือน GunKey', 'GunKey Reminder', 'GunKey 提醒');
    const remKey = rem.id !== undefined && rem.id !== null ? String(rem.id) : `${dueIso}-${idx}`;

    alerts.push({
      id: `gunkey:reminder:${remKey}`,
      source: 'gunkey-condo',
      sourceName,
      category: 'rental_reminder',
      severity,
      timing,
      title: titleText,
      detail: trLocale(
        locale,
        `${condoLabel} · กำหนด ${formatThaiDate(dueIso, locale)}${rem.notes?.trim() ? ` · ${rem.notes.trim()}` : ''}`,
        `${condoLabel} · Due ${formatThaiDate(dueIso, locale)}${rem.notes?.trim() ? ` · ${rem.notes.trim()}` : ''}`,
        `${condoLabel} · 日期 ${formatThaiDate(dueIso, locale)}${rem.notes?.trim() ? ` · ${rem.notes.trim()}` : ''}`
      ),
      dueDate: dueIso,
      daysUntil,
      amountThb: null,
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  // 3. Active / month-to-month contract lease expiry
  input.contracts.forEach((contract, idx) => {
    if (contract.status !== 'active' && contract.status !== 'month_to_month') return;
    const endIso = extractIsoDay(contract.end_date);
    if (!endIso) return;
    const daysUntil = daysBetween(todayIso, endIso);
    if (daysUntil > 60) return;

    const severity: HubAlertSeverity =
      daysUntil <= 0 ? 'urgent' : daysUntil <= 30 ? 'warning' : 'info';
    const timing: HubAlertTiming =
      daysUntil < 0
        ? 'overdue'
        : daysUntil === 0
          ? 'today'
          : daysUntil <= 30
            ? 'soon'
            : 'upcoming';
    const tenant =
      contract.tenant_name?.trim() ||
      trLocale(locale, 'ผู้เช่าปัจจุบัน', 'Current tenant', '当前租客');

    alerts.push({
      id: `gunkey:lease:${endIso}:${idx}`,
      source: 'gunkey-condo',
      sourceName,
      category: 'rental_lease',
      severity,
      timing,
      title:
        daysUntil < 0
          ? trLocale(locale, 'สัญญาเช่าหมดอายุแล้ว', 'Rental lease expired', '租赁合同已过期')
          : daysUntil === 0
            ? trLocale(locale, 'สัญญาเช่าครบกำหนดวันนี้', 'Rental lease expires today', '租赁合同今日到期')
            : trLocale(
                locale,
                `สัญญาเช่าจะหมดอายุในอีก ${daysUntil} วัน`,
                `Rental lease ends in ${daysUntil}d`,
                `租赁合同将在 ${daysUntil} 天后到期`
              ),
      detail: trLocale(
        locale,
        `${condoLabel} · ผู้เช่า ${tenant} · สิ้นสุด ${formatThaiDate(endIso, locale)}`,
        `${condoLabel} · Tenant ${tenant} · Ends ${formatThaiDate(endIso, locale)}`,
        `${condoLabel} · 租客 ${tenant} · 到期 ${formatThaiDate(endIso, locale)}`
      ),
      dueDate: endIso,
      daysUntil,
      amountThb: contract.monthly_rent ? round2(Number(contract.monthly_rent)) : null,
      amountNote: contract.monthly_rent
        ? trLocale(locale, 'ค่าเช่า/เดือน', 'rent/mo', '月租')
        : null,
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  // 4. Open maintenance logs
  input.maintenanceLogs.forEach((log, idx) => {
    if (log.status === 'resolved' || log.status === 'closed') return;
    const priority = (log.priority ?? 'medium').toLowerCase();
    const isUrgent = priority === 'urgent' || priority === 'high';
    const reportedIso = extractIsoDay(log.reported_date);
    const titleText =
      log.title?.trim() ||
      trLocale(locale, 'งานแจ้งซ่อมรอดำเนินการ', 'Open maintenance request', '待处理维修工单');
    const logKey = log.id !== undefined && log.id !== null ? String(log.id) : `${titleText}-${idx}`;
    const cat = log.category?.trim();

    alerts.push({
      id: `gunkey:maint:${logKey}`,
      source: 'gunkey-condo',
      sourceName,
      category: 'rental_maintenance',
      severity: isUrgent ? 'urgent' : 'warning',
      timing: 'action',
      title: isUrgent
        ? trLocale(
            locale,
            `งานซ่อมด่วน: ${titleText}`,
            `Urgent repair: ${titleText}`,
            `紧急报修：${titleText}`
          )
        : trLocale(
            locale,
            `งานแจ้งซ่อมค้าง: ${titleText}`,
            `Open repair: ${titleText}`,
            `待处理报修：${titleText}`
          ),
      detail: reportedIso
        ? trLocale(
            locale,
            `${condoLabel}${cat ? ` · ${cat}` : ''} · แจ้งเมื่อ ${formatThaiDate(reportedIso, locale)}`,
            `${condoLabel}${cat ? ` · ${cat}` : ''} · Reported ${formatThaiDate(reportedIso, locale)}`,
            `${condoLabel}${cat ? ` · ${cat}` : ''} · 报修日期 ${formatThaiDate(reportedIso, locale)}`
          )
        : `${condoLabel}${cat ? ` · ${cat}` : ''}`,
      dueDate: reportedIso,
      daysUntil: null,
      amountThb: null,
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  return alerts;
}

export function evaluateSubtrackHubAlerts(
  input: SubtrackAlertInput,
  todayIso: string,
  subtrackUrl: string | null,
  locale: Locale = 'th'
): HubAlert[] {
  const alerts: HubAlert[] = [];
  const sourceName = 'SubTrack';
  const href = subtrackUrl?.trim() || null;
  const external = Boolean(href);
  const openActionLabel = trLocale(locale, 'เปิด SubTrack', 'Open SubTrack', '打开 SubTrack');

  const rates: Record<string, number> = {
    ...DEFAULT_EXCHANGE_RATES,
    ...(input.userSettings?.usd_to_thb ? { USD: Number(input.userSettings.usd_to_thb) } : {}),
    ...(input.userSettings?.exchange_rates ?? {}),
  };

  let monthlyNetThb = 0;

  input.subscriptions.forEach((sub, idx) => {
    if (sub.status !== 'active' && sub.status !== 'trial') return;
    const subName = sub.name?.trim() || 'Subscription';
    const subKey = sub.id?.trim() || `${subName}-${idx}`;
    const currency = (sub.currency ?? 'THB').toUpperCase();
    const rate = Number(rates[currency] ?? DEFAULT_EXCHANGE_RATES[currency] ?? 1);
    const price = Math.max(0, Number(sub.price ?? 0));
    const grossThb = round2(price * rate);
    const factor = CYCLE_MONTHLY_FACTOR[sub.billing_cycle ?? 'monthly'] ?? 1;
    const slots = Math.max(1, Number(sub.total_slots ?? 1));
    const isHost = sub.share_role === 'host';
    const hasCustomMyShare =
      sub.split_mode === 'custom' &&
      sub.my_custom_share !== null &&
      sub.my_custom_share !== undefined &&
      !Number.isNaN(Number(sub.my_custom_share));

    const myCycleRaw = isHost
      ? hasCustomMyShare
        ? Number(sub.my_custom_share)
        : price / slots
      : price;
    const myCycleThb = round2(Math.max(0, myCycleRaw * rate));
    monthlyNetThb += myCycleThb * factor;

    // 1. Billing renewal / trial conversion alert
    const billingIso = extractIsoDay(sub.next_billing_date);
    if (billingIso) {
      const daysUntil = daysBetween(todayIso, billingIso);
      const defaultLead =
        sub.billing_cycle === 'yearly'
          ? Number(input.userSettings?.default_yearly_remind_days ?? 30)
          : Number(input.userSettings?.default_monthly_remind_days ?? 3);
      const remindLead =
        sub.remind_days_before !== null && sub.remind_days_before !== undefined
          ? Number(sub.remind_days_before)
          : defaultLead;
      const effectiveWindow = Math.max(7, Number.isFinite(remindLead) ? remindLead : 7);

      if (daysUntil <= effectiveWindow) {
        const isTrial = sub.status === 'trial';
        const severity: HubAlertSeverity =
          daysUntil <= 0 ? 'urgent' : daysUntil <= 7 ? 'warning' : 'info';
        const timing: HubAlertTiming =
          daysUntil < 0
            ? 'overdue'
            : daysUntil === 0
              ? 'today'
              : daysUntil <= 7
                ? 'soon'
                : 'upcoming';

        const title =
          daysUntil < 0
            ? trLocale(
                locale,
                `${subName} เลยรอบตัดเงินแล้ว ${Math.abs(daysUntil)} วัน`,
                `${subName} billing ${Math.abs(daysUntil)}d overdue`,
                `${subName} 账单已逾期 ${Math.abs(daysUntil)} 天`
              )
            : daysUntil === 0
              ? isTrial
                ? trLocale(
                    locale,
                    `${subName} หมดช่วงทดลองฟรีวันนี้`,
                    `${subName} free trial ends today`,
                    `${subName} 免费试用今日结束`
                  )
                : trLocale(
                    locale,
                    `${subName} ตัดรอบวันนี้`,
                    `${subName} renews today`,
                    `${subName} 今日续费`
                  )
              : isTrial
                ? trLocale(
                    locale,
                    `${subName} หมดช่วงทดลองฟรีในอีก ${daysUntil} วัน`,
                    `${subName} trial ends in ${daysUntil}d`,
                    `${subName} 试用将在 ${daysUntil} 天后结束`
                  )
                : trLocale(
                    locale,
                    `${subName} ตัดรอบในอีก ${daysUntil} วัน`,
                    `${subName} renews in ${daysUntil}d`,
                    `${subName} 将于 ${daysUntil} 天后续费`
                  );

        alerts.push({
          id: `subtrack:billing:${subKey}:${billingIso}`,
          source: 'subtrack',
          sourceName,
          category: isTrial ? 'subscription_trial' : 'subscription_renewal',
          severity,
          timing,
          title,
          detail: trLocale(
            locale,
            `${isTrial ? 'เริ่มเรียกเก็บ' : 'วันตัดรอบ'} ${formatThaiDate(billingIso, locale)}${isHost ? ` · แชร์ ${slots} ที่นั่ง` : ''}`,
            `${isTrial ? 'Starts billing' : 'Renews'} ${formatThaiDate(billingIso, locale)}${isHost ? ` · ${slots} split slots` : ''}`,
            `${isTrial ? '开始扣费' : '续费日期'} ${formatThaiDate(billingIso, locale)}${isHost ? ` · ${slots} 人分摊` : ''}`
          ),
          dueDate: billingIso,
          daysUntil,
          amountThb: grossThb,
          amountNote: isHost
            ? trLocale(
                locale,
                `ส่วนของเรา ฿${formatThbAmount(myCycleThb)}`,
                `Your share ฿${formatThbAmount(myCycleThb)}`,
                `个人分摊 ฿${formatThbAmount(myCycleThb)}`
              )
            : null,
          href,
          external,
          actionLabel: openActionLabel,
        });
      }
    }

    // 2. Unpaid split members (exact SubTrack formula)
    if (isHost) {
      const allMembers = sub.subscription_members ?? [];
      const unpaidMembers = allMembers.filter((m) => !m.is_paid_current_cycle);
      if (unpaidMembers.length > 0) {
        let unpaidTotalThb = 0;
        const names: string[] = [];
        const fallbackMyShare = hasCustomMyShare ? Number(sub.my_custom_share) : price / slots;

        for (const member of unpaidMembers) {
          let memberPrice: number;
          if (sub.split_mode === 'equal') {
            memberPrice = price / slots;
          } else if (
            member.share_amount !== null &&
            member.share_amount !== undefined &&
            !Number.isNaN(Number(member.share_amount))
          ) {
            memberPrice = Math.max(0, Number(member.share_amount));
          } else {
            const otherCount = Math.max(1, allMembers.length);
            memberPrice = Math.max(0, (price - fallbackMyShare) / otherCount);
          }
          unpaidTotalThb += memberPrice * rate;
          const mName = member.name?.trim();
          if (mName) names.push(mName);
        }

        const listSeparator = locale === 'zh' ? '、' : ', ';
        const namesLabel =
          names.length > 0
            ? names.slice(0, 4).join(listSeparator) +
              (names.length > 4
                ? trLocale(
                    locale,
                    ` และอีก ${names.length - 4} คน`,
                    ` +${names.length - 4} more`,
                    ` 等 ${names.length - 4} 人`
                  )
                : '')
            : trLocale(
                locale,
                `${unpaidMembers.length} คน`,
                `${unpaidMembers.length} member${unpaidMembers.length > 1 ? 's' : ''}`,
                `${unpaidMembers.length} 位成员`
              );

        alerts.push({
          id: `subtrack:split:${subKey}`,
          source: 'subtrack',
          sourceName,
          category: 'subscription_split',
          severity: 'warning',
          timing: 'action',
          title: trLocale(
            locale,
            `ตี้หาร ${subName} ค้างจ่าย ${unpaidMembers.length} คน`,
            `${subName}: ${unpaidMembers.length} unpaid split member${unpaidMembers.length > 1 ? 's' : ''}`,
            `${subName} 有 ${unpaidMembers.length} 位拼车成员未付款`
          ),
          detail: trLocale(
            locale,
            `ยังไม่ชำระ: ${namesLabel}`,
            `Pending: ${namesLabel}`,
            `待收款：${namesLabel}`
          ),
          dueDate: billingIso,
          daysUntil: null,
          amountThb: round2(unpaidTotalThb),
          amountNote: trLocale(locale, 'ยอดรอเก็บคืน', 'To collect', '待收回金额'),
          href,
          external,
          actionLabel: openActionLabel,
        });
      }
    }
  });

  // 3. Monthly budget exceeded
  const budgetThb = Number(input.userSettings?.monthly_budget_thb ?? 0);
  const roundedNet = round2(monthlyNetThb);
  if (budgetThb > 0 && roundedNet > budgetThb) {
    const overBy = round2(roundedNet - budgetThb);
    alerts.push({
      id: 'subtrack:budget:exceeded',
      source: 'subtrack',
      sourceName,
      category: 'subscription_budget',
      severity: 'warning',
      timing: 'action',
      title: trLocale(
        locale,
        'ค่าสมาชิกรายเดือนเกินงบที่ตั้งไว้',
        'Monthly subscriptions exceed budget',
        '月度订阅支出已超出预算'
      ),
      detail: trLocale(
        locale,
        `เกินงบอยู่ ฿${formatThbAmount(overBy)} จากงบรายเดือน`,
        `Over monthly budget by ฿${formatThbAmount(overBy)}`,
        `超出月度预算 ฿${formatThbAmount(overBy)}`
      ),
      dueDate: null,
      daysUntil: null,
      amountThb: roundedNet,
      amountNote: trLocale(
        locale,
        `งบ ฿${formatThbAmount(budgetThb)}/เดือน`,
        `Budget ฿${formatThbAmount(budgetThb)}/mo`,
        `预算 ฿${formatThbAmount(budgetThb)}/月`
      ),
      href,
      external,
      actionLabel: openActionLabel,
    });
  }

  return alerts;
}

export interface CarFleetAlertInput {
  vehicles: Array<{
    id?: number | string | null;
    name?: string | null;
    license_plate?: string | null;
    status?: string | null;
    is_financed?: boolean | null;
    monthly_installment?: number | null;
    installment_due_day?: number | null;
    current_odometer?: number | null;
    next_service_odometer?: number | null;
    insurance_expiry?: string | null;
    tax_expiry?: string | null;
  }>;
  rentals: Array<{
    id?: number | string | null;
    vehicle_id?: number | string | null;
    start_date?: string | null;
    end_date?: string | null;
    rental_days?: number | null;
    net_owner_amount?: number | null;
    payout_status?: string | null;
    booking_status?: string | null;
  }>;
  installments: Array<{
    id?: number | string | null;
    vehicle_id?: number | string | null;
    billing_month?: string | null;
    installment_no?: number | null;
    due_date?: string | null;
    amount?: number | null;
    status?: string | null;
  }>;
  expenses: Array<{
    id?: number | string | null;
    vehicle_id?: number | string | null;
    expense_date?: string | null;
    amount?: number | null;
  }>;
}

function clampCarFleetDueIso(monthKey: string, dueDay: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return `${monthKey}-05`;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const safeDay = Math.max(1, Math.min(Math.round(dueDay || 5), lastDay));
  return `${monthKey}-${String(safeDay).padStart(2, '0')}`;
}

export function evaluateCarFleetHubAlerts(
  input: CarFleetAlertInput,
  todayIso: string,
  carfleetUrl: string | null,
  locale: Locale = 'th'
): HubAlert[] {
  const alerts: HubAlert[] = [];
  const sourceName = 'CarFleet';
  const href = carfleetUrl?.trim() || null;
  const external = Boolean(href);
  const openActionLabel = trLocale(locale, 'เปิด CarFleet', 'Open CarFleet', '打开 CarFleet');
  const currentMonth = todayIso.slice(0, 7);
  const vehicleById = new Map<string, CarFleetAlertInput['vehicles'][number]>();
  for (const v of input.vehicles) {
    if (v.id !== null && v.id !== undefined) vehicleById.set(String(v.id), v);
  }

  // 1. Overdue / upcoming car installments (<= 7d)
  const coveredVehicleIds = new Set<string>();
  input.installments.forEach((inst, idx) => {
    const vKey = String(inst.vehicle_id ?? '');
    if (inst.billing_month === currentMonth) coveredVehicleIds.add(vKey);
    if (inst.status === 'paid') return;
    const v = vehicleById.get(vKey);
    if (!v || v.status === 'inactive') return;
    const dueIso = extractIsoDay(inst.due_date);
    if (!dueIso) return;
    const daysUntil = daysBetween(todayIso, dueIso);
    if (daysUntil > 7) return;
    const carName = v.name?.trim() || trLocale(locale, 'รถเช่า', 'Rental Car', '出租车辆');
    const severity: HubAlertSeverity = daysUntil <= 0 ? 'urgent' : daysUntil <= 3 ? 'warning' : 'info';
    const timing: HubAlertTiming = daysUntil < 0 ? 'overdue' : daysUntil === 0 ? 'today' : 'soon';

    alerts.push({
      id: `carfleet:inst:${String(inst.id ?? idx)}`,
      source: 'carfleet',
      sourceName,
      category: 'carfleet_installment',
      severity,
      timing,
      title:
        daysUntil < 0
          ? trLocale(locale, `ค่างวด ${carName} เลยกำหนด ${Math.abs(daysUntil)} วัน`, `${carName} installment overdue ${Math.abs(daysUntil)}d`, `${carName} 车贷已逾期 ${Math.abs(daysUntil)} 天`)
          : daysUntil === 0
            ? trLocale(locale, `ค่างวด ${carName} ครบกำหนดวันนี้`, `${carName} installment due today`, `${carName} 车贷今日到期`)
            : trLocale(locale, `ค่างวด ${carName} ครบกำหนดในอีก ${daysUntil} วัน`, `${carName} installment due in ${daysUntil}d`, `${carName} 车贷将于 ${daysUntil} 天后到期`),
      detail: trLocale(
        locale,
        `รอบ ${inst.billing_month ?? currentMonth}${inst.installment_no ? ` · งวดที่ ${inst.installment_no}` : ''} · ${formatThaiDate(dueIso, locale)}`,
        `Cycle ${inst.billing_month ?? currentMonth}${inst.installment_no ? ` · #${inst.installment_no}` : ''} · ${formatThaiDate(dueIso, locale)}`,
        `账期 ${inst.billing_month ?? currentMonth}${inst.installment_no ? ` · 第 ${inst.installment_no} 期` : ''} · ${formatThaiDate(dueIso, locale)}`
      ),
      dueDate: dueIso,
      daysUntil,
      amountThb: Number(inst.amount ?? 0) > 0 ? round2(Number(inst.amount)) : null,
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  // Synthesize current-month installment alert for active financed cars without a row yet
  input.vehicles.forEach((v, idx) => {
    const vKey = String(v.id ?? idx);
    if (!v.is_financed || v.status !== 'active' || coveredVehicleIds.has(vKey)) return;
    if (Number(v.monthly_installment ?? 0) <= 0) return;
    const dueIso = clampCarFleetDueIso(currentMonth, Number(v.installment_due_day ?? 5));
    const daysUntil = daysBetween(todayIso, dueIso);
    if (daysUntil > 7) return;
    const carName = v.name?.trim() || trLocale(locale, 'รถเช่า', 'Rental Car', '出租车辆');
    const severity: HubAlertSeverity = daysUntil <= 0 ? 'urgent' : daysUntil <= 3 ? 'warning' : 'info';
    const timing: HubAlertTiming = daysUntil < 0 ? 'overdue' : daysUntil === 0 ? 'today' : 'soon';

    alerts.push({
      id: `carfleet:inst-synth:${vKey}:${currentMonth}`,
      source: 'carfleet',
      sourceName,
      category: 'carfleet_installment',
      severity,
      timing,
      title:
        daysUntil < 0
          ? trLocale(locale, `ค่างวด ${carName} เลยกำหนด ${Math.abs(daysUntil)} วัน`, `${carName} installment overdue ${Math.abs(daysUntil)}d`, `${carName} 车贷已逾期 ${Math.abs(daysUntil)} 天`)
          : daysUntil === 0
            ? trLocale(locale, `ค่างวด ${carName} ครบกำหนดวันนี้`, `${carName} installment due today`, `${carName} 车贷今日到期`)
            : trLocale(locale, `ค่างวด ${carName} ครบกำหนดในอีก ${daysUntil} วัน`, `${carName} installment due in ${daysUntil}d`, `${carName} 车贷将于 ${daysUntil} 天后到期`),
      detail: trLocale(
        locale,
        `รอบ ${currentMonth} · ${formatThaiDate(dueIso, locale)} (ยังไม่ได้ติ๊กบันทึกจ่าย)`,
        `Cycle ${currentMonth} · ${formatThaiDate(dueIso, locale)} (not yet logged)`,
        `账期 ${currentMonth} · ${formatThaiDate(dueIso, locale)}（尚未记录还款）`
      ),
      dueDate: dueIso,
      daysUntil,
      amountThb: round2(Number(v.monthly_installment)),
      href,
      external,
      actionLabel: openActionLabel,
    });
  });

  // 2. Pending partner payouts (grouped — only ended or completed non-cancelled rounds)
  const pendingRentals = input.rentals.filter((r) => {
    if (r.booking_status === 'cancelled' || r.payout_status === 'paid') return false;
    const endIso = extractIsoDay(r.end_date);
    return !endIso || endIso <= todayIso || r.booking_status === 'completed';
  });
  if (pendingRentals.length > 0) {
    const pendingSum = round2(
      pendingRentals.reduce((s, r) => s + Number(r.net_owner_amount ?? 0), 0)
    );
    alerts.push({
      id: 'carfleet:payout:pending',
      source: 'carfleet',
      sourceName,
      category: 'carfleet_payout',
      severity: 'warning',
      timing: 'action',
      title: trLocale(
        locale,
        `ยอดรถเช่ารอโอนจากเพื่อน (${pendingRentals.length} รายการ)`,
        `CarFleet: ${pendingRentals.length} pending partner payout${pendingRentals.length > 1 ? 's' : ''}`,
        `CarFleet 有 ${pendingRentals.length} 笔租车待结算款项`
      ),
      detail: trLocale(
        locale,
        'รอตรวจสอบและกดรับเงินหลังเพื่อนโอนเคลียร์ยอด',
        'Awaiting partner transfer reconciliation',
        '等待与合作方核对并确认收款'
      ),
      dueDate: null,
      daysUntil: null,
      amountThb: pendingSum,
      amountNote: trLocale(locale, 'ยอดสุทธิรอโอน', 'Pending net payout', '待结算净额'),
      href,
      external,
      actionLabel: openActionLabel,
    });
  }

  // 3. Insurance/Tax expiry (<= 30d) & approaching service odometer (<= 1000 km)
  input.vehicles.forEach((v, idx) => {
    if (v.status === 'inactive') return;
    const vKey = String(v.id ?? idx);
    const carName = v.name?.trim() || trLocale(locale, 'รถเช่า', 'Rental Car', '出租车辆');
    const plateNote = v.license_plate?.trim()
      ? trLocale(locale, `ทะเบียน ${v.license_plate.trim()}`, `Plate ${v.license_plate.trim()}`, `车牌 ${v.license_plate.trim()}`)
      : carName;

    const insIso = extractIsoDay(v.insurance_expiry);
    if (insIso) {
      const daysUntil = daysBetween(todayIso, insIso);
      if (daysUntil <= 30) {
        alerts.push({
          id: `carfleet:doc-ins:${vKey}`,
          source: 'carfleet',
          sourceName,
          category: 'carfleet_document',
          severity: daysUntil <= 7 ? 'urgent' : 'warning',
          timing: daysUntil < 0 ? 'overdue' : daysUntil === 0 ? 'today' : 'soon',
          title:
            daysUntil < 0
              ? trLocale(locale, `ประกันภัย ${carName} หมดอายุแล้ว`, `${carName} insurance expired`, `${carName} 保险已过期`)
              : daysUntil === 0
                ? trLocale(locale, `ประกันภัย ${carName} หมดอายุวันนี้`, `${carName} insurance expires today`, `${carName} 保险今日到期`)
                : trLocale(locale, `ประกันภัย ${carName} หมดอายุในอีก ${daysUntil} วัน`, `${carName} insurance expires in ${daysUntil}d`, `${carName} 保险将在 ${daysUntil} 天后到期`),
          detail: `${plateNote} · ${formatThaiDate(insIso, locale)}`,
          dueDate: insIso,
          daysUntil,
          amountThb: null,
          href,
          external,
          actionLabel: openActionLabel,
        });
      }
    }

    const taxIso = extractIsoDay(v.tax_expiry);
    if (taxIso) {
      const daysUntil = daysBetween(todayIso, taxIso);
      if (daysUntil <= 30) {
        alerts.push({
          id: `carfleet:doc-tax:${vKey}`,
          source: 'carfleet',
          sourceName,
          category: 'carfleet_document',
          severity: daysUntil <= 7 ? 'urgent' : 'warning',
          timing: daysUntil < 0 ? 'overdue' : daysUntil === 0 ? 'today' : 'soon',
          title:
            daysUntil < 0
              ? trLocale(locale, `พ.ร.บ./ภาษี ${carName} หมดอายุแล้ว`, `${carName} tax/ACT expired`, `${carName} 车船税/交强险已过期`)
              : daysUntil === 0
                ? trLocale(locale, `พ.ร.บ./ภาษี ${carName} หมดอายุวันนี้`, `${carName} tax/ACT expires today`, `${carName} 车船税/交强险今日到期`)
                : trLocale(locale, `พ.ร.บ./ภาษี ${carName} หมดอายุในอีก ${daysUntil} วัน`, `${carName} tax/ACT expires in ${daysUntil}d`, `${carName} 车船税/交强险将在 ${daysUntil} 天后到期`),
          detail: `${plateNote} · ${formatThaiDate(taxIso, locale)}`,
          dueDate: taxIso,
          daysUntil,
          amountThb: null,
          href,
          external,
          actionLabel: openActionLabel,
        });
      }
    }

    const nextOdo = Number(v.next_service_odometer ?? 0);
    const curOdo = Number(v.current_odometer ?? 0);
    if (nextOdo > 0 && curOdo > 0) {
      const remKm = nextOdo - curOdo;
      if (remKm <= 1000) {
        alerts.push({
          id: `carfleet:service:${vKey}`,
          source: 'carfleet',
          sourceName,
          category: 'carfleet_service',
          severity: remKm <= 0 ? 'urgent' : 'info',
          timing: remKm <= 0 ? 'overdue' : 'action',
          title:
            remKm <= 0
              ? trLocale(locale, `${carName} ถึงรอบเช็คระยะแล้ว`, `${carName} service overdue`, `${carName} 已到保养里程`)
              : trLocale(locale, `${carName} ใกล้เช็คระยะ (${remKm.toLocaleString()} กม.)`, `${carName} service due in ${remKm.toLocaleString()} km`, `${carName} 距保养仅剩 ${remKm.toLocaleString()} 公里`),
          detail: trLocale(
            locale,
            `ไมล์ปัจจุบัน ${curOdo.toLocaleString()} / เป้า ${nextOdo.toLocaleString()} กม.`,
            `Odometer ${curOdo.toLocaleString()} / target ${nextOdo.toLocaleString()} km`,
            `当前里程 ${curOdo.toLocaleString()} / 目标 ${nextOdo.toLocaleString()} 公里`
          ),
          dueDate: null,
          daysUntil: null,
          amountThb: null,
          href,
          external,
          actionLabel: openActionLabel,
        });
      }
    }
  });

  return alerts;
}

export function sortHubAlerts(alerts: HubAlert[]): HubAlert[] {
  return [...alerts].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;

    const timingDiff = TIMING_RANK[a.timing] - TIMING_RANK[b.timing];
    if (timingDiff !== 0) return timingDiff;

    const aDays = a.daysUntil ?? Number.POSITIVE_INFINITY;
    const bDays = b.daysUntil ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;

    return a.id.localeCompare(b.id);
  });
}

export function summarizeHubAlerts(alerts: HubAlert[]): HubAlertsSummary {
  let urgent = 0;
  let warning = 0;
  let info = 0;
  let dueTodayCount = 0;
  let overdueCount = 0;
  const bySource: Record<HubAlertSource, number> = {
    'condo-loan': 0,
    'gunkey-condo': 0,
    subtrack: 0,
    carfleet: 0,
  };

  for (const alert of alerts) {
    if (alert.severity === 'urgent') urgent += 1;
    else if (alert.severity === 'warning') warning += 1;
    else info += 1;

    if (alert.timing === 'today') dueTodayCount += 1;
    if (alert.timing === 'overdue') overdueCount += 1;

    bySource[alert.source] += 1;
  }

  return {
    total: alerts.length,
    urgent,
    warning,
    info,
    dueTodayCount,
    overdueCount,
    bySource,
  };
}

export function remapExternalAlertUrls(
  alerts: HubAlert[],
  urls: { gunkeyUrl?: string | null; subtrackUrl?: string | null; carfleetUrl?: string | null }
): HubAlert[] {
  const gunkeyHref = urls.gunkeyUrl?.trim() || null;
  const subtrackHref = urls.subtrackUrl?.trim() || null;
  const carfleetHref = urls.carfleetUrl?.trim() || null;

  return alerts.map((alert) => {
    if (alert.source === 'gunkey-condo') {
      const nextHref = gunkeyHref ?? alert.href;
      return { ...alert, href: nextHref, external: Boolean(nextHref) };
    }
    if (alert.source === 'subtrack') {
      const nextHref = subtrackHref ?? alert.href;
      return { ...alert, href: nextHref, external: Boolean(nextHref) };
    }
    if (alert.source === 'carfleet') {
      const nextHref = carfleetHref ?? alert.href;
      return { ...alert, href: nextHref, external: Boolean(nextHref) };
    }
    return alert;
  });
}
