import { trLocale, type Locale } from '../i18n/types.ts';
import { evaluateHousingBenefit } from './benefit.ts';
import { getBangkokTodayIso, getIsoParts } from './dates.ts';
import {
  calculatePortfolioProjection,
  round2,
  simulateFlexiblePayoffPlan,
  TAX_DEDUCTION_CAP_THB,
} from './engine.ts';
import type {
  BonusIncomeEntry,
  CashflowCapacitySummary,
  CondoLoanState,
  ExtraIncomeEntry,
  ExtraIncomeFrequency,
  FinancialProfile,
  FlexiblePayoffRunResult,
  LoanAccountCategory,
  PayoffAdvisorAnalysis,
  PayoffGoalPriority,
  PayoffPlanId,
  PayoffScenarioSummary,
  PayoffStrategyId,
  PayoffVsInvestChartPoint,
  PayoffVsInvestComparison,
  PayoffVsInvestPathId,
  PayoffVsInvestPathResult,
  ScheduledLumpSumRule,
  TaxOptimizationSummary,
} from './types.ts';

export const THAI_TAX_BRACKETS = [0, 5, 10, 15, 20, 25, 30, 35] as const;

const VALID_GOAL_PRIORITIES = new Set<PayoffGoalPriority>([
  'balanced',
  'fastest_payoff',
  'cashflow_first',
  'wealth_max',
]);

const VALID_EXTRA_INCOME_FREQUENCIES = new Set<ExtraIncomeFrequency>([
  'monthly',
  'annual',
  'one_time',
]);

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function snapThaiTaxBracket(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  let closest: number = THAI_TAX_BRACKETS[0];
  let bestDiff = Math.abs(rate - closest);
  for (const bracket of THAI_TAX_BRACKETS) {
    const diff = Math.abs(rate - bracket);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = bracket;
    }
  }
  return closest;
}

export function createDefaultFinancialProfile(): FinancialProfile {
  return {
    monthlySalary: 0,
    monthlyFixedExpenses: 0,
    currentEmergencyFund: 0,
    targetEmergencyMonths: 6,
    maxDsrPercent: 45,
    annualBonuses: [],
    otherIncomes: [],
    marginalTaxRatePercent: 10,
    expectedInvestmentReturnPercent: 6,
    goalPriority: 'balanced',
    maxBonusAllocationPercent: 60,
    includeHousingBenefitInCashflow: true,
  };
}

