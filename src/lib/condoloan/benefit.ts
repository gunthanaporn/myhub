import { getIntlLocale, trLocale, type Locale } from '../i18n/types.ts';
import {
  formatDisplayShortYearLabel,
  formatThaiFullMonthYearFromYm,
  formatThaiMonthYearFromYm,
  getBangkokTodayIso,
  isValidYearMonth,
} from './dates.ts';
import { MAIN_LOAN_ACCOUNT_ID, round2 } from './engine.ts';
import type {
  CondoLoanState,
  CumulativeBenefitChartPoint,
  HousingBenefitConfig,
  HousingBenefitEvaluationResult,
  HousingBenefitRateEntry,
  HousingBenefitSummary,
  LoanConfig,
  LoanProjectionSummary,
  MonthlyBenefitChartPoint,
  PortfolioScheduleRow,
  RowBenefitInfo,
  ScheduleRow,
  YearlyBenefitChartPoint,
} from './types.ts';

export const DEFAULT_HOUSING_BENEFIT_RATE = 3_300;
export const MAX_HOUSING_BENEFIT_RATE = 500_000;
export const MAX_HOUSING_BENEFIT_ENTRIES = 100;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function sortHousingBenefitRates(
  rates: HousingBenefitRateEntry[]
): HousingBenefitRateEntry[] {
  return [...rates].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));
}

export function createDefaultHousingBenefitConfig(
  config: Pick<LoanConfig, 'startDate'>,
  locale: Locale = 'th'
): HousingBenefitConfig {
  const startMonth =
    typeof config.startDate === 'string' && isValidYearMonth(config.startDate.slice(0, 7))
      ? config.startDate.slice(0, 7)
      : getBangkokTodayIso().slice(0, 7);

  return {
    enabled: true,
    rateHistory: [
      {
        id: 'baac-rate-initial',
        effectiveMonth: startMonth,
        monthlyAmount: DEFAULT_HOUSING_BENEFIT_RATE,
        note: trLocale(locale, 'อัตราเริ่มต้น', 'Initial Rate', '初始额度'),
      },
    ],
    monthlyClaimOverrides: {},
  };
}

export function getEffectiveHousingBenefitConfig(
  state: Pick<CondoLoanState, 'config' | 'housingBenefit'>,
  locale: Locale = 'th'
): HousingBenefitConfig {
  if (state.housingBenefit) {
    return {
      enabled: Boolean(state.housingBenefit.enabled),
      rateHistory: sortHousingBenefitRates(state.housingBenefit.rateHistory),
      monthlyClaimOverrides: { ...state.housingBenefit.monthlyClaimOverrides },
    };
  }
  return createDefaultHousingBenefitConfig(state.config, locale);
}

export interface RateEntryValidationResult {
  ok: boolean;
  error?: string;
  entry?: HousingBenefitRateEntry;
}

