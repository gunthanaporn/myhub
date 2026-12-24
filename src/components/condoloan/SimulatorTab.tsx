'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Clock,
  PiggyBank,
  RotateCcw,
  SlidersHorizontal,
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
  formatMonthsToThaiDuration,
  formatThaiDate,
  THAI_FULL_MONTHS,
} from '@/lib/condoloan/dates';
import { simulateExtraPayments } from '@/lib/condoloan/engine';
import type {
  CondoLoanState,
  SimulationChartPoint,
} from '@/lib/condoloan/types';
import { formatThb, formatThbCompact, getChartPalette } from './formatters';

interface SimulatorTabProps {
  state: CondoLoanState;
  todayIso: string;
}

interface SimTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: SimulationChartPoint;
  }>;
}

function SimBalanceTooltip({ active, payload }: SimTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {pt.monthIndex === 0 ? 'เริ่มต้นสัญญา' : `งวดที่ ${pt.monthIndex} (${pt.label})`}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">แผนปกติ</span>
          <span className="font-medium text-stone-700 dark:text-slate-200">
            ฿{formatThb(pt.normalBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-300">แผนปัจจุบัน</span>
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.currentBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-700 dark:text-sky-300">แผนจำลองใหม่</span>
          <span className="font-bold text-sky-800 dark:text-sky-300">
            ฿{formatThb(pt.simulatedBalance)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SimulatorTab({ state, todayIso }: SimulatorTabProps) {
  const { theme } = useTheme();
  const [extraMonthly, setExtraMonthly] = useState(5_000);
  const [annualLumpSum, setAnnualLumpSum] = useState(50_000);
  const [annualLumpSumMonth, setAnnualLumpSumMonth] = useState(12);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const sim = useMemo(
    () =>
      simulateExtraPayments(
        state,
        {
          extraMonthly,
          annualLumpSum,
          annualLumpSumMonth,
        },
        todayIso
      ),
    [state, extraMonthly, annualLumpSum, annualLumpSumMonth, todayIso]
  );

  const palette = getChartPalette(theme === 'dark');

  const interestComparisonData = useMemo(
    () => [
      {
        name: 'แผนผ่อนปกติ',
        interest: Math.round(sim.baselineTotalInterest),
        color: palette.normalStroke,
      },
      {
        name: 'แผนปัจจุบัน',
        interest: Math.round(sim.currentProjectedInterest),
        color: palette.actualStroke,
      },
      {
        name: 'แผนจำลองใหม่',
        interest: Math.round(sim.simulatedProjectedInterest),
        color: palette.simStroke,
      },
    ],
    [sim, palette]
  );

  return (
    <div className="space-y-6">
      {/* Interactive Sliders Card */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
              <SlidersHorizontal className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                เครื่องคำนวณจำลองการโปะเพิ่ม
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                ลองปรับยอดโปะรายเดือนหรือโปะก้อนใหญ่รายปี เพื่อดูเวลาและดอกเบี้ยที่ประหยัดได้ทันที
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setExtraMonthly(0);
              setAnnualLumpSum(0);
              setAnnualLumpSumMonth(12);
            }}
            className="inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            ล้างค่าจำลอง
          </button>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Monthly Extra Payment Control */}
          <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sim-extra-monthly-input"
                className="text-xs font-semibold text-stone-700 dark:text-slate-200"
              >
                ถ้าโปะเพิ่มทุกเดือน (บาท/เดือน)
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-stone-400">฿</span>
                <input
                  id="sim-extra-monthly-input"
                  type="number"
                  min={0}
                  max={200_000}
                  step={500}
                  value={extraMonthly}
                  onChange={(e) =>
                    setExtraMonthly(Math.max(0, Math.min(200_000, Number(e.target.value) || 0)))
                  }
                  className="w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <input
              id="sim-extra-monthly-slider"
              aria-label="เลื่อนปรับยอดโปะเพิ่มต่อเดือน"
              type="range"
              min={0}
              max={50_000}
              step={500}
              value={Math.min(extraMonthly, 50_000)}
              onChange={(e) => setExtraMonthly(Number(e.target.value))}
              className="mt-4 h-2 w-full cursor-pointer accent-[#3f7660]"
            />

            <div className="mt-2 flex justify-between text-[11px] tabular-nums text-stone-400 dark:text-slate-500">
              <span>฿0</span>
              <span>฿10,000</span>
              <span>฿25,000</span>
              <span>฿50,000</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {[0, 2_000, 5_000, 10_000, 20_000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setExtraMonthly(v)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    extraMonthly === v
                      ? 'bg-[#3f7660] text-white dark:bg-emerald-700'
                      : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {v === 0 ? 'ไม่โปะเพิ่ม' : `+฿${formatThb(v)}`}
                </button>
              ))}
            </div>
          </div>

          {/* Annual Lump-Sum Control */}
          <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sim-annual-lump-input"
                className="text-xs font-semibold text-stone-700 dark:text-slate-200"
              >
                โปะก้อนใหญ่รายปี (เช่น โบนัส)
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-stone-400">฿</span>
                <input
                  id="sim-annual-lump-input"
                  type="number"
                  min={0}
                  max={2_000_000}
                  step={5_000}
                  value={annualLumpSum}
                  onChange={(e) =>
                    setAnnualLumpSum(
                      Math.max(0, Math.min(2_000_000, Number(e.target.value) || 0))
                    )
                  }
                  className="w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <input
              id="sim-annual-lump-slider"
              aria-label="เลื่อนปรับยอดโปะก้อนใหญ่รายปี"
              type="range"
              min={0}
              max={500_000}
              step={5_000}
              value={Math.min(annualLumpSum, 500_000)}
              onChange={(e) => setAnnualLumpSum(Number(e.target.value))}
              className="mt-4 h-2 w-full cursor-pointer accent-sky-700"
            />

            <div className="mt-2 flex justify-between text-[11px] tabular-nums text-stone-400 dark:text-slate-500">
              <span>฿0</span>
              <span>฿100,000</span>
              <span>฿250,000</span>
              <span>฿500,000</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[0, 30_000, 50_000, 100_000, 200_000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAnnualLumpSum(v)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      annualLumpSum === v
                        ? 'bg-sky-700 text-white dark:bg-sky-600'
                        : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {v === 0 ? 'ไม่มี' : `฿${formatThbCompact(v)}`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="sim-annual-month"
                  className="text-[11px] text-stone-500 dark:text-slate-400"
                >
                  เดือนที่โปะ:
                </label>
                <select
                  id="sim-annual-month"
                  value={annualLumpSumMonth}
                  onChange={(e) => setAnnualLumpSumMonth(Number(e.target.value))}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {THAI_FULL_MONTHS.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Instant Impact KPI Cards */}
      <section className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              ย่นเวลาผ่อนได้เพิ่ม (จากแผนปัจจุบัน)
            </span>
            <Clock className="h-4.5 w-4.5 text-sky-700 dark:text-sky-400" />
          </div>
          <div className="mt-3 text-2xl font-bold tabular-nums text-sky-800 dark:text-sky-300">
            {formatMonthsToThaiDuration(sim.monthsSavedVsCurrent)}
          </div>
          <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
            ลดลง {sim.monthsSavedVsCurrent} งวด · รวมเร็วกว่าแผนปกติ{' '}
            <strong className="text-stone-700 dark:text-slate-200">
              {formatMonthsToThaiDuration(sim.monthsSavedVsBaseline)}
            </strong>
          </p>
        </article>

        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              ประหยัดดอกเบี้ยเพิ่มอีก
            </span>
            <PiggyBank className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
          </div>
          <div className="mt-3 text-2xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            ฿{formatThb(sim.interestSavedVsCurrent)}
          </div>
          <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
            รวมประหยัดจากแผนปกติทั้งหมด{' '}
            <strong className="text-stone-700 dark:text-slate-200">
              ฿{formatThb(sim.interestSavedVsBaseline)}
            </strong>
          </p>
        </article>

        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              วันที่คาดว่าจะผ่อนหมดใหม่
            </span>
            <CalendarCheck2 className="h-4.5 w-4.5 text-stone-500 dark:text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            {formatThaiDate(sim.simulatedPayoffDate)}
          </div>
          <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
            แผนปัจจุบันคาดหมด {formatThaiDate(sim.currentPayoffDate)}
          </p>
        </article>
      </section>

      {/* Visual Comparison Charts */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* 3-Curve Payoff Comparison */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
            เส้นทางลดเงินต้น: แผนปกติ vs ปัจจุบัน vs จำลองการโปะ
          </h3>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-stone-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
              แผนปกติ
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
              <span className="h-0.5 w-4 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
              แผนปัจจุบัน
            </span>
            <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
              <span className="h-0.5 w-4 rounded-full bg-sky-700 dark:bg-sky-400" />
              แผนจำลองใหม่
            </span>
          </div>

          <div className="mt-4 h-[270px] w-full">
            {isMounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={sim.chartSeries}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="simGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={palette.simFill} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={palette.simFill} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={palette.grid} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: palette.axis }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                    tick={{ fontSize: 11, fill: palette.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={72}
                  />
                  <Tooltip content={<SimBalanceTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="normalBalance"
                    stroke={palette.normalStroke}
                    strokeWidth={1.75}
                    strokeDasharray="5 5"
                    fill="none"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="currentBalance"
                    stroke={palette.actualStroke}
                    strokeWidth={2}
                    fill="none"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="simulatedBalance"
                    stroke={palette.simStroke}
                    strokeWidth={2.5}
                    fill="url(#simGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full animate-pulse rounded-xl bg-stone-100/70 dark:bg-slate-800/60" />
            )}
          </div>
        </section>

        {/* Total Interest Comparison Bar Chart */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
            เทียบดอกเบี้ยรวมตลอดสัญญา
          </h3>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
            ยิ่งโปะเร็ว ดอกเบี้ยรวมยิ่งลดลงแบบทบต้น
          </p>

          <div className="mt-4 h-[200px] w-full">
            {isMounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={interestComparisonData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={palette.grid} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: palette.axis }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                    tick={{ fontSize: 11, fill: palette.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={72}
                  />
                  <Tooltip
                    formatter={(val) => [`฿${formatThb(Number(val ?? 0))}`, 'ดอกเบี้ยรวม']}
                    contentStyle={{
                      backgroundColor: palette.tooltipBg,
                      borderColor: palette.tooltipBorder,
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="interest" radius={[8, 8, 0, 0]} isAnimationActive={false}>
                    {interestComparisonData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full animate-pulse rounded-xl bg-stone-100/70 dark:bg-slate-800/60" />
            )}
          </div>

          <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs tabular-nums dark:border-slate-800">
            {interestComparisonData.map((item) => (
              <div key={item.name} className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-stone-600 dark:text-slate-300">
                  <span
                    className="h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.name}
                </span>
                <span className="font-semibold text-stone-900 dark:text-slate-100">
                  ฿{formatThb(item.interest)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
