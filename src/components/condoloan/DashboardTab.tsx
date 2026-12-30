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
import { useLanguage } from '@/components/LanguageProvider';
import { useTheme } from '@/components/ThemeProvider';
import {
  AnimatedNumber,
  Reveal,
  usePrefersReducedMotion,
} from '@/components/ui/MotionPrimitives';
import {
  formatDisplayYearLabel,
  formatMilestoneLabel,
  formatMonthsToThaiDuration,
  formatThaiDate,
} from '@/lib/condoloan/dates';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
import type { Locale } from '@/lib/i18n/types';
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
  getLoanAccountMeta,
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
  locale: Locale;
  tr: (th: string, en: string, zh: string) => string;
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

function BalanceChartTooltip({ active, payload, accounts, locale, tr }: CustomTooltipProps) {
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
            {tr('แผนปกติ', 'Regular Plan', '常规计划')}
          </span>
          <span className="font-medium text-stone-700 dark:text-slate-200">
            ฿{formatThb(point.normalBalance, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            {tr('แผนปัจจุบัน (รวมโปะ)', 'Current Plan (incl. Extra)', '当前计划（含提前还款）')}
          </span>
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(point.actualBalance, 0, locale)}
          </span>
        </div>
        {showBreakdown && (
          <div className="mt-1.5 space-y-1 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
            {accounts.map(({ account }) => {
              const bal = point.byAccount?.[account.id] ?? 0;
              const meta = getLoanAccountMeta(locale)[account.category];
              return (
                <div key={account.id} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5 text-stone-500 dark:text-slate-400">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: meta.dotColor }}
                    />
                    {localizeKnownDefaultLabel(account.name, locale)}
                  </span>
                  <span className="font-medium text-stone-700 dark:text-slate-300">
                    ฿{formatThb(bal, 0, locale)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {diff > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
            <span className="text-stone-500 dark:text-slate-400">{tr('เงินต้นลดลงกว่าแผนปกติ', 'Principal ahead of plan', '比常规计划少欠本金')}</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              -฿{formatThb(diff, 0, locale)}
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
  const { locale, tr } = useLanguage();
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
    () => buildAmortizationBreakdown(scopedRows, locale),
    [scopedRows, locale]
  );
  const palette = getChartPalette(theme === 'dark');

  const milestoneLabel = formatMilestoneLabel(summary.refinance.milestoneMonths, locale);
  const promoWindowMonths = Math.max(0, chartFirst36Months.length - 1);
  const refinanceCountdownText =
    summary.refinance.daysRemaining <= 0
      ? tr('ครบกำหนดแล้ว สามารถยื่นขอ Retention / Refinance ได้ทันที', 'Due now — ready to request Retention or Refinance.', '已到期，可立即申请续约降息（Retention）或转贷（Refinance）。')
      : tr(
          `อีก ${formatMonthsToThaiDuration(summary.refinance.monthsRemaining, locale)} (${formatThb(summary.refinance.daysRemaining, 0, locale)} วัน)`,
          `In ${formatMonthsToThaiDuration(summary.refinance.monthsRemaining, locale)} (${formatThb(summary.refinance.daysRemaining, 0, locale)} days)`,
          `剩余 ${formatMonthsToThaiDuration(summary.refinance.monthsRemaining, locale)}（${formatThb(summary.refinance.daysRemaining, 0, locale)} 天）`
        );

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

  const accountMetaMap = getLoanAccountMeta(locale);
  const heroBarClass = currentAccount
    ? accountMetaMap[currentAccount.category].progressBarClass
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
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${accountMetaMap[currentAccount.category].badgeClass}`}
                >
                  <AccountCategoryIcon category={currentAccount.category} className="h-3 w-3" />
                  {localizeKnownDefaultLabel(currentAccount.name, locale)}
                </span>
              )}
              <span>
                {isCombinedView
                  ? tr(
                      `ยอดเงินต้นคงเหลือรวม (${portfolio.accounts.length} บัญชี) · ดอกเบี้ยเฉลี่ย ${formatPercent(summary.currentAnnualRate)}/ปี`,
                      `Total Remaining Principal (${portfolio.accounts.length} accounts) · Avg rate ${formatPercent(summary.currentAnnualRate)}/yr`,
                      `总剩余本金（${portfolio.accounts.length} 个账户）· 加权利率 ${formatPercent(summary.currentAnnualRate)}/年`
                    )
                  : tr(
                      `ยอดเงินต้นคงเหลือปัจจุบัน · ดอกเบี้ยช่วงนี้ ${formatPercent(summary.currentAnnualRate)}/ปี`,
                      `Current Remaining Principal · Current rate ${formatPercent(summary.currentAnnualRate)}/yr`,
                      `当前剩余本金 · 当前利率 ${formatPercent(summary.currentAnnualRate)}/年`
                    )}
              </span>
              {summary.dailyInterestNow > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60">
                  <Flame className="h-3 w-3" />
                  {tr('ดอกเบี้ยเดินวันละ', 'Daily interest', '每日利息')}{' '}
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
                {tr('จากวงเงินรวม', 'of total', '贷款总额')} <span className="privacy-sensitive">฿{formatThb(summary.initialLoanAmount, 0, locale)}</span>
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
                {tr(`บันทึกจ่ายงวดที่ ${summary.nextDueRow.installmentNumber}`, `Record Installment #${summary.nextDueRow.installmentNumber}`, `记录第 ${summary.nextDueRow.installmentNumber} 期还款`)}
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
                  ? tr('บันทึกจ่ายค่างวด', 'Record Payment', '记录月供还款')
                  : tr(
                      `บันทึกจ่าย (${localizeKnownDefaultLabel(nextDueItemsCombined[0].accountName, locale)})`,
                      `Pay (${localizeKnownDefaultLabel(nextDueItemsCombined[0].accountName, locale)})`,
                      `记录还款（${localizeKnownDefaultLabel(nextDueItemsCombined[0].accountName, locale)}）`
                    )}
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
              {tr('โปะกลางเดือน', 'Mid-month Pay', '月中提前还款')}
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-stone-600 dark:text-slate-300">
              {isCombinedView ? tr('ความคืบหน้าการตัดเงินต้นรวมทุกบัญชี', 'Combined Principal Progress', '全部账户本金偿还进度') : tr('ความคืบหน้าการตัดเงินต้น', 'Principal Payoff Progress', '本金偿还进度')}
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
            aria-label={tr('ความคืบหน้าการผ่อนเงินต้น', 'Principal payoff progress', '本金偿还进度')}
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
              {tr('ตัดเงินต้นไปแล้ว', 'Principal paid', '已还本金')} <span className="privacy-sensitive">฿{formatThb(summary.totalPrincipalPaid, 2, locale)}</span> ({tr('คงเหลือ', 'remaining', '剩余')}{' '}
              {formatPercent(100 - summary.payoffProgressPercent, 1)})
            </span>
            <span>
              {isCombinedView ? (
                <>
                  {tr('ค่างวดรวมทุกบัญชี', 'Total monthly', '月供合计')} <span className="privacy-sensitive">฿{formatThb(portfolio.summary.totalScheduledMonthlyPayment, 0, locale)}</span>{tr('/เดือน', '/mo', '/月')} ·{' '}
                  {portfolio.summary.activeAccountsCount}/{portfolio.summary.totalAccountsCount} {tr('บัญชีที่กำลังผ่อน', 'active accounts', '个还款中账户')}
                </>
              ) : (
                <>
                  {tr('ค่างวดขั้นต่ำ', 'Min monthly', '最低月供')} <span className="privacy-sensitive">฿{formatThb(currentAccount!.config.scheduledPayment, 0, locale)}</span>{tr('/เดือน', '/mo', '/月')} · {tr('ครบกำหนดทุกวันที่', 'Due day', '每月还款日')}{' '}
                  {currentAccount!.config.dueDay}
                </>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Multi-Account Breakdown Strip (shown when >= 2 accounts exist) */}
      {portfolio.accounts.length > 1 ? (
        <section aria-label={tr('สรุปแยกตามบัญชีเงินกู้', 'Breakdown by loan account', '按贷款账户汇总')} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                {tr(`แยกตามบัญชีเงินกู้ (${portfolio.accounts.length} บัญชี)`, `By Loan Account (${portfolio.accounts.length})`, `分账户概览（${portfolio.accounts.length} 个账户）`)}
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                {tr('คลิกที่การ์ดเพื่อดูรายละเอียด ตารางผ่อน และจำลองการโปะเฉพาะบัญชีนั้น', 'Click any card to view its schedule and simulate extra payments.', '点击卡片查看该账户明细、还款计划与模拟试算。')}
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
                    {tr('เพิ่มบัญชีตกแต่งเพิ่ม', 'Add Decoration Loan', '添加装修贷款')}
                  </button>
                )}
                {!hasInsuranceLoan && (
                  <button
                    type="button"
                    onClick={() => onAddSubLoan('insurance')}
                    className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-indigo-200/90 bg-indigo-50/75 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                  >
                    <Plus className="h-3 w-3" />
                    {tr('เพิ่มบัญชีประกัน MRTA', 'Add MRTA Loan', '添加 MRTA 保险贷')}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {portfolio.accounts.map(({ account, projection: accProj }, idx) => {
              const meta = accountMetaMap[account.category];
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
                          {localizeKnownDefaultLabel(account.name, locale)}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-stone-500 dark:text-slate-400">
                          <span>{formatPercent(accProj.summary.currentAnnualRate)}{tr('/ปี', '/yr', '/年')}</span>
                          <span>·</span>
                          <span>
                            {account.taxDeductible ? tr('ลดหย่อนภาษีได้', 'Tax deductible', '可抵税') : tr('ไม่ลดหย่อนภาษีบ้าน', 'Non-deductible', '不可抵税')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isHighestSubLoan ? (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        {tr('ดอกเบี้ยสูงสุด', 'Highest Rate', '最高利率')}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[11px] font-semibold tabular-nums text-stone-400 dark:text-slate-500">
                        {sharePercent}%
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="privacy-sensitive text-lg font-bold text-stone-900 dark:text-slate-50">
                      ฿{formatThb(accProj.summary.remainingPrincipal, 0, locale)}
                    </span>
                    <span className="privacy-sensitive text-[11px] text-stone-500 dark:text-slate-400">
                      / ฿{formatThb(accProj.summary.initialLoanAmount, 0, locale)}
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
                    <span>{tr('ค่างวด', 'Pmt', '月供')} <span className="privacy-sensitive">฿{formatThb(account.config.scheduledPayment, 0, locale)}</span>{tr('/ด.', '/mo', '/月')}</span>
                    <span>
                      {tr('ดอก', 'Int', '日息')} <span className="privacy-sensitive">฿{formatThb(accProj.summary.dailyInterestNow, 2, locale)}</span>{tr('/วัน', '/day', '/天')}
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
                {tr('มีบัญชีเงินกู้ตกแต่งเพิ่ม หรือกู้ซื้อประกัน (MRTA) แยกสัญญาไหม?', 'Have a separate Decoration or MRTA Insurance loan account?', '是否有独立的装修贷款或 MRTA 保险贷款账户？')}
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                {tr('เพิ่มบัญชีแยกเพื่อติดตามวงเงิน ดอกเบี้ย ค่างวด และการโปะของแต่ละสัญญาได้ชัดเจน พร้อมแยกลดหย่อนภาษีดอกเบี้ยบ้านให้อัตโนมัติ', 'Add separate accounts to track principal, rates, payments, and tax-deductible interest cleanly.', '添加独立账户即可清晰追踪各合同本金、利率、月供与提前还款，并自动区分个税抵扣额度。')}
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
              {tr('+ บัญชีตกแต่งเพิ่ม', '+ Decoration Loan', '+ 装修贷款')}
            </button>
            <button
              type="button"
              id="dashboard-add-insurance-btn"
              onClick={() => onAddSubLoan('insurance')}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/85 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {tr('+ บัญชีประกัน MRTA', '+ MRTA Loan', '+ MRTA 保险贷')}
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
                ? tr('ดอกเบี้ยสะสมรายปี', 'Annual Accrued Interest', '年度累计利息')
                : tr('ลดหย่อนภาษีดอกเบี้ยบ้าน', 'Mortgage Tax Deduction', '房贷利息个税抵扣')}
            </span>
            <div className="flex items-center gap-1.5">
              {availableTaxYears.length > 1 ? (
                <select
                  aria-label={tr('เลือกปีภาษี', 'Select tax year', '选择纳税年度')}
                  value={activeTaxSummary.year}
                  onChange={(e) => setSelectedTaxYear(Number(e.target.value))}
                  className="input-smooth rounded-lg border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {availableTaxYears.map((y) => (
                    <option key={y.year} value={y.year}>
                      {formatDisplayYearLabel(y.year, locale)}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="shrink-0 whitespace-nowrap rounded-lg bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                  {formatDisplayYearLabel(activeTaxSummary.year, locale)}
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
                {tr('บัญชีนี้ไม่นับเข้าสิทธิ์ลดหย่อนภาษีดอกเบี้ยบ้าน (ปรับได้ในหน้าตั้งค่า)', 'This account is excluded from mortgage tax deduction (editable in Loan Setup).', '此账户不计入房贷利息个税抵扣（可在贷款设置中调整）。')}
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
                  ? tr('ใช้สิทธิ์ลดหย่อนเต็ม ฿100,000 แล้ว', 'Maxed out ฿100,000 deduction', '已用满 ฿100,000 抵扣额度')
                  : (
                    <>
                      {tr('เหลือสิทธิ์อีก', 'Remaining', '剩余额度')} <span className="privacy-sensitive">฿{formatThb(activeTaxSummary.remainingTaxAllowance, 0, locale)}</span> ({taxProgressPercent}%)
                    </>
                  )}
                {excludedSubLoanInterestForYear > 0 && (
                  <span className="block text-[10px] text-stone-400 dark:text-slate-500">
                    {tr('ไม่รวมดอกเบี้ยตกแต่ง/ประกัน', 'Excl. sub-loan interest', '不含装修/保险贷利息')} <span className="privacy-sensitive">฿{formatThb(excludedSubLoanInterestForYear, 0, locale)}</span>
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
              {isCombinedView ? tr('ยอดชำระแล้วรวมทุกบัญชี', 'Total Paid (All Accounts)', '全部账户累计已付') : tr('ยอดที่ชำระไปแล้วทั้งหมด', 'Total Paid to Date', '累计已付总额')}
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
              <span>{tr('ตัดเงินต้น', 'Principal', '已还本金')} ({principalShareOfPaid}%)</span>
              <span className="privacy-sensitive font-semibold">฿{formatThb(summary.totalPrincipalPaid, 0, locale)}</span>
            </div>
            <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
              <span>{tr('จ่ายดอกเบี้ย', 'Interest', '已付利息')} ({100 - principalShareOfPaid}%)</span>
              <span className="privacy-sensitive font-semibold">฿{formatThb(summary.totalInterestPaid, 0, locale)}</span>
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
              {tr('ดอกเบี้ยที่ประหยัดได้จากการโปะ', 'Interest Saved from Prepaying', '提前还款节省利息')}
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] transition-transform duration-200 group-hover:scale-105 dark:bg-emerald-950/60 dark:text-emerald-300">
              <PiggyBank className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-xl font-bold text-[#3f7660] dark:text-emerald-400">
            <AnimatedNumber value={summary.estimatedInterestSaved} prefix="฿" />
          </div>
          <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
            {tr('โปะสะสม', 'Extra paid', '累计提前还款')} <span className="privacy-sensitive">฿{formatThb(summary.totalExtraPaid, 0, locale)}</span> · {tr('ย่นเวลาได้', 'saved', '缩短')}{' '}
            <span className="font-semibold text-stone-700 dark:text-slate-200">
              {formatMonthsToThaiDuration(summary.monthsSaved, locale)}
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
              {isCombinedView ? tr('ปิดหนี้ครบทุกบัญชี', 'All Accounts Paid Off', '全部账户结清进度') : tr('งวดที่ผ่อนแล้ว / คงเหลือ', 'Installments Paid / Left', '已还 / 剩余期数')}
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
              {tr(`/ เหลือ ${summary.remainingInstallmentsCount} งวด`, `/ ${summary.remainingInstallmentsCount} left`, `/ 剩余 ${summary.remainingInstallmentsCount} 期`)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
            {tr('คาดผ่อนหมด', 'Est. payoff', '预计结清')}{' '}
            <span className="font-semibold text-stone-700 dark:text-slate-200">
              {formatThaiDate(summary.projectedPayoffDate, locale)}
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
                    {tr(`นับถอยหลังครบ ${milestoneLabel} Refinance / Retention`, `${milestoneLabel} Refinance / Retention Countdown`, `${milestoneLabel} 转贷 / 续约降息倒计时`)}
                  </h2>
                  <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600 ring-1 ring-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                    {tr('ครบกำหนด', 'Target', '到期日')} {formatThaiDate(summary.refinance.targetDate, locale)}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-slate-300">
                  {refinanceCountdownText} · {isCombinedView ? tr(`เงินต้นรวมทุกบัญชีที่คาดว่าจะคงเหลือ ณ งวดที่ ${summary.refinance.milestoneMonths}:`, `Est. combined balance at #${summary.refinance.milestoneMonths}:`, `预计第 ${summary.refinance.milestoneMonths} 期总剩余本金：`) : tr(`เงินต้นที่คาดว่าจะคงเหลือ ณ งวดที่ ${summary.refinance.milestoneMonths}:`, `Est. balance at #${summary.refinance.milestoneMonths}:`, `预计第 ${summary.refinance.milestoneMonths} 期剩余本金：`)}{' '}
                  <strong className="privacy-sensitive tabular-nums text-stone-900 dark:text-slate-100">
                    ฿{formatThb(summary.refinance.projectedBalanceAtMilestone, 0, locale)}
                  </strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoToSimulator}
              className="btn-interactive group inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-2xs hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:text-emerald-300"
            >
              {tr(`จำลองโปะ / เทียบ Refinance ครบ ${milestoneLabel}`, `Simulate / Compare ${milestoneLabel} Refinance`, `模拟还款 / 对比 ${milestoneLabel} 转贷`)}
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
                    ? tr('เปรียบเทียบยอดเงินต้นคงเหลือรวมทุกบัญชี', 'Combined Remaining Principal Comparison', '全部账户剩余本金对比')
                    : tr('เปรียบเทียบยอดเงินต้นคงเหลือ', 'Remaining Principal Comparison', '剩余本金走势对比')}
                </h2>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  {tr('แผนการผ่อนปกติ vs แผนปัจจุบันที่มีการโปะเพิ่ม', 'Regular schedule vs current plan with extra payments', '常规还款计划 vs 含提前还款的当前计划')}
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
                  {tr('ตลอดสัญญา', 'Full Term', '全贷款周期')}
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
                  {tr(`ช่วงโปร ${milestoneLabel} (${promoWindowMonths} งวด)`, `Promo ${milestoneLabel} (${promoWindowMonths} mo)`, `优惠期 ${milestoneLabel}（${promoWindowMonths}期）`)}
                </button>
              </div>
            </div>

            {/* Chart Legend */}
            <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-500" />
                {tr('แผนผ่อนปกติ', 'Regular Plan', '常规计划')} ({tr('ดอกเบี้ยรวม', 'Total int.', '总利息')} <span className="privacy-sensitive">฿{formatThb(summary.baselineTotalInterest, 0, locale)}</span>)
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <span className="h-0.5 w-4 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
                {tr('แผนปัจจุบัน', 'Current Plan', '当前计划')} ({tr('ดอกเบี้ยรวม', 'Total int.', '总利息')} <span className="privacy-sensitive">฿{formatThb(summary.actualProjectedTotalInterest, 0, locale)}</span>)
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
                          ? tr('เริ่ม', 'Start', '开始')
                          : chartRange === 'full' && chartMaxMonth > 72
                            ? tr(`ปี ${Math.round((m / 12) * 10) / 10}`, `Y${Math.round((m / 12) * 10) / 10}`, `第${Math.round((m / 12) * 10) / 10}年`)
                            : tr(`งวด ${m}`, `#${m}`, `第${m}期`)
                      }
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={28}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `฿${formatThbCompact(v, locale)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
                    />
                    <Tooltip
                      content={
                        <BalanceChartTooltip
                          accounts={isCombinedView ? portfolio.accounts : undefined}
                          locale={locale}
                          tr={tr}
                        />
                      }
                    />
                    {showMilestoneLine && (
                      <ReferenceLine
                        x={summary.refinance.milestoneMonths}
                        stroke={palette.refLine}
                        strokeDasharray="4 4"
                        label={{
                          value: tr(`ครบ ${milestoneLabel}`, `${milestoneLabel} Mark`, `满 ${milestoneLabel}`),
                          position: 'insideTopRight',
                          fill: palette.refLine,
                          fontSize: 11,
                        }}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="normalBalance"
                      name={tr('แผนผ่อนปกติ', 'Regular Plan', '常规计划')}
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
                      name={tr('แผนปัจจุบัน', 'Current Plan', '当前计划')}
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
                  {tr('งวดถัดไปที่ต้องชำระ', 'Next Payment Due', '下期应还月供')}
                </h2>
                <CalendarClock className="h-4.5 w-4.5 text-stone-400" />
              </div>

              {isCombinedView ? (
                nextDueItemsCombined.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-3.5 dark:border-slate-700/70 dark:bg-slate-800/70">
                      <div className="text-[11px] font-medium text-stone-500 dark:text-slate-400">
                        {tr(`รวมค่างวดรอบถัดไป (${nextDueItemsCombined.length} บัญชี)`, `Total next cycle (${nextDueItemsCombined.length} accounts)`, `下期应还合计（${nextDueItemsCombined.length} 个账户）`)}
                      </div>
                      <div className="privacy-sensitive mt-1 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
                        ฿{formatThb(totalCombinedNextDue, 2, locale)}
                      </div>
                      {benefitEvaluation.summary.enabled &&
                        benefitEvaluation.summary.referenceMonthlyBenefit > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-stone-200/70 pt-1.5 text-[11px] tabular-nums dark:border-slate-700/70">
                            <span className="text-teal-700 dark:text-teal-300">
                              {tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}{' '}
                              <span className="privacy-sensitive">
                                -{formatBaht(
                                  Math.min(
                                    benefitEvaluation.summary.referenceMonthlyBenefit,
                                    totalCombinedNextDue
                                  ),
                                  0,
                                  locale
                                )}
                              </span>
                            </span>
                            <span className="font-semibold text-stone-800 dark:text-slate-100">
                              {tr('จ่ายเองสุทธิ', 'Net out-of-pocket', '实际自付')}{' '}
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
                                  2,
                                  locale
                                )}
                              </span>
                            </span>
                          </div>
                        )}
                    </div>

                    <div className="space-y-2">
                      {nextDueItemsCombined.map((item) => {
                        const meta = accountMetaMap[item.accountCategory];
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
                                  {localizeKnownDefaultLabel(item.accountName, locale)}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                                {tr(`งวด ${item.row.installmentNumber}`, `#${item.row.installmentNumber}`, `第${item.row.installmentNumber}期`)} ·{' '}
                                {formatThaiDate(item.row.dueDate, locale)} ·{' '}
                                <strong className="privacy-sensitive text-stone-700 dark:text-slate-200">
                                  ฿{formatThb(item.row.totalPaid, 0, locale)}
                                </strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRecordNextPayment(item.accountId, item.row)}
                              className="btn-interactive shrink-0 rounded-lg bg-[#3f7660] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
                            >
                              {tr('บันทึก', 'Record', '记录')}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {summary.overdueCount > 0 && (
                      <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{tr(`มี ${summary.overdueCount} งวดที่เลยวันครบกำหนดแล้ว`, `${summary.overdueCount} installment(s) overdue`, `有 ${summary.overdueCount} 期已逾期`)}</span>
                      </div>
                    )}

                    {nextDueItemsCombined.length > 1 &&
                      (!confirmBatchPay ? (
                        <button
                          type="button"
                          onClick={() => setConfirmBatchPay(true)}
                          className="btn-interactive w-full rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
                        >
                          {tr('บันทึกจ่ายครบทุกบัญชีตามค่างวด', 'Record All Due Accounts', '一键记录全部账户月供')} (<span className="privacy-sensitive">฿{formatThb(totalCombinedNextDue, 0, locale)}</span>)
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
                            {tr(`ยืนยันบันทึก ${nextDueItemsCombined.length} บัญชี`, `Confirm ${nextDueItemsCombined.length} Accounts`, `确认记录 ${nextDueItemsCombined.length} 个账户`)}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBatchPay(false)}
                            className="btn-interactive rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {tr('ยกเลิก', 'Cancel', '取消')}
                          </button>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-emerald-50/80 p-4 text-center dark:bg-emerald-950/30">
                    <CheckCircle2 className="mx-auto h-7 w-7 text-[#3f7660] dark:text-emerald-400" />
                    <p className="mt-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                      {tr('ยินดีด้วย! ผ่อนครบทุกบัญชีแล้ว', 'Congratulations! All accounts paid off.', '恭喜！全部贷款账户已还清。')}
                    </p>
                  </div>
                )
              ) : summary.nextDueRow && currentAccount ? (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl border border-stone-200/70 bg-stone-50/90 p-4 dark:border-slate-700/70 dark:bg-slate-800/70">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-700 dark:text-slate-200">
                        {tr(`งวดที่ ${summary.nextDueRow.installmentNumber}`, `Installment #${summary.nextDueRow.installmentNumber}`, `第 ${summary.nextDueRow.installmentNumber} 期`)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          summary.nextDueRow.status === 'overdue'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                            : 'bg-sky-100/80 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        }`}
                      >
                        {summary.nextDueRow.status === 'overdue' ? tr('เลยกำหนด', 'Overdue', '已逾期') : tr('รอชำระ', 'Upcoming', '待支付')}
                      </span>
                    </div>
                    <div className="privacy-sensitive mt-2 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
                      ฿{formatThb(summary.nextDueRow.totalPaid, 2, locale)}
                    </div>
                    <div className="mt-1 text-xs text-stone-500 dark:text-slate-400">
                      {tr('ครบกำหนด', 'Due', '到期日')} {formatThaiDate(summary.nextDueRow.dueDate, locale)}
                    </div>
                  </div>

                  <div className="space-y-2 text-xs tabular-nums">
                    <div className="flex items-center justify-between text-stone-600 dark:text-slate-300">
                      <span>{tr('อัตราดอกเบี้ยงวดนี้', 'Rate this period', '本期利率')}</span>
                      <span className="font-semibold">
                        {formatPercent(summary.nextDueRow.annualRate)} ({tr(`${summary.nextDueRow.daysElapsed} วัน`, `${summary.nextDueRow.daysElapsed}d`, `${summary.nextDueRow.daysElapsed}天`)})
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-amber-700 dark:text-amber-400">
                      <span>{tr('คาดการณ์ตัดดอกเบี้ย', 'Est. interest', '预计利息')}</span>
                      <span className="privacy-sensitive font-semibold">
                        ฿{formatThb(summary.nextDueRow.interestPaid, 2, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#3f7660] dark:text-emerald-400">
                      <span>{tr('คาดการณ์ตัดเงินต้น', 'Est. principal', '预计本金')}</span>
                      <span className="privacy-sensitive font-semibold">
                        ฿{formatThb(summary.nextDueRow.principalPaid, 2, locale)}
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
                            <span>{tr('สวัสดิการ ธ.ก.ส. งวดนี้', 'BAAC Benefit this cycle', '本期 BAAC 补贴')}</span>
                            <span className="privacy-sensitive font-bold">
                              -{formatBaht(nextRowBenefit.benefitAmount, 2, locale)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between font-semibold text-stone-900 dark:text-slate-100">
                            <span>{tr('จ่ายเองสุทธิ (Out-of-Pocket)', 'Net Out-of-Pocket', '实际自付')}</span>
                            <span className="privacy-sensitive">{formatBaht(nextRowBenefit.netOutOfPocket, 2, locale)}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {summary.overdueCount > 0 && (
                    <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{tr(`มี ${summary.overdueCount} งวดที่เลยวันครบกำหนดแล้ว`, `${summary.overdueCount} installment(s) overdue`, `有 ${summary.overdueCount} 期已逾期`)}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onRecordNextPayment(currentAccount.id, summary.nextDueRow!)}
                    className="btn-interactive w-full rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
                  >
                    {tr(`บันทึกการชำระงวดที่ ${summary.nextDueRow.installmentNumber}`, `Record Installment #${summary.nextDueRow.installmentNumber}`, `记录第 ${summary.nextDueRow.installmentNumber} 期还款`)}
                  </button>
                </div>
              ) : (
                <div className="mt-4 rounded-xl bg-emerald-50/80 p-4 text-center dark:bg-emerald-950/30">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-[#3f7660] dark:text-emerald-400" />
                  <p className="mt-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    {tr('ยินดีด้วย! ผ่อนบัญชีนี้ครบแล้ว', 'Congratulations! This account is paid off.', '恭喜！此账户已还清。')}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onGoToSchedule}
              className="btn-interactive group mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 hover:text-stone-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {tr('ดูตารางผ่อนชำระทั้งหมด', 'View Full Repayment Schedule', '查看完整还款计划')}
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
