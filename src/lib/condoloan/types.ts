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

export interface HousingBenefitRateEntry {
  id: string;
  /** Effective start month in YYYY-MM format (e.g. "2026-08"). Applies to this month and onward until the next entry. */
  effectiveMonth: string;
  /** Monthly BAAC housing allowance amount in THB (>= 0). Default initial rate is 3,300 THB/month. */
  monthlyAmount: number;
  /** Note or reason for this rate (e.g. "อัตราเริ่มต้น", "เลื่อนตำแหน่งระดับ 7"). */
  note: string;
}

export interface HousingBenefitConfig {
  /** Whether BAAC housing benefit tracking is active. */
  enabled: boolean;
  /** Chronological rate adjustment history; past months always retain their historical effective rate. */
  rateHistory: HousingBenefitRateEntry[];
  /**
   * Per-month claim status overrides keyed by YYYY-MM (e.g. { "2026-09": false }).
   * Omitted or true means claimed (when an active rate applies); false means unclaimed/skipped for that month.
   */
  monthlyClaimOverrides: Record<string, boolean>;
}

export type CondoDocumentCategory =
  | 'receipt'
  | 'baac_claim'
  | 'loan_contract'
  | 'title_deed'
  | 'insurance'
  | 'tax_cert'
  | 'expense_receipt'
  | 'other';

