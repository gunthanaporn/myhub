export type DayCountBasis = '365' | 'actual';

export interface InterestRateTier {
  id: string;
  label: string;
  fromMonth: number;
  toMonth: number | null;
  annualRate: number;
  /** Optional stepped monthly payment override for this tier (THB). Falls back to LoanConfig.scheduledPayment when null/undefined. */
  scheduledPayment?: number | null;
}

export interface LoanConfig {
  condoName: string;
  initialLoanAmount: number;
  startDate: string;
  /** Optional explicit first installment due date (ISO YYYY-MM-DD). Auto-computed from startDate + dueDay when omitted. */
  firstDueDate?: string | null;
  termMonths: number;
  scheduledPayment: number;
  dueDay: number;
  refinanceMilestoneMonths: number;
  /** Daily interest denominator convention: fixed 365 days (default) or actual 365/366 days per calendar year. */
  dayCountBasis?: DayCountBasis;
  rateSchedule: InterestRateTier[];
}

export interface ScheduledPaymentOverride {
  installmentNumber: number;
  isPaid: boolean;
  paidDate: string;
  totalPaid: number;
  /** Optional exact interest amount from bank receipt to keep principal 100% reconciled with bank statement. */
  actualInterestPaid?: number | null;
  note: string;
}

export interface AdHocPayment {
  id: string;
  paidDate: string;
  amount: number;
  /** Optional exact interest amount from bank receipt for this ad-hoc payment. */
  actualInterestPaid?: number | null;
  note: string;
}

export type ExpenseCategory =
  | 'common_fee'
  | 'fire_insurance'
  | 'renovation'
  | 'other';

export interface CondoExpense {
  id: string;
  date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  note: string;
  /** Optional recurrence interval in months (e.g. 12 = annual common fee, 36 = 3-year fire insurance). */
  recurrenceMonths?: number | null;
  /** Optional next renewal/due date (ISO YYYY-MM-DD) for reminder tracking and push alerts. */
  nextDueDate?: string | null;
}

export type LoanAccountCategory = 'main' | 'decoration' | 'insurance';

export type SubLoanCategory = Exclude<LoanAccountCategory, 'main'>;

export interface SubLoanAccount {
  id: string;
  category: SubLoanCategory;
  name: string;
  /** Whether interest paid on this sub-loan counts toward the Thai ฿100,000/yr mortgage interest tax deduction. Defaults to false. */
  taxDeductible?: boolean;
  config: LoanConfig;
  scheduledPayments: Record<number, ScheduledPaymentOverride>;
  adHocPayments: AdHocPayment[];
}

export interface LoanAccountDescriptor {
  id: string;
  category: LoanAccountCategory;
  name: string;
  taxDeductible: boolean;
  config: LoanConfig;
  scheduledPayments: Record<number, ScheduledPaymentOverride>;
  adHocPayments: AdHocPayment[];
}

export type LoanCycleActionType = 'retention' | 'refinance';

export interface LoanCycleEvent {
  id: string;
  actionType: LoanCycleActionType;
  accountId: string;
  accountName: string;
  /** First installment number where the new promo rate takes effect (e.g. 37 = after month 36). */
  effectiveFromMonth: number;
  effectiveDate: string;
  balanceAtEvent: number;
  bankName?: string;
  promoRate: number;
  promoMonths: number;
  postRate: number;
  upfrontFee: number;
  newScheduledPayment?: number | null;
  mrtaRefundChecked?: boolean;
  note: string;
  createdAt: string;
}

export interface CondoLoanState {
  version: 1;
  config: LoanConfig;
  scheduledPayments: Record<number, ScheduledPaymentOverride>;
  adHocPayments: AdHocPayment[];
  /** Optional separate loan accounts under the same condo (e.g. decoration loan, MRTA insurance loan). */
  subLoans?: SubLoanAccount[];
  /** Historical log of real Retention / Refinance cycles applied to accounts. */
  loanEvents?: LoanCycleEvent[];
  expenses: CondoExpense[];
  updatedAt: string;
}

