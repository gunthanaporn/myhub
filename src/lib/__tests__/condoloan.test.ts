import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  daysBetween,
  formatMilestoneLabel,
  getFirstDueDate,
  getInstallmentDueDate,
} from '../condoloan/dates.ts';
import {
  createDefaultFinancialProfile,
  estimateThaiMarginalTaxRate,
  evaluatePayoffAdvisor,
  normalizeFinancialProfile,
} from '../condoloan/advisor.ts';
import {
  calculateLoanProjection,
  calculateNormalSchedule,
  calculatePeriodInterest,
  calculateSuggestedMonthlyPayment,
  previewPaymentImpact,
  simulateExtraPayments,
  simulateFlexiblePayoffPlan,
  simulateRefinanceComparison,
  TAX_DEDUCTION_CAP_THB,
} from '../condoloan/engine.ts';
import { createDefaultMockState } from '../condoloan/mock-data.ts';
import {
  deserializeLoanWorkspaceRow,
  escapeCsvCell,
  exportExpensesToCsv,
  exportScheduleToCsv,
  serializeBackupJson,
  serializeLoanWorkspaceRow,
  validateAndNormalizeState,
  validateRateSchedule,
} from '../condoloan/storage.ts';
import type { CondoLoanState, FinancialProfile } from '../condoloan/types.ts';
import {
  buildAnonymizedAdvisorPayload,
  generatePayoffAdviceWithGemini,
} from '../server/payoff-advisor-ai.ts';

describe('CondoLoan date helpers', () => {
  it('computes exact UTC day differences across DST boundaries and leap years', () => {
    assert.equal(daysBetween('2026-07-25', '2026-08-25'), 31);
    assert.equal(daysBetween('2024-02-01', '2024-03-01'), 29);
    assert.equal(daysBetween('2026-02-01', '2026-03-01'), 28);
  });

  it('computes first due date, clamps end-of-month due dates, and respects explicit firstDueDate override', () => {
    assert.equal(getFirstDueDate('2026-07-25', 25), '2026-08-25');
    assert.equal(getFirstDueDate('2026-07-05', 25), '2026-07-25');
    assert.equal(getFirstDueDate('2026-07-12', 25, '2026-07-25'), '2026-07-25');
    assert.equal(getInstallmentDueDate('2026-01-31', 31, 1), '2026-02-28');
    assert.equal(getInstallmentDueDate('2026-01-31', 31, 2), '2026-03-31');
    assert.equal(getInstallmentDueDate('2026-07-12', 25, 1, '2026-07-25'), '2026-07-25');
    assert.equal(getInstallmentDueDate('2026-07-12', 25, 2, '2026-07-25'), '2026-08-25');
    assert.equal(formatMilestoneLabel(36), '3 ปี');
    assert.equal(formatMilestoneLabel(30), '2 ปี 6 เดือน');
    assert.equal(formatMilestoneLabel(6), '6 เดือน');
  });
});

describe('CondoLoan daily reducing balance engine', () => {
  it('matches Thailand standard daily interest formula (365 and Actual 365/366) accurately', () => {
    const state = createDefaultMockState();
    const res = calculatePeriodInterest(
      2_000_000,
      '2026-07-25',
      '2026-08-25',
      state.config.startDate,
      state.config.rateSchedule
    );
    // (2,000,000 * 0.025 * 31) / 365 = 4246.5753... => 4246.58
    assert.equal(res.days, 31);
    assert.equal(res.interest, 4246.58);
    assert.equal(res.effectiveAnnualRate, 2.5);

    // Leap year (2028) Actual/Actual divides by 366 days
    const leapActual = calculatePeriodInterest(
      2_000_000,
      '2028-02-01',
      '2028-03-01',
      '2028-01-01',
      [{ id: 'r1', label: 'fixed', fromMonth: 1, toMonth: null, annualRate: 3.0 }],
      'actual'
    );
    const expectedLeap = Math.round(((2_000_000 * 0.03 * 29) / 366) * 100) / 100;
    assert.equal(leapActual.days, 29);
    assert.equal(leapActual.interest, expectedLeap);
  });

  it('splits daily interest accurately across stepped rate tier boundaries', () => {
    const state = createDefaultMockState();
    // Year 1 (2.5%): 2026-07-25 to 2027-07-25; Year 2 (3.0%): from 2027-07-25 onwards
    const res = calculatePeriodInterest(
      1_000_000,
      '2027-07-10',
      '2027-08-10',
      state.config.startDate,
      state.config.rateSchedule
    );
    // 15 days at 2.5% + 16 days at 3.0%
    const expected =
      (1_000_000 * 0.025 * 15) / 365 + (1_000_000 * 0.03 * 16) / 365;
    assert.equal(res.days, 31);
    assert.equal(res.interest, Math.round(expected * 100) / 100);
  });

  it('supports stepped scheduled payments per rate tier and PMT calculator helper', () => {
    const pmt = calculateSuggestedMonthlyPayment(2_000_000, 5.0, 360);
    // Standard 2M @ 5% for 30y is ~10,736.43 -> rounded up to 10,800
    assert.equal(pmt.roundedUp100, 10_800);
    assert.ok(pmt.exact > 10_730 && pmt.exact < 10_740);

    const state = createDefaultMockState();
    state.scheduledPayments = {};
    state.adHocPayments = [];
    state.config.rateSchedule = [
      { id: 't1', label: 'ปี 1', fromMonth: 1, toMonth: 12, annualRate: 2.5, scheduledPayment: 9_000 },
      { id: 't2', label: 'ปี 2+', fromMonth: 13, toMonth: null, annualRate: 5.0, scheduledPayment: 13_000 },
    ];
    const proj = calculateLoanProjection(state, '2026-07-25');
    assert.equal(proj.rows[0].scheduledPayment, 9_000);
    assert.equal(proj.rows[12].scheduledPayment, 13_000);
  });

  it('applies extra scheduled payment 100% to principal after interest', () => {
    const base = createDefaultMockState();
    base.adHocPayments = [];
    base.scheduledPayments = {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 11_000,
        note: '',
      },
    };

    const withExtra: CondoLoanState = {
      ...base,
      scheduledPayments: {
        1: {
          installmentNumber: 1,
          isPaid: true,
          paidDate: '2026-08-25',
          totalPaid: 31_000,
          note: 'extra 20k',
        },
      },
    };

    const pBase = calculateLoanProjection(base, '2026-09-01');
    const pExtra = calculateLoanProjection(withExtra, '2026-09-01');
    const rBase = pBase.rows[0];
    const rExtra = pExtra.rows[0];

    assert.equal(rExtra.interestPaid, rBase.interestPaid);
    assert.equal(rExtra.extraPayment, 20_000);
    assert.equal(
      Math.round((rExtra.principalPaid - rBase.principalPaid) * 100) / 100,
      20_000
    );
    assert.equal(
      Math.round((rBase.remainingPrincipal - rExtra.remainingPrincipal) * 100) / 100,
      20_000
    );
  });

  it('reconciles exact principal when bank receipt actualInterestPaid override is provided', () => {
    const state = createDefaultMockState();
    state.adHocPayments = [];
    state.scheduledPayments = {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 11_000,
        actualInterestPaid: 4_250.0,
        note: 'ตรงใบเสร็จธนาคาร',
      },
    };

    const proj = calculateLoanProjection(state, '2026-09-01');
    const row1 = proj.rows[0];
    assert.equal(row1.isInterestOverridden, true);
    assert.equal(row1.interestPaid, 4_250);
    assert.equal(row1.principalPaid, 6_750);
    assert.equal(row1.remainingPrincipal, 1_993_250);
    assert.equal(proj.summary.remainingPrincipal, 1_993_250);
  });

  it('provides accurate live payment impact preview for both scheduled and ad-hoc payments', () => {
    const state = createDefaultMockState();
    const adhocPreview = previewPaymentImpact(
      state,
      {
        mode: 'adhoc',
        paidDate: '2026-12-10',
        amount: 25_000,
      },
      '2026-12-10'
    );
    assert.ok(adhocPreview);
    assert.equal(adhocPreview.days, 15);
    assert.ok(adhocPreview.interestPaid > 0);
    assert.equal(
      Math.round((adhocPreview.interestPaid + adhocPreview.principalPaid) * 100) / 100,
      25_000
    );
    assert.equal(adhocPreview.isBeforeStartDate, false);

    const beforeStartPreview = previewPaymentImpact(
      state,
      {
        mode: 'adhoc',
        paidDate: '2026-07-01',
        amount: 10_000,
      },
      '2026-12-10'
    );
    assert.ok(beforeStartPreview);
    assert.equal(beforeStartPreview.isBeforeStartDate, true);
  });

  it('reduces following installment interest when an ad-hoc mid-month payment is added', () => {
    const withoutAdHoc = createDefaultMockState();
    withoutAdHoc.adHocPayments = [];

    const withAdHoc = createDefaultMockState();
    // Has ad-hoc 30,000 THB on 2026-11-10

    const pWithout = calculateLoanProjection(withoutAdHoc, '2026-12-01');
    const pWith = calculateLoanProjection(withAdHoc, '2026-12-01');

    const inst4Without = pWithout.rows.find((r) => r.installmentNumber === 4)!;
    const adhocRow = pWith.rows.find((r) => r.kind === 'adhoc')!;
    const inst4With = pWith.rows.find((r) => r.installmentNumber === 4)!;

    assert.ok(adhocRow, 'ad-hoc row should appear before installment 4');
    // Interest accrued for 16 days (Oct 25 -> Nov 10) + 15 days on lower principal (Nov 10 -> Nov 25)
    // must be strictly less than 31 days on full principal
    const totalIntWith = Math.round((adhocRow.interestPaid + inst4With.interestPaid) * 100) / 100;
    assert.ok(
      totalIntWith < inst4Without.interestPaid,
      `expected ${totalIntWith} < ${inst4Without.interestPaid}`
    );
    assert.ok(pWith.summary.remainingPrincipal < pWithout.summary.remainingPrincipal);
  });

  it('recalculates all subsequent balances when a past payment is edited', () => {
    const state = createDefaultMockState();
    const before = calculateLoanProjection(state, '2026-12-24');

    const edited: CondoLoanState = {
      ...state,
      scheduledPayments: {
        ...state.scheduledPayments,
        2: {
          ...state.scheduledPayments[2],
          totalPaid: 61_000, // +50,000 extra in installment #2
        },
      },
    };
    const after = calculateLoanProjection(edited, '2026-12-24');

    assert.ok(after.summary.remainingPrincipal < before.summary.remainingPrincipal - 50_000);
    assert.ok(after.summary.estimatedInterestSaved > before.summary.estimatedInterestSaved);
    assert.ok(after.summary.monthsSaved >= before.summary.monthsSaved);
  });

  it('produces healthy KPI savings, daily interest burn, and annual tax deduction summary', () => {
    const state = createDefaultMockState();
    const proj = calculateLoanProjection(state, '2026-12-24');

    assert.equal(proj.summary.paidInstallmentsCount, 4);
    assert.ok(proj.summary.remainingPrincipal < 2_000_000);
    assert.equal(proj.summary.totalExtraPaid, 50_000);
    assert.ok(proj.summary.estimatedInterestSaved > 0);
    assert.ok(proj.summary.monthsSaved > 0);
    assert.ok(proj.summary.dailyInterestNow > 0);
    assert.equal(proj.summary.isAmortizationWarning, false);
    assert.equal(proj.summary.hasOutOfOrderPaymentWarning, false);
    assert.equal(proj.summary.currentYearTaxSummary.year, 2026);
    assert.equal(
      proj.summary.currentYearTaxSummary.interestPaid,
      proj.summary.totalInterestPaid
    );
    assert.equal(
      proj.summary.currentYearTaxSummary.taxDeductibleInterest,
      Math.min(proj.summary.totalInterestPaid, TAX_DEDUCTION_CAP_THB)
    );
    assert.ok(proj.chartFirst36Months.length === 37);
    assert.ok(proj.chartFullTerm.length > 10);
  });

  it('flags term-exceeded warning when configured termMonths is shorter than projected payoff', () => {
    const state = createDefaultMockState();
    state.config.termMonths = 120; // 10 years, but 11,000/mo on 2M takes ~20+ years
    const proj = calculateLoanProjection(state, '2026-12-24');
    assert.equal(proj.summary.isAmortizationWarning, false);
    assert.equal(proj.summary.isTermExceededWarning, true);
  });

  it('flags out-of-order warning when an earlier installment is left unpaid before a later payment', () => {
    const state = createDefaultMockState();
    delete state.scheduledPayments[2];
    const proj = calculateLoanProjection(state, '2026-12-24');
    assert.equal(proj.summary.hasOutOfOrderPaymentWarning, true);
  });

  it('keeps actual remainingPrincipal untouched by unpaid overdue installments', () => {
    const state = createDefaultMockState();
    const proj = calculateLoanProjection(state, '2026-12-24');
    // Installment #4 paid on 2026-11-25, #5 due 2026-12-25 (upcoming)
    const inst4 = proj.rows.find((r) => r.installmentNumber === 4)!;
    assert.equal(proj.summary.remainingPrincipal, inst4.remainingPrincipal);

    // Move "today" forward past #5 due date without marking #5 paid
    const projLater = calculateLoanProjection(state, '2027-01-10');
    assert.equal(projLater.summary.overdueCount, 1);
    assert.equal(projLater.summary.remainingPrincipal, inst4.remainingPrincipal);
  });

  it('simulates extra monthly/annual lump-sum payments and Refinance vs Retention accurately', () => {
    const state = createDefaultMockState();
    const sim = simulateExtraPayments(
      state,
      {
        extraMonthly: 5_000,
        annualLumpSum: 50_000,
        annualLumpSumMonth: 12,
      },
      '2026-12-24'
    );

    assert.equal(sim.isAmortizationWarning, false);
    assert.ok(sim.monthsSavedVsCurrent > 0);
    assert.ok(sim.interestSavedVsCurrent > 0);
    assert.ok(sim.monthsSavedVsBaseline > sim.monthsSavedVsCurrent);
    assert.ok(sim.interestSavedVsBaseline > sim.interestSavedVsCurrent);
    assert.ok(sim.simulatedProjectedInterest < sim.currentProjectedInterest);
    assert.ok(sim.simulatedBalanceAtMilestone < sim.currentBalanceAtMilestone);
    assert.ok(sim.chartSeries.length > 5);

    const refi = simulateRefinanceComparison(
      state,
      {
        atMonth: 36,
        retentionPromoRate: 3.35,
        retentionPromoMonths: 36,
        retentionPostRate: 5.0,
        retentionFee: 0,
        refinancePromoRate: 2.75,
        refinancePromoMonths: 36,
        refinancePostRate: 5.0,
        refinanceFee: 20_000,
        compareHorizonMonths: 36,
      },
      '2026-12-24'
    );
    assert.ok(refi.balanceAtRefinance > 0);
    assert.ok(refi.retention.horizonNetSavingVsStay > 0);
    assert.ok(refi.refinance.horizonNetSavingVsStay > 0);
    assert.ok(refi.refinance.breakEvenMonths !== null && refi.refinance.breakEvenMonths > 0);
    assert.ok(refi.recommended === 'refinance' || refi.recommended === 'retention');
  });

  it('guards against negative amortization without hanging', () => {
    const state = createDefaultMockState();
    state.config.scheduledPayment = 500; // far below monthly interest
    state.scheduledPayments = {};
    state.adHocPayments = [];

    const normal = calculateNormalSchedule(state.config);
    assert.equal(normal.isAmortizationWarning, true);
    assert.equal(normal.totalMonths, 720);

    const proj = calculateLoanProjection(state, '2026-12-24');
    assert.equal(proj.summary.isAmortizationWarning, true);
  });

  it('computes 3-year refinance milestone statuses correctly', () => {
    const state = createDefaultMockState();
    // Target date: 2029-07-25
    const upcoming = calculateLoanProjection(state, '2026-12-24');
    assert.equal(upcoming.summary.refinance.targetDate, '2029-07-25');
    assert.equal(upcoming.summary.refinance.status, 'upcoming');

    const soon = calculateLoanProjection(state, '2029-06-01');
    assert.equal(soon.summary.refinance.status, 'soon');

    const due = calculateLoanProjection(state, '2029-07-25');
    assert.equal(due.summary.refinance.status, 'due');
  });
});