export function validateHousingBenefitRateInput(
  input: {
    id?: string;
    effectiveMonth: string;
    monthlyAmount: number;
    note?: string;
  },
  existingRates: HousingBenefitRateEntry[],
  editingId?: string | null,
  locale: Locale = 'th'
): RateEntryValidationResult {
  const effectiveMonth = typeof input.effectiveMonth === 'string' ? input.effectiveMonth.trim() : '';
  if (!isValidYearMonth(effectiveMonth)) {
    return {
      ok: false,
      error: trLocale(
        locale,
        'กรุณาเลือกเดือนและปีที่มีผลบังคับใช้ให้ถูกต้อง (รูปแบบ YYYY-MM)',
        'Please select a valid effective month and year (YYYY-MM).',
        '请选择有效的生效月份（YYYY-MM 格式）。'
      ),
    };
  }

  const amount = Number(input.monthlyAmount);
  if (!isFiniteNumber(amount) || amount < 0) {
    return {
      ok: false,
      error: trLocale(
        locale,
        'จำนวนเงินสวัสดิการต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป (ห้ามติดลบ)',
        'Benefit amount must be 0 THB or higher (cannot be negative).',
        '补贴金额必须大于或等于 0 泰铢（不能为负数）。'
      ),
    };
  }
  if (amount > MAX_HOUSING_BENEFIT_RATE) {
    const maxStr = MAX_HOUSING_BENEFIT_RATE.toLocaleString(getIntlLocale(locale));
    return {
      ok: false,
      error: trLocale(
        locale,
        `จำนวนเงินสวัสดิการต่อเดือนต้องไม่เกิน ${maxStr} บาท`,
        `Monthly benefit amount cannot exceed ${maxStr} THB.`,
        `每月补贴金额不能超过 ${maxStr} 泰铢。`
      ),
    };
  }

  const duplicate = existingRates.find(
    (item) => item.effectiveMonth === effectiveMonth && item.id !== editingId
  );
  if (duplicate) {
    const ymLabel = formatThaiMonthYearFromYm(effectiveMonth, locale);
    const dupStr = duplicate.monthlyAmount.toLocaleString(getIntlLocale(locale));
    return {
      ok: false,
      error: trLocale(
        locale,
        `เดือน ${ymLabel} มีอัตราเงินสวัสดิการอยู่แล้ว (${dupStr} บาท/เดือน) กรุณาแก้ไขรายการเดิมหรือเลือกเดือนอื่น`,
        `${ymLabel} already has a benefit rate (${dupStr} THB/mo). Please edit the existing entry or choose another month.`,
        `${ymLabel} 已存在补贴标准（${dupStr} 泰铢/月），请编辑现有记录或选择其他月份。`
      ),
    };
  }

  const cleanedNote =
    typeof input.note === 'string' && input.note.trim().length > 0
      ? input.note.trim().slice(0, 150)
      : existingRates.length === 0
        ? trLocale(locale, 'อัตราเริ่มต้น', 'Initial Rate', '初始额度')
        : trLocale(locale, 'ปรับอัตราเงินสวัสดิการ', 'Benefit Rate Adjustment', '补贴额度调整');

  return {
    ok: true,
    entry: {
      id:
        typeof input.id === 'string' && input.id.trim().length > 0
          ? input.id.trim().slice(0, 64)
          : `baac-rate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      effectiveMonth,
      monthlyAmount: round2(amount),
      note: cleanedNote,
    },
  };
}

export interface RateHistoryValidationResult {
  ok: boolean;
  error?: string;
  sortedRates: HousingBenefitRateEntry[];
}

export function validateHousingBenefitRates(
  rates: HousingBenefitRateEntry[],
  locale: Locale = 'th'
): RateHistoryValidationResult {
  if (!Array.isArray(rates)) {
    return {
      ok: false,
      error: trLocale(
        locale,
        'ข้อมูลประวัติอัตราเงินสวัสดิการไม่ถูกต้อง',
        'Invalid housing benefit rate history.',
        '购房补贴历史记录无效。'
      ),
      sortedRates: [],
    };
  }

  const seenMonths = new Set<string>();
  const normalized: HousingBenefitRateEntry[] = [];

  for (let i = 0; i < rates.length; i += 1) {
    const item = rates[i];
    const ym = typeof item.effectiveMonth === 'string' ? item.effectiveMonth.trim() : '';
    const amount = Number(item.monthlyAmount);

    if (!isValidYearMonth(ym)) {
      return {
        ok: false,
        error: trLocale(
          locale,
          `รายการที่ ${i + 1} มีเดือน/ปีที่มีผลบังคับใช้ไม่ถูกต้อง`,
          `Entry #${i + 1} has an invalid effective month/year.`,
          `第 ${i + 1} 条记录的生效月份无效。`
        ),
        sortedRates: [],
      };
    }
    if (!isFiniteNumber(amount) || amount < 0 || amount > MAX_HOUSING_BENEFIT_RATE) {
      const ymLabel = formatThaiMonthYearFromYm(ym, locale);
      const maxStr = MAX_HOUSING_BENEFIT_RATE.toLocaleString(getIntlLocale(locale));
      return {
        ok: false,
        error: trLocale(
          locale,
          `จำนวนเงินสวัสดิการเดือน ${ymLabel} ต้องอยู่ระหว่าง 0 – ${maxStr} บาท`,
          `Benefit amount for ${ymLabel} must be between 0 and ${maxStr} THB.`,
          `${ymLabel} 的补贴金额必须在 0 – ${maxStr} 泰铢之间。`
        ),
        sortedRates: [],
      };
    }
    if (seenMonths.has(ym)) {
      const ymLabel = formatThaiMonthYearFromYm(ym, locale);
      return {
        ok: false,
        error: trLocale(
          locale,
          `พบเดือนที่มีผลบังคับใช้ซ้ำกัน (${ymLabel}) กรุณาตรวจสอบรายการอีกครั้ง`,
          `Duplicate effective month found (${ymLabel}). Please check your entries.`,
          `发现重复的生效月份（${ymLabel}），请检查记录。`
        ),
        sortedRates: [],
      };
    }

    seenMonths.add(ym);
    normalized.push({
      id:
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim().slice(0, 64)
          : `baac-rate-${i + 1}`,
      effectiveMonth: ym,
      monthlyAmount: round2(amount),
      note:
        typeof item.note === 'string' && item.note.trim().length > 0
          ? item.note.trim().slice(0, 150)
          : i === 0
            ? trLocale(locale, 'อัตราเริ่มต้น', 'Initial Rate', '初始额度')
            : trLocale(locale, 'ปรับอัตราเงินสวัสดิการ', 'Benefit Rate Adjustment', '补贴额度调整'),
    });
  }

  return {
    ok: true,
    sortedRates: sortHousingBenefitRates(normalized),
  };
}