export interface ScheduleRow {
  id: string;
  kind: 'scheduled' | 'adhoc';
  installmentNumber: number | null;
  adHocId?: string;
  dueDate: string | null;
  paidDate: string | null;
  effectiveDate: string;
  status: 'paid' | 'upcoming' | 'overdue';
  daysElapsed: number;
  annualRate: number;
  scheduledPayment: number;
  extraPayment: number;
  totalPaid: number;
  interestPaid: number;
  principalPaid: number;
  unpaidInterestAfter: number;
  isInterestOverridden: boolean;
  remainingPrincipal: number;
  cumulativePrincipalPaid: number;
  cumulativeInterestPaid: number;
  note: string;
}

export interface ChartPoint {
  monthIndex: number;
  label: string;
  yearLabel: string;
  date: string;
  normalBalance: number;
  actualBalance: number;
}

export interface RefinanceMilestone {
  targetDate: string;
  daysRemaining: number;
  monthsRemaining: number;
  milestoneMonths: number;
  projectedBalanceAtMilestone: number;
  status: 'upcoming' | 'soon' | 'due';
}

export interface YearlyInterestSummary {
  year: number;
  interestPaid: number;
  principalPaid: number;
  totalPaid: number;
  taxDeductibleInterest: number;
  remainingTaxAllowance: number;
  paymentsCount: number;
}

export interface LoanProjectionSummary {
  initialLoanAmount: number;
  remainingPrincipal: number;
  unpaidInterest: number;
  totalPaid: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  totalExtraPaid: number;
  payoffProgressPercent: number;
  paidInstallmentsCount: number;
  remainingInstallmentsCount: number;
  projectedTotalMonths: number;
  termMonths: number;
  projectedPayoffDate: string;
  baselinePayoffDate: string;
  baselineTotalInterest: number;
  actualProjectedTotalInterest: number;
  estimatedInterestSaved: number;
  monthsSaved: number;
  currentAnnualRate: number;
  dailyInterestNow: number;
  nextDueRow: ScheduleRow | null;
  overdueCount: number;
  refinance: RefinanceMilestone;
  isAmortizationWarning: boolean;
  isTermExceededWarning: boolean;
  hasOutOfOrderPaymentWarning: boolean;
  yearlyInterestSummaries: YearlyInterestSummary[];
  currentYearTaxSummary: YearlyInterestSummary;
}

export interface LoanProjectionResult {
  rows: ScheduleRow[];
  summary: LoanProjectionSummary;
  chartFullTerm: ChartPoint[];
  chartFirst36Months: ChartPoint[];
}

export interface PaymentImpactPreview {
  days: number;
  effectiveAnnualRate: number;
  previousPrincipal: number;
  calculatedInterest: number;
  unpaidInterestCarryIn: number;
  totalInterestDue: number;
  interestPaid: number;
  principalPaid: number;
  remainingPrincipal: number;
  extraPayment: number;
  cappedPayoffAmount: number;
  isOverpayingLoan: boolean;
  isBeforeStartDate: boolean;
}

export interface SimulationParams {
  extraMonthly: number;
  annualLumpSum: number;
  annualLumpSumMonth: number;
}

export interface SimulationChartPoint {
  monthIndex: number;
  label: string;
  date: string;
  normalBalance: number;
  currentBalance: number;
  simulatedBalance: number;
}

export interface SimulationResult {
  currentPayoffDate: string;
  simulatedPayoffDate: string;
  monthsSavedVsCurrent: number;
  monthsSavedVsBaseline: number;
  interestSavedVsCurrent: number;
  interestSavedVsBaseline: number;
  currentProjectedInterest: number;
  simulatedProjectedInterest: number;
  baselineTotalInterest: number;
  milestoneMonths: number;
  currentBalanceAtMilestone: number;
  simulatedBalanceAtMilestone: number;
  isAmortizationWarning: boolean;
  chartSeries: SimulationChartPoint[];
}

export interface RefinanceComparisonParams {
  atMonth: number;
  refinancePromoRate: number;
  refinancePromoMonths: number;
  refinancePostRate: number;
  refinanceFee: number;
  retentionPromoRate: number;
  retentionPromoMonths: number;
  retentionPostRate: number;
  retentionFee: number;
  compareHorizonMonths?: number;
}

