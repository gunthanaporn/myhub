import { getIntlLocale, trLocale, type Locale } from '../i18n/types.ts';
import { normalizeFinancialProfile } from './advisor.ts';
import { normalizeHousingBenefitConfig } from './benefit.ts';
import { formatThaiDate, isValidIsoDate } from './dates.ts';
import type {
  AdHocPayment,
  CondoDocument,
  CondoDocumentCategory,
  CondoExpense,
  CondoLoanState,
  DayCountBasis,
  ExpenseCategory,
  InterestRateTier,
  LoanConfig,
  LoanCycleActionType,
  LoanCycleEvent,
  PortfolioScheduleRow,
  RowBenefitInfo,
  ScheduledPaymentOverride,
  ScheduleRow,
  SubLoanAccount,
  SubLoanCategory,
} from './types.ts';

export const CONDOLOAN_STORAGE_KEY = 'myhub-condoloan-state-v1';
export const CONDOLOAN_DOCS_BUCKET = 'condoloan-docs';

export const MIN_LOAN_AMOUNT = 10_000;
export const MIN_SUB_LOAN_AMOUNT = 1_000;
export const MAX_LOAN_AMOUNT = 500_000_000;
export const MIN_SCHEDULED_PAYMENT = 500;
export const MIN_SUB_LOAN_PAYMENT = 100;
export const MAX_SCHEDULED_PAYMENT = 50_000_000;
export const MAX_SUB_LOANS = 6;
export const MAX_DOCUMENTS = 300;
export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
export const MAX_LOCAL_DATA_URL_LENGTH = 2_200_000;

const CONFIG_META_KEY = '__configMeta';

export const LOAN_WORKSPACE_LEGACY_SELECT_COLUMNS =
  'condo_name, initial_loan_amount, start_date, term_months, scheduled_payment, due_day, refinance_milestone_months, rate_schedule, scheduled_payments, ad_hoc_payments, expenses, updated_at';

export const LOAN_WORKSPACE_SELECT_COLUMNS =
  `${LOAN_WORKSPACE_LEGACY_SELECT_COLUMNS}, metadata, revision`;

const VALID_SUB_LOAN_CATEGORIES = new Set<SubLoanCategory>(['decoration', 'insurance']);

const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'common_fee',
  'fire_insurance',
  'renovation',
  'other',
]);

