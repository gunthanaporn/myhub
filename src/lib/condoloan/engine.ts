import { trLocale, type Locale } from '../i18n/types.ts';
import {
  addMonthsClamped,
  daysBetween,
  daysInYear,
  formatDisplayShortYearLabel,
  formatThaiMonthYear,
  getBangkokTodayIso,
  getInstallmentDueDate,
  getIsoParts,
} from './dates.ts';
import type {
  AccountProjectionEntry,
  AdHocPayment,
  AmortizationBreakdownResult,
  ApplyLoanCycleInput,
  ChartPoint,
  CondoExpense,
  CondoLoanState,
  CrossoverInstallmentInfo,
  DayCountBasis,
  FlexiblePayoffParams,
  FlexiblePayoffRunResult,
  FutureMonthlyCashflowPoint,
  InterestRateTier,
  LoanAccountCategory,
  LoanAccountDescriptor,
  LoanConfig,
  LoanCycleEvent,
  LoanProjectionResult,
  LoanProjectionSummary,
  MultiAccountChartPoint,
  MultiAccountPayoffParams,
  MultiAccountPayoffResult,
  MultiAccountStrategyResult,
  PaymentImpactPreview,
  PayoffStrategyId,
  PortfolioChartPoint,
  PortfolioProjectionResult,
  PortfolioProjectionSummary,
  PortfolioScheduleRow,
  RefinanceComparisonParams,
  RefinanceComparisonResult,
  RefinanceMilestone,
  RefinanceOptionMetrics,
  ScheduleRow,
  SimulationChartPoint,
  SimulationParams,
  SimulationResult,
  StrategyAccountPayoff,
  YearlyAmortizationPoint,
  YearlyInterestSummary,
} from './types.ts';

export const MAIN_LOAN_ACCOUNT_ID = 'main';

export const MAX_SIMULATION_MONTHS = 720;
export const TAX_DEDUCTION_CAP_THB = 100_000;
const EPSILON_PRINCIPAL = 0.005;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateSuggestedMonthlyPayment(
  principal: number,
  annualRatePercent: number,
  termMonths: number
): { exact: number; roundedUp100: number } {
  const safePrincipal = Math.max(0, Number(principal) || 0);
  const safeMonths = Math.max(1, Math.round(Number(termMonths) || 1));
  const safeRate = Math.max(0, Number(annualRatePercent) || 0);

  if (safePrincipal <= 0) {
    return { exact: 0, roundedUp100: 0 };
  }

  let exact: number;
  if (safeRate === 0) {
    exact = safePrincipal / safeMonths;
  } else {
    const monthlyRate = safeRate / 100 / 12;
    const factor = Math.pow(1 + monthlyRate, safeMonths);
    exact = (safePrincipal * monthlyRate * factor) / (factor - 1);
  }

  const roundedExact = round2(exact);
  const roundedUp100 = Math.ceil(roundedExact / 100) * 100;
  return { exact: roundedExact, roundedUp100 };
}

interface NormalizedTier {
  label: string;
  fromMonth: number;
  toMonth: number | null;
  annualRate: number;
  scheduledPayment: number | null;
  startIso: string;
  endIso: string | null;
}

function normalizeRateTiers(
  startDate: string,
  rateSchedule: InterestRateTier[],
  locale: Locale = 'th'
): NormalizedTier[] {
  const fallback: InterestRateTier[] = [
    {
      id: 'default-tier',
      label: trLocale(locale, 'อัตราดอกเบี้ยปกติ', 'Standard Rate', '标准利率'),
      fromMonth: 1,
      toMonth: null,
      annualRate: 5.0,
    },
  ];
  const source = rateSchedule.length > 0 ? rateSchedule : fallback;
  const sorted = [...source].sort((a, b) => a.fromMonth - b.fromMonth);
  const { year, month, day } = getIsoParts(startDate);

  return sorted.map((tier) => {
    const rawSched =
      tier.scheduledPayment !== undefined && tier.scheduledPayment !== null
        ? Number(tier.scheduledPayment)
        : null;
    return {
      label: tier.label,
      fromMonth: Math.max(1, Math.round(tier.fromMonth)),
      toMonth: tier.toMonth === null ? null : Math.max(1, Math.round(tier.toMonth)),
      annualRate: Math.max(0, Number(tier.annualRate) || 0),
      scheduledPayment:
        rawSched !== null && Number.isFinite(rawSched) && rawSched > 0
          ? round2(rawSched)
          : null,
      startIso: addMonthsClamped(year, month, day, Math.max(0, Math.round(tier.fromMonth) - 1)),
      endIso:
        tier.toMonth === null
          ? null
          : addMonthsClamped(year, month, day, Math.max(1, Math.round(tier.toMonth))),
    };
  });
}

function getTierForDate(tiers: NormalizedTier[], dateIso: string): NormalizedTier {
  for (const tier of tiers) {
    if (dateIso >= tier.startIso && (tier.endIso === null || dateIso < tier.endIso)) {
      return tier;
    }
  }
  if (dateIso < tiers[0].startIso) return tiers[0];
  // If there is a gap between tiers, prefer the nearest preceding tier rather than jumping to the last tier
  let preceding: NormalizedTier | null = null;
  for (const tier of tiers) {
    if (tier.startIso <= dateIso) {
      preceding = tier;
    }
  }
  return preceding ?? tiers[tiers.length - 1];
}

export function getScheduledPaymentForInstallment(
  config: LoanConfig,
  installmentNumber: number
): number {
  const basePayment = Math.max(0, round2(Number(config.scheduledPayment) || 0));
  if (!config.rateSchedule || config.rateSchedule.length === 0) {
    return basePayment;
  }
  const sorted = [...config.rateSchedule].sort((a, b) => a.fromMonth - b.fromMonth);
  for (const tier of sorted) {
    const from = Math.max(1, Math.round(tier.fromMonth));
    const to = tier.toMonth === null ? null : Math.max(from, Math.round(tier.toMonth));
    if (installmentNumber >= from && (to === null || installmentNumber <= to)) {
      const override =
        tier.scheduledPayment !== undefined && tier.scheduledPayment !== null
          ? Number(tier.scheduledPayment)
          : null;
      if (override !== null && Number.isFinite(override) && override > 0) {
        return round2(override);
      }
      return basePayment;
    }
  }
  return basePayment;
}

export function getAnnualRateAtDate(
  dateIso: string,
  startDate: string,
  rateSchedule: InterestRateTier[]
): number {
  const tiers = normalizeRateTiers(startDate, rateSchedule);
  return getTierForDate(tiers, dateIso).annualRate;
}

export function calculatePeriodInterest(
  remainingPrincipal: number,
  fromDate: string,
  toDate: string,
  startDate: string,
  rateSchedule: InterestRateTier[],
  dayCountBasis: DayCountBasis = '365'
): { interest: number; effectiveAnnualRate: number; days: number } {
  const totalDays = Math.max(0, daysBetween(fromDate, toDate));
  const tiers = normalizeRateTiers(startDate, rateSchedule);
  const fallbackRate = getTierForDate(tiers, toDate).annualRate;

  if (totalDays === 0 || remainingPrincipal <= EPSILON_PRINCIPAL) {
    return {
      interest: 0,
      effectiveAnnualRate: getTierForDate(tiers, fromDate).annualRate,
      days: totalDays,
    };
  }

  // Collect any rate tier boundaries strictly between fromDate and toDate
  const boundarySet = new Set<string>();
  for (const tier of tiers) {
    if (tier.startIso > fromDate && tier.startIso < toDate) {
      boundarySet.add(tier.startIso);
    }
    if (tier.endIso && tier.endIso > fromDate && tier.endIso < toDate) {
      boundarySet.add(tier.endIso);
    }
  }

  // For Actual/Actual (365/366) convention, split across calendar year boundaries too
  if (dayCountBasis === 'actual') {
    const fromYear = getIsoParts(fromDate).year;
    const toYear = getIsoParts(toDate).year;
    for (let y = fromYear + 1; y <= toYear; y += 1) {
      const jan1 = `${y}-01-01`;
      if (jan1 > fromDate && jan1 < toDate) {
        boundarySet.add(jan1);
      }
    }
  }

  const boundaries = Array.from(boundarySet).sort();

  let cursor = fromDate;
  let rawInterest = 0;
  let weightedRateSum = 0;

  const segments: string[] = [...boundaries, toDate];
  for (const segEnd of segments) {
    const segDays = Math.max(0, daysBetween(cursor, segEnd));
    if (segDays > 0) {
      const rate = getTierForDate(tiers, cursor).annualRate;
      const denom =
        dayCountBasis === 'actual' ? daysInYear(getIsoParts(cursor).year) : 365;
      rawInterest += (remainingPrincipal * (rate / 100) * segDays) / denom;
      weightedRateSum += rate * segDays;
    }
    cursor = segEnd;
  }

  return {
    interest: round2(rawInterest),
    effectiveAnnualRate: totalDays > 0 ? round2(weightedRateSum / totalDays) : fallbackRate,
    days: totalDays,
  };
}

export interface NormalScheduleResult {
  totalMonths: number;
  totalInterest: number;
  totalPaid: number;
  payoffDate: string;
  isAmortizationWarning: boolean;
  balanceByMonth: number[];
  dateByMonth: string[];
}

export function calculateNormalSchedule(config: LoanConfig): NormalScheduleResult {
  const initialPrincipal = Math.max(0, Number(config.initialLoanAmount) || 0);
  const basis: DayCountBasis = config.dayCountBasis === 'actual' ? 'actual' : '365';

  let principal = initialPrincipal;
  let unpaidInterest = 0;
  let lastDate = config.startDate;
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;

  const balanceByMonth: number[] = [round2(initialPrincipal)];
  const dateByMonth: string[] = [config.startDate];

  while (principal > EPSILON_PRINCIPAL && month < MAX_SIMULATION_MONTHS) {
    month += 1;
    const dueDate = getInstallmentDueDate(
      config.startDate,
      config.dueDay,
      month,
      config.firstDueDate
    );
    const scheduledPayment = getScheduledPaymentForInstallment(config, month);
    const { interest } = calculatePeriodInterest(
      principal,
      lastDate,
      dueDate,
      config.startDate,
      config.rateSchedule,
      basis
    );

    const interestDue = round2(unpaidInterest + interest);
    const maxDue = round2(principal + interestDue);
    const payAmount = Math.min(scheduledPayment, maxDue);

    const interestPaid = round2(Math.min(payAmount, interestDue));
    unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, payAmount - interestPaid));

    principal = round2(Math.max(0, principal - principalPaid));
    totalInterest = round2(totalInterest + interestPaid);
    totalPaid = round2(totalPaid + payAmount);
    lastDate = dueDate;

    balanceByMonth.push(principal);
    dateByMonth.push(dueDate);
  }

  return {
    totalMonths: month,
    totalInterest,
    totalPaid,
    payoffDate: lastDate,
    isAmortizationWarning: principal > EPSILON_PRINCIPAL,
    balanceByMonth,
    dateByMonth,
  };
}

interface ReplayEvent {
  kind: 'scheduled' | 'adhoc';
  effectiveDate: string;
  installmentNumber: number | null;
  adHocId?: string;
  dueDate: string | null;
  isPaid: boolean;
  amount: number;
  scheduledAmount: number;
  actualInterestPaid?: number | null;
  note: string;
}

interface ActualSnapshot {
  remainingPrincipal: number;
  unpaidInterest: number;
  totalPaid: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  totalExtraPaid: number;
  paidInstallmentsCount: number;
  lastPaidDate: string | null;
  yearlySummaries: YearlyInterestSummary[];
  hasOutOfOrderPaymentWarning: boolean;
}