export function normalizeFinancialProfile(raw: unknown): FinancialProfile | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;

  const monthlySalary = round2(clampNum(Number(obj.monthlySalary ?? 0), 0, 100_000_000));
  const monthlyFixedExpenses = round2(
    clampNum(Number(obj.monthlyFixedExpenses ?? 0), 0, 100_000_000)
  );
  const currentEmergencyFund = round2(
    clampNum(Number(obj.currentEmergencyFund ?? 0), 0, 1_000_000_000)
  );
  const targetEmergencyMonths = Math.round(
    clampNum(Number(obj.targetEmergencyMonths ?? 6), 1, 24)
  );
  const maxDsrPercent = round2(clampNum(Number(obj.maxDsrPercent ?? 45), 10, 80));

  const annualBonuses: BonusIncomeEntry[] = [];
  if (Array.isArray(obj.annualBonuses)) {
    for (let i = 0; i < obj.annualBonuses.length && annualBonuses.length < 12; i += 1) {
      const item = obj.annualBonuses[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      const amount = round2(clampNum(Number(item.amount ?? 0), 0, 100_000_000));
      const month = Math.round(clampNum(Number(item.month ?? 12), 1, 12));
      const label =
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 80)
          : `โบนัสรอบที่ ${annualBonuses.length + 1}`;
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `bonus-${i + 1}`;
      annualBonuses.push({ id, label, amount, month });
    }
  }

  const otherIncomes: ExtraIncomeEntry[] = [];
  if (Array.isArray(obj.otherIncomes)) {
    for (let i = 0; i < obj.otherIncomes.length && otherIncomes.length < 20; i += 1) {
      const item = obj.otherIncomes[i] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;
      const amount = round2(clampNum(Number(item.amount ?? 0), 0, 100_000_000));
      const rawFreq = String(item.frequency ?? 'monthly') as ExtraIncomeFrequency;
      const frequency: ExtraIncomeFrequency = VALID_EXTRA_INCOME_FREQUENCIES.has(rawFreq)
        ? rawFreq
        : 'monthly';
      const month =
        frequency === 'monthly'
          ? null
          : Math.round(clampNum(Number(item.month ?? 12), 1, 12));
      const label =
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 80)
          : `รายได้พิเศษ ${otherIncomes.length + 1}`;
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `income-${i + 1}`;
      otherIncomes.push({
        id,
        label,
        amount,
        frequency,
        ...(month !== null ? { month } : { month: null }),
      });
    }
  }

  const rawTax = Number(obj.marginalTaxRatePercent);
  const marginalTaxRatePercent = isFiniteNum(rawTax) ? snapThaiTaxBracket(rawTax) : 10;

  const expectedInvestmentReturnPercent = round2(
    clampNum(Number(obj.expectedInvestmentReturnPercent ?? 6), 0, 25)
  );

  const rawGoal = String(obj.goalPriority ?? 'balanced') as PayoffGoalPriority;
  const goalPriority: PayoffGoalPriority = VALID_GOAL_PRIORITIES.has(rawGoal)
    ? rawGoal
    : 'balanced';

  const maxBonusAllocationPercent = round2(
    clampNum(Number(obj.maxBonusAllocationPercent ?? 60), 0, 100)
  );

  const includeHousingBenefitInCashflow =
    obj.includeHousingBenefitInCashflow !== false;

  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim().slice(0, 64)
      : undefined;

  return {
    monthlySalary,
    monthlyFixedExpenses,
    currentEmergencyFund,
    targetEmergencyMonths,
    maxDsrPercent,
    annualBonuses,
    otherIncomes,
    marginalTaxRatePercent,
    expectedInvestmentReturnPercent,
    goalPriority,
    maxBonusAllocationPercent,
    includeHousingBenefitInCashflow,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

/**
 * Standard Thai Personal Income Tax marginal bracket estimator (40(1) defaults):
 * - Standard expense deduction: min(100,000, 50% of gross income)
 * - Personal allowance: 60,000
 * - Estimated social security: min(9,000, 5% of gross income)
 * - Mortgage interest deduction: min(100,000, annualDeductibleInterest)
 */
export function estimateThaiMarginalTaxRate(
  annualGrossIncome: number,
  annualDeductibleInterest: number
): number {
  const gross = Math.max(0, Number(annualGrossIncome) || 0);
  if (gross <= 0) return 0;

  const expenseDeduction = Math.min(100_000, gross * 0.5);
  const personalAllowance = 60_000;
  const ssoDeduction = Math.min(9_000, gross * 0.05);
  const mortgageDeduction = Math.min(
    TAX_DEDUCTION_CAP_THB,
    Math.max(0, Number(annualDeductibleInterest) || 0)
  );
  const netTaxable = Math.max(
    0,
    gross - expenseDeduction - personalAllowance - ssoDeduction - mortgageDeduction
  );

  if (netTaxable <= 150_000) return 0;
  if (netTaxable <= 300_000) return 5;
  if (netTaxable <= 500_000) return 10;
  if (netTaxable <= 750_000) return 15;
  if (netTaxable <= 1_000_000) return 20;
  if (netTaxable <= 2_000_000) return 25;
  if (netTaxable <= 5_000_000) return 30;
  return 35;
}

export function calculateFutureTaxRefund(
  yearlyDeductibleInterest: Record<number, number>,
  marginalTaxRatePercent: number,
  startYear: number
): number {
  const rate = clampNum(marginalTaxRatePercent, 0, 35) / 100;
  if (rate <= 0) return 0;
  let total = 0;
  for (const [yrStr, interest] of Object.entries(yearlyDeductibleInterest)) {
    const yr = Number(yrStr);
    if (!Number.isFinite(yr) || yr < startYear) continue;
    const capped = Math.min(TAX_DEDUCTION_CAP_THB, Math.max(0, Number(interest) || 0));
    total = round2(total + capped * rate);
  }
  return round2(total);
}

function roundPlanAmount(amount: number, safeMax: number): number {
  const clamped = Math.max(0, Math.min(safeMax, amount));
  if (clamped <= 0) return 0;
  const rounded =
    clamped < 5_000
      ? Math.floor(clamped / 100) * 100
      : Math.floor(clamped / 500) * 500;
  return Math.max(0, Math.min(safeMax, rounded));
}

function mergeLumpSumRules(rules: ScheduledLumpSumRule[]): ScheduledLumpSumRule[] {
  const grouped = new Map<string, ScheduledLumpSumRule>();
  for (const rule of rules) {
    const amt = round2(Math.max(0, Number(rule.amount) || 0));
    if (amt <= 0) continue;
    const month = Math.min(12, Math.max(1, Math.round(rule.month || 12)));
    const oneTimeOnly = Boolean(rule.oneTimeOnly);
    const key = `${month}:${oneTimeOnly ? 'once' : 'annual'}`;
    const prev = grouped.get(key);
    if (prev) {
      prev.amount = round2(prev.amount + amt);
    } else {
      grouped.set(key, { month, amount: amt, ...(oneTimeOnly ? { oneTimeOnly: true } : {}) });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => {
    if (a.month !== b.month) return a.month - b.month;
    return Number(Boolean(a.oneTimeOnly)) - Number(Boolean(b.oneTimeOnly));
  });
}

function buildIntendedExtrasSeries(
  futureYms: string[],
  extraMonthly: number,
  lumpSumRules: ScheduledLumpSumRule[]
): number[] {
  const usedOneTime = new Set<number>();
  return futureYms.map((ym) => {
    const month = Number(ym.slice(5, 7)) || 12;
    let lump = 0;
    for (let rIdx = 0; rIdx < lumpSumRules.length; rIdx += 1) {
      const rule = lumpSumRules[rIdx];
      if (rule.amount <= 0) continue;
      if (rule.oneTimeOnly) {
        if (usedOneTime.has(rIdx)) continue;
        if (rule.month === month) {
          lump += rule.amount;
          usedOneTime.add(rIdx);
        }
      } else if (rule.month === month) {
        lump += rule.amount;
      }
    }
    return round2(Math.max(0, extraMonthly) + lump);
  });
}

interface WealthSimOutput {
  payoff100Portfolio: number;
  hybrid5050Portfolio: number;
  invest100Portfolio: number;
  payoff100NetWealth: number;
  hybrid5050NetWealth: number;
  invest100NetWealth: number;
  chartSeries: PayoffVsInvestChartPoint[];
}

function evaluatePayoffVsInvestComparison(input: {
  planId: PayoffPlanId;
  state: CondoLoanState;
  todayIso: string;
  currentRun: FlexiblePayoffRunResult;
  planRun: FlexiblePayoffRunResult;
  extraMonthly: number;
  lumpSumRules: ScheduledLumpSumRule[];
  strategy: PayoffStrategyId;
  marginalTaxRatePercent: number;
  expectedInvestmentReturnPercent: number;
  locale?: Locale;
}): PayoffVsInvestComparison {
  const {
    planId,
    state,
    todayIso,
    currentRun,
    planRun,
    extraMonthly,
    lumpSumRules,
    strategy,
    marginalTaxRatePercent,
    expectedInvestmentReturnPercent,
    locale = 'th',
  } = input;

  const startYear = getIsoParts(todayIso).year;
  const horizonMonths = currentRun.futureMonthlyCashflows.length;

  const hybridRun = simulateFlexiblePayoffPlan(
    state,
    {
      extraMonthly: round2(extraMonthly * 0.5),
      lumpSumRules: lumpSumRules.map((r) => ({ ...r, amount: round2(r.amount * 0.5) })),
      strategy,
      rolloverFreedPayment: true,
    },
    todayIso,
    locale
  );

  const taxRefundCurrent = calculateFutureTaxRefund(
    currentRun.yearlyDeductibleInterest,
    marginalTaxRatePercent,
    startYear
  );
  const taxRefundPlan = calculateFutureTaxRefund(
    planRun.yearlyDeductibleInterest,
    marginalTaxRatePercent,
    startYear
  );
  const taxRefundHybrid = calculateFutureTaxRefund(
    hybridRun.yearlyDeductibleInterest,
    marginalTaxRatePercent,
    startYear
  );

  if (horizonMonths === 0) {
    const emptyPath = (
      id: PayoffVsInvestPathId,
      label: string,
      run: FlexiblePayoffRunResult,
      refund: number
    ): PayoffVsInvestPathResult => ({
      id,
      label,
      endingInvestmentPortfolio: 0,
      totalFutureInterestPaid: run.futureInterest,
      totalFutureTaxRefund: refund,
      payoffDate: run.payoffDate,
      remainingMonthsToPayoff: 0,
      netWealthAtHorizon: refund,
    });
    return {
      planId,
      horizonMonths: 0,
      expectedInvestmentReturnPercent,
      breakEvenInvestmentReturnPercent: 0,
      payoff100: emptyPath(
        'payoff_100',
        trLocale(locale, 'โปะหนี้ 100%', '100% Payoff', '100% 提前还款'),
        planRun,
        taxRefundPlan
      ),
      hybrid5050: emptyPath(
        'hybrid_50_50',
        trLocale(locale, 'ผสม 50 / 50', '50/50 Hybrid', '50/50 均衡分配'),
        hybridRun,
        taxRefundHybrid
      ),
      invest100: emptyPath(
        'invest_100',
        trLocale(locale, 'ลงทุน 100%', '100% Invest', '100% 投资'),
        currentRun,
        taxRefundCurrent
      ),
      wealthWinner: 'payoff_100',
      netAdvantagePayoffVsInvest: 0,
      chartSeries: [],
    };
  }

  const currentFlows = currentRun.futureMonthlyCashflows;
  const planFlows = planRun.futureMonthlyCashflows;
  const hybridFlows = hybridRun.futureMonthlyCashflows;
  const futureYms = currentFlows.map((f) => f.ym);
  const intendedExtras = buildIntendedExtrasSeries(futureYms, extraMonthly, lumpSumRules);
  const taxRate = clampNum(marginalTaxRatePercent, 0, 35) / 100;

  const yearlyRefundForRun = (run: FlexiblePayoffRunResult, yr: number): number => {
    const capped = Math.min(TAX_DEDUCTION_CAP_THB, Math.max(0, run.yearlyDeductibleInterest[yr] ?? 0));
    return round2(capped * taxRate);
  };

  // Years prior to first future flow (but >= startYear) are identical across paths; seed them cleanly
  const firstFutureYear = Number(futureYms[0].slice(0, 4));
  const seedRefund = (run: FlexiblePayoffRunResult) => {
    let sum = 0;
    for (let yr = startYear; yr < firstFutureYear; yr += 1) {
      sum = round2(sum + yearlyRefundForRun(run, yr));
    }
    return sum;
  };

  const simulateWealthForReturn = (
    annualPct: number,
    collectSeries: boolean
  ): WealthSimOutput => {
    const rMonth = annualPct <= 0 ? 0 : Math.pow(1 + annualPct / 100, 1 / 12) - 1;
    let pPayoff = 0;
    let pHybrid = 0;
    let pInvest = 0;
    let refPayoff = seedRefund(planRun);
    let refHybrid = seedRefund(hybridRun);
    let refInvest = seedRefund(currentRun);
    const creditedYears = new Set<number>();

    const chartSeries: PayoffVsInvestChartPoint[] = [];
    if (collectSeries) {
      const startDebt = currentFlows[0].remainingPrincipal + (currentFlows[0].totalPaid - currentFlows[0].interestPaid);
      const initWealth = -Math.round(Math.max(0, startDebt));
      chartSeries.push({
        yearOffset: 0,
        year: firstFutureYear,
        label: trLocale(locale, 'เริ่ม', 'Start', '开始'),
        payoff100NetWealth: initWealth,
        hybrid5050NetWealth: initWealth,
        invest100NetWealth: initWealth,
      });
    }

    for (let i = 0; i < horizonMonths; i += 1) {
      const cFlow = currentFlows[i];
      const pFlow = i < planFlows.length ? planFlows[i] : null;
      const hFlow = i < hybridFlows.length ? hybridFlows[i] : null;

      const totalBudget = cFlow.scheduledPaid + intendedExtras[i];
      const payoffPaid = pFlow ? pFlow.totalPaid : 0;
      const hybridPaid = hFlow ? hFlow.totalPaid : 0;
      const investPaid = cFlow.totalPaid;

      pPayoff = pPayoff * (1 + rMonth) + Math.max(0, totalBudget - payoffPaid);
      pHybrid = pHybrid * (1 + rMonth) + Math.max(0, totalBudget - hybridPaid);
      pInvest = pInvest * (1 + rMonth) + Math.max(0, totalBudget - investPaid);

      const yr = Number(cFlow.ym.slice(0, 4));
      const nextYr = i < horizonMonths - 1 ? Number(currentFlows[i + 1].ym.slice(0, 4)) : -1;
      const isYearBoundary = nextYr !== yr;
      if (isYearBoundary && yr >= startYear && !creditedYears.has(yr)) {
        creditedYears.add(yr);
        refPayoff += yearlyRefundForRun(planRun, yr);
        refHybrid += yearlyRefundForRun(hybridRun, yr);
        refInvest += yearlyRefundForRun(currentRun, yr);
      }

      if (collectSeries && ((i + 1) % 12 === 0 || i === horizonMonths - 1)) {
        const yearOffset = Math.ceil((i + 1) / 12);
        const payoffDebt = pFlow ? pFlow.remainingPrincipal : 0;
        const hybridDebt = hFlow ? hFlow.remainingPrincipal : 0;
        const investDebt = cFlow.remainingPrincipal;
        const lastPt = chartSeries[chartSeries.length - 1];
        if (!lastPt || lastPt.yearOffset !== yearOffset || i === horizonMonths - 1) {
          chartSeries.push({
            yearOffset: Math.round(((i + 1) / 12) * 10) / 10,
            year: yr,
            label: trLocale(locale, `ปีที่ ${yearOffset}`, `Year ${yearOffset}`, `第${yearOffset}年`),
            payoff100NetWealth: Math.round(pPayoff + refPayoff - payoffDebt),
            hybrid5050NetWealth: Math.round(pHybrid + refHybrid - hybridDebt),
            invest100NetWealth: Math.round(pInvest + refInvest - investDebt),
          });
        }
      }
    }

    // Ensure any residual years beyond horizon are accounted for (rare edge case)
    const payoff100Portfolio = round2(pPayoff);
    const hybrid5050Portfolio = round2(pHybrid);
    const invest100Portfolio = round2(pInvest);
    const payoff100NetWealth = round2(payoff100Portfolio + taxRefundPlan);
    const hybrid5050NetWealth = round2(hybrid5050Portfolio + taxRefundHybrid);
    const invest100NetWealth = round2(invest100Portfolio + taxRefundCurrent);

    return {
      payoff100Portfolio,
      hybrid5050Portfolio,
      invest100Portfolio,
      payoff100NetWealth,
      hybrid5050NetWealth,
      invest100NetWealth,
      chartSeries,
    };
  };

  const expectedOut = simulateWealthForReturn(expectedInvestmentReturnPercent, true);

  // Binary search break-even investment return in [0, 25]
  let breakEvenInvestmentReturnPercent = 0;
  const hasExtraBudget = intendedExtras.some((v) => v > 0.01);
  if (hasExtraBudget) {
    const atZero = simulateWealthForReturn(0, false);
    const diffAtZero = atZero.payoff100NetWealth - atZero.invest100NetWealth;
    const atMax = simulateWealthForReturn(25, false);
    const diffAtMax = atMax.payoff100NetWealth - atMax.invest100NetWealth;

    if (diffAtZero <= 0) {
      breakEvenInvestmentReturnPercent = 0;
    } else if (diffAtMax >= 0) {
      breakEvenInvestmentReturnPercent = 25;
    } else {
      let lo = 0;
      let hi = 25;
      for (let iter = 0; iter < 24; iter += 1) {
        const mid = (lo + hi) / 2;
        const midOut = simulateWealthForReturn(mid, false);
        const diff = midOut.payoff100NetWealth - midOut.invest100NetWealth;
        if (diff > 0) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      breakEvenInvestmentReturnPercent = round2((lo + hi) / 2);
    }
  }

  const payoff100: PayoffVsInvestPathResult = {
    id: 'payoff_100',
    label: trLocale(locale, 'โปะหนี้ 100%', '100% Payoff', '100% 提前还款'),
    endingInvestmentPortfolio: expectedOut.payoff100Portfolio,
    totalFutureInterestPaid: planRun.futureInterest,
    totalFutureTaxRefund: taxRefundPlan,
    payoffDate: planRun.payoffDate,
    remainingMonthsToPayoff: planRun.remainingMonthsFromNow,
    netWealthAtHorizon: expectedOut.payoff100NetWealth,
  };
  const hybrid5050: PayoffVsInvestPathResult = {
    id: 'hybrid_50_50',
    label: trLocale(locale, 'ผสม 50 / 50', '50/50 Hybrid', '50/50 均衡分配'),
    endingInvestmentPortfolio: expectedOut.hybrid5050Portfolio,
    totalFutureInterestPaid: hybridRun.futureInterest,
    totalFutureTaxRefund: taxRefundHybrid,
    payoffDate: hybridRun.payoffDate,
    remainingMonthsToPayoff: hybridRun.remainingMonthsFromNow,
    netWealthAtHorizon: expectedOut.hybrid5050NetWealth,
  };
  const invest100: PayoffVsInvestPathResult = {
    id: 'invest_100',
    label: trLocale(locale, 'ลงทุน 100%', '100% Invest', '100% 投资'),
    endingInvestmentPortfolio: expectedOut.invest100Portfolio,
    totalFutureInterestPaid: currentRun.futureInterest,
    totalFutureTaxRefund: taxRefundCurrent,
    payoffDate: currentRun.payoffDate,
    remainingMonthsToPayoff: currentRun.remainingMonthsFromNow,
    netWealthAtHorizon: expectedOut.invest100NetWealth,
  };

  const rankedPaths = [payoff100, hybrid5050, invest100].sort(
    (a, b) => b.netWealthAtHorizon - a.netWealthAtHorizon
  );
  const netAdvantagePayoffVsInvest = round2(
    payoff100.netWealthAtHorizon - invest100.netWealthAtHorizon
  );
  const wealthWinner: PayoffVsInvestPathId =
    Math.abs(netAdvantagePayoffVsInvest) < 100 ? 'payoff_100' : rankedPaths[0].id;

  return {
    planId,
    horizonMonths,
    expectedInvestmentReturnPercent,
    breakEvenInvestmentReturnPercent,
    payoff100,
    hybrid5050,
    invest100,
    wealthWinner,
    netAdvantagePayoffVsInvest,
    chartSeries: expectedOut.chartSeries,
  };
}

function getNextRateStepUp(
  rateSchedule: CondoLoanState['config']['rateSchedule'],
  paidCount: number
): { fromMonth: number; annualRate: number; label: string } | null {
  const sorted = [...rateSchedule].sort((a, b) => a.fromMonth - b.fromMonth);
  const next = sorted.find((tier) => tier.fromMonth > Math.max(1, paidCount));
  if (!next) return null;
  return {
    fromMonth: next.fromMonth,
    annualRate: next.annualRate,
    label: next.label,
  };
}

/**
 * Pure deterministic CondoLoan Payoff Advisor engine.
 * Combines cashflow capacity, BAAC housing benefit, Thai ฿100,000 mortgage tax deduction,
 * multi-account Avalanche ordering, and apples-to-apples Payoff vs Invest analysis.
 */
export function evaluatePayoffAdvisor(
  state: CondoLoanState,
  rawProfile: FinancialProfile,
  todayIso?: string,
  locale: Locale = 'th'
): PayoffAdvisorAnalysis {
  const today = todayIso ?? getBangkokTodayIso();
  const startYear = getIsoParts(today).year;
  const profile = normalizeFinancialProfile(rawProfile) ?? createDefaultFinancialProfile();

  const portfolio = calculatePortfolioProjection(state, today, locale);
  const benefitEval = evaluateHousingBenefit({
    state,
    rows: portfolio.rows,
    summary: portfolio.summary,
    selectedAccountId: 'all',
    todayIso: today,
    locale,
  });

  const activeEntries = portfolio.accounts.filter(
    (entry) => entry.projection.summary.remainingPrincipal > 0.01
  );
  const isAlreadyPaidOff = activeEntries.length === 0;

  const accountsSnapshot: PayoffAdvisorAnalysis['accountsSnapshot'] =
    portfolio.accounts.map((entry) => ({
      id: entry.account.id,
      name: entry.account.name,
      category: entry.account.category as LoanAccountCategory,
      remainingPrincipal: entry.projection.summary.remainingPrincipal,
      currentAnnualRate: entry.projection.summary.currentAnnualRate,
      scheduledPayment: entry.account.config.scheduledPayment,
      taxDeductible: entry.account.taxDeductible,
      nextRateStepUp: getNextRateStepUp(
        entry.account.config.rateSchedule,
        entry.projection.summary.paidInstallmentsCount
      ),
    }));

  // Cashflow & income breakdown
  const monthlySalary = round2(Math.max(0, profile.monthlySalary));
  const monthlyRecurringOtherIncome = round2(
    profile.otherIncomes
      .filter((item) => item.frequency === 'monthly' && item.amount > 0)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const totalMonthlyIncome = round2(monthlySalary + monthlyRecurringOtherIncome);

  const annualBonusTotal = round2(
    profile.annualBonuses
      .filter((item) => item.amount > 0)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const annualOtherLumpSumTotal = round2(
    profile.otherIncomes
      .filter((item) => item.frequency === 'annual' && item.amount > 0)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const oneTimeExtraIncomeTotal = round2(
    profile.otherIncomes
      .filter((item) => item.frequency === 'one_time' && item.amount > 0)
      .reduce((sum, item) => sum + item.amount, 0)
  );
  const totalAnnualIncome = round2(
    totalMonthlyIncome * 12 + annualBonusTotal + annualOtherLumpSumTotal + oneTimeExtraIncomeTotal
  );

  // Active scheduled monthly payment + BAAC housing benefit integration
  const totalScheduledMonthlyPayment = round2(
    activeEntries.reduce((sum, entry) => sum + entry.account.config.scheduledPayment, 0)
  );
  const hasActiveMainLoan = activeEntries.some((e) => e.account.category === 'main');
  const rawHousingBenefit =
    profile.includeHousingBenefitInCashflow &&
    benefitEval.summary.enabled &&
    hasActiveMainLoan
      ? benefitEval.summary.currentMonthlyRate
      : 0;
  const housingBenefitMonthly = round2(
    Math.min(rawHousingBenefit, totalScheduledMonthlyPayment)
  );
  const netMonthlyLoanOutOfPocket = round2(
    Math.max(0, totalScheduledMonthlyPayment - housingBenefitMonthly)
  );

  const monthlyFixedExpenses = round2(Math.max(0, profile.monthlyFixedExpenses));
  const monthlyEssentialOutflow = round2(
    netMonthlyLoanOutOfPocket + monthlyFixedExpenses
  );
  const monthlyFreeCashflow = round2(
    totalMonthlyIncome - monthlyEssentialOutflow
  );
  const currentDsrPercent =
    totalMonthlyIncome > 0
      ? round2((netMonthlyLoanOutOfPocket / totalMonthlyIncome) * 100)
      : 0;

  const dsrCeilingBaht =
    totalMonthlyIncome > 0
      ? Math.max(0, totalMonthlyIncome * (profile.maxDsrPercent / 100) - netMonthlyLoanOutOfPocket)
      : 0;
  const safeMaxMonthlyExtra =
    totalMonthlyIncome > 0 && monthlyFreeCashflow > 0 && !isAlreadyPaidOff
      ? round2(Math.max(0, Math.min(monthlyFreeCashflow, dsrCeilingBaht)))
      : 0;

  // Emergency fund analysis
  const emergencyBasis = Math.max(monthlyEssentialOutflow, netMonthlyLoanOutOfPocket);
  const requiredEmergencyFund = round2(
    emergencyBasis * Math.max(1, profile.targetEmergencyMonths)
  );
  const currentEmergencyFund = round2(Math.max(0, profile.currentEmergencyFund));
  const emergencyFundGap = round2(Math.max(0, requiredEmergencyFund - currentEmergencyFund));
  const emergencyFundMonthsCovered =
    emergencyBasis > 0 ? round2(currentEmergencyFund / emergencyBasis) : 0;
  const monthsToFillEmergencyFund =
    emergencyFundGap <= 0
      ? 0
      : monthlyFreeCashflow > 0
        ? Math.ceil(emergencyFundGap / monthlyFreeCashflow)
        : null;

  // Baseline flexible run (no extra)
  const currentRun = simulateFlexiblePayoffPlan(
    state,
    {
      extraMonthly: 0,
      lumpSumRules: [],
      strategy: 'none',
      rolloverFreedPayment: false,
    },
    today,
    locale
  );

  // Tax optimization summary
  const currentYearProjectedDeductibleInterest = round2(
    Math.min(
      TAX_DEDUCTION_CAP_THB,
      currentRun.yearlyDeductibleInterest[startYear] ??
        portfolio.summary.currentYearTaxSummary.taxDeductibleInterest
    )
  );
  const estimatedMarginalTaxRatePercent = estimateThaiMarginalTaxRate(
    totalAnnualIncome,
    currentYearProjectedDeductibleInterest
  );
  const marginalTaxRatePercent = snapThaiTaxBracket(profile.marginalTaxRatePercent);
  const currentYearTaxRefund = round2(
    currentYearProjectedDeductibleInterest * (marginalTaxRatePercent / 100)
  );
  const remainingTaxCapThisYear = round2(
    Math.max(0, TAX_DEDUCTION_CAP_THB - currentYearProjectedDeductibleInterest)
  );

  const totalRemainingPrincipal = activeEntries.reduce(
    (sum, e) => sum + e.projection.summary.remainingPrincipal,
    0
  );
  const weightedNominalRatePercent =
    totalRemainingPrincipal > 0
      ? round2(
          activeEntries.reduce(
            (sum, e) =>
              sum +
              e.projection.summary.remainingPrincipal *
                e.projection.summary.currentAnnualRate,
            0
          ) / totalRemainingPrincipal
        )
      : 0;

  const nonDeductibleEntries = activeEntries.filter((e) => !e.account.taxDeductible);
  const nonDeductibleRemainingPrincipal = round2(
    nonDeductibleEntries.reduce((sum, e) => sum + e.projection.summary.remainingPrincipal, 0)
  );
  const highestNonDeductibleRatePercent =
    nonDeductibleEntries.length > 0
      ? round2(
          Math.max(
            ...nonDeductibleEntries.map((e) => e.projection.summary.currentAnnualRate)
          )
        )
      : null;

  // Effective after-tax weighted mortgage rate accounts for the ฿100,000/yr cap & non-deductible sub-loans
  const deductiblePrincipalRatio =
    totalRemainingPrincipal > 0
      ? Math.max(0, totalRemainingPrincipal - nonDeductibleRemainingPrincipal) /
        totalRemainingPrincipal
      : 0;
  const effectiveAfterTaxRatePercent = (() => {
    if (totalRemainingPrincipal <= 0) return 0;
    const annualDeductibleInt =
      activeEntries
        .filter((e) => e.account.taxDeductible)
        .reduce(
          (sum, e) =>
            sum +
            e.projection.summary.remainingPrincipal *
              (e.projection.summary.currentAnnualRate / 100),
          0
        );
    const totalAnnualInt =
      activeEntries.reduce(
        (sum, e) =>
          sum +
          e.projection.summary.remainingPrincipal *
            (e.projection.summary.currentAnnualRate / 100),
        0
      );
    if (totalAnnualInt <= 0) return 0;
    const effectiveShield =
      Math.min(TAX_DEDUCTION_CAP_THB, annualDeductibleInt) * (marginalTaxRatePercent / 100);
    // Keep ratio safe even for edge-case large loans hitting the cap
    const weightedAfterTax =
      ((totalAnnualInt - effectiveShield) / totalRemainingPrincipal) * 100;
    void deductiblePrincipalRatio;
    return round2(Math.max(0, weightedAfterTax));
  })();

  const cashflow: CashflowCapacitySummary = {
    monthlySalary,
    monthlyRecurringOtherIncome,
    totalMonthlyIncome,
    annualBonusTotal,
    annualOtherLumpSumTotal,
    oneTimeExtraIncomeTotal,
    totalAnnualIncome,
    totalScheduledMonthlyPayment,
    housingBenefitMonthly,
    netMonthlyLoanOutOfPocket,
    monthlyFixedExpenses,
    monthlyEssentialOutflow,
    monthlyFreeCashflow,
    currentDsrPercent,
    safeMaxMonthlyExtra,
    requiredEmergencyFund,
    currentEmergencyFund,
    emergencyFundGap,
    emergencyFundMonthsCovered,
    monthsToFillEmergencyFund,
    estimatedMarginalTaxRatePercent,
  };

  const tax: TaxOptimizationSummary = {
    marginalTaxRatePercent,
    currentYearProjectedDeductibleInterest,
    currentYearTaxRefund,
    taxCapThb: TAX_DEDUCTION_CAP_THB,
    remainingTaxCapThisYear,
    weightedNominalRatePercent,
    effectiveAfterTaxRatePercent,
    hasNonDeductibleSubLoans: nonDeductibleEntries.length > 0,
    nonDeductibleRemainingPrincipal,
    highestNonDeductibleRatePercent,
  };

  // Identify primary bonus month (largest bonus or annual lump sum; defaults to Dec)
  const recurringLumpSources = [
    ...profile.annualBonuses
      .filter((b) => b.amount > 0)
      .map((b) => ({ month: b.month, amount: b.amount, oneTimeOnly: false })),
    ...profile.otherIncomes
      .filter((inc) => inc.frequency === 'annual' && inc.amount > 0)
      .map((inc) => ({
        month: inc.month ?? 12,
        amount: inc.amount,
        oneTimeOnly: false,
      })),
  ];
  const oneTimeLumpSources = profile.otherIncomes
    .filter((inc) => inc.frequency === 'one_time' && inc.amount > 0)
    .map((inc) => ({
      month: inc.month ?? (getIsoParts(today).month % 12) + 1,
      amount: inc.amount,
      oneTimeOnly: true,
    }));

  const primaryBonusMonth =
    recurringLumpSources.length > 0
      ? [...recurringLumpSources].sort((a, b) => b.amount - a.amount)[0].month
      : oneTimeLumpSources.length > 0
        ? [...oneTimeLumpSources].sort((a, b) => b.amount - a.amount)[0].month
        : 12;

  const hasAnyLumpSources =
    recurringLumpSources.length > 0 || oneTimeLumpSources.length > 0;

  const bonusCapRatio = clampNum(profile.maxBonusAllocationPercent, 0, 100) / 100;
  const strategy: PayoffStrategyId =
    portfolio.accounts.length > 1 ? 'avalanche' : 'main_first';

  const taxRefundCurrent = calculateFutureTaxRefund(
    currentRun.yearlyDeductibleInterest,
    marginalTaxRatePercent,
    startYear
  );

  const buildScenario = (spec: {
    id: PayoffPlanId;
    title: string;
    tagline: string;
    extraMonthlyRaw: number;
    bonusRatio: number;
    oneTimeRatio: number;
  }): PayoffScenarioSummary => {
    const extraMonthly = isAlreadyPaidOff
      ? 0
      : roundPlanAmount(spec.extraMonthlyRaw, safeMaxMonthlyExtra);
    const effectiveBonusRatio = isAlreadyPaidOff
      ? 0
      : Math.min(bonusCapRatio, Math.max(0, spec.bonusRatio));
    const effectiveOneTimeRatio = isAlreadyPaidOff
      ? 0
      : Math.min(bonusCapRatio, Math.max(0, spec.oneTimeRatio));

    const lumpRules = mergeLumpSumRules([
      ...recurringLumpSources.map((r) => ({
        month: r.month,
        amount: round2(r.amount * effectiveBonusRatio),
        oneTimeOnly: false,
      })),
      ...oneTimeLumpSources.map((r) => ({
        month: r.month,
        amount: round2(r.amount * effectiveOneTimeRatio),
        oneTimeOnly: true,
      })),
    ]);

    const annualBonusAllocated = round2(
      lumpRules
        .filter((r) => !r.oneTimeOnly)
        .reduce((sum, r) => sum + r.amount, 0)
    );
    const oneTimeAllocated = round2(
      lumpRules
        .filter((r) => r.oneTimeOnly)
        .reduce((sum, r) => sum + r.amount, 0)
    );

    const planRun = simulateFlexiblePayoffPlan(
      state,
      {
        extraMonthly,
        lumpSumRules: lumpRules,
        strategy,
        rolloverFreedPayment: true,
      },
      today,
      locale
    );

    const grossInterestSavedVsCurrent = round2(
      Math.max(0, currentRun.totalInterest - planRun.totalInterest)
    );
    const taxRefundPlan = calculateFutureTaxRefund(
      planRun.yearlyDeductibleInterest,
      marginalTaxRatePercent,
      startYear
    );
    const taxShieldLost = round2(Math.max(0, taxRefundCurrent - taxRefundPlan));
    const netInterestSavedAfterTax = round2(
      Math.max(0, grossInterestSavedVsCurrent - taxShieldLost)
    );

    const dsrAfterExtraPercent =
      totalMonthlyIncome > 0
        ? round2(((netMonthlyLoanOutOfPocket + extraMonthly) / totalMonthlyIncome) * 100)
        : 0;
    const monthlyLeftoverAfterExtra = round2(monthlyFreeCashflow - extraMonthly);

    const investComparison = evaluatePayoffVsInvestComparison({
      planId: spec.id,
      state,
      todayIso: today,
      currentRun,
      planRun,
      extraMonthly,
      lumpSumRules: lumpRules,
      strategy,
      marginalTaxRatePercent,
      expectedInvestmentReturnPercent: profile.expectedInvestmentReturnPercent,
      locale,
    });

    return {
      id: spec.id,
      title: spec.title,
      tagline: spec.tagline,
      extraMonthly,
      annualBonusAllocated,
      oneTimeAllocated,
      primaryBonusMonth,
      lumpSumRules: lumpRules,
      strategy,
      payoffDate: planRun.payoffDate,
      monthsSavedVsCurrent: Math.max(
        0,
        currentRun.remainingMonthsFromNow - planRun.remainingMonthsFromNow
      ),
      grossInterestSavedVsCurrent,
      taxRefundCurrent,
      taxRefundPlan,
      taxShieldLost,
      netInterestSavedAfterTax,
      balanceAtMilestone: planRun.balanceAtMilestone,
      dsrAfterExtraPercent,
      monthlyLeftoverAfterExtra,
      payoffOrder: planRun.payoffOrder,
      isAmortizationWarning: planRun.isAmortizationWarning,
      investComparison,
    };
  };

  // Scale conservatively when emergency fund has a gap
  const hasEmergencyGap = emergencyFundGap > 0;
  const conservativeMonthlyFactor = hasEmergencyGap ? 0.15 : 0.3;
  const balancedMonthlyFactor = hasEmergencyGap ? 0.35 : 0.6;
  const aggressiveMonthlyFactor = hasEmergencyGap ? 0.65 : 1.0;

  const scenarios: PayoffScenarioSummary[] = [
    buildScenario({
      id: 'conservative',
      title: trLocale(
        locale,
        'แผนอุ่นใจ (Conservative)',
        'Conservative Plan',
        '稳健计划（Conservative）'
      ),
      tagline: trLocale(
        locale,
        'เน้นสภาพคล่องสูง เติมเงินสำรองก่อน โปะเพิ่มแบบไม่ตึงมือ',
        'Prioritize liquidity, top up your emergency fund first, and prepay comfortably.',
        '优先保证流动性，先补足应急储备金，再轻松进行提前还款。'
      ),
      extraMonthlyRaw: safeMaxMonthlyExtra * conservativeMonthlyFactor,
      bonusRatio: hasEmergencyGap ? Math.min(0.2, bonusCapRatio) : Math.min(0.35, bonusCapRatio),
      oneTimeRatio: hasEmergencyGap ? 0 : Math.min(0.3, bonusCapRatio),
    }),
    buildScenario({
      id: 'balanced',
      title: trLocale(
        locale,
        'แผนสมดุล (Balanced)',
        'Balanced Plan',
        '均衡计划（Balanced）'
      ),
      tagline: trLocale(
        locale,
        'สมดุลระหว่างลดดอกเบี้ยบ้านเร็วกับเงินสดสำรองและเป้าหมายลงทุน',
        'Balance faster mortgage interest savings with cash reserves and investment goals.',
        '在加速节省房贷利息、应急现金储备与投资目标之间取得平衡。'
      ),
      extraMonthlyRaw: safeMaxMonthlyExtra * balancedMonthlyFactor,
      bonusRatio: Math.min(0.6, bonusCapRatio),
      oneTimeRatio: hasEmergencyGap ? Math.min(0.3, bonusCapRatio) : Math.min(0.6, bonusCapRatio),
    }),
    buildScenario({
      id: 'aggressive',
      title: trLocale(
        locale,
        'แผนเร่งปิดหนี้ (Aggressive)',
        'Aggressive Payoff Plan',
        '激进还贷计划（Aggressive）'
      ),
      tagline: trLocale(
        locale,
        'ดันยอดโปะเต็มเพดาน DSR ที่ปลอดภัย เพื่อจบหนี้และตัดดอกเบี้ยเร็วสุด',
        'Push extra payments up to your safe DSR ceiling to clear debt and cut interest fastest.',
        '在安全负债率（DSR）上限内最大化提前还款，最快还清贷款并压低总利息。'
      ),
      extraMonthlyRaw: safeMaxMonthlyExtra * aggressiveMonthlyFactor,
      bonusRatio: bonusCapRatio,
      oneTimeRatio: bonusCapRatio,
    }),
  ];

  if (hasAnyLumpSources && !isAlreadyPaidOff) {
    scenarios.push(
      buildScenario({
        id: 'bonus_only',
        title: trLocale(
          locale,
          'โปะเฉพาะโบนัส/ก้อนใหญ่',
          'Bonus / Lump-Sum Only',
          '仅用奖金/大额资金提前还款'
        ),
        tagline: trLocale(
          locale,
          'ไม่เพิ่มภาระรายเดือนเลย ใช้เงินก้อนโบนัส/รายได้พิเศษมาตัดต้นอย่างเดียว',
          'Keep monthly obligations unchanged and apply only bonuses or windfalls to principal.',
          '不增加每月固定支出，仅将奖金或额外收入用于削减本金。'
        ),
        extraMonthlyRaw: 0,
        bonusRatio: Math.min(0.8, bonusCapRatio),
        oneTimeRatio: Math.min(0.8, bonusCapRatio),
      })
    );
  }

  // Deterministic recommendation matching goal priority & financial safety
  const balancedScenario = scenarios.find((s) => s.id === 'balanced') ?? scenarios[0];
  let recommendedPlanId: PayoffPlanId = 'balanced';
  if (isAlreadyPaidOff || monthlyFreeCashflow <= 0) {
    recommendedPlanId = hasAnyLumpSources ? 'bonus_only' : 'conservative';
  } else if (profile.goalPriority === 'cashflow_first') {
    recommendedPlanId =
      hasAnyLumpSources && safeMaxMonthlyExtra < 1_000 ? 'bonus_only' : 'conservative';
  } else if (profile.goalPriority === 'fastest_payoff') {
    recommendedPlanId = emergencyFundGap > requiredEmergencyFund * 0.5 ? 'balanced' : 'aggressive';
  } else if (profile.goalPriority === 'wealth_max') {
    const breakEven = balancedScenario.investComparison.breakEvenInvestmentReturnPercent;
    if (profile.expectedInvestmentReturnPercent > breakEven + 1.0) {
      recommendedPlanId = 'conservative';
    } else if (profile.expectedInvestmentReturnPercent + 1.0 < breakEven) {
      recommendedPlanId = hasEmergencyGap ? 'balanced' : 'aggressive';
    } else {
      recommendedPlanId = 'balanced';
    }
  } else {
    recommendedPlanId =
      hasEmergencyGap && hasAnyLumpSources && safeMaxMonthlyExtra < 1_500
        ? 'bonus_only'
        : hasEmergencyGap && emergencyFundMonthsCovered < 2
          ? 'conservative'
          : 'balanced';
  }

  const recommendedScenario =
    scenarios.find((s) => s.id === recommendedPlanId) ?? scenarios[0];

  // Monthly vs Annual Lump-Sum efficiency check
  const annualizedBudget = round2(
    recommendedScenario.extraMonthly * 12 + recommendedScenario.annualBonusAllocated
  );
  let monthlyVsLumpEfficiency: PayoffAdvisorAnalysis['monthlyVsLumpEfficiency'] = null;
  if (!isAlreadyPaidOff && annualizedBudget >= 6_000) {
    const monthlySplitRun = simulateFlexiblePayoffPlan(
      state,
      {
        extraMonthly: round2(annualizedBudget / 12),
        lumpSumRules: [],
        strategy,
        rolloverFreedPayment: true,
      },
      today,
      locale
    );
    const lumpOnlyRun = simulateFlexiblePayoffPlan(
      state,
      {
        extraMonthly: 0,
        lumpSumRules: [{ month: 12, amount: annualizedBudget }],
        strategy,
        rolloverFreedPayment: true,
      },
      today,
      locale
    );
    const monthlyInterestSaved = round2(
      Math.max(0, currentRun.totalInterest - monthlySplitRun.totalInterest)
    );
    const lumpOnlyInterestSaved = round2(
      Math.max(0, currentRun.totalInterest - lumpOnlyRun.totalInterest)
    );
    monthlyVsLumpEfficiency = {
      annualizedBudget,
      monthlyInterestSaved,
      lumpOnlyInterestSaved,
      monthlyAdvantageThb: round2(monthlyInterestSaved - lumpOnlyInterestSaved),
    };
  }

  // Multi-account ordering advantage check (Avalanche vs Main-First)
  let multiAccountOrderAdvantage: PayoffAdvisorAnalysis['multiAccountOrderAdvantage'] = null;
  if (portfolio.accounts.length > 1 && !isAlreadyPaidOff) {
    const avRun = simulateFlexiblePayoffPlan(
      state,
      {
        extraMonthly: recommendedScenario.extraMonthly,
        lumpSumRules: recommendedScenario.lumpSumRules,
        strategy: 'avalanche',
        rolloverFreedPayment: true,
      },
      today,
      locale
    );
    const mainRun = simulateFlexiblePayoffPlan(
      state,
      {
        extraMonthly: recommendedScenario.extraMonthly,
        lumpSumRules: recommendedScenario.lumpSumRules,
        strategy: 'main_first',
        rolloverFreedPayment: true,
      },
      today,
      locale
    );
    const avalancheInterestSaved = round2(
      Math.max(0, currentRun.totalInterest - avRun.totalInterest)
    );
    const mainFirstInterestSaved = round2(
      Math.max(0, currentRun.totalInterest - mainRun.totalInterest)
    );
    const spreadThb = round2(avalancheInterestSaved - mainFirstInterestSaved);
    multiAccountOrderAdvantage = {
      recommendedStrategy: spreadThb >= 0 ? 'avalanche' : 'main_first',
      avalancheInterestSaved,
      mainFirstInterestSaved,
      spreadThb: Math.abs(spreadThb),
    };
  }

  return {
    todayIso: today,
    isAlreadyPaidOff,
    accountsCount: portfolio.accounts.length,
    accountsSnapshot,
    refinanceMilestoneMonths: state.config.refinanceMilestoneMonths,
    refinanceDaysRemaining: portfolio.summary.refinance.daysRemaining,
    currentPayoffDate: currentRun.payoffDate,
    currentRemainingMonths: currentRun.remainingMonthsFromNow,
    currentTotalInterest: currentRun.totalInterest,
    currentBalanceAtMilestone: currentRun.balanceAtMilestone,
    cashflow,
    tax,
    recommendedPlanId,
    scenarios,
    monthlyVsLumpEfficiency,
    multiAccountOrderAdvantage,
  };
}
