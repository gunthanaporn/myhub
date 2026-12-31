import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CondoLoanState } from '../condoloan/types.ts';
import {
  evaluateCarFleetHubAlerts,
  evaluateCondoLoanHubAlerts,
  evaluateGunkeyHubAlerts,
  evaluateSubtrackHubAlerts,
  remapExternalAlertUrls,
  sortHubAlerts,
  summarizeHubAlerts,
} from '../hub-alerts.ts';
import { getPageTitle } from '../i18n/messages/common.ts';
import { summarizeCondoLoanState } from '../widgets.ts';

const THAI_RE = /[\u0E00-\u0E3E\u0E40-\u0E7F]/;

function createBaseLoanState(overrides?: Partial<CondoLoanState>): CondoLoanState {
  return {
    version: 1,
    config: {
      condoName: 'Hi Kaset-Senanikom',
      initialLoanAmount: 1_600_000,
      startDate: '2026-05-01',
      firstDueDate: '2026-05-30',
      termMonths: 360,
      scheduledPayment: 5_900,
      dueDay: 30,
      refinanceMilestoneMonths: 36,
      rateSchedule: [
        { id: 'r1', label: 'Year 1-3', fromMonth: 1, toMonth: 36, annualRate: 1.5 },
        { id: 'r2', label: 'Year 4+', fromMonth: 37, toMonth: null, annualRate: 5.5 },
      ],
    },
    scheduledPayments: {},
    adHocPayments: [],
    expenses: [],
    updatedAt: '2026-12-30T00:00:00.000Z',
    ...overrides,
  };
}