describe('CondoLoan storage validation, zero-migration serialization, and CSV export', () => {
  it('rejects gaps or non-1 start in rate schedules via validateRateSchedule', () => {
    const gapped = validateRateSchedule([
      { id: '1', label: 'ปี 1', fromMonth: 1, toMonth: 12, annualRate: 2.5 },
      { id: '2', label: 'ปี 2', fromMonth: 14, toMonth: null, annualRate: 3.5 },
    ]);
    assert.equal(gapped.ok, false);

    const wrongStart = validateRateSchedule([
      { id: '1', label: 'ปี 1', fromMonth: 2, toMonth: null, annualRate: 3.0 },
    ]);
    assert.equal(wrongStart.ok, false);

    const valid = validateRateSchedule([
      { id: '1', label: 'ปี 1', fromMonth: 1, toMonth: 12, annualRate: 2.5, scheduledPayment: 9_500 },
      { id: '2', label: 'ปี 2+', fromMonth: 13, toMonth: null, annualRate: 5.0 },
    ]);
    assert.equal(valid.ok, true);
    assert.equal(valid.sortedTiers[0].scheduledPayment, 9_500);
  });

  it('round-trips extended config metadata through dedicated metadata column and supports legacy __configMeta fallback', () => {
    const state = createDefaultMockState();
    state.config.firstDueDate = '2026-08-15';
    state.config.dayCountBasis = 'actual';
    state.scheduledPayments[1].actualInterestPaid = 4_200.5;

    // Default metadata mode keeps scheduled_payments completely clean (no __configMeta)
    const payload = serializeLoanWorkspaceRow('user-123', state, { revision: 3 });
    assert.equal(payload.revision, 3);
    assert.equal(
      Object.keys(payload.scheduled_payments as Record<string, unknown>).includes('__configMeta'),
      false
    );

    const restored = deserializeLoanWorkspaceRow({
      condo_name: String(payload.condo_name),
      initial_loan_amount: Number(payload.initial_loan_amount),
      start_date: String(payload.start_date),
      term_months: Number(payload.term_months),
      scheduled_payment: Number(payload.scheduled_payment),
      due_day: Number(payload.due_day),
      refinance_milestone_months: Number(payload.refinance_milestone_months),
      rate_schedule: payload.rate_schedule,
      scheduled_payments: payload.scheduled_payments,
      ad_hoc_payments: payload.ad_hoc_payments,
      expenses: payload.expenses,
      metadata: payload.metadata,
      revision: Number(payload.revision),
      updated_at: state.updatedAt,
    });

    assert.ok(restored);
    assert.equal(restored.config.firstDueDate, '2026-08-15');
    assert.equal(restored.config.dayCountBasis, 'actual');
    assert.equal(restored.scheduledPayments[1].actualInterestPaid, 4_200.5);
    assert.equal(Object.keys(restored.scheduledPayments).includes('__configMeta'), false);

    // Legacy dual-read fallback (when DB has not migrated yet)
    const legacyPayload = serializeLoanWorkspaceRow('user-123', state, { mode: 'legacy' });
    assert.equal(
      Object.keys(legacyPayload.scheduled_payments as Record<string, unknown>).includes('__configMeta'),
      true
    );
    const restoredLegacy = deserializeLoanWorkspaceRow({
      condo_name: String(legacyPayload.condo_name),
      initial_loan_amount: Number(legacyPayload.initial_loan_amount),
      start_date: String(legacyPayload.start_date),
      term_months: Number(legacyPayload.term_months),
      scheduled_payment: Number(legacyPayload.scheduled_payment),
      due_day: Number(legacyPayload.due_day),
      refinance_milestone_months: Number(legacyPayload.refinance_milestone_months),
      rate_schedule: legacyPayload.rate_schedule,
      scheduled_payments: legacyPayload.scheduled_payments,
      ad_hoc_payments: legacyPayload.ad_hoc_payments,
      expenses: legacyPayload.expenses,
      updated_at: state.updatedAt,
    });
    assert.ok(restoredLegacy);
    assert.equal(restoredLegacy.config.firstDueDate, '2026-08-15');
    assert.equal(restoredLegacy.config.dayCountBasis, 'actual');
  });

  it('validates serialized JSON backup and rejects malformed payloads', () => {
    const state = createDefaultMockState();
    const json = serializeBackupJson(state);
    const restored = validateAndNormalizeState(JSON.parse(json));
    assert.ok(restored);
    assert.equal(restored.config.condoName, state.config.condoName);
    assert.equal(restored.config.initialLoanAmount, 2_000_000);
    assert.equal(restored.adHocPayments.length, 1);

    assert.equal(validateAndNormalizeState(null), null);
    assert.equal(validateAndNormalizeState({ config: { initialLoanAmount: -100 } }), null);
    assert.equal(
      validateAndNormalizeState({
        ...state,
        config: { ...state.config, rateSchedule: [] },
      }),
      null
    );
  });

  it('exports UTF-8 BOM Thai CSVs and neutralizes spreadsheet formula injection', () => {
    assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(escapeCsvCell('+1+2'), "'+1+2");
    assert.equal(escapeCsvCell('normal, value'), '"normal, value"');

    const state = createDefaultMockState();
    state.scheduledPayments[1].note = '=SUM(A1:A2)';
    const proj = calculateLoanProjection(state, '2026-12-24');

    const schedCsv = exportScheduleToCsv(proj.rows.slice(0, 5));
    assert.ok(schedCsv.startsWith('\uFEFF'));
    assert.ok(schedCsv.includes('งวดที่ / ประเภท'));
    assert.ok(schedCsv.includes("'=SUM(A1:A2)"));

    const expCsv = exportExpensesToCsv(state.expenses);
    assert.ok(expCsv.startsWith('\uFEFF'));
    assert.ok(expCsv.includes('ค่าส่วนกลาง'));
  });
});

