import {
  addMonthsClamped,
  daysBetween,
  formatThaiMonthYear,
  getBangkokTodayIso,
  getInstallmentDueDate,
  getIsoParts,
} from './dates.ts';
import type {
  AdHocPayment,
  ChartPoint,
  CondoLoanState,
  InterestRateTier,
  LoanConfig,
  LoanProjectionResult,
  LoanProjectionSummary,
  RefinanceMilestone,
  ScheduleRow,
  SimulationChartPoint,
  SimulationParams,
  SimulationResult,
} from './types.ts';

export const MAX_SIMULATION_MONTHS = 720;
const EPSILON_PRINCIPAL = 0.005;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

interface NormalizedTier {
  label: string;
  fromMonth: number;
  toMonth: number | null;
  annualRate: number;
  startIso: string;
  endIso: string | null;
}

function normalizeRateTiers(
  startDate: string,
  rateSchedule: InterestRateTier[]
): NormalizedTier[] {
  const fallback: InterestRateTier[] = [
    {
      id: 'default-tier',
      label: 'อัตราดอกเบี้ยปกติ',
      fromMonth: 1,
      toMonth: null,
      annualRate: 5.0,
    },
  ];
  const source = rateSchedule.length > 0 ? rateSchedule : fallback;
  const sorted = [...source].sort((a, b) => a.fromMonth - b.fromMonth);
  const { year, month, day } = getIsoParts(startDate);

  return sorted.map((tier) => ({
    label: tier.label,
    fromMonth: Math.max(1, Math.round(tier.fromMonth)),
    toMonth: tier.toMonth === null ? null : Math.max(1, Math.round(tier.toMonth)),
    annualRate: Math.max(0, Number(tier.annualRate) || 0),
    startIso: addMonthsClamped(year, month, day, Math.max(0, Math.round(tier.fromMonth) - 1)),
    endIso:
      tier.toMonth === null
        ? null
        : addMonthsClamped(year, month, day, Math.max(1, Math.round(tier.toMonth))),
  }));
}

