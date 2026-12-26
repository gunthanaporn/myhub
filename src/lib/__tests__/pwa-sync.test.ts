import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CondoLoanState } from '../condoloan/types.ts';
import {
  clampDueDaysBefore,
  detectDeviceLabel,
  evaluateCondoLoanReminders,
  isValidPushEndpoint,
} from '../notifications.ts';
import {
  findMissingBuiltInInternalApps,
  getDefaultHubApps,
  isBuiltInInternalApp,
  mergeMissingBuiltInApps,
  type HubApp,
} from '../registry.ts';

function createSampleLoanState(overrides?: Partial<CondoLoanState>): CondoLoanState {
  return {
    version: 1,
    config: {
      condoName: 'Ideo Q Sukhumvit',
      initialLoanAmount: 3_000_000,
      startDate: '2026-01-01',
      termMonths: 360,
      scheduledPayment: 15_000,
      dueDay: 25,
      refinanceMilestoneMonths: 36,
      rateSchedule: [
        { id: 'r1', label: 'ปีที่ 1-3', fromMonth: 1, toMonth: 36, annualRate: 3.1 },
        { id: 'r2', label: 'ปีที่ 4+', fromMonth: 37, toMonth: null, annualRate: 5.5 },
      ],
    },
    scheduledPayments: {},
    adHocPayments: [],
    expenses: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('built-in internal app auto-sync helpers', () => {
  it('detects newly added CondoLoan Tracker for legacy hub.apps rows', () => {
    const defaults = getDefaultHubApps();
    const legacyApps: HubApp[] = defaults.filter((app) => app.slug !== 'condo-loan');

    const missing = findMissingBuiltInInternalApps(legacyApps, defaults);
    assert.equal(missing.length, 1);
    assert.equal(missing[0].slug, 'condo-loan');
    assert.equal(missing[0].url, '/apps/condo-loan');

    const merged = mergeMissingBuiltInApps(legacyApps, defaults);
    assert.equal(merged.length, defaults.length);
    assert.ok(merged.some((a) => a.slug === 'condo-loan'));
  });

  it('never resurrects an archived built-in internal app', () => {
    const defaults = getDefaultHubApps();
    const withArchivedCondo = defaults.map((app) =>
      app.slug === 'condo-loan' ? { ...app, isArchived: true } : app
    );

    const missing = findMissingBuiltInInternalApps(withArchivedCondo, defaults);
    assert.equal(missing.length, 0);
  });

  it('does not duplicate if user manually registered /apps/condo-loan under a different slug', () => {
    const defaults = getDefaultHubApps();
    const manualRows: HubApp[] = [
      ...defaults.filter((a) => a.slug !== 'condo-loan'),
      {
        id: '99',
        slug: 'my-condo-custom-slug',
        name: 'My Condo',
        description: '',
        kind: 'internal',
        url: '/apps/condo-loan/',
        schemaName: 'condoloan',
        icon: 'Landmark',
        accentColor: '#0d9488',
        category: 'finance',
        isPinned: true,
        isArchived: false,
        sortOrder: 25,
      },
    ];

    const missing = findMissingBuiltInInternalApps(manualRows, defaults);
    assert.equal(missing.length, 0);
  });

  it('does not re-add deleted external apps', () => {
    const defaults = getDefaultHubApps();
    const onlyInternals = defaults.filter((a) => a.kind === 'internal');
    const missing = findMissingBuiltInInternalApps(onlyInternals, defaults);
    assert.equal(missing.length, 0);
  });

  it('identifies built-in internal apps accurately', () => {
    assert.equal(
      isBuiltInInternalApp({ slug: 'condo-loan', kind: 'internal', url: '/apps/condo-loan' }),
      true
    );
    assert.equal(
      isBuiltInInternalApp({ slug: 'gunkey-condo', kind: 'external', url: 'https://a.vercel.app' }),
      false
    );
    assert.equal(
      isBuiltInInternalApp({ slug: 'custom-tool', kind: 'internal', url: '/apps/custom-tool' }),
      false
    );
  });
});

describe('Web Push reminder evaluator and validators', () => {
  it('validates HTTPS push endpoints and device labels', () => {
    assert.equal(
      isValidPushEndpoint('https://web.push.apple.com/QABCD123456'),
      true
    );
    assert.equal(isValidPushEndpoint('http://insecure.example.com/sub'), false);
    assert.equal(isValidPushEndpoint('javascript:alert(1)'), false);
    assert.equal(isValidPushEndpoint(''), false);

    assert.equal(clampDueDaysBefore(3), 3);
    assert.equal(clampDueDaysBefore(-5), 0);
    assert.equal(clampDueDaysBefore(99), 14);
    assert.equal(clampDueDaysBefore('bad'), 3);

    assert.equal(
      detectDeviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'),
      'iPhone'
    );
    assert.equal(
      detectDeviceLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9)'),
      'Android'
    );
  });

  it('emits pre-due, due-today, and 1-day overdue reminders with deep-link to schedule tab', () => {
    const state = createSampleLoanState();
    // First due date is 2026-01-25 (startDate 2026-01-01, dueDay 25 => 24 days >= 15)
    const preDue = evaluateCondoLoanReminders(state, '2026-01-22', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    assert.equal(preDue.length, 1);
    assert.equal(preDue[0].url, '/apps/condo-loan?tab=schedule');
    assert.equal(preDue[0].dedupKey, 'condo-loan:due:1:2026-01-25:pre-3d');
    assert.match(preDue[0].title, /อีก 3 วัน/);

    const dueToday = evaluateCondoLoanReminders(state, '2026-01-25', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    assert.equal(dueToday.length, 1);
    assert.equal(dueToday[0].dedupKey, 'condo-loan:due:1:2026-01-25:today');

    const overdue1d = evaluateCondoLoanReminders(state, '2026-01-26', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    assert.equal(overdue1d.length, 1);
    assert.equal(overdue1d[0].dedupKey, 'condo-loan:due:1:2026-01-25:overdue-1d');
  });

  it('uses actual remaining totalPaid on final installment and emits recurring condo expense alerts', () => {
    const state = createSampleLoanState({
      config: {
        condoName: 'Ideo Q Sukhumvit',
        initialLoanAmount: 5_000,
        startDate: '2026-01-01',
        termMonths: 12,
        scheduledPayment: 15_000,
        dueDay: 25,
        refinanceMilestoneMonths: 36,
        rateSchedule: [{ id: 'r1', label: 'fixed', fromMonth: 1, toMonth: null, annualRate: 0 }],
      },
      expenses: [
        {
          id: 'exp-cf-1',
          date: '2025-02-01',
          category: 'common_fee',
          title: 'ค่าส่วนกลางรายปี',
          amount: 24_000,
          note: '',
          recurrenceMonths: 12,
          nextDueDate: '2026-02-01',
        },
      ],
    });

    const onDue = evaluateCondoLoanReminders(state, '2026-01-25', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    const instAlert = onDue.find((r) => r.dedupKey.includes(':due:1:'));
    const expAlert = onDue.find((r) => r.dedupKey.includes(':expense:exp-cf-1:'));
    assert.ok(instAlert);
    assert.match(instAlert.body, /฿5,000/);
    assert.ok(expAlert);
    assert.equal(expAlert.url, '/apps/condo-loan?tab=expenses');
    assert.match(expAlert.title, /อีก 7 วัน/);
  });

  it('skips reminder when the installment is already marked paid', () => {
    const state = createSampleLoanState({
      scheduledPayments: {
        1: {
          installmentNumber: 1,
          isPaid: true,
          paidDate: '2026-01-20',
          totalPaid: 15_000,
          note: '',
        },
      },
    });
    const reminders = evaluateCondoLoanReminders(state, '2026-01-22', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    assert.equal(reminders.length, 0);
  });

  it('emits refinance milestone reminder at 30 days and 0 days before target date', () => {
    const state = createSampleLoanState();
    // startDate 2026-01-01 + 36 months = 2029-01-01
    // 30 days before 2029-01-01 is 2028-12-02
    const at30d = evaluateCondoLoanReminders(state, '2028-12-02', {
      notifyCondoLoanDue: false,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: true,
    });
    assert.equal(at30d.length, 1);
    assert.equal(at30d[0].dedupKey, 'condo-loan:refinance:2029-01-01:30d');
    assert.equal(at30d[0].url, '/apps/condo-loan?tab=simulator');

    const at0d = evaluateCondoLoanReminders(state, '2029-01-01', {
      notifyCondoLoanDue: false,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: true,
    });
    assert.equal(at0d.length, 1);
    assert.equal(at0d[0].dedupKey, 'condo-loan:refinance:2029-01-01:0d');
  });

  it('emits separate due reminders with account deep-link for decoration and MRTA sub-loans', () => {
    const state = createSampleLoanState({
      subLoans: [
        {
          id: 'sub-deco-1',
          category: 'decoration',
          name: 'สินเชื่อตกแต่งเพิ่มเติม',
          taxDeductible: false,
          config: {
            condoName: 'Ideo Q Sukhumvit',
            initialLoanAmount: 200_000,
            startDate: '2026-01-01',
            termMonths: 240,
            scheduledPayment: 2_000,
            dueDay: 25,
            refinanceMilestoneMonths: 36,
            rateSchedule: [
              { id: 'd1', label: 'ปี 1-3', fromMonth: 1, toMonth: null, annualRate: 4.5 },
            ],
          },
          scheduledPayments: {},
          adHocPayments: [],
        },
      ],
    });

    const reminders = evaluateCondoLoanReminders(state, '2026-01-25', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    assert.equal(reminders.length, 2);
    const mainAlert = reminders.find((r) => r.dedupKey === 'condo-loan:due:1:2026-01-25:today');
    const decoAlert = reminders.find(
      (r) => r.dedupKey === 'condo-loan:due:sub-deco-1:1:2026-01-25:today'
    );
    assert.ok(mainAlert);
    assert.ok(decoAlert);
    assert.equal(decoAlert.url, '/apps/condo-loan?tab=schedule&account=sub-deco-1');
    assert.match(decoAlert.title, /สินเชื่อตกแต่งเพิ่มเติม/);
  });

  it('includes BAAC out-of-pocket in due reminder and emits BAAC claim reminder 1 day after paid main installment', () => {
    const state = createSampleLoanState({
      housingBenefit: {
        enabled: true,
        rateHistory: [{ id: 'r1', effectiveMonth: '2026-01', monthlyAmount: 3_300, note: '' }],
        monthlyClaimOverrides: {},
      },
    });

    // Due today -> body includes BAAC deduction & net out-of-pocket (15,000 - 3,300 = 11,700)
    const dueAlerts = evaluateCondoLoanReminders(state, '2026-01-25', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    const due = dueAlerts.find((r) => r.dedupKey === 'condo-loan:due:1:2026-01-25:today');
    assert.ok(due);
    assert.match(due.body, /ธ\.ก\.ส\. ช่วย ฿3,300/);
    assert.match(due.body, /จ่ายเอง ฿11,700/);

    // Mark installment 1 paid on 2026-01-25 -> on 2026-01-26 emits BAAC claim receipt reminder
    state.scheduledPayments[1] = {
      installmentNumber: 1,
      isPaid: true,
      paidDate: '2026-01-25',
      totalPaid: 15_000,
      note: '',
    };
    const nextDayAlerts = evaluateCondoLoanReminders(state, '2026-01-26', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    const claimAlert = nextDayAlerts.find((r) =>
      r.dedupKey.startsWith('condo-loan:baac-claim:')
    );
    assert.ok(claimAlert);
    assert.equal(claimAlert.url, '/apps/condo-loan?tab=documents');
    assert.match(claimAlert.body, /฿3,300/);
  });

  it('emits rate tier step-up alerts at 30d/7d and BAAC benefit rate adjustment alerts at 7d/0d', () => {
    const state = createSampleLoanState({
      config: {
        condoName: 'Ideo Q Sukhumvit',
        initialLoanAmount: 2_000_000,
        startDate: '2026-01-01',
        termMonths: 360,
        scheduledPayment: 15_000,
        dueDay: 25,
        refinanceMilestoneMonths: 36,
        rateSchedule: [
          { id: 't1', label: 'ปีที่ 1', fromMonth: 1, toMonth: 12, annualRate: 2.5 },
          { id: 't2', label: 'ปีที่ 2', fromMonth: 13, toMonth: 36, annualRate: 3.1 },
          { id: 't3', label: 'ปีที่ 4+', fromMonth: 37, toMonth: null, annualRate: 5.5 },
        ],
      },
      housingBenefit: {
        enabled: true,
        rateHistory: [
          { id: 'b1', effectiveMonth: '2026-01', monthlyAmount: 3_300, note: '' },
          { id: 'b2', effectiveMonth: '2027-04', monthlyAmount: 5_500, note: 'ปรับระดับ' },
        ],
        monthlyClaimOverrides: {},
      },
    });

    // Tier 2 starts month 13 -> startDate 2026-01-01 + 12 months = 2027-01-01
    // 7 days before 2027-01-01 = 2026-12-25
    const tierAlerts = evaluateCondoLoanReminders(state, '2026-12-25', {
      notifyCondoLoanDue: false,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: true,
    });
    const tierAlert = tierAlerts.find((r) => r.dedupKey.startsWith('condo-loan:rate-step:'));
    assert.ok(tierAlert);
    assert.match(tierAlert.body, /2\.50%.*3\.10%/);
    assert.equal(tierAlert.url, '/apps/condo-loan?tab=simulator');

    // BAAC rate adjusts 2027-04-01 -> 7 days before = 2027-03-25, and on day 0 = 2027-04-01
    const baac7d = evaluateCondoLoanReminders(state, '2027-03-25', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    const baacAlert7d = baac7d.find((r) => r.dedupKey === 'condo-loan:baac-rate:2027-04:7d');
    assert.ok(baacAlert7d);
    assert.match(baacAlert7d.title, /฿5,500/);

    const baac0d = evaluateCondoLoanReminders(state, '2027-04-01', {
      notifyCondoLoanDue: true,
      notifyCondoLoanDueDaysBefore: 3,
      notifyCondoLoanRefinance: false,
    });
    const baacAlert0d = baac0d.find((r) => r.dedupKey === 'condo-loan:baac-rate:2027-04:0d');
    assert.ok(baacAlert0d);
    assert.match(baacAlert0d.title, /ปรับเป็น ฿5,500\/ด\. เริ่มเดือนนี้/);
  });
});
