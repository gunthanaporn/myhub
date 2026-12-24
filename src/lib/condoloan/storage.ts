import { formatThaiDate, isValidIsoDate } from './dates.ts';
import type {
  AdHocPayment,
  CondoExpense,
  CondoLoanState,
  ExpenseCategory,
  InterestRateTier,
  ScheduledPaymentOverride,
  ScheduleRow,
} from './types.ts';

export const CONDOLOAN_STORAGE_KEY = 'myhub-condoloan-state-v1';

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

  if (
    !isFiniteNumber(initialLoanAmount) ||
    initialLoanAmount <= 0 ||
    initialLoanAmount > 500_000_000 ||
    !isFiniteNumber(termMonths) ||
    termMonths < 12 ||
    termMonths > 600 ||
    !isFiniteNumber(scheduledPayment) ||
    scheduledPayment <= 0 ||
    scheduledPayment > 50_000_000 ||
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
    rateSchedule.push({
      id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `tier-${i + 1}`,
      label:
        typeof t.label === 'string' && t.label.trim()
          ? t.label.trim().slice(0, 80)
          : `ช่วงที่ ${i + 1}`,
      fromMonth,
      toMonth,
      annualRate,
    });
  }
  rateSchedule.sort((a, b) => a.fromMonth - b.fromMonth);

  // Scheduled payment overrides
  const scheduledPayments: Record<number, ScheduledPaymentOverride> = {};
  if (obj.scheduledPayments && typeof obj.scheduledPayments === 'object') {
    for (const [key, value] of Object.entries(
      obj.scheduledPayments as Record<string, unknown>
    )) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      const num = Math.round(Number(item.installmentNumber ?? key));
      const totalPaid = Number(item.totalPaid);
      const paidDate = typeof item.paidDate === 'string' ? item.paidDate.trim() : '';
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
      scheduledPayments[num] = {
        installmentNumber: num,
        isPaid: Boolean(item.isPaid),
        paidDate,
        totalPaid,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      };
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
      if (!isValidIsoDate(paidDate) || !isFiniteNumber(amount) || amount <= 0) continue;
      adHocPayments.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `adhoc-${i + 1}`,
        paidDate,
        amount,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      });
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
      expenses.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `exp-${i + 1}`,
        date,
        category: VALID_EXPENSE_CATEGORIES.has(rawCategory) ? rawCategory : 'other',
        title: title.slice(0, 150),
        amount,
        note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      });
    }
  }

  return {
    version: 1,
    config: {
      condoName,
      initialLoanAmount,
      startDate,
      termMonths,
      scheduledPayment,
      dueDay,
      refinanceMilestoneMonths,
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
        row.note,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportExpensesToCsv(expenses: CondoExpense[]): string {
  const headers = ['วันที่', 'หมวดหมู่', 'รายการ', 'จำนวนเงิน (บาท)', 'หมายเหตุ'];
  const lines = [headers.map(escapeCsvCell).join(',')];
  const sorted = [...expenses].sort((a, b) => (a.date < b.date ? 1 : -1));

  for (const exp of sorted) {
    lines.push(
      [
        formatThaiDate(exp.date),
        EXPENSE_CATEGORY_LABEL[exp.category],
        exp.title,
        exp.amount.toFixed(2),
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
