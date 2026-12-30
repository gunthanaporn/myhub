import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createDefaultFinancialProfile,
  evaluatePayoffAdvisor,
} from '../condoloan/advisor.ts';
import { evaluateHousingBenefit } from '../condoloan/benefit.ts';
import {
  formatDisplayShortYearLabel,
  formatDisplayYear,
  formatDisplayYearLabel,
  formatMilestoneLabel,
  formatMonthsToThaiDuration,
  formatThaiDate,
  formatThaiFullMonthYearFromYm,
  formatThaiMonthYear,
  formatThaiMonthYearFromYm,
} from '../condoloan/dates.ts';
import {
  buildAmortizationBreakdown,
  calculateLoanProjection,
  calculatePortfolioProjection,
} from '../condoloan/engine.ts';
import { createDefaultMockState } from '../condoloan/mock-data.ts';
import {
  buildAnnualLoanReport,
  exportAnnualReportToCsv,
} from '../condoloan/report.ts';
import {
  exportExpensesToCsv,
  exportScheduleToCsv,
} from '../condoloan/storage.ts';
import type { CondoExpense, CondoLoanState } from '../condoloan/types.ts';
import {
  getLocalizedAppDescription,
} from '../i18n/messages/common.ts';
import {
  localizeKnownDefaultLabel,
} from '../i18n/messages/condoloan.ts';
import {
  getHtmlLang,
  getIntlLocale,
  normalizeLocale,
  pickLocale,
  trLocale,
} from '../i18n/types.ts';
import { evaluateCondoLoanReminders } from '../notifications.ts';
import {
  buildRuleBasedAdvisorNarrative,
} from '../server/payoff-advisor-ai.ts';

const THAI_RE = /[\u0E00-\u0E3E\u0E40-\u0E7F]/;

function buildAsciiLoanState(todayIso = '2026-06-15'): CondoLoanState {
  const base = createDefaultMockState('en');
  return {
    ...base,
    config: {
      ...base.config,
      condoName: 'Skyline Condo',
      initialLoanAmount: 2_500_000,
      startDate: '2025-12-01',
      firstDueDate: '2026-01-01',
      dueDay: 1,
      scheduledPayment: 12_500,
      rateSchedule: [
        {
          id: 't1',
          label: 'Year 1-3',
          fromMonth: 1,
          toMonth: 36,
          annualRate: 3.1,
        },
        {
          id: 't2',
          label: 'Year 4+',
          fromMonth: 37,
          toMonth: null,
          annualRate: 5.0,
        },
      ],
    },
    scheduledPayments: {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-01-01',
        totalPaid: 12_500,
        note: 'Jan payment',
      },
      2: {
        installmentNumber: 2,
        isPaid: true,
        paidDate: '2026-02-01',
        totalPaid: 15_000,
        note: 'Feb with extra',
      },
    },
    adHocPayments: [
      {
        id: 'adhoc-1',
        paidDate: todayIso,
        amount: 20_000,
        note: 'Bonus payoff',
      },
    ],
    subLoans: [],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-01-10',
        category: 'common_fee',
        title: 'Annual Common Fee',
        amount: 18_000,
        nextDueDate: '2027-01-10',
        note: 'Paid in full',
      },
    ],
    housingBenefit: {
      enabled: true,
      rateHistory: [
        {
          id: 'rate-1',
          effectiveMonth: '2026-01',
          monthlyAmount: 3_300,
          note: 'Initial Rate',
        },
      ],
      monthlyClaimOverrides: {},
    },
    documents: [],
    loanEvents: [],
  };
}