function replayActualPaidOnly(state: CondoLoanState): ActualSnapshot {
  const { config, scheduledPayments, adHocPayments } = state;
  const basis: DayCountBasis = config.dayCountBasis === 'actual' ? 'actual' : '365';
  const events: ReplayEvent[] = [];

  for (const override of Object.values(scheduledPayments)) {
    if (!override || !override.isPaid) continue;
    events.push({
      kind: 'scheduled',
      effectiveDate: override.paidDate,
      installmentNumber: override.installmentNumber,
      dueDate: getInstallmentDueDate(
        config.startDate,
        config.dueDay,
        override.installmentNumber,
        config.firstDueDate
      ),
      isPaid: true,
      amount: Math.max(0, Number(override.totalPaid) || 0),
      scheduledAmount: getScheduledPaymentForInstallment(config, override.installmentNumber),
      actualInterestPaid: override.actualInterestPaid ?? null,
      note: override.note ?? '',
    });
  }

  for (const adhoc of adHocPayments) {
    if (!adhoc || adhoc.amount <= 0) continue;
    events.push({
      kind: 'adhoc',
      effectiveDate: adhoc.paidDate,
      installmentNumber: null,
      adHocId: adhoc.id,
      dueDate: null,
      isPaid: true,
      amount: Math.max(0, Number(adhoc.amount) || 0),
      scheduledAmount: 0,
      actualInterestPaid: adhoc.actualInterestPaid ?? null,
      note: adhoc.note ?? '',
    });
  }

  // Sort chronologically; on same date, scheduled installment goes before ad-hoc
  events.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) {
      return a.effectiveDate < b.effectiveDate ? -1 : 1;
    }
    if (a.kind !== b.kind) {
      return a.kind === 'scheduled' ? -1 : 1;
    }
    return (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0);
  });

  let principal = Math.max(0, Number(config.initialLoanAmount) || 0);
  let unpaidInterest = 0;
  let lastDate = config.startDate;
  let lastPaidDate: string | null = null;
  let totalPaid = 0;
  let totalPrincipalPaid = 0;
  let totalInterestPaid = 0;
  let totalExtraPaid = 0;
  let paidInstallmentsCount = 0;

  const byYear = new Map<
    number,
    { interestPaid: number; principalPaid: number; totalPaid: number; paymentsCount: number }
  >();

  for (const ev of events) {
    if (principal <= EPSILON_PRINCIPAL && unpaidInterest <= EPSILON_PRINCIPAL) break;
    const periodDate = ev.effectiveDate < lastDate ? lastDate : ev.effectiveDate;
    const { interest } = calculatePeriodInterest(
      principal,
      lastDate,
      periodDate,
      config.startDate,
      config.rateSchedule,
      basis
    );

    const hasOverride =
      ev.actualInterestPaid !== undefined &&
      ev.actualInterestPaid !== null &&
      Number.isFinite(ev.actualInterestPaid) &&
      ev.actualInterestPaid >= 0;

    const interestDue = hasOverride
      ? round2(ev.actualInterestPaid!)
      : round2(unpaidInterest + interest);
    const maxDue = round2(principal + interestDue);
    const effectivePaid = round2(Math.min(ev.amount, maxDue));

    const interestPaid = round2(Math.min(effectivePaid, interestDue));
    unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, effectivePaid - interestPaid));
    principal = round2(Math.max(0, principal - principalPaid));

    totalPaid = round2(totalPaid + effectivePaid);
    totalPrincipalPaid = round2(totalPrincipalPaid + principalPaid);
    totalInterestPaid = round2(totalInterestPaid + interestPaid);

    const payYear = getIsoParts(ev.effectiveDate).year;
    const prevYearAgg = byYear.get(payYear) ?? {
      interestPaid: 0,
      principalPaid: 0,
      totalPaid: 0,
      paymentsCount: 0,
    };
    byYear.set(payYear, {
      interestPaid: round2(prevYearAgg.interestPaid + interestPaid),
      principalPaid: round2(prevYearAgg.principalPaid + principalPaid),
      totalPaid: round2(prevYearAgg.totalPaid + effectivePaid),
      paymentsCount: prevYearAgg.paymentsCount + 1,
    });

    if (ev.kind === 'scheduled') {
      paidInstallmentsCount += 1;
      const extra = Math.max(0, round2(effectivePaid - ev.scheduledAmount));
      totalExtraPaid = round2(totalExtraPaid + extra);
    } else {
      totalExtraPaid = round2(totalExtraPaid + effectivePaid);
    }

    lastDate = periodDate;
    lastPaidDate = ev.effectiveDate;
  }

  // Detect whether any earlier scheduled installment is still unpaid before the latest paid event
  let hasOutOfOrderPaymentWarning = false;
  if (lastPaidDate) {
    let highestPaidInst = 0;
    for (const override of Object.values(scheduledPayments)) {
      if (override?.isPaid && override.installmentNumber > highestPaidInst) {
        highestPaidInst = override.installmentNumber;
      }
    }
    const maxCheck = Math.min(MAX_SIMULATION_MONTHS, Math.max(highestPaidInst, 1) + 24);
    for (let inst = 1; inst <= maxCheck; inst += 1) {
      const dueDate = getInstallmentDueDate(
        config.startDate,
        config.dueDay,
        inst,
        config.firstDueDate
      );
      if (dueDate >= lastPaidDate && inst > highestPaidInst) break;
      if (!scheduledPayments[inst]?.isPaid) {
        if (inst < highestPaidInst || dueDate < lastPaidDate) {
          hasOutOfOrderPaymentWarning = true;
          break;
        }
      }
    }
  }

  const yearlySummaries: YearlyInterestSummary[] = Array.from(byYear.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, agg]) => {
      const taxDeductibleInterest = round2(Math.min(agg.interestPaid, TAX_DEDUCTION_CAP_THB));
      return {
        year,
        interestPaid: agg.interestPaid,
        principalPaid: agg.principalPaid,
        totalPaid: agg.totalPaid,
        taxDeductibleInterest,
        remainingTaxAllowance: round2(Math.max(0, TAX_DEDUCTION_CAP_THB - taxDeductibleInterest)),
        paymentsCount: agg.paymentsCount,
      };
    });

  return {
    remainingPrincipal: principal,
    unpaidInterest,
    totalPaid,
    totalPrincipalPaid,
    totalInterestPaid,
    totalExtraPaid,
    paidInstallmentsCount,
    lastPaidDate,
    yearlySummaries,
    hasOutOfOrderPaymentWarning,
  };
}

interface TimelineOptions {
  extraMonthlyFuture?: number;
  annualLumpSumFuture?: number;
  annualLumpSumMonth?: number;
  todayIso: string;
  rateScheduleOverride?: InterestRateTier[];
  locale?: Locale;
}

interface TimelineRunResult {
  rows: ScheduleRow[];
  balanceByMonth: number[];
  dateByMonth: string[];
  interestByMonth: number[];
  totalMonths: number;
  totalInterest: number;
  payoffDate: string;
  isAmortizationWarning: boolean;
}

function runCombinedTimeline(
  state: CondoLoanState,
  options: TimelineOptions
): TimelineRunResult {
  const { config, scheduledPayments } = state;
  const locale: Locale = options.locale ?? 'th';
  const activeRates = options.rateScheduleOverride ?? config.rateSchedule;
  const basis: DayCountBasis = config.dayCountBasis === 'actual' ? 'actual' : '365';
  const extraMonthlyFuture = Math.max(0, Number(options.extraMonthlyFuture) || 0);
  const annualLumpSumFuture = Math.max(0, Number(options.annualLumpSumFuture) || 0);
  const annualLumpSumMonth = Math.min(12, Math.max(1, Math.round(options.annualLumpSumMonth ?? 12)));

  const sortedAdHocs: AdHocPayment[] = [...state.adHocPayments]
    .filter((a) => a && a.amount > 0)
    .sort((a, b) => {
      if (a.paidDate !== b.paidDate) return a.paidDate < b.paidDate ? -1 : 1;
      return a.id.localeCompare(b.id);
    });

  let adhocIdx = 0;
  let installmentNumber = 1;
  let principal = Math.max(0, Number(config.initialLoanAmount) || 0);
  let unpaidInterest = 0;
  let lastDate = config.startDate;
  let cumulativePrincipalPaid = 0;
  let cumulativeInterestPaid = 0;

  const rows: ScheduleRow[] = [];
  const balanceByMonth: number[] = [round2(principal)];
  const dateByMonth: string[] = [config.startDate];
  const interestByMonth: number[] = [0];

  const applyEvent = (ev: ReplayEvent) => {
    const periodDate = ev.effectiveDate < lastDate ? lastDate : ev.effectiveDate;
    const { interest, effectiveAnnualRate, days } = calculatePeriodInterest(
      principal,
      lastDate,
      periodDate,
      config.startDate,
      activeRates,
      basis
    );

    const hasOverride =
      ev.actualInterestPaid !== undefined &&
      ev.actualInterestPaid !== null &&
      Number.isFinite(ev.actualInterestPaid) &&
      ev.actualInterestPaid >= 0;

    const interestDue = hasOverride
      ? round2(ev.actualInterestPaid!)
      : round2(unpaidInterest + interest);
    const maxDue = round2(principal + interestDue);
    const totalPaid = round2(Math.min(ev.amount, maxDue));

    const interestPaid = round2(Math.min(totalPaid, interestDue));
    unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, totalPaid - interestPaid));

    principal = round2(Math.max(0, principal - principalPaid));
    cumulativePrincipalPaid = round2(cumulativePrincipalPaid + principalPaid);
    cumulativeInterestPaid = round2(cumulativeInterestPaid + interestPaid);

    const scheduledPaymentAmount =
      ev.kind === 'scheduled' ? round2(ev.scheduledAmount) : 0;
    const extraPayment =
      ev.kind === 'scheduled'
        ? Math.max(0, round2(totalPaid - ev.scheduledAmount))
        : totalPaid;

    let status: ScheduleRow['status'];
    if (ev.isPaid) {
      status = 'paid';
    } else if (ev.dueDate && ev.dueDate < options.todayIso) {
      status = 'overdue';
    } else {
      status = 'upcoming';
    }

    rows.push({
      id:
        ev.kind === 'scheduled'
          ? `sched-${ev.installmentNumber}`
          : `adhoc-${ev.adHocId ?? adhocIdx}`,
      kind: ev.kind,
      installmentNumber: ev.installmentNumber,
      adHocId: ev.adHocId,
      dueDate: ev.dueDate,
      paidDate: ev.isPaid ? ev.effectiveDate : null,
      effectiveDate: ev.effectiveDate,
      status,
      daysElapsed: days,
      annualRate: effectiveAnnualRate,
      scheduledPayment: scheduledPaymentAmount,
      extraPayment,
      totalPaid,
      interestPaid,
      principalPaid,
      unpaidInterestAfter: unpaidInterest,
      isInterestOverridden: hasOverride,
      remainingPrincipal: principal,
      cumulativePrincipalPaid,
      cumulativeInterestPaid,
      note: ev.note,
    });

    lastDate = periodDate;
  };

  while (principal > EPSILON_PRINCIPAL && installmentNumber <= MAX_SIMULATION_MONTHS) {
    const dueDate = getInstallmentDueDate(
      config.startDate,
      config.dueDay,
      installmentNumber,
      config.firstDueDate
    );
    const override = scheduledPayments[installmentNumber];
    const isPaid = Boolean(override?.isPaid);
    const schedEffectiveDate = isPaid ? override.paidDate : dueDate;
    const scheduledBase = getScheduledPaymentForInstallment(config, installmentNumber);

    // Run any ad-hoc payments strictly earlier than the next scheduled event
    while (
      principal > EPSILON_PRINCIPAL &&
      adhocIdx < sortedAdHocs.length &&
      sortedAdHocs[adhocIdx].paidDate < schedEffectiveDate
    ) {
      const adhoc = sortedAdHocs[adhocIdx];
      adhocIdx += 1;
      applyEvent({
        kind: 'adhoc',
        effectiveDate: adhoc.paidDate,
        installmentNumber: null,
        adHocId: adhoc.id,
        dueDate: null,
        isPaid: true,
        amount: Math.max(0, Number(adhoc.amount) || 0),
        scheduledAmount: 0,
        actualInterestPaid: adhoc.actualInterestPaid ?? null,
        note: adhoc.note ?? '',
      });
    }

    if (principal <= EPSILON_PRINCIPAL) {
      break;
    }

    let amount: number;
    let note = '';
    if (isPaid) {
      amount = Math.max(0, Number(override.totalPaid) || 0);
      note = override.note ?? '';
    } else {
      const { month: dueMonth } = getIsoParts(dueDate);
      const lumpSum =
        annualLumpSumFuture > 0 && dueMonth === annualLumpSumMonth ? annualLumpSumFuture : 0;
      amount = round2(scheduledBase + extraMonthlyFuture + lumpSum);
      if (extraMonthlyFuture > 0 && lumpSum > 0) {
        note = trLocale(
          locale,
          'จำลองโปะรายเดือน + ก้อนใหญ่รายปี',
          'Simulated monthly + annual lump sum',
          '模拟月度+年度大额提前还款'
        );
      } else if (lumpSum > 0) {
        note = trLocale(
          locale,
          'จำลองโปะก้อนใหญ่รายปี',
          'Simulated annual lump sum',
          '模拟年度大额提前还款'
        );
      } else if (extraMonthlyFuture > 0) {
        note = trLocale(
          locale,
          'จำลองโปะรายเดือน',
          'Simulated monthly extra payment',
          '模拟月度提前还款'
        );
      }
    }

    applyEvent({
      kind: 'scheduled',
      effectiveDate: schedEffectiveDate,
      installmentNumber,
      dueDate,
      isPaid,
      amount,
      scheduledAmount: scheduledBase,
      actualInterestPaid: isPaid ? override.actualInterestPaid ?? null : null,
      note,
    });

    // Run any same-day ad-hoc payments immediately after scheduled installment (0 days interest -> 100% principal)
    while (
      principal > EPSILON_PRINCIPAL &&
      adhocIdx < sortedAdHocs.length &&
      sortedAdHocs[adhocIdx].paidDate <= schedEffectiveDate
    ) {
      const adhoc = sortedAdHocs[adhocIdx];
      adhocIdx += 1;
      applyEvent({
        kind: 'adhoc',
        effectiveDate: adhoc.paidDate,
        installmentNumber: null,
        adHocId: adhoc.id,
        dueDate: null,
        isPaid: true,
        amount: Math.max(0, Number(adhoc.amount) || 0),
        scheduledAmount: 0,
        actualInterestPaid: adhoc.actualInterestPaid ?? null,
        note: adhoc.note ?? '',
      });
    }

    balanceByMonth.push(principal);
    dateByMonth.push(schedEffectiveDate);
    interestByMonth.push(cumulativeInterestPaid);
    installmentNumber += 1;
  }

  return {
    rows,
    balanceByMonth,
    dateByMonth,
    interestByMonth,
    totalMonths: Math.max(0, balanceByMonth.length - 1),
    totalInterest: cumulativeInterestPaid,
    payoffDate: lastDate,
    isAmortizationWarning: principal > EPSILON_PRINCIPAL,
  };
}