function getTierForDate(tiers: NormalizedTier[], dateIso: string): NormalizedTier {
  for (const tier of tiers) {
    if (dateIso >= tier.startIso && (tier.endIso === null || dateIso < tier.endIso)) {
      return tier;
    }
  }
  if (dateIso < tiers[0].startIso) return tiers[0];
  return tiers[tiers.length - 1];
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
  rateSchedule: InterestRateTier[]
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
  const boundaries = Array.from(boundarySet).sort();

  let cursor = fromDate;
  let rawInterest = 0;
  let weightedRateSum = 0;

  const segments: string[] = [...boundaries, toDate];
  for (const segEnd of segments) {
    const segDays = Math.max(0, daysBetween(cursor, segEnd));
    if (segDays > 0) {
      const rate = getTierForDate(tiers, cursor).annualRate;
      rawInterest += (remainingPrincipal * (rate / 100) * segDays) / 365;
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
  const scheduledPayment = Math.max(0, Number(config.scheduledPayment) || 0);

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
    const dueDate = getInstallmentDueDate(config.startDate, config.dueDay, month);
    const { interest } = calculatePeriodInterest(
      principal,
      lastDate,
      dueDate,
      config.startDate,
      config.rateSchedule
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
  note: string;
}

interface ActualSnapshot {
  remainingPrincipal: number;
  totalPaid: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  totalExtraPaid: number;
  paidInstallmentsCount: number;
}

function replayActualPaidOnly(state: CondoLoanState): ActualSnapshot {
  const { config, scheduledPayments, adHocPayments } = state;
  const events: ReplayEvent[] = [];

  for (const override of Object.values(scheduledPayments)) {
    if (!override || !override.isPaid) continue;
    events.push({
      kind: 'scheduled',
      effectiveDate: override.paidDate,
      installmentNumber: override.installmentNumber,
      dueDate: getInstallmentDueDate(config.startDate, config.dueDay, override.installmentNumber),
      isPaid: true,
      amount: Math.max(0, Number(override.totalPaid) || 0),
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
  let totalPaid = 0;
  let totalPrincipalPaid = 0;
  let totalInterestPaid = 0;
  let totalExtraPaid = 0;
  let paidInstallmentsCount = 0;

  for (const ev of events) {
    if (principal <= EPSILON_PRINCIPAL && ev.amount <= 0) continue;
    const periodDate = ev.effectiveDate < lastDate ? lastDate : ev.effectiveDate;
    const { interest } = calculatePeriodInterest(
      principal,
      lastDate,
      periodDate,
      config.startDate,
      config.rateSchedule
    );

    const interestDue = round2(unpaidInterest + interest);
    const maxDue = round2(principal + interestDue);
    const effectivePaid = round2(Math.min(ev.amount, maxDue));

    const interestPaid = round2(Math.min(effectivePaid, interestDue));
    unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, effectivePaid - interestPaid));
    principal = round2(Math.max(0, principal - principalPaid));

    totalPaid = round2(totalPaid + effectivePaid);
    totalPrincipalPaid = round2(totalPrincipalPaid + principalPaid);
    totalInterestPaid = round2(totalInterestPaid + interestPaid);

    if (ev.kind === 'scheduled') {
      paidInstallmentsCount += 1;
      const extra = Math.max(0, round2(effectivePaid - config.scheduledPayment));
      totalExtraPaid = round2(totalExtraPaid + extra);
    } else {
      totalExtraPaid = round2(totalExtraPaid + effectivePaid);
    }

    lastDate = periodDate;
  }

  return {
    remainingPrincipal: principal,
    totalPaid,
    totalPrincipalPaid,
    totalInterestPaid,
    totalExtraPaid,
    paidInstallmentsCount,
  };
}

interface TimelineOptions {
  extraMonthlyFuture?: number;
  annualLumpSumFuture?: number;
  annualLumpSumMonth?: number;
  todayIso: string;
}

interface TimelineRunResult {
  rows: ScheduleRow[];
  balanceByMonth: number[];
  dateByMonth: string[];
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

  const applyEvent = (ev: ReplayEvent) => {
    const periodDate = ev.effectiveDate < lastDate ? lastDate : ev.effectiveDate;
    const { interest, effectiveAnnualRate, days } = calculatePeriodInterest(
      principal,
      lastDate,
      periodDate,
      config.startDate,
      config.rateSchedule
    );

    const interestDue = round2(unpaidInterest + interest);
    const maxDue = round2(principal + interestDue);
    const totalPaid = round2(Math.min(ev.amount, maxDue));

    const interestPaid = round2(Math.min(totalPaid, interestDue));
    unpaidInterest = round2(Math.max(0, interestDue - interestPaid));
    const principalPaid = round2(Math.max(0, totalPaid - interestPaid));

    principal = round2(Math.max(0, principal - principalPaid));
    cumulativePrincipalPaid = round2(cumulativePrincipalPaid + principalPaid);
    cumulativeInterestPaid = round2(cumulativeInterestPaid + interestPaid);

    const scheduledPaymentAmount =
      ev.kind === 'scheduled' ? round2(config.scheduledPayment) : 0;
    const extraPayment =
      ev.kind === 'scheduled'
        ? Math.max(0, round2(totalPaid - config.scheduledPayment))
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
      remainingPrincipal: principal,
      cumulativePrincipalPaid,
      cumulativeInterestPaid,
      note: ev.note,
    });

    lastDate = periodDate;
  };

  while (principal > EPSILON_PRINCIPAL && installmentNumber <= MAX_SIMULATION_MONTHS) {
    const dueDate = getInstallmentDueDate(config.startDate, config.dueDay, installmentNumber);
    const override = scheduledPayments[installmentNumber];
    const isPaid = Boolean(override?.isPaid);
    const schedEffectiveDate = isPaid ? override.paidDate : dueDate;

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
      amount = round2(config.scheduledPayment + extraMonthlyFuture + lumpSum);
      if (extraMonthlyFuture > 0 && lumpSum > 0) {
        note = 'จำลองโปะรายเดือน + ก้อนใหญ่รายปี';
      } else if (lumpSum > 0) {
        note = 'จำลองโปะก้อนใหญ่รายปี';
      } else if (extraMonthlyFuture > 0) {
        note = 'จำลองโปะรายเดือน';
      }
    }

    applyEvent({
      kind: 'scheduled',
      effectiveDate: schedEffectiveDate,
      installmentNumber,
      dueDate,
      isPaid,
      amount,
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
        note: adhoc.note ?? '',
      });
    }

    balanceByMonth.push(principal);
    dateByMonth.push(schedEffectiveDate);
    installmentNumber += 1;
  }

  return {
    rows,
    balanceByMonth,
    dateByMonth,
    totalMonths: Math.max(0, balanceByMonth.length - 1),
    totalInterest: cumulativeInterestPaid,
    payoffDate: lastDate,
    isAmortizationWarning: principal > EPSILON_PRINCIPAL,
  };
}