describe('i18n core helpers', () => {
  it('normalizes locales and maps html/intl tags correctly', () => {
    assert.equal(normalizeLocale('th'), 'th');
    assert.equal(normalizeLocale('en'), 'en');
    assert.equal(normalizeLocale('en-US'), 'en');
    assert.equal(normalizeLocale('zh'), 'zh');
    assert.equal(normalizeLocale('zh-CN'), 'zh');
    assert.equal(normalizeLocale('zh-Hans'), 'zh');
    assert.equal(normalizeLocale('fr'), 'th');
    assert.equal(normalizeLocale(undefined), 'th');

    assert.equal(getHtmlLang('th'), 'th');
    assert.equal(getHtmlLang('en'), 'en');
    assert.equal(getHtmlLang('zh'), 'zh-CN');

    assert.equal(getIntlLocale('th'), 'th-TH');
    assert.equal(getIntlLocale('en'), 'en-US');
    assert.equal(getIntlLocale('zh'), 'zh-CN');
  });

  it('picks and translates localized strings and app descriptions', () => {
    const map = { th: 'ไทย', en: 'English', zh: '中文' };
    assert.equal(pickLocale('th', map), 'ไทย');
    assert.equal(pickLocale('en', map), 'English');
    assert.equal(pickLocale('zh', map), '中文');

    assert.equal(trLocale('th', 'ก', 'A', '甲'), 'ก');
    assert.equal(trLocale('en', 'ก', 'A', '甲'), 'A');
    assert.equal(trLocale('zh', 'ก', 'A', '甲'), '甲');

    const enDesc = getLocalizedAppDescription({ slug: 'condo-loan', description: '' }, 'en');
    const zhDesc = getLocalizedAppDescription({ slug: 'condo-loan', description: '' }, 'zh');
    assert.ok(!THAI_RE.test(enDesc), `unexpected Thai in EN app desc: ${enDesc}`);
    assert.ok(!THAI_RE.test(zhDesc), `unexpected Thai in ZH app desc: ${zhDesc}`);
    assert.equal(getLocalizedAppDescription({ slug: 'unknown-app', description: 'custom' }, 'en'), 'custom');
  });

  it('localizes known Thai default labels while preserving custom user text', () => {
    assert.equal(localizeKnownDefaultLabel('สินเชื่อคอนโดหลัก', 'en'), 'Main Condo Loan');
    assert.equal(localizeKnownDefaultLabel('สินเชื่อคอนโดหลัก', 'zh'), '主房贷账户');
    assert.equal(localizeKnownDefaultLabel('สินเชื่อตกแต่งเพิ่มเติม (2)', 'en'), 'Decoration Loan (2)');
    assert.equal(localizeKnownDefaultLabel('สินเชื่อตกแต่งเพิ่มเติม (2)', 'zh'), '装修贷款 (2)');
    assert.equal(localizeKnownDefaultLabel('ช่วงที่ 1', 'en'), 'Tier 1');
    assert.equal(localizeKnownDefaultLabel('ช่วงที่ 1', 'zh'), '第1阶段');
    assert.equal(localizeKnownDefaultLabel('โบนัสรอบที่ 2', 'en'), 'Bonus #2');
    assert.equal(localizeKnownDefaultLabel('โบนัสรอบที่ 2', 'zh'), '第2笔奖金');
    assert.equal(localizeKnownDefaultLabel('รายได้พิเศษ 3', 'en'), 'Extra Income #3');
    assert.equal(localizeKnownDefaultLabel('รายได้พิเศษ 3', 'zh'), '额外收入 #3');
    assert.equal(localizeKnownDefaultLabel('Custom User Loan', 'en'), 'Custom User Loan');
    assert.equal(localizeKnownDefaultLabel('Custom User Loan', 'zh'), 'Custom User Loan');
    assert.equal(localizeKnownDefaultLabel('สินเชื่อคอนโดหลัก', 'th'), 'สินเชื่อคอนโดหลัก');
  });
});