export interface CondoDocument {
  id: string;
  title: string;
  category: CondoDocumentCategory;
  fileName: string;
  mimeType: string;
  fileSize: number;
  /** Object path inside private Supabase Storage bucket `condoloan-docs` (`<userId>/...`), or empty in local preview mode. */
  storagePath: string;
  /** Optional inline Data URL used only in local/preview mode (no Supabase) for small attachments. */
  localDataUrl?: string;
  /** Document or receipt date (ISO YYYY-MM-DD). */
  documentDate: string;
  /** Optional link to loan account / installment / ad-hoc payment / condo expense. */
  linkedAccountId?: string;
  linkedInstallmentNumber?: number;
  linkedAdHocId?: string;
  linkedExpenseId?: string;
  note: string;
  uploadedAt: string;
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
  /** Optional BAAC housing / mortgage allowance (สวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย ธ.ก.ส.). Reduces Out-of-Pocket only. */
  housingBenefit?: HousingBenefitConfig;
  /** Optional personal financial profile (salary, bonuses, other incomes, expenses, tax bracket, investment assumptions) for AI Payoff Advisor. */
  financialProfile?: FinancialProfile;
  /** Condo documents & attached bank payment receipts (stored in private `condoloan-docs` bucket). */
  documents?: CondoDocument[];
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

export type RowBenefitIneligibleReason =
  | 'global_disabled'
  | 'unchecked'
  | 'no_active_rate'
  | 'adhoc_same_month'
  | 'sub_loan'
  | 'duplicate_month';

export interface RowBenefitInfo {
  /** Canonical YYYY-MM billing month for this installment/payment. */
  benefitMonth: string;
  /** True when this row owns the monthly BAAC housing benefit slot (scheduled installment on main condo loan). */
  isBenefitSlot: boolean;
  /** Applicable BAAC monthly rate in effect for this month (THB), regardless of checkbox state. */
  applicableRate: number;
  /** Matched rate history entry active in this month, if any. */
  matchedRateEntry: HousingBenefitRateEntry | null;
  /** Whether the user has monthly claim enabled for this month. */
  isClaimed: boolean;
  /** Effective BAAC benefit credited to this row (THB, never exceeds row.totalPaid). */
  benefitAmount: number;
  /** Net out-of-pocket cash paid by user: max(0, totalPaid - benefitAmount). */
  netOutOfPocket: number;
  /** Share (%) of this row's payment covered by BAAC benefit. */
  benefitSharePercent: number;
  /** Explanation when benefitAmount is 0. */
  ineligibleReason?: RowBenefitIneligibleReason;
}

export interface MonthlyBenefitChartPoint {
  yearMonth: string;
  label: string;
  fullLabel: string;
  status: 'paid' | 'projected';
  totalPaid: number;
  benefitAmount: number;
  outOfPocket: number;
  benefitSharePercent: number;
  applicableRate: number;
}

export interface YearlyBenefitChartPoint {
  year: number;
  beYear: number;
  label: string;
  totalPaid: number;
  benefitAmount: number;
  outOfPocket: number;
  benefitSharePercent: number;
  paidMonths: number;
  projectedMonths: number;
}

export interface CumulativeBenefitChartPoint {
  monthIndex: number;
  yearMonth: string;
  label: string;
  fullLabel: string;
  isActual: boolean;
  cumulativeBenefit: number;
  cumulativeOutOfPocket: number;
  cumulativeTotalPaid: number;
}

export interface HousingBenefitSummary {
  enabled: boolean;
  /** Cumulative BAAC benefit received on paid installments up to today. */
  cumulativeBenefit: number;
  /** Count of paid months where BAAC benefit was received. */
  claimedPaidMonthsCount: number;
  /** Count of paid main-loan installments where BAAC benefit was skipped/unclaimed or 0. */
  skippedPaidMonthsCount: number;
  /** Current calendar year (CE, e.g. 2026). */
  currentYear: number;
  /** Cumulative BAAC benefit received on paid installments in currentYear (YTD). */
  ytdBenefit: number;
  /** Count of paid benefit-receiving months in currentYear. */
  ytdMonthsCount: number;
  /** Active BAAC monthly rate effective as of todayIso (0 if globally disabled or before earliest rate). */
  currentMonthlyRate: number;
  /** Active rate entry as of todayIso, if any. */
  currentRateEntry: HousingBenefitRateEntry | null;
  /** Next scheduled future rate adjustment (effectiveMonth > currentMonth), if any. */
  nextScheduledRateEntry: HousingBenefitRateEntry | null;
  /** Total loan cash paid so far in active scope (matches summary.totalPaid). */
  totalLoanPaid: number;
  /** Net cash paid out-of-pocket so far: max(0, totalLoanPaid - cumulativeBenefit). */
  netOutOfPocket: number;
  /** Cumulative share (%) of total paid loan covered by BAAC benefit. */
  cumulativeCoveragePercent: number;
  /** Reference monthly installment used for monthly coverage % comparison. */
  referenceMonthlyInstallment: number;
  /** Monthly BAAC benefit capped to referenceMonthlyInstallment. */
  referenceMonthlyBenefit: number;
  /** Monthly net out-of-pocket based on current rate vs reference monthly installment. */
  referenceMonthlyOutOfPocket: number;
  /** Monthly share (%) of monthly installment covered by current BAAC rate. */
  monthlyCoveragePercent: number;
  /** Projected future BAAC benefit over remaining unpaid installments (using current rate / scheduled rate history). */
  projectedFutureBenefit: number;
  /** Projected future BAAC benefit computed strictly at flat currentMonthlyRate over remaining eligible installments. */
  projectedFutureBenefitAtCurrentRate: number;
  /** True when future rateHistory entries exist after currentMonth and alter projectedFutureBenefit. */
  hasFutureRateSchedule: boolean;
  /** Number of remaining unpaid installments projected to receive BAAC benefit. */
  remainingEligibleMonthsCount: number;
  /** Total lifetime BAAC benefit: cumulativeBenefit + projectedFutureBenefit. */
  projectedLifetimeBenefit: number;
  /** Total lifetime loan payment (paid + projected remaining). */
  projectedLifetimeTotalPaid: number;
  /** Projected lifetime out-of-pocket: max(0, projectedLifetimeTotalPaid - projectedLifetimeBenefit). */
  projectedLifetimeOutOfPocket: number;
  /** Projected lifetime share (%) covered by BAAC benefit. */
  projectedLifetimeCoveragePercent: number;
  /** True when user is currently viewing a non-main sub-loan only (decoration / MRTA). */
  isSubLoanOnlyView: boolean;
}

export interface HousingBenefitEvaluationResult {
  config: HousingBenefitConfig;
  summary: HousingBenefitSummary;
  /** Map keyed by PortfolioScheduleRow.id (or ScheduleRow.id). */
  rowBenefitMap: Record<string, RowBenefitInfo>;
  /** Monthly stacked comparison series (recent paid + upcoming preview window). */
  monthlyChart: MonthlyBenefitChartPoint[];
  /** Full-term or multi-year stacked bar comparison series by calendar year. */
  yearlyChart: YearlyBenefitChartPoint[];
  /** Cumulative benefit & out-of-pocket trajectory across the loan term. */
  cumulativeChart: CumulativeBenefitChartPoint[];
}

export interface YearlyAmortizationPoint {
  year: number;
  beYear: number;
  label: string;
  principalPaid: number;
  interestPaid: number;
  extraPaid: number;
  totalPaid: number;
  principalSharePercent: number;
  interestSharePercent: number;
  endingPrincipal: number;
  hasPaidRows: boolean;
  isActualOnly: boolean;
  isPrincipalAhead: boolean;
}

export interface CrossoverInstallmentInfo {
  installmentNumber: number | null;
  effectiveDate: string;
  principalPaid: number;
  interestPaid: number;
}

export interface AmortizationBreakdownResult {
  yearlyPoints: YearlyAmortizationPoint[];
  crossoverYear: YearlyAmortizationPoint | null;
  crossoverInstallment: CrossoverInstallmentInfo | null;
  alreadyPrincipalAheadFromStart: boolean;
  totalLifetimePrincipal: number;
  totalLifetimeInterest: number;
  lifetimePrincipalPercent: number;
  lifetimeInterestPercent: number;
}

export interface ParsedBankReceipt {
  matchedFieldsCount: number;
  paidDate?: string;
  totalPaid?: number;
  principalPaid?: number;
  interestPaid?: number;
  lateInterestPaid?: number;
  feePaid?: number;
  remainingPrincipal?: number;
  annualRate?: number;
  accountNumber?: string;
  branchName?: string;
  loanType?: string;
  nextDueDate?: string;
  nextDueAmount?: number;
  nextDueInterest?: number;
  nextDuePrincipal?: number;
  mrrRate?: number;
  mlrRate?: number;
  mathVerified: boolean;
  warnings: string[];
}

export type ReceiptScanMethod = 'pdf_text' | 'gemini_vision';

export interface ReceiptScanResult {
  ok: boolean;
  method?: ReceiptScanMethod;
  model?: string;
  parsed?: ParsedBankReceipt;
  extractedTextPreview?: string;
  aiVisionConfigured: boolean;
  needsPassword?: boolean;
  passwordIncorrect?: boolean;
  wasEncryptedPdf?: boolean;
  fallbackReason?: string;
  error?: string;
}

export interface AnnualReportMonthlyRow {
  month: number;
  yearMonth: string;
  monthLabel: string;
  paidCount: number;
  projectedCount: number;
  scheduledPaid: number;
  extraPaid: number;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  benefitAmount: number;
  netOutOfPocket: number;
  endingPrincipal: number | null;
}

export interface AnnualReportAccountRow {
  accountId: string;
  accountName: string;
  category: LoanAccountCategory;
  taxDeductible: boolean;
  paymentsCount: number;
  totalPaid: number;
  principalPaid: number;
  interestPaid: number;
  extraPaid: number;
  endingPrincipal: number;
}

export interface AnnualLoanReportData {
  year: number;
  beYear: number;
  includeProjected: boolean;
  availableYears: number[];
  condoName: string;
  generatedDateIso: string;
  openingPrincipal: number;
  closingPrincipal: number;
  netPrincipalReduced: number;
  totalLoanPaid: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  totalExtraPaid: number;
  paymentsCount: number;
  paidPaymentsCount: number;
  projectedPaymentsCount: number;
  taxDeductibleInterest: number;
  nonTaxDeductibleInterest: number;
  remainingTaxAllowance: number;
  taxCapThb: number;
  housingBenefitEnabled: boolean;
  totalHousingBenefit: number;
  benefitClaimedMonths: number;
  benefitSkippedMonths: number;
  netLoanOutOfPocket: number;
  totalExpenses: number;
  expensesByCategory: Record<ExpenseCategory, number>;
  expensesList: CondoExpense[];
  grossTotalOwnershipCost: number;
  netTotalOwnershipCost: number;
  monthlyRows: AnnualReportMonthlyRow[];
  accountRows: AnnualReportAccountRow[];
  loanEventsInYear: LoanCycleEvent[];
  documentsInYearCount: number;
}

export type PayoffGoalPriority =
  | 'balanced'
  | 'fastest_payoff'
  | 'cashflow_first'
  | 'wealth_max';

export interface BonusIncomeEntry {
  id: string;
  label: string;
  amount: number;
  month: number;
}

export type ExtraIncomeFrequency = 'monthly' | 'annual' | 'one_time';

export interface ExtraIncomeEntry {
  id: string;
  label: string;
  amount: number;
  frequency: ExtraIncomeFrequency;
  month?: number | null;
}

export interface FinancialProfile {
  monthlySalary: number;
  monthlyFixedExpenses: number;
  currentEmergencyFund: number;
  targetEmergencyMonths: number;
  maxDsrPercent: number;
  annualBonuses: BonusIncomeEntry[];
  otherIncomes: ExtraIncomeEntry[];
  marginalTaxRatePercent: number;
  expectedInvestmentReturnPercent: number;
  goalPriority: PayoffGoalPriority;
  maxBonusAllocationPercent: number;
  includeHousingBenefitInCashflow: boolean;
  updatedAt?: string;
}

export interface ScheduledLumpSumRule {
  month: number;
  amount: number;
  oneTimeOnly?: boolean;
}

export interface FlexiblePayoffParams {
  extraMonthly: number;
  lumpSumRules: ScheduledLumpSumRule[];
  strategy: PayoffStrategyId | 'none';
  rolloverFreedPayment: boolean;
  accountIds?: string[];
}

export interface FutureMonthlyCashflowPoint {
  monthOffset: number;
  ym: string;
  scheduledPaid: number;
  extraApplied: number;
  totalPaid: number;
  interestPaid: number;
  remainingPrincipal: number;
}

export interface FlexiblePayoffRunResult {
  totalInterest: number;
  futureInterest: number;
  totalMonths: number;
  remainingMonthsFromNow: number;
  payoffDate: string;
  isAmortizationWarning: boolean;
  balanceAtMilestone: number;
  totalFutureExtraApplied: number;
  payoffOrder: StrategyAccountPayoff[];
  yearlyDeductibleInterest: Record<number, number>;
  yearlyNonDeductibleInterest: Record<number, number>;
  futureMonthlyCashflows: FutureMonthlyCashflowPoint[];
  balanceByMonth: number[];
  dateByMonth: string[];
}

export type PayoffPlanId =
  | 'conservative'
  | 'balanced'
  | 'aggressive'
  | 'bonus_only';

export interface CashflowCapacitySummary {
  monthlySalary: number;
  monthlyRecurringOtherIncome: number;
  totalMonthlyIncome: number;
  annualBonusTotal: number;
  annualOtherLumpSumTotal: number;
  oneTimeExtraIncomeTotal: number;
  totalAnnualIncome: number;
  totalScheduledMonthlyPayment: number;
  housingBenefitMonthly: number;
  netMonthlyLoanOutOfPocket: number;
  monthlyFixedExpenses: number;
  monthlyEssentialOutflow: number;
  monthlyFreeCashflow: number;
  currentDsrPercent: number;
  safeMaxMonthlyExtra: number;
  requiredEmergencyFund: number;
  currentEmergencyFund: number;
  emergencyFundGap: number;
  emergencyFundMonthsCovered: number;
  monthsToFillEmergencyFund: number | null;
  estimatedMarginalTaxRatePercent: number;
}

export interface TaxOptimizationSummary {
  marginalTaxRatePercent: number;
  currentYearProjectedDeductibleInterest: number;
  currentYearTaxRefund: number;
  taxCapThb: number;
  remainingTaxCapThisYear: number;
  weightedNominalRatePercent: number;
  effectiveAfterTaxRatePercent: number;
  hasNonDeductibleSubLoans: boolean;
  nonDeductibleRemainingPrincipal: number;
  highestNonDeductibleRatePercent: number | null;
}

export type PayoffVsInvestPathId =
  | 'payoff_100'
  | 'hybrid_50_50'
  | 'invest_100';

export interface PayoffVsInvestPathResult {
  id: PayoffVsInvestPathId;
  label: string;
  endingInvestmentPortfolio: number;
  totalFutureInterestPaid: number;
  totalFutureTaxRefund: number;
  payoffDate: string;
  remainingMonthsToPayoff: number;
  netWealthAtHorizon: number;
}

export interface PayoffVsInvestChartPoint {
  yearOffset: number;
  year: number;
  label: string;
  payoff100NetWealth: number;
  hybrid5050NetWealth: number;
  invest100NetWealth: number;
}

export interface PayoffVsInvestComparison {
  planId: PayoffPlanId;
  horizonMonths: number;
  expectedInvestmentReturnPercent: number;
  breakEvenInvestmentReturnPercent: number;
  payoff100: PayoffVsInvestPathResult;
  hybrid5050: PayoffVsInvestPathResult;
  invest100: PayoffVsInvestPathResult;
  wealthWinner: PayoffVsInvestPathId;
  netAdvantagePayoffVsInvest: number;
  chartSeries: PayoffVsInvestChartPoint[];
}

export interface PayoffScenarioSummary {
  id: PayoffPlanId;
  title: string;
  tagline: string;
  extraMonthly: number;
  annualBonusAllocated: number;
  oneTimeAllocated: number;
  primaryBonusMonth: number;
  lumpSumRules: ScheduledLumpSumRule[];
  strategy: PayoffStrategyId;
  payoffDate: string;
  monthsSavedVsCurrent: number;
  grossInterestSavedVsCurrent: number;
  taxRefundCurrent: number;
  taxRefundPlan: number;
  taxShieldLost: number;
  netInterestSavedAfterTax: number;
  balanceAtMilestone: number;
  dsrAfterExtraPercent: number;
  monthlyLeftoverAfterExtra: number;
  payoffOrder: StrategyAccountPayoff[];
  isAmortizationWarning: boolean;
  investComparison: PayoffVsInvestComparison;
}

export interface PayoffAdvisorAnalysis {
  todayIso: string;
  isAlreadyPaidOff: boolean;
  accountsCount: number;
  accountsSnapshot: Array<{
    id: string;
    name: string;
    category: LoanAccountCategory;
    remainingPrincipal: number;
    currentAnnualRate: number;
    scheduledPayment: number;
    taxDeductible: boolean;
    nextRateStepUp?: {
      fromMonth: number;
      annualRate: number;
      label: string;
    } | null;
  }>;
  refinanceMilestoneMonths: number;
  refinanceDaysRemaining: number;
  currentPayoffDate: string;
  currentRemainingMonths: number;
  currentTotalInterest: number;
  currentBalanceAtMilestone: number;
  cashflow: CashflowCapacitySummary;
  tax: TaxOptimizationSummary;
  recommendedPlanId: PayoffPlanId;
  scenarios: PayoffScenarioSummary[];
  monthlyVsLumpEfficiency: {
    annualizedBudget: number;
    monthlyInterestSaved: number;
    lumpOnlyInterestSaved: number;
    monthlyAdvantageThb: number;
  } | null;
  multiAccountOrderAdvantage: {
    recommendedStrategy: PayoffStrategyId;
    avalancheInterestSaved: number;
    mainFirstInterestSaved: number;
    spreadThb: number;
  } | null;
}

export interface AiAdvisorActionStep {
  title: string;
  detail: string;
  timing: string;
  priority: 'high' | 'medium' | 'low';
}

export interface AiAdvisorNarrative {
  headline: string;
  recommendedPlanId: PayoffPlanId;
  executiveSummary: string;
  actionSteps: AiAdvisorActionStep[];
  payoffVsInvestVerdict: string;
  taxOptimizationTip: string;
  riskWarnings: string[];
  multiAccountAdvice?: string | null;
}

export interface PayoffAdvisorApiResponse {
  ok: boolean;
  source?: 'gemini_ai' | 'rule_based';
  model?: string;
  aiConfigured: boolean;
  fallbackReason?: string;
  generatedAt?: string;
  analysis?: PayoffAdvisorAnalysis;
  narrative?: AiAdvisorNarrative;
  error?: string;
}