describe('CondoLoan multi-account (decoration + MRTA insurance sub-loans)', () => {
  it('aggregates main, decoration, and MRTA insurance accounts accurately and excludes non-deductible sub-loan interest from tax deduction', async () => {
    const { calculatePortfolioProjection, toAccountLoanState } = await import(
      '../condoloan/engine.ts'
    );
    const { createSubLoanTemplate } = await import('../condoloan/mock-data.ts');

    const state = createDefaultMockState();
    const deco = createSubLoanTemplate('decoration', state.config);
    deco.config.initialLoanAmount = 200_000;
    deco.config.scheduledPayment = 2_000;
    deco.scheduledPayments = {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 2_000,
        note: 'ผ่อนตกแต่งงวด 1',
      },
    };

    const mrta = createSubLoanTemplate('insurance', state.config, [deco]);
    mrta.config.initialLoanAmount = 80_000;
    mrta.config.scheduledPayment = 600;
    mrta.scheduledPayments = {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 600,
        note: 'ผ่อนประกัน MRTA งวด 1',
      },
    };

    state.subLoans = [deco, mrta];

    const mainOnly = calculateLoanProjection(
      toAccountLoanState(state, 'main')!,
      '2026-12-24'
    );
    const decoOnly = calculateLoanProjection(
      toAccountLoanState(state, deco.id)!,
      '2026-12-24'
    );
    const mrtaOnly = calculateLoanProjection(
      toAccountLoanState(state, mrta.id)!,
      '2026-12-24'
    );
    const portfolio = calculatePortfolioProjection(state, '2026-12-24');

    assert.equal(portfolio.accounts.length, 3);
    assert.equal(portfolio.summary.totalAccountsCount, 3);
    assert.equal(portfolio.summary.initialLoanAmount, 2_280_000);
    assert.equal(
      portfolio.summary.remainingPrincipal,
      Math.round(
        (mainOnly.summary.remainingPrincipal +
          decoOnly.summary.remainingPrincipal +
          mrtaOnly.summary.remainingPrincipal) *
          100
      ) / 100
    );

    // Decoration has the highest rate (3.5% vs main 2.5% vs MRTA 3.25% in year 1)
    assert.equal(portfolio.summary.highestRateAccount?.accountId, deco.id);
    assert.equal(portfolio.summary.highestRateAccount?.category, 'decoration');

    // Tax deduction MUST only count main loan interest (sub-loans default taxDeductible: false)
    assert.equal(
      portfolio.summary.currentYearTaxSummary.interestPaid,
      mainOnly.summary.currentYearTaxSummary.interestPaid
    );
    const expectedExcluded =
      Math.round(
        (decoOnly.summary.totalInterestPaid + mrtaOnly.summary.totalInterestPaid) * 100
      ) / 100;
    assert.equal(portfolio.summary.nonTaxDeductibleYearlyInterest[2026], expectedExcluded);

    // Combined chart includes per-account breakdown
    assert.ok(portfolio.chartFullTerm[0].byAccount);
    assert.equal(portfolio.chartFullTerm[0].byAccount!['main'], 2_000_000);
    assert.equal(portfolio.chartFullTerm[0].byAccount![deco.id], 200_000);
    assert.equal(portfolio.chartFullTerm[0].byAccount![mrta.id], 80_000);
    assert.equal(portfolio.chartFullTerm[0].actualBalance, 2_280_000);

    // Combined CSV export includes account column
    const csv = exportScheduleToCsv(portfolio.rows.slice(0, 6));
    assert.ok(csv.includes('บัญชีสินเชื่อ'));
    assert.ok(csv.includes('สินเชื่อคอนโดหลัก'));
    assert.ok(csv.includes(deco.name));
  });

  it('round-trips decoration and MRTA insurance sub-loans through zero-migration Supabase serialization', async () => {
    const { createSubLoanTemplate } = await import('../condoloan/mock-data.ts');
    const state = createDefaultMockState();
    const deco = createSubLoanTemplate('decoration', state.config);
    const mrta = createSubLoanTemplate('insurance', state.config, [deco]);
    mrta.config.initialLoanAmount = 45_000;
    mrta.config.scheduledPayment = 250;
    mrta.adHocPayments.push({
      id: 'adhoc-mrta-1',
      paidDate: '2026-09-10',
      amount: 5_000,
      note: 'โปะประกันเพิ่ม',
    });
    state.subLoans = [deco, mrta];

    const payload = serializeLoanWorkspaceRow('user-123', state);
    const restored = deserializeLoanWorkspaceRow({
      condo_name: String(payload.condo_name),
      initial_loan_amount: Number(payload.initial_loan_amount),
      start_date: String(payload.start_date),
      term_months: Number(payload.term_months),
      scheduled_payment: Number(payload.scheduled_payment),
      due_day: Number(payload.due_day),
      refinance_milestone_months: Number(payload.refinance_milestone_months),
      rate_schedule: payload.rate_schedule,
      scheduled_payments: payload.scheduled_payments,
      ad_hoc_payments: payload.ad_hoc_payments,
      expenses: payload.expenses,
      metadata: payload.metadata,
      updated_at: state.updatedAt,
    });

    assert.ok(restored);
    assert.equal(restored.subLoans?.length, 2);
    assert.equal(restored.subLoans![0].category, 'decoration');
    assert.equal(restored.subLoans![1].category, 'insurance');
    assert.equal(restored.subLoans![1].config.initialLoanAmount, 45_000);
    assert.equal(restored.subLoans![1].config.scheduledPayment, 250);
    assert.equal(restored.subLoans![1].adHocPayments.length, 1);
    assert.equal(restored.subLoans![1].taxDeductible, false);
  });

  it('optimizes multi-account payoff across Avalanche, Snowball, and Main-First with Debt Rollover', async () => {
    const { calculatePortfolioProjection, simulateMultiAccountPayoff } = await import(
      '../condoloan/engine.ts'
    );
    const { createSubLoanTemplate } = await import('../condoloan/mock-data.ts');

    const state = createDefaultMockState();
    const deco = createSubLoanTemplate('decoration', state.config);
    deco.config.initialLoanAmount = 250_000;
    deco.config.scheduledPayment = 2_200;
    deco.config.rateSchedule = [
      { id: 'd1', label: 'ปี 1-3', fromMonth: 1, toMonth: 36, annualRate: 6.5 },
      { id: 'd2', label: 'ปี 4+', fromMonth: 37, toMonth: null, annualRate: 7.5 },
    ];

    const mrta = createSubLoanTemplate('insurance', state.config, [deco]);
    mrta.config.initialLoanAmount = 60_000;
    mrta.config.scheduledPayment = 500;
    mrta.config.rateSchedule = [
      { id: 'm1', label: 'ปี 1-3', fromMonth: 1, toMonth: 36, annualRate: 3.5 },
      { id: 'm2', label: 'ปี 4+', fromMonth: 37, toMonth: null, annualRate: 5.25 },
    ];
    state.subLoans = [deco, mrta];

    // Baseline invariant: 0 extra + no rollover matches calculatePortfolioProjection total interest
    const portfolio = calculatePortfolioProjection(state, '2026-12-24');
    const zeroOpt = simulateMultiAccountPayoff(
      state,
      {
        extraMonthly: 0,
        annualLumpSum: 0,
        annualLumpSumMonth: 12,
        rolloverFreedPayment: false,
      },
      '2026-12-24'
    );
    assert.equal(
      zeroOpt.currentTotalInterest,
      portfolio.summary.actualProjectedTotalInterest
    );

    // With ฿5,000/mo extra + Debt Rollover: Avalanche beats Snowball & Main-First on interest
    const optRollover = simulateMultiAccountPayoff(
      state,
      {
        extraMonthly: 5_000,
        annualLumpSum: 30_000,
        annualLumpSumMonth: 12,
        rolloverFreedPayment: true,
      },
      '2026-12-24'
    );
    const optNoRollover = simulateMultiAccountPayoff(
      state,
      {
        extraMonthly: 5_000,
        annualLumpSum: 30_000,
        annualLumpSumMonth: 12,
        rolloverFreedPayment: false,
      },
      '2026-12-24'
    );

    assert.equal(optRollover.recommended, 'avalanche');
    assert.ok(optRollover.avalanche.totalInterest < optRollover.snowball.totalInterest);
    assert.ok(optRollover.avalanche.totalInterest < optRollover.mainFirst.totalInterest);
    // Avalanche pays off highest-rate decoration first; Snowball pays off smallest MRTA first
    assert.equal(optRollover.avalanche.payoffOrder[0].category, 'decoration');
    assert.equal(optRollover.snowball.payoffOrder[0].category, 'insurance');
    // Debt Rollover saves strictly more interest than disabling rollover
    assert.ok(optRollover.avalanche.totalInterest < optNoRollover.avalanche.totalInterest);
    assert.ok(optRollover.chartSeries.length > 5);
  });

  it('supports Quick Balance Reconcile via previousPrincipal in previewPaymentImpact', () => {
    const state = createDefaultMockState();
    const base = previewPaymentImpact(
      state,
      {
        mode: 'scheduled',
        installmentNumber: 5,
        paidDate: '2026-12-25',
        totalPaid: 11_000,
      },
      '2026-12-25'
    );
    assert.ok(base);
    assert.ok(base.previousPrincipal > 1_900_000);

    // User sees exact remaining principal in bank app (฿10.50 higher than formula)
    const bankAppBalance = Math.round((base.remainingPrincipal + 10.5) * 100) / 100;
    const impliedPrincipal = Math.round((base.previousPrincipal - bankAppBalance) * 100) / 100;
    const impliedInterest = Math.round((11_000 - impliedPrincipal) * 100) / 100;

    const reconciled = previewPaymentImpact(
      state,
      {
        mode: 'scheduled',
        installmentNumber: 5,
        paidDate: '2026-12-25',
        totalPaid: 11_000,
        actualInterestPaid: impliedInterest,
      },
      '2026-12-25'
    );
    assert.ok(reconciled);
    assert.equal(reconciled.remainingPrincipal, bankAppBalance);
    assert.equal(reconciled.interestPaid, impliedInterest);
  });

  it('applies real Refinance/Retention cycle cleanly without altering past history and persists loanEvents', async () => {
    const { applyLoanCycleAction } = await import('../condoloan/engine.ts');
    const state = createDefaultMockState();
    const beforeProj = calculateLoanProjection(state, '2026-12-24');
    const inst4Before = beforeProj.rows.find((r) => r.installmentNumber === 4)!;

    const updated = applyLoanCycleAction(
      state,
      {
        actionType: 'refinance',
        accountIds: ['main'],
        atMonth: 36,
        promoRate: 2.75,
        promoMonths: 36,
        postRate: 4.95,
        upfrontFee: 22_000,
        bankName: 'ธอส.',
        newScheduledPayment: 12_000,
        recordFeeAsExpense: true,
        mrtaRefundChecked: true,
        note: 'ย้ายธนาคารครบ 3 ปี',
      },
      '2029-07-25'
    );

    // Milestone shifts from 36 -> 72 months
    assert.equal(updated.config.refinanceMilestoneMonths, 72);
    // Rate schedule passes strict contiguity validation
    const rateCheck = validateRateSchedule(updated.config.rateSchedule);
    assert.equal(rateCheck.ok, true);

    const afterProj = calculateLoanProjection(updated, '2026-12-24');
    // Historical installment #4 must remain 100% identical
    const inst4After = afterProj.rows.find((r) => r.installmentNumber === 4)!;
    assert.equal(inst4After.remainingPrincipal, inst4Before.remainingPrincipal);
    assert.equal(inst4After.interestPaid, inst4Before.interestPaid);

    // Installment #37 uses new 2.75% rate and ฿12,000 stepped payment
    const inst37 = afterProj.rows.find((r) => r.installmentNumber === 37)!;
    assert.equal(inst37.annualRate, 2.75);
    assert.equal(inst37.scheduledPayment, 12_000);

    // Loan cycle event & fee expense recorded
    assert.equal(updated.loanEvents?.length, 1);
    assert.equal(updated.loanEvents![0].actionType, 'refinance');
    assert.equal(updated.loanEvents![0].bankName, 'ธอส.');
    assert.equal(updated.loanEvents![0].mrtaRefundChecked, true);
    assert.equal(updated.expenses.length, state.expenses.length + 1);
    assert.equal(updated.expenses[0].amount, 22_000);

    // Round-trips loanEvents through dedicated metadata column
    const payload = serializeLoanWorkspaceRow('user-123', updated);
    const restored = deserializeLoanWorkspaceRow({
      condo_name: String(payload.condo_name),
      initial_loan_amount: Number(payload.initial_loan_amount),
      start_date: String(payload.start_date),
      term_months: Number(payload.term_months),
      scheduled_payment: Number(payload.scheduled_payment),
      due_day: Number(payload.due_day),
      refinance_milestone_months: Number(payload.refinance_milestone_months),
      rate_schedule: payload.rate_schedule,
      scheduled_payments: payload.scheduled_payments,
      ad_hoc_payments: payload.ad_hoc_payments,
      expenses: payload.expenses,
      metadata: payload.metadata,
      updated_at: updated.updatedAt,
    });
    assert.ok(restored);
    assert.equal(restored.loanEvents?.length, 1);
    assert.equal(restored.loanEvents![0].bankName, 'ธอส.');
    assert.equal(restored.loanEvents![0].promoRate, 2.75);
    assert.equal(restored.loanEvents![0].mrtaRefundChecked, true);
  });
});