describe('date & year localization', () => {
  it('uses Buddhist Era for th and Gregorian CE for en and zh', () => {
    assert.equal(formatDisplayYear(2026, 'th'), 2569);
    assert.equal(formatDisplayYear(2026, 'en'), 2026);
    assert.equal(formatDisplayYear(2026, 'zh'), 2026);

    assert.equal(formatDisplayYearLabel(2026, 'th'), 'พ.ศ. 2569');
    assert.equal(formatDisplayYearLabel(2026, 'en'), '2026');
    assert.equal(formatDisplayYearLabel(2026, 'zh'), '2026年');

    assert.equal(formatDisplayShortYearLabel(2026, 'th'), 'พ.ศ. 69');
    assert.equal(formatDisplayShortYearLabel(2026, 'en'), '2026');
    assert.equal(formatDisplayShortYearLabel(2026, 'zh'), '2026年');

    assert.equal(formatThaiDate('2026-01-15', 'th'), '15 ม.ค. 2569');
    assert.equal(formatThaiDate('2026-01-15', 'en'), '15 Jan 2026');
    assert.equal(formatThaiDate('2026-01-15', 'zh'), '2026年1月15日');

    assert.equal(formatThaiMonthYear('2026-01-15', 'th'), 'ม.ค. 2569');
    assert.equal(formatThaiMonthYear('2026-01-15', 'en'), 'Jan 2026');
    assert.equal(formatThaiMonthYear('2026-01-15', 'zh'), '2026年1月');

    assert.equal(formatThaiMonthYearFromYm('2026-03', 'th'), 'มี.ค. 2569');
    assert.equal(formatThaiMonthYearFromYm('2026-03', 'en'), 'Mar 2026');
    assert.equal(formatThaiMonthYearFromYm('2026-03', 'zh'), '2026年3月');

    assert.equal(formatThaiFullMonthYearFromYm('2026-03', 'th'), 'มีนาคม 2569');
    assert.equal(formatThaiFullMonthYearFromYm('2026-03', 'en'), 'March 2026');
    assert.equal(formatThaiFullMonthYearFromYm('2026-03', 'zh'), '2026年3月');

    assert.equal(formatMonthsToThaiDuration(14, 'th'), '1 ปี 2 เดือน');
    assert.equal(formatMonthsToThaiDuration(14, 'en'), '1 yr 2 mos');
    assert.equal(formatMonthsToThaiDuration(14, 'zh'), '1年2个月');

    assert.equal(formatMilestoneLabel(36, 'th'), '3 ปี');
    assert.equal(formatMilestoneLabel(36, 'en'), '3 yrs');
    assert.equal(formatMilestoneLabel(36, 'zh'), '3年');
  });
});

describe('localized CSV exports', () => {
  it('exports schedule, expenses, and annual report CSVs without Thai leaks in en/zh', () => {
    const todayIso = '2026-06-15';
    const state = buildAsciiLoanState(todayIso);
    const expenses: CondoExpense[] = state.expenses ?? [];

    for (const locale of ['th', 'en', 'zh'] as const) {
      const portfolio = calculatePortfolioProjection(state, todayIso, locale);
      const benefit = evaluateHousingBenefit({
        state,
        rows: portfolio.rows,
        summary: portfolio.summary,
        selectedAccountId: 'all',
        todayIso,
        locale,
      });
      const report = buildAnnualLoanReport({
        state,
        year: 2026,
        includeProjected: true,
        portfolio,
        benefitEvaluation: benefit,
        todayIso,
        locale,
      });

      const schedCsv = exportScheduleToCsv(portfolio.rows, benefit.rowBenefitMap, locale);
      const expCsv = exportExpensesToCsv(expenses, locale);
      const repCsv = exportAnnualReportToCsv(report, locale);

      if (locale === 'th') {
        assert.ok(THAI_RE.test(schedCsv));
        assert.ok(THAI_RE.test(expCsv));
        assert.ok(THAI_RE.test(repCsv));
        assert.ok(repCsv.includes('2569'));
      } else {
        assert.ok(!THAI_RE.test(schedCsv), `${locale} schedule CSV leaked Thai`);
        assert.ok(!THAI_RE.test(expCsv), `${locale} expenses CSV leaked Thai`);
        assert.ok(!THAI_RE.test(repCsv), `${locale} annual report CSV leaked Thai`);
        assert.ok(repCsv.includes('2026'), `${locale} annual report CSV missing CE year 2026`);
      }
    }
  });
});

