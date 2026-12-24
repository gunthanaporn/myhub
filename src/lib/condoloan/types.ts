export interface InterestRateTier {
  id: string;
  label: string;
  fromMonth: number;
  toMonth: number | null;
  annualRate: number;
}

export interface LoanConfig {
  condoName: string;
  initialLoanAmount: number;
  startDate: string;
  termMonths: number;
  scheduledPayment: number;
  dueDay: number;
  refinanceMilestoneMonths: number;
  rateSchedule: InterestRateTier[];
}

export interface ScheduledPaymentOverride {
  installmentNumber: number;
  isPaid: boolean;
  paidDate: string;
  totalPaid: number;
  note: string;
}

export interface AdHocPayment {
  id: string;
  paidDate: string;
  amount: number;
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
}

export interface CondoLoanState {
  version: 1;
  config: LoanConfig;
  scheduledPayments: Record<number, ScheduledPaymentOverride>;
  adHocPayments: AdHocPayment[];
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

export interface LoanProjectionSummary {
  initialLoanAmount: number;
  remainingPrincipal: number;
  totalPaid: number;
  totalPrincipalPaid: number;
  totalInterestPaid: number;
  totalExtraPaid: number;
  payoffProgressPercent: number;
  paidInstallmentsCount: number;
  remainingInstallmentsCount: number;
  projectedPayoffDate: string;
  baselinePayoffDate: string;
  baselineTotalInterest: number;
  actualProjectedTotalInterest: number;
  estimatedInterestSaved: number;
  monthsSaved: number;
  currentAnnualRate: number;
  nextDueRow: ScheduleRow | null;
  overdueCount: number;
  refinance: RefinanceMilestone;
  isAmortizationWarning: boolean;
}

export interface LoanProjectionResult {
  rows: ScheduleRow[];
  summary: LoanProjectionSummary;
  chartFullTerm: ChartPoint[];
  chartFirst36Months: ChartPoint[];
}

export interface SimulationParams {
  extraMonthly: number;
  annualLumpSum: number;
  annualLumpSumMonth: number;
}

export interface SimulationChartPoint {
  monthIndex: number;
  label: string;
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
  isAmortizationWarning: boolean;
  chartSeries: SimulationChartPoint[];
}