describe('CondoLoan BAAC housing benefit (สวัสดิการค่าเช่าซื้อบ้าน ธ.ก.ส.)', () => {
  it('computes accurate default 3,300 THB/month KPIs, YTD, out-of-pocket, coverage %, and never double-counts ad-hoc payments', async () => {
    const { evaluateHousingBenefit } = await import('../condoloan/benefit.ts');
    const { calculatePortfolioProjection } = await import('../condoloan/engine.ts');

    const state = createDefaultMockState();
    const portfolio = calculatePortfolioProjection(state, '2026-12-25');
    const evalRes = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'main',
      referenceMonthlyInstallment: 11_000,
      todayIso: '2026-12-25',
    });

    // Mock state paid: 11k + 11k + 31k + 30k (ad-hoc Nov 10) + 11k (Nov 25) = 94,000 THB across 4 months
    assert.equal(evalRes.summary.enabled, true);
    assert.equal(evalRes.summary.currentMonthlyRate, 3_300);
    assert.equal(evalRes.summary.claimedPaidMonthsCount, 4);
    assert.equal(evalRes.summary.cumulativeBenefit, 13_200);
    assert.equal(evalRes.summary.ytdBenefit, 13_200);
    assert.equal(evalRes.summary.ytdMonthsCount, 4);
    assert.equal(evalRes.summary.totalLoanPaid, 94_000);
    assert.equal(evalRes.summary.netOutOfPocket, 80_800);
    assert.equal(evalRes.summary.monthlyCoveragePercent, 30);
    assert.equal(evalRes.summary.referenceMonthlyOutOfPocket, 7_700);
    assert.equal(evalRes.summary.cumulativeCoveragePercent, 14.04);

    // Ad-hoc payment row in Nov must receive 0 benefit so Nov isn't double-counted
    const adhocRow = portfolio.rows.find((r) => r.kind === 'adhoc')!;
    const adhocBenefit = evalRes.rowBenefitMap[adhocRow.id];
    assert.equal(adhocBenefit.benefitAmount, 0);
    assert.equal(adhocBenefit.netOutOfPocket, 30_000);
    assert.equal(adhocBenefit.ineligibleReason, 'adhoc_same_month');

    // Scheduled installment #3 (31,000 THB) gets 3,300 -> 27,700 out-of-pocket (10.65%)
    const inst3Row = portfolio.rows.find((r) => r.installmentNumber === 3)!;
    const inst3Benefit = evalRes.rowBenefitMap[inst3Row.id];
    assert.equal(inst3Benefit.benefitAmount, 3_300);
    assert.equal(inst3Benefit.netOutOfPocket, 27_700);
    assert.equal(inst3Benefit.benefitSharePercent, 10.65);

    // Projected future benefit covers remaining installments
    assert.ok(evalRes.summary.remainingEligibleMonthsCount > 100);
    assert.ok(evalRes.summary.projectedFutureBenefit > 300_000);
    assert.equal(
      evalRes.summary.projectedLifetimeBenefit,
      Math.round((evalRes.summary.cumulativeBenefit + evalRes.summary.projectedFutureBenefit) * 100) /
        100
    );

    // Chart data sanity
    assert.ok(evalRes.monthlyChart.length > 0 && evalRes.monthlyChart.length <= 12);
    assert.ok(evalRes.yearlyChart.length > 5);
    assert.ok(evalRes.cumulativeChart.length > 5);
  });

  it('preserves historical rates when adding a future promotion increase and supports per-month toggles & mid-way start', async () => {
    const { evaluateHousingBenefit } = await import('../condoloan/benefit.ts');
    const { calculatePortfolioProjection } = await import('../condoloan/engine.ts');

    const state = createDefaultMockState();
    // Initial 3,300 from 2026-08, promoted to 5,000 from 2026-11, and skipped claiming in 2026-09
    state.housingBenefit = {
      enabled: true,
      rateHistory: [
        { id: 'r1', effectiveMonth: '2026-08', monthlyAmount: 3_300, note: 'อัตราเริ่มต้น' },
        { id: 'r2', effectiveMonth: '2026-11', monthlyAmount: 5_000, note: 'เลื่อนตำแหน่งระดับ 6' },
      ],
      monthlyClaimOverrides: {
        '2026-09': false,
      },
    };

    const portfolio = calculatePortfolioProjection(state, '2026-12-25');
    const evalRes = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'main',
      todayIso: '2026-12-25',
    });

    const inst1 = evalRes.rowBenefitMap['main:sched-1']; // 2026-08 -> 3,300
    const inst2 = evalRes.rowBenefitMap['main:sched-2']; // 2026-09 -> unchecked -> 0 (applicable rate still 3,300)
    const inst3 = evalRes.rowBenefitMap['main:sched-3']; // 2026-10 -> 3,300 (historical untouched!)
    const inst4 = evalRes.rowBenefitMap['main:sched-4']; // 2026-11 -> 5,000 (new promoted rate!)

    assert.equal(inst1.benefitAmount, 3_300);
    assert.equal(inst2.applicableRate, 3_300);
    assert.equal(inst2.isClaimed, false);
    assert.equal(inst2.benefitAmount, 0);
    assert.equal(inst2.netOutOfPocket, 11_000);
    assert.equal(inst3.benefitAmount, 3_300);
    assert.equal(inst4.applicableRate, 5_000);
    assert.equal(inst4.benefitAmount, 5_000);
    assert.equal(inst4.netOutOfPocket, 6_000);

    // Cumulative paid benefit = 3,300 + 0 + 3,300 + 5,000 = 11,600
    assert.equal(evalRes.summary.cumulativeBenefit, 11_600);
    assert.equal(evalRes.summary.claimedPaidMonthsCount, 3);
    assert.equal(evalRes.summary.skippedPaidMonthsCount, 1);
    assert.equal(evalRes.summary.currentMonthlyRate, 5_000);
    assert.equal(evalRes.summary.netOutOfPocket, 94_000 - 11_600);

    // Mid-way start: first rate begins 2026-10 -> Aug & Sep receive 0 automatically
    state.housingBenefit = {
      enabled: true,
      rateHistory: [
        { id: 'r-mid', effectiveMonth: '2026-10', monthlyAmount: 3_300, note: 'เริ่มรับกลางทาง' },
      ],
      monthlyClaimOverrides: {},
    };
    const midRes = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'main',
      todayIso: '2026-12-25',
    });
    assert.equal(midRes.rowBenefitMap['main:sched-1'].benefitAmount, 0);
    assert.equal(midRes.rowBenefitMap['main:sched-2'].benefitAmount, 0);
    assert.equal(midRes.rowBenefitMap['main:sched-3'].benefitAmount, 3_300);
    assert.equal(midRes.rowBenefitMap['main:sched-4'].benefitAmount, 3_300);
    assert.equal(midRes.summary.cumulativeBenefit, 6_600);
  });

  it('validates against negative rates and duplicate effective months while allowing editing existing entries', async () => {
    const { validateHousingBenefitRateInput, validateHousingBenefitRates } = await import(
      '../condoloan/benefit.ts'
    );

    const existing = [
      { id: 'r1', effectiveMonth: '2026-08', monthlyAmount: 3_300, note: 'อัตราเริ่มต้น' },
    ];

    const neg = validateHousingBenefitRateInput(
      { effectiveMonth: '2027-01', monthlyAmount: -500, note: 'ติดลบ' },
      existing
    );
    assert.equal(neg.ok, false);

    const dup = validateHousingBenefitRateInput(
      { effectiveMonth: '2026-08', monthlyAmount: 4_000, note: 'ซ้ำเดือน' },
      existing
    );
    assert.equal(dup.ok, false);

    const badMonth = validateHousingBenefitRateInput(
      { effectiveMonth: '2026-13', monthlyAmount: 4_000, note: 'เดือนผิด' },
      existing
    );
    assert.equal(badMonth.ok, false);

    // Editing same entry with same effectiveMonth is allowed
    const editSame = validateHousingBenefitRateInput(
      { id: 'r1', effectiveMonth: '2026-08', monthlyAmount: 3_500, note: 'แก้ไขอัตรา' },
      existing,
      'r1'
    );
    assert.equal(editSame.ok, true);
    assert.equal(editSame.entry?.monthlyAmount, 3_500);

    // Bulk validation rejects duplicate months and sorts chronologically when valid
    const bulkDup = validateHousingBenefitRates([
      { id: 'a', effectiveMonth: '2026-08', monthlyAmount: 3_300, note: 'A' },
      { id: 'b', effectiveMonth: '2026-08', monthlyAmount: 4_000, note: 'B' },
    ]);
    assert.equal(bulkDup.ok, false);

    const bulkValid = validateHousingBenefitRates([
      { id: 'b', effectiveMonth: '2027-01', monthlyAmount: 5_000, note: 'ปรับเพิ่ม' },
      { id: 'a', effectiveMonth: '2026-08', monthlyAmount: 3_300, note: 'เริ่มต้น' },
    ]);
    assert.equal(bulkValid.ok, true);
    assert.equal(bulkValid.sortedRates[0].effectiveMonth, '2026-08');
    assert.equal(bulkValid.sortedRates[1].effectiveMonth, '2027-01');
  });

  it('NEVER alters bank principal, interest, or remaining balance and avoids double-counting across multi-account sub-loans', async () => {
    const { evaluateHousingBenefit } = await import('../condoloan/benefit.ts');
    const { calculatePortfolioProjection } = await import('../condoloan/engine.ts');
    const { createSubLoanTemplate } = await import('../condoloan/mock-data.ts');

    const baseState = createDefaultMockState();
    const highBenefitState: CondoLoanState = {
      ...baseState,
      housingBenefit: {
        enabled: true,
        rateHistory: [
          { id: 'r-hi', effectiveMonth: '2026-07', monthlyAmount: 10_000, note: 'อัตราสูง' },
        ],
        monthlyClaimOverrides: {},
      },
    };

    const projBase = calculateLoanProjection(baseState, '2026-12-25');
    const projHigh = calculateLoanProjection(highBenefitState, '2026-12-25');

    // Bank metrics MUST remain 100% identical
    assert.equal(projHigh.summary.remainingPrincipal, projBase.summary.remainingPrincipal);
    assert.equal(projHigh.summary.totalInterestPaid, projBase.summary.totalInterestPaid);
    assert.equal(projHigh.summary.totalPrincipalPaid, projBase.summary.totalPrincipalPaid);
    assert.equal(projHigh.summary.projectedPayoffDate, projBase.summary.projectedPayoffDate);

    // Multi-account test: adding decoration sub-loan must NOT double-count monthly BAAC benefit
    const multiState = createDefaultMockState();
    const deco = createSubLoanTemplate('decoration', multiState.config);
    deco.scheduledPayments = {
      1: { installmentNumber: 1, isPaid: true, paidDate: '2026-08-25', totalPaid: 2_000, note: '' },
    };
    multiState.subLoans = [deco];

    const multiPortfolio = calculatePortfolioProjection(multiState, '2026-12-25');
    const multiEval = evaluateHousingBenefit({
      state: multiState,
      rows: multiPortfolio.rows,
      summary: multiPortfolio.summary,
      selectedAccountId: 'all',
      todayIso: '2026-12-25',
    });

    assert.equal(multiEval.summary.cumulativeBenefit, 13_200);
    assert.equal(multiEval.summary.totalLoanPaid, 96_000); // 94,000 main + 2,000 deco
    assert.equal(multiEval.summary.netOutOfPocket, 82_800);
    const decoRow = multiPortfolio.rows.find((r) => r.accountId === deco.id)!;
    assert.equal(multiEval.rowBenefitMap[decoRow.id].benefitAmount, 0);
    assert.equal(multiEval.rowBenefitMap[decoRow.id].ineligibleReason, 'sub_loan');
  });

  it('round-trips housingBenefit through zero-migration Supabase serialization, JSON backup, and exports BAAC columns in CSV', async () => {
    const { evaluateHousingBenefit } = await import('../condoloan/benefit.ts');
    const { calculatePortfolioProjection } = await import('../condoloan/engine.ts');

    const state = createDefaultMockState();
    state.housingBenefit = {
      enabled: true,
      rateHistory: [
        { id: 'r1', effectiveMonth: '2026-07', monthlyAmount: 3_300, note: 'อัตราเริ่มต้น' },
        { id: 'r2', effectiveMonth: '2027-04', monthlyAmount: 5_500, note: 'เลื่อนตำแหน่งระดับ 7' },
      ],
      monthlyClaimOverrides: { '2026-09': false },
    };

    // Dedicated metadata column Supabase round-trip
    const dbPayload = serializeLoanWorkspaceRow('user-baac', state);
    const restoredDb = deserializeLoanWorkspaceRow({
      condo_name: String(dbPayload.condo_name),
      initial_loan_amount: Number(dbPayload.initial_loan_amount),
      start_date: String(dbPayload.start_date),
      term_months: Number(dbPayload.term_months),
      scheduled_payment: Number(dbPayload.scheduled_payment),
      due_day: Number(dbPayload.due_day),
      refinance_milestone_months: Number(dbPayload.refinance_milestone_months),
      rate_schedule: dbPayload.rate_schedule,
      scheduled_payments: dbPayload.scheduled_payments,
      ad_hoc_payments: dbPayload.ad_hoc_payments,
      expenses: dbPayload.expenses,
      metadata: dbPayload.metadata,
      updated_at: state.updatedAt,
    });

    assert.ok(restoredDb?.housingBenefit);
    assert.equal(restoredDb.housingBenefit.enabled, true);
    assert.equal(restoredDb.housingBenefit.rateHistory.length, 2);
    assert.equal(restoredDb.housingBenefit.rateHistory[1].monthlyAmount, 5_500);
    assert.equal(restoredDb.housingBenefit.monthlyClaimOverrides['2026-09'], false);

    // JSON backup round-trip
    const jsonStr = serializeBackupJson(state);
    const restoredJson = validateAndNormalizeState(JSON.parse(jsonStr));
    assert.ok(restoredJson?.housingBenefit);
    assert.equal(restoredJson.housingBenefit.rateHistory.length, 2);
    assert.equal(restoredJson.housingBenefit.monthlyClaimOverrides['2026-09'], false);

    // CSV export includes BAAC columns when rowBenefitMap is provided
    const portfolio = calculatePortfolioProjection(state, '2026-12-25');
    const evalRes = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'main',
      todayIso: '2026-12-25',
    });
    const csv = exportScheduleToCsv(portfolio.rows.slice(0, 4), evalRes.rowBenefitMap);
    assert.ok(csv.includes('สวัสดิการ ธ.ก.ส. (บาท)'));
    assert.ok(csv.includes('จ่ายเองสุทธิ (บาท)'));
    assert.ok(csv.includes('3300.00'));
    assert.ok(csv.includes('7700.00'));
  });
});

