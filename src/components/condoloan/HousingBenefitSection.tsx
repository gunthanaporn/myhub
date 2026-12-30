'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarRange,
  Info,
  Settings2,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
  formatThaiMonthYearFromYm,
} from '@/lib/condoloan/dates';
import type { Locale } from '@/lib/i18n/types';
import type {
  CumulativeBenefitChartPoint,
  HousingBenefitEvaluationResult,
  MonthlyBenefitChartPoint,
  YearlyBenefitChartPoint,
} from '@/lib/condoloan/types';
import {
  formatBaht,
  formatPercent,
  formatThbCompact,
  getChartPalette,
} from './formatters';

interface HousingBenefitSectionProps {
  evaluation: HousingBenefitEvaluationResult;
  isCombinedView: boolean;
  onOpenManageModal: () => void;
  onSwitchToMainOrAll?: () => void;
}

type BenefitChartMode = 'monthly' | 'yearly' | 'cumulative';

type TrFn = (th: string, en: string, zh: string) => string;

function MonthlyTooltip({
  active,
  payload,
  locale,
  tr,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyBenefitChartPoint }>;
  locale: Locale;
  tr: TrFn;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-stone-900 dark:text-slate-100">
          {point.fullLabel}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            point.status === 'paid'
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {point.status === 'paid' ? tr('ชำระแล้ว', 'Paid', '已支付') : tr('คาดการณ์', 'Projected', '预计')}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">{tr('ยอดผ่อนรวมเดือนนี้', 'Total Monthly Payment', '本月还款总额')}</span>
          <span className="font-semibold text-stone-900 dark:text-slate-100">
            {formatBaht(point.totalPaid, 2, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            {tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.benefitAmount, 2, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            {tr('จ่ายเองสุทธิ', 'Net Out-of-Pocket', '实际自付')}
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.outOfPocket, 2, locale)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">{tr('สัดส่วนที่สวัสดิการช่วยผ่อน', 'Benefit Coverage', '补贴覆盖比例')}</span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatPercent(point.benefitSharePercent, 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

function YearlyTooltip({
  active,
  payload,
  locale,
  tr,
}: {
  active?: boolean;
  payload?: Array<{ payload?: YearlyBenefitChartPoint }>;
  locale: Locale;
  tr: TrFn;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-bold text-stone-900 dark:text-slate-100">
        {tr(`ปี พ.ศ. ${point.beYear} (${point.year})`, String(point.year), `${point.year}年`)}
      </div>
      <div className="mt-0.5 text-[10px] text-stone-500 dark:text-slate-400">
        {tr(`ชำระแล้ว ${point.paidMonths} งวด · คาดการณ์ ${point.projectedMonths} งวด`, `${point.paidMonths} paid · ${point.projectedMonths} projected`, `已付 ${point.paidMonths} 期 · 预计 ${point.projectedMonths} 期`)}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">{tr('ยอดผ่อนรวมทั้งปี', 'Total Annual Payment', '年度还款总额')}</span>
          <span className="font-semibold text-stone-900 dark:text-slate-100">
            {formatBaht(point.totalPaid, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            {tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.benefitAmount, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            {tr('จ่ายเองสุทธิ', 'Net Out-of-Pocket', '实际自付')}
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.outOfPocket, 0, locale)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">{tr('สวัสดิการช่วยผ่อนทั้งปี', 'Annual Coverage', '年度补贴比例')}</span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatPercent(point.benefitSharePercent, 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

function CumulativeTooltip({
  active,
  payload,
  locale,
  tr,
}: {
  active?: boolean;
  payload?: Array<{ payload?: CumulativeBenefitChartPoint }>;
  locale: Locale;
  tr: TrFn;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const share =
    point.cumulativeTotalPaid > 0
      ? (point.cumulativeBenefit / point.cumulativeTotalPaid) * 100
      : 0;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-stone-900 dark:text-slate-100">
          {point.fullLabel} ({tr(`เดือนที่ ${point.monthIndex}`, `Month ${point.monthIndex}`, `第 ${point.monthIndex} 期`)})
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            point.isActual
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {point.isActual ? tr('เกิดขึ้นจริง', 'Actual', '实际发生') : tr('ประมาณการ', 'Estimated', '预估')}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            {tr('สวัสดิการ ธ.ก.ส. สะสม', 'Cumulative BAAC Benefit', '累计 BAAC 补贴')}
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.cumulativeBenefit, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            {tr('จ่ายเองสุทธิสะสม', 'Cumulative Out-of-Pocket', '累计实际自付')}
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.cumulativeOutOfPocket, 0, locale)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">{tr('ช่วยผ่อนสะสม', 'Cumulative Coverage', '累计覆盖比例')}</span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatPercent(share, 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function HousingBenefitSummaryCard({
  evaluation,
  isCombinedView,
  onOpenManageModal,
  onSwitchToMainOrAll,
}: HousingBenefitSectionProps) {
  const { locale, tr } = useLanguage();
  const bahtSuffix = tr(' บาท', ' THB', ' 泰铢');
  const { summary: b } = evaluation;

  if (b.isSubLoanOnlyView) {
    return (
      <Reveal delay={30}>
        <section className="surface-card-warm flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
              <Building2 className="h-4 w-4" />
            </span>
            <div>
              <div className="font-bold text-stone-900 dark:text-slate-100">
                {tr('สวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย (ธ.ก.ส.)', 'BAAC Housing Benefit', 'BAAC 住房补贴')}
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                {tr(
                  'สวัสดิการนี้ผูกกับสินเชื่อคอนโดหลักและภาพรวมทุกบัญชี (ไม่นับซ้ำในบัญชีตกแต่งเพิ่มหรือประกัน MRTA)',
                  'This benefit applies to the main condo loan and combined view only (not double-counted on decoration or MRTA sub-loans).',
                  '该补贴仅关联主房贷及全部账户汇总视图（不在装修贷或 MRTA 保险贷中重复计算）。'
                )}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {onSwitchToMainOrAll && (
              <button
                type="button"
                onClick={onSwitchToMainOrAll}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/80 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300"
              >
                {tr('ดูภาพรวมพร้อมสวัสดิการ', 'View with Benefit', '查看含补贴汇总')}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              id="dashboard-manage-benefit-btn"
              onClick={onOpenManageModal}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {tr('จัดการสวัสดิการ ธ.ก.ส.', 'Manage BAAC Benefit', '管理 BAAC 补贴')}
            </button>
          </div>
        </section>
      </Reveal>
    );
  }

  const outOfPocketPercent = Math.max(0, Math.min(100, 100 - b.cumulativeCoveragePercent));

  return (
    <Reveal delay={30}>
      {/* BAAC Housing Benefit Summary KPI Card */}
      <section
        aria-label={tr('สรุปสวัสดิการค่าเช่าซื้อบ้าน ธ.ก.ส.', 'BAAC Housing Benefit Summary', 'BAAC 住房补贴汇总')}
        className="surface-card-warm relative overflow-hidden rounded-2xl p-5 sm:p-6"
      >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-teal-600 via-emerald-500 to-cyan-500 opacity-85"
          />

          {/* Section Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/60">
                <Building2 className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-stone-900 sm:text-base dark:text-slate-100">
                    {tr('สวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย (ธ.ก.ส.)', 'BAAC Housing Benefit', 'BAAC 住房补贴')}
                  </h2>
                  {b.enabled ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-teal-800 ring-1 ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/70">
                      <Sparkles className="h-3 w-3" />
                      {tr('อัตราปัจจุบัน', 'Current Rate', '当前标准')}{' '}
                      <span className="privacy-sensitive">{formatBaht(b.currentMonthlyRate, 0, locale)}</span>
                      {tr('/เดือน', '/mo', '/月')}
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                      {tr('ปิดใช้งานชั่วคราว', 'Paused', '已暂停')}
                    </span>
                  )}
                  {b.enabled && b.nextScheduledRateEntry && (
                    <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-sky-800 ring-1 ring-sky-200/70 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/60">
                      {tr('ปรับเป็น', 'Changes to', '调整为')}{' '}
                      <span className="privacy-sensitive">{formatBaht(b.nextScheduledRateEntry.monthlyAmount, 0, locale)}</span>{' '}
                      {tr('ตั้งแต่', 'starting', '自')}{' '}
                      {formatThaiMonthYearFromYm(b.nextScheduledRateEntry.effectiveMonth, locale)}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  {isCombinedView
                    ? tr(
                        'เปรียบเทียบยอดสวัสดิการที่ได้รับเทียบกับยอดผ่อนคอนโดรวมทุกบัญชี เพื่อดูภาระเงินสดที่ต้องจ่ายเองสุทธิ',
                        'Compare housing benefit received against total loan payments across all accounts to track net out-of-pocket cash.',
                        '对比已获住房补贴与全部账户还款总额，查看实际自付现金负担。'
                      )
                    : tr(
                        'ติดตามผลประโยชน์สวัสดิการที่ช่วยแบ่งเบาค่าผ่อนคอนโด และยอดเงินสดที่ต้องจ่ายเองสุทธิ (Out-of-Pocket)',
                        'Track how your housing benefit offsets monthly condo payments and your net out-of-pocket cashflow.',
                        '追踪住房补贴分摊的月供金额及实际自付现金流。'
                      )}
                </p>
              </div>
            </div>

            <button
              type="button"
              id="dashboard-manage-benefit-btn"
              onClick={onOpenManageModal}
              className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-teal-200/90 bg-teal-50/80 px-3.5 py-2 text-xs font-semibold text-teal-800 shadow-2xs hover:bg-teal-100/80 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/50"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {tr('จัดการสวัสดิการ ธ.ก.ส.', 'Manage BAAC Benefit', '管理 BAAC 补贴')}
            </button>
          </div>

          {/* 4 KPI Cards inside BAAC Benefit Section */}
          <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* KPI 1: Cumulative Benefit + Cumulative % */}
            <article className="rounded-2xl border border-teal-200/70 bg-gradient-to-br from-teal-50/75 via-white to-emerald-50/35 p-4 dark:border-teal-900/60 dark:from-teal-950/35 dark:via-slate-900/80 dark:to-emerald-950/20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                  {tr('สวัสดิการสะสมที่ได้รับแล้ว', 'Cumulative Benefit Received', '累计已领补贴')}
                </span>
                <span className="rounded-full bg-teal-100/90 px-2 py-0.5 text-[10px] font-bold tabular-nums text-teal-800 dark:bg-teal-900/70 dark:text-teal-200">
                  {tr('ช่วยผ่อน', 'Covers', '补贴比例')} {formatPercent(b.cumulativeCoveragePercent, 1)}
                </span>
              </div>
              <div className="mt-2.5 text-xl font-bold text-teal-700 sm:text-2xl dark:text-teal-300">
                <AnimatedNumber value={b.cumulativeBenefit} suffix={bahtSuffix} />
              </div>
              <div className="mt-2 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
                {tr('ได้รับแล้ว', 'Received', '已领')}{' '}
                <strong className="font-semibold">
                  {tr(`${b.claimedPaidMonthsCount} งวด`, `${b.claimedPaidMonthsCount} mos`, `${b.claimedPaidMonthsCount} 期`)}
                </strong>
                {b.skippedPaidMonthsCount > 0 && (
                  <span className="text-stone-400 dark:text-slate-500">
                    {' '}
                    ({tr(`งด/ไม่เบิก ${b.skippedPaidMonthsCount} งวด`, `${b.skippedPaidMonthsCount} skipped`, `未领 ${b.skippedPaidMonthsCount} 期`)})
                  </span>
                )}
              </div>
            </article>

            {/* KPI 2: Net Out-of-Pocket */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  {tr('ยอดจ่ายเองสุทธิ (Out-of-Pocket)', 'Net Out-of-Pocket', '实际自付总额')}
                </span>
                <Wallet className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              </div>
              <div className="mt-2.5 text-xl font-bold text-stone-900 sm:text-2xl dark:text-slate-50">
                <AnimatedNumber value={b.netOutOfPocket} suffix={bahtSuffix} />
              </div>
              <div className="mt-2 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                {tr('จากยอดผ่อนรวม', 'of total paid', '占总还款')} <span className="privacy-sensitive">{formatBaht(b.totalLoanPaid, 0, locale)}</span> ({formatPercent(outOfPocketPercent, 1)})
              </div>
            </article>

            {/* KPI 3: YTD Benefit & Monthly Share */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  {tr('สวัสดิการสะสมปีนี้ (YTD)', 'Benefit Received (YTD)', '今年累计补贴 (YTD)')}
                </span>
                <span className="rounded-md bg-stone-200/70 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                  {formatDisplayYearLabel(b.currentYear, locale)}
                </span>
              </div>
              <div className="mt-2.5 text-xl font-bold text-stone-900 sm:text-2xl dark:text-slate-50">
                <AnimatedNumber value={b.ytdBenefit} suffix={bahtSuffix} />
              </div>
              <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                <div>
                  {tr(
                    `รับในปีนี้ ${b.ytdMonthsCount} งวด · เรต `,
                    `${b.ytdMonthsCount} mos this year · `,
                    `今年已领 ${b.ytdMonthsCount} 期 · 标准 `
                  )}
                  <span className="privacy-sensitive">{formatBaht(b.currentMonthlyRate, 0, locale)}</span>
                  {tr('/ด.', '/mo', '/月')}
                </div>
                <div className="font-medium text-teal-700 dark:text-teal-300">
                  {tr('ช่วยผ่อนต่อเดือน', 'Monthly coverage', '月均补贴')} {formatPercent(b.monthlyCoveragePercent, 1)} ({tr('จ่ายเอง', 'out-of-pocket', '自付')}{' '}
                  <span className="privacy-sensitive">{formatBaht(b.referenceMonthlyOutOfPocket, 0, locale)}</span>
                  {tr('/ด.', '/mo', '/月')})
                </div>
              </div>
            </article>

            {/* KPI 4: Projected Future & Lifetime Benefit */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  {tr('ประมาณการสวัสดิการในอนาคต', 'Projected Future Benefit', '预计未来补贴')}
                </span>
                <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="mt-2.5 text-xl font-bold text-teal-700 sm:text-2xl dark:text-teal-300">
                <AnimatedNumber value={b.projectedFutureBenefit} suffix={bahtSuffix} />
              </div>
              <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                <div>
                  {tr(
                    `เหลืออีก ${b.remainingEligibleMonthsCount} งวด`,
                    `${b.remainingEligibleMonthsCount} eligible mos left`,
                    `剩余 ${b.remainingEligibleMonthsCount} 期`
                  )}
                  {b.hasFutureRateSchedule
                    ? tr(' (รวมเรตปรับเพิ่ม)', ' (incl. scheduled increases)', '（含后续上调）')
                    : tr(' (ตามอัตราปัจจุบัน)', ' (at current rate)', '（按当前标准）')}
                </div>
                <div>
                  {tr('ตลอดสัญญา:', 'Lifetime:', '全周期：')}{' '}
                  <strong className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                    {formatBaht(b.projectedLifetimeBenefit, 0, locale)}
                  </strong>{' '}
                  ({formatPercent(b.projectedLifetimeCoveragePercent, 1)})
                </div>
              </div>
            </article>
          </div>

          {/* Visual Proportion Bar: BAAC Benefit vs Net Out-of-Pocket */}
          <div className="mt-4 rounded-xl border border-stone-200/70 bg-stone-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700 dark:text-teal-300">
                <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
                {tr('สวัสดิการ ธ.ก.ส. ช่วยผ่อนสะสม', 'BAAC Benefit Covered', 'BAAC 补贴累计覆盖')} {formatPercent(b.cumulativeCoveragePercent, 1)} (
                <span className="privacy-sensitive">{formatBaht(b.cumulativeBenefit, 0, locale)}</span>)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-600 dark:text-slate-300">
                <span className="h-2 w-2 rounded-full bg-slate-500 dark:bg-slate-400" />
                {tr('จ่ายเองสุทธิ', 'Net Out-of-Pocket', '实际自付')} {formatPercent(outOfPocketPercent, 1)} (
                <span className="privacy-sensitive">{formatBaht(b.netOutOfPocket, 0, locale)}</span>)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={tr('สัดส่วนสวัสดิการ ธ.ก.ส. ต่อยอดผ่อนสะสม', 'BAAC benefit share of cumulative payments', 'BAAC 补贴占累计还款比例')}
              aria-valuenow={Math.round(b.cumulativeCoveragePercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800"
            >
              <div
                className="h-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-500 ease-out"
                style={{
                  width: `${
                    b.cumulativeCoveragePercent > 0
                      ? Math.max(b.cumulativeCoveragePercent, 1.5)
                      : 0
                  }%`,
                }}
              />
              <div
                className="h-full bg-slate-500/80 transition-all duration-500 ease-out dark:bg-slate-500"
                style={{ width: `${Math.max(0, 100 - b.cumulativeCoveragePercent)}%` }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                {tr(
                  'สวัสดิการลดเฉพาะภาระเงินสดที่ต้องจ่ายเอง ไม่เปลี่ยนแปลงยอดเงินต้น ดอกเบี้ย หรือยอดหนี้คงเหลือของธนาคาร',
                  'This benefit reduces out-of-pocket cash only and does not alter bank principal, interest, or remaining balance.',
                  '该补贴仅减少实际自付现金，不影响银行本金、利息或剩余贷款余额。'
                )}
              </span>
              <span className="tabular-nums font-medium text-stone-600 dark:text-slate-300">
                {tr('คาดการณ์จ่ายเองตลอดสัญญา:', 'Est. Lifetime Out-of-Pocket:', '预计全周期自付：')}{' '}
                <span className="privacy-sensitive">
                  {formatBaht(b.projectedLifetimeOutOfPocket, 0, locale)}
                </span>
              </span>
            </div>
          </div>
        </section>
      </Reveal>
  );
}

export function HousingBenefitChartCard({
  evaluation,
}: {
  evaluation: HousingBenefitEvaluationResult;
}) {
  const { locale, tr } = useLanguage();
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [chartMode, setChartMode] = useState<BenefitChartMode>('monthly');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const { summary: b, monthlyChart, yearlyChart, cumulativeChart } = evaluation;
  if (b.isSubLoanOnlyView) return null;

  const palette = getChartPalette(theme === 'dark');

  return (
    <Reveal delay={100}>
      {/* BAAC Benefit vs Out-of-Pocket Comparison Chart */}
      <section
        aria-label={tr('กราฟเปรียบเทียบสวัสดิการ ธ.ก.ส. กับยอดจ่ายเองสุทธิ', 'BAAC Benefit vs Out-of-Pocket Chart', 'BAAC 补贴与自付对比图')}
        className="surface-card-warm rounded-2xl p-5 sm:p-6"
      >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                {chartMode === 'cumulative' ? (
                  <TrendingUp className="h-4 w-4" />
                ) : chartMode === 'yearly' ? (
                  <CalendarRange className="h-4 w-4" />
                ) : (
                  <BarChart3 className="h-4 w-4" />
                )}
              </span>
              <div>
                <h3 className="text-sm font-bold text-stone-900 sm:text-base dark:text-slate-100">
                  {tr('เปรียบเทียบสวัสดิการ ธ.ก.ส. vs จ่ายเองสุทธิ', 'BAAC Benefit vs Out-of-Pocket', 'BAAC 补贴 vs 实际自付')}
                </h3>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  {chartMode === 'monthly'
                    ? tr(
                        'สัดส่วนสวัสดิการ ธ.ก.ส. และยอดจ่ายเองสุทธิรายเดือน (แสดงงวดที่ชำระแล้วและงวดถัดไป)',
                        'Monthly BAAC benefit vs net out-of-pocket (paid and upcoming installments)',
                        '月度 BAAC 补贴与实际自付占比（含已付及后续期数）'
                      )
                    : chartMode === 'yearly'
                      ? tr(
                          'ภาพรวมยอดสวัสดิการ ธ.ก.ส. เทียบยอดจ่ายเองสุทธิแบบรายปีตลอดสัญญา',
                          'Annual BAAC benefit vs net out-of-pocket over the loan term',
                          '全周期年度 BAAC 补贴与实际自付对比'
                        )
                      : tr(
                          'การเติบโตของยอดสวัสดิการ ธ.ก.ส. สะสมเทียบกับยอดจ่ายเองสุทธิสะสมตลอดระยะเวลาผ่อน',
                          'Cumulative BAAC benefit vs cumulative out-of-pocket over time',
                          '全周期累计 BAAC 补贴与累计实际自付趋势'
                        )}
                </p>
              </div>
            </div>

            <div className="inline-flex self-start rounded-xl bg-stone-100/90 p-1 text-xs font-medium dark:bg-slate-800">
              {(
                [
                  { id: 'monthly', label: tr('รายเดือน', 'Monthly', '月度') },
                  { id: 'yearly', label: tr('รายปี', 'Yearly', '年度') },
                  { id: 'cumulative', label: tr('ยอดสะสม', 'Cumulative', '累计') },
                ] as Array<{ id: BenefitChartMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  id={`benefit-chart-mode-${tab.id}`}
                  onClick={() => setChartMode(tab.id)}
                  className={`btn-interactive rounded-lg px-3 py-1.5 ${
                    chartMode === tab.id
                      ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Legend */}
          <div className="mt-3.5 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
              <span
                className="h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: palette.benefitFill }}
              />
              {tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-slate-300">
              <span
                className="h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: palette.outOfPocketFill }}
              />
              {tr('จ่ายเองสุทธิ (Out-of-Pocket)', 'Net Out-of-Pocket', '实际自付')}
            </span>
            {chartMode === 'monthly' && (
              <span className="text-[11px] text-stone-400 dark:text-slate-500">
                ({tr('สีเข้ม = ชำระแล้ว · สีอ่อน = คาดการณ์งวดถัดไป', 'Solid = Paid · Faded = Projected', '深色 = 已付 · 浅色 = 预计')})
              </span>
            )}
          </div>

          <div className="mt-4 h-[270px] w-full">
            {isMounted ? (
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'monthly' ? (
                  <BarChart
                    data={monthlyChart}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={palette.grid}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={16}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `฿${formatThbCompact(v, locale)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={64}
                    />
                    <Tooltip content={<MonthlyTooltip locale={locale} tr={tr} />} />
                    <Bar
                      dataKey="benefitAmount"
                      stackId="cashflow"
                      name={tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
                      radius={[0, 0, 4, 4]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={360}
                    >
                      {monthlyChart.map((entry) => (
                        <Cell
                          key={`ben-${entry.yearMonth}`}
                          fill={
                            entry.status === 'paid'
                              ? palette.benefitFill
                              : palette.benefitProjectedFill
                          }
                        />
                      ))}
                    </Bar>
                    <Bar
                      dataKey="outOfPocket"
                      stackId="cashflow"
                      name={tr('จ่ายเองสุทธิ', 'Net Out-of-Pocket', '实际自付')}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={380}
                    >
                      {monthlyChart.map((entry) => (
                        <Cell
                          key={`oop-${entry.yearMonth}`}
                          fill={
                            entry.status === 'paid'
                              ? palette.outOfPocketFill
                              : palette.outOfPocketProjectedFill
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : chartMode === 'yearly' ? (
                  <BarChart
                    data={yearlyChart}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={palette.grid}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={20}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `฿${formatThbCompact(v, locale)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={68}
                    />
                    <Tooltip content={<YearlyTooltip locale={locale} tr={tr} />} />
                    <Bar
                      dataKey="benefitAmount"
                      stackId="yearly"
                      name={tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
                      fill={palette.benefitFill}
                      radius={[0, 0, 3, 3]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={360}
                    />
                    <Bar
                      dataKey="outOfPocket"
                      stackId="yearly"
                      name={tr('จ่ายเองสุทธิ', 'Net Out-of-Pocket', '实际自付')}
                      fill={palette.outOfPocketFill}
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={380}
                    />
                  </BarChart>
                ) : (
                  <AreaChart
                    data={cumulativeChart}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="baacBenefitGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette.benefitFill} stopOpacity={0.32} />
                        <stop offset="95%" stopColor={palette.benefitFill} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="baacOopGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={palette.outOfPocketFill}
                          stopOpacity={0.22}
                        />
                        <stop
                          offset="95%"
                          stopColor={palette.outOfPocketFill}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={palette.grid}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={30}
                    />
                    <YAxis
                      tickFormatter={(v: number) => `฿${formatThbCompact(v, locale)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
                    />
                    <Tooltip content={<CumulativeTooltip locale={locale} tr={tr} />} />
                    <Area
                      type="monotone"
                      dataKey="cumulativeOutOfPocket"
                      name={tr('จ่ายเองสุทธิสะสม', 'Cumulative Out-of-Pocket', '累计实际自付')}
                      stroke={palette.outOfPocketFill}
                      strokeWidth={2}
                      fill="url(#baacOopGrad)"
                      isAnimationActive={!reducedMotion}
                      animationDuration={380}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeBenefit"
                      name={tr('สวัสดิการ ธ.ก.ส. สะสม', 'Cumulative BAAC Benefit', '累计 BAAC 补贴')}
                      stroke={palette.benefitFill}
                      strokeWidth={2.5}
                      fill="url(#baacBenefitGrad)"
                      isAnimationActive={!reducedMotion}
                      animationDuration={400}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            ) : (
              <div className="skeleton-shimmer h-full w-full rounded-xl" />
            )}
          </div>
        </section>
      </Reveal>
  );
}
