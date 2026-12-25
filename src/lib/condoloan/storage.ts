import { formatThaiDate, isValidIsoDate } from './dates.ts';
import type {
  AdHocPayment,
  CondoExpense,
  CondoLoanState,
  DayCountBasis,
  ExpenseCategory,
  InterestRateTier,
  ScheduledPaymentOverride,
  ScheduleRow,
} from './types.ts';

export const CONDOLOAN_STORAGE_KEY = 'myhub-condoloan-state-v1';

export const MIN_LOAN_AMOUNT = 10_000;
export const MAX_LOAN_AMOUNT = 500_000_000;
export const MIN_SCHEDULED_PAYMENT = 500;
export const MAX_SCHEDULED_PAYMENT = 50_000_000;

const CONFIG_META_KEY = '__configMeta';

const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'common_fee',
  'fire_insurance',
  'renovation',
  'other',
]);

const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  common_fee: 'ค่าส่วนกลาง',
  fire_insurance: 'ประกันอัคคีภัย',
  renovation: 'ค่าตกแต่ง / ซ่อมแซม',
  other: 'อื่นๆ',
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export interface RateScheduleValidationResult {
  ok: boolean;
  error?: string;
  sortedTiers: InterestRateTier[];
}

export function validateRateSchedule(
  tiers: InterestRateTier[]
): RateScheduleValidationResult {
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return {
      ok: false,
      error: 'กรุณาระบุช่วงอัตราดอกเบี้ยอย่างน้อย 1 ช่วง',
      sortedTiers: [],
    };
  }

  const sortedTiers: InterestRateTier[] = [...tiers]
    .map((t, i) => {
      const rawSched =
        t.scheduledPayment === null ||
        t.scheduledPayment === undefined ||
        (t.scheduledPayment as unknown) === ''
          ? null
          : Number(t.scheduledPayment);
      return {
        id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `tier-${i + 1}`,
        label: t.label.trim().slice(0, 80) || `ช่วงที่ ${i + 1}`,
        fromMonth: Math.round(Number(t.fromMonth)),
        toMonth:
          t.toMonth === null || t.toMonth === undefined || (t.toMonth as unknown) === ''
            ? null
            : Math.round(Number(t.toMonth)),
        annualRate: Number(t.annualRate),
        scheduledPayment:
          rawSched !== null && Number.isFinite(rawSched) && rawSched > 0
            ? Math.round(rawSched * 100) / 100
            : null,
      };
    })
    .sort((a, b) => a.fromMonth - b.fromMonth);

  if (!isFiniteNumber(sortedTiers[0].fromMonth) || sortedTiers[0].fromMonth !== 1) {
    return {
      ok: false,
      error: 'ช่วงอัตราดอกเบี้ยแรกต้องเริ่มต้นที่งวดที่ 1',
      sortedTiers,
    };
  }

  for (let i = 0; i < sortedTiers.length; i += 1) {
    const tier = sortedTiers[i];
    if (!isFiniteNumber(tier.fromMonth) || tier.fromMonth < 1) {
      return {
        ok: false,
        error: `งวดเริ่มต้นของ "${tier.label}" ต้องเป็นตัวเลขตั้งแต่ 1 ขึ้นไป`,
        sortedTiers,
      };
    }
    if (!isFiniteNumber(tier.annualRate) || tier.annualRate < 0 || tier.annualRate > 30) {
      return {
        ok: false,
        error: `อัตราดอกเบี้ยของ "${tier.label}" ต้องอยู่ระหว่าง 0% – 30%`,
        sortedTiers,
      };
    }
    if (tier.toMonth !== null && (!isFiniteNumber(tier.toMonth) || tier.toMonth < tier.fromMonth)) {
      return {
        ok: false,
        error: `ช่วงงวดของ "${tier.label}" ไม่ถูกต้อง (งวดสิ้นสุดน้อยกว่างวดเริ่มต้น)`,
        sortedTiers,
      };
    }
    if (
      tier.scheduledPayment !== null &&
      tier.scheduledPayment !== undefined &&
      (tier.scheduledPayment < MIN_SCHEDULED_PAYMENT ||
        tier.scheduledPayment > MAX_SCHEDULED_PAYMENT)
    ) {
      return {
        ok: false,
        error: `ค่างวดเฉพาะช่วงของ "${tier.label}" ต้องอยู่ระหว่าง ฿500 – ฿50,000,000`,
        sortedTiers,
      };
    }
    if (i > 0) {
      const prev = sortedTiers[i - 1];
      if (prev.toMonth === null || tier.fromMonth <= prev.toMonth) {
        return {
          ok: false,
          error: `ช่วงงวดของ "${tier.label}" ทับซ้อนกับ "${prev.label}" กรุณาตรวจสอบลำดับงวด`,
          sortedTiers,
        };
      }
      if (tier.fromMonth > prev.toMonth + 1) {
        return {
          ok: false,
          error: `พบช่วงงวดที่ขาดหายระหว่าง "${prev.label}" (ถึงงวด ${prev.toMonth}) และ "${tier.label}" (เริ่มงวด ${tier.fromMonth}) ควรเริ่มต่อเนื่องที่งวด ${prev.toMonth + 1}`,
          sortedTiers,
        };
      }
    }
  }

  return { ok: true, sortedTiers };
}