export function normalizeHousingBenefitConfig(
  raw: unknown
): HousingBenefitConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled !== false;

  const rateHistory: HousingBenefitRateEntry[] = [];
  const seenMonths = new Set<string>();
  if (Array.isArray(obj.rateHistory)) {
    for (let i = 0; i < obj.rateHistory.length && rateHistory.length < MAX_HOUSING_BENEFIT_ENTRIES; i += 1) {
      const item = obj.rateHistory[i] as Record<string, unknown>;
      if (!item || typeof item !== 'object') continue;
      const effectiveMonth =
        typeof item.effectiveMonth === 'string' ? item.effectiveMonth.trim() : '';
      const monthlyAmount = Number(item.monthlyAmount);
      if (
        !isValidYearMonth(effectiveMonth) ||
        seenMonths.has(effectiveMonth) ||
        !isFiniteNumber(monthlyAmount) ||
        monthlyAmount < 0 ||
        monthlyAmount > MAX_HOUSING_BENEFIT_RATE
      ) {
        continue;
      }
      seenMonths.add(effectiveMonth);
      rateHistory.push({
        id:
          typeof item.id === 'string' && item.id.trim().length > 0
            ? item.id.trim().slice(0, 64)
            : `baac-rate-${i + 1}`,
        effectiveMonth,
        monthlyAmount: round2(monthlyAmount),
        note: typeof item.note === 'string' ? item.note.trim().slice(0, 150) : '',
      });
    }
  }

  const monthlyClaimOverrides: Record<string, boolean> = {};
  if (obj.monthlyClaimOverrides && typeof obj.monthlyClaimOverrides === 'object') {
    for (const [key, value] of Object.entries(
      obj.monthlyClaimOverrides as Record<string, unknown>
    )) {
      const ym = key.trim();
      if (isValidYearMonth(ym) && typeof value === 'boolean') {
        monthlyClaimOverrides[ym] = value;
      }
    }
  }

  return {
    enabled,
    rateHistory: sortHousingBenefitRates(rateHistory),
    monthlyClaimOverrides,
  };
}