const VALID_DOCUMENT_CATEGORIES = new Set<CondoDocumentCategory>([
  'receipt',
  'baac_claim',
  'loan_contract',
  'title_deed',
  'insurance',
  'tax_cert',
  'expense_receipt',
  'other',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

function getExpenseCategoryLabelMap(locale: Locale = 'th'): Record<ExpenseCategory, string> {
  return {
    common_fee: trLocale(locale, 'ค่าส่วนกลาง', 'Common Area Fee', '物业费'),
    fire_insurance: trLocale(locale, 'ประกันอัคคีภัย', 'Fire Insurance', '火灾保险'),
    renovation: trLocale(locale, 'ค่าตกแต่ง / ซ่อมแซม', 'Renovation / Repairs', '装修与维修'),
    other: trLocale(locale, 'อื่นๆ', 'Other', '其他'),
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export interface RateScheduleValidationResult {
  ok: boolean;
  error?: string;
  sortedTiers: InterestRateTier[];
}

export function validateRateSchedule(
  tiers: InterestRateTier[],
  options?: { minScheduledPayment?: number; locale?: Locale }
): RateScheduleValidationResult {
  const locale = options?.locale ?? 'th';
  const minPayment = options?.minScheduledPayment ?? MIN_SCHEDULED_PAYMENT;
  if (!Array.isArray(tiers) || tiers.length === 0) {
    return {
      ok: false,
      error: trLocale(
        locale,
        'กรุณาระบุช่วงอัตราดอกเบี้ยอย่างน้อย 1 ช่วง',
        'Please specify at least 1 interest rate tier.',
        '请至少配置 1 个利率阶段。'
      ),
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
        label:
          t.label.trim().slice(0, 80) ||
          trLocale(locale, `ช่วงที่ ${i + 1}`, `Tier ${i + 1}`, `第${i + 1}阶段`),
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
      error: trLocale(
        locale,
        'ช่วงอัตราดอกเบี้ยแรกต้องเริ่มต้นที่งวดที่ 1',
        'The first interest rate tier must start at installment #1.',
        '第一个利率阶段必须从第 1 期开始。'
      ),
      sortedTiers,
    };
  }

  for (let i = 0; i < sortedTiers.length; i += 1) {
    const tier = sortedTiers[i];
    if (!isFiniteNumber(tier.fromMonth) || tier.fromMonth < 1) {
      return {
        ok: false,
        error: trLocale(
          locale,
          `งวดเริ่มต้นของ "${tier.label}" ต้องเป็นตัวเลขตั้งแต่ 1 ขึ้นไป`,
          `Start month for "${tier.label}" must be 1 or greater.`,
          `“${tier.label}”的起始期数必须大于或等于 1。`
        ),
        sortedTiers,
      };
    }
    if (!isFiniteNumber(tier.annualRate) || tier.annualRate < 0 || tier.annualRate > 30) {
      return {
        ok: false,
        error: trLocale(
          locale,
          `อัตราดอกเบี้ยของ "${tier.label}" ต้องอยู่ระหว่าง 0% – 30%`,
          `Interest rate for "${tier.label}" must be between 0% and 30%.`,
          `“${tier.label}”的年利率必须在 0% – 30% 之间。`
        ),
        sortedTiers,
      };
    }
    if (tier.toMonth !== null && (!isFiniteNumber(tier.toMonth) || tier.toMonth < tier.fromMonth)) {
      return {
        ok: false,
        error: trLocale(
          locale,
          `ช่วงงวดของ "${tier.label}" ไม่ถูกต้อง (งวดสิ้นสุดน้อยกว่างวดเริ่มต้น)`,
          `Invalid month range for "${tier.label}" (end month is before start month).`,
          `“${tier.label}”的期数范围无效（结束期数早于起始期数）。`
        ),
        sortedTiers,
      };
    }
    if (
      tier.scheduledPayment !== null &&
      tier.scheduledPayment !== undefined &&
      (tier.scheduledPayment < minPayment ||
        tier.scheduledPayment > MAX_SCHEDULED_PAYMENT)
    ) {
      return {
        ok: false,
        error: trLocale(
          locale,
          `ค่างวดเฉพาะช่วงของ "${tier.label}" ต้องอยู่ระหว่าง ฿${minPayment.toLocaleString('th-TH')} – ฿50,000,000`,
          `Scheduled payment for "${tier.label}" must be between ฿${minPayment.toLocaleString(getIntlLocale(locale))} and ฿50,000,000.`,
          `“${tier.label}”的专属月供必须在 ฿${minPayment.toLocaleString(getIntlLocale(locale))} – ฿50,000,000 之间。`
        ),
        sortedTiers,
      };
    }
    if (i > 0) {
      const prev = sortedTiers[i - 1];
      if (prev.toMonth === null || tier.fromMonth <= prev.toMonth) {
        return {
          ok: false,
          error: trLocale(
            locale,
            `ช่วงงวดของ "${tier.label}" ทับซ้อนกับ "${prev.label}" กรุณาตรวจสอบลำดับงวด`,
            `Month range for "${tier.label}" overlaps with "${prev.label}". Please check tier order.`,
            `“${tier.label}”的期数与“${prev.label}”重叠，请检查顺序。`
          ),
          sortedTiers,
        };
      }
      if (tier.fromMonth > prev.toMonth + 1) {
        return {
          ok: false,
          error: trLocale(
            locale,
            `พบช่วงงวดที่ขาดหายระหว่าง "${prev.label}" (ถึงงวด ${prev.toMonth}) และ "${tier.label}" (เริ่มงวด ${tier.fromMonth}) ควรเริ่มต่อเนื่องที่งวด ${prev.toMonth + 1}`,
            `Gap detected between "${prev.label}" (ends #${prev.toMonth}) and "${tier.label}" (starts #${tier.fromMonth}). It should start at #${prev.toMonth + 1}.`,
            `“${prev.label}”（截至第${prev.toMonth}期）与“${tier.label}”（自第${tier.fromMonth}期起）之间存在断层，应从第${prev.toMonth + 1}期开始。`
          ),
          sortedTiers,
        };
      }
    }
  }

  return { ok: true, sortedTiers };
}

function normalizeRateScheduleRaw(rawSchedule: unknown): InterestRateTier[] | null {
  if (!Array.isArray(rawSchedule) || rawSchedule.length === 0) {
    return null;
  }
  const rateSchedule: InterestRateTier[] = [];
  for (let i = 0; i < rawSchedule.length; i += 1) {
    const t = rawSchedule[i] as Record<string, unknown>;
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
  return rateSchedule;
}

function normalizeLoanConfigRaw(
  rawConfig: Record<string, unknown>,
  fallbackCondoName: string,
  options?: { minLoanAmount?: number; minScheduledPayment?: number }
): LoanConfig | null {
  const condoName =
    typeof rawConfig.condoName === 'string' && rawConfig.condoName.trim().length > 0
      ? rawConfig.condoName.trim().slice(0, 120)
      : fallbackCondoName;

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

  const minAmt = options?.minLoanAmount ?? 0;
  const minPay = options?.minScheduledPayment ?? 0;

  if (
    !isFiniteNumber(initialLoanAmount) ||
    initialLoanAmount <= 0 ||
    initialLoanAmount < minAmt ||
    initialLoanAmount > MAX_LOAN_AMOUNT ||
    !isFiniteNumber(termMonths) ||
    termMonths < 12 ||
    termMonths > 600 ||
    !isFiniteNumber(scheduledPayment) ||
    scheduledPayment <= 0 ||
    scheduledPayment < minPay ||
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

  const rateSchedule = normalizeRateScheduleRaw(rawConfig.rateSchedule);
  if (!rateSchedule) return null;

  return {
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
  };
}

function normalizeScheduledPaymentsRaw(
  raw: unknown
): Record<number, ScheduledPaymentOverride> {
  const scheduledPayments: Record<number, ScheduledPaymentOverride> = {};
  if (!raw || typeof raw !== 'object') return scheduledPayments;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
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

  return scheduledPayments;
}

function normalizeAdHocPaymentsRaw(raw: unknown): AdHocPayment[] {
  const adHocPayments: AdHocPayment[] = [];
  if (!Array.isArray(raw)) return adHocPayments;

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Record<string, unknown>;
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

  return adHocPayments;
}

function normalizeSubLoansRaw(raw: unknown, condoName: string): SubLoanAccount[] {
  if (!Array.isArray(raw)) return [];
  const subLoans: SubLoanAccount[] = [];
  const seenIds = new Set<string>(['main', 'all']);

  for (let i = 0; i < raw.length && subLoans.length < MAX_SUB_LOANS; i += 1) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;

    const rawCat = String(item.category ?? '') as SubLoanCategory;
    const category: SubLoanCategory = VALID_SUB_LOAN_CATEGORIES.has(rawCat)
      ? rawCat
      : 'decoration';

    const rawId =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 64)
        : `sub-${category}-${i + 1}`;
    if (seenIds.has(rawId)) continue;

    const rawConfig = item.config as Record<string, unknown> | undefined;
    if (!rawConfig || typeof rawConfig !== 'object') continue;

    const config = normalizeLoanConfigRaw(rawConfig, condoName);
    if (!config) continue;

    const defaultName =
      category === 'decoration' ? 'สินเชื่อตกแต่งเพิ่มเติม' : 'สินเชื่อซื้อประกัน (MRTA)';
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim().slice(0, 100)
        : defaultName;

    seenIds.add(rawId);
    subLoans.push({
      id: rawId,
      category,
      name,
      taxDeductible: Boolean(item.taxDeductible),
      config,
      scheduledPayments: normalizeScheduledPaymentsRaw(item.scheduledPayments),
      adHocPayments: normalizeAdHocPaymentsRaw(item.adHocPayments),
    });
  }

  return subLoans;
}

const VALID_CYCLE_ACTIONS = new Set<LoanCycleActionType>(['retention', 'refinance']);

function normalizeLoanEventsRaw(raw: unknown): LoanCycleEvent[] {
  if (!Array.isArray(raw)) return [];
  const events: LoanCycleEvent[] = [];
  for (let i = 0; i < raw.length && events.length < 50; i += 1) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const rawAction = String(item.actionType ?? '') as LoanCycleActionType;
    if (!VALID_CYCLE_ACTIONS.has(rawAction)) continue;

    const accountId =
      typeof item.accountId === 'string' && item.accountId.trim()
        ? item.accountId.trim().slice(0, 64)
        : 'main';
    const accountName =
      typeof item.accountName === 'string' && item.accountName.trim()
        ? item.accountName.trim().slice(0, 100)
        : 'สินเชื่อคอนโดหลัก';
    const effectiveFromMonth = Math.round(Number(item.effectiveFromMonth));
    const effectiveDate =
      typeof item.effectiveDate === 'string' ? item.effectiveDate.trim() : '';
    const balanceAtEvent = Number(item.balanceAtEvent);
    const promoRate = Number(item.promoRate);
    const promoMonths = Math.round(Number(item.promoMonths));
    const postRate = Number(item.postRate);
    const upfrontFee = Number(item.upfrontFee ?? 0);

    if (
      !isFiniteNumber(effectiveFromMonth) ||
      effectiveFromMonth < 1 ||
      effectiveFromMonth > 720 ||
      !isValidIsoDate(effectiveDate) ||
      !isFiniteNumber(balanceAtEvent) ||
      balanceAtEvent < 0 ||
      !isFiniteNumber(promoRate) ||
      promoRate < 0 ||
      promoRate > 30 ||
      !isFiniteNumber(promoMonths) ||
      promoMonths < 1 ||
      promoMonths > 600 ||
      !isFiniteNumber(postRate) ||
      postRate < 0 ||
      postRate > 30 ||
      !isFiniteNumber(upfrontFee) ||
      upfrontFee < 0
    ) {
      continue;
    }

    const rawNewPayment =
      item.newScheduledPayment === null ||
      item.newScheduledPayment === undefined ||
      item.newScheduledPayment === ''
        ? null
        : Number(item.newScheduledPayment);

    const entry: LoanCycleEvent = {
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `cycle-${i + 1}`,
      actionType: rawAction,
      accountId,
      accountName,
      effectiveFromMonth,
      effectiveDate,
      balanceAtEvent: Math.round(balanceAtEvent * 100) / 100,
      ...(typeof item.bankName === 'string' && item.bankName.trim()
        ? { bankName: item.bankName.trim().slice(0, 80) }
        : {}),
      promoRate: Math.round(promoRate * 100) / 100,
      promoMonths,
      postRate: Math.round(postRate * 100) / 100,
      upfrontFee: Math.round(upfrontFee * 100) / 100,
      ...(rawNewPayment !== null && isFiniteNumber(rawNewPayment) && rawNewPayment > 0
        ? { newScheduledPayment: Math.round(rawNewPayment * 100) / 100 }
        : {}),
      ...(item.mrtaRefundChecked !== undefined
        ? { mrtaRefundChecked: Boolean(item.mrtaRefundChecked) }
        : {}),
      note: typeof item.note === 'string' ? item.note.slice(0, 300) : '',
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt.trim()
          ? item.createdAt
          : new Date().toISOString(),
    };
    events.push(entry);
  }
  return events;
}

function sanitizeStoragePath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed || trimmed.includes('..') || trimmed.startsWith('/') || /[\x00-\x1f]/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function normalizeDocumentsRaw(raw: unknown): CondoDocument[] {
  if (!Array.isArray(raw)) return [];
  const docs: CondoDocument[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && docs.length < MAX_DOCUMENTS; i += 1) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;

    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 64)
        : `doc-${i + 1}`;
    if (seenIds.has(id)) continue;

    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
    const fileName =
      typeof item.fileName === 'string' && item.fileName.trim()
        ? item.fileName.trim().slice(0, 180)
        : title || 'document';
    const rawCat = String(item.category ?? 'other') as CondoDocumentCategory;
    const category: CondoDocumentCategory = VALID_DOCUMENT_CATEGORIES.has(rawCat)
      ? rawCat
      : 'other';

    const rawMime = typeof item.mimeType === 'string' ? item.mimeType.trim().toLowerCase() : '';
    const mimeType = ALLOWED_DOCUMENT_MIME_TYPES.has(rawMime)
      ? rawMime
      : 'application/octet-stream';

    const fileSizeRaw = Number(item.fileSize ?? 0);
    const fileSize =
      isFiniteNumber(fileSizeRaw) && fileSizeRaw >= 0
        ? Math.min(MAX_DOCUMENT_BYTES * 2, Math.round(fileSizeRaw))
        : 0;

    const storagePath = sanitizeStoragePath(item.storagePath);
    const rawLocalDataUrl =
      typeof item.localDataUrl === 'string' &&
      item.localDataUrl.length <= MAX_LOCAL_DATA_URL_LENGTH &&
      /^data:(image\/(?:jpeg|png|webp|heic|heif)|application\/pdf);base64,/i.test(
        item.localDataUrl
      )
        ? item.localDataUrl
        : undefined;

    if (!title || (!storagePath && !rawLocalDataUrl)) continue;

    const rawDocDate = typeof item.documentDate === 'string' ? item.documentDate.trim() : '';
    const documentDate = isValidIsoDate(rawDocDate)
      ? rawDocDate
      : new Date().toISOString().slice(0, 10);

    const linkedAccountId =
      typeof item.linkedAccountId === 'string' && item.linkedAccountId.trim()
        ? item.linkedAccountId.trim().slice(0, 64)
        : undefined;
    const rawLinkedInst =
      item.linkedInstallmentNumber !== undefined &&
      item.linkedInstallmentNumber !== null &&
      item.linkedInstallmentNumber !== ''
        ? Math.round(Number(item.linkedInstallmentNumber))
        : null;
    const linkedInstallmentNumber =
      rawLinkedInst !== null && isFiniteNumber(rawLinkedInst) && rawLinkedInst >= 1 && rawLinkedInst <= 720
        ? rawLinkedInst
        : undefined;
    const linkedAdHocId =
      typeof item.linkedAdHocId === 'string' && item.linkedAdHocId.trim()
        ? item.linkedAdHocId.trim().slice(0, 64)
        : undefined;
    const linkedExpenseId =
      typeof item.linkedExpenseId === 'string' && item.linkedExpenseId.trim()
        ? item.linkedExpenseId.trim().slice(0, 64)
        : undefined;

    seenIds.add(id);
    docs.push({
      id,
      title,
      category,
      fileName,
      mimeType,
      fileSize,
      storagePath,
      ...(rawLocalDataUrl ? { localDataUrl: rawLocalDataUrl } : {}),
      documentDate,
      ...(linkedAccountId ? { linkedAccountId } : {}),
      ...(linkedInstallmentNumber !== undefined ? { linkedInstallmentNumber } : {}),
      ...(linkedAdHocId ? { linkedAdHocId } : {}),
      ...(linkedExpenseId ? { linkedExpenseId } : {}),
      note: typeof item.note === 'string' ? item.note.trim().slice(0, 300) : '',
      uploadedAt:
        typeof item.uploadedAt === 'string' && item.uploadedAt.trim()
          ? item.uploadedAt
          : new Date().toISOString(),
    });
  }

  return docs;
}

export function validateAndNormalizeState(raw: unknown): CondoLoanState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawConfig = obj.config as Record<string, unknown> | undefined;
  if (!rawConfig || typeof rawConfig !== 'object') return null;

  const config = normalizeLoanConfigRaw(rawConfig, 'คอนโดของฉัน');
  if (!config) return null;

  const scheduledPayments = normalizeScheduledPaymentsRaw(obj.scheduledPayments);
  const adHocPayments = normalizeAdHocPaymentsRaw(obj.adHocPayments);
  const subLoans = normalizeSubLoansRaw(obj.subLoans, config.condoName);
  const loanEvents = normalizeLoanEventsRaw(obj.loanEvents);
  const housingBenefit = normalizeHousingBenefitConfig(obj.housingBenefit);
  const financialProfile = normalizeFinancialProfile(obj.financialProfile);
  const documents = normalizeDocumentsRaw(obj.documents);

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
    config,
    scheduledPayments,
    adHocPayments,
    ...(subLoans.length > 0 ? { subLoans } : {}),
    ...(loanEvents.length > 0 ? { loanEvents } : {}),
    ...(housingBenefit ? { housingBenefit } : {}),
    ...(financialProfile ? { financialProfile } : {}),
    ...(documents.length > 0 ? { documents } : {}),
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
  metadata?: unknown;
  revision?: number | string | null;
  updated_at?: string | null;
}