export function previewPaymentImpact(
  state: CondoLoanState,
  input:
    | {
        mode: 'scheduled';
        installmentNumber: number;
        paidDate: string;
        totalPaid: number;
        actualInterestPaid?: number | null;
      }
    | {
        mode: 'adhoc';
        existingId?: string;
        paidDate: string;
        amount: number;
        actualInterestPaid?: number | null;
      },
  todayIso?: string
): PaymentImpactPreview | null {
  const today = todayIso ?? getBangkokTodayIso();
  const rawAmount = input.mode === 'scheduled' ? input.totalPaid : input.amount;
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;

  const isBeforeStartDate = input.paidDate < state.config.startDate;
  const sentinelId =
    input.mode === 'adhoc' ? (input.existingId ?? '__preview_adhoc__') : undefined;

  let tempState: CondoLoanState;
  let targetRowId: string;

  if (input.mode === 'scheduled') {
    targetRowId = `sched-${input.installmentNumber}`;
    tempState = {
      ...state,
      scheduledPayments: {
        ...state.scheduledPayments,
        [input.installmentNumber]: {
          installmentNumber: input.installmentNumber,
          isPaid: true,
          paidDate: input.paidDate,
          totalPaid: round2(rawAmount),
          actualInterestPaid: input.actualInterestPaid ?? null,
          note: '',
        },
      },
    };
  } else {
    targetRowId = `adhoc-${sentinelId}`;
    const filtered = input.existingId
      ? state.adHocPayments.filter((a) => a.id !== input.existingId)
      : state.adHocPayments;
    tempState = {
      ...state,
      adHocPayments: [
        ...filtered,
        {
          id: sentinelId!,
          paidDate: input.paidDate,
          amount: round2(rawAmount),
          actualInterestPaid: input.actualInterestPaid ?? null,
          note: '',
        },
      ],
    };
  }

  const timeline = runCombinedTimeline(tempState, { todayIso: today });
  const rowIdx = timeline.rows.findIndex((r) => r.id === targetRowId);
  if (rowIdx === -1) {
    // Loan is already fully paid off before this event date
    return {
      days: 0,
      effectiveAnnualRate: getAnnualRateAtDate(
        input.paidDate,
        state.config.startDate,
        state.config.rateSchedule
      ),
      previousPrincipal: 0,
      calculatedInterest: 0,
      unpaidInterestCarryIn: 0,
      totalInterestDue: 0,
      interestPaid: 0,
      principalPaid: 0,
      remainingPrincipal: 0,
      extraPayment: 0,
      cappedPayoffAmount: 0,
      isOverpayingLoan: rawAmount > 0,
      isBeforeStartDate,
    };
  }

  const row = timeline.rows[rowIdx];
  const prevRow = rowIdx > 0 ? timeline.rows[rowIdx - 1] : null;
  const prevBalance = prevRow ? prevRow.remainingPrincipal : state.config.initialLoanAmount;
  const prevDate = prevRow ? prevRow.effectiveDate : state.config.startDate;
  const unpaidInterestCarryIn = prevRow ? prevRow.unpaidInterestAfter : 0;
  const basis: DayCountBasis = state.config.dayCountBasis === 'actual' ? 'actual' : '365';

  const calc = calculatePeriodInterest(
    prevBalance,
    prevDate,
    input.paidDate < prevDate ? prevDate : input.paidDate,
    state.config.startDate,
    state.config.rateSchedule,
    basis
  );

  const hasOverride =
    input.actualInterestPaid !== undefined &&
    input.actualInterestPaid !== null &&
    Number.isFinite(input.actualInterestPaid) &&
    input.actualInterestPaid >= 0;

  const totalInterestDue = hasOverride
    ? round2(input.actualInterestPaid!)
    : round2(unpaidInterestCarryIn + calc.interest);
  const cappedPayoffAmount = round2(prevBalance + totalInterestDue);

  return {
    days: row.daysElapsed,
    effectiveAnnualRate: row.annualRate,
    previousPrincipal: prevBalance,
    calculatedInterest: calc.interest,
    unpaidInterestCarryIn,
    totalInterestDue,
    interestPaid: row.interestPaid,
    principalPaid: row.principalPaid,
    remainingPrincipal: row.remainingPrincipal,
    extraPayment: row.extraPayment,
    cappedPayoffAmount,
    isOverpayingLoan: rawAmount > cappedPayoffAmount + 0.01,
    isBeforeStartDate,
  };
}

function buildComparisonCharts(
  config: LoanConfig,
  baseline: NormalScheduleResult,
  actual: TimelineRunResult,
  locale: Locale = 'th'
): { chartFullTerm: ChartPoint[]; chartFirst36Months: ChartPoint[] } {
  const maxMonths = Math.max(baseline.totalMonths, actual.totalMonths);
  const { year: startYear, month: startMonth, day: startDay } = getIsoParts(config.startDate);

  const makePoint = (monthIndex: number): ChartPoint => {
    const date =
      monthIndex === 0
        ? config.startDate
        : actual.dateByMonth[monthIndex] ??
          baseline.dateByMonth[monthIndex] ??
          addMonthsClamped(startYear, startMonth, startDay, monthIndex);
    const normalBal =
      monthIndex < baseline.balanceByMonth.length ? baseline.balanceByMonth[monthIndex] : 0;
    const actualBal =
      monthIndex < actual.balanceByMonth.length ? actual.balanceByMonth[monthIndex] : 0;

    return {
      monthIndex,
      label:
        monthIndex === 0
          ? trLocale(locale, 'เริ่มต้น', 'Start', '开始')
          : trLocale(locale, `งวด ${monthIndex}`, `#${monthIndex}`, `第${monthIndex}期`),
      yearLabel:
        monthIndex === 0
          ? trLocale(locale, 'เริ่มกู้', 'Loan Start', '起贷')
          : formatThaiMonthYear(date, locale),
      date,
      normalBalance: Math.round(normalBal),
      actualBalance: Math.round(actualBal),
    };
  };

  // Promo window up to milestoneMonths (capped at 60 months for readability; 36 by default)
  const milestoneWindow = Math.min(60, Math.max(12, Math.round(config.refinanceMilestoneMonths || 36)));
  const promoLimit = Math.min(milestoneWindow, Math.max(maxMonths, 1));
  const chartFirst36Months: ChartPoint[] = [];
  for (let m = 0; m <= promoLimit; m += 1) {
    chartFirst36Months.push(makePoint(m));
  }

  // Full term sampled cleanly (~35-60 points); XAxis uses numeric monthIndex so uneven points keep true scale
  const step = maxMonths > 180 ? 12 : 6;
  const indices = new Set<number>([0, maxMonths]);
  if (baseline.totalMonths <= maxMonths) indices.add(baseline.totalMonths);
  if (actual.totalMonths <= maxMonths) indices.add(actual.totalMonths);
  const milestone = Math.max(1, config.refinanceMilestoneMonths || 36);
  if (milestone <= maxMonths) indices.add(milestone);

  for (let m = step; m < maxMonths; m += step) {
    indices.add(m);
  }

  const chartFullTerm = Array.from(indices)
    .sort((a, b) => a - b)
    .map(makePoint);

  return { chartFullTerm, chartFirst36Months };
}

export function calculateLoanProjection(
  state: CondoLoanState,
  todayIso?: string,
  locale: Locale = 'th'
): LoanProjectionResult {
  const today = todayIso ?? getBangkokTodayIso();
  const { config } = state;
  const basis: DayCountBasis = config.dayCountBasis === 'actual' ? 'actual' : '365';

  const baseline = calculateNormalSchedule(config);
  const actualSnapshot = replayActualPaidOnly(state);
  const timeline = runCombinedTimeline(state, { todayIso: today, locale });
  const { chartFullTerm, chartFirst36Months } = buildComparisonCharts(
    config,
    baseline,
    timeline,
    locale
  );

  const initialLoanAmount = Math.max(0, round2(config.initialLoanAmount));
  const payoffProgressPercent =
    initialLoanAmount > 0
      ? Math.min(
          100,
          Math.max(0, round2((actualSnapshot.totalPrincipalPaid / initialLoanAmount) * 100))
        )
      : 0;

  const remainingInstallmentsCount = timeline.rows.filter(
    (row) => row.kind === 'scheduled' && row.status !== 'paid'
  ).length;
  const overdueCount = timeline.rows.filter(
    (row) => row.kind === 'scheduled' && row.status === 'overdue'
  ).length;
  const nextDueRow =
    timeline.rows.find((row) => row.kind === 'scheduled' && row.status !== 'paid') ?? null;

  const estimatedInterestSaved = Math.max(
    0,
    round2(baseline.totalInterest - timeline.totalInterest)
  );
  const monthsSaved = Math.max(0, baseline.totalMonths - timeline.totalMonths);

  const currentAnnualRate = getAnnualRateAtDate(today, config.startDate, config.rateSchedule);
  const todayYear = getIsoParts(today).year;
  const dailyDenom = basis === 'actual' ? daysInYear(todayYear) : 365;
  const dailyInterestNow =
    actualSnapshot.remainingPrincipal > EPSILON_PRINCIPAL
      ? round2((actualSnapshot.remainingPrincipal * (currentAnnualRate / 100)) / dailyDenom)
      : 0;

  // Refinance / Retention milestone countdown
  const milestoneMonths = Math.max(1, Math.round(config.refinanceMilestoneMonths || 36));
  const { year, month, day } = getIsoParts(config.startDate);
  const targetDate = addMonthsClamped(year, month, day, milestoneMonths);
  const daysRemaining = daysBetween(today, targetDate);
  const monthsRemaining = Math.max(0, Math.ceil(daysRemaining / 30.4375));
  const projectedBalanceAtMilestone =
    milestoneMonths < timeline.balanceByMonth.length
      ? timeline.balanceByMonth[milestoneMonths]
      : 0;

  const refinance: RefinanceMilestone = {
    targetDate,
    daysRemaining,
    monthsRemaining,
    milestoneMonths,
    projectedBalanceAtMilestone,
    status: daysRemaining <= 0 ? 'due' : daysRemaining <= 90 ? 'soon' : 'upcoming',
  };

  const currentYearTaxSummary: YearlyInterestSummary =
    actualSnapshot.yearlySummaries.find((item) => item.year === todayYear) ?? {
      year: todayYear,
      interestPaid: 0,
      principalPaid: 0,
      totalPaid: 0,
      taxDeductibleInterest: 0,
      remainingTaxAllowance: TAX_DEDUCTION_CAP_THB,
      paymentsCount: 0,
    };

  const isAmortizationWarning =
    baseline.isAmortizationWarning || timeline.isAmortizationWarning;
  const isTermExceededWarning =
    !isAmortizationWarning &&
    (timeline.totalMonths > config.termMonths || baseline.totalMonths > config.termMonths);

  const summary: LoanProjectionSummary = {
    initialLoanAmount,
    remainingPrincipal: actualSnapshot.remainingPrincipal,
    unpaidInterest: actualSnapshot.unpaidInterest,
    totalPaid: actualSnapshot.totalPaid,
    totalPrincipalPaid: actualSnapshot.totalPrincipalPaid,
    totalInterestPaid: actualSnapshot.totalInterestPaid,
    totalExtraPaid: actualSnapshot.totalExtraPaid,
    payoffProgressPercent,
    paidInstallmentsCount: actualSnapshot.paidInstallmentsCount,
    remainingInstallmentsCount,
    projectedTotalMonths: timeline.totalMonths,
    termMonths: config.termMonths,
    projectedPayoffDate: timeline.payoffDate,
    baselinePayoffDate: baseline.payoffDate,
    baselineTotalInterest: baseline.totalInterest,
    actualProjectedTotalInterest: timeline.totalInterest,
    estimatedInterestSaved,
    monthsSaved,
    currentAnnualRate,
    dailyInterestNow,
    nextDueRow,
    overdueCount,
    refinance,
    isAmortizationWarning,
    isTermExceededWarning,
    hasOutOfOrderPaymentWarning: actualSnapshot.hasOutOfOrderPaymentWarning,
    yearlyInterestSummaries: actualSnapshot.yearlySummaries,
    currentYearTaxSummary,
  };

  return {
    rows: timeline.rows,
    summary,
    chartFullTerm,
    chartFirst36Months,
  };
}

export function simulateExtraPayments(
  state: CondoLoanState,
  params: SimulationParams,
  todayIso?: string,
  locale: Locale = 'th'
): SimulationResult {
  const today = todayIso ?? getBangkokTodayIso();
  const baseline = calculateNormalSchedule(state.config);
  const current = runCombinedTimeline(state, { todayIso: today, locale });
  const simulated = runCombinedTimeline(state, {
    todayIso: today,
    extraMonthlyFuture: Math.max(0, Number(params.extraMonthly) || 0),
    annualLumpSumFuture: Math.max(0, Number(params.annualLumpSum) || 0),
    annualLumpSumMonth: params.annualLumpSumMonth,
    locale,
  });

  const milestoneMonths = Math.max(1, Math.round(state.config.refinanceMilestoneMonths || 36));
  const currentBalanceAtMilestone =
    milestoneMonths < current.balanceByMonth.length
      ? current.balanceByMonth[milestoneMonths]
      : 0;
  const simulatedBalanceAtMilestone =
    milestoneMonths < simulated.balanceByMonth.length
      ? simulated.balanceByMonth[milestoneMonths]
      : 0;

  const maxMonths = Math.max(
    baseline.totalMonths,
    current.totalMonths,
    simulated.totalMonths
  );
  const { year: startYear, month: startMonth, day: startDay } = getIsoParts(
    state.config.startDate
  );
  const step = maxMonths > 180 ? 12 : 6;
  const indices = new Set<number>([0, maxMonths]);
  indices.add(baseline.totalMonths);
  indices.add(current.totalMonths);
  indices.add(simulated.totalMonths);
  if (milestoneMonths <= maxMonths) {
    indices.add(milestoneMonths);
  }
  for (let m = step; m < maxMonths; m += step) {
    indices.add(m);
  }

  const chartSeries: SimulationChartPoint[] = Array.from(indices)
    .sort((a, b) => a - b)
    .map((m) => {
      const date =
        m === 0
          ? state.config.startDate
          : simulated.dateByMonth[m] ??
            current.dateByMonth[m] ??
            baseline.dateByMonth[m] ??
            addMonthsClamped(startYear, startMonth, startDay, m);
      return {
        monthIndex: m,
        label:
          m === 0
            ? trLocale(locale, 'เริ่มกู้', 'Start', '开始')
            : trLocale(locale, `งวด ${m}`, `#${m}`, `第${m}期`),
        date,
        normalBalance: Math.round(
          m < baseline.balanceByMonth.length ? baseline.balanceByMonth[m] : 0
        ),
        currentBalance: Math.round(
          m < current.balanceByMonth.length ? current.balanceByMonth[m] : 0
        ),
        simulatedBalance: Math.round(
          m < simulated.balanceByMonth.length ? simulated.balanceByMonth[m] : 0
        ),
      };
    });

  return {
    currentPayoffDate: current.payoffDate,
    simulatedPayoffDate: simulated.payoffDate,
    monthsSavedVsCurrent: Math.max(0, current.totalMonths - simulated.totalMonths),
    monthsSavedVsBaseline: Math.max(0, baseline.totalMonths - simulated.totalMonths),
    interestSavedVsCurrent: Math.max(0, round2(current.totalInterest - simulated.totalInterest)),
    interestSavedVsBaseline: Math.max(0, round2(baseline.totalInterest - simulated.totalInterest)),
    currentProjectedInterest: current.totalInterest,
    simulatedProjectedInterest: simulated.totalInterest,
    baselineTotalInterest: baseline.totalInterest,
    milestoneMonths,
    currentBalanceAtMilestone,
    simulatedBalanceAtMilestone,
    isAmortizationWarning: simulated.isAmortizationWarning,
    chartSeries,
  };
}

