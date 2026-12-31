import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isAllowedOwnerEmail,
  resolveSchemaName,
  sanitizeAppUrl,
  slugifyAppName,
  verifyCronBearerToken,
} from '../validation.ts';
import {
  summarizeCarFleetData,
  summarizeGunkeyData,
  summarizeSubtrackData,
} from '../widgets.ts';

describe('validation helpers', () => {
  it('resolves valid lowercase PostgreSQL schema names and falls back safely', () => {
    assert.equal(resolveSchemaName('gunkey', 'public'), 'gunkey');
    assert.equal(resolveSchemaName('  hub_v2  ', 'public'), 'hub_v2');
    assert.equal(resolveSchemaName('', 'hub'), 'hub');
    assert.equal(resolveSchemaName('Bad-Schema;DROP', 'public'), 'public');
    assert.equal(resolveSchemaName('UpperCase', 'subtrack'), 'subtrack');
  });

  it('sanitizes internal and external app URLs strictly', () => {
    assert.equal(sanitizeAppUrl('/apps/notes', 'internal'), '/apps/notes');
    assert.equal(sanitizeAppUrl('/apps/finance?tab=all', 'internal'), '/apps/finance?tab=all');
    assert.equal(sanitizeAppUrl('//evil.com', 'internal'), null);
    assert.equal(sanitizeAppUrl('https://evil.com', 'internal'), null);

    assert.equal(sanitizeAppUrl('', 'external'), '');
    assert.equal(
      sanitizeAppUrl('https://gunkey-condo.vercel.app', 'external'),
      'https://gunkey-condo.vercel.app/'
    );
    assert.equal(sanitizeAppUrl('javascript:alert(1)', 'external'), null);
    assert.equal(sanitizeAppUrl('data:text/html,hi', 'external'), null);
  });

  it('checks owner email allowlist cleanly', () => {
    assert.equal(isAllowedOwnerEmail('anyone@example.com', undefined), true);
    assert.equal(isAllowedOwnerEmail('anyone@example.com', '   '), true);
    assert.equal(isAllowedOwnerEmail('Owner@Example.com', 'owner@example.com'), true);
    assert.equal(
      isAllowedOwnerEmail('second@example.com', 'owner@example.com, second@example.com'),
      true
    );
    assert.equal(isAllowedOwnerEmail('hacker@example.com', 'owner@example.com'), false);
    assert.equal(isAllowedOwnerEmail(null, 'owner@example.com'), false);
  });

  it('verifies cron bearer tokens with constant-time comparison', () => {
    assert.equal(verifyCronBearerToken('Bearer super-secret', 'super-secret'), true);
    assert.equal(verifyCronBearerToken('Bearer wrong-secret', 'super-secret'), false);
    assert.equal(verifyCronBearerToken('super-secret', 'super-secret'), false);
    assert.equal(verifyCronBearerToken('Bearer super-secret', ''), false);
    assert.equal(verifyCronBearerToken(null, 'super-secret'), false);
  });

  it('slugifies app names cleanly', () => {
    assert.equal(slugifyAppName('GunKey Condo!'), 'gunkey-condo');
    assert.equal(slugifyAppName('  My  App 2026 '), 'my-app-2026');
    assert.match(slugifyAppName('โน้ตภาษาไทย'), /^app-[a-z0-9]+$/);
  });
});