export function validateAndNormalizeState(raw: unknown): CondoLoanState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawConfig = obj.config as Record<string, unknown> | undefined;
  if (!rawConfig || typeof rawConfig !== 'object') return null;

  const condoName =
    typeof rawConfig.condoName === 'string' && rawConfig.condoName.trim().length > 0
      ? rawConfig.condoName.trim().slice(0, 120)
      : 'คอนโดของฉัน';

  const initialLoanAmount = Number(rawConfig.initialLoanAmount);
  const termMonths = Math.round(Number(rawConfig.termMonths));
  const scheduledPayment = Number(rawConfig.scheduledPayment);
  const dueDay = Math.round(Number(rawConfig.dueDay));
  const refinanceMilestoneMonths = Math.round(
    Number(rawConfig.refinanceMilestoneMonths ?? 36)
  );
  const startDate = typeof rawConfig.startDate === 'string' ? rawConfig.startDate.trim() : '';

  const rawFirstDue =
    typeof rawConfig.firstDueDate === 'string' ? rawConfig.firstDueDate.trim() : '';
  const firstDueDate =
    rawFirstDue && isValidIsoDate(rawFirstDue) && rawFirstDue >= startDate
      ? rawFirstDue
      : null;

  const dayCountBasis: DayCountBasis =
    rawConfig.dayCountBasis === 'actual' ? 'actual' : '365';

  if (
    !isFiniteNumber(initialLoanAmount) ||
    initialLoanAmount <= 0 ||
    initialLoanAmount > MAX_LOAN_AMOUNT ||
    !isFiniteNumber(termMonths) ||
    termMonths < 12 ||
    termMonths > 600 ||
    !isFiniteNumber(scheduledPayment) ||
    scheduledPayment <= 0 ||
    scheduledPayment > MAX_SCHEDULED_PAYMENT ||
    !isFiniteNumber(dueDay) ||
    dueDay < 1 ||
    dueDay > 31 ||
    !isFiniteNumber(refinanceMilestoneMonths) ||
    refinanceMilestoneMonths < 1 ||
    refinanceMilestoneMonths > 600 ||
    !isValidIsoDate(startDate)
  ) {
    return null;
  }

  // Validate interest rate tiers
  if (!Array.isArray(rawConfig.rateSchedule) || rawConfig.rateSchedule.length === 0) {
    return null;
  }
  const rateSchedule: InterestRateTier[] = [];
  for (let i = 0; i < rawConfig.rateSchedule.length; i += 1) {
    const t = rawConfig.rateSchedule[i] as Record<string, unknown>;
    if (!t || typeof t !== 'object') return null;
    const fromMonth = Math.round(Number(t.fromMonth));
    const toMonth =
      t.toMonth === null || t.toMonth === undefined || t.toMonth === ''
        ? null
        : Math.round(Number(t.toMonth));
    const annualRate = Number(t.annualRate);
    const rawTierPayment =
      t.scheduledPayment === null ||
      t.scheduledPayment === undefined ||
      t.scheduledPayment === ''
        ? null
        : Number(t.scheduledPayment);
    if (
      !isFiniteNumber(fromMonth) ||
      fromMonth < 1 ||
      (toMonth !== null && (!isFiniteNumber(toMonth) || toMonth < fromMonth)) ||
      !isFiniteNumber(annualRate) ||
      annualRate < 0 ||
      annualRate > 30
    ) {
      return null;
    }
    const tierEntry: InterestRateTier = {
      id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `tier-${i + 1}`,
      label:
        typeof t.label === 'string' && t.label.trim()
          ? t.label.trim().slice(0, 80)
          : `ช่วงที่ ${i + 1}`,
      fromMonth,
      toMonth,
      annualRate,
    };
    if (
      rawTierPayment !== null &&
      isFiniteNumber(rawTierPayment) &&
      rawTierPayment > 0 &&
      rawTierPayment <= MAX_SCHEDULED_PAYMENT
    ) {
      tierEntry.scheduledPayment = Math.round(rawTierPayment * 100) / 100;
    }
    rateSchedule.push(tierEntry);
  }
  rateSchedule.sort((a, b) => a.fromMonth - b.fromMonth);

  // Scheduled payment overrides
  const scheduledPayments: Record<number, ScheduledPaymentOverride> = {};
  if (obj.scheduledPayments && typeof obj.scheduledPayments === 'object') {
    for (const [key, value] of Object.entries(
      obj.scheduledPayments as Record<string, unknown>
    )) {
      if (key === CONFIG_META_KEY || !value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      const num = Math.round(Number(item.installmentNumber ?? key));
      const totalPaid = Number(item.totalPaid);
      const paidDate = typeof item.paidDate === 'string' ? item.paidDate.trim() : '';
      const rawActualInt =
        item.actualInterestPaid === null ||
        item.actualInterestPaid === undefined ||
        item.actualInterestPaid === ''
          ? null
          : Number(item.actualInterestPaid);
      if (
        !isFiniteNumber(num) ||
        num < 1 ||
        num > 720 ||
        !isFiniteNumber(totalPaid) ||
        totalPaid < 0 ||
        !isValidIsoDate(paidDate)
      ) {
        continue;
      }
      const override: ScheduledPaymentOverride = {
        installmentNumber: num,
        isPaid: Boolean(item.isPaid),
        paidDate,
        totalPaid,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      };
      if (rawActualInt !== null && isFiniteNumber(rawActualInt) && rawActualInt >= 0) {
        override.actualInterestPaid = Math.round(rawActualInt * 100) / 100;
      }
      scheduledPayments[num] = override;
    }
  }

  // Ad-hoc payments
  const adHocPayments: AdHocPayment[] = [];
  if (Array.isArray(obj.adHocPayments)) {
    for (let i = 0; i < obj.adHocPayments.length; i += 1) {
      const item = obj.adHocPayments[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') continue;
      const paidDate = typeof item.paidDate === 'string' ? item.paidDate.trim() : '';
      const amount = Number(item.amount);
      const rawActualInt =
        item.actualInterestPaid === null ||
        item.actualInterestPaid === undefined ||
        item.actualInterestPaid === ''
          ? null
          : Number(item.actualInterestPaid);
      if (!isValidIsoDate(paidDate) || !isFiniteNumber(amount) || amount <= 0) continue;
      const entry: AdHocPayment = {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `adhoc-${i + 1}`,
        paidDate,
        amount,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      };
      if (rawActualInt !== null && isFiniteNumber(rawActualInt) && rawActualInt >= 0) {
        entry.actualInterestPaid = Math.round(rawActualInt * 100) / 100;
      }
      adHocPayments.push(entry);
    }
  }

  // Expenses
  const expenses: CondoExpense[] = [];
  if (Array.isArray(obj.expenses)) {
    for (let i = 0; i < obj.expenses.length; i += 1) {
      const item = obj.expenses[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') continue;
      const date = typeof item.date === 'string' ? item.date.trim() : '';
      const amount = Number(item.amount);
      const rawCategory = String(item.category ?? 'other') as ExpenseCategory;
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!isValidIsoDate(date) || !isFiniteNumber(amount) || amount <= 0 || !title) {
        continue;
      }
      const rawRecurrence =
        item.recurrenceMonths === null ||
        item.recurrenceMonths === undefined ||
        item.recurrenceMonths === ''
          ? null
          : Math.round(Number(item.recurrenceMonths));
      const rawNextDue =
        typeof item.nextDueDate === 'string' ? item.nextDueDate.trim() : '';
      const entry: CondoExpense = {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `exp-${i + 1}`,
        date,
        category: VALID_EXPENSE_CATEGORIES.has(rawCategory) ? rawCategory : 'other',
        title: title.slice(0, 150),
        amount,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      };
      if (
        rawRecurrence !== null &&
        isFiniteNumber(rawRecurrence) &&
        rawRecurrence >= 1 &&
        rawRecurrence <= 120
      ) {
        entry.recurrenceMonths = rawRecurrence;
      }
      if (rawNextDue && isValidIsoDate(rawNextDue)) {
        entry.nextDueDate = rawNextDue;
      }
      expenses.push(entry);
    }
  }

  return {
    version: 1,
    config: {
      condoName,
      initialLoanAmount,
      startDate,
      ...(firstDueDate ? { firstDueDate } : {}),
      termMonths,
      scheduledPayment,
      dueDay,
      refinanceMilestoneMonths,
      dayCountBasis,
      rateSchedule,
    },
    scheduledPayments,
    adHocPayments,
    expenses,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

export interface LoanWorkspaceDbRow {
  condo_name: string;
  initial_loan_amount: number | string;
  start_date: string;
  term_months: number | string;
  scheduled_payment: number | string;
  due_day: number | string;
  refinance_milestone_months?: number | string | null;
  rate_schedule: unknown;
  scheduled_payments: unknown;
  ad_hoc_payments: unknown;
  expenses: unknown;
  updated_at?: string | null;
}

/**
 * Deserializes a `condoloan.loan_workspaces` row into a normalized `CondoLoanState`.
 * Reads optional extended config metadata (`firstDueDate`, `dayCountBasis`) stored
 * backwards-compatibly inside `scheduled_payments.__configMeta` so no SQL migration is required.
 */
export function deserializeLoanWorkspaceRow(
  data: LoanWorkspaceDbRow
): CondoLoanState | null {
  const rawSched =
    data.scheduled_payments && typeof data.scheduled_payments === 'object'
      ? (data.scheduled_payments as Record<string, unknown>)
      : {};
  const meta =
    rawSched[CONFIG_META_KEY] && typeof rawSched[CONFIG_META_KEY] === 'object'
      ? (rawSched[CONFIG_META_KEY] as Record<string, unknown>)
      : null;

  return validateAndNormalizeState({
    version: 1,
    config: {
      condoName: data.condo_name,
      initialLoanAmount: Number(data.initial_loan_amount),
      startDate: String(data.start_date),
      firstDueDate:
        meta && typeof meta.firstDueDate === 'string' ? meta.firstDueDate : null,
      termMonths: Number(data.term_months),
      scheduledPayment: Number(data.scheduled_payment),
      dueDay: Number(data.due_day),
      refinanceMilestoneMonths: Number(data.refinance_milestone_months ?? 36),
      dayCountBasis: meta?.dayCountBasis === 'actual' ? 'actual' : '365',
      rateSchedule: data.rate_schedule,
    },
    scheduledPayments: data.scheduled_payments,
    adHocPayments: data.ad_hoc_payments,
    expenses: data.expenses,
    updatedAt: String(data.updated_at ?? new Date().toISOString()),
  });
}

/**
 * Serializes `CondoLoanState` into an upsert payload for `condoloan.loan_workspaces`.
 * Packs optional `firstDueDate` / `dayCountBasis` into `scheduled_payments.__configMeta`
 * for zero-migration backwards compatibility with existing Supabase schemas.
 */
export function serializeLoanWorkspaceRow(
  userId: string,
  state: CondoLoanState
): Record<string, unknown> {
  const scheduledPaymentsPayload: Record<string, unknown> = {
    ...state.scheduledPayments,
  };
  if (state.config.firstDueDate || state.config.dayCountBasis === 'actual') {
    scheduledPaymentsPayload[CONFIG_META_KEY] = {
      ...(state.config.firstDueDate ? { firstDueDate: state.config.firstDueDate } : {}),
      ...(state.config.dayCountBasis ? { dayCountBasis: state.config.dayCountBasis } : {}),
    };
  }

  return {
    user_id: userId,
    condo_name: state.config.condoName,
    initial_loan_amount: state.config.initialLoanAmount,
    start_date: state.config.startDate,
    term_months: state.config.termMonths,
    scheduled_payment: state.config.scheduledPayment,
    due_day: state.config.dueDay,
    refinance_milestone_months: state.config.refinanceMilestoneMonths,
    rate_schedule: state.config.rateSchedule,
    scheduled_payments: scheduledPaymentsPayload,
    ad_hoc_payments: state.adHocPayments,
    expenses: state.expenses,
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const str = String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

const STATUS_LABEL_TH: Record<ScheduleRow['status'], string> = {
  paid: 'ชำระแล้ว',
  upcoming: 'รอชำระ',
  overdue: 'เลยกำหนด',
};

export function exportScheduleToCsv(rows: ScheduleRow[]): string {
  const headers = [
    'งวดที่ / ประเภท',
    'วันครบกำหนด',
    'วันที่จ่ายจริง',
    'สถานะ',
    'จำนวนวันคิดดอกเบี้ย',
    'อัตราดอกเบี้ย (%)',
    'ค่างวดปกติ (บาท)',
    'ยอดโปะเพิ่ม (บาท)',
    'รวมจ่ายจริง (บาท)',
    'ตัดดอกเบี้ย (บาท)',
    'ตัดเงินต้น (บาท)',
    'เงินต้นคงเหลือ (บาท)',
    'ที่มาดอกเบี้ย',
    'หมายเหตุ',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    const label =
      row.kind === 'adhoc' ? 'โปะกลางเดือน' : `งวดที่ ${row.installmentNumber}`;
    lines.push(
      [
        label,
        row.dueDate ? formatThaiDate(row.dueDate) : '-',
        row.paidDate ? formatThaiDate(row.paidDate) : '-',
        STATUS_LABEL_TH[row.status],
        row.daysElapsed,
        row.annualRate.toFixed(2),
        row.scheduledPayment.toFixed(2),
        row.extraPayment.toFixed(2),
        row.totalPaid.toFixed(2),
        row.interestPaid.toFixed(2),
        row.principalPaid.toFixed(2),
        row.remainingPrincipal.toFixed(2),
        row.isInterestOverridden ? 'ตามใบเสร็จธนาคาร' : 'คำนวณอัตโนมัติ',
        row.note,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportExpensesToCsv(expenses: CondoExpense[]): string {
  const headers = [
    'วันที่',
    'หมวดหมู่',
    'รายการ',
    'จำนวนเงิน (บาท)',
    'ครบกำหนดรอบถัดไป',
    'หมายเหตุ',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));

  for (const exp of sorted) {
    lines.push(
      [
        formatThaiDate(exp.date),
        EXPENSE_CATEGORY_LABEL[exp.category],
        exp.title,
        exp.amount.toFixed(2),
        exp.nextDueDate ? formatThaiDate(exp.nextDueDate) : '-',
        exp.note,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function serializeBackupJson(state: CondoLoanState): string {
  return JSON.stringify(state, null, 2);
}

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