function buildPostMilestoneRateSchedule(
  baseSchedule: InterestRateTier[],
  atMonth: number,
  newPromoRate: number,
  newPromoMonths: number,
  newPostRate: number,
  options?: {
    promoLabel?: string;
    postLabel?: string;
    newScheduledPayment?: number | null;
    idPrefix?: string;
    locale?: Locale;
  }
): InterestRateTier[] {
  const safeAtMonth = Math.max(1, Math.round(atMonth));
  const before: InterestRateTier[] = [];
  const sorted = [...baseSchedule].sort((a, b) => a.fromMonth - b.fromMonth);
  for (const tier of sorted) {
    if (tier.fromMonth > safeAtMonth) break;
    before.push({
      ...tier,
      toMonth:
        tier.toMonth === null || tier.toMonth > safeAtMonth ? safeAtMonth : tier.toMonth,
    });
  }
  if (before.length > 0) {
    before[before.length - 1] = {
      ...before[before.length - 1],
      toMonth: safeAtMonth,
    };
  }

  const nextStart = safeAtMonth + 1;
  const promoLen = Math.max(1, Math.round(newPromoMonths));
  const promoEnd = nextStart + promoLen - 1;
  const prefix = options?.idPrefix ?? 'refi';
  const locale: Locale = options?.locale ?? 'th';
  const schedOverride =
    options?.newScheduledPayment !== undefined &&
    options?.newScheduledPayment !== null &&
    Number.isFinite(options.newScheduledPayment) &&
    options.newScheduledPayment > 0
      ? { scheduledPayment: round2(options.newScheduledPayment) }
      : {};

  return [
    ...before,
    {
      id: `${prefix}-promo-${nextStart}`,
      label:
        options?.promoLabel ??
        trLocale(
          locale,
          `โปรใหม่ (${promoLen} งวด)`,
          `New Promo (${promoLen} mo)`,
          `新优惠期（${promoLen}期）`
        ),
      fromMonth: nextStart,
      toMonth: promoEnd,
      annualRate: Math.max(0, round2(newPromoRate)),
      ...schedOverride,
    },
    {
      id: `${prefix}-post-${promoEnd + 1}`,
      label:
        options?.postLabel ??
        trLocale(locale, 'หลังหมดโปรใหม่', 'Post-Promo Rate', '优惠期后利率'),
      fromMonth: promoEnd + 1,
      toMonth: null,
      annualRate: Math.max(0, round2(newPostRate)),
      ...schedOverride,
    },
  ];
}

function interestAtMonth(run: TimelineRunResult, monthIndex: number): number {
  if (monthIndex <= 0) return 0;
  if (monthIndex < run.interestByMonth.length) {
    return run.interestByMonth[monthIndex];
  }
  return run.totalInterest;
}

export function simulateRefinanceComparison(
  state: CondoLoanState,
  params: RefinanceComparisonParams,
  todayIso?: string
): RefinanceComparisonResult {
  const today = todayIso ?? getBangkokTodayIso();
  const atMonth = Math.max(1, Math.round(params.atMonth || state.config.refinanceMilestoneMonths || 36));
  const horizonMonths = Math.max(12, Math.round(params.compareHorizonMonths ?? 36));

  const stayRun = runCombinedTimeline(state, { todayIso: today });
  const retentionRates = buildPostMilestoneRateSchedule(
    state.config.rateSchedule,
    atMonth,
    params.retentionPromoRate,
    params.retentionPromoMonths,
    params.retentionPostRate
  );
  const refinanceRates = buildPostMilestoneRateSchedule(
    state.config.rateSchedule,
    atMonth,
    params.refinancePromoRate,
    params.refinancePromoMonths,
    params.refinancePostRate
  );

  const retentionRun = runCombinedTimeline(state, {
    todayIso: today,
    rateScheduleOverride: retentionRates,
  });
  const refinanceRun = runCombinedTimeline(state, {
    todayIso: today,
    rateScheduleOverride: refinanceRates,
  });

  const balanceAtRefinance =
    atMonth < stayRun.balanceByMonth.length ? stayRun.balanceByMonth[atMonth] : 0;
  const { year, month, day } = getIsoParts(state.config.startDate);
  const refinanceDate =
    stayRun.dateByMonth[atMonth] ?? addMonthsClamped(year, month, day, atMonth);

  const stayInterestBefore = interestAtMonth(stayRun, atMonth);
  const stayHorizonEnd = atMonth + horizonMonths;
  const stayHorizonInterest = round2(
    Math.max(0, interestAtMonth(stayRun, stayHorizonEnd) - stayInterestBefore)
  );
  const stayRemainingInterest = round2(Math.max(0, stayRun.totalInterest - stayInterestBefore));

  const computeMetrics = (
    run: TimelineRunResult,
    upfrontFeeRaw: number
  ): RefinanceOptionMetrics => {
    const upfrontFee = Math.max(0, round2(upfrontFeeRaw));
    const intBefore = interestAtMonth(run, atMonth);
    const horizonInterest = round2(
      Math.max(0, interestAtMonth(run, stayHorizonEnd) - intBefore)
    );
    const fullTermInterest = round2(Math.max(0, run.totalInterest - intBefore));
    const horizonNetCost = round2(horizonInterest + upfrontFee);
    const horizonNetSavingVsStay = round2(stayHorizonInterest - horizonNetCost);
    const fullTermNetSavingVsStay = round2(stayRemainingInterest - (fullTermInterest + upfrontFee));

    // Break-even month: first month offset after atMonth where cumulative interest saved >= upfrontFee
    let breakEvenMonths: number | null = null;
    if (upfrontFee <= 0) {
      breakEvenMonths = horizonInterest < stayHorizonInterest ? 0 : null;
    } else {
      const maxCheck = Math.max(stayRun.totalMonths, run.totalMonths);
      for (let m = atMonth + 1; m <= maxCheck; m += 1) {
        const stayCum = interestAtMonth(stayRun, m) - stayInterestBefore;
        const optCum = interestAtMonth(run, m) - intBefore;
        if (stayCum - optCum >= upfrontFee) {
          breakEvenMonths = m - atMonth;
          break;
        }
      }
    }

    return {
      horizonInterest,
      upfrontFee,
      horizonNetCost,
      fullTermInterest,
      fullTermNetSavingVsStay,
      horizonNetSavingVsStay,
      payoffDate: run.payoffDate,
      totalMonths: run.totalMonths,
      breakEvenMonths,
    };
  };

  const stay: RefinanceOptionMetrics = {
    horizonInterest: stayHorizonInterest,
    upfrontFee: 0,
    horizonNetCost: stayHorizonInterest,
    fullTermInterest: stayRemainingInterest,
    fullTermNetSavingVsStay: 0,
    horizonNetSavingVsStay: 0,
    payoffDate: stayRun.payoffDate,
    totalMonths: stayRun.totalMonths,
    breakEvenMonths: null,
  };
  const retention = computeMetrics(retentionRun, params.retentionFee);
  const refinance = computeMetrics(refinanceRun, params.refinanceFee);

  let recommended: 'refinance' | 'retention' | 'stay' = 'stay';
  const candidates: Array<{
    id: 'refinance' | 'retention' | 'stay';
    cost: number;
    fullSaving: number;
  }> = [
    { id: 'stay', cost: stay.horizonNetCost, fullSaving: stay.fullTermNetSavingVsStay },
    {
      id: 'retention',
      cost: retention.horizonNetCost,
      fullSaving: retention.fullTermNetSavingVsStay,
    },
    {
      id: 'refinance',
      cost: refinance.horizonNetCost,
      fullSaving: refinance.fullTermNetSavingVsStay,
    },
  ];
  candidates.sort((a, b) => {
    if (Math.abs(a.cost - b.cost) > 1) return a.cost - b.cost;
    return b.fullSaving - a.fullSaving;
  });
  recommended = candidates[0].id;

  return {
    atMonth,
    refinanceDate,
    balanceAtRefinance,
    horizonMonths,
    stay,
    retention,
    refinance,
    recommended,
  };
}

const ACCOUNT_CATEGORY_ORDER: Record<LoanAccountCategory, number> = {
  main: 0,
  decoration: 1,
  insurance: 2,
};

export function getAllLoanAccounts(
  state: CondoLoanState,
  locale: Locale = 'th'
): LoanAccountDescriptor[] {
  const mainAccount: LoanAccountDescriptor = {
    id: MAIN_LOAN_ACCOUNT_ID,
    category: 'main',
    name: trLocale(locale, 'สินเชื่อคอนโดหลัก', 'Main Condo Loan', '主房贷账户'),
    taxDeductible: true,
    config: state.config,
    scheduledPayments: state.scheduledPayments,
    adHocPayments: state.adHocPayments,
  };

  const subs: LoanAccountDescriptor[] = (state.subLoans ?? []).map((sub) => ({
    id: sub.id,
    category: sub.category,
    name: sub.name,
    taxDeductible: Boolean(sub.taxDeductible),
    config: {
      ...sub.config,
      condoName: state.config.condoName,
    },
    scheduledPayments: sub.scheduledPayments,
    adHocPayments: sub.adHocPayments,
  }));

  return [mainAccount, ...subs];
}

export function toAccountLoanState(
  state: CondoLoanState,
  accountId: string
): CondoLoanState | null {
  if (accountId === MAIN_LOAN_ACCOUNT_ID) {
    return {
      version: 1,
      config: state.config,
      scheduledPayments: state.scheduledPayments,
      adHocPayments: state.adHocPayments,
      expenses: state.expenses,
      updatedAt: state.updatedAt,
    };
  }
  const sub = (state.subLoans ?? []).find((item) => item.id === accountId);
  if (!sub) return null;
  return {
    version: 1,
    config: {
      ...sub.config,
      condoName: state.config.condoName,
    },
    scheduledPayments: sub.scheduledPayments,
    adHocPayments: sub.adHocPayments,
    expenses: state.expenses,
    updatedAt: state.updatedAt,
  };
}

