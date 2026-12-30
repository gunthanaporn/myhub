import { trLocale, type Locale } from '../i18n/types.ts';
import { evaluateHousingBenefit } from './benefit.ts';
import {
  formatDisplayYearLabel,
  getBangkokTodayIso,
  getFullMonths,
  getIsoParts,
} from './dates.ts';
import {
  calculatePortfolioProjection,
  round2,
  TAX_DEDUCTION_CAP_THB,
} from './engine.ts';
import { escapeCsvCell } from './storage.ts';
import type {
  AnnualLoanReportData,
  AnnualReportAccountRow,
  AnnualReportMonthlyRow,
  CondoLoanState,
  ExpenseCategory,
  HousingBenefitEvaluationResult,
  PortfolioProjectionResult,
} from './types.ts';

export interface BuildAnnualReportParams {
  state: CondoLoanState;
  year: number;
  includeProjected?: boolean;
  portfolio?: PortfolioProjectionResult;
  benefitEvaluation?: HousingBenefitEvaluationResult;
  todayIso?: string;
  locale?: Locale;
}

export function getAvailableReportYears(
  state: CondoLoanState,
  portfolio: PortfolioProjectionResult,
  todayIso?: string
): number[] {
  const todayYear = getIsoParts(todayIso ?? getBangkokTodayIso()).year;
  const set = new Set<number>([todayYear]);

  for (const row of portfolio.rows) {
    const y = getIsoParts(row.effectiveDate).year;
    if (Number.isFinite(y) && y >= 1900 && (row.status === 'paid' || y <= todayYear + 1)) {
      set.add(y);
    }
  }
  for (const exp of state.expenses) {
    const y = getIsoParts(exp.date).year;
    if (Number.isFinite(y) && y >= 1900) set.add(y);
  }
  return Array.from(set).sort((a, b) => b - a);
}

/**
 * Builds a complete, print-ready Annual Loan Report for a given calendar year (CE).
 * Includes opening/closing principal, tax-deductible mortgage interest vs ฿100,000 cap,
 * BAAC housing benefit & net out-of-pocket cashflow, condo expenses, per-account totals, and Jan–Dec ledger.
 */