/**
 * Resolves the active BAAC housing benefit rate for a given YYYY-MM month.
 * Always selects the latest rate entry with effectiveMonth <= yearMonth,
 * ensuring future rate adjustments never retroactively alter past months.
 */
export function getEffectiveBenefitRateForMonth(
  rateHistory: HousingBenefitRateEntry[],
  yearMonth: string
): { rate: number; entry: HousingBenefitRateEntry | null } {
  if (!Array.isArray(rateHistory) || rateHistory.length === 0 || !isValidYearMonth(yearMonth)) {
    return { rate: 0, entry: null };
  }
  const sorted = sortHousingBenefitRates(rateHistory);
  let matched: HousingBenefitRateEntry | null = null;
  for (const entry of sorted) {
    if (entry.effectiveMonth <= yearMonth) {
      matched = entry;
    } else {
      break;
    }
  }
  return {
    rate: matched ? round2(Math.max(0, matched.monthlyAmount)) : 0,
    entry: matched,
  };
}

export function getRowBenefitMonth(
  row: Pick<ScheduleRow, 'dueDate' | 'effectiveDate'>
): string {
  const source = row.dueDate ?? row.effectiveDate;
  return source.slice(0, 7);
}

export interface EvaluateHousingBenefitParams {
  state: CondoLoanState;
  rows: PortfolioScheduleRow[];
  summary: LoanProjectionSummary;
  selectedAccountId: 'all' | string;
  referenceMonthlyInstallment?: number;
  todayIso?: string;
  locale?: Locale;
}

/**
 * Evaluates BAAC housing benefit metrics, per-row out-of-pocket breakdown, and chart series.
 * Pure read-only layer over loan projection rows: NEVER modifies loan principal, interest, or remaining balance.
 */