function monthDiff(baseIso: string, targetIso: string): number {
  const a = getIsoParts(baseIso);
  const b = getIsoParts(targetIso);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export function calculatePortfolioProjection(
  state: CondoLoanState,
  todayIso?: string,
  locale: Locale = 'th'
): PortfolioProjectionResult {
  const today = todayIso ?? getBangkokTodayIso();
  const descriptors = getAllLoanAccounts(state, locale);

  const runs = descriptors.map((account) => {
    const accountState: CondoLoanState = {
      version: 1,
      config: account.config,
      scheduledPayments: account.scheduledPayments,
      adHocPayments: account.adHocPayments,
      expenses: state.expenses,
      updatedAt: state.updatedAt,
    };
    const baseline = calculateNormalSchedule(account.config);
    const timeline = runCombinedTimeline(accountState, { todayIso: today, locale });
    const projection = calculateLoanProjection(accountState, today, locale);
    return { account, baseline, timeline, projection };
  });

  const accounts: AccountProjectionEntry[] = runs.map((r) => ({
    account: r.account,
    projection: r.projection,
  }));

  // Determine earliest startDate as portfolio timeline origin
  const earliestStartDate = runs.reduce(
    (minDate, r) => (r.account.config.startDate < minDate ? r.account.config.startDate : minDate),
    state.config.startDate
  );

  // Align each account by month offset from earliestStartDate
  const alignedRuns = runs.map((r) => ({
    ...r,
    offset: Math.max(0, monthDiff(earliestStartDate, r.account.config.startDate)),
  }));

  const maxBaselineMonths = alignedRuns.reduce(
    (max, r) => Math.max(max, r.offset + r.baseline.totalMonths),
    0
  );
  const maxActualMonths = alignedRuns.reduce(
    (max, r) => Math.max(max, r.offset + r.timeline.totalMonths),
    0
  );
  const maxMonths = Math.max(maxBaselineMonths, maxActualMonths);
  const { year: startYear, month: startMonth, day: startDay } = getIsoParts(earliestStartDate);
  const mainRun = alignedRuns[0];

  const makePortfolioPoint = (monthIndex: number): PortfolioChartPoint => {
    const date =
      monthIndex === 0
        ? earliestStartDate
        : mainRun.offset === 0 && mainRun.timeline.dateByMonth[monthIndex]
          ? mainRun.timeline.dateByMonth[monthIndex]
          : addMonthsClamped(startYear, startMonth, startDay, monthIndex);

    let normalSum = 0;
    let actualSum = 0;
    const byAccount: Record<string, number> = {};

    for (const r of alignedRuns) {
      const localMonth = monthIndex - r.offset;
      let normBal = 0;
      let actBal = 0;
      if (localMonth >= 0) {
        normBal =
          localMonth < r.baseline.balanceByMonth.length
            ? r.baseline.balanceByMonth[localMonth]
            : 0;
        actBal =
          localMonth < r.timeline.balanceByMonth.length
            ? r.timeline.balanceByMonth[localMonth]
            : 0;
      }
      normalSum += normBal;
      actualSum += actBal;
      byAccount[r.account.id] = Math.round(actBal);
    }

    return {
      monthIndex,
      label:
        monthIndex === 0
          ? trLocale(locale, 'เริ่มต้น', 'Start', '开始')
          : trLocale(locale, `งวด ${monthIndex}`, `#${monthIndex}`, `第${monthIndex}期`),
      yearLabel:
        monthIndex === 0
          ? trLocale(locale, 'เริ่มกู้', 'Loan Start', '起贷')
          : formatThaiMonthYear(date, locale),
      date,
      normalBalance: Math.round(normalSum),
      actualBalance: Math.round(actualSum),
      byAccount,
    };
  };

  const milestoneMonths = Math.max(1, Math.round(state.config.refinanceMilestoneMonths || 36));
  const milestoneWindow = Math.min(60, Math.max(12, milestoneMonths));
  const promoLimit = Math.min(milestoneWindow, Math.max(maxMonths, 1));
  const chartFirst36Months: PortfolioChartPoint[] = [];
  for (let m = 0; m <= promoLimit; m += 1) {
    chartFirst36Months.push(makePortfolioPoint(m));
  }

  const step = maxMonths > 180 ? 12 : 6;
  const indices = new Set<number>([0, maxMonths]);
  for (const r of alignedRuns) {
    const bEnd = r.offset + r.baseline.totalMonths;
    const aEnd = r.offset + r.timeline.totalMonths;
    if (bEnd <= maxMonths) indices.add(bEnd);
    if (aEnd <= maxMonths) indices.add(aEnd);
  }
  if (milestoneMonths <= maxMonths) indices.add(milestoneMonths);
  for (let m = step; m < maxMonths; m += step) {
    indices.add(m);
  }

  const chartFullTerm = Array.from(indices)
    .sort((a, b) => a - b)
    .map(makePortfolioPoint);

  // Merge all rows chronologically across accounts
  const rows: PortfolioScheduleRow[] = [];
  for (const r of runs) {
    for (const row of r.projection.rows) {
      rows.push({
        ...row,
        id: `${r.account.id}:${row.id}`,
        accountId: r.account.id,
        accountCategory: r.account.category,
        accountName: r.account.name,
      });
    }
  }
  rows.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) {
      return a.effectiveDate < b.effectiveDate ? -1 : 1;
    }
    const catDiff =
      ACCOUNT_CATEGORY_ORDER[a.accountCategory] - ACCOUNT_CATEGORY_ORDER[b.accountCategory];
    if (catDiff !== 0) return catDiff;
    if (a.accountId !== b.accountId) return a.accountId.localeCompare(b.accountId);
    if (a.kind !== b.kind) return a.kind === 'scheduled' ? -1 : 1;
    return (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0);
  });

  // Aggregate summary metrics
  let initialLoanAmount = 0;
  let remainingPrincipal = 0;
  let unpaidInterest = 0;
  let totalPaid = 0;
  let totalPrincipalPaid = 0;
  let totalInterestPaid = 0;
  let totalExtraPaid = 0;
  let baselineTotalInterest = 0;
  let actualProjectedTotalInterest = 0;
  let dailyInterestNow = 0;
  let overdueCount = 0;
  let totalScheduledMonthlyPayment = 0;
  let activeAccountsCount = 0;
  let weightedRateNumerator = 0;
  let weightedRateDenom = 0;
  let fallbackRateNumerator = 0;
  let isAmortizationWarning = false;
  let isTermExceededWarning = false;
  let hasOutOfOrderPaymentWarning = false;
  let projectedPayoffDate = mainRun.projection.summary.projectedPayoffDate;
  let baselinePayoffDate = mainRun.projection.summary.baselinePayoffDate;
  let maxTermMonths = state.config.termMonths;
  let projectedBalanceAtMilestone = 0;

  let highestRateAccount: PortfolioProjectionSummary['highestRateAccount'] = null;
  const nextDueByAccount: PortfolioProjectionSummary['nextDueByAccount'] = [];

  const deductibleByYear = new Map<
    number,
    { interestPaid: number; principalPaid: number; totalPaid: number; paymentsCount: number }
  >();
  const nonTaxDeductibleYearlyInterest: Record<number, number> = {};

  for (const r of alignedRuns) {
    const s = r.projection.summary;
    initialLoanAmount = round2(initialLoanAmount + s.initialLoanAmount);
    remainingPrincipal = round2(remainingPrincipal + s.remainingPrincipal);
    unpaidInterest = round2(unpaidInterest + s.unpaidInterest);
    totalPaid = round2(totalPaid + s.totalPaid);
    totalPrincipalPaid = round2(totalPrincipalPaid + s.totalPrincipalPaid);
    totalInterestPaid = round2(totalInterestPaid + s.totalInterestPaid);
    totalExtraPaid = round2(totalExtraPaid + s.totalExtraPaid);
    baselineTotalInterest = round2(baselineTotalInterest + s.baselineTotalInterest);
    actualProjectedTotalInterest = round2(
      actualProjectedTotalInterest + s.actualProjectedTotalInterest
    );
    dailyInterestNow = round2(dailyInterestNow + s.dailyInterestNow);
    overdueCount += s.overdueCount;
    maxTermMonths = Math.max(maxTermMonths, s.termMonths);

    if (s.projectedPayoffDate > projectedPayoffDate) {
      projectedPayoffDate = s.projectedPayoffDate;
    }
    if (s.baselinePayoffDate > baselinePayoffDate) {
      baselinePayoffDate = s.baselinePayoffDate;
    }

    if (s.isAmortizationWarning) isAmortizationWarning = true;
    if (s.isTermExceededWarning) isTermExceededWarning = true;
    if (s.hasOutOfOrderPaymentWarning) hasOutOfOrderPaymentWarning = true;

    fallbackRateNumerator += s.initialLoanAmount * s.currentAnnualRate;

    if (s.remainingPrincipal > EPSILON_PRINCIPAL) {
      activeAccountsCount += 1;
      weightedRateNumerator += s.remainingPrincipal * s.currentAnnualRate;
      weightedRateDenom += s.remainingPrincipal;
      const monthly =
        s.nextDueRow && s.nextDueRow.scheduledPayment > 0
          ? s.nextDueRow.scheduledPayment
          : r.account.config.scheduledPayment;
      totalScheduledMonthlyPayment = round2(totalScheduledMonthlyPayment + monthly);

      if (
        !highestRateAccount ||
        s.currentAnnualRate > highestRateAccount.currentAnnualRate ||
        (s.currentAnnualRate === highestRateAccount.currentAnnualRate &&
          s.remainingPrincipal > highestRateAccount.remainingPrincipal)
      ) {
        highestRateAccount = {
          accountId: r.account.id,
          accountName: r.account.name,
          category: r.account.category,
          currentAnnualRate: s.currentAnnualRate,
          remainingPrincipal: s.remainingPrincipal,
        };
      }
    }

    if (s.nextDueRow) {
      nextDueByAccount.push({
        accountId: r.account.id,
        accountName: r.account.name,
        accountCategory: r.account.category,
        row: s.nextDueRow,
      });
    }

    // Balance at main refinance milestone date
    const localMilestoneMonth = milestoneMonths - r.offset;
    if (localMilestoneMonth >= 0 && localMilestoneMonth < r.timeline.balanceByMonth.length) {
      projectedBalanceAtMilestone = round2(
        projectedBalanceAtMilestone + r.timeline.balanceByMonth[localMilestoneMonth]
      );
    }

    // Tax deduction summaries: ONLY taxDeductible accounts count toward ฿100,000 cap
    for (const yr of s.yearlyInterestSummaries) {
      if (r.account.taxDeductible) {
        const prev = deductibleByYear.get(yr.year) ?? {
          interestPaid: 0,
          principalPaid: 0,
          totalPaid: 0,
          paymentsCount: 0,
        };
        deductibleByYear.set(yr.year, {
          interestPaid: round2(prev.interestPaid + yr.interestPaid),
          principalPaid: round2(prev.principalPaid + yr.principalPaid),
          totalPaid: round2(prev.totalPaid + yr.totalPaid),
          paymentsCount: prev.paymentsCount + yr.paymentsCount,
        });
      } else {
        nonTaxDeductibleYearlyInterest[yr.year] = round2(
          (nonTaxDeductibleYearlyInterest[yr.year] ?? 0) + yr.interestPaid
        );
      }
    }
  }

  nextDueByAccount.sort((a, b) => {
    const dateA = a.row.dueDate ?? '9999-12-31';
    const dateB = b.row.dueDate ?? '9999-12-31';
    if (dateA !== dateB) return dateA < dateB ? -1 : 1;
    return ACCOUNT_CATEGORY_ORDER[a.accountCategory] - ACCOUNT_CATEGORY_ORDER[b.accountCategory];
  });

  const payoffProgressPercent =
    initialLoanAmount > 0
      ? Math.min(100, Math.max(0, round2((totalPrincipalPaid / initialLoanAmount) * 100)))
      : 0;

  const currentAnnualRate =
    weightedRateDenom > 0
      ? round2(weightedRateNumerator / weightedRateDenom)
      : initialLoanAmount > 0
        ? round2(fallbackRateNumerator / initialLoanAmount)
        : mainRun.projection.summary.currentAnnualRate;

  const estimatedInterestSaved = Math.max(
    0,
    round2(baselineTotalInterest - actualProjectedTotalInterest)
  );
  const monthsSaved = Math.max(0, maxBaselineMonths - maxActualMonths);

  const todayYear = getIsoParts(today).year;
  const allYears = new Set<number>([
    ...deductibleByYear.keys(),
    ...Object.keys(nonTaxDeductibleYearlyInterest).map(Number),
  ]);
  const yearlyInterestSummaries: YearlyInterestSummary[] = Array.from(allYears)
    .sort((a, b) => b - a)
    .map((year) => {
      const agg = deductibleByYear.get(year) ?? {
        interestPaid: 0,
        principalPaid: 0,
        totalPaid: 0,
        paymentsCount: 0,
      };
      const taxDeductibleInterest = round2(Math.min(agg.interestPaid, TAX_DEDUCTION_CAP_THB));
      return {
        year,
        interestPaid: agg.interestPaid,
        principalPaid: agg.principalPaid,
        totalPaid: agg.totalPaid,
        taxDeductibleInterest,
        remainingTaxAllowance: round2(Math.max(0, TAX_DEDUCTION_CAP_THB - taxDeductibleInterest)),
        paymentsCount: agg.paymentsCount,
      };
    });

  const currentYearTaxSummary: YearlyInterestSummary =
    yearlyInterestSummaries.find((item) => item.year === todayYear) ?? {
      year: todayYear,
      interestPaid: 0,
      principalPaid: 0,
      totalPaid: 0,
      taxDeductibleInterest: 0,
      remainingTaxAllowance: TAX_DEDUCTION_CAP_THB,
      paymentsCount: 0,
    };

  const mainRefi = mainRun.projection.summary.refinance;
  const refinance: RefinanceMilestone = {
    ...mainRefi,
    projectedBalanceAtMilestone,
  };

  const summary: PortfolioProjectionSummary = {
    initialLoanAmount,
    remainingPrincipal,
    unpaidInterest,
    totalPaid,
    totalPrincipalPaid,
    totalInterestPaid,
    totalExtraPaid,
    payoffProgressPercent,
    paidInstallmentsCount: mainRun.projection.summary.paidInstallmentsCount,
    remainingInstallmentsCount: Math.max(
      ...runs.map((r) => r.projection.summary.remainingInstallmentsCount)
    ),
    projectedTotalMonths: maxActualMonths,
    termMonths: maxTermMonths,
    projectedPayoffDate,
    baselinePayoffDate,
    baselineTotalInterest,
    actualProjectedTotalInterest,
    estimatedInterestSaved,
    monthsSaved,
    currentAnnualRate,
    dailyInterestNow,
    nextDueRow: nextDueByAccount[0]?.row ?? null,
    overdueCount,
    refinance,
    isAmortizationWarning,
    isTermExceededWarning,
    hasOutOfOrderPaymentWarning,
    yearlyInterestSummaries,
    currentYearTaxSummary,
    totalScheduledMonthlyPayment,
    activeAccountsCount,
    totalAccountsCount: runs.length,
    nonTaxDeductibleYearlyInterest,
    highestRateAccount,
    nextDueByAccount,
  };

  return {
    accounts,
    rows,
    summary,
    chartFullTerm,
    chartFirst36Months,
  };
}

interface MultiAccountSimRun {
  totalInterest: number;
  totalMonths: number;
  payoffDate: string;
  isAmortizationWarning: boolean;
  balanceByMonth: number[];
  dateByMonth: string[];
  payoffOrder: StrategyAccountPayoff[];
}

function addMonthsToYm(
  year: number,
  month1Based: number,
  delta: number
): { year: number; month: number; ym: string } {
  const total = year * 12 + (month1Based - 1) + delta;
  const y = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  return {
    year: y,
    month: mo,
    ym: `${y}-${String(mo).padStart(2, '0')}`,
  };
}

