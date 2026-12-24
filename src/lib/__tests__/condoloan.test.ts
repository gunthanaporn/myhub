import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  daysBetween,
  getFirstDueDate,
  getInstallmentDueDate,
} from '../condoloan/dates.ts';
import {
  calculateLoanProjection,
  calculateNormalSchedule,
  calculatePeriodInterest,
  simulateExtraPayments,
} from '../condoloan/engine.ts';
import { createDefaultMockState } from '../condoloan/mock-data.ts';
import {
  escapeCsvCell,
  exportExpensesToCsv,
  exportScheduleToCsv,
  serializeBackupJson,
  validateAndNormalizeState,
} from '../condoloan/storage.ts';
import type { CondoLoanState } from '../condoloan/types.ts';

describe('CondoLoan date helpers', () => {
  it('computes exact UTC day differences across DST boundaries and leap years', () => {
    assert.equal(daysBetween('2026-07-25', '2026-08-25'), 31);
    assert.equal(daysBetween('2024-02-01', '2024-03-01'), 29);
    assert.equal(daysBetween('2026-02-01', '2026-03-01'), 28);
  });

  it('computes first due date and clamps end-of-month due dates cleanly', () => {
    assert.equal(getFirstDueDate('2026-07-25', 25), '2026-08-25');
    assert.equal(getFirstDueDate('2026-07-05', 25), '2026-07-25');
    assert.equal(getInstallmentDueDate('2026-01-31', 31, 1), '2026-02-28');
    assert.equal(getInstallmentDueDate('2026-01-31', 31, 2), '2026-03-31');
  });
});

describe('CondoLoan daily reducing balance engine', () => {
  it('matches Thailand standard daily interest formula exactly', () => {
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

  it('produces healthy KPI savings on default mock data', () => {
    const state = createDefaultMockState();
    const proj = calculateLoanProjection(state, '2026-12-24');

    assert.equal(proj.summary.paidInstallmentsCount, 4);
    assert.ok(proj.summary.remainingPrincipal < 2_000_000);
    assert.equal(proj.summary.totalExtraPaid, 50_000);
    assert.ok(proj.summary.estimatedInterestSaved > 0);
    assert.ok(proj.summary.monthsSaved > 0);
    assert.equal(proj.summary.isAmortizationWarning, false);
    assert.ok(proj.chartFirst36Months.length === 37);
    assert.ok(proj.chartFullTerm.length > 10);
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

  it('simulates extra monthly and annual lump-sum payments accurately', () => {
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
    assert.ok(sim.chartSeries.length > 5);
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

describe('CondoLoan storage validation and CSV export', () => {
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
