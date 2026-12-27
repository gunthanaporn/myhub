'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Coins,
  FileCheck2,
  Flame,
  Landmark,
  Paintbrush,
  PiggyBank,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '@/components/ThemeProvider';
import {
  AnimatedNumber,
  Reveal,
  usePrefersReducedMotion,
} from '@/components/ui/MotionPrimitives';
import {
  formatMilestoneLabel,
  formatMonthsToThaiDuration,
  formatThaiDate,
} from '@/lib/condoloan/dates';
import {
  buildAmortizationBreakdown,
  TAX_DEDUCTION_CAP_THB,
} from '@/lib/condoloan/engine';
import type {
  AccountProjectionEntry,
  HousingBenefitEvaluationResult,
  LoanAccountCategory,
  PortfolioChartPoint,
  PortfolioProjectionResult,
  ScheduleRow,
  SubLoanCategory,
} from '@/lib/condoloan/types';
import {
  formatBaht,
  formatPercent,
  formatThb,
  formatThbCompact,
  getChartPalette,
  LOAN_ACCOUNT_META,
} from './formatters';
import {
  HousingBenefitChartCard,
  HousingBenefitSummaryCard,
} from './HousingBenefitSection';
import { PrincipalInterestChartCard } from './PrincipalInterestChartCard';

interface DashboardTabProps {
  selectedAccountId: 'all' | string;
  portfolio: PortfolioProjectionResult;
  activeEntry: AccountProjectionEntry | null;
  benefitEvaluation: HousingBenefitEvaluationResult;
  onSelectAccount: (accountId: 'all' | string) => void;
  onAddSubLoan: (category: SubLoanCategory) => void;
  onRecordNextPayment: (accountId: string, row: ScheduleRow) => void;
  onRecordAllDueThisCycle: (items: Array<{ accountId: string; row: ScheduleRow }>) => void;
  onOpenAdHocModal: (accountId?: string) => void;
  onOpenBenefitModal: () => void;
  onGoToSchedule: () => void;
  onGoToSimulator: () => void;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    dataKey?: string;
    value?: number;
    payload?: PortfolioChartPoint;
  }>;
  accounts?: AccountProjectionEntry[];
}

function AccountCategoryIcon({
  category,
  className = 'h-4 w-4',
}: {
  category: LoanAccountCategory;
  className?: string;
}) {
  if (category === 'decoration') return <Paintbrush className={className} />;
  if (category === 'insurance') return <ShieldCheck className={className} />;
  return <Landmark className={className} />;
}