describe('localized projections, advisor, and reminders', () => {
  it('produces zero Thai leaks in en/zh projections, benefit, breakdown, advisor, and narrative (active & paid-off)', () => {
    const todayIso = '2026-06-15';
    const activeState = buildAsciiLoanState(todayIso);
    const paidOffState: CondoLoanState = {
      ...activeState,
      scheduledPayments: {},
      adHocPayments: [
        {
          id: 'payoff-all',
          paidDate: '2026-01-05',
          amount: 2_600_000,
          note: 'Final settlement',
        },
      ],
    };

    const profile = {
      ...createDefaultFinancialProfile(),
      monthlySalary: 85_000,
      monthlyFixedExpenses: 25_000,
      currentEmergencyFund: 200_000,
      annualBonuses: [{ id: 'b1', label: 'Year-end bonus', amount: 120_000, month: 12 }],
      otherIncomes: [{ id: 'o1', label: 'Dividend', amount: 30_000, frequency: 'annual' as const, month: 4 }],
      marginalTaxRatePercent: 20,
      expectedInvestmentReturnPercent: 6,
    };

    for (const locale of ['en', 'zh'] as const) {
      const loanProj = calculateLoanProjection(activeState, todayIso, locale);
      const portfolio = calculatePortfolioProjection(activeState, todayIso, locale);
      const breakdown = buildAmortizationBreakdown(portfolio.rows, locale);
      const benefit = evaluateHousingBenefit({
        state: activeState,
        rows: portfolio.rows,
        summary: portfolio.summary,
        selectedAccountId: 'all',
        todayIso,
        locale,
      });

      assert.ok(!THAI_RE.test(JSON.stringify(loanProj.chartFullTerm)), `${locale} chartFullTerm leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(loanProj.chartFirst36Months)), `${locale} chartFirst36Months leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(breakdown)), `${locale} breakdown leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(benefit.monthlyChart)), `${locale} benefit monthlyChart leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(benefit.yearlyChart)), `${locale} benefit yearlyChart leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(benefit.cumulativeChart)), `${locale} benefit cumulativeChart leaked Thai`);

      // Verify CE year label inside breakdown
      assert.ok(breakdown.yearlyPoints.some((y) => y.label.includes('2026')));

      // Active loan advisor & rule-based narrative
      const activeAnalysis = evaluatePayoffAdvisor(activeState, profile, todayIso, locale);
      const activeNarrative = buildRuleBasedAdvisorNarrative(activeAnalysis, undefined, locale);
      assert.ok(!THAI_RE.test(JSON.stringify(activeAnalysis.scenarios)), `${locale} advisor scenarios leaked Thai`);
      assert.ok(!THAI_RE.test(JSON.stringify(activeNarrative)), `${locale} active narrative leaked Thai`);

      // Paid-off loan advisor & rule-based narrative
      const paidOffAnalysis = evaluatePayoffAdvisor(paidOffState, profile, '2026-02-05', locale);
      assert.equal(paidOffAnalysis.isAlreadyPaidOff, true);
      const paidOffNarrative = buildRuleBasedAdvisorNarrative(paidOffAnalysis, undefined, locale);
      assert.ok(!THAI_RE.test(JSON.stringify(paidOffNarrative)), `${locale} paid-off narrative leaked Thai`);
    }
  });

  it('produces localized condo loan push reminders across th, en, and zh', () => {
    const state = buildAsciiLoanState('2026-06-15');
    // Set today to due date (2026-03-01) so due-today reminder fires
    const thReminders = evaluateCondoLoanReminders(state, '2026-03-01', undefined, 'th');
    const enReminders = evaluateCondoLoanReminders(state, '2026-03-01', undefined, 'en');
    const zhReminders = evaluateCondoLoanReminders(state, '2026-03-01', undefined, 'zh');

    assert.ok(thReminders.length > 0, 'expected Thai reminders');
    assert.ok(enReminders.length > 0, 'expected English reminders');
    assert.ok(zhReminders.length > 0, 'expected Chinese reminders');

    assert.ok(THAI_RE.test(JSON.stringify(thReminders)));
    assert.ok(!THAI_RE.test(JSON.stringify(enReminders)), `EN reminders leaked Thai: ${JSON.stringify(enReminders)}`);
    assert.ok(!THAI_RE.test(JSON.stringify(zhReminders)), `ZH reminders leaked Thai: ${JSON.stringify(zhReminders)}`);
  });
});
