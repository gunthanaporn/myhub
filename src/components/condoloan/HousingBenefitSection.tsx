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
import { useTheme } from '@/components/ThemeProvider';
import {
  AnimatedNumber,
  Reveal,
  usePrefersReducedMotion,
} from '@/components/ui/MotionPrimitives';
import { formatThaiMonthYearFromYm } from '@/lib/condoloan/dates';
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

function MonthlyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyBenefitChartPoint }>;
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
          {point.status === 'paid' ? 'ชำระแล้ว' : 'คาดการณ์'}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">ยอดผ่อนรวมเดือนนี้</span>
          <span className="font-semibold text-stone-900 dark:text-slate-100">
            {formatBaht(point.totalPaid, 2)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            สวัสดิการ ธ.ก.ส.
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.benefitAmount, 2)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            จ่ายเองสุทธิ
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.outOfPocket, 2)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">สัดส่วนที่สวัสดิการช่วยผ่อน</span>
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
}: {
  active?: boolean;
  payload?: Array<{ payload?: YearlyBenefitChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-bold text-stone-900 dark:text-slate-100">
        ปี พ.ศ. {point.beYear} ({point.year})
      </div>
      <div className="mt-0.5 text-[10px] text-stone-500 dark:text-slate-400">
        ชำระแล้ว {point.paidMonths} งวด · คาดการณ์ {point.projectedMonths} งวด
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">ยอดผ่อนรวมทั้งปี</span>
          <span className="font-semibold text-stone-900 dark:text-slate-100">
            {formatBaht(point.totalPaid)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            สวัสดิการ ธ.ก.ส.
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.benefitAmount)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            จ่ายเองสุทธิ
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.outOfPocket)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">สวัสดิการช่วยผ่อนทั้งปี</span>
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
}: {
  active?: boolean;
  payload?: Array<{ payload?: CumulativeBenefitChartPoint }>;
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
          {point.fullLabel} (เดือนที่ {point.monthIndex})
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            point.isActual
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {point.isActual ? 'เกิดขึ้นจริง' : 'ประมาณการ'}
        </span>
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
            <span className="h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
            สวัสดิการ ธ.ก.ส. สะสม
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatBaht(point.cumulativeBenefit)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-slate-600 dark:bg-slate-400" />
            จ่ายเองสุทธิสะสม
          </span>
          <span className="font-semibold text-stone-800 dark:text-slate-200">
            {formatBaht(point.cumulativeOutOfPocket)}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">ช่วยผ่อนสะสม</span>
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
                สวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย (ธ.ก.ส.)
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                สวัสดิการนี้ผูกกับสินเชื่อคอนโดหลักและภาพรวมทุกบัญชี (ไม่นับซ้ำในบัญชีตกแต่งเพิ่มหรือประกัน MRTA)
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
                ดูภาพรวมพร้อมสวัสดิการ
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
              จัดการสวัสดิการ ธ.ก.ส.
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
        aria-label="สรุปสวัสดิการค่าเช่าซื้อบ้าน ธ.ก.ส."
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
                    สวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย (ธ.ก.ส.)
                  </h2>
                  {b.enabled ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-teal-800 ring-1 ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/70">
                      <Sparkles className="h-3 w-3" />
                      อัตราปัจจุบัน <span className="privacy-sensitive">{formatBaht(b.currentMonthlyRate)}</span>/เดือน
                    </span>
                  ) : (
                    <span className="inline-flex rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                      ปิดใช้งานชั่วคราว
                    </span>
                  )}
                  {b.enabled && b.nextScheduledRateEntry && (
                    <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-sky-800 ring-1 ring-sky-200/70 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/60">
                      ปรับเป็น <span className="privacy-sensitive">{formatBaht(b.nextScheduledRateEntry.monthlyAmount)}</span> ตั้งแต่{' '}
                      {formatThaiMonthYearFromYm(b.nextScheduledRateEntry.effectiveMonth)}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  {isCombinedView
                    ? 'เปรียบเทียบยอดสวัสดิการที่ได้รับเทียบกับยอดผ่อนคอนโดรวมทุกบัญชี เพื่อดูภาระเงินสดที่ต้องจ่ายเองสุทธิ'
                    : 'ติดตามผลประโยชน์สวัสดิการที่ช่วยแบ่งเบาค่าผ่อนคอนโด และยอดเงินสดที่ต้องจ่ายเองสุทธิ (Out-of-Pocket)'}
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
              จัดการสวัสดิการ ธ.ก.ส.
            </button>
          </div>

          {/* 4 KPI Cards inside BAAC Benefit Section */}
          <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* KPI 1: Cumulative Benefit + Cumulative % */}
            <article className="rounded-2xl border border-teal-200/70 bg-gradient-to-br from-teal-50/75 via-white to-emerald-50/35 p-4 dark:border-teal-900/60 dark:from-teal-950/35 dark:via-slate-900/80 dark:to-emerald-950/20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                  สวัสดิการสะสมที่ได้รับแล้ว
                </span>
                <span className="rounded-full bg-teal-100/90 px-2 py-0.5 text-[10px] font-bold tabular-nums text-teal-800 dark:bg-teal-900/70 dark:text-teal-200">
                  ช่วยผ่อน {formatPercent(b.cumulativeCoveragePercent, 1)}
                </span>
              </div>
              <div className="mt-2.5 text-xl font-bold text-teal-700 sm:text-2xl dark:text-teal-300">
                <AnimatedNumber value={b.cumulativeBenefit} suffix=" บาท" />
              </div>
              <div className="mt-2 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
                ได้รับแล้ว <strong className="font-semibold">{b.claimedPaidMonthsCount} งวด</strong>
                {b.skippedPaidMonthsCount > 0 && (
                  <span className="text-stone-400 dark:text-slate-500">
                    {' '}
                    (งด/ไม่เบิก {b.skippedPaidMonthsCount} งวด)
                  </span>
                )}
              </div>
            </article>

            {/* KPI 2: Net Out-of-Pocket */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  ยอดจ่ายเองสุทธิ (Out-of-Pocket)
                </span>
                <Wallet className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              </div>
              <div className="mt-2.5 text-xl font-bold text-stone-900 sm:text-2xl dark:text-slate-50">
                <AnimatedNumber value={b.netOutOfPocket} suffix=" บาท" />
              </div>
              <div className="mt-2 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                จากยอดผ่อนรวม <span className="privacy-sensitive">{formatBaht(b.totalLoanPaid)}</span> ({formatPercent(outOfPocketPercent, 1)})
              </div>
            </article>

            {/* KPI 3: YTD Benefit & Monthly Share */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  สวัสดิการสะสมปีนี้ (YTD)
                </span>
                <span className="rounded-md bg-stone-200/70 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                  พ.ศ. {b.currentYear + 543}
                </span>
              </div>
              <div className="mt-2.5 text-xl font-bold text-stone-900 sm:text-2xl dark:text-slate-50">
                <AnimatedNumber value={b.ytdBenefit} suffix=" บาท" />
              </div>
              <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                <div>
                  รับในปีนี้ {b.ytdMonthsCount} งวด · เรต <span className="privacy-sensitive">{formatBaht(b.currentMonthlyRate)}</span>/ด.
                </div>
                <div className="font-medium text-teal-700 dark:text-teal-300">
                  ช่วยผ่อนต่อเดือน {formatPercent(b.monthlyCoveragePercent, 1)} (จ่ายเอง{' '}
                  <span className="privacy-sensitive">{formatBaht(b.referenceMonthlyOutOfPocket)}</span>/ด.)
                </div>
              </div>
            </article>

            {/* KPI 4: Projected Future & Lifetime Benefit */}
            <article className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  ประมาณการสวัสดิการในอนาคต
                </span>
                <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="mt-2.5 text-xl font-bold text-teal-700 sm:text-2xl dark:text-teal-300">
                <AnimatedNumber value={b.projectedFutureBenefit} suffix=" บาท" />
              </div>
              <div className="mt-2 space-y-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                <div>
                  เหลืออีก {b.remainingEligibleMonthsCount} งวด
                  {b.hasFutureRateSchedule ? ' (รวมเรตปรับเพิ่ม)' : ' (ตามอัตราปัจจุบัน)'}
                </div>
                <div>
                  ตลอดสัญญา:{' '}
                  <strong className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                    {formatBaht(b.projectedLifetimeBenefit)}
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
                สวัสดิการ ธ.ก.ส. ช่วยผ่อนสะสม {formatPercent(b.cumulativeCoveragePercent, 1)} (
                <span className="privacy-sensitive">{formatBaht(b.cumulativeBenefit)}</span>)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-600 dark:text-slate-300">
                <span className="h-2 w-2 rounded-full bg-slate-500 dark:bg-slate-400" />
                จ่ายเองสุทธิ {formatPercent(outOfPocketPercent, 1)} (
                <span className="privacy-sensitive">{formatBaht(b.netOutOfPocket)}</span>)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="สัดส่วนสวัสดิการ ธ.ก.ส. ต่อยอดผ่อนสะสม"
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
                สวัสดิการลดเฉพาะภาระเงินสดที่ต้องจ่ายเอง ไม่เปลี่ยนแปลงยอดเงินต้น ดอกเบี้ย หรือยอดหนี้คงเหลือของธนาคาร
              </span>
              <span className="tabular-nums font-medium text-stone-600 dark:text-slate-300">
                คาดการณ์จ่ายเองตลอดสัญญา:{' '}
                <span className="privacy-sensitive">
                  {formatBaht(b.projectedLifetimeOutOfPocket)}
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
        aria-label="กราฟเปรียบเทียบสวัสดิการ ธ.ก.ส. กับยอดจ่ายเองสุทธิ"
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
                  เปรียบเทียบสวัสดิการ ธ.ก.ส. vs จ่ายเองสุทธิ
                </h3>
                <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                  {chartMode === 'monthly'
                    ? 'สัดส่วนสวัสดิการ ธ.ก.ส. และยอดจ่ายเองสุทธิรายเดือน (แสดงงวดที่ชำระแล้วและงวดถัดไป)'
                    : chartMode === 'yearly'
                      ? 'ภาพรวมยอดสวัสดิการ ธ.ก.ส. เทียบยอดจ่ายเองสุทธิแบบรายปีตลอดสัญญา'
                      : 'การเติบโตของยอดสวัสดิการ ธ.ก.ส. สะสมเทียบกับยอดจ่ายเองสุทธิสะสมตลอดระยะเวลาผ่อน'}
                </p>
              </div>
            </div>

            <div className="inline-flex self-start rounded-xl bg-stone-100/90 p-1 text-xs font-medium dark:bg-slate-800">
              {(
                [
                  { id: 'monthly', label: 'รายเดือน' },
                  { id: 'yearly', label: 'รายปี' },
                  { id: 'cumulative', label: 'ยอดสะสม' },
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
              สวัสดิการ ธ.ก.ส.
            </span>
            <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-slate-300">
              <span
                className="h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: palette.outOfPocketFill }}
              />
              จ่ายเองสุทธิ (Out-of-Pocket)
            </span>
            {chartMode === 'monthly' && (
              <span className="text-[11px] text-stone-400 dark:text-slate-500">
                (สีเข้ม = ชำระแล้ว · สีอ่อน = คาดการณ์งวดถัดไป)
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
                      tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={64}
                    />
                    <Tooltip content={<MonthlyTooltip />} />
                    <Bar
                      dataKey="benefitAmount"
                      stackId="cashflow"
                      name="สวัสดิการ ธ.ก.ส."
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
                      name="จ่ายเองสุทธิ"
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
                      tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={68}
                    />
                    <Tooltip content={<YearlyTooltip />} />
                    <Bar
                      dataKey="benefitAmount"
                      stackId="yearly"
                      name="สวัสดิการ ธ.ก.ส."
                      fill={palette.benefitFill}
                      radius={[0, 0, 3, 3]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={360}
                    />
                    <Bar
                      dataKey="outOfPocket"
                      stackId="yearly"
                      name="จ่ายเองสุทธิ"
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
                      tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                      tick={{ fontSize: 11, fill: palette.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={72}
                    />
                    <Tooltip content={<CumulativeTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="cumulativeOutOfPocket"
                      name="จ่ายเองสุทธิสะสม"
                      stroke={palette.outOfPocketFill}
                      strokeWidth={2}
                      fill="url(#baacOopGrad)"
                      isAnimationActive={!reducedMotion}
                      animationDuration={380}
                    />
                    <Area
                      type="monotone"
                      dataKey="cumulativeBenefit"
                      name="สวัสดิการ ธ.ก.ส. สะสม"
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