export function buildAnnualLoanReport({
  state,
  year,
  includeProjected = false,
  portfolio: providedPortfolio,
  benefitEvaluation: providedBenefit,
  todayIso,
  locale = 'th',
}: BuildAnnualReportParams): AnnualLoanReportData {
  const today = todayIso ?? getBangkokTodayIso();
  const portfolio = providedPortfolio ?? calculatePortfolioProjection(state, today, locale);
  const benefitEval =
    providedBenefit ??
    evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'all',
      referenceMonthlyInstallment:
        portfolio.summary.totalScheduledMonthlyPayment || state.config.scheduledPayment,
      todayIso: today,
      locale,
    });

  const availableYears = getAvailableReportYears(state, portfolio, today);
  const yearPrefix = `${year}-`;
  const monthNames = getFullMonths(locale);

  // Calculate opening principal as of start of `year` across all accounts
  const openingByAccount = new Map<string, number>();
  const closingByAccount = new Map<string, number>();

  for (const { account, projection } of portfolio.accounts) {
    const startYear = getIsoParts(account.config.startDate).year;
    let opening = startYear <= year ? account.config.initialLoanAmount : 0;
    for (const r of projection.rows) {
      const rYear = getIsoParts(r.effectiveDate).year;
      if (rYear < year && (includeProjected || r.status === 'paid')) {
        opening = r.remainingPrincipal;
      }
    }
    openingByAccount.set(account.id, round2(opening));
    closingByAccount.set(account.id, round2(opening));
  }

  // Monthly buckets 1..12
  const monthlyRows: AnnualReportMonthlyRow[] = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    return {
      month: m,
      yearMonth: `${year}-${String(m).padStart(2, '0')}`,
      monthLabel: monthNames[idx],
      paidCount: 0,
      projectedCount: 0,
      scheduledPaid: 0,
      extraPaid: 0,
      totalPaid: 0,
      principalPaid: 0,
      interestPaid: 0,
      benefitAmount: 0,
      netOutOfPocket: 0,
      endingPrincipal: null,
    };
  });

  // Per-account accumulators
  const accountAggMap = new Map<string, AnnualReportAccountRow>();
  for (const { account } of portfolio.accounts) {
    accountAggMap.set(account.id, {
      accountId: account.id,
      accountName: account.name,
      category: account.category,
      taxDeductible: account.taxDeductible,
      paymentsCount: 0,
      totalPaid: 0,
      principalPaid: 0,
      interestPaid: 0,
      extraPaid: 0,
      endingPrincipal: openingByAccount.get(account.id) ?? 0,
    });
  }

  let totalLoanPaid = 0;
  let totalPrincipalPaid = 0;
  let totalInterestPaid = 0;
  let totalExtraPaid = 0;
  let paymentsCount = 0;
  let paidPaymentsCount = 0;
  let projectedPaymentsCount = 0;
  let rawTaxDeductibleInterest = 0;
  let nonTaxDeductibleInterest = 0;
  let totalHousingBenefit = 0;
  let benefitClaimedMonths = 0;
  let benefitSkippedMonths = 0;

  const accountTaxMap = new Map<string, boolean>(
    portfolio.accounts.map(({ account }) => [account.id, account.taxDeductible])
  );

  // Running balance tracker across accounts during `year`
  const runningBalanceByAccount = new Map<string, number>(openingByAccount);

  for (const row of portfolio.rows) {
    if (!row.effectiveDate.startsWith(yearPrefix)) continue;
    if (!includeProjected && row.status !== 'paid') continue;

    const monthNum = getIsoParts(row.effectiveDate).month;
    const mBucket = monthlyRows[monthNum - 1];
    const rowBenefit = benefitEval.rowBenefitMap[row.id];
    const benefitAmt = rowBenefit?.benefitAmount ?? 0;
    const netOop = round2(Math.max(0, row.totalPaid - benefitAmt));

    paymentsCount += 1;
    if (row.status === 'paid') {
      paidPaymentsCount += 1;
      if (mBucket) mBucket.paidCount += 1;
    } else {
      projectedPaymentsCount += 1;
      if (mBucket) mBucket.projectedCount += 1;
    }

    totalLoanPaid = round2(totalLoanPaid + row.totalPaid);
    totalPrincipalPaid = round2(totalPrincipalPaid + row.principalPaid);
    totalInterestPaid = round2(totalInterestPaid + row.interestPaid);
    totalExtraPaid = round2(totalExtraPaid + row.extraPayment);

    if (accountTaxMap.get(row.accountId)) {
      rawTaxDeductibleInterest = round2(rawTaxDeductibleInterest + row.interestPaid);
    } else {
      nonTaxDeductibleInterest = round2(nonTaxDeductibleInterest + row.interestPaid);
    }

    if (rowBenefit?.isBenefitSlot) {
      if (benefitAmt > 0) {
        totalHousingBenefit = round2(totalHousingBenefit + benefitAmt);
        benefitClaimedMonths += 1;
      } else {
        benefitSkippedMonths += 1;
      }
    }

    runningBalanceByAccount.set(row.accountId, row.remainingPrincipal);
    closingByAccount.set(row.accountId, row.remainingPrincipal);

    let combinedEnding = 0;
    for (const bal of runningBalanceByAccount.values()) {
      combinedEnding = round2(combinedEnding + bal);
    }

    if (mBucket) {
      const schedPortion = round2(Math.max(0, row.totalPaid - row.extraPayment));
      mBucket.scheduledPaid = round2(mBucket.scheduledPaid + schedPortion);
      mBucket.extraPaid = round2(mBucket.extraPaid + row.extraPayment);
      mBucket.totalPaid = round2(mBucket.totalPaid + row.totalPaid);
      mBucket.principalPaid = round2(mBucket.principalPaid + row.principalPaid);
      mBucket.interestPaid = round2(mBucket.interestPaid + row.interestPaid);
      mBucket.benefitAmount = round2(mBucket.benefitAmount + benefitAmt);
      mBucket.netOutOfPocket = round2(mBucket.netOutOfPocket + netOop);
      mBucket.endingPrincipal = combinedEnding;
    }

    const accRow = accountAggMap.get(row.accountId);
    if (accRow) {
      accRow.paymentsCount += 1;
      accRow.totalPaid = round2(accRow.totalPaid + row.totalPaid);
      accRow.principalPaid = round2(accRow.principalPaid + row.principalPaid);
      accRow.interestPaid = round2(accRow.interestPaid + row.interestPaid);
      accRow.extraPaid = round2(accRow.extraPaid + row.extraPayment);
      accRow.endingPrincipal = row.remainingPrincipal;
    }
  }

  let openingPrincipal = 0;
  for (const val of openingByAccount.values()) {
    openingPrincipal = round2(openingPrincipal + val);
  }
  let closingPrincipal = 0;
  for (const val of closingByAccount.values()) {
    closingPrincipal = round2(closingPrincipal + val);
  }
  const netPrincipalReduced = round2(Math.max(0, openingPrincipal - closingPrincipal));

  const taxDeductibleInterest = round2(
    Math.min(rawTaxDeductibleInterest, TAX_DEDUCTION_CAP_THB)
  );
  const remainingTaxAllowance = round2(
    Math.max(0, TAX_DEDUCTION_CAP_THB - taxDeductibleInterest)
  );
  const netLoanOutOfPocket = round2(Math.max(0, totalLoanPaid - totalHousingBenefit));

  // Expenses in year
  const expensesList = state.expenses
    .filter((exp) => exp.date.startsWith(yearPrefix))
    .sort((a, b) => a.date.localeCompare(b.date));
  const expensesByCategory: Record<ExpenseCategory, number> = {
    common_fee: 0,
    fire_insurance: 0,
    renovation: 0,
    other: 0,
  };
  let totalExpenses = 0;
  for (const exp of expensesList) {
    expensesByCategory[exp.category] = round2(
      (expensesByCategory[exp.category] ?? 0) + exp.amount
    );
    totalExpenses = round2(totalExpenses + exp.amount);
  }

  const grossTotalOwnershipCost = round2(totalLoanPaid + totalExpenses);
  const netTotalOwnershipCost = round2(netLoanOutOfPocket + totalExpenses);

  const loanEventsInYear = (state.loanEvents ?? []).filter((ev) =>
    ev.effectiveDate.startsWith(yearPrefix)
  );
  const documentsInYearCount = (state.documents ?? []).filter((doc) =>
    doc.documentDate.startsWith(yearPrefix)
  ).length;

  return {
    year,
    beYear: year + 543,
    includeProjected,
    availableYears,
    condoName: state.config.condoName,
    generatedDateIso: today,
    openingPrincipal,
    closingPrincipal,
    netPrincipalReduced,
    totalLoanPaid,
    totalPrincipalPaid,
    totalInterestPaid,
    totalExtraPaid,
    paymentsCount,
    paidPaymentsCount,
    projectedPaymentsCount,
    taxDeductibleInterest,
    nonTaxDeductibleInterest,
    remainingTaxAllowance,
    taxCapThb: TAX_DEDUCTION_CAP_THB,
    housingBenefitEnabled: benefitEval.summary.enabled,
    totalHousingBenefit,
    benefitClaimedMonths,
    benefitSkippedMonths,
    netLoanOutOfPocket,
    totalExpenses,
    expensesByCategory,
    expensesList,
    grossTotalOwnershipCost,
    netTotalOwnershipCost,
    monthlyRows,
    accountRows: Array.from(accountAggMap.values()),
    loanEventsInYear,
    documentsInYearCount,
  };
}