export function isMissingColumnError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /column .* does not exist|could not find the .* column|schema cache/i.test(message);
}

export function extractWorkspaceRevision(
  data: Pick<LoanWorkspaceDbRow, 'revision'> | null | undefined
): number | null {
  if (!data || data.revision === undefined || data.revision === null) return null;
  const parsed = Math.round(Number(data.revision));
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * Deserializes a `condoloan.loan_workspaces` row into a normalized `CondoLoanState`.
 * Reads extended metadata (`firstDueDate`, `dayCountBasis`, `subLoans`, `loanEvents`, `housingBenefit`, `documents`)
 * from the dedicated `metadata` JSONB column first, with seamless fallback to legacy `scheduled_payments.__configMeta`.
 */
export function deserializeLoanWorkspaceRow(
  data: LoanWorkspaceDbRow
): CondoLoanState | null {
  const rawSched =
    data.scheduled_payments && typeof data.scheduled_payments === 'object'
      ? (data.scheduled_payments as Record<string, unknown>)
      : {};
  const legacyMeta =
    rawSched[CONFIG_META_KEY] && typeof rawSched[CONFIG_META_KEY] === 'object'
      ? (rawSched[CONFIG_META_KEY] as Record<string, unknown>)
      : null;
  const dedicatedMeta =
    data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
      ? (data.metadata as Record<string, unknown>)
      : null;

  const meta: Record<string, unknown> | null =
    legacyMeta || dedicatedMeta
      ? {
          ...(legacyMeta ?? {}),
          ...(dedicatedMeta ?? {}),
        }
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
    subLoans: meta && Array.isArray(meta.subLoans) ? meta.subLoans : undefined,
    loanEvents: meta && Array.isArray(meta.loanEvents) ? meta.loanEvents : undefined,
    housingBenefit:
      meta && meta.housingBenefit && typeof meta.housingBenefit === 'object'
        ? meta.housingBenefit
        : undefined,
    financialProfile:
      meta && meta.financialProfile && typeof meta.financialProfile === 'object'
        ? meta.financialProfile
        : undefined,
    documents: meta && Array.isArray(meta.documents) ? meta.documents : undefined,
    expenses: data.expenses,
    updatedAt: String(data.updated_at ?? new Date().toISOString()),
  });
}