function runMultiAccountStrategy(
  descriptors: LoanAccountDescriptor[],
  strategy: PayoffStrategyId | 'none',
  params: MultiAccountPayoffParams
): MultiAccountSimRun {
  const extraMonthly = Math.max(0, Number(params.extraMonthly) || 0);
  const annualLumpSum = Math.max(0, Number(params.annualLumpSum) || 0);
  const annualLumpSumMonth = Math.min(
    12,
    Math.max(1, Math.round(params.annualLumpSumMonth || 12))
  );
  const rolloverEnabled = strategy !== 'none' && Boolean(params.rolloverFreedPayment);

  const cursors = descriptors.map((account) => {
    const basis: DayCountBasis = account.config.dayCountBasis === 'actual' ? 'actual' : '365';
    const sortedAdHocs = [...account.adHocPayments]
      .filter((a) => a && a.amount > 0)
      .sort((a, b) => {
        if (a.paidDate !== b.paidDate) return a.paidDate < b.paidDate ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
    const firstDue = getInstallmentDueDate(
      account.config.startDate,
      account.config.dueDay,
      1,
      account.config.firstDueDate
    );
    return {
      account,
      basis,
      principal: Math.max(0, Number(account.config.initialLoanAmount) || 0),
      unpaidInterest: 0,
      lastDate: account.config.startDate,
      cumulativeInterest: 0,
      installmentNumber: 1,
      adhocs: sortedAdHocs,
      adhocIdx: 0,
      firstDue,
      paidOff: false,
      paidOffStep: -1,
      payoffDate: account.config.startDate,
      payoffMonthIndex: 0,
      hadUnpaidInstallment: false,
      virtualInstallment: 1,
    };
  });

  const earliestStartDate = cursors.reduce(
    (min, c) => (c.account.config.startDate < min ? c.account.config.startDate : min),
    cursors[0]?.account.config.startDate ?? getBangkokTodayIso()
  );
  const earliestFirstDue = cursors.reduce(
    (min, c) => (c.firstDue < min ? c.firstDue : min),
    cursors[0]?.firstDue ?? earliestStartDate
  );
  const firstDueParts = getIsoParts(earliestFirstDue);
  const originDay = getIsoParts(earliestStartDate).day;

  const totalInitial = round2(cursors.reduce((sum, c) => sum + c.principal, 0));
  const balanceByMonth: number[] = [totalInitial];
  const dateByMonth: string[] = [earliestStartDate];

  const applyPaymentToCursor = (
    c: (typeof cursors)[number],
    effectiveDate: string,
    amount: number,
    actualInterestOverride: number | null | undefined,
    stepIndex: number
  ): { maxDue: number; totalPaid: number } => {
    const periodDate = effectiveDate < c.lastDate ? c.lastDate : effectiveDate;
    const { interest } = calculatePeriodInterest(
      c.principal,
      c.lastDate,
      periodDate,
      c.account.config.startDate,
      c.account.config.rateSchedule,
      c.basis
    );
    const hasOverride =
      actualInterestOverride !== undefined &&
      actualInterestOverride !== null &&
      Number.isFinite(actualInterestOverride) &&
      actualInterestOverride >= 0;
    const interestDue = hasOverride
      ? round2(actualInterestOverride!)
      : round2(c.unpaidInterest + interest);
    const maxDue = round2(c.principal + interestDue);
    const totalPaid = round2(Math.min(Math.max(0, amount), maxDue));
    const interestPaid = round2(Math.min(totalPaid, interestDue));
    c.unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, totalPaid - interestPaid));
    c.principal = round2(Math.max(0, c.principal - principalPaid));
    c.cumulativeInterest = round2(c.cumulativeInterest + interestPaid);
    c.lastDate = periodDate;

    if (c.principal <= EPSILON_PRINCIPAL && !c.paidOff) {
      c.paidOff = true;
      c.paidOffStep = stepIndex;
      c.payoffDate = periodDate;
      c.payoffMonthIndex = stepIndex;
    }
    return { maxDue, totalPaid };
  };

  let lastStepDate = earliestStartDate;

  for (let m = 1; m <= MAX_SIMULATION_MONTHS; m += 1) {
    const { year, month, ym } = addMonthsToYm(firstDueParts.year, firstDueParts.month, m - 1);
    let hasUnpaidInMonth = false;
    let freedThisMonth = 0;
    let rolloverPool = 0;
    let latestEventDateInMonth = '';

    // 1. Run all scheduled & ad-hoc payments whose effective month <= ym
    for (const c of cursors) {
      if (c.paidOff && c.hadUnpaidInstallment && c.paidOffStep < m) {
        if (rolloverEnabled) {
          rolloverPool = round2(
            rolloverPool +
              getScheduledPaymentForInstallment(c.account.config, c.virtualInstallment)
          );
        }
        c.virtualInstallment += 1;
        continue;
      }

      while (
        c.principal > EPSILON_PRINCIPAL &&
        c.installmentNumber <= MAX_SIMULATION_MONTHS
      ) {
        const dueDate = getInstallmentDueDate(
          c.account.config.startDate,
          c.account.config.dueDay,
          c.installmentNumber,
          c.account.config.firstDueDate
        );
        const override = c.account.scheduledPayments[c.installmentNumber];
        const isPaid = Boolean(override?.isPaid);
        const schedEffDate = isPaid ? override.paidDate : dueDate;

        if (schedEffDate.slice(0, 7) > ym) {
          // Still flush any ad-hoc payments that belong in this month before stopping
          while (
            c.principal > EPSILON_PRINCIPAL &&
            c.adhocIdx < c.adhocs.length &&
            c.adhocs[c.adhocIdx].paidDate.slice(0, 7) <= ym
          ) {
            const adhoc = c.adhocs[c.adhocIdx];
            c.adhocIdx += 1;
            applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
            if (adhoc.paidDate > latestEventDateInMonth) {
              latestEventDateInMonth = adhoc.paidDate;
            }
          }
          break;
        }

        // Ad-hoc payments strictly earlier than this scheduled installment
        while (
          c.principal > EPSILON_PRINCIPAL &&
          c.adhocIdx < c.adhocs.length &&
          c.adhocs[c.adhocIdx].paidDate < schedEffDate
        ) {
          const adhoc = c.adhocs[c.adhocIdx];
          c.adhocIdx += 1;
          applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
          if (adhoc.paidDate > latestEventDateInMonth) {
            latestEventDateInMonth = adhoc.paidDate;
          }
        }

        if (c.principal <= EPSILON_PRINCIPAL) {
          break;
        }

        const scheduledBase = getScheduledPaymentForInstallment(
          c.account.config,
          c.installmentNumber
        );

        if (isPaid) {
          applyPaymentToCursor(
            c,
            schedEffDate,
            Number(override.totalPaid) || 0,
            override.actualInterestPaid,
            m
          );
        } else {
          hasUnpaidInMonth = true;
          c.hadUnpaidInstallment = true;
          const res = applyPaymentToCursor(c, schedEffDate, scheduledBase, null, m);
          if (res.maxDue < scheduledBase) {
            freedThisMonth = round2(freedThisMonth + (scheduledBase - res.maxDue));
          }
        }

        if (schedEffDate > latestEventDateInMonth) {
          latestEventDateInMonth = schedEffDate;
        }

        // Same-day ad-hoc payments immediately after scheduled installment
        while (
          c.principal > EPSILON_PRINCIPAL &&
          c.adhocIdx < c.adhocs.length &&
          c.adhocs[c.adhocIdx].paidDate <= schedEffDate
        ) {
          const adhoc = c.adhocs[c.adhocIdx];
          c.adhocIdx += 1;
          applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
          if (adhoc.paidDate > latestEventDateInMonth) {
            latestEventDateInMonth = adhoc.paidDate;
          }
        }

        c.installmentNumber += 1;
        c.virtualInstallment = c.installmentNumber;
      }
    }

    // 2. Allocate monthly extra budget + annual lump sum + freed rollover according to strategy
    if (strategy !== 'none' && hasUnpaidInMonth) {
      const lumpSum = annualLumpSum > 0 && month === annualLumpSumMonth ? annualLumpSum : 0;
      let extraPool = round2(
        extraMonthly + lumpSum + (rolloverEnabled ? rolloverPool + freedThisMonth : 0)
      );

      while (extraPool > 0.01) {
        const candidates = cursors.filter(
          (c) =>
            c.principal > EPSILON_PRINCIPAL &&
            c.account.config.startDate.slice(0, 7) <= ym &&
            c.hadUnpaidInstallment
        );
        if (candidates.length === 0) break;

        candidates.sort((a, b) => {
          const rateA = getAnnualRateAtDate(
            a.lastDate,
            a.account.config.startDate,
            a.account.config.rateSchedule
          );
          const rateB = getAnnualRateAtDate(
            b.lastDate,
            b.account.config.startDate,
            b.account.config.rateSchedule
          );

          if (strategy === 'avalanche') {
            if (Math.abs(rateB - rateA) > 0.0001) return rateB - rateA;
            if (Math.abs(a.principal - b.principal) > 0.01) return a.principal - b.principal;
            return a.account.category === 'main' ? 1 : -1;
          }
          if (strategy === 'snowball') {
            if (Math.abs(a.principal - b.principal) > 0.01) return a.principal - b.principal;
            return rateB - rateA;
          }
          // strategy === 'main_first'
          const aMain = a.account.id === MAIN_LOAN_ACCOUNT_ID ? 0 : 1;
          const bMain = b.account.id === MAIN_LOAN_ACCOUNT_ID ? 0 : 1;
          if (aMain !== bMain) return aMain - bMain;
          if (Math.abs(rateB - rateA) > 0.0001) return rateB - rateA;
          return a.principal - b.principal;
        });

        const target = candidates[0];
        const maxPay = round2(target.principal + target.unpaidInterest);
        const applied = round2(Math.min(extraPool, maxPay));
        const intPay = round2(Math.min(applied, target.unpaidInterest));
        target.unpaidInterest = round2(Math.max(0, target.unpaidInterest - intPay));
        const prinPay = round2(Math.max(0, applied - intPay));
        target.principal = round2(Math.max(0, target.principal - prinPay));
        target.cumulativeInterest = round2(target.cumulativeInterest + intPay);
        extraPool = round2(extraPool - applied);

        if (target.principal <= EPSILON_PRINCIPAL && !target.paidOff) {
          target.paidOff = true;
          target.paidOffStep = m;
          target.payoffDate = target.lastDate;
          target.payoffMonthIndex = m;
        }
      }
    }

    const totalRemaining = round2(cursors.reduce((sum, c) => sum + c.principal, 0));
    const stepDate =
      latestEventDateInMonth || addMonthsClamped(year, month, originDay, 0);
    lastStepDate = stepDate;
    balanceByMonth.push(totalRemaining);
    dateByMonth.push(stepDate);

    const allDone = cursors.every(
      (c) => c.principal <= EPSILON_PRINCIPAL && c.account.config.startDate.slice(0, 7) <= ym
    );
    if (allDone) break;
  }

  const totalInterest = round2(
    cursors.reduce((sum, c) => sum + c.cumulativeInterest, 0)
  );
  const isAmortizationWarning = cursors.some((c) => c.principal > EPSILON_PRINCIPAL);
  const payoffDate = cursors.reduce(
    (max, c) => (c.payoffDate > max ? c.payoffDate : max),
    lastStepDate
  );

  const payoffOrder: StrategyAccountPayoff[] = cursors
    .map((c) => ({
      accountId: c.account.id,
      accountName: c.account.name,
      category: c.account.category,
      payoffDate: c.paidOff ? c.payoffDate : lastStepDate,
      payoffMonthIndex: c.paidOff ? c.payoffMonthIndex : balanceByMonth.length - 1,
      totalInterest: c.cumulativeInterest,
    }))
    .sort((a, b) => {
      if (a.payoffMonthIndex !== b.payoffMonthIndex) {
        return a.payoffMonthIndex - b.payoffMonthIndex;
      }
      return a.payoffDate < b.payoffDate ? -1 : a.payoffDate > b.payoffDate ? 1 : 0;
    });

  return {
    totalInterest,
    totalMonths: Math.max(0, balanceByMonth.length - 1),
    payoffDate,
    isAmortizationWarning,
    balanceByMonth,
    dateByMonth,
    payoffOrder,
  };
}

export function simulateMultiAccountPayoff(
  state: CondoLoanState,
  params: MultiAccountPayoffParams,
  todayIso?: string,
  locale: Locale = 'th'
): MultiAccountPayoffResult {
  // Keep todayIso available for future extensions / consistent signature
  void todayIso;
  const descriptors = getAllLoanAccounts(state, locale);
  const currentRun = runMultiAccountStrategy(descriptors, 'none', {
    extraMonthly: 0,
    annualLumpSum: 0,
    annualLumpSumMonth: params.annualLumpSumMonth,
    rolloverFreedPayment: false,
  });
  const avalancheRun = runMultiAccountStrategy(descriptors, 'avalanche', params);
  const snowballRun = runMultiAccountStrategy(descriptors, 'snowball', params);
  const mainFirstRun = runMultiAccountStrategy(descriptors, 'main_first', params);

  const buildResult = (
    strategy: PayoffStrategyId,
    run: MultiAccountSimRun
  ): MultiAccountStrategyResult => {
    const firstCleared = run.payoffOrder[0] ?? null;
    return {
      strategy,
      totalInterest: run.totalInterest,
      interestSavedVsCurrent: Math.max(
        0,
        round2(currentRun.totalInterest - run.totalInterest)
      ),
      totalMonths: run.totalMonths,
      monthsSavedVsCurrent: Math.max(0, currentRun.totalMonths - run.totalMonths),
      payoffDate: run.payoffDate,
      firstAccountClearedDate: firstCleared?.payoffDate ?? null,
      firstAccountClearedName: firstCleared?.accountName ?? null,
      isAmortizationWarning: run.isAmortizationWarning,
      payoffOrder: run.payoffOrder,
    };
  };

  const avalanche = buildResult('avalanche', avalancheRun);
  const snowball = buildResult('snowball', snowballRun);
  const mainFirst = buildResult('main_first', mainFirstRun);

  const ranked = [avalanche, snowball, mainFirst].sort((a, b) => {
    if (Math.abs(a.totalInterest - b.totalInterest) > 1) {
      return a.totalInterest - b.totalInterest;
    }
    if (a.totalMonths !== b.totalMonths) return a.totalMonths - b.totalMonths;
    const order: Record<PayoffStrategyId, number> = {
      avalanche: 0,
      snowball: 1,
      main_first: 2,
    };
    return order[a.strategy] - order[b.strategy];
  });
  const recommended = ranked[0].strategy;

  // Build unified sampled chart series comparing Current vs Avalanche vs Snowball vs Main-First
  const maxMonths = Math.max(
    currentRun.totalMonths,
    avalancheRun.totalMonths,
    snowballRun.totalMonths,
    mainFirstRun.totalMonths
  );
  const earliestStartDate = descriptors.reduce(
    (min, acc) => (acc.config.startDate < min ? acc.config.startDate : min),
    state.config.startDate
  );
  const { year: startYear, month: startMonth, day: startDay } = getIsoParts(earliestStartDate);
  const step = maxMonths > 180 ? 12 : 6;
  const indices = new Set<number>([
    0,
    maxMonths,
    currentRun.totalMonths,
    avalancheRun.totalMonths,
    snowballRun.totalMonths,
    mainFirstRun.totalMonths,
  ]);
  for (const acc of avalancheRun.payoffOrder) {
    if (acc.payoffMonthIndex <= maxMonths) indices.add(acc.payoffMonthIndex);
  }
  for (const acc of snowballRun.payoffOrder) {
    if (acc.payoffMonthIndex <= maxMonths) indices.add(acc.payoffMonthIndex);
  }
  for (let m = step; m < maxMonths; m += step) {
    indices.add(m);
  }

  const chartSeries: MultiAccountChartPoint[] = Array.from(indices)
    .sort((a, b) => a - b)
    .map((m) => {
      const date =
        m === 0
          ? earliestStartDate
          : currentRun.dateByMonth[m] ??
            avalancheRun.dateByMonth[m] ??
            addMonthsClamped(startYear, startMonth, startDay, m);
      return {
        monthIndex: m,
        label:
          m === 0
            ? trLocale(locale, 'เริ่มกู้', 'Start', '开始')
            : trLocale(locale, `งวด ${m}`, `#${m}`, `第${m}期`),
        date,
        currentBalance: Math.round(
          m < currentRun.balanceByMonth.length ? currentRun.balanceByMonth[m] : 0
        ),
        avalancheBalance: Math.round(
          m < avalancheRun.balanceByMonth.length ? avalancheRun.balanceByMonth[m] : 0
        ),
        snowballBalance: Math.round(
          m < snowballRun.balanceByMonth.length ? snowballRun.balanceByMonth[m] : 0
        ),
        mainFirstBalance: Math.round(
          m < mainFirstRun.balanceByMonth.length ? mainFirstRun.balanceByMonth[m] : 0
        ),
      };
    });

  return {
    currentTotalInterest: currentRun.totalInterest,
    currentPayoffDate: currentRun.payoffDate,
    currentTotalMonths: currentRun.totalMonths,
    avalanche,
    snowball,
    mainFirst,
    recommended,
    chartSeries,
  };
}