describe('CondoLoan hub alert evaluator', () => {
  it('emits urgent due-today alerts and summarizes dueTodayCount for single and 3-account portfolios', () => {
    const paidBase: CondoLoanState['scheduledPayments'] = {};
    for (let i = 1; i <= 7; i += 1) {
      const m = String(4 + i).padStart(2, '0');
      paidBase[i] = {
        installmentNumber: i,
        isPaid: true,
        paidDate: `2026-${m}-30`,
        totalPaid: 5_900,
        note: '',
      };
    }

    const single = createBaseLoanState({ scheduledPayments: paidBase });
    const singleSummary = summarizeCondoLoanState(single, '2026-12-30');
    assert.equal(singleSummary.overdueCount, 0);
    assert.equal(singleSummary.nextDueDate, '2026-12-30');
    assert.equal(singleSummary.nextDueDaysUntil, 0);
    assert.equal(singleSummary.dueTodayCount, 1);

    const singleAlerts = evaluateCondoLoanHubAlerts(single, '2026-12-30', 'th');
    const dueAlert = singleAlerts.find((a) => a.category === 'loan_payment');
    assert.ok(dueAlert);
    assert.equal(dueAlert.severity, 'urgent');
    assert.equal(dueAlert.timing, 'today');
    assert.equal(dueAlert.daysUntil, 0);
    assert.match(dueAlert.title, /งวดที่ 8.*วันนี้/);

    const portfolio = createBaseLoanState({
      scheduledPayments: paidBase,
      subLoans: [
        {
          id: 'deco-1',
          category: 'decoration',
          name: 'สินเชื่อตกแต่ง',
          config: {
            condoName: 'Hi Kaset-Senanikom',
            initialLoanAmount: 200_000,
            startDate: '2026-05-01',
            firstDueDate: '2026-12-30',
            termMonths: 240,
            scheduledPayment: 1_500,
            dueDay: 30,
            refinanceMilestoneMonths: 36,
            rateSchedule: [{ id: 'd1', label: 'Promo', fromMonth: 1, toMonth: null, annualRate: 4.0 }],
          },
          scheduledPayments: {},
          adHocPayments: [],
        },
        {
          id: 'mrta-1',
          category: 'insurance',
          name: 'MRTA',
          config: {
            condoName: 'Hi Kaset-Senanikom',
            initialLoanAmount: 50_000,
            startDate: '2026-05-01',
            firstDueDate: '2026-12-30',
            termMonths: 240,
            scheduledPayment: 400,
            dueDay: 30,
            refinanceMilestoneMonths: 36,
            rateSchedule: [{ id: 'm1', label: 'Promo', fromMonth: 1, toMonth: null, annualRate: 3.5 }],
          },
          scheduledPayments: {},
          adHocPayments: [],
        },
      ],
    });

    const pSummary = summarizeCondoLoanState(portfolio, '2026-12-30');
    assert.equal(pSummary.overdueCount, 0);
    assert.equal(pSummary.dueTodayCount, 3);
    assert.equal(pSummary.nextDueDaysUntil, 0);

    const pAlerts = evaluateCondoLoanHubAlerts(portfolio, '2026-12-30', 'th').filter(
      (a) => a.category === 'loan_payment' && a.timing === 'today'
    );
    assert.equal(pAlerts.length, 3);
    assert.ok(pAlerts.some((a) => a.href === '/apps/condo-loan?tab=schedule&account=deco-1'));
    assert.ok(pAlerts.some((a) => a.href === '/apps/condo-loan?tab=schedule&account=mrta-1'));
  });

  it('handles single overdue, grouped multiple overdue, due soon, and paid installments', () => {
    // 1 overdue (installment 1 due 2026-05-30, today 2026-06-05)
    const oneOverdue = createBaseLoanState();
    const oneAlerts = evaluateCondoLoanHubAlerts(oneOverdue, '2026-06-05', 'en').filter(
      (a) => a.category === 'loan_payment'
    );
    assert.equal(oneAlerts.length, 1);
    assert.equal(oneAlerts[0].severity, 'urgent');
    assert.equal(oneAlerts[0].timing, 'overdue');
    assert.match(oneAlerts[0].title, /Installment #1 overdue/);

    // Multiple overdue (installments 1, 2, 3 overdue on 2026-08-05) -> grouped
    const multiAlerts = evaluateCondoLoanHubAlerts(oneOverdue, '2026-08-05', 'th').filter(
      (a) => a.category === 'loan_payment' && a.timing === 'overdue'
    );
    assert.equal(multiAlerts.length, 1);
    assert.match(multiAlerts[0].title, /3 งวด \(#1–#3\)/);
    assert.equal(multiAlerts[0].amountThb, 17_700);

    // Due soon (5 days before 2026-05-30 = 2026-05-25)
    const soonAlerts = evaluateCondoLoanHubAlerts(oneOverdue, '2026-05-25', 'th').filter(
      (a) => a.category === 'loan_payment'
    );
    assert.equal(soonAlerts.length, 1);
    assert.equal(soonAlerts[0].severity, 'warning');
    assert.equal(soonAlerts[0].timing, 'soon');
    assert.equal(soonAlerts[0].daysUntil, 5);

    // Paid installment 1 -> no due alert on 2026-05-30
    const paid = createBaseLoanState({
      scheduledPayments: {
        1: {
          installmentNumber: 1,
          isPaid: true,
          paidDate: '2026-05-29',
          totalPaid: 5_900,
          note: '',
        },
      },
    });
    const paidAlerts = evaluateCondoLoanHubAlerts(paid, '2026-05-30', 'th').filter(
      (a) => a.category === 'loan_payment'
    );
    assert.equal(paidAlerts.length, 0);
  });

  it('emits refinance, rate step-up, recurring expense, BAAC claim (suppressed if doc attached), and BAAC rate alerts', () => {
    const state = createBaseLoanState({
      config: {
        condoName: 'Ideo Q',
        initialLoanAmount: 2_000_000,
        startDate: '2026-01-01',
        firstDueDate: '2026-01-25',
        termMonths: 360,
        scheduledPayment: 12_000,
        dueDay: 25,
        refinanceMilestoneMonths: 36,
        rateSchedule: [
          { id: 't1', label: 'Year 1', fromMonth: 1, toMonth: 12, annualRate: 2.5 },
          { id: 't2', label: 'Year 2-3', fromMonth: 13, toMonth: 36, annualRate: 3.1 },
          { id: 't3', label: 'Year 4+', fromMonth: 37, toMonth: null, annualRate: 5.5 },
        ],
      },
      scheduledPayments: {
        1: {
          installmentNumber: 1,
          isPaid: true,
          paidDate: '2026-01-25',
          totalPaid: 12_000,
          note: '',
        },
      },
      housingBenefit: {
        enabled: true,
        rateHistory: [
          { id: 'b1', effectiveMonth: '2026-01', monthlyAmount: 3_300, note: '' },
          { id: 'b2', effectiveMonth: '2026-02', monthlyAmount: 4_000, note: 'Promotion' },
        ],
        monthlyClaimOverrides: {},
      },
      expenses: [
        {
          id: 'exp-over',
          date: '2025-01-20',
          category: 'common_fee',
          title: 'Common Fee Overdue',
          amount: 10_000,
          note: '',
          nextDueDate: '2026-01-20',
        },
        {
          id: 'exp-today',
          date: '2025-01-27',
          category: 'fire_insurance',
          title: 'Fire Insurance',
          amount: 3_000,
          note: '',
          nextDueDate: '2026-01-27',
        },
        {
          id: 'exp-soon',
          date: '2025-02-02',
          category: 'other',
          title: 'AC Service',
          amount: 1_200,
          note: '',
          nextDueDate: '2026-02-02',
        },
        {
          id: 'exp-up',
          date: '2025-02-20',
          category: 'other',
          title: 'Pest Control',
          amount: 800,
          note: '',
          nextDueDate: '2026-02-20',
        },
      ],
    });

    // On 2026-01-27: BAAC claim missing (paid 2d ago), BAAC rate adjusts 2026-02-01 (5d away), 4 expense alerts
    const alerts = evaluateCondoLoanHubAlerts(state, '2026-01-27', 'en');
    assert.ok(alerts.some((a) => a.category === 'loan_baac_claim' && a.amountThb === 3_300));
    assert.ok(alerts.some((a) => a.category === 'loan_baac_rate' && a.daysUntil === 5));
    assert.ok(alerts.some((a) => a.id.includes('exp-over') && a.timing === 'overdue'));
    assert.ok(alerts.some((a) => a.id.includes('exp-today') && a.timing === 'today'));
    assert.ok(alerts.some((a) => a.id.includes('exp-soon') && a.timing === 'soon'));
    assert.ok(alerts.some((a) => a.id.includes('exp-up') && a.timing === 'upcoming'));

    // Suppress BAAC claim when document is attached
    const withDoc: CondoLoanState = {
      ...state,
      documents: [
        {
          id: 'doc-1',
          title: 'BAAC Claim Jan',
          category: 'baac_claim',
          fileName: 'claim.pdf',
          mimeType: 'application/pdf',
          fileSize: 1000,
          storagePath: '',
          documentDate: '2026-01-26',
          linkedInstallmentNumber: 1,
          note: '',
          uploadedAt: '2026-01-26T00:00:00Z',
        },
      ],
    };
    assert.ok(
      !evaluateCondoLoanHubAlerts(withDoc, '2026-01-27', 'en').some(
        (a) => a.category === 'loan_baac_claim'
      )
    );

    // Rate step-up on 2027-01-01 (7d before = 2026-12-25)
    const rateAlerts = evaluateCondoLoanHubAlerts(state, '2026-12-25', 'en');
    assert.ok(rateAlerts.some((a) => a.category === 'loan_rate_step' && a.severity === 'warning'));

    // Refinance milestone on 2029-01-01: 90d, 30d, 0d
    assert.equal(
      evaluateCondoLoanHubAlerts(state, '2028-10-03', 'en').find((a) => a.category === 'loan_refinance')?.severity,
      'info'
    );
    assert.equal(
      evaluateCondoLoanHubAlerts(state, '2028-12-02', 'en').find((a) => a.category === 'loan_refinance')?.severity,
      'warning'
    );
    assert.equal(
      evaluateCondoLoanHubAlerts(state, '2029-01-01', 'en').find((a) => a.category === 'loan_refinance')?.timing,
      'today'
    );
  });
});

describe('GunKey & SubTrack hub alert evaluators', () => {
  it('evaluates GunKey invoices, reminders, lease expiries, and maintenance logs accurately', () => {
    const alerts = evaluateGunkeyHubAlerts(
      {
        propertySettings: [{ condo_name: 'Lumpini Mixx', room_number: '232' }],
        contracts: [
          { status: 'active', tenant_name: 'Alice', end_date: '2026-12-30', monthly_rent: 6500 },
          { status: 'active', tenant_name: 'Bob', end_date: '2027-01-19', monthly_rent: 7000 },
          { status: 'active', tenant_name: 'Carol', end_date: '2027-02-18', monthly_rent: 7500 },
        ],
        invoices: [
          { id: 1, invoice_no: 'INV-1', status: 'sent', due_date: '2026-12-25', total_amount: 6500 },
          { id: 2, invoice_no: 'INV-2', status: 'sent', due_date: '2026-12-30', total_amount: 6500 },
          { id: 3, invoice_no: 'INV-3', status: 'sent', due_date: '2027-01-10', total_amount: 6500 },
          { id: 4, invoice_no: 'INV-4', status: 'paid', due_date: '2026-12-25', total_amount: 6500 },
        ],
        maintenanceLogs: [
          { id: 10, title: 'Water leak', status: 'reported', priority: 'high', reported_date: '2026-12-29' },
          { id: 11, title: 'Light bulb', status: 'in_progress', priority: 'medium', reported_date: '2026-12-28' },
          { id: 12, title: 'AC clean', status: 'resolved', priority: 'high', reported_date: '2026-12-20' },
        ],
        reminders: [
          { id: 20, title: 'Pay juristic fee', is_completed: 0, due_date: '2027-01-12', notify_days_before: 14 },
          { id: 21, title: 'Old done task', is_completed: 1, due_date: '2026-12-30', notify_days_before: 7 },
        ],
      },
      '2026-12-30',
      'https://gunkey.vercel.app',
      'en'
    );

    assert.equal(alerts.filter((a) => a.category === 'rental_invoice').length, 3);
    assert.equal(alerts.find((a) => a.id === 'gunkey:invoice:1')?.timing, 'overdue');
    assert.equal(alerts.find((a) => a.id === 'gunkey:invoice:2')?.timing, 'today');
    assert.equal(alerts.find((a) => a.id === 'gunkey:invoice:3')?.severity, 'warning');

    assert.equal(alerts.filter((a) => a.category === 'rental_lease').length, 3);
    assert.equal(alerts.find((a) => a.id === 'gunkey:lease:2026-12-30:0')?.timing, 'today');
    assert.equal(alerts.find((a) => a.id === 'gunkey:lease:2027-01-19:1')?.severity, 'warning');
    assert.equal(alerts.find((a) => a.id === 'gunkey:lease:2027-02-18:2')?.severity, 'info');

    assert.equal(alerts.filter((a) => a.category === 'rental_maintenance').length, 2);
    assert.equal(alerts.find((a) => a.id === 'gunkey:maint:10')?.severity, 'urgent');
    assert.equal(alerts.find((a) => a.id === 'gunkey:maint:11')?.severity, 'warning');

    assert.equal(alerts.filter((a) => a.category === 'rental_reminder').length, 1);
    assert.equal(alerts.find((a) => a.id === 'gunkey:reminder:20')?.daysUntil, 13);
  });

  it('evaluates SubTrack overdue, today trial/renewal, equal & custom unpaid splits with FX, and over-budget', () => {
    const alerts = evaluateSubtrackHubAlerts(
      {
        userSettings: {
          usd_to_thb: 35,
          exchange_rates: { USD: 36 },
          monthly_budget_thb: 400,
          default_monthly_remind_days: 3,
          default_yearly_remind_days: 30,
        },
        subscriptions: [
          {
            id: 's-over',
            name: 'PastDueApp',
            billing_cycle: 'monthly',
            price: 100,
            currency: 'THB',
            next_billing_date: '2026-12-28',
            status: 'active',
            share_role: 'solo',
          },
          {
            id: 's-trial',
            name: 'TrialTool',
            billing_cycle: 'monthly',
            price: 10,
            currency: 'USD',
            next_billing_date: '2026-12-30',
            status: 'trial',
            share_role: 'solo',
          },
          {
            id: 's-equal',
            name: 'Netflix',
            billing_cycle: 'monthly',
            price: 400,
            currency: 'THB',
            next_billing_date: '2026-12-30',
            status: 'active',
            share_role: 'host',
            split_mode: 'equal',
            total_slots: 4,
            subscription_members: [
              { id: 'm1', name: 'A', is_paid_current_cycle: true },
              { id: 'm2', name: 'B', is_paid_current_cycle: false },
              { id: 'm3', name: 'C', is_paid_current_cycle: false },
            ],
          },
          {
            id: 's-custom',
            name: 'FamilyCloud',
            billing_cycle: 'monthly',
            price: 10,
            currency: 'USD',
            next_billing_date: '2027-01-10',
            status: 'active',
            share_role: 'host',
            split_mode: 'custom',
            total_slots: 3,
            my_custom_share: 4,
            remind_days_before: 14,
            subscription_members: [
              { id: 'm4', name: 'Dan', share_amount: 3.5, is_paid_current_cycle: false },
              { id: 'm5', name: 'Eve', share_amount: null, is_paid_current_cycle: false },
            ],
          },
        ],
      },
      '2026-12-30',
      'https://subtrack.vercel.app',
      'en'
    );

    assert.equal(alerts.find((a) => a.id.startsWith('subtrack:billing:s-over'))?.timing, 'overdue');
    assert.equal(alerts.find((a) => a.id.startsWith('subtrack:billing:s-trial'))?.category, 'subscription_trial');
    assert.equal(alerts.find((a) => a.id.startsWith('subtrack:billing:s-equal'))?.timing, 'today');
    assert.equal(alerts.find((a) => a.id.startsWith('subtrack:billing:s-custom'))?.severity, 'info');

    // Equal split: 2 unpaid * (400 / 4) = 200 THB
    assert.equal(alerts.find((a) => a.id === 'subtrack:split:s-equal')?.amountThb, 200);

    // Custom split: Dan = 3.5 USD, Eve = (10 - 4) / 2 = 3 USD -> 6.5 * 36 = 234 THB
    assert.equal(alerts.find((a) => a.id === 'subtrack:split:s-custom')?.amountThb, 234);

    // Monthly net = 100 + 360 + 100 + 144 = 704 > budget 400
    assert.equal(alerts.find((a) => a.id === 'subtrack:budget:exceeded')?.amountThb, 704);
  });
});

describe('Alert sorting, summary, remapping, and localization integrity', () => {
  it('sorts alerts by severity then timing then daysUntil and summarizes counts accurately', () => {
    const sorted = sortHubAlerts([
      {
        id: 'info-1',
        source: 'condo-loan',
        sourceName: 'CondoLoan',
        category: 'loan_refinance',
        severity: 'info',
        timing: 'upcoming',
        title: 'Refi',
        detail: '',
        dueDate: '2027-02-01',
        daysUntil: 33,
        amountThb: null,
        href: null,
        external: false,
        actionLabel: 'Open',
      },
      {
        id: 'warn-action',
        source: 'subtrack',
        sourceName: 'SubTrack',
        category: 'subscription_split',
        severity: 'warning',
        timing: 'action',
        title: 'Split',
        detail: '',
        dueDate: null,
        daysUntil: null,
        amountThb: 100,
        href: null,
        external: false,
        actionLabel: 'Open',
      },
      {
        id: 'warn-soon',
        source: 'condo-loan',
        sourceName: 'CondoLoan',
        category: 'loan_payment',
        severity: 'warning',
        timing: 'soon',
        title: 'Soon',
        detail: '',
        dueDate: '2027-01-02',
        daysUntil: 3,
        amountThb: 5000,
        href: null,
        external: false,
        actionLabel: 'Open',
      },
      {
        id: 'urgent-today',
        source: 'condo-loan',
        sourceName: 'CondoLoan',
        category: 'loan_payment',
        severity: 'urgent',
        timing: 'today',
        title: 'Today',
        detail: '',
        dueDate: '2026-12-30',
        daysUntil: 0,
        amountThb: 5000,
        href: null,
        external: false,
        actionLabel: 'Open',
      },
      {
        id: 'urgent-overdue',
        source: 'gunkey-condo',
        sourceName: 'GunKey',
        category: 'rental_invoice',
        severity: 'urgent',
        timing: 'overdue',
        title: 'Overdue',
        detail: '',
        dueDate: '2026-12-28',
        daysUntil: -2,
        amountThb: 6500,
        href: null,
        external: false,
        actionLabel: 'Open',
      },
    ]);

    assert.deepEqual(
      sorted.map((a) => a.id),
      ['urgent-overdue', 'urgent-today', 'warn-soon', 'warn-action', 'info-1']
    );

    const summary = summarizeHubAlerts(sorted);
    assert.deepEqual(summary, {
      total: 5,
      urgent: 2,
      warning: 2,
      info: 1,
      dueTodayCount: 1,
      overdueCount: 1,
      bySource: {
        'condo-loan': 3,
        'gunkey-condo': 1,
        subtrack: 1,
        carfleet: 0,
      },
    });

    const remapped = remapExternalAlertUrls(
      [
        ...sorted,
        {
          id: 'cf-1',
          source: 'carfleet',
          sourceName: 'CarFleet',
          category: 'carfleet_payout',
          severity: 'warning',
          timing: 'action',
          title: 'Pending',
          detail: '',
          dueDate: null,
          daysUntil: null,
          amountThb: 5000,
          href: null,
          external: false,
          actionLabel: 'Open CarFleet',
        },
      ],
      {
        gunkeyUrl: 'https://gunkey-custom.vercel.app',
        subtrackUrl: 'https://subtrack-custom.vercel.app',
        carfleetUrl: 'https://carfleet-custom.vercel.app',
      }
    );
    assert.equal(remapped.find((a) => a.id === 'urgent-overdue')?.href, 'https://gunkey-custom.vercel.app');
    assert.equal(remapped.find((a) => a.id === 'warn-action')?.href, 'https://subtrack-custom.vercel.app');
    assert.equal(remapped.find((a) => a.id === 'cf-1')?.href, 'https://carfleet-custom.vercel.app');
    assert.equal(remapped.find((a) => a.id === 'cf-1')?.external, true);
  });

  it('evaluates CarFleet installments, payouts, insurance/tax expiry, and service odometer with zero Thai leak in en/zh', () => {
    const sampleInput = {
      vehicles: [
        {
          id: 1,
          name: 'Honda City',
          license_plate: '1AB 1234',
          status: 'active',
          is_financed: true,
          monthly_installment: 9000,
          installment_due_day: 25,
          current_odometer: 29500,
          next_service_odometer: 30000,
          insurance_expiry: '2027-01-05',
          tax_expiry: '2027-01-15',
        },
      ],
      rentals: [
        { id: 1, vehicle_id: 1, start_date: '2026-12-20', end_date: '2026-12-25', rental_days: 5, net_owner_amount: 3000, payout_status: 'pending', booking_status: 'completed' },
        { id: 2, vehicle_id: 1, start_date: '2027-01-02', end_date: '2027-01-05', rental_days: 4, net_owner_amount: 2500, payout_status: 'pending', booking_status: 'reserved' },
        { id: 3, vehicle_id: 1, start_date: '2026-12-10', end_date: '2026-12-12', rental_days: 3, net_owner_amount: 1800, payout_status: 'pending', booking_status: 'cancelled' },
      ],
      installments: [],
      expenses: [],
    };

    const thAlerts = evaluateCarFleetHubAlerts(sampleInput, '2026-12-30', 'https://carfleet.example.com', 'th');
    assert.ok(thAlerts.some((a) => a.category === 'carfleet_installment' && a.severity === 'urgent'));
    assert.ok(thAlerts.some((a) => a.category === 'carfleet_payout' && a.amountThb === 3000));
    assert.ok(thAlerts.some((a) => a.category === 'carfleet_document'));
    assert.ok(thAlerts.some((a) => a.category === 'carfleet_service'));

    for (const locale of ['en', 'zh'] as const) {
      const locAlerts = evaluateCarFleetHubAlerts(sampleInput, '2026-12-30', 'https://carfleet.example.com', locale);
      assert.equal(locAlerts.length, thAlerts.length);
      for (const a of locAlerts) {
        const joined = [a.title, a.detail, a.amountNote ?? '', a.actionLabel].join(' ');
        assert.equal(THAI_RE.test(joined), false, `Thai leak in ${locale}: ${joined}`);
      }
    }
  });

  it('produces zero Thai leaks in en and zh alerts and localized /notifications page titles', () => {
    const loanState = createBaseLoanState({
      housingBenefit: {
        enabled: true,
        rateHistory: [
          { id: 'b1', effectiveMonth: '2026-05', monthlyAmount: 3_300, note: '' },
          { id: 'b2', effectiveMonth: '2026-06', monthlyAmount: 4_000, note: '' },
        ],
        monthlyClaimOverrides: {},
      },
      expenses: [
        {
          id: 'e1',
          date: '2025-05-30',
          category: 'common_fee',
          title: 'Common Fee',
          amount: 10_000,
          note: '',
          nextDueDate: '2026-05-30',
        },
      ],
    });

    for (const locale of ['en', 'zh'] as const) {
      const combined = [
        ...evaluateCondoLoanHubAlerts(loanState, '2026-05-30', locale),
        ...evaluateGunkeyHubAlerts(
          {
            propertySettings: [{ condo_name: 'Skyline', room_number: '101' }],
            contracts: [{ status: 'active', tenant_name: 'Alex', end_date: '2026-06-15', monthly_rent: 8000 }],
            invoices: [{ id: 1, invoice_no: 'INV-1', status: 'sent', due_date: '2026-05-30', total_amount: 8000 }],
            maintenanceLogs: [{ id: 2, title: 'Broken hinge', status: 'reported', priority: 'high', reported_date: '2026-05-29' }],
            reminders: [{ id: 3, title: 'Insurance renewal', is_completed: 0, due_date: '2026-06-02', notify_days_before: 7 }],
          },
          '2026-05-30',
          'https://gunkey.example.com',
          locale
        ),
        ...evaluateSubtrackHubAlerts(
          {
            userSettings: { usd_to_thb: 35, monthly_budget_thb: 100 },
            subscriptions: [
              {
                id: 's1',
                name: 'Cloud',
                billing_cycle: 'monthly',
                price: 400,
                currency: 'THB',
                next_billing_date: '2026-05-30',
                status: 'active',
                share_role: 'host',
                split_mode: 'equal',
                total_slots: 4,
                subscription_members: [{ id: 'm1', name: 'Ben', is_paid_current_cycle: false }],
              },
            ],
          },
          '2026-05-30',
          'https://subtrack.example.com',
          locale
        ),
      ];

      assert.ok(combined.length > 0);
      for (const alert of combined) {
        const joined = [alert.title, alert.detail, alert.amountNote ?? '', alert.actionLabel].join(' ');
        assert.equal(THAI_RE.test(joined), false, `Thai leak in ${locale}: ${joined}`);
      }

      assert.equal(THAI_RE.test(getPageTitle('/notifications', locale)), false);
    }

    assert.match(getPageTitle('/notifications', 'th'), /ศูนย์รวมแจ้งเตือน/);
  });
});
