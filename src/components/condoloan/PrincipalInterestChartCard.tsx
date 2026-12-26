'use client';

import React, { useEffect, useState } from 'react';
import { Award, BarChart3, Percent, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '@/components/ThemeProvider';
import { Reveal, usePrefersReducedMotion } from '@/components/ui/MotionPrimitives';
import { formatThaiMonthYear } from '@/lib/condoloan/dates';
import type {
  AmortizationBreakdownResult,
  YearlyAmortizationPoint,
} from '@/lib/condoloan/types';
import {
  formatPercent,
  formatThb,
  formatThbCompact,
  getChartPalette,
} from './formatters';

interface PrincipalInterestChartCardProps {
  breakdown: AmortizationBreakdownResult;
  isCombinedView: boolean;
}

type BreakdownChartMode = 'amount' | 'percent';

function BreakdownTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: YearlyAmortizationPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-stone-900 dark:text-slate-100">
          ปี พ.ศ. {pt.beYear} ({pt.year})
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            pt.isPrincipalAhead
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          }`}
        >
          {pt.isPrincipalAhead ? 'ตัดต้นชนะดอกแล้ว' : 'ดอกเบี้ยมากกว่าต้น'}
        </span>
      </div>

      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
            ตัดเงินต้น ({formatPercent(pt.principalSharePercent, 1)})
          </span>
          <span className="font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.principalPaid)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400" />
            จ่ายดอกเบี้ย ({formatPercent(pt.interestSharePercent, 1)})
          </span>
          <span className="font-semibold text-amber-700 dark:text-amber-300">
            ฿{formatThb(pt.interestPaid)}
          </span>
        </div>
        {pt.extraPaid > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-sky-700 dark:text-sky-300">
            <span>รวมยอดโปะเพิ่มในปีนี้</span>
            <span className="font-semibold">+฿{formatThb(pt.extraPaid)}</span>
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">เงินต้นคงเหลือปลายปี</span>
          <span className="font-bold text-stone-900 dark:text-slate-100">
            ฿{formatThb(pt.endingPrincipal)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PrincipalInterestChartCard({
  breakdown,
  isCombinedView,
}: PrincipalInterestChartCardProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [mode, setMode] = useState<BreakdownChartMode>('amount');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  if (breakdown.yearlyPoints.length === 0) return null;

  const isDark = theme === 'dark';
  const palette = getChartPalette(isDark);
  const principalColor = isDark ? '#34d399' : '#3f7660';
  const interestColor = isDark ? '#f59e0b' : '#d97706';

  const { crossoverYear, crossoverInstallment, alreadyPrincipalAheadFromStart } = breakdown;

  return (
    <Reveal delay={90}>
      <section
        aria-label="กราฟจุดตัดเงินต้นชนะดอกเบี้ย"
        className="surface-card-warm rounded-2xl p-5 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
              {mode === 'percent' ? (
                <Percent className="h-4 w-4" />
              ) : (
                <BarChart3 className="h-4 w-4" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-bold text-stone-900 sm:text-base dark:text-slate-100">
                สัดส่วนตัดเงินต้น vs จ่ายดอกเบี้ยรายปี (จุดตัดเงินต้นชนะดอกเบี้ย)
              </h3>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                {isCombinedView
                  ? 'ภาพรวมรายปีทุกบัญชี เพื่อดูจุดเปลี่ยนที่เงินค่างวดเริ่มตัดเงินต้นได้มากกว่าดอกเบี้ย'
                  : 'แสดงสัดส่วนตัดเงินต้นเทียบกับดอกเบี้ยตลอดสัญญา เพื่อติดตามจุดเปลี่ยนเงินต้นชนะดอกเบี้ย'}
              </p>
            </div>
          </div>

          <div className="inline-flex self-start rounded-xl bg-stone-100/90 p-1 text-xs font-medium dark:bg-slate-800">
            <button
              type="button"
              id="pi-chart-mode-amount"
              onClick={() => setMode('amount')}
              className={`btn-interactive rounded-lg px-3 py-1.5 ${
                mode === 'amount'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              ยอดรายปี (บาท)
            </button>
            <button
              type="button"
              id="pi-chart-mode-percent"
              onClick={() => setMode('percent')}
              className={`btn-interactive rounded-lg px-3 py-1.5 ${
                mode === 'percent'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              สัดส่วน 100%
            </button>
          </div>
        </div>

        {/* Crossover Milestone Callout */}
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200/75 bg-gradient-to-r from-emerald-50/75 via-white to-amber-50/35 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-emerald-900/50 dark:from-emerald-950/30 dark:via-slate-900/70 dark:to-amber-950/20">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100/90 text-[#3f7660] dark:bg-emerald-900/60 dark:text-emerald-300">
              {alreadyPrincipalAheadFromStart ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Award className="h-3.5 w-3.5" />
              )}
            </span>
            <div>
              {crossoverYear ? (
                <>
                  <div className="font-bold text-stone-900 dark:text-slate-100">
                    {alreadyPrincipalAheadFromStart
                      ? `ยอดเยี่ยม! ตัดเงินต้นชนะดอกเบี้ยตั้งแต่ปีแรก (พ.ศ. ${crossoverYear.beYear})`
                      : `จุดตัดเงินต้นชนะดอกเบี้ย: ปี พ.ศ. ${crossoverYear.beYear} (${crossoverYear.year})`}
                  </div>
                  <p className="mt-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
                    ในปี พ.ศ. {crossoverYear.beYear} ตัดต้น{' '}
                    <strong className="text-[#3f7660] dark:text-emerald-400">
                      {formatPercent(crossoverYear.principalSharePercent, 1)}
                    </strong>{' '}
                    (฿{formatThb(crossoverYear.principalPaid)}) vs ดอกเบี้ย ฿
                    {formatThb(crossoverYear.interestPaid)}
                    {crossoverInstallment && (
                      <>
                        {' '}
                        · งวดแรกที่ต้นชนะดอก: งวดที่ {crossoverInstallment.installmentNumber} (
                        {formatThaiMonthYear(crossoverInstallment.effectiveDate)})
                      </>
                    )}
                  </p>
                </>
              ) : (
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  ยังไม่พบจุดตัดเงินต้นชนะดอกเบี้ยในช่วงสัญญานี้ ลองเพิ่มยอดโปะในหน้า Simulator
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 text-left sm:text-right text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
            <div>ตลอดสัญญาตัดต้น {formatPercent(breakdown.lifetimePrincipalPercent, 1)}</div>
            <div className="text-amber-700 dark:text-amber-400">
              ดอกเบี้ยรวม {formatPercent(breakdown.lifetimeInterestPercent, 1)} (฿
              {formatThb(breakdown.totalLifetimeInterest)})
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="mt-3.5 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: principalColor }}
            />
            ตัดเงินต้น (Principal)
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: interestColor }}
            />
            จ่ายดอกเบี้ย (Interest)
          </span>
          {crossoverYear && !alreadyPrincipalAheadFromStart && (
            <span className="inline-flex items-center gap-1.5 text-[#3f7660] dark:text-emerald-400">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-[#3f7660] dark:border-emerald-400" />
              เส้นจุดตัด พ.ศ. {crossoverYear.beYear}
            </span>
          )}
        </div>

        {/* Bar Chart */}
        <div className="mt-4 h-[270px] w-full">
          {isMounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={breakdown.yearlyPoints}
                margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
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
                  minTickGap={18}
                />
                <YAxis
                  domain={mode === 'percent' ? [0, 100] : ['auto', 'auto']}
                  tickFormatter={(v: number) =>
                    mode === 'percent' ? `${v}%` : `฿${formatThbCompact(v)}`
                  }
                  tick={{ fontSize: 11, fill: palette.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={mode === 'percent' ? 44 : 68}
                />
                <Tooltip content={<BreakdownTooltip />} />
                {mode === 'percent' && (
                  <ReferenceLine
                    y={50}
                    stroke={palette.axis}
                    strokeDasharray="4 4"
                    label={{
                      value: '50% ต้น = ดอก',
                      position: 'insideTopRight',
                      fill: palette.axis,
                      fontSize: 10,
                    }}
                  />
                )}
                {crossoverYear && !alreadyPrincipalAheadFromStart && (
                  <ReferenceLine
                    x={crossoverYear.label}
                    stroke={principalColor}
                    strokeDasharray="4 4"
                    label={{
                      value: `จุดตัด พ.ศ. ${crossoverYear.beYear}`,
                      position: 'top',
                      fill: principalColor,
                      fontSize: 10,
                    }}
                  />
                )}
                <Bar
                  dataKey={mode === 'percent' ? 'principalSharePercent' : 'principalPaid'}
                  stackId="pi"
                  name="ตัดเงินต้น"
                  fill={principalColor}
                  radius={[0, 0, 3, 3]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={360}
                />
                <Bar
                  dataKey={mode === 'percent' ? 'interestSharePercent' : 'interestPaid'}
                  stackId="pi"
                  name="จ่ายดอกเบี้ย"
                  fill={interestColor}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={380}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="skeleton-shimmer h-full w-full rounded-xl" />
          )}
        </div>
      </section>
    </Reveal>
  );
}