export function applyLoanCycleAction(
  state: CondoLoanState,
  input: ApplyLoanCycleInput,
  todayIso?: string,
  locale: Locale = 'th'
): CondoLoanState {
  const today = todayIso ?? getBangkokTodayIso();
  const atMonth = Math.max(1, Math.min(600, Math.round(input.atMonth)));
  const promoMonths = Math.max(1, Math.min(600, Math.round(input.promoMonths)));
  const promoRate = Math.max(0, Math.min(30, round2(input.promoRate)));
  const postRate = Math.max(0, Math.min(30, round2(input.postRate)));
  const upfrontFee = Math.max(0, round2(input.upfrontFee));
  const bankName = input.bankName?.trim().slice(0, 80) || '';
  const note = input.note?.trim().slice(0, 300) || '';
  const newScheduledPayment =
    input.newScheduledPayment !== undefined &&
    input.newScheduledPayment !== null &&
    Number.isFinite(input.newScheduledPayment) &&
    input.newScheduledPayment > 0
      ? round2(input.newScheduledPayment)
      : null;

  const targetIds = Array.from(new Set(input.accountIds)).filter((id) =>
    id === MAIN_LOAN_ACCOUNT_ID
      ? true
      : (state.subLoans ?? []).some((s) => s.id === id)
  );
  if (targetIds.length === 0) return state;

  const actionLabel = input.actionType === 'refinance' ? 'Refinance' : 'Retention';
  const bankTag = bankName ? ` (${bankName})` : '';
  const promoLabel = trLocale(
    locale,
    `${actionLabel}${bankTag} โปร ${promoMonths} งวด`,
    `${actionLabel}${bankTag} Promo (${promoMonths} mo)`,
    `${actionLabel}${bankTag} 优惠期（${promoMonths}期）`
  );
  const postLabel = trLocale(
    locale,
    `หลังหมดโปร ${actionLabel}`,
    `Post-${actionLabel} Promo`,
    `${actionLabel} 优惠期后`
  );
  const idPrefix = `${input.actionType}-${Date.now()}`;
  const createdAt = new Date().toISOString();

  let nextMainConfig = state.config;
  let nextSubLoans = state.subLoans ? state.subLoans.map((s) => ({ ...s })) : undefined;
  const newEvents: LoanCycleEvent[] = [];
  let primaryEffectiveDate = today;

  targetIds.forEach((accountId, idx) => {
    const accountState = toAccountLoanState(state, accountId);
    if (!accountState) return;

    const run = runCombinedTimeline(accountState, { todayIso: today });
    const balanceAtEvent =
      atMonth < run.balanceByMonth.length ? run.balanceByMonth[atMonth] : 0;
    const { year, month, day } = getIsoParts(accountState.config.startDate);
    const effectiveDate =
      run.dateByMonth[atMonth] ?? addMonthsClamped(year, month, day, atMonth);
    if (idx === 0) primaryEffectiveDate = effectiveDate;

    const nextSchedule = buildPostMilestoneRateSchedule(
      accountState.config.rateSchedule,
      atMonth,
      promoRate,
      promoMonths,
      postRate,
      {
        promoLabel,
        postLabel,
        newScheduledPayment,
        idPrefix: `${idPrefix}-${idx}`,
        locale,
      }
    );

    const nextMilestone = Math.min(600, atMonth + promoMonths);
    const updatedConfig: LoanConfig = {
      ...accountState.config,
      refinanceMilestoneMonths: nextMilestone,
      rateSchedule: nextSchedule,
    };

    let accountName = trLocale(locale, 'สินเชื่อคอนโดหลัก', 'Main Condo Loan', '主房贷账户');
    if (accountId === MAIN_LOAN_ACCOUNT_ID) {
      nextMainConfig = updatedConfig;
    } else if (nextSubLoans) {
      nextSubLoans = nextSubLoans.map((s) => {
        if (s.id !== accountId) return s;
        accountName = s.name;
        return {
          ...s,
          config: updatedConfig,
        };
      });
    }

    newEvents.push({
      id: `cycle-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      actionType: input.actionType,
      accountId,
      accountName,
      effectiveFromMonth: atMonth + 1,
      effectiveDate,
      balanceAtEvent: round2(balanceAtEvent),
      ...(bankName ? { bankName } : {}),
      promoRate,
      promoMonths,
      postRate,
      upfrontFee: idx === 0 ? upfrontFee : 0,
      ...(newScheduledPayment ? { newScheduledPayment } : {}),
      ...(input.actionType === 'refinance' && input.mrtaRefundChecked !== undefined
        ? { mrtaRefundChecked: Boolean(input.mrtaRefundChecked) }
        : {}),
      note,
      createdAt,
    });
  });

  let nextExpenses = state.expenses;
  if (input.recordFeeAsExpense && upfrontFee > 0) {
    const expenseEntry: CondoExpense = {
      id: `exp-cycle-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: primaryEffectiveDate,
      category: 'other',
      title: `${
        input.actionType === 'refinance'
          ? trLocale(locale, 'ค่าใช้จ่าย Refinance', 'Refinance Costs', '转贷费用')
          : trLocale(locale, 'ค่าธรรมเนียม Retention', 'Retention Fee', '续约手续费')
      }${bankTag}`,
      amount: upfrontFee,
      note:
        note ||
        trLocale(
          locale,
          `บันทึกอัตโนมัติจากการทำ ${actionLabel} งวดที่ ${atMonth + 1} (โปร ${promoRate}% นาน ${promoMonths} งวด)`,
          `Auto-logged from ${actionLabel} at installment #${atMonth + 1} (promo ${promoRate}% for ${promoMonths} mo)`,
          `由第${atMonth + 1}期 ${actionLabel} 自动记录（优惠利率 ${promoRate}%，共 ${promoMonths} 期）`
        ),
    };
    nextExpenses = [expenseEntry, ...state.expenses];
  }

  return {
    ...state,
    config: nextMainConfig,
    ...(nextSubLoans ? { subLoans: nextSubLoans } : {}),
    loanEvents: [...newEvents, ...(state.loanEvents ?? [])],
    expenses: nextExpenses,
  };
}

/**
 * Aggregates Principal vs Interest payments by calendar year across the full schedule
 * and detects the exact crossover point where principal repayment overtakes interest.
 * Supports both single-account `ScheduleRow[]` and multi-account `PortfolioScheduleRow[]`.
 */
export function buildAmortizationBreakdown(
  rows: Array<ScheduleRow | PortfolioScheduleRow>,
  locale: Locale = 'th'
): AmortizationBreakdownResult {
  const byYear = new Map<
    number,
    {
      year: number;
      principalPaid: number;
      interestPaid: number;
      extraPaid: number;
      totalPaid: number;
      hasPaidRows: boolean;
      hasUnpaidRows: boolean;
      endingPrincipal: number;
    }
  >();

  const latestBalanceByAccount = new Map<string, number>();
  let totalLifetimePrincipal = 0;
  let totalLifetimeInterest = 0;
  let crossoverInstallment: CrossoverInstallmentInfo | null = null;

  for (const row of rows) {
    const year = getIsoParts(row.effectiveDate).year;
    if (!Number.isFinite(year) || year < 1900) continue;

    const accKey = 'accountId' in row && row.accountId ? row.accountId : MAIN_LOAN_ACCOUNT_ID;
    latestBalanceByAccount.set(accKey, row.remainingPrincipal);
    let combinedEnding = 0;
    for (const bal of latestBalanceByAccount.values()) {
      combinedEnding = round2(combinedEnding + bal);
    }

    const prev = byYear.get(year) ?? {
      year,
      principalPaid: 0,
      interestPaid: 0,
      extraPaid: 0,
      totalPaid: 0,
      hasPaidRows: false,
      hasUnpaidRows: false,
      endingPrincipal: combinedEnding,
    };

    const nextPrincipal = round2(prev.principalPaid + row.principalPaid);
    const nextInterest = round2(prev.interestPaid + row.interestPaid);
    const nextExtra = round2(prev.extraPaid + row.extraPayment);
    const nextTotal = round2(prev.totalPaid + row.totalPaid);

    byYear.set(year, {
      year,
      principalPaid: nextPrincipal,
      interestPaid: nextInterest,
      extraPaid: nextExtra,
      totalPaid: nextTotal,
      hasPaidRows: prev.hasPaidRows || row.status === 'paid',
      hasUnpaidRows: prev.hasUnpaidRows || row.status !== 'paid',
      endingPrincipal: combinedEnding,
    });

    totalLifetimePrincipal = round2(totalLifetimePrincipal + row.principalPaid);
    totalLifetimeInterest = round2(totalLifetimeInterest + row.interestPaid);

    // Track first scheduled installment where regular principal overtakes interest
    if (
      crossoverInstallment === null &&
      row.kind === 'scheduled' &&
      row.totalPaid > 0 &&
      row.principalPaid >= row.interestPaid
    ) {
      crossoverInstallment = {
        installmentNumber: row.installmentNumber,
        effectiveDate: row.effectiveDate,
        principalPaid: row.principalPaid,
        interestPaid: row.interestPaid,
      };
    }
  }

  const yearlyPoints: YearlyAmortizationPoint[] = Array.from(byYear.values())
    .sort((a, b) => a.year - b.year)
    .map((agg) => {
      const piTotal = round2(agg.principalPaid + agg.interestPaid);
      const principalSharePercent =
        piTotal > 0 ? round2((agg.principalPaid / piTotal) * 100) : 0;
      const interestSharePercent =
        piTotal > 0 ? round2(Math.max(0, 100 - principalSharePercent)) : 0;
      const beYear = agg.year + 543;
      return {
        year: agg.year,
        beYear,
        label: formatDisplayShortYearLabel(agg.year, locale),
        principalPaid: agg.principalPaid,
        interestPaid: agg.interestPaid,
        extraPaid: agg.extraPaid,
        totalPaid: agg.totalPaid,
        principalSharePercent,
        interestSharePercent,
        endingPrincipal: agg.endingPrincipal,
        hasPaidRows: agg.hasPaidRows,
        isActualOnly: agg.hasPaidRows && !agg.hasUnpaidRows,
        isPrincipalAhead: agg.principalPaid >= agg.interestPaid && piTotal > 0,
      };
    });

  const crossoverYear = yearlyPoints.find((pt) => pt.isPrincipalAhead) ?? null;
  const alreadyPrincipalAheadFromStart =
    yearlyPoints.length > 0 && Boolean(yearlyPoints[0].isPrincipalAhead);

  const lifetimeTotal = round2(totalLifetimePrincipal + totalLifetimeInterest);
  const lifetimePrincipalPercent =
    lifetimeTotal > 0 ? round2((totalLifetimePrincipal / lifetimeTotal) * 100) : 0;
  const lifetimeInterestPercent =
    lifetimeTotal > 0 ? round2(Math.max(0, 100 - lifetimePrincipalPercent)) : 0;

  return {
    yearlyPoints,
    crossoverYear,
    crossoverInstallment,
    alreadyPrincipalAheadFromStart,
    totalLifetimePrincipal,
    totalLifetimeInterest,
    lifetimePrincipalPercent,
    lifetimeInterestPercent,
  };
}

/**
 * Simulates a single- or multi-account payoff plan with arbitrary recurring and
 * one-time lump-sum rules, tracking per-year tax-deductible interest (capped at
 * ฿100,000/yr) and future monthly cashflows for apples-to-apples Payoff vs Invest modeling.
 */
export function simulateFlexiblePayoffPlan(
  state: CondoLoanState,
  params: FlexiblePayoffParams,
  todayIso?: string,
  locale: Locale = 'th'
): FlexiblePayoffRunResult {
  void todayIso;
  const allDescriptors = getAllLoanAccounts(state, locale);
  const selectedIds =
    Array.isArray(params.accountIds) && params.accountIds.length > 0
      ? new Set(params.accountIds)
      : null;
  const descriptors = selectedIds
    ? allDescriptors.filter((acc) => selectedIds.has(acc.id))
    : allDescriptors;

  if (descriptors.length === 0) {
    return {
      totalInterest: 0,
      futureInterest: 0,
      totalMonths: 0,
      remainingMonthsFromNow: 0,
      payoffDate: state.config.startDate,
      isAmortizationWarning: false,
      balanceAtMilestone: 0,
      totalFutureExtraApplied: 0,
      payoffOrder: [],
      yearlyDeductibleInterest: {},
      yearlyNonDeductibleInterest: {},
      futureMonthlyCashflows: [],
      balanceByMonth: [0],
      dateByMonth: [state.config.startDate],
    };
  }

  const strategy = params.strategy;
  const extraMonthly = Math.max(0, Number(params.extraMonthly) || 0);
  const rolloverEnabled = strategy !== 'none' && Boolean(params.rolloverFreedPayment);
  const lumpSumRules = (params.lumpSumRules ?? []).filter(
    (rule) => rule && Number.isFinite(Number(rule.amount)) && Number(rule.amount) > 0
  );
  const usedOneTimeRuleIndices = new Set<number>();

  const cursors = descriptors.map((account) => {
    const basis: DayCountBasis = account.config.dayCountBasis === 'actual' ? 'actual' : '365';
    const sortedAdHocs = [...account.adHocPayments]
      .filter((a) => a && a.amount > 0)
      .sort((a, b) => {
        if (a.paidDate !== b.paidDate) return a.paidDate < b.paidDate ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
    const firstDue = getInstallmentDueDate(
      account.config.startDate,
      account.config.dueDay,
      1,
      account.config.firstDueDate
    );
    return {
      account,
      basis,
      principal: Math.max(0, Number(account.config.initialLoanAmount) || 0),
      unpaidInterest: 0,
      lastDate: account.config.startDate,
      cumulativeInterest: 0,
      installmentNumber: 1,
      adhocs: sortedAdHocs,
      adhocIdx: 0,
      firstDue,
      paidOff: false,
      paidOffStep: -1,
      payoffDate: account.config.startDate,
      payoffMonthIndex: 0,
      hadUnpaidInstallment: false,
      virtualInstallment: 1,
    };
  });

  const earliestStartDate = cursors.reduce(
    (min, c) => (c.account.config.startDate < min ? c.account.config.startDate : min),
    cursors[0].account.config.startDate
  );
  const earliestFirstDue = cursors.reduce(
    (min, c) => (c.firstDue < min ? c.firstDue : min),
    cursors[0].firstDue
  );
  const firstDueParts = getIsoParts(earliestFirstDue);
  const originDay = getIsoParts(earliestStartDate).day;

  const totalInitial = round2(cursors.reduce((sum, c) => sum + c.principal, 0));
  const balanceByMonth: number[] = [totalInitial];
  const dateByMonth: string[] = [earliestStartDate];
  const yearlyDeductibleRaw = new Map<number, number>();
  const yearlyNonDeductibleRaw = new Map<number, number>();
  const futureMonthlyCashflows: FutureMonthlyCashflowPoint[] = [];
  let futureInterest = 0;
  let totalFutureExtraApplied = 0;

  const recordYearInterest = (taxDeductible: boolean, dateIso: string, amount: number) => {
    if (amount <= 0) return;
    const yr = getIsoParts(dateIso).year;
    if (!Number.isFinite(yr) || yr < 1900) return;
    const map = taxDeductible ? yearlyDeductibleRaw : yearlyNonDeductibleRaw;
    map.set(yr, round2((map.get(yr) ?? 0) + amount));
  };

  const applyPaymentToCursor = (
    c: (typeof cursors)[number],
    effectiveDate: string,
    amount: number,
    actualInterestOverride: number | null | undefined,
    stepIndex: number
  ): { maxDue: number; totalPaid: number; interestPaid: number } => {
    const periodDate = effectiveDate < c.lastDate ? c.lastDate : effectiveDate;
    const { interest } = calculatePeriodInterest(
      c.principal,
      c.lastDate,
      periodDate,
      c.account.config.startDate,
      c.account.config.rateSchedule,
      c.basis
    );
    const hasOverride =
      actualInterestOverride !== undefined &&
      actualInterestOverride !== null &&
      Number.isFinite(actualInterestOverride) &&
      actualInterestOverride >= 0;
    const interestDue = hasOverride
      ? round2(actualInterestOverride!)
      : round2(c.unpaidInterest + interest);
    const maxDue = round2(c.principal + interestDue);
    const totalPaid = round2(Math.min(Math.max(0, amount), maxDue));
    const interestPaid = round2(Math.min(totalPaid, interestDue));
    c.unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, totalPaid - interestPaid));
    c.principal = round2(Math.max(0, c.principal - principalPaid));
    c.cumulativeInterest = round2(c.cumulativeInterest + interestPaid);
    c.lastDate = periodDate;
    recordYearInterest(c.account.taxDeductible, periodDate, interestPaid);

    if (c.principal <= EPSILON_PRINCIPAL && !c.paidOff) {
      c.paidOff = true;
      c.paidOffStep = stepIndex;
      c.payoffDate = periodDate;
      c.payoffMonthIndex = stepIndex;
    }
    return { maxDue, totalPaid, interestPaid };
  };

  let lastStepDate = earliestStartDate;

  for (let m = 1; m <= MAX_SIMULATION_MONTHS; m += 1) {
    const { year, month, ym } = addMonthsToYm(firstDueParts.year, firstDueParts.month, m - 1);
    let hasUnpaidInMonth = false;
    let freedThisMonth = 0;
    let rolloverPool = 0;
    let latestEventDateInMonth = '';
    let stepScheduledPaid = 0;
    let stepExtraApplied = 0;
    let stepInterestPaid = 0;

    // 1. Run all scheduled & ad-hoc payments whose effective month <= ym
    for (const c of cursors) {
      if (c.paidOff && c.hadUnpaidInstallment && c.paidOffStep < m) {
        if (rolloverEnabled) {
          rolloverPool = round2(
            rolloverPool +
              getScheduledPaymentForInstallment(c.account.config, c.virtualInstallment)
          );
        }
        c.virtualInstallment += 1;
        continue;
      }

      while (
        c.principal > EPSILON_PRINCIPAL &&
        c.installmentNumber <= MAX_SIMULATION_MONTHS
      ) {
        const dueDate = getInstallmentDueDate(
          c.account.config.startDate,
          c.account.config.dueDay,
          c.installmentNumber,
          c.account.config.firstDueDate
        );
        const override = c.account.scheduledPayments[c.installmentNumber];
        const isPaid = Boolean(override?.isPaid);
        const schedEffDate = isPaid ? override.paidDate : dueDate;

        if (schedEffDate.slice(0, 7) > ym) {
          while (
            c.principal > EPSILON_PRINCIPAL &&
            c.adhocIdx < c.adhocs.length &&
            c.adhocs[c.adhocIdx].paidDate.slice(0, 7) <= ym
          ) {
            const adhoc = c.adhocs[c.adhocIdx];
            c.adhocIdx += 1;
            applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
            if (adhoc.paidDate > latestEventDateInMonth) {
              latestEventDateInMonth = adhoc.paidDate;
            }
          }
          break;
        }

        while (
          c.principal > EPSILON_PRINCIPAL &&
          c.adhocIdx < c.adhocs.length &&
          c.adhocs[c.adhocIdx].paidDate < schedEffDate
        ) {
          const adhoc = c.adhocs[c.adhocIdx];
          c.adhocIdx += 1;
          applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
          if (adhoc.paidDate > latestEventDateInMonth) {
            latestEventDateInMonth = adhoc.paidDate;
          }
        }

        if (c.principal <= EPSILON_PRINCIPAL) {
          break;
        }

        const scheduledBase = getScheduledPaymentForInstallment(
          c.account.config,
          c.installmentNumber
        );

        if (isPaid) {
          applyPaymentToCursor(
            c,
            schedEffDate,
            Number(override.totalPaid) || 0,
            override.actualInterestPaid,
            m
          );
        } else {
          hasUnpaidInMonth = true;
          c.hadUnpaidInstallment = true;
          const res = applyPaymentToCursor(c, schedEffDate, scheduledBase, null, m);
          stepScheduledPaid = round2(stepScheduledPaid + res.totalPaid);
          stepInterestPaid = round2(stepInterestPaid + res.interestPaid);
          futureInterest = round2(futureInterest + res.interestPaid);
          if (res.maxDue < scheduledBase) {
            freedThisMonth = round2(freedThisMonth + (scheduledBase - res.maxDue));
          }
        }

        if (schedEffDate > latestEventDateInMonth) {
          latestEventDateInMonth = schedEffDate;
        }

        while (
          c.principal > EPSILON_PRINCIPAL &&
          c.adhocIdx < c.adhocs.length &&
          c.adhocs[c.adhocIdx].paidDate <= schedEffDate
        ) {
          const adhoc = c.adhocs[c.adhocIdx];
          c.adhocIdx += 1;
          applyPaymentToCursor(c, adhoc.paidDate, adhoc.amount, adhoc.actualInterestPaid, m);
          if (adhoc.paidDate > latestEventDateInMonth) {
            latestEventDateInMonth = adhoc.paidDate;
          }
        }

        c.installmentNumber += 1;
        c.virtualInstallment = c.installmentNumber;
      }
    }

    // 2. Allocate monthly extra + matching lump-sum rules + freed rollover
    if (strategy !== 'none' && hasUnpaidInMonth) {
      let lumpSum = 0;
      for (let rIdx = 0; rIdx < lumpSumRules.length; rIdx += 1) {
        const rule = lumpSumRules[rIdx];
        const rawMonth = Math.round(Number(rule.month));
        const hasValidMonth = Number.isFinite(rawMonth) && rawMonth >= 1 && rawMonth <= 12;
        if (rule.oneTimeOnly) {
          if (usedOneTimeRuleIndices.has(rIdx)) continue;
          if (!hasValidMonth || month === rawMonth) {
            lumpSum = round2(lumpSum + Number(rule.amount));
            usedOneTimeRuleIndices.add(rIdx);
          }
        } else if (hasValidMonth && month === rawMonth) {
          lumpSum = round2(lumpSum + Number(rule.amount));
        }
      }

      let extraPool = round2(
        extraMonthly + lumpSum + (rolloverEnabled ? rolloverPool + freedThisMonth : 0)
      );

      while (extraPool > 0.01) {
        const candidates = cursors.filter(
          (c) =>
            c.principal > EPSILON_PRINCIPAL &&
            c.account.config.startDate.slice(0, 7) <= ym &&
            c.hadUnpaidInstallment
        );
        if (candidates.length === 0) break;

        candidates.sort((a, b) => {
          const rateA = getAnnualRateAtDate(
            a.lastDate,
            a.account.config.startDate,
            a.account.config.rateSchedule
          );
          const rateB = getAnnualRateAtDate(
            b.lastDate,
            b.account.config.startDate,
            b.account.config.rateSchedule
          );

          if (strategy === 'avalanche') {
            if (Math.abs(rateB - rateA) > 0.0001) return rateB - rateA;
            if (Math.abs(a.principal - b.principal) > 0.01) return a.principal - b.principal;
            return a.account.category === 'main' ? 1 : -1;
          }
          if (strategy === 'snowball') {
            if (Math.abs(a.principal - b.principal) > 0.01) return a.principal - b.principal;
            return rateB - rateA;
          }
          // strategy === 'main_first'
          const aMain = a.account.id === MAIN_LOAN_ACCOUNT_ID ? 0 : 1;
          const bMain = b.account.id === MAIN_LOAN_ACCOUNT_ID ? 0 : 1;
          if (aMain !== bMain) return aMain - bMain;
          if (Math.abs(rateB - rateA) > 0.0001) return rateB - rateA;
          return a.principal - b.principal;
        });

        const target = candidates[0];
        const maxPay = round2(target.principal + target.unpaidInterest);
        const applied = round2(Math.min(extraPool, maxPay));
        const intPay = round2(Math.min(applied, target.unpaidInterest));
        target.unpaidInterest = round2(Math.max(0, target.unpaidInterest - intPay));
        const prinPay = round2(Math.max(0, applied - intPay));
        target.principal = round2(Math.max(0, target.principal - prinPay));
        target.cumulativeInterest = round2(target.cumulativeInterest + intPay);
        recordYearInterest(target.account.taxDeductible, target.lastDate, intPay);
        stepInterestPaid = round2(stepInterestPaid + intPay);
        futureInterest = round2(futureInterest + intPay);
        stepExtraApplied = round2(stepExtraApplied + applied);
        totalFutureExtraApplied = round2(totalFutureExtraApplied + applied);
        extraPool = round2(extraPool - applied);

        if (target.principal <= EPSILON_PRINCIPAL && !target.paidOff) {
          target.paidOff = true;
          target.paidOffStep = m;
          target.payoffDate = target.lastDate;
          target.payoffMonthIndex = m;
        }
      }
    }

    const totalRemaining = round2(cursors.reduce((sum, c) => sum + c.principal, 0));
    const stepDate =
      latestEventDateInMonth || addMonthsClamped(year, month, originDay, 0);
    lastStepDate = stepDate;
    balanceByMonth.push(totalRemaining);
    dateByMonth.push(stepDate);

    if (hasUnpaidInMonth) {
      futureMonthlyCashflows.push({
        monthOffset: futureMonthlyCashflows.length + 1,
        ym,
        scheduledPaid: stepScheduledPaid,
        extraApplied: stepExtraApplied,
        totalPaid: round2(stepScheduledPaid + stepExtraApplied),
        interestPaid: stepInterestPaid,
        remainingPrincipal: totalRemaining,
      });
    }

    const allDone = cursors.every(
      (c) => c.principal <= EPSILON_PRINCIPAL && c.account.config.startDate.slice(0, 7) <= ym
    );
    if (allDone) break;
  }

  const totalInterest = round2(
    cursors.reduce((sum, c) => sum + c.cumulativeInterest, 0)
  );
  const isAmortizationWarning = cursors.some((c) => c.principal > EPSILON_PRINCIPAL);
  const payoffDate = cursors.reduce(
    (max, c) => (c.payoffDate > max ? c.payoffDate : max),
    lastStepDate
  );

  // Align milestone balance to the main loan's refinance milestone date
  const milestoneMonths = Math.max(1, Math.round(state.config.refinanceMilestoneMonths || 36));
  const { year: msY, month: msM, day: msD } = getIsoParts(state.config.startDate);
  const milestoneYm = addMonthsClamped(msY, msM, msD, milestoneMonths).slice(0, 7);
  let balanceAtMilestone = 0;
  for (let i = 0; i < dateByMonth.length; i += 1) {
    const dYm = dateByMonth[i].slice(0, 7);
    if (dYm <= milestoneYm) {
      balanceAtMilestone = balanceByMonth[i];
    } else {
      break;
    }
  }
  if (dateByMonth.length > 0 && dateByMonth[dateByMonth.length - 1].slice(0, 7) < milestoneYm) {
    balanceAtMilestone = balanceByMonth[balanceByMonth.length - 1];
  }

  const yearlyDeductibleInterest: Record<number, number> = {};
  for (const [yr, rawInt] of yearlyDeductibleRaw.entries()) {
    yearlyDeductibleInterest[yr] = round2(Math.min(TAX_DEDUCTION_CAP_THB, rawInt));
  }
  const yearlyNonDeductibleInterest: Record<number, number> = {};
  for (const [yr, rawInt] of yearlyNonDeductibleRaw.entries()) {
    yearlyNonDeductibleInterest[yr] = round2(rawInt);
  }

  const payoffOrder: StrategyAccountPayoff[] = cursors
    .map((c) => ({
      accountId: c.account.id,
      accountName: c.account.name,
      category: c.account.category,
      payoffDate: c.paidOff ? c.payoffDate : lastStepDate,
      payoffMonthIndex: c.paidOff ? c.payoffMonthIndex : balanceByMonth.length - 1,
      totalInterest: c.cumulativeInterest,
    }))
    .sort((a, b) => {
      if (a.payoffMonthIndex !== b.payoffMonthIndex) {
        return a.payoffMonthIndex - b.payoffMonthIndex;
      }
      return a.payoffDate < b.payoffDate ? -1 : a.payoffDate > b.payoffDate ? 1 : 0;
    });

  return {
    totalInterest,
    futureInterest,
    totalMonths: Math.max(0, balanceByMonth.length - 1),
    remainingMonthsFromNow: futureMonthlyCashflows.length,
    payoffDate,
    isAmortizationWarning,
    balanceAtMilestone: round2(balanceAtMilestone),
    totalFutureExtraApplied,
    payoffOrder,
    yearlyDeductibleInterest,
    yearlyNonDeductibleInterest,
    futureMonthlyCashflows,
    balanceByMonth,
    dateByMonth,
  };
}