export function evaluateHousingBenefit({
  state,
  rows,
  summary,
  selectedAccountId,
  referenceMonthlyInstallment,
  todayIso,
  locale = 'th',
}: EvaluateHousingBenefitParams): HousingBenefitEvaluationResult {
  const today = todayIso ?? getBangkokTodayIso();
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();

  const config = getEffectiveHousingBenefitConfig(state, locale);
  const sortedRates = sortHousingBenefitRates(config.rateHistory);
  const isSubLoanOnlyView =
    selectedAccountId !== 'all' && selectedAccountId !== MAIN_LOAN_ACCOUNT_ID;

  const { rate: rawCurrentRate, entry: currentRateEntry } =
    getEffectiveBenefitRateForMonth(sortedRates, currentMonth);
  const currentMonthlyRate = config.enabled ? rawCurrentRate : 0;
  const nextScheduledRateEntry =
    sortedRates.find((item) => item.effectiveMonth > currentMonth) ?? null;

  const rowBenefitMap: Record<string, RowBenefitInfo> = {};
  const claimedBenefitMonths = new Set<string>();

  let cumulativeBenefit = 0;
  let claimedPaidMonthsCount = 0;
  let skippedPaidMonthsCount = 0;
  let ytdBenefit = 0;
  let ytdMonthsCount = 0;

  let projectedFutureBenefit = 0;
  let projectedFutureBenefitAtCurrentRate = 0;
  let remainingEligibleMonthsCount = 0;
  let projectedLifetimeTotalPaid = 0;

  // Monthly & Yearly aggregation maps for charts
  const monthlyAgg = new Map<
    string,
    {
      yearMonth: string;
      hasPaid: boolean;
      totalPaid: number;
      benefitAmount: number;
      applicableRate: number;
    }
  >();

  const yearlyAgg = new Map<
    number,
    {
      year: number;
      totalPaid: number;
      benefitAmount: number;
      paidMonths: number;
      projectedMonths: number;
    }
  >();

  for (const row of rows) {
    const benefitMonth = getRowBenefitMonth(row);
    const { rate: applicableRate, entry: matchedRateEntry } =
      getEffectiveBenefitRateForMonth(sortedRates, benefitMonth);
    const override = config.monthlyClaimOverrides[benefitMonth];
    const rowTotalPaid = Math.max(0, round2(row.totalPaid));
    projectedLifetimeTotalPaid = round2(projectedLifetimeTotalPaid + rowTotalPaid);

    let isBenefitSlot = false;
    let isClaimed = false;
    let benefitAmount = 0;
    let ineligibleReason: RowBenefitInfo['ineligibleReason'];

    if (row.accountId !== MAIN_LOAN_ACCOUNT_ID) {
      ineligibleReason = 'sub_loan';
    } else if (row.kind !== 'scheduled') {
      ineligibleReason = 'adhoc_same_month';
    } else if (claimedBenefitMonths.has(benefitMonth)) {
      ineligibleReason = 'duplicate_month';
    } else {
      isBenefitSlot = true;
      claimedBenefitMonths.add(benefitMonth);

      if (!config.enabled) {
        isClaimed = false;
        ineligibleReason = 'global_disabled';
      } else if (applicableRate <= 0) {
        isClaimed = false;
        ineligibleReason = 'no_active_rate';
      } else if (override === false) {
        isClaimed = false;
        ineligibleReason = 'unchecked';
      } else {
        isClaimed = true;
        benefitAmount = round2(Math.min(applicableRate, rowTotalPaid));
      }
    }

    const netOutOfPocket = round2(Math.max(0, rowTotalPaid - benefitAmount));
    const benefitSharePercent =
      rowTotalPaid > 0 ? round2((benefitAmount / rowTotalPaid) * 100) : 0;

    rowBenefitMap[row.id] = {
      benefitMonth,
      isBenefitSlot,
      applicableRate,
      matchedRateEntry,
      isClaimed,
      benefitAmount,
      netOutOfPocket,
      benefitSharePercent,
      ...(ineligibleReason ? { ineligibleReason } : {}),
    };

    if (row.status === 'paid') {
      if (benefitAmount > 0) {
        cumulativeBenefit = round2(cumulativeBenefit + benefitAmount);
        claimedPaidMonthsCount += 1;
        if (benefitMonth.startsWith(`${currentYear}-`)) {
          ytdBenefit = round2(ytdBenefit + benefitAmount);
          ytdMonthsCount += 1;
        }
      } else if (isBenefitSlot) {
        skippedPaidMonthsCount += 1;
      }
    } else if (isBenefitSlot && config.enabled) {
      if (isClaimed && benefitAmount > 0) {
        projectedFutureBenefit = round2(projectedFutureBenefit + benefitAmount);
        remainingEligibleMonthsCount += 1;
      }
      if (override !== false && currentMonthlyRate > 0) {
        projectedFutureBenefitAtCurrentRate = round2(
          projectedFutureBenefitAtCurrentRate + Math.min(currentMonthlyRate, rowTotalPaid)
        );
      }
    }

    // Aggregate monthly bucket
    const prevMonth = monthlyAgg.get(benefitMonth) ?? {
      yearMonth: benefitMonth,
      hasPaid: false,
      totalPaid: 0,
      benefitAmount: 0,
      applicableRate,
    };
    monthlyAgg.set(benefitMonth, {
      yearMonth: benefitMonth,
      hasPaid: prevMonth.hasPaid || row.status === 'paid',
      totalPaid: round2(prevMonth.totalPaid + rowTotalPaid),
      benefitAmount: round2(prevMonth.benefitAmount + benefitAmount),
      applicableRate: Math.max(prevMonth.applicableRate, applicableRate),
    });

    // Aggregate yearly bucket
    const yearNum = Number(benefitMonth.slice(0, 4));
    if (Number.isFinite(yearNum) && yearNum >= 1900) {
      const prevYear = yearlyAgg.get(yearNum) ?? {
        year: yearNum,
        totalPaid: 0,
        benefitAmount: 0,
        paidMonths: 0,
        projectedMonths: 0,
      };
      yearlyAgg.set(yearNum, {
        year: yearNum,
        totalPaid: round2(prevYear.totalPaid + rowTotalPaid),
        benefitAmount: round2(prevYear.benefitAmount + benefitAmount),
        paidMonths: prevYear.paidMonths + (isBenefitSlot && row.status === 'paid' ? 1 : 0),
        projectedMonths:
          prevYear.projectedMonths + (isBenefitSlot && row.status !== 'paid' ? 1 : 0),
      });
    }
  }

  const totalLoanPaid = round2(Math.max(0, summary.totalPaid));
  const netOutOfPocket = round2(Math.max(0, totalLoanPaid - cumulativeBenefit));
  const cumulativeCoveragePercent =
    totalLoanPaid > 0 ? round2((cumulativeBenefit / totalLoanPaid) * 100) : 0;

  // Determine reference monthly installment for monthly % coverage KPI
  const fallbackMonthlyInstallment =
    summary.nextDueRow && summary.nextDueRow.scheduledPayment > 0
      ? summary.nextDueRow.scheduledPayment
      : state.config.scheduledPayment;
  const resolvedMonthlyInstallment = round2(
    Math.max(
      0,
      referenceMonthlyInstallment !== undefined && referenceMonthlyInstallment > 0
        ? referenceMonthlyInstallment
        : fallbackMonthlyInstallment
    )
  );
  const referenceMonthlyBenefit =
    isSubLoanOnlyView || !config.enabled
      ? 0
      : round2(Math.min(currentMonthlyRate, resolvedMonthlyInstallment));
  const referenceMonthlyOutOfPocket = round2(
    Math.max(0, resolvedMonthlyInstallment - referenceMonthlyBenefit)
  );
  const monthlyCoveragePercent =
    resolvedMonthlyInstallment > 0
      ? round2((referenceMonthlyBenefit / resolvedMonthlyInstallment) * 100)
      : 0;

  const hasFutureRateSchedule =
    Boolean(nextScheduledRateEntry) &&
    Math.abs(projectedFutureBenefit - projectedFutureBenefitAtCurrentRate) >= 1;

  const projectedLifetimeBenefit = round2(cumulativeBenefit + projectedFutureBenefit);
  const projectedLifetimeOutOfPocket = round2(
    Math.max(0, projectedLifetimeTotalPaid - projectedLifetimeBenefit)
  );
  const projectedLifetimeCoveragePercent =
    projectedLifetimeTotalPaid > 0
      ? round2((projectedLifetimeBenefit / projectedLifetimeTotalPaid) * 100)
      : 0;

  // Build monthly chart series (12-month focus window: recent paid + upcoming preview)
  const allMonthBuckets = Array.from(monthlyAgg.values()).sort((a, b) =>
    a.yearMonth.localeCompare(b.yearMonth)
  );
  const paidBuckets = allMonthBuckets.filter((m) => m.hasPaid);
  const projectedBuckets = allMonthBuckets.filter((m) => !m.hasPaid);

  let selectedMonths: typeof allMonthBuckets;
  if (paidBuckets.length >= 10) {
    selectedMonths = [...paidBuckets.slice(-10), ...projectedBuckets.slice(0, 2)];
  } else {
    const remainingSlots = Math.max(0, 12 - paidBuckets.length);
    selectedMonths = [...paidBuckets, ...projectedBuckets.slice(0, remainingSlots)];
  }

  const monthlyChart: MonthlyBenefitChartPoint[] = selectedMonths.map((bucket) => {
    const outOfPocket = round2(Math.max(0, bucket.totalPaid - bucket.benefitAmount));
    const share =
      bucket.totalPaid > 0 ? round2((bucket.benefitAmount / bucket.totalPaid) * 100) : 0;
    return {
      yearMonth: bucket.yearMonth,
      label: formatThaiMonthYearFromYm(bucket.yearMonth, locale),
      fullLabel: formatThaiFullMonthYearFromYm(bucket.yearMonth, locale),
      status: bucket.hasPaid ? 'paid' : 'projected',
      totalPaid: bucket.totalPaid,
      benefitAmount: bucket.benefitAmount,
      outOfPocket,
      benefitSharePercent: share,
      applicableRate: bucket.applicableRate,
    };
  });

  // Build yearly chart series
  const yearlyChart: YearlyBenefitChartPoint[] = Array.from(yearlyAgg.values())
    .sort((a, b) => a.year - b.year)
    .map((bucket) => {
      const outOfPocket = round2(Math.max(0, bucket.totalPaid - bucket.benefitAmount));
      const share =
        bucket.totalPaid > 0 ? round2((bucket.benefitAmount / bucket.totalPaid) * 100) : 0;
      const beYear = bucket.year + 543;
      return {
        year: bucket.year,
        beYear,
        label: formatDisplayShortYearLabel(bucket.year, locale),
        totalPaid: bucket.totalPaid,
        benefitAmount: bucket.benefitAmount,
        outOfPocket,
        benefitSharePercent: share,
        paidMonths: bucket.paidMonths,
        projectedMonths: bucket.projectedMonths,
      };
    });

  // Build sampled cumulative benefit trajectory across the full loan timeline
  const cumulativeRaw: CumulativeBenefitChartPoint[] = [];
  let runningBenefit = 0;
  let runningPaid = 0;
  let lastPaidIdx = -1;

  for (let i = 0; i < allMonthBuckets.length; i += 1) {
    const bucket = allMonthBuckets[i];
    runningBenefit = round2(runningBenefit + bucket.benefitAmount);
    runningPaid = round2(runningPaid + bucket.totalPaid);
    if (bucket.hasPaid) lastPaidIdx = i;

    cumulativeRaw.push({
      monthIndex: i + 1,
      yearMonth: bucket.yearMonth,
      label: formatThaiMonthYearFromYm(bucket.yearMonth, locale),
      fullLabel: formatThaiFullMonthYearFromYm(bucket.yearMonth, locale),
      isActual: bucket.hasPaid,
      cumulativeBenefit: runningBenefit,
      cumulativeOutOfPocket: round2(Math.max(0, runningPaid - runningBenefit)),
      cumulativeTotalPaid: runningPaid,
    });
  }

  let cumulativeChart: CumulativeBenefitChartPoint[] = [];
  if (cumulativeRaw.length > 0) {
    const maxLen = cumulativeRaw.length;
    const step = maxLen > 180 ? 12 : maxLen > 72 ? 6 : maxLen > 36 ? 3 : 1;
    const picked = new Set<number>([0, maxLen - 1]);
    if (lastPaidIdx >= 0) picked.add(lastPaidIdx);
    for (let i = 0; i < maxLen; i += step) {
      picked.add(i);
    }
    cumulativeChart = Array.from(picked)
      .sort((a, b) => a - b)
      .map((idx) => cumulativeRaw[idx]);
  }

  const benefitSummary: HousingBenefitSummary = {
    enabled: config.enabled,
    cumulativeBenefit,
    claimedPaidMonthsCount,
    skippedPaidMonthsCount,
    currentYear,
    ytdBenefit,
    ytdMonthsCount,
    currentMonthlyRate,
    currentRateEntry,
    nextScheduledRateEntry,
    totalLoanPaid,
    netOutOfPocket,
    cumulativeCoveragePercent,
    referenceMonthlyInstallment: resolvedMonthlyInstallment,
    referenceMonthlyBenefit,
    referenceMonthlyOutOfPocket,
    monthlyCoveragePercent,
    projectedFutureBenefit,
    projectedFutureBenefitAtCurrentRate,
    hasFutureRateSchedule,
    remainingEligibleMonthsCount,
    projectedLifetimeBenefit,
    projectedLifetimeTotalPaid,
    projectedLifetimeOutOfPocket,
    projectedLifetimeCoveragePercent,
    isSubLoanOnlyView,
  };

  return {
    config,
    summary: benefitSummary,
    rowBenefitMap,
    monthlyChart,
    yearlyChart,
    cumulativeChart,
  };
}