function buildComparisonCharts(
  config: LoanConfig,
  baseline: NormalScheduleResult,
  actual: TimelineRunResult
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
      label: monthIndex === 0 ? 'เริ่มต้น' : `งวด ${monthIndex}`,
      yearLabel: monthIndex === 0 ? 'เริ่มกู้' : formatThaiMonthYear(date),
      date,
      normalBalance: Math.round(normalBal),
      actualBalance: Math.round(actualBal),
    };
  };

  // First 36 months (or full term if shorter)
  const promoLimit = Math.min(36, Math.max(maxMonths, 1));
  const chartFirst36Months: ChartPoint[] = [];
  for (let m = 0; m <= promoLimit; m += 1) {
    chartFirst36Months.push(makePoint(m));
  }

  // Full term sampled cleanly so the chart stays sharp (~35-60 points)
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
  todayIso?: string
): LoanProjectionResult {
  const today = todayIso ?? getBangkokTodayIso();
  const { config } = state;

  const baseline = calculateNormalSchedule(config);
  const actualSnapshot = replayActualPaidOnly(state);
  const timeline = runCombinedTimeline(state, { todayIso: today });
  const { chartFullTerm, chartFirst36Months } = buildComparisonCharts(
    config,
    baseline,
    timeline
  );

  const initialLoanAmount = Math.max(0, round2(config.initialLoanAmount));
  const payoffProgressPercent =
    initialLoanAmount > 0
      ? Math.min(100, Math.max(0, round2((actualSnapshot.totalPrincipalPaid / initialLoanAmount) * 100)))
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

  const summary: LoanProjectionSummary = {
    initialLoanAmount,
    remainingPrincipal: actualSnapshot.remainingPrincipal,
    totalPaid: actualSnapshot.totalPaid,
    totalPrincipalPaid: actualSnapshot.totalPrincipalPaid,
    totalInterestPaid: actualSnapshot.totalInterestPaid,
    totalExtraPaid: actualSnapshot.totalExtraPaid,
    payoffProgressPercent,
    paidInstallmentsCount: actualSnapshot.paidInstallmentsCount,
    remainingInstallmentsCount,
    projectedPayoffDate: timeline.payoffDate,
    baselinePayoffDate: baseline.payoffDate,
    baselineTotalInterest: baseline.totalInterest,
    actualProjectedTotalInterest: timeline.totalInterest,
    estimatedInterestSaved,
    monthsSaved,
    currentAnnualRate,
    nextDueRow,
    overdueCount,
    refinance,
    isAmortizationWarning: baseline.isAmortizationWarning || timeline.isAmortizationWarning,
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
  todayIso?: string
): SimulationResult {
  const today = todayIso ?? getBangkokTodayIso();
  const baseline = calculateNormalSchedule(state.config);
  const current = runCombinedTimeline(state, { todayIso: today });
  const simulated = runCombinedTimeline(state, {
    todayIso: today,
    extraMonthlyFuture: Math.max(0, Number(params.extraMonthly) || 0),
    annualLumpSumFuture: Math.max(0, Number(params.annualLumpSum) || 0),
    annualLumpSumMonth: params.annualLumpSumMonth,
  });

  const maxMonths = Math.max(
    baseline.totalMonths,
    current.totalMonths,
    simulated.totalMonths
  );
  const step = maxMonths > 180 ? 12 : 6;
  const indices = new Set<number>([0, maxMonths]);
  indices.add(baseline.totalMonths);
  indices.add(current.totalMonths);
  indices.add(simulated.totalMonths);
  for (let m = step; m < maxMonths; m += step) {
    indices.add(m);
  }

  const chartSeries: SimulationChartPoint[] = Array.from(indices)
    .sort((a, b) => a - b)
    .map((m) => ({
      monthIndex: m,
      label: m === 0 ? 'เริ่มกู้' : `ปี ${Math.round((m / 12) * 10) / 10}`,
      normalBalance: Math.round(
        m < baseline.balanceByMonth.length ? baseline.balanceByMonth[m] : 0
      ),
      currentBalance: Math.round(
        m < current.balanceByMonth.length ? current.balanceByMonth[m] : 0
      ),
      simulatedBalance: Math.round(
        m < simulated.balanceByMonth.length ? simulated.balanceByMonth[m] : 0
      ),
    }));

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
    isAmortizationWarning: simulated.isAmortizationWarning,
    chartSeries,
  };
}