export interface RefinanceOptionMetrics {
  horizonInterest: number;
  upfrontFee: number;
  horizonNetCost: number;
  fullTermInterest: number;
  fullTermNetSavingVsStay: number;
  horizonNetSavingVsStay: number;
  payoffDate: string;
  totalMonths: number;
  breakEvenMonths: number | null;
}

export interface RefinanceComparisonResult {
  atMonth: number;
  refinanceDate: string;
  balanceAtRefinance: number;
  horizonMonths: number;
  stay: RefinanceOptionMetrics;
  retention: RefinanceOptionMetrics;
  refinance: RefinanceOptionMetrics;
  recommended: 'refinance' | 'retention' | 'stay';
}

export interface PortfolioScheduleRow extends ScheduleRow {
  accountId: string;
  accountCategory: LoanAccountCategory;
  accountName: string;
}

export interface PortfolioChartPoint extends ChartPoint {
  byAccount?: Record<string, number>;
}

export interface AccountProjectionEntry {
  account: LoanAccountDescriptor;
  projection: LoanProjectionResult;
}

export interface PortfolioProjectionSummary extends LoanProjectionSummary {
  totalScheduledMonthlyPayment: number;
  activeAccountsCount: number;
  totalAccountsCount: number;
  nonTaxDeductibleYearlyInterest: Record<number, number>;
  highestRateAccount: {
    accountId: string;
    accountName: string;
    category: LoanAccountCategory;
    currentAnnualRate: number;
    remainingPrincipal: number;
  } | null;
  nextDueByAccount: Array<{
    accountId: string;
    accountName: string;
    accountCategory: LoanAccountCategory;
    row: ScheduleRow;
  }>;
}

export interface PortfolioProjectionResult {
  accounts: AccountProjectionEntry[];
  rows: PortfolioScheduleRow[];
  summary: PortfolioProjectionSummary;
  chartFullTerm: PortfolioChartPoint[];
  chartFirst36Months: PortfolioChartPoint[];
}

export type PayoffStrategyId = 'avalanche' | 'snowball' | 'main_first';

export interface MultiAccountPayoffParams {
  extraMonthly: number;
  annualLumpSum: number;
  annualLumpSumMonth: number;
  /** When an account finishes early, roll its freed monthly payment into remaining accounts. */
  rolloverFreedPayment: boolean;
}

export interface StrategyAccountPayoff {
  accountId: string;
  accountName: string;
  category: LoanAccountCategory;
  payoffDate: string;
  payoffMonthIndex: number;
  totalInterest: number;
}

export interface MultiAccountStrategyResult {
  strategy: PayoffStrategyId;
  totalInterest: number;
  interestSavedVsCurrent: number;
  totalMonths: number;
  monthsSavedVsCurrent: number;
  payoffDate: string;
  firstAccountClearedDate: string | null;
  firstAccountClearedName: string | null;
  isAmortizationWarning: boolean;
  payoffOrder: StrategyAccountPayoff[];
}

export interface MultiAccountChartPoint {
  monthIndex: number;
  label: string;
  date: string;
  currentBalance: number;
  avalancheBalance: number;
  snowballBalance: number;
  mainFirstBalance: number;
}

export interface MultiAccountPayoffResult {
  currentTotalInterest: number;
  currentPayoffDate: string;
  currentTotalMonths: number;
  avalanche: MultiAccountStrategyResult;
  snowball: MultiAccountStrategyResult;
  mainFirst: MultiAccountStrategyResult;
  recommended: PayoffStrategyId;
  chartSeries: MultiAccountChartPoint[];
}

export interface ApplyLoanCycleInput {
  actionType: LoanCycleActionType;
  /** Target account IDs to apply the new rate cycle to (at least 1). */
  accountIds: string[];
  /** Apply new rate tier starting at `atMonth + 1` (e.g. 36 -> starts at installment 37). */
  atMonth: number;
  promoRate: number;
  promoMonths: number;
  postRate: number;
  upfrontFee: number;
  bankName?: string;
  newScheduledPayment?: number | null;
  recordFeeAsExpense?: boolean;
  mrtaRefundChecked?: boolean;
  note?: string;
}