describe('widget summarizers', () => {
  it('summarizes GunKey condo status, unpaid invoices, maintenance, and reminders', () => {
    const summary = summarizeGunkeyData(
      {
        propertySettings: [{ condo_name: 'The Base', room_number: '1204' }],
        contracts: [
          { status: 'ended', tenant_name: 'Old Tenant', end_date: '2025-01-01', monthly_rent: 12000 },
          { status: 'active', tenant_name: 'Mint', end_date: '2027-01-02', monthly_rent: 15000 },
        ],
        invoices: [
          { status: 'paid', due_date: '2026-11-05', total_amount: 15000 },
          { status: 'sent', due_date: '2026-12-20', total_amount: 15360 },
          { status: 'sent', due_date: '2026-12-28', total_amount: 500 },
          { status: 'cancelled', due_date: '2026-12-01', total_amount: 999 },
        ],
        maintenanceLogs: [
          { status: 'resolved' },
          { status: 'reported' },
          { status: 'in_progress' },
        ],
        reminders: [
          { is_completed: 0, due_date: '2026-12-25' },
          { is_completed: 1, due_date: '2026-12-24' },
          { is_completed: 0, due_date: '2027-02-01' },
        ],
      },
      '2026-12-23'
    );

    assert.equal(summary.status, 'ready');
    assert.equal(summary.condoName, 'The Base');
    assert.equal(summary.roomNumber, '1204');
    assert.equal(summary.activeTenantName, 'Mint');
    assert.equal(summary.leaseDaysRemaining, 10);
    assert.equal(summary.unpaidInvoicesCount, 2);
    assert.equal(summary.unpaidInvoicesAmount, 15860);
    assert.equal(summary.overdueInvoicesCount, 1);
    assert.equal(summary.openMaintenanceCount, 2);
    assert.equal(summary.upcomingRemindersCount, 1);
  });

  it('summarizes SubTrack net monthly THB, upcoming renewals, and unpaid members', () => {
    const summary = summarizeSubtrackData(
      {
        userSettings: {
          usd_to_thb: 35,
          exchange_rates: { USD: 36, JPY: 0.23 },
          monthly_budget_thb: 1500,
        },
        subscriptions: [
          {
            name: 'Netflix',
            billing_cycle: 'monthly',
            price: 400,
            currency: 'THB',
            next_billing_date: '2026-12-26',
            status: 'active',
            share_role: 'host',
            split_mode: 'equal',
            total_slots: 4,
            subscription_members: [
              { is_paid_current_cycle: true },
              { is_paid_current_cycle: false },
              { is_paid_current_cycle: false },
            ],
          },
          {
            name: 'Cloud AI',
            billing_cycle: 'yearly',
            price: 120,
            currency: 'USD',
            next_billing_date: '2026-12-24',
            status: 'active',
            share_role: 'solo',
          },
          {
            name: 'Paused App',
            billing_cycle: 'monthly',
            price: 999,
            currency: 'THB',
            next_billing_date: '2026-12-24',
            status: 'paused',
            share_role: 'solo',
          },
        ],
      },
      '2026-12-23'
    );

    assert.equal(summary.status, 'ready');
    assert.equal(summary.activeCount, 2);
    // Netflix net = 400 / 4 = 100, Cloud AI = (120 * 36) / 12 = 360 => total 460
    assert.equal(summary.monthlyNetThb, 460);
    assert.equal(summary.monthlyBudgetThb, 1500);
    assert.equal(summary.unpaidMembersCount, 2);
    assert.equal(summary.upcomingRenewals.length, 2);
    assert.equal(summary.upcomingRenewals[0].name, 'Cloud AI');
    assert.equal(summary.upcomingRenewals[0].daysUntil, 1);
    assert.equal(summary.upcomingRenewals[1].name, 'Netflix');
    assert.equal(summary.upcomingRenewals[1].daysUntil, 3);
  });

  it('summarizes CondoLoan widget including BAAC housing benefit monthly & cumulative out-of-pocket', async () => {
    const { summarizeCondoLoanState } = await import('../widgets.ts');
    const { createDefaultMockState } = await import('../condoloan/mock-data.ts');

    const state = createDefaultMockState();
    const summary = summarizeCondoLoanState(state, '2026-12-25');

    assert.equal(summary.status, 'ready');
    assert.equal(summary.housingBenefitEnabled, true);
    assert.equal(summary.housingBenefitMonthlyRate, 3_300);
    assert.equal(summary.housingBenefitCumulative, 13_200);
    assert.equal(summary.monthlyInstallmentTotal, 11_000);
    assert.equal(summary.monthlyOutOfPocket, 7_700);

    // When BAAC benefit is disabled, out-of-pocket equals full monthly installment
    const disabledState = {
      ...state,
      housingBenefit: {
        enabled: false,
        rateHistory: state.housingBenefit!.rateHistory,
        monthlyClaimOverrides: {},
      },
    };
    const disabledSummary = summarizeCondoLoanState(disabledState, '2026-12-25');
    assert.equal(disabledSummary.housingBenefitEnabled, false);
    assert.equal(disabledSummary.housingBenefitMonthlyRate, 0);
    assert.equal(disabledSummary.housingBenefitCumulative, 0);
    assert.equal(disabledSummary.monthlyOutOfPocket, 11_000);
  });

  it('summarizes CarFleet monthly cash flow, installments, pending payouts, and doc expiries', () => {
    const summary = summarizeCarFleetData(
      {
        vehicles: [
          {
            id: 1,
            name: 'Honda City Turbo',
            status: 'active',
            is_financed: true,
            monthly_installment: 9000,
            installment_due_day: 5,
            insurance_expiry: '2027-01-10',
            tax_expiry: '2027-06-01',
          },
          {
            id: 2,
            name: 'Toyota Yaris Ativ',
            status: 'active',
            is_financed: true,
            monthly_installment: 8000,
            installment_due_day: 25,
            insurance_expiry: '2027-08-01',
            tax_expiry: '2027-08-01',
          },
          {
            id: 3,
            name: 'Mazda 2',
            status: 'active',
            is_financed: false,
            monthly_installment: 0,
            insurance_expiry: '2027-08-01',
            tax_expiry: '2027-08-01',
          },
        ],
        rentals: [
          { id: 1, vehicle_id: 1, start_date: '2026-12-01', end_date: '2026-12-10', rental_days: 10, net_owner_amount: 6000, payout_status: 'paid', booking_status: 'completed' },
          { id: 2, vehicle_id: 2, start_date: '2026-12-12', end_date: '2026-12-19', rental_days: 8, net_owner_amount: 4800, payout_status: 'pending', booking_status: 'completed' },
          { id: 3, vehicle_id: 3, start_date: '2026-12-15', end_date: '2026-12-26', rental_days: 12, net_owner_amount: 6600, payout_status: 'paid', booking_status: 'completed' },
          { id: 4, vehicle_id: 1, start_date: '2027-01-02', end_date: '2027-01-05', rental_days: 4, net_owner_amount: 2400, payout_status: 'pending', booking_status: 'reserved' },
          { id: 5, vehicle_id: 2, start_date: '2026-12-20', end_date: '2026-12-22', rental_days: 3, net_owner_amount: 1500, payout_status: 'pending', booking_status: 'cancelled' },
        ],
        installments: [
          { id: 1, vehicle_id: 1, billing_month: '2026-12', due_date: '2026-12-05', amount: 9000, status: 'paid' },
        ],
        expenses: [
          { id: 1, vehicle_id: 3, expense_date: '2026-12-18', amount: 1400 },
        ],
      },
      '2026-12-30'
    );

    assert.equal(summary.status, 'ready');
    assert.equal(summary.activeVehiclesCount, 3);
    assert.equal(summary.financedVehiclesCount, 2);
    assert.equal(summary.monthlyNetRentalIncome, 17400);
    assert.equal(summary.monthlyExpensesTotal, 1400);
    assert.equal(summary.monthlyInstallmentsTotal, 17000); // 9000 + 8000 synthesized
    assert.equal(summary.monthlyNetCashFlow, -1000);
    assert.equal(summary.rentalDaysThisMonth, 30);
    assert.equal(summary.pendingPayoutCount, 1);
    assert.equal(summary.pendingPayoutAmount, 4800);
    assert.equal(summary.unpaidInstallmentsCount, 1);
    assert.equal(summary.overdueInstallmentsCount, 1); // due Dec 25 vs today Dec 30
    assert.equal(summary.upcomingDocsCount, 1);
  });
});