describe('CondoLoan Principal vs Interest Crossover (จุดตัดเงินต้นชนะดอกเบี้ย)', () => {
  it('computes yearly breakdown and identifies crossover year when interest initially exceeds principal', async () => {
    const { buildAmortizationBreakdown, calculateLoanProjection } = await import(
      '../condoloan/engine.ts'
    );

    // High-interest loan where year 1 interest > principal, then crosses over later
    const state = createDefaultMockState();
    state.scheduledPayments = {};
    state.adHocPayments = [];
    state.config = {
      ...state.config,
      initialLoanAmount: 3_000_000,
      startDate: '2026-01-01',
      termMonths: 360,
      scheduledPayment: 18_500,
      dueDay: 25,
      rateSchedule: [
        { id: 'r1', label: 'คงที่ 5.8%', fromMonth: 1, toMonth: null, annualRate: 5.8 },
      ],
    };

    const proj = calculateLoanProjection(state, '2026-01-02');
    const breakdown = buildAmortizationBreakdown(proj.rows);

    assert.ok(breakdown.yearlyPoints.length >= 20);
    assert.equal(breakdown.alreadyPrincipalAheadFromStart, false);
    assert.equal(breakdown.yearlyPoints[0].isPrincipalAhead, false);
    assert.ok(breakdown.crossoverYear !== null);
    assert.ok(breakdown.crossoverYear.year > 2026);
    assert.equal(breakdown.crossoverYear.isPrincipalAhead, true);
    assert.ok(breakdown.crossoverInstallment !== null);
    assert.ok(breakdown.crossoverInstallment.principalPaid > breakdown.crossoverInstallment.interestPaid);
    assert.ok(
      Math.abs(breakdown.lifetimePrincipalPercent + breakdown.lifetimeInterestPercent - 100) < 0.2
    );
  });

  it('detects alreadyPrincipalAheadFromStart when low promo rate + extra payments put principal ahead from year 1', async () => {
    const { buildAmortizationBreakdown, calculatePortfolioProjection } = await import(
      '../condoloan/engine.ts'
    );

    const state = createDefaultMockState();
    const portfolio = calculatePortfolioProjection(state, '2026-12-25');
    const breakdown = buildAmortizationBreakdown(portfolio.rows);

    assert.ok(breakdown.yearlyPoints.length > 0);
    assert.equal(breakdown.alreadyPrincipalAheadFromStart, true);
    assert.equal(breakdown.crossoverYear?.year, breakdown.yearlyPoints[0].year);
  });
});

describe('CondoLoan Bank Receipt Quick Fill Parser', () => {
  it('accurately parses the Thai bank 2-column e-Receipt in row-by-row copy-paste order', async () => {
    const { parseBankReceiptText } = await import('../condoloan/receipt-parser.ts');

    const rowByRowText = `
บัญชีเงินกู้เลขที่ 100150018116 สกุลเงิน THB
สาขา สาขาประดิพัทธ์ 13 ประเภทเงินกู้ 7710 สินเชื่อที่อยู่อาศัยอัตราดอกเบี้ยพิเศษ
สรุปยอดคงเหลือหลังชำระ รายละเอียดการชำระเงินกู้
จำนวนต้นเงิน 1,429,719.41 จำนวนต้นเงิน 3,306.70
ดอกเบี้ย 0.00 ดอกเบี้ย 2,693.30
ดอกเบี้ยผิดนัด 0.00 ดอกเบี้ยผิดนัด 0.00
ค่าธรรมเนียม / เบี้ยปรับ 0.00 ค่าธรรมเนียม / เบี้ยปรับ 0.00
รวมจำนวนเงินที่ชำระ 6,000.00
อัตราดอกเบี้ยที่ใช้คำนวณในใบเสร็จรับเงินชำระหนี้เงินกู้(ร้อยละต่อปี) 2.45000
ใบแจ้งหนี้งวดถัดไป
วงเงินกู้ 1,450,000.00 จำนวนต้นเงินคงเหลือ 1,429,719.41
ต้นเงิน 1,545.17
ดอกเบี้ย (คำนวณสิ้นสุด ณ วันที่ 03/01/2570) 3,454.83
รวมเงินที่ต้องชำระ 5,000.00
วันที่ชำระครั้งต่อไป 04/01/2570
ปัจจุบัน MRR เท่ากับร้อยละ 6.84500 ต่อปี , MLR เท่ากับร้อยละ 6.30000 ต่อปี
`;

    const parsed = parseBankReceiptText(rowByRowText);
    assert.equal(parsed.totalPaid, 6_000);
    assert.equal(parsed.principalPaid, 3_306.7);
    assert.equal(parsed.interestPaid, 2_693.3);
    assert.equal(parsed.remainingPrincipal, 1_429_719.41);
    assert.equal(parsed.annualRate, 2.45);
    assert.equal(parsed.accountNumber, '100150018116');
    assert.equal(parsed.nextDueDate, '2027-01-04');
    assert.equal(parsed.nextDueAmount, 5_000);
    assert.equal(parsed.nextDuePrincipal, 1_545.17);
    assert.equal(parsed.nextDueInterest, 3_454.83);
    assert.equal(parsed.mrrRate, 6.845);
    assert.equal(parsed.mlrRate, 6.3);
    assert.equal(parsed.mathVerified, true);
  });

  it('accurately parses the same Thai bank e-Receipt in column-by-column PDF copy-paste order and Thai digits', async () => {
    const { parseBankReceiptText } = await import('../condoloan/receipt-parser.ts');

    const colByColText = `
วันที่ชำระ ๐๔/๑๒/๒๕๖๙
สรุปยอดคงเหลือหลังชำระ
จำนวนต้นเงิน 1,429,719.41
ดอกเบี้ย 0.00
ดอกเบี้ยผิดนัด 0.00
ค่าธรรมเนียม / เบี้ยปรับ 0.00
รายละเอียดการชำระเงินกู้
จำนวนต้นเงิน 3,306.70
ดอกเบี้ย 2,693.30
ดอกเบี้ยผิดนัด 0.00
ค่าธรรมเนียม / เบี้ยปรับ 0.00
รวมจำนวนเงินที่ชำระ 6,000.00
อัตราดอกเบี้ยที่ใช้คำนวณในใบเสร็จรับเงินชำระหนี้เงินกู้(ร้อยละต่อปี) 2.45000
ใบแจ้งหนี้งวดถัดไป
รวมเงินที่ต้องชำระ 5,000.00
วันที่ชำระครั้งต่อไป 04/01/2570
`;

    const parsed = parseBankReceiptText(colByColText);
    assert.equal(parsed.paidDate, '2026-12-04');
    assert.equal(parsed.totalPaid, 6_000);
    assert.equal(parsed.principalPaid, 3_306.7);
    assert.equal(parsed.interestPaid, 2_693.3);
    assert.equal(parsed.remainingPrincipal, 1_429_719.41);
    assert.equal(parsed.annualRate, 2.45);
    assert.equal(parsed.nextDueDate, '2027-01-04');
    assert.equal(parsed.mathVerified, true);
  });

  it('parses generic Thai mobile banking slip / SMS payment text', async () => {
    const { parseBankReceiptText } = await import('../condoloan/receipt-parser.ts');

    const smsText =
      'ชำระสินเชื่อบ้าน วันที่ 25 พ.ย. 2569 ยอดชำระ 15,000.00 บาท เงินต้น 10,200.50 บาท ดอกเบี้ย 4,799.50 บาท เงินต้นคงเหลือ 1,850,000.00 บาท';
    const parsed = parseBankReceiptText(smsText);

    assert.equal(parsed.paidDate, '2026-11-25');
    assert.equal(parsed.totalPaid, 15_000);
    assert.equal(parsed.principalPaid, 10_200.5);
    assert.equal(parsed.interestPaid, 4_799.5);
    assert.equal(parsed.remainingPrincipal, 1_850_000);
    assert.equal(parsed.mathVerified, true);
  });
});