export interface SerializeLoanWorkspaceOptions {
  /**
   * `'metadata'` (default) stores extended fields cleanly in the dedicated `metadata` JSONB column
   * and keeps `scheduled_payments` free of `__configMeta`.
   * `'legacy'` packs extended fields into `scheduled_payments.__configMeta` for unmigrated schemas.
   */
  mode?: 'metadata' | 'legacy';
  /** Optional revision number to include in the payload when using optimistic concurrency control. */
  revision?: number;
}

/**
 * Serializes `CondoLoanState` into an upsert/update payload for `condoloan.loan_workspaces`.
 */
export function serializeLoanWorkspaceRow(
  userId: string,
  state: CondoLoanState,
  options?: SerializeLoanWorkspaceOptions
): Record<string, unknown> {
  const mode = options?.mode ?? 'metadata';
  const scheduledPaymentsPayload: Record<string, unknown> = {
    ...state.scheduledPayments,
  };
  delete scheduledPaymentsPayload[CONFIG_META_KEY];

  const hasSubLoans = Array.isArray(state.subLoans) && state.subLoans.length > 0;
  const hasLoanEvents = Array.isArray(state.loanEvents) && state.loanEvents.length > 0;
  const hasHousingBenefit = Boolean(state.housingBenefit);
  const hasFinancialProfile = Boolean(state.financialProfile);
  const cloudDocs = Array.isArray(state.documents)
    ? state.documents
        .filter((doc) => Boolean(doc.storagePath))
        .map((doc) => {
          const rest = { ...doc };
          delete rest.localDataUrl;
          return rest;
        })
    : [];
  const hasDocuments = cloudDocs.length > 0;

  const metadataObject: Record<string, unknown> = {
    ...(state.config.firstDueDate ? { firstDueDate: state.config.firstDueDate } : {}),
    ...(state.config.dayCountBasis ? { dayCountBasis: state.config.dayCountBasis } : {}),
    ...(hasSubLoans ? { subLoans: state.subLoans } : {}),
    ...(hasLoanEvents ? { loanEvents: state.loanEvents } : {}),
    ...(hasHousingBenefit ? { housingBenefit: state.housingBenefit } : {}),
    ...(hasFinancialProfile ? { financialProfile: state.financialProfile } : {}),
    ...(hasDocuments ? { documents: cloudDocs } : {}),
  };

  const basePayload: Record<string, unknown> = {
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

  if (mode === 'legacy') {
    if (Object.keys(metadataObject).length > 0) {
      scheduledPaymentsPayload[CONFIG_META_KEY] = metadataObject;
    }
    return basePayload;
  }

  basePayload.metadata = metadataObject;
  if (
    options?.revision !== undefined &&
    Number.isFinite(options.revision) &&
    options.revision >= 1
  ) {
    basePayload.revision = Math.round(options.revision);
  }
  return basePayload;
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

function getPaymentStatusLabelMap(locale: Locale = 'th'): Record<ScheduleRow['status'], string> {
  return {
    paid: trLocale(locale, 'ชำระแล้ว', 'Paid', '已支付'),
    upcoming: trLocale(locale, 'รอชำระ', 'Upcoming', '待支付'),
    overdue: trLocale(locale, 'เลยกำหนด', 'Overdue', '已逾期'),
  };
}

function isPortfolioRow(row: ScheduleRow | PortfolioScheduleRow): row is PortfolioScheduleRow {
  return 'accountName' in row && typeof row.accountName === 'string';
}

export function exportScheduleToCsv(
  rows: Array<ScheduleRow | PortfolioScheduleRow>,
  rowBenefitMap?: Record<string, RowBenefitInfo>,
  locale: Locale = 'th'
): string {
  const includeAccountCol = rows.some((r) => isPortfolioRow(r));
  const includeBenefitCols = Boolean(rowBenefitMap);
  const statusLabels = getPaymentStatusLabelMap(locale);
  const headers = [
    ...(includeAccountCol ? [trLocale(locale, 'บัญชีสินเชื่อ', 'Loan Account', '贷款账户')] : []),
    trLocale(locale, 'งวดที่ / ประเภท', 'Installment / Type', '期次 / 类型'),
    trLocale(locale, 'วันครบกำหนด', 'Due Date', '到期日'),
    trLocale(locale, 'วันที่จ่ายจริง', 'Paid Date', '实付日期'),
    trLocale(locale, 'สถานะ', 'Status', '状态'),
    trLocale(locale, 'จำนวนวันคิดดอกเบี้ย', 'Interest Days', '计息天数'),
    trLocale(locale, 'อัตราดอกเบี้ย (%)', 'Interest Rate (%)', '年利率 (%)'),
    trLocale(locale, 'ค่างวดปกติ (บาท)', 'Regular Payment (THB)', '常规月供（泰铢）'),
    trLocale(locale, 'ยอดโปะเพิ่ม (บาท)', 'Extra Payment (THB)', '提前还款（泰铢）'),
    trLocale(locale, 'รวมจ่ายจริง (บาท)', 'Total Paid (THB)', '实付总额（泰铢）'),
    ...(includeBenefitCols
      ? [
          trLocale(locale, 'อัตราสิทธิ์ ธ.ก.ส. (บาท/เดือน)', 'BAAC Rate (THB/mo)', 'BAAC 补贴标准（泰铢/月）'),
          trLocale(locale, 'สวัสดิการ ธ.ก.ส. (บาท)', 'BAAC Benefit (THB)', 'BAAC 补贴（泰铢）'),
          trLocale(locale, 'จ่ายเองสุทธิ (บาท)', 'Net Out-of-Pocket (THB)', '实际自付（泰铢）'),
        ]
      : []),
    trLocale(locale, 'ตัดดอกเบี้ย (บาท)', 'Interest Paid (THB)', '利息支出（泰铢）'),
    trLocale(locale, 'ตัดเงินต้น (บาท)', 'Principal Paid (THB)', '本金偿还（泰铢）'),
    trLocale(locale, 'เงินต้นคงเหลือ (บาท)', 'Remaining Principal (THB)', '剩余本金（泰铢）'),
    trLocale(locale, 'ที่มาดอกเบี้ย', 'Interest Source', '利息来源'),
    trLocale(locale, 'หมายเหตุ', 'Note', '备注'),
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    const label =
      row.kind === 'adhoc'
        ? trLocale(locale, 'โปะกลางเดือน', 'Mid-month Prepayment', '月中提前还款')
        : trLocale(locale, `งวดที่ ${row.installmentNumber}`, `Installment #${row.installmentNumber}`, `第${row.installmentNumber}期`);
    const benefit = rowBenefitMap
      ? rowBenefitMap[row.id] ?? rowBenefitMap[`main:${row.id}`]
      : undefined;
    lines.push(
      [
        ...(includeAccountCol
          ? [
              isPortfolioRow(row)
                ? row.accountName
                : trLocale(locale, 'สินเชื่อคอนโดหลัก', 'Main Condo Loan', '主房贷账户'),
            ]
          : []),
        label,
        row.dueDate ? formatThaiDate(row.dueDate, locale) : '-',
        row.paidDate ? formatThaiDate(row.paidDate, locale) : '-',
        statusLabels[row.status],
        row.daysElapsed,
        row.annualRate.toFixed(2),
        row.scheduledPayment.toFixed(2),
        row.extraPayment.toFixed(2),
        row.totalPaid.toFixed(2),
        ...(includeBenefitCols
          ? [
              benefit ? benefit.applicableRate.toFixed(2) : '0.00',
              benefit ? benefit.benefitAmount.toFixed(2) : '0.00',
              benefit ? benefit.netOutOfPocket.toFixed(2) : row.totalPaid.toFixed(2),
            ]
          : []),
        row.interestPaid.toFixed(2),
        row.principalPaid.toFixed(2),
        row.remainingPrincipal.toFixed(2),
        row.isInterestOverridden
          ? trLocale(locale, 'ตามใบเสร็จธนาคาร', 'Bank Receipt', '银行收据')
          : trLocale(locale, 'คำนวณอัตโนมัติ', 'Auto-calculated', '自动计算'),
        row.note,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportExpensesToCsv(
  expenses: CondoExpense[],
  locale: Locale = 'th'
): string {
  const categoryLabels = getExpenseCategoryLabelMap(locale);
  const headers = [
    trLocale(locale, 'วันที่', 'Date', '日期'),
    trLocale(locale, 'หมวดหมู่', 'Category', '类别'),
    trLocale(locale, 'รายการ', 'Item', '项目'),
    trLocale(locale, 'จำนวนเงิน (บาท)', 'Amount (THB)', '金额（泰铢）'),
    trLocale(locale, 'ครบกำหนดรอบถัดไป', 'Next Due Date', '下次到期日'),
    trLocale(locale, 'หมายเหตุ', 'Note', '备注'),
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));

  for (const exp of sorted) {
    lines.push(
      [
        formatThaiDate(exp.date, locale),
        categoryLabels[exp.category],
        exp.title,
        exp.amount.toFixed(2),
        exp.nextDueDate ? formatThaiDate(exp.nextDueDate, locale) : '-',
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