function BalanceChartTooltip({ active, payload, accounts }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const diff = Math.max(0, point.normalBalance - point.actualBalance);
  const showBreakdown =
    accounts && accounts.length > 1 && point.byAccount && Object.keys(point.byAccount).length > 1;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {point.label} · {point.yearLabel}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            แผนปกติ
          </span>
          <span className="font-medium text-stone-700 dark:text-slate-200">
            ฿{formatThb(point.normalBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            แผนปัจจุบัน (รวมโปะ)
          </span>
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(point.actualBalance)}
          </span>
        </div>
        {showBreakdown && (
          <div className="mt-1.5 space-y-1 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
            {accounts.map(({ account }) => {
              const bal = point.byAccount?.[account.id] ?? 0;
              const meta = LOAN_ACCOUNT_META[account.category];
              return (
                <div key={account.id} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: meta.dotColor }}
                    />
                    {account.name}
                  </span>
                  <span className="font-medium text-stone-700 dark:text-slate-300">
                    ฿{formatThb(bal)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {diff > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
            <span className="text-stone-500 dark:text-slate-400">เงินต้นลดลงกว่าแผนปกติ</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              -฿{formatThb(diff)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function DashboardTab({
  selectedAccountId,
  portfolio,
  activeEntry,
  benefitEvaluation,
  onSelectAccount,
  onAddSubLoan,
  onRecordNextPayment,
  onRecordAllDueThisCycle,
  onOpenAdHocModal,
  onOpenBenefitModal,
  onGoToSchedule,
  onGoToSimulator,
}: DashboardTabProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [chartRange, setChartRange] = useState<'full' | 'promo'>('full');
  const [selectedTaxYear, setSelectedTaxYear] = useState<number | null>(null);
  const [confirmBatchPay, setConfirmBatchPay] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const isCombinedView = selectedAccountId === 'all' && portfolio.accounts.length > 1;
  const currentAccount = activeEntry?.account ?? null;
  const summary = isCombinedView ? portfolio.summary : activeEntry!.projection.summary;
  const chartFullTerm: PortfolioChartPoint[] = isCombinedView
    ? portfolio.chartFullTerm
    : activeEntry!.projection.chartFullTerm;
  const chartFirst36Months: PortfolioChartPoint[] = isCombinedView
    ? portfolio.chartFirst36Months
    : activeEntry!.projection.chartFirst36Months;

  const chartData = chartRange === 'full' ? chartFullTerm : chartFirst36Months;
  const scopedRows = isCombinedView ? portfolio.rows : activeEntry!.projection.rows;
  const amortizationBreakdown = useMemo(
    () => buildAmortizationBreakdown(scopedRows),
    [scopedRows]
  );
  const palette = getChartPalette(theme === 'dark');

  const milestoneLabel = formatMilestoneLabel(summary.refinance.milestoneMonths);
  const promoWindowMonths = Math.max(0, chartFirst36Months.length - 1);
  const refinanceCountdownText =
    summary.refinance.daysRemaining <= 0
      ? 'ครบกำหนดแล้ว สามารถยื่นขอ Retention / Refinance ได้ทันที'
      : `อีก ${formatMonthsToThaiDuration(summary.refinance.monthsRemaining)} (${formatThb(summary.refinance.daysRemaining)} วัน)`;

  const principalShareOfPaid =
    summary.totalPaid > 0
      ? Math.round((summary.totalPrincipalPaid / summary.totalPaid) * 100)
      : 0;

  // Tax deduction year selection
  const availableTaxYears = summary.yearlyInterestSummaries;
  const activeTaxSummary =
    (selectedTaxYear !== null
      ? availableTaxYears.find((y) => y.year === selectedTaxYear)
      : undefined) ??
    (summary.currentYearTaxSummary.paymentsCount > 0
      ? summary.currentYearTaxSummary
      : availableTaxYears[0] ?? summary.currentYearTaxSummary);
  const taxProgressPercent = Math.min(
    100,
    Math.round((activeTaxSummary.taxDeductibleInterest / TAX_DEDUCTION_CAP_THB) * 100)
  );
  const isNonDeductibleSingleAccount = Boolean(currentAccount && !currentAccount.taxDeductible);
  const excludedSubLoanInterestForYear = isCombinedView
    ? portfolio.summary.nonTaxDeductibleYearlyInterest[activeTaxSummary.year] ?? 0
    : 0;

  const chartMaxMonth = chartData[chartData.length - 1]?.monthIndex ?? 0;
  const showMilestoneLine =
    summary.refinance.milestoneMonths > 0 &&
    summary.refinance.milestoneMonths <= chartMaxMonth;

  const hasDecorationLoan = portfolio.accounts.some((a) => a.account.category === 'decoration');
  const hasInsuranceLoan = portfolio.accounts.some((a) => a.account.category === 'insurance');

  const heroBarClass = currentAccount
    ? LOAN_ACCOUNT_META[currentAccount.category].progressBarClass
    : 'from-[#3f7660] via-emerald-400 to-teal-500';

  const nextDueItemsCombined = portfolio.summary.nextDueByAccount;
  const totalCombinedNextDue = nextDueItemsCombined.reduce(
    (sum, item) => sum + item.row.totalPaid,
    0
  );

  return (
    <div className="space-y-6">
      {/* Hero Payoff Progress Card */}
      <section className="surface-card-warm relative overflow-hidden rounded-2xl p-6">
        <div
          aria-hidden="true"
          className={`animate-gradient-subtle pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${heroBarClass} opacity-85`}
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-stone-500 dark:text-slate-400">
              {currentAccount && portfolio.accounts.length > 1 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${LOAN_ACCOUNT_META[currentAccount.category].badgeClass}`}
                >
                  <AccountCategoryIcon category={currentAccount.category} className="h-3 w-3" />
                  {currentAccount.name}
                </span>
              )}
              <span>
                {isCombinedView
                  ? `ยอดเงินต้นคงเหลือรวม (${portfolio.accounts.length} บัญชี) · ดอกเบี้ยเฉลี่ย ${formatPercent(summary.currentAnnualRate)}/ปี`
                  : `ยอดเงินต้นคงเหลือปัจจุบัน · ดอกเบี้ยช่วงนี้ ${formatPercent(summary.currentAnnualRate)}/ปี`}
              </span>
              {summary.dailyInterestNow > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60">
                  <Flame className="h-3 w-3" />
                  ดอกเบี้ยเดินวันละ{' '}
                  <AnimatedNumber value={summary.dailyInterestNow} decimals={2} prefix="฿" />
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-3">
              <AnimatedNumber
                value={summary.remainingPrincipal}
                decimals={2}
                prefix="฿"
                className="text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl dark:text-slate-50"
              />
              <span className="text-sm text-stone-500 tabular-nums dark:text-slate-400">
                จากวงเงินรวม <span className="privacy-sensitive">฿{formatThb(summary.initialLoanAmount)}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isCombinedView && summary.nextDueRow && currentAccount && (
              <button
                type="button"
                id="dashboard-record-next-btn"
                onClick={() => onRecordNextPayment(currentAccount.id, summary.nextDueRow!)}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
              >
                <CheckCircle2 className="h-4 w-4" />
                บันทึกจ่ายงวดที่ {summary.nextDueRow.installmentNumber}
              </button>
            )}
            {isCombinedView && nextDueItemsCombined[0] && (
              <button
                type="button"
                id="dashboard-record-next-btn"
                onClick={() =>
                  onRecordNextPayment(
                    nextDueItemsCombined[0].accountId,
                    nextDueItemsCombined[0].row
                  )
                }
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
              >
                <CheckCircle2 className="h-4 w-4" />
                {nextDueItemsCombined.length > 1
                  ? 'บันทึกจ่ายค่างวด'
                  : `บันทึกจ่าย (${nextDueItemsCombined[0].accountName})`}
              </button>
            )}
            <button
              type="button"
              id="dashboard-adhoc-btn"
              onClick={() =>
                onOpenAdHocModal(isCombinedView ? undefined : currentAccount?.id)
              }
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50/90 px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:border-stone-300 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              โปะกลางเดือน
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-stone-600 dark:text-slate-300">
              {isCombinedView ? 'ความคืบหน้าการตัดเงินต้นรวมทุกบัญชี' : 'ความคืบหน้าการตัดเงินต้น'}
            </span>
            <AnimatedNumber
              value={summary.payoffProgressPercent}
              decimals={2}
              suffix="%"
              className="font-bold text-[#3f7660] dark:text-emerald-400"
            />
          </div>
          <div
            role="progressbar"
            aria-valuenow={Math.round(summary.payoffProgressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="ความคืบหน้าการผ่อนเงินต้น"
            className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-slate-800"
          >
            <div
              className={`animate-gradient-subtle h-full rounded-full bg-gradient-to-r ${heroBarClass} transition-all duration-500 ease-out`}
              style={{
                width: `${
                  summary.payoffProgressPercent > 0
                    ? Math.max(summary.payoffProgressPercent, 1)
                    : 0
                }%`,
              }}
            />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 tabular-nums dark:text-slate-400">
            <span>
              ตัดเงินต้นไปแล้ว <span className="privacy-sensitive">฿{formatThb(summary.totalPrincipalPaid, 2)}</span> (คงเหลือ{' '}
              {formatPercent(100 - summary.payoffProgressPercent, 1)})
            </span>
            <span>
              {isCombinedView ? (
                <>
                  ค่างวดรวมทุกบัญชี <span className="privacy-sensitive">฿{formatThb(portfolio.summary.totalScheduledMonthlyPayment)}</span>/เดือน ·{' '}
                  {portfolio.summary.activeAccountsCount}/{portfolio.summary.totalAccountsCount} บัญชีที่กำลังผ่อน
                </>
              ) : (
                <>
                  ค่างวดขั้นต่ำ <span className="privacy-sensitive">฿{formatThb(currentAccount!.config.scheduledPayment)}</span>/เดือน · ครบกำหนดทุกวันที่{' '}
                  {currentAccount!.config.dueDay}
                </>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Multi-Account Breakdown Strip (shown when >= 2 accounts exist) */}
      {portfolio.accounts.length > 1 ? (
        <section aria-label="สรุปแยกตามบัญชีเงินกู้" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                แยกตามบัญชีเงินกู้ ({portfolio.accounts.length} บัญชี)
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                คลิกที่การ์ดเพื่อดูรายละเอียด ตารางผ่อน และจำลองการโปะเฉพาะบัญชีนั้น
              </p>
            </div>
            {(!hasDecorationLoan || !hasInsuranceLoan) && (
              <div className="flex flex-wrap gap-1.5">
                {!hasDecorationLoan && (
                  <button
                    type="button"
                    onClick={() => onAddSubLoan('decoration')}
                    className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-amber-200/90 bg-amber-50/75 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100/70 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    <Plus className="h-3 w-3" />
                    เพิ่มบัญชีตกแต่งเพิ่ม
                  </button>
                )}
                {!hasInsuranceLoan && (
                  <button
                    type="button"
                    onClick={() => onAddSubLoan('insurance')}
                    className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-indigo-200/90 bg-indigo-50/75 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    เพิ่มบัญชีประกัน MRTA
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {portfolio.accounts.map(({ account, projection: accProj }, idx) => {
              const meta = LOAN_ACCOUNT_META[account.category];
              const isSelected = selectedAccountId === account.id;
              const isHighestSubLoan =
                account.category !== 'main' &&
                portfolio.summary.highestRateAccount?.accountId === account.id;
              const sharePercent =
                portfolio.summary.remainingPrincipal > 0
                  ? Math.round(
                      (accProj.summary.remainingPrincipal /
                        portfolio.summary.remainingPrincipal) *
                        100
                    )
                  : 0;

              return (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => onSelectAccount(isSelected ? 'all' : account.id)}
                  style={{ '--stagger-index': idx } as React.CSSProperties}
                  className={`surface-card-warm hover-lift stagger-item text-left rounded-2xl p-4 transition-all ${
                    isSelected
                      ? 'ring-2 ring-[#3f7660]/50 border-[#3f7660]/60 dark:ring-emerald-500/45 dark:border-emerald-600/70'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${meta.badgeClass}`}
                      >
                        <AccountCategoryIcon category={account.category} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-stone-900 dark:text-slate-100">
                          {account.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-stone-500 dark:text-slate-400">
                          <span>{formatPercent(accProj.summary.currentAnnualRate)}/ปี</span>
                          <span>·</span>
                          <span>
                            {account.taxDeductible ? 'ลดหย่อนภาษีได้' : 'ไม่ลดหย่อนภาษีบ้าน'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isHighestSubLoan ? (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        ดอกเบี้ยสูงสุด
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px] font-semibold tabular-nums text-stone-400 dark:text-slate-500">
                        {sharePercent}%
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="privacy-sensitive text-lg font-bold text-stone-900 dark:text-slate-50">
                      ฿{formatThb(accProj.summary.remainingPrincipal, 0)}
                    </span>
                    <span className="privacy-sensitive text-[11px] text-stone-500 dark:text-slate-400">
                      / ฿{formatThb(accProj.summary.initialLoanAmount)}
                    </span>
                  </div>

                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${meta.progressBarClass} transition-all duration-500`}
                      style={{
                        width: `${
                          accProj.summary.payoffProgressPercent > 0
                            ? Math.max(accProj.summary.payoffProgressPercent, 2)
                            : 0
                        }%`,
                      }}
                    />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                    <span>ค่างวด <span className="privacy-sensitive">฿{formatThb(account.config.scheduledPayment)}</span>/ด.</span>
                    <span>
                      ดอก <span className="privacy-sensitive">฿{formatThb(accProj.summary.dailyInterestNow, 2)}</span>/วัน
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        /* Subtle 1-click prompt to add Decoration / Insurance loan accounts when only main exists */
        <section className="surface-card-warm flex flex-col gap-3 rounded-2xl border-dashed p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <div className="font-bold text-stone-900 dark:text-slate-100">
                มีบัญชีเงินกู้ตกแต่งเพิ่ม หรือกู้ซื้อประกัน (MRTA) แยกสัญญาไหม?
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                เพิ่มบัญชีแยกเพื่อติดตามวงเงิน ดอกเบี้ย ค่างวด และการโปะของแต่ละสัญญาได้ชัดเจน พร้อมแยกลดหย่อนภาษีดอกเบี้ยบ้านให้อัตโนมัติ
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              id="dashboard-add-decoration-btn"
              onClick={() => onAddSubLoan('decoration')}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/85 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <Paintbrush className="h-3.5 w-3.5" />
              + บัญชีตกแต่งเพิ่ม
            </button>
            <button
              type="button"
              id="dashboard-add-insurance-btn"
              onClick={() => onAddSubLoan('insurance')}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/85 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              + บัญชีประกัน MRTA
            </button>
          </div>
        </section>
      )}

      {/* 4 Summary KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Annual Tax Deduction Interest Summary (up to ฿100,000/yr) */}
        <article
          style={{ '--stagger-index': 0 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item group rounded-2xl p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {isNonDeductibleSingleAccount
                ? 'ดอกเบี้ยสะสมรายปี'
                : 'ลดหย่อนภาษีดอกเบี้ยบ้าน'}
            </span>
            <div className="flex items-center gap-1.5">
              {availableTaxYears.length > 1 ? (
                <select
                  aria-label="เลือกปีภาษี"
                  value={activeTaxSummary.year}
                  onChange={(e) => setSelectedTaxYear(Number(e.target.value))}
                  className="input-smooth rounded-lg border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {availableTaxYears.map((y) => (
                    <option key={y.year} value={y.year}>
                      พ.ศ. {y.year + 543}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="shrink-0 whitespace-nowrap rounded-lg bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                  พ.ศ. {activeTaxSummary.year + 543}
                </span>
              )}
              <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-50 text-amber-700 transition-transform duration-200 group-hover:scale-105 dark:bg-amber-950/60 dark:text-amber-300">
                <FileCheck2 className="h-3.5 w-3.5" />
              </span>
            </div>
          </div>

          {isNonDeductibleSingleAccount ? (
            <>
              <div className="mt-2.5 flex items-baseline gap-1.5 tabular-nums">
                <AnimatedNumber
                  value={activeTaxSummary.interestPaid}
                  prefix="฿"
                  className="text-xl font-bold text-stone-900 dark:text-slate-50"
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-stone-500 dark:text-slate-400">
                บัญชีนี้ไม่นับเข้าสิทธิ์ลดหย่อนภาษีดอกเบี้ยบ้าน (ปรับได้ในหน้าตั้งค่า)
              </p>
            </>
          ) : (
            <>
              <div className="mt-2.5 flex items-baseline gap-1.5 tabular-nums">
                <AnimatedNumber
                  value={activeTaxSummary.taxDeductibleInterest}
                  prefix="฿"
                  className="text-xl font-bold text-stone-900 dark:text-slate-50"
                />
                <span className="text-[11px] text-stone-400 dark:text-slate-500">
                  / ฿100,000
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-500 ease-out"
                  style={{ width: `${taxProgressPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-stone-500 tabular-nums dark:text-slate-400">
                {activeTaxSummary.remainingTaxAllowance <= 0
                  ? 'ใช้สิทธิ์ลดหย่อนเต็ม ฿100,000 แล้ว'
                  : (
                    <>
                      เหลือสิทธิ์อีก <span className="privacy-sensitive">฿{formatThb(activeTaxSummary.remainingTaxAllowance)}</span> ({taxProgressPercent}%)
                    </>
                  )}
                {excludedSubLoanInterestForYear > 0 && (
                  <span className="block text-[10px] text-stone-400 dark:text-slate-500">
                    ไม่รวมดอกเบี้ยตกแต่ง/ประกัน <span className="privacy-sensitive">฿{formatThb(excludedSubLoanInterestForYear)}</span>
                  </span>
                )}
              </p>
            </>
          )}
        </article>

        {/* Card 2: Total Paid (Principal + Interest split) */}
        <article
          style={{ '--stagger-index': 1 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item group rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {isCombinedView ? 'ยอดชำระแล้วรวมทุกบัญชี' : 'ยอดที่ชำระไปแล้วทั้งหมด'}
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-50 text-sky-700 transition-transform duration-200 group-hover:scale-105 dark:bg-sky-950/60 dark:text-sky-300">
              <Coins className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-stone-900 dark:text-slate-50">
            <AnimatedNumber value={summary.totalPaid} prefix="฿" />
          </div>
          <div className="mt-2 space-y-1 text-[11px] tabular-nums">
            <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
              <span>ตัดเงินต้น ({principalShareOfPaid}%)</span>
              <span className="privacy-sensitive font-semibold">฿{formatThb(summary.totalPrincipalPaid)}</span>
            </div>
            <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
              <span>จ่ายดอกเบี้ย ({100 - principalShareOfPaid}%)</span>
              <span className="privacy-sensitive font-semibold">฿{formatThb(summary.totalInterestPaid)}</span>
            </div>
          </div>
        </article>

        {/* Card 3: Estimated Interest Saved */}
        <article
          style={{ '--stagger-index': 2 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item group rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              ดอกเบี้ยที่ประหยัดได้จากการโปะ
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] transition-transform duration-200 group-hover:scale-105 dark:bg-emerald-950/60 dark:text-emerald-300">
              <PiggyBank className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-[#3f7660] dark:text-emerald-400">
            <AnimatedNumber value={summary.estimatedInterestSaved} prefix="฿" />
          </div>
          <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
            โปะสะสม <span className="privacy-sensitive">฿{formatThb(summary.totalExtraPaid)}</span> · ย่นเวลาได้{' '}
            <span className="font-semibold text-stone-700 dark:text-slate-200">
              {formatMonthsToThaiDuration(summary.monthsSaved)}
            </span>
          </p>
        </article>

        {/* Card 4: Installments Progress & Projected Payoff */}
        <article
          style={{ '--stagger-index': 3 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item group rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {isCombinedView ? 'ปิดหนี้ครบทุกบัญชี' : 'งวดที่ผ่อนแล้ว / คงเหลือ'}
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-stone-100 text-stone-600 transition-transform duration-200 group-hover:scale-105 dark:bg-slate-800 dark:text-slate-300">
              <Calendar className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5 tabular-nums">
            <AnimatedNumber
              value={summary.paidInstallmentsCount}
              format={(v) => String(Math.round(v))}
              className="text-xl font-bold text-stone-900 dark:text-slate-50"
            />
            <span className="text-xs text-stone-500 dark:text-slate-400">
              / เหลือ {summary.remainingInstallmentsCount} งวด
            </span>
          </div>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
            คาดผ่อนหมด{' '}
            <span className="font-semibold text-stone-700 dark:text-slate-200">
              {formatThaiDate(summary.projectedPayoffDate)}
            </span>
          </p>
        </article>
      </section>

      {/* BAAC Housing Benefit Summary KPI Section */}
      <HousingBenefitSummaryCard
        evaluation={benefitEvaluation}
        isCombinedView={isCombinedView}
        onOpenManageModal={onOpenBenefitModal}
        onSwitchToMainOrAll={() =>
          onSelectAccount(portfolio.accounts.length > 1 ? 'all' : 'main')
        }
      />

      {/* Refinance Milestone Countdown Banner */}
      <Reveal delay={40}>
        <section
          className={`hover-lift rounded-2xl border p-5 transition-all duration-200 ${
            summary.refinance.status === 'due'
              ? 'border-rose-200/90 bg-gradient-to-r from-rose-50/90 to-white dark:border-rose-900/60 dark:from-rose-950/35 dark:to-slate-900/80'
              : summary.refinance.status === 'soon'
                ? 'border-amber-200/90 bg-gradient-to-r from-amber-50/90 to-white dark:border-amber-900/60 dark:from-amber-950/35 dark:to-slate-900/80'
                : 'border-stone-200/80 bg-gradient-to-r from-emerald-50/50 via-white/90 to-stone-50/80 dark:border-slate-800 dark:from-emerald-950/25 dark:via-slate-900/85 dark:to-slate-900/75'
          }`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5">
              <span
                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-2xs ${
                  summary.refinance.status === 'due'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
                    : summary.refinance.status === 'soon'
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                      : 'bg-emerald-100/80 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                <RefreshCw className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                    นับถอยหลังครบ {milestoneLabel} Refinance / Retention
                  </h2>
                  <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600 ring-1 ring-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                    ครบกำหนด {formatThaiDate(summary.refinance.targetDate)}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-slate-300">
                  {refinanceCountdownText} · เงินต้น{isCombinedView ? 'รวมทุกบัญชี' : ''}ที่คาดว่าจะคงเหลือ ณ งวดที่{' '}
                  {summary.refinance.milestoneMonths}:{' '}
                  <strong className="privacy-sensitive tabular-nums text-stone-900 dark:text-slate-100">
                    ฿{formatThb(summary.refinance.projectedBalanceAtMilestone)}
                  </strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoToSimulator}
              className="btn-interactive group inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-2xs hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:text-emerald-300"
            >
              จำลองโปะ / เทียบ Refinance ครบ {milestoneLabel}
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </button>
          </div>
        </section>
      </Reveal>

      {/* Main Comparison Chart + Next Payment Card */}
      <Reveal delay={80}>
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Comparison Line/Area Chart */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6 lg:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                  {isCombinedView
                    ? 'เปรียบเทียบยอดเงินต้นคงเหลือรวมทุกบัญชี'
                    : 'เปรียบเทียบยอดเงินต้นคงเหลือ'}
                </h2>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  แผนการผ่อนปกติ vs แผนปัจจุบันที่มีการโปะเพิ่ม
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-stone-100/90 p-1 text-xs font-medium dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setChartRange('full')}
                  className={`btn-interactive rounded-lg px-3 py-1.5 ${
                    chartRange === 'full'
                      ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  ตลอดสัญญา
                </button>
                <button
                  type="button"
                  onClick={() => setChartRange('promo')}
                  className={`btn-interactive rounded-lg px-3 py-1.5 ${
                    chartRange === 'promo'
                      ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  ช่วงโปร {milestoneLabel} ({promoWindowMonths} งวด)
                </button>
              </div>
            </div>

            {/* Chart Legend */}
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-500" />
                แผนผ่อนปกติ (ดอกเบี้ยรวม <span className="privacy-sensitive">฿{formatThb(summary.baselineTotalInterest)}</span>)
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <span className="h-0.5 w-4 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
                แผนปัจจุบัน (ดอกเบี้ยรวม <span className="privacy-sensitive">฿{formatThb(summary.actualProjectedTotalInterest)}</span>)
              </span>
            </div>

            <div className="mt-4 h-[290px] w-full">
              {isMounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    key={`${selectedAccountId}-${chartRange}`}
                    data={chartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="condoActualGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette.actualFill} stopOpacity={0.25} />
                        <stop offset="95%" stopColor={palette.actualFill} stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={palette.grid}
                    />
                    <XAxis
                      type="number"
                      dataKey="monthIndex"
                      domain={[0, Math.max(1, chartMaxMonth)]}
                      tickFormatter={(m: number) =>
                        m === 0
                          ? 'เริ่ม'
                          : chartRange === 'full' && chartMaxMonth > 72
                            ? `ปี ${Math.round((m / 12) * 10) / 10}`
                            : `งวด ${m}`
                      }
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={28}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
                    />
                    <Tooltip
                      content={
                        <BalanceChartTooltip
                          accounts={isCombinedView ? portfolio.accounts : undefined}
                        />
                      }
                    />
                    {showMilestoneLine && (
                      <ReferenceLine
                        x={summary.refinance.milestoneMonths}
                        stroke={palette.refLine}
                        strokeDasharray="4 4"
                        label={{
                          value: `ครบ ${milestoneLabel}`,
                          position: 'insideTopRight',
                          fill: palette.refLine,
                          fontSize: 11,
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="normalBalance"
                      name="แผนผ่อนปกติ"
                      stroke={palette.normalStroke}
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      fill="none"
                      isAnimationActive={!reducedMotion}
                      animationDuration={400}
                      animationEasing="ease-out"
                    />
                    <Area
                      type="monotone"
                      dataKey="actualBalance"
                      name="แผนปัจจุบัน"
                      stroke={palette.actualStroke}
                      strokeWidth={2.5}
                      fill="url(#condoActualGrad)"
                      isAnimationActive={!reducedMotion}
                      animationDuration={420}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="skeleton-shimmer h-full w-full rounded-xl" />
              )}
            </div>
          </section>

          {/* Next Payment & Quick Summary Side Card */}
          <section className="surface-card-warm flex flex-col justify-between rounded-2xl p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                  งวดถัดไปที่ต้องชำระ
                </h2>
                <CalendarClock className="h-4.5 w-4.5 text-stone-400" />
              </div>

              {isCombinedView ? (
                nextDueItemsCombined.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-3.5 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[11px] font-medium text-stone-500 dark:text-slate-400">
                        รวมค่างวดรอบถัดไป ({nextDueItemsCombined.length} บัญชี)
                      </div>
                      <div className="privacy-sensitive mt-1 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
                        ฿{formatThb(totalCombinedNextDue, 2)}
                      </div>
                      {benefitEvaluation.summary.enabled &&
                        benefitEvaluation.summary.referenceMonthlyBenefit > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-stone-200/70 pt-1.5 text-[11px] tabular-nums dark:border-slate-700/70">
                            <span className="text-teal-700 dark:text-teal-300">
                              สวัสดิการ ธ.ก.ส.{' '}
                              <span className="privacy-sensitive">
                                -{formatBaht(
                                  Math.min(
                                    benefitEvaluation.summary.referenceMonthlyBenefit,
                                    totalCombinedNextDue
                                  )
                                )}
                              </span>
                            </span>
                            <span className="font-semibold text-stone-800 dark:text-slate-100">
                              จ่ายเองสุทธิ{' '}
                              <span className="privacy-sensitive">
                                {formatBaht(
                                  Math.max(
                                    0,
                                    totalCombinedNextDue -
                                      Math.min(
                                        benefitEvaluation.summary.referenceMonthlyBenefit,
                                        totalCombinedNextDue
                                      )
                                  ),
                                  2
                                )}
                              </span>
                            </span>
                          </div>
                        )}
                    </div>

                    <div className="space-y-2">
                      {nextDueItemsCombined.map((item) => {
                        const meta = LOAN_ACCOUNT_META[item.accountCategory];
                        return (
                          <div
                            key={item.accountId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/70 bg-white/80 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: meta.dotColor }}
                                />
                                <span className="truncate font-semibold text-stone-900 dark:text-slate-100">
                                  {item.accountName}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                                งวด {item.row.installmentNumber} ·{' '}
                                {formatThaiDate(item.row.dueDate)} ·{' '}
                                <strong className="privacy-sensitive text-stone-700 dark:text-slate-200">
                                  ฿{formatThb(item.row.totalPaid)}
                                </strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRecordNextPayment(item.accountId, item.row)}
                              className="btn-interactive shrink-0 rounded-lg bg-[#3f7660] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
                            >
                              บันทึก
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {summary.overdueCount > 0 && (
                      <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>มี {summary.overdueCount} งวดที่เลยวันครบกำหนดแล้ว</span>
                      </div>
                    )}

                    {nextDueItemsCombined.length > 1 &&
                      (!confirmBatchPay ? (
                        <button
                          type="button"
                          onClick={() => setConfirmBatchPay(true)}
                          className="btn-interactive w-full rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
                        >
                          บันทึกจ่ายครบทุกบัญชีตามค่างวด (<span className="privacy-sensitive">฿{formatThb(totalCombinedNextDue)}</span>)
                        </button>
                      ) : (
                        <div className="animate-fade-in flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onRecordAllDueThisCycle(
                                nextDueItemsCombined.map((item) => ({
                                  accountId: item.accountId,
                                  row: item.row,
                                }))
                              );
                              setConfirmBatchPay(false);
                            }}
                            className="btn-interactive flex-1 rounded-xl bg-[#3f7660] px-3 py-2 text-xs font-semibold text-white hover:bg-[#346451] dark:bg-emerald-700"
                          >
                            ยืนยันบันทึก {nextDueItemsCombined.length} บัญชี
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBatchPay(false)}
                            className="btn-interactive rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-emerald-50/80 p-4 text-center dark:bg-emerald-950/30">
                    <CheckCircle2 className="mx-auto h-7 w-7 text-[#3f7660] dark:text-emerald-400" />
                    <p className="mt-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                      ยินดีด้วย! ผ่อนครบทุกบัญชีแล้ว
                    </p>
                  </div>
                )
              ) : summary.nextDueRow && currentAccount ? (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-4 dark:border-slate-700/70 dark:bg-slate-800/70">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700 dark:text-slate-200">
                        งวดที่ {summary.nextDueRow.installmentNumber}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          summary.nextDueRow.status === 'overdue'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                            : 'bg-sky-100/80 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        }`}
                      >
                        {summary.nextDueRow.status === 'overdue' ? 'เลยกำหนด' : 'รอชำระ'}
                      </span>
                    </div>
                    <div className="privacy-sensitive mt-2 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
                      ฿{formatThb(summary.nextDueRow.totalPaid, 2)}
                    </div>
                    <div className="mt-1 text-xs text-stone-500 dark:text-slate-400">
                      ครบกำหนด {formatThaiDate(summary.nextDueRow.dueDate)}
                    </div>
                  </div>

                  <div className="space-y-2 text-xs tabular-nums">
                    <div className="flex items-center justify-between text-stone-600 dark:text-slate-300">
                      <span>อัตราดอกเบี้ยงวดนี้</span>
                      <span className="font-semibold">
                        {formatPercent(summary.nextDueRow.annualRate)} ({summary.nextDueRow.daysElapsed} วัน)
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
                      <span>คาดการณ์ตัดดอกเบี้ย</span>
                      <span className="privacy-sensitive font-semibold">
                        ฿{formatThb(summary.nextDueRow.interestPaid, 2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#3f7660] dark:text-emerald-400">
                      <span>คาดการณ์ตัดเงินต้น</span>
                      <span className="privacy-sensitive font-semibold">
                        ฿{formatThb(summary.nextDueRow.principalPaid, 2)}
                      </span>
                    </div>
                    {(() => {
                      const nextRowBenefit =
                        benefitEvaluation.rowBenefitMap[
                          `${currentAccount.id}:${summary.nextDueRow.id}`
                        ];
                      if (!nextRowBenefit || nextRowBenefit.benefitAmount <= 0) return null;
                      return (
                        <div className="mt-2 space-y-1 rounded-xl border border-teal-200/70 bg-teal-50/55 px-3 py-2 text-[11px] dark:border-teal-900/60 dark:bg-teal-950/30">
                          <div className="flex items-center justify-between text-teal-800 dark:text-teal-300">
                            <span>สวัสดิการ ธ.ก.ส. งวดนี้</span>
                            <span className="privacy-sensitive font-bold">
                              -{formatBaht(nextRowBenefit.benefitAmount, 2)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between font-semibold text-stone-900 dark:text-slate-100">
                            <span>จ่ายเองสุทธิ (Out-of-Pocket)</span>
                            <span className="privacy-sensitive">{formatBaht(nextRowBenefit.netOutOfPocket, 2)}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {summary.overdueCount > 0 && (
                    <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>มี {summary.overdueCount} งวดที่เลยวันครบกำหนดแล้ว</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onRecordNextPayment(currentAccount.id, summary.nextDueRow!)}
                    className="btn-interactive w-full rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
                  >
                    บันทึกการชำระงวดที่ {summary.nextDueRow.installmentNumber}
                  </button>
                </div>
              ) : (
                <div className="mt-4 rounded-xl bg-emerald-50/80 p-4 text-center dark:bg-emerald-950/30">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-[#3f7660] dark:text-emerald-400" />
                  <p className="mt-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    ยินดีด้วย! ผ่อนบัญชีนี้ครบแล้ว
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onGoToSchedule}
              className="btn-interactive group mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 hover:text-stone-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              ดูตารางผ่อนชำระทั้งหมด
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </button>
          </section>
        </div>
      </Reveal>

      {/* Principal vs Interest Crossover Breakdown Chart */}
      <PrincipalInterestChartCard
        breakdown={amortizationBreakdown}
        isCombinedView={isCombinedView}
      />

      {/* BAAC Housing Benefit vs Net Out-of-Pocket Comparison Chart */}
      <HousingBenefitChartCard evaluation={benefitEvaluation} />
    </div>
  );
}