describe('CondoLoan Annual Report & Document Vault Metadata', () => {
  it('builds accurate annual loan report for actual-only vs include-projected and exports CSV', async () => {
    const { buildAnnualLoanReport, exportAnnualReportToCsv, getAvailableReportYears } =
      await import('../condoloan/report.ts');
    const { calculatePortfolioProjection } = await import('../condoloan/engine.ts');
    const { evaluateHousingBenefit } = await import('../condoloan/benefit.ts');

    const state = createDefaultMockState();
    const portfolio = calculatePortfolioProjection(state, '2026-12-25');
    const benefitEval = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'all',
      todayIso: '2026-12-25',
    });

    const years = getAvailableReportYears(state, portfolio, '2026-12-25');
    assert.ok(years.includes(2026));

    const actualReport = buildAnnualLoanReport({
      state,
      year: 2026,
      includeProjected: false,
      portfolio,
      benefitEvaluation: benefitEval,
      todayIso: '2026-12-25',
    });

    assert.equal(actualReport.year, 2026);
    assert.equal(actualReport.beYear, 2569);
    assert.equal(actualReport.paidPaymentsCount, 5); // 4 scheduled + 1 ad-hoc in mock data
    assert.equal(actualReport.projectedPaymentsCount, 0);
    assert.equal(actualReport.totalHousingBenefit, 13_200);
    assert.equal(actualReport.netLoanOutOfPocket, actualReport.totalLoanPaid - 13_200);
    assert.equal(
      actualReport.netTotalOwnershipCost,
      actualReport.grossTotalOwnershipCost - actualReport.totalHousingBenefit
    );
    assert.equal(actualReport.monthlyRows.length, 12);

    const projectedReport = buildAnnualLoanReport({
      state,
      year: 2026,
      includeProjected: true,
      portfolio,
      benefitEvaluation: benefitEval,
      todayIso: '2026-12-25',
    });
    assert.ok(projectedReport.paymentsCount > actualReport.paymentsCount);
    assert.ok(projectedReport.totalLoanPaid > actualReport.totalLoanPaid);

    const csv = exportAnnualReportToCsv(actualReport);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('2569'));
    assert.ok(csv.includes('สวัสดิการ ธ.ก.ส.'));
  });

  it('round-trips CondoDocument vault entries in metadata and parses workspace revision helpers', async () => {
    const { extractWorkspaceRevision, isMissingColumnError } = await import(
      '../condoloan/storage.ts'
    );

    const state = createDefaultMockState();
    state.documents = [
      {
        id: 'doc-1',
        title: 'ใบเสร็จงวดที่ 1',
        category: 'receipt',
        fileName: 'receipt-01.pdf',
        mimeType: 'application/pdf',
        fileSize: 245_120,
        storagePath: 'user-1/2026/receipt-01.pdf',
        documentDate: '2026-08-25',
        linkedAccountId: 'main',
        linkedInstallmentNumber: 1,
        note: 'หักบัญชีอัตโนมัติ',
        uploadedAt: '2026-08-25T10:00:00.000Z',
      },
    ];

    const payload = serializeLoanWorkspaceRow('user-1', state, { revision: 7 });
    const restored = deserializeLoanWorkspaceRow({
      condo_name: String(payload.condo_name),
      initial_loan_amount: Number(payload.initial_loan_amount),
      start_date: String(payload.start_date),
      term_months: Number(payload.term_months),
      scheduled_payment: Number(payload.scheduled_payment),
      due_day: Number(payload.due_day),
      refinance_milestone_months: Number(payload.refinance_milestone_months),
      rate_schedule: payload.rate_schedule,
      scheduled_payments: payload.scheduled_payments,
      ad_hoc_payments: payload.ad_hoc_payments,
      expenses: payload.expenses,
      metadata: payload.metadata,
      revision: Number(payload.revision),
      updated_at: state.updatedAt,
    });

    assert.ok(restored?.documents);
    assert.equal(restored.documents.length, 1);
    assert.equal(restored.documents[0].title, 'ใบเสร็จงวดที่ 1');
    assert.equal(restored.documents[0].linkedInstallmentNumber, 1);
    assert.equal(extractWorkspaceRevision({ revision: 7 }), 7);
    assert.equal(extractWorkspaceRevision({ revision: null }), null);
    assert.equal(isMissingColumnError('column "metadata" does not exist'), true);
    assert.equal(
      isMissingColumnError("Could not find the 'metadata' column of 'loan_workspaces' in the schema cache"),
      true
    );
    assert.equal(isMissingColumnError('duplicate key value violates unique constraint'), false);
  });
});

function buildMinimalTextPdf(lines: string[]): Uint8Array {
  const escapedLines = lines.map((line) =>
    line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );
  const contentOps = [
    'BT',
    '/F1 11 Tf',
    '50 760 Td',
    '16 TL',
    ...escapedLines.map((l, idx) => (idx === 0 ? `(${l}) Tj` : `T* (${l}) Tj`)),
    'ET',
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(contentOps, 'utf8')} >>\nstream\n${contentOps}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf, 'utf8'));
}