export function exportAnnualReportToCsv(
  report: AnnualLoanReportData,
  locale: Locale = 'th'
): string {
  const yearDisplay = locale === 'th' ? report.beYear : report.year;
  const headers = [
    trLocale(locale, 'เดือน', 'Month', '月份'),
    trLocale(locale, 'ยอดชำระปกติ (บาท)', 'Regular Payment (THB)', '常规月供（泰铢）'),
    trLocale(locale, 'ยอดโปะเพิ่ม (บาท)', 'Extra Payment (THB)', '提前还款（泰铢）'),
    trLocale(locale, 'รวมจ่ายจริง (บาท)', 'Total Paid (THB)', '实付总额（泰铢）'),
    trLocale(locale, 'ตัดเงินต้น (บาท)', 'Principal Paid (THB)', '本金偿还（泰铢）'),
    trLocale(locale, 'ตัดดอกเบี้ย (บาท)', 'Interest Paid (THB)', '利息支出（泰铢）'),
    trLocale(locale, 'สวัสดิการ ธ.ก.ส. (บาท)', 'BAAC Benefit (THB)', 'BAAC 补贴（泰铢）'),
    trLocale(locale, 'จ่ายเองสุทธิ (บาท)', 'Net Out-of-Pocket (THB)', '实际自付（泰铢）'),
    trLocale(locale, 'เงินต้นคงเหลือปลายเดือน (บาท)', 'Ending Principal (THB)', '月末剩余本金（泰铢）'),
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const m of report.monthlyRows) {
    const monthCell =
      locale === 'zh'
        ? `${report.year}年${m.month}月`
        : `${m.monthLabel} ${yearDisplay}`;
    lines.push(
      [
        monthCell,
        m.scheduledPaid.toFixed(2),
        m.extraPaid.toFixed(2),
        m.totalPaid.toFixed(2),
        m.principalPaid.toFixed(2),
        m.interestPaid.toFixed(2),
        m.benefitAmount.toFixed(2),
        m.netOutOfPocket.toFixed(2),
        m.endingPrincipal !== null ? m.endingPrincipal.toFixed(2) : '-',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push(
    [
      trLocale(
        locale,
        `รวมทั้งปี ${formatDisplayYearLabel(report.year, 'th')}`,
        `Annual Total ${report.year}`,
        `${report.year}年全年合计`
      ),
      round2(report.totalLoanPaid - report.totalExtraPaid).toFixed(2),
      report.totalExtraPaid.toFixed(2),
      report.totalLoanPaid.toFixed(2),
      report.totalPrincipalPaid.toFixed(2),
      report.totalInterestPaid.toFixed(2),
      report.totalHousingBenefit.toFixed(2),
      report.netLoanOutOfPocket.toFixed(2),
      report.closingPrincipal.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return `\uFEFF${lines.join('\r\n')}`;
}