describe('CondoLoan Hybrid Receipt Scanner (PDF Text + Gemini Vision)', () => {
  it('reconstructs 2-column PDF text coordinates into row-by-row lines and parses accurately', async () => {
    const { reconstructPdfLinesFromItems, isPdfParseSufficient } = await import(
      '../server/receipt-scanner.ts'
    );
    const { parseBankReceiptText } = await import('../condoloan/receipt-parser.ts');

    const lines = reconstructPdfLinesFromItems([
      [
        { str: 'รายละเอียดการชำระเงินกู้', x: 320, y: 700 },
        { str: 'สรุปยอดคงเหลือหลังชำระ', x: 50, y: 700 },
        { str: 'จำนวนต้นเงิน 3,306.70', x: 320, y: 680 },
        { str: 'จำนวนต้นเงิน 1,429,719.41', x: 50, y: 680 },
        { str: 'ดอกเบี้ย 2,693.30', x: 320, y: 660 },
        { str: 'ดอกเบี้ย 0.00', x: 50, y: 660 },
        { str: 'รวมจำนวนเงินที่ชำระ 6,000.00', x: 320, y: 620 },
      ],
    ]);

    const parsed = parseBankReceiptText(lines);
    assert.equal(parsed.totalPaid, 6_000);
    assert.equal(parsed.principalPaid, 3_306.7);
    assert.equal(parsed.interestPaid, 2_693.3);
    assert.equal(parsed.remainingPrincipal, 1_429_719.41);
    assert.equal(parsed.mathVerified, true);
    assert.equal(isPdfParseSufficient(parsed), true);
  });

  it('normalizes Gemini Vision JSON including BE dates, missing field derivation, and math mismatch warnings', async () => {
    const { normalizeGeminiReceiptJson } = await import('../server/receipt-scanner.ts');

    // Full matching response with Buddhist Era date
    const ok = normalizeGeminiReceiptJson({
      paidDate: '04/12/2569',
      totalPaid: 6000,
      principalPaid: 3306.7,
      interestPaid: 2693.3,
      remainingPrincipal: 1429719.41,
      annualRate: 2.45,
      accountNumber: '100150018116',
      nextDueDate: '04/01/2570',
      nextDueAmount: 5000,
    });
    assert.equal(ok.paidDate, '2026-12-04');
    assert.equal(ok.nextDueDate, '2027-01-04');
    assert.equal(ok.mathVerified, true);
    assert.equal(ok.warnings.length, 0);

    // Derives principalPaid when only totalPaid + interestPaid are given
    const derived = normalizeGeminiReceiptJson({
      totalPaid: '15,000.00',
      interestPaid: '4,250.50',
    });
    assert.equal(derived.principalPaid, 10_749.5);
    assert.equal(derived.mathVerified, true);

    // Warns when principal + interest != totalPaid
    const mismatch = normalizeGeminiReceiptJson({
      totalPaid: 6000,
      principalPaid: 4000,
      interestPaid: 2500,
    });
    assert.equal(mismatch.mathVerified, false);
    assert.equal(mismatch.warnings.length, 1);
  });

  it('extracts selectable text from PDF directly (free, no AI call) and uses Gemini Vision for images', async () => {
    const { scanReceiptFile } = await import('../server/receipt-scanner.ts');

    // 1. Selectable-text PDF should succeed via pdf_text without calling fetchImpl at all
    const pdfBytes = buildMinimalTextPdf([
      'Date 2026-12-04',
      'Principal 3,306.70',
      'Interest 2,693.30',
      'Total Paid 6,000.00',
      'Remaining Balance 1,429,719.41',
    ]);
    let aiCalled = false;
    const mockFetch: typeof fetch = async () => {
      aiCalled = true;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      paidDate: '2026-12-04',
                      totalPaid: 6000,
                      principalPaid: 3306.7,
                      interestPaid: 2693.3,
                      remainingPrincipal: 1429719.41,
                      annualRate: 2.45,
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const pdfScan = await scanReceiptFile({
      buffer: pdfBytes,
      mimeType: 'application/pdf',
      fileName: 'receipt-dec.pdf',
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });
    assert.equal(pdfScan.ok, true);
    assert.equal(pdfScan.method, 'pdf_text');
    assert.equal(aiCalled, false);
    assert.equal(pdfScan.parsed?.totalPaid, 6_000);
    assert.equal(pdfScan.parsed?.interestPaid, 2_693.3);
    assert.equal(pdfScan.parsed?.mathVerified, true);

    // 2. Image without GEMINI_API_KEY returns clear aiVisionConfigured: false guidance
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const noKeyScan = await scanReceiptFile({
      buffer: fakePng,
      mimeType: 'image/png',
      fileName: 'receipt.png',
      apiKey: '',
    });
    assert.equal(noKeyScan.ok, false);
    assert.equal(noKeyScan.aiVisionConfigured, false);
    assert.match(noKeyScan.error ?? '', /GEMINI_API_KEY/);

    // 3. Image with GEMINI_API_KEY calls Gemini Vision and returns structured verified values
    const imgScan = await scanReceiptFile({
      buffer: fakePng,
      mimeType: 'image/png',
      fileName: 'receipt.png',
      apiKey: 'test-key',
      fetchImpl: mockFetch,
    });
    assert.equal(imgScan.ok, true);
    assert.equal(imgScan.method, 'gemini_vision');
    assert.equal(aiCalled, true);
    assert.equal(imgScan.parsed?.totalPaid, 6_000);
    assert.equal(imgScan.parsed?.principalPaid, 3_306.7);
    assert.equal(imgScan.parsed?.interestPaid, 2_693.3);
    assert.equal(imgScan.parsed?.remainingPrincipal, 1_429_719.41);
    assert.equal(imgScan.parsed?.mathVerified, true);

    // 4. Automatically falls back when a deprecated/unavailable model returns HTTP 404
    const calledModels: string[] = [];
    const fallbackFetch: typeof fetch = async (input) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const match = /\/models\/([^:]+):generateContent/.exec(urlStr);
      const modelCalled = match ? decodeURIComponent(match[1]) : '';
      calledModels.push(modelCalled);
      if (modelCalled === 'gemini-2.5-flash') {
        return new Response(
          JSON.stringify({
            error: {
              message: 'This model models/gemini-2.5-flash is no longer available to new users.',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      totalPaid: 6000,
                      principalPaid: 3306.7,
                      interestPaid: 2693.3,
                      remainingPrincipal: 1429719.41,
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const fallbackScan = await scanReceiptFile({
      buffer: fakePng,
      mimeType: 'image/png',
      fileName: 'receipt.png',
      apiKey: 'test-key',
      model: 'gemini-2.5-flash',
      fetchImpl: fallbackFetch,
    });
    assert.equal(fallbackScan.ok, true);
    assert.equal(fallbackScan.method, 'gemini_vision');
    assert.equal(fallbackScan.model, 'gemini-3.5-flash-lite');
    assert.deepEqual(calledModels, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
    assert.equal(fallbackScan.parsed?.totalPaid, 6_000);
    assert.equal(fallbackScan.parsed?.mathVerified, true);
  });

  it('detects password-protected PDFs, rejects wrong passwords, and unlocks with the correct password without calling AI', async () => {
    const { createHash } = await import('node:crypto');
    const { scanReceiptFile } = await import('../server/receipt-scanner.ts');

    const rc4 = (key: Uint8Array, data: Uint8Array): Uint8Array => {
      const s = new Uint8Array(256);
      for (let i = 0; i < 256; i += 1) s[i] = i;
      let j = 0;
      for (let i = 0; i < 256; i += 1) {
        j = (j + s[i] + key[i % key.length]) & 0xff;
        const tmp = s[i];
        s[i] = s[j];
        s[j] = tmp;
      }
      const out = new Uint8Array(data.length);
      let i = 0;
      j = 0;
      for (let k = 0; k < data.length; k += 1) {
        i = (i + 1) & 0xff;
        j = (j + s[i]) & 0xff;
        const tmp = s[i];
        s[i] = s[j];
        s[j] = tmp;
        out[k] = data[k] ^ s[(s[i] + s[j]) & 0xff];
      }
      return out;
    };

    const buildEncryptedTextPdf = (lines: string[], userPassword: string): Uint8Array => {
      const pad = Buffer.from(
        '28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a',
        'hex'
      );
      const padPw = (pw: string) =>
        Buffer.concat([Buffer.from(pw, 'latin1'), pad]).subarray(0, 32);
      const paddedUser = padPw(userPassword);
      const ownerKey = createHash('md5').update(paddedUser).digest().subarray(0, 5);
      const oVal = Buffer.from(rc4(ownerKey, paddedUser));
      const pVal = -4;
      const pBuf = Buffer.alloc(4);
      pBuf.writeInt32LE(pVal, 0);
      const fileId = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
      const fileKey = createHash('md5')
        .update(Buffer.concat([paddedUser, oVal, pBuf, fileId]))
        .digest()
        .subarray(0, 5);
      const uVal = Buffer.from(rc4(fileKey, pad));

      const escapedLines = lines.map((line) =>
        line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
      );
      const contentPlain = Buffer.from(
        [
          'BT',
          '/F1 11 Tf',
          '50 760 Td',
          '16 TL',
          ...escapedLines.map((l, idx) => (idx === 0 ? `(${l}) Tj` : `T* (${l}) Tj`)),
          'ET',
        ].join('\n'),
        'utf8'
      );
      const obj5Key = createHash('md5')
        .update(Buffer.concat([fileKey, Buffer.from([5, 0, 0, 0, 0])]))
        .digest()
        .subarray(0, 10);
      const contentEnc = Buffer.from(rc4(obj5Key, contentPlain));

      const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
      const offsets: number[] = [0];
      let cursor = chunks[0].length;
      const pushObj = (buf: Buffer) => {
        offsets.push(cursor);
        chunks.push(buf);
        cursor += buf.length;
      };

      pushObj(Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'));
      pushObj(Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'));
      pushObj(
        Buffer.from(
          '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
          'latin1'
        )
      );
      pushObj(
        Buffer.from(
          '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
          'latin1'
        )
      );
      pushObj(
        Buffer.concat([
          Buffer.from(`5 0 obj\n<< /Length ${contentEnc.length} >>\nstream\n`, 'latin1'),
          contentEnc,
          Buffer.from('\nendstream\nendobj\n', 'latin1'),
        ])
      );
      pushObj(
        Buffer.from(
          `6 0 obj\n<< /Filter /Standard /V 1 /R 2 /P ${pVal} /O <${oVal.toString('hex')}> /U <${uVal.toString('hex')}> >>\nendobj\n`,
          'latin1'
        )
      );

      const xrefOffset = cursor;
      let trailer = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
      for (let i = 1; i < offsets.length; i += 1) {
        trailer += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
      }
      trailer += `trailer\n<< /Size ${offsets.length} /Root 1 0 R /Encrypt 6 0 R /ID [<${fileId.toString('hex')}> <${fileId.toString('hex')}>] >>\nstartxref\n${xrefOffset}\n%%EOF`;
      chunks.push(Buffer.from(trailer, 'latin1'));
      return new Uint8Array(Buffer.concat(chunks));
    };

    const encryptedPdf = buildEncryptedTextPdf(
      [
        'Date 2026-12-04',
        'Principal 3,306.70',
        'Interest 2,693.30',
        'Total Paid 6,000.00',
        'Remaining Balance 1,429,719.41',
      ],
      '15082535'
    );

    let aiCalled = false;
    const guardFetch: typeof fetch = async () => {
      aiCalled = true;
      throw new Error('Should not call AI for locked/unlocked encrypted PDF');
    };

    // 1. No password -> prompts needsPassword cleanly without calling AI
    const noPw = await scanReceiptFile({
      buffer: encryptedPdf,
      mimeType: 'application/pdf',
      fileName: 'email-receipt.pdf',
      apiKey: 'test-key',
      fetchImpl: guardFetch,
    });
    assert.equal(noPw.ok, false);
    assert.equal(noPw.needsPassword, true);
    assert.equal(noPw.passwordIncorrect, false);
    assert.equal(noPw.wasEncryptedPdf, true);
    assert.equal(aiCalled, false);

    // 2. Wrong password -> prompts passwordIncorrect cleanly
    const wrongPw = await scanReceiptFile({
      buffer: encryptedPdf,
      mimeType: 'application/pdf',
      fileName: 'email-receipt.pdf',
      pdfPassword: 'wrong-password',
      apiKey: 'test-key',
      fetchImpl: guardFetch,
    });
    assert.equal(wrongPw.ok, false);
    assert.equal(wrongPw.needsPassword, true);
    assert.equal(wrongPw.passwordIncorrect, true);
    assert.equal(aiCalled, false);

    // 3. Correct password -> unlocks and parses via free pdf_text without calling AI
    const unlocked = await scanReceiptFile({
      buffer: encryptedPdf,
      mimeType: 'application/pdf',
      fileName: 'email-receipt.pdf',
      pdfPassword: '15082535',
      apiKey: 'test-key',
      fetchImpl: guardFetch,
    });
    assert.equal(unlocked.ok, true);
    assert.equal(unlocked.method, 'pdf_text');
    assert.equal(unlocked.wasEncryptedPdf, true);
    assert.equal(aiCalled, false);
    assert.equal(unlocked.parsed?.totalPaid, 6_000);
    assert.equal(unlocked.parsed?.principalPaid, 3_306.7);
    assert.equal(unlocked.parsed?.interestPaid, 2_693.3);
    assert.equal(unlocked.parsed?.remainingPrincipal, 1_429_719.41);
    assert.equal(unlocked.parsed?.mathVerified, true);
  });
});

describe('CondoLoan AI Payoff Advisor & Financial Profile', () => {
  it('normalizes and clamps financial profiles and round-trips through metadata & legacy storage rows', () => {
    assert.equal(normalizeFinancialProfile(null), undefined);
    assert.equal(normalizeFinancialProfile([]), undefined);

    const dirtyProfile = normalizeFinancialProfile({
      monthlySalary: 65_000,
      monthlyFixedExpenses: -500,
      currentEmergencyFund: 180_000,
      targetEmergencyMonths: 40,
      maxDsrPercent: 120,
      annualBonuses: [
        { id: 'b1', label: 'โบนัสปลายปี', amount: 120_000, month: 15 },
        { id: 'b2', label: 'โบนัสกลางปี', amount: 40_000, month: 6 },
      ],
      otherIncomes: [
        { id: 'o1', label: 'OT รายเดือน', amount: 5_000, frequency: 'monthly', month: 3 },
        { id: 'o2', label: 'เงินปันผล', amount: 25_000, frequency: 'annual', month: 4 },
        { id: 'o3', label: 'ขายของมือสอง', amount: 30_000, frequency: 'one_time', month: 9 },
      ],
      marginalTaxRatePercent: 17, // snaps to 15
      expectedInvestmentReturnPercent: 30, // clamps to 25
      goalPriority: 'wealth_max',
      maxBonusAllocationPercent: 150, // clamps to 100
      includeHousingBenefitInCashflow: true,
      updatedAt: '2026-12-30T03:00:00.000Z',
    });

    assert.ok(dirtyProfile);
    assert.equal(dirtyProfile.monthlyFixedExpenses, 0);
    assert.equal(dirtyProfile.targetEmergencyMonths, 24);
    assert.equal(dirtyProfile.maxDsrPercent, 80);
    assert.equal(dirtyProfile.annualBonuses[0].month, 12);
    assert.equal(dirtyProfile.otherIncomes[0].month, null);
    assert.equal(dirtyProfile.marginalTaxRatePercent, 15);
    assert.equal(dirtyProfile.expectedInvestmentReturnPercent, 25);
    assert.equal(dirtyProfile.maxBonusAllocationPercent, 100);
    assert.equal(dirtyProfile.goalPriority, 'wealth_max');

    const base = createDefaultMockState();
    const withProfile: CondoLoanState = {
      ...base,
      financialProfile: dirtyProfile,
    };

    const validated = validateAndNormalizeState(JSON.parse(serializeBackupJson(withProfile)));
    assert.ok(validated?.financialProfile);
    assert.equal(validated.financialProfile.monthlySalary, 65_000);
    assert.equal(validated.financialProfile.annualBonuses.length, 2);

    // Round-trip metadata mode
    const metaPayload = serializeLoanWorkspaceRow('user-1', withProfile, {
      mode: 'metadata',
      revision: 3,
    });
    const metaRestored = deserializeLoanWorkspaceRow({
      condo_name: String(metaPayload.condo_name),
      initial_loan_amount: Number(metaPayload.initial_loan_amount),
      start_date: String(metaPayload.start_date),
      term_months: Number(metaPayload.term_months),
      scheduled_payment: Number(metaPayload.scheduled_payment),
      due_day: Number(metaPayload.due_day),
      refinance_milestone_months: Number(metaPayload.refinance_milestone_months),
      rate_schedule: metaPayload.rate_schedule,
      scheduled_payments: metaPayload.scheduled_payments,
      ad_hoc_payments: metaPayload.ad_hoc_payments,
      expenses: metaPayload.expenses,
      metadata: metaPayload.metadata,
      revision: Number(metaPayload.revision),
    });
    assert.deepEqual(metaRestored?.financialProfile, dirtyProfile);

    // Round-trip legacy __configMeta mode
    const legacyPayload = serializeLoanWorkspaceRow('user-1', withProfile, { mode: 'legacy' });
    const legacyRestored = deserializeLoanWorkspaceRow({
      condo_name: String(legacyPayload.condo_name),
      initial_loan_amount: Number(legacyPayload.initial_loan_amount),
      start_date: String(legacyPayload.start_date),
      term_months: Number(legacyPayload.term_months),
      scheduled_payment: Number(legacyPayload.scheduled_payment),
      due_day: Number(legacyPayload.due_day),
      refinance_milestone_months: Number(legacyPayload.refinance_milestone_months),
      rate_schedule: legacyPayload.rate_schedule,
      scheduled_payments: legacyPayload.scheduled_payments,
      ad_hoc_payments: legacyPayload.ad_hoc_payments,
      expenses: legacyPayload.expenses,
    });
    assert.deepEqual(legacyRestored?.financialProfile, dirtyProfile);
  });

  it('estimates Thai Personal Income Tax brackets accurately across all tiers', () => {
    assert.equal(estimateThaiMarginalTaxRate(250_000, 0), 0);
    assert.equal(estimateThaiMarginalTaxRate(400_000, 0), 5);
    assert.equal(estimateThaiMarginalTaxRate(600_000, 0), 10);
    assert.equal(estimateThaiMarginalTaxRate(800_000, 0), 15);
    assert.equal(estimateThaiMarginalTaxRate(1_100_000, 0), 20);
    assert.equal(estimateThaiMarginalTaxRate(1_800_000, 50_000), 25);
    assert.equal(estimateThaiMarginalTaxRate(3_500_000, 100_000), 30);
    assert.equal(estimateThaiMarginalTaxRate(6_000_000, 100_000), 35);
    // Mortgage deduction lowers bracket when crossing threshold
    assert.equal(estimateThaiMarginalTaxRate(520_000, 60_000), 5);
  });

  it('applies multi-month bonuses, fires one-time lump sums exactly once, and respects the ฿100,000 deductible-only tax cap', () => {
    const base = createDefaultMockState();
    const stateWithSubLoan: CondoLoanState = {
      ...base,
      config: {
        ...base.config,
        initialLoanAmount: 3_000_000,
        startDate: '2026-01-01',
        firstDueDate: '2026-02-01',
        dueDay: 1,
        scheduledPayment: 20_000,
        termMonths: 360,
        rateSchedule: [
          { id: 't1', label: 'คงที่ 4.5%', fromMonth: 1, toMonth: null, annualRate: 4.5 },
        ],
      },
      scheduledPayments: {},
      adHocPayments: [],
      subLoans: [
        {
          id: 'sub-deco-1',
          category: 'decoration',
          name: 'สินเชื่อตกแต่ง',
          taxDeductible: false,
          config: {
            condoName: base.config.condoName,
            initialLoanAmount: 300_000,
            startDate: '2026-01-01',
            firstDueDate: '2026-02-01',
            dueDay: 1,
            scheduledPayment: 3_000,
            termMonths: 180,
            refinanceMilestoneMonths: 36,
            dayCountBasis: '365',
            rateSchedule: [
              { id: 'sd1', label: 'MRR', fromMonth: 1, toMonth: null, annualRate: 6.5 },
            ],
          },
          scheduledPayments: {},
          adHocPayments: [],
        },
      ],
    };

    const annualOnlyRun = simulateFlexiblePayoffPlan(
      stateWithSubLoan,
      {
        extraMonthly: 0,
        lumpSumRules: [
          { month: 6, amount: 50_000 },
          { month: 12, amount: 50_000 },
        ],
        strategy: 'avalanche',
        rolloverFreedPayment: true,
      },
      '2026-01-15'
    );

    const withOneTimeRun = simulateFlexiblePayoffPlan(
      stateWithSubLoan,
      {
        extraMonthly: 0,
        lumpSumRules: [
          { month: 6, amount: 50_000 },
          { month: 12, amount: 50_000 },
          { month: 3, amount: 100_000, oneTimeOnly: true },
        ],
        strategy: 'avalanche',
        rolloverFreedPayment: true,
      },
      '2026-01-15'
    );

    const recurringExtraRun = simulateFlexiblePayoffPlan(
      stateWithSubLoan,
      {
        extraMonthly: 0,
        lumpSumRules: [
          { month: 6, amount: 50_000 },
          { month: 12, amount: 50_000 },
          { month: 3, amount: 100_000, oneTimeOnly: false },
        ],
        strategy: 'avalanche',
        rolloverFreedPayment: true,
      },
      '2026-01-15'
    );

    // One-time lump sum only fires once -> saves more than annualOnly, much less than recurring every March
    assert.ok(withOneTimeRun.totalInterest < annualOnlyRun.totalInterest);
    assert.ok(recurringExtraRun.totalInterest < withOneTimeRun.totalInterest);

    // Check tax-deductible interest cap (main loan > ฿100k/yr -> capped at ฿100k) and separate non-deductible tracking
    const fullYearDeductible = annualOnlyRun.yearlyDeductibleInterest[2027];
    const fullYearNonDeductible = annualOnlyRun.yearlyNonDeductibleInterest[2027];
    assert.equal(fullYearDeductible, TAX_DEDUCTION_CAP_THB);
    assert.ok(fullYearNonDeductible > 0);
    // Specifically verify March lump sum only showed up in 2026 for oneTimeOnly, not 2027
    const march2026Extra = withOneTimeRun.futureMonthlyCashflows.find((f) => f.ym === '2026-03')?.extraApplied ?? 0;
    const march2027Extra = withOneTimeRun.futureMonthlyCashflows.find((f) => f.ym === '2027-03')?.extraApplied ?? 0;
    assert.equal(march2026Extra, 100_000);
    assert.equal(march2027Extra, 0);
  });

  it('integrates housingBenefit, handles edge cases, and maintains Payoff vs Invest monotonicity', () => {
    const base = createDefaultMockState();
    const state: CondoLoanState = {
      ...base,
      config: {
        ...base.config,
        initialLoanAmount: 2_000_000,
        startDate: '2026-01-01',
        firstDueDate: '2026-02-01',
        dueDay: 1,
        scheduledPayment: 12_000,
        termMonths: 360,
        rateSchedule: [
          { id: 'r1', label: 'คงที่ 5%', fromMonth: 1, toMonth: null, annualRate: 5.0 },
        ],
      },
      scheduledPayments: {},
      adHocPayments: [],
      housingBenefit: {
        enabled: true,
        rateHistory: [
          { id: 'hb1', effectiveMonth: '2026-01', monthlyAmount: 3_000, note: 'เริ่มต้น' },
        ],
        monthlyClaimOverrides: {},
      },
    };

    const profileBase: FinancialProfile = {
      ...createDefaultFinancialProfile(),
      monthlySalary: 60_000,
      monthlyFixedExpenses: 20_000,
      currentEmergencyFund: 250_000,
      targetEmergencyMonths: 6,
      maxDsrPercent: 45,
      annualBonuses: [{ id: 'b1', label: 'โบนัสปลายปี', amount: 80_000, month: 12 }],
      marginalTaxRatePercent: 20,
      expectedInvestmentReturnPercent: 2.0, // Below 4.0% after-tax mortgage rate
      goalPriority: 'balanced',
      maxBonusAllocationPercent: 60,
      includeHousingBenefitInCashflow: true,
    };

    const withBenefit = evaluatePayoffAdvisor(state, profileBase, '2026-01-15');
    const withoutBenefit = evaluatePayoffAdvisor(
      state,
      { ...profileBase, includeHousingBenefitInCashflow: false },
      '2026-01-15'
    );

    assert.equal(withBenefit.cashflow.housingBenefitMonthly, 3_000);
    assert.equal(withoutBenefit.cashflow.housingBenefitMonthly, 0);
    assert.equal(
      withBenefit.cashflow.netMonthlyLoanOutOfPocket,
      withoutBenefit.cashflow.netMonthlyLoanOutOfPocket - 3_000
    );
    assert.ok(withBenefit.cashflow.safeMaxMonthlyExtra > withoutBenefit.cashflow.safeMaxMonthlyExtra);
    assert.equal(withBenefit.scenarios.length, 4); // includes bonus_only

    // Payoff vs Invest monotonicity check
    const lowReturnBalanced = withBenefit.scenarios.find((s) => s.id === 'balanced')!;
    assert.equal(lowReturnBalanced.investComparison.wealthWinner, 'payoff_100');
    assert.ok(lowReturnBalanced.investComparison.netAdvantagePayoffVsInvest > 0);
    const beRate = lowReturnBalanced.investComparison.breakEvenInvestmentReturnPercent;
    assert.ok(beRate > 2.5 && beRate < 6.0, `Unexpected break-even rate: ${beRate}`);

    const highReturnAnalysis = evaluatePayoffAdvisor(
      state,
      { ...profileBase, expectedInvestmentReturnPercent: beRate + 4.0 },
      '2026-01-15'
    );
    const highReturnBalanced = highReturnAnalysis.scenarios.find((s) => s.id === 'balanced')!;
    assert.equal(highReturnBalanced.investComparison.wealthWinner, 'invest_100');
    assert.ok(highReturnBalanced.investComparison.netAdvantagePayoffVsInvest < 0);

    // At break-even rate, payoff_100 and invest_100 net wealth converge closely
    const atBeAnalysis = evaluatePayoffAdvisor(
      state,
      { ...profileBase, expectedInvestmentReturnPercent: beRate },
      '2026-01-15'
    );
    const atBeBalanced = atBeAnalysis.scenarios.find((s) => s.id === 'balanced')!;
    const spreadRatio =
      Math.abs(atBeBalanced.investComparison.netAdvantagePayoffVsInvest) /
      Math.max(1, atBeBalanced.investComparison.payoff100.netWealthAtHorizon);
    assert.ok(spreadRatio < 0.02, `Expected convergence near break-even, got ratio ${spreadRatio}`);

    // Tight/zero free cashflow edge case
    const tightAnalysis = evaluatePayoffAdvisor(
      state,
      { ...profileBase, monthlySalary: 25_000, monthlyFixedExpenses: 22_000, annualBonuses: [] },
      '2026-01-15'
    );
    assert.equal(tightAnalysis.cashflow.safeMaxMonthlyExtra, 0);
    assert.equal(tightAnalysis.scenarios.length, 3); // bonus_only omitted when no bonuses
    assert.ok(tightAnalysis.scenarios.every((s) => Number.isFinite(s.netInterestSavedAfterTax)));

    // Already paid off loan edge case
    const paidOffState: CondoLoanState = {
      ...state,
      scheduledPayments: {
        1: {
          installmentNumber: 1,
          isPaid: true,
          paidDate: '2026-02-01',
          totalPaid: 2_500_000,
          note: 'ปิดบัญชี',
        },
      },
    };
    const paidOffAnalysis = evaluatePayoffAdvisor(paidOffState, profileBase, '2026-02-05');
    assert.equal(paidOffAnalysis.isAlreadyPaidOff, true);
    assert.equal(paidOffAnalysis.cashflow.safeMaxMonthlyExtra, 0);
  });

  it('anonymizes Gemini payloads, parses structured AI responses, retries fallback models, and falls back to rule_based safely', async () => {
    const base = createDefaultMockState();
    const state: CondoLoanState = {
      ...base,
      config: { ...base.config, condoName: 'SECRET-CONDO-NAME-123' },
    };
    const profile: FinancialProfile = {
      ...createDefaultFinancialProfile(),
      monthlySalary: 70_000,
      monthlyFixedExpenses: 22_000,
      currentEmergencyFund: 100_000,
      annualBonuses: [{ id: 'b1', label: 'โบนัสลับบริษัท', amount: 100_000, month: 12 }],
    };

    const analysis = evaluatePayoffAdvisor(state, profile, '2026-08-01');
    const anonymized = buildAnonymizedAdvisorPayload(analysis, 'ควรโปะเพิ่มเท่าไหร่ดี');
    const serializedPayload = JSON.stringify(anonymized);
    assert.equal(serializedPayload.includes('SECRET-CONDO-NAME-123'), false);
    assert.equal(serializedPayload.includes('โบนัสลับบริษัท'), false);
    assert.equal(anonymized.userQuestion, 'ควรโปะเพิ่มเท่าไหร่ดี');

    // 1. No API key -> immediate rule_based fallback
    const noKeyRes = await generatePayoffAdviceWithGemini(analysis, { apiKey: '' });
    assert.equal(noKeyRes.ok, true);
    assert.equal(noKeyRes.source, 'rule_based');
    assert.equal(noKeyRes.aiConfigured, false);
    assert.ok(noKeyRes.narrative.actionSteps.length >= 2);

    // 2. HTTP 429 on primary model -> retries fallback model and parses structured JSON
    const calledModels: string[] = [];
    const mockFetchRetry: typeof fetch = async (input) => {
      const url = String(input);
      calledModels.push(url);
      if (calledModels.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: 'แนะนำแผนสมดุลพร้อมเติมเงินสำรอง',
                      recommendedPlanId: 'balanced',
                      executiveSummary: 'สรุปแผนโปะที่เหมาะกับรายได้ของคุณ',
                      actionSteps: [
                        {
                          title: 'เติมเงินสำรอง',
                          detail: 'เพิ่มเงินสำรองให้ครบเป้าหมายก่อนเร่งโปะเต็มที่',
                          timing: '3 เดือนแรก',
                          priority: 'high',
                        },
                        {
                          title: 'โปะเพิ่มรายเดือน',
                          detail: 'ตั้งโอนเพิ่มอัตโนมัติในวันเงินเดือนออก',
                          timing: 'ทุกเดือน',
                          priority: 'medium',
                        },
                      ],
                      payoffVsInvestVerdict: 'โปะหนี้ให้ผลตอบแทนแน่นอน',
                      taxOptimizationTip: 'ติดตามสิทธิลดหย่อนดอกเบี้ย 100,000 บาท',
                      riskWarnings: ['ระวังสภาพคล่องช่วงโบนัสยังไม่ออก'],
                      multiAccountAdvice: null,
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const aiRes = await generatePayoffAdviceWithGemini(analysis, {
      apiKey: 'test-key',
      model: 'gemini-3.5-flash-lite',
      fetchImpl: mockFetchRetry,
    });
    assert.equal(aiRes.source, 'gemini_ai');
    assert.equal(aiRes.model, 'gemini-3.6-flash');
    assert.equal(calledModels.length, 2);
    assert.equal(aiRes.narrative.recommendedPlanId, 'balanced');
    assert.equal(aiRes.narrative.headline, 'แนะนำแผนสมดุลพร้อมเติมเงินสำรอง');

    // 3. Malformed JSON -> graceful rule_based fallback
    const badJsonFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{not valid json' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const badRes = await generatePayoffAdviceWithGemini(analysis, {
      apiKey: 'test-key',
      fetchImpl: badJsonFetch,
    });
    assert.equal(badRes.ok, true);
    assert.equal(badRes.source, 'rule_based');
    assert.ok(badRes.fallbackReason);
  });
});

