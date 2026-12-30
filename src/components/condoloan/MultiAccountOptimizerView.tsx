'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Flame,
  Layers,
  Paintbrush,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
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
  formatMonthsToThaiDuration,
  formatThaiDate,
  formatThaiMonthYear,
  THAI_FULL_MONTHS,
} from '@/lib/condoloan/dates';
import { simulateMultiAccountPayoff } from '@/lib/condoloan/engine';
import type {
  CondoLoanState,
  LoanAccountDescriptor,
  MultiAccountChartPoint,
  MultiAccountStrategyResult,
  PayoffStrategyId,
  SubLoanCategory,
} from '@/lib/condoloan/types';
import {
  formatThb,
  formatThbCompact,
  getChartPalette,
  LOAN_ACCOUNT_META,
} from './formatters';

interface MultiAccountOptimizerViewProps {
  state: CondoLoanState;
  accounts: LoanAccountDescriptor[];
  todayIso: string;
  onAddSubLoan: (category: SubLoanCategory) => void;
  initialPreset?: {
    extraMonthly: number;
    annualLumpSum: number;
    annualLumpSumMonth: number;
  } | null;
}

interface OptimizerTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: MultiAccountChartPoint;
  }>;
}

function OptimizerChartTooltip({ active, payload }: OptimizerTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {pt.monthIndex === 0
          ? 'เริ่มต้นสัญญา'
          : `งวดที่ ${pt.monthIndex} (${formatThaiMonthYear(pt.date)})`}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">แผนปัจจุบัน</span>
          <span className="font-medium text-stone-700 dark:text-slate-200">
            ฿{formatThb(pt.currentBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-300">Avalanche (ดอกสูงสุดก่อน)</span>
          <span className="font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.avalancheBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-700 dark:text-sky-300">Snowball (ยอดเล็กสุดก่อน)</span>
          <span className="font-semibold text-sky-800 dark:text-sky-300">
            ฿{formatThb(pt.snowballBalance)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-700 dark:text-amber-300">โปะคอนโดหลักก่อน</span>
          <span className="font-semibold text-amber-800 dark:text-amber-300">
            ฿{formatThb(pt.mainFirstBalance)}
          </span>
        </div>
      </div>
    </div>
  );
}

const STRATEGY_META: Record<
  PayoffStrategyId,
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accentRing: string;
    iconBg: string;
  }
> = {
  avalanche: {
    title: 'Avalanche · โปะดอกเบี้ยสูงสุดก่อน',
    subtitle: 'ทุ่มงบโปะไปบัญชีที่เรตดอกเบี้ยแพงที่สุดก่อน เพื่อตัดดอกเบี้ยรวมให้น้อยที่สุด',
    icon: Flame,
    accentRing: 'ring-2 ring-emerald-500/45 border-emerald-400/90 dark:border-emerald-600',
    iconBg: 'bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  snowball: {
    title: 'Snowball · ปิดยอดหนี้เล็กสุดก่อน',
    subtitle: 'เร่งปิดบัญชีที่ยอดคงเหลือน้อยสุดให้จบไว ปลดล็อกค่างวดรายเดือนและสร้างกำลังใจ',
    icon: Snowflake,
    accentRing: 'ring-2 ring-sky-500/45 border-sky-400/90 dark:border-sky-600',
    iconBg: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  main_first: {
    title: 'โปะสินเชื่อคอนโดหลักก่อน',
    subtitle: 'โฟกัสลดเงินต้นก้อนใหญ่ในบัญชีหลักก่อน แล้วจึงค่อยไปปิดบัญชีตกแต่ง / ประกัน',
    icon: TrendingDown,
    accentRing: 'ring-2 ring-amber-500/45 border-amber-400/90 dark:border-amber-600',
    iconBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
};

export function MultiAccountOptimizerView({
  state,
  accounts,
  todayIso,
  onAddSubLoan,
  initialPreset = null,
}: MultiAccountOptimizerViewProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [extraMonthlyText, setExtraMonthlyText] = useState(() =>
    String(initialPreset?.extraMonthly ?? 5000)
  );
  const [annualLumpSumText, setAnnualLumpSumText] = useState(() =>
    String(initialPreset?.annualLumpSum ?? 50000)
  );
  const [annualLumpSumMonth, setAnnualLumpSumMonth] = useState(
    () => initialPreset?.annualLumpSumMonth ?? 12
  );
  const [rolloverFreedPayment, setRolloverFreedPayment] = useState(true);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const extraMonthly = Math.max(0, Math.min(200_000, Number(extraMonthlyText) || 0));
  const annualLumpSum = Math.max(0, Math.min(2_000_000, Number(annualLumpSumText) || 0));

  const result = useMemo(
    () =>
      simulateMultiAccountPayoff(
        state,
        {
          extraMonthly,
          annualLumpSum,
          annualLumpSumMonth,
          rolloverFreedPayment,
        },
        todayIso
      ),
    [state, extraMonthly, annualLumpSum, annualLumpSumMonth, rolloverFreedPayment, todayIso]
  );

  const palette = getChartPalette(theme === 'dark');

  if (accounts.length < 2) {
    return (
      <section className="surface-card-warm animate-tab-enter rounded-2xl p-6 sm:p-8 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
          <Layers className="h-6 w-6" />
        </span>
        <h2 className="mt-4 text-base font-bold text-stone-900 dark:text-slate-100">
          เครื่องมือจัดลำดับการโปะหลายบัญชี (Avalanche vs Snowball)
        </h2>
        <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-stone-500 dark:text-slate-400">
          ตอนนี้คุณมีเฉพาะบัญชีสินเชื่อคอนโดหลักเพียง 1 บัญชี หากเพิ่มบัญชีเงินกู้ตกแต่งเพิ่มเติม หรือเงินกู้ซื้อประกัน (MRTA) เครื่องมือนี้จะช่วยคำนวณเปรียบเทียบทันทีว่าควรโปะบัญชีไหนก่อนจึงจะประหยัดดอกเบี้ยและปลดหนี้ได้เร็วที่สุด
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => onAddSubLoan('decoration')}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/85 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <Paintbrush className="h-3.5 w-3.5" />
            + เพิ่มบัญชีตกแต่งเพิ่ม
          </button>
          <button
            type="button"
            onClick={() => onAddSubLoan('insurance')}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/85 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            + เพิ่มบัญชีประกัน MRTA
          </button>
        </div>
      </section>
    );
  }

  const strategies: MultiAccountStrategyResult[] = [
    result.avalanche,
    result.snowball,
    result.mainFirst,
  ];
  const winner =
    result.recommended === 'avalanche'
      ? result.avalanche
      : result.recommended === 'snowball'
        ? result.snowball
        : result.mainFirst;
  const maxInterestAmongStrategies = Math.max(
    result.avalanche.totalInterest,
    result.snowball.totalInterest,
    result.mainFirst.totalInterest
  );
  const spreadVsWorst = Math.max(0, Math.round(maxInterestAmongStrategies - winner.totalInterest));
  const chartMaxMonth =
    result.chartSeries[result.chartSeries.length - 1]?.monthIndex ?? 1;

  return (
    <div key="sim-optimizer" className="animate-tab-enter space-y-6">
      {/* Controls Card */}
      <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                จัดลำดับการโปะหลายบัญชี ({accounts.length} บัญชีพร้อมกัน)
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                เปรียบเทียบแผน Avalanche vs Snowball vs โปะคอนโดหลัก เพื่อดูว่าควรโปะบัญชีไหนก่อน
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setExtraMonthlyText('0');
              setAnnualLumpSumText('0');
              setAnnualLumpSumMonth(12);
              setRolloverFreedPayment(true);
            }}
            className="btn-interactive inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            รีเซ็ตงบโปะ
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {/* Monthly Extra Budget */}
          <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="opt-extra-monthly"
                className="text-xs font-semibold text-stone-700 dark:text-slate-200"
              >
                งบโปะเพิ่มรวมต่อเดือน (บาท/เดือน)
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-stone-400">฿</span>
                <input
                  id="opt-extra-monthly"
                  type="number"
                  min={0}
                  max={200_000}
                  step={500}
                  value={extraMonthlyText}
                  onChange={(e) => setExtraMonthlyText(e.target.value)}
                  onBlur={() => setExtraMonthlyText(String(extraMonthly))}
                  className="input-smooth w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <input
              aria-label="เลื่อนปรับงบโปะเพิ่มต่อเดือน"
              type="range"
              min={0}
              max={50_000}
              step={500}
              value={Math.min(extraMonthly, 50_000)}
              onChange={(e) => setExtraMonthlyText(e.target.value)}
              className="mt-3.5 h-2 w-full cursor-pointer accent-[#3f7660]"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[0, 2_000, 5_000, 10_000, 20_000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setExtraMonthlyText(String(v))}
                  className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    extraMonthly === v
                      ? 'bg-[#3f7660] text-white shadow-xs dark:bg-emerald-700'
                      : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {v === 0 ? '฿0 (ดูเฉพาะ Rollover)' : `+฿${formatThb(v)}`}
                </button>
              ))}
            </div>
          </div>

          {/* Annual Lump Sum Budget */}
          <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="opt-annual-lump"
                className="text-xs font-semibold text-stone-700 dark:text-slate-200"
              >
                งบโปะก้อนใหญ่รายปี (เช่น โบนัส)
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs text-stone-400">฿</span>
                <input
                  id="opt-annual-lump"
                  type="number"
                  min={0}
                  max={2_000_000}
                  step={5_000}
                  value={annualLumpSumText}
                  onChange={(e) => setAnnualLumpSumText(e.target.value)}
                  onBlur={() => setAnnualLumpSumText(String(annualLumpSum))}
                  className="input-smooth w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <input
              aria-label="เลื่อนปรับงบโปะก้อนใหญ่รายปี"
              type="range"
              min={0}
              max={500_000}
              step={5_000}
              value={Math.min(annualLumpSum, 500_000)}
              onChange={(e) => setAnnualLumpSumText(e.target.value)}
              className="mt-3.5 h-2 w-full cursor-pointer accent-sky-700"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[0, 30_000, 50_000, 100_000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAnnualLumpSumText(String(v))}
                    className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                      annualLumpSum === v
                        ? 'bg-sky-700 text-white shadow-xs dark:bg-sky-600'
                        : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {v === 0 ? 'ไม่มี' : `฿${formatThbCompact(v)}`}
                  </button>
                ))}
              </div>
              <select
                aria-label="เดือนที่โปะก้อนใหญ่"
                value={annualLumpSumMonth}
                onChange={(e) => setAnnualLumpSumMonth(Number(e.target.value))}
                className="input-smooth rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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

        {/* Debt Rollover Toggle */}
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/45 p-3.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/25">
          <input
            type="checkbox"
            id="opt-rollover-toggle"
            checked={rolloverFreedPayment}
            onChange={(e) => setRolloverFreedPayment(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-[#3f7660]"
          />
          <span>
            <span className="inline-flex items-center gap-1.5 font-bold text-stone-900 dark:text-slate-100">
              <Repeat className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
              นำค่างวดบัญชีที่ปิดหมดแล้วมาทบโปะบัญชีที่เหลือต่อ (Debt Rollover)
            </span>
            <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-slate-400">
              เมื่อบัญชีตกแต่งหรือประกัน MRTA ผ่อนหมดแล้ว ระบบจะนำค่างวดรายเดือนที่เคยจ่ายในบัญชีนั้นมาทบโปะบัญชีที่เหลืออัตโนมัติ (รายจ่ายต่อเดือนเท่าเดิม แต่หมดหนี้เร็วขึ้นมาก)
            </span>
          </span>
        </label>
      </section>

      {winner.isAmortizationWarning && (
        <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            มีอย่างน้อยหนึ่งบัญชีที่ยังไม่สามารถปิดหมดภายใน 60 ปี ลองเพิ่มงบโปะหรือปรับค่างวดขั้นต่ำในหน้าตั้งค่า
          </span>
        </div>
      )}

      {/* Recommendation Banner */}
      <div className="animate-fade-in flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50/90 to-teal-50/50 p-4 text-xs text-emerald-950 shadow-2xs dark:border-emerald-800/60 dark:from-emerald-950/40 dark:to-teal-950/25 dark:text-emerald-100">
        <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#3f7660] dark:text-emerald-400" />
        <div>
          <div className="font-bold">
            กลยุทธ์ที่คุ้มที่สุด: {STRATEGY_META[result.recommended].title}
          </div>
          <p className="mt-1 leading-relaxed text-emerald-800/90 dark:text-emerald-200/90">
            ประหยัดดอกเบี้ยรวมกว่าแผนปัจจุบัน{' '}
            <strong>฿{formatThb(winner.interestSavedVsCurrent)}</strong> และหมดหนี้ครบทุกบัญชีเร็วขึ้น{' '}
            <strong>{formatMonthsToThaiDuration(winner.monthsSavedVsCurrent)}</strong> (ครบทั้งหมด{' '}
            {formatThaiDate(winner.payoffDate)})
            {spreadVsWorst > 0 && (
              <>
                {' '}
                · ประหยัดดอกเบี้ยกว่าอีกแผนถึง{' '}
                <strong>฿{formatThb(spreadVsWorst)}</strong>
              </>
            )}
          </p>
        </div>
      </div>

      {/* 3 Strategy Comparison Cards */}
      <section className="grid gap-4 lg:grid-cols-3">
        {strategies.map((strat, idx) => {
          const meta = STRATEGY_META[strat.strategy];
          const Icon = meta.icon;
          const isBest = result.recommended === strat.strategy;
          return (
            <article
              key={strat.strategy}
              style={{ '--stagger-index': idx } as React.CSSProperties}
              className={`surface-card-warm hover-lift stagger-item flex flex-col justify-between rounded-2xl p-5 ${
                isBest ? meta.accentRing : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${meta.iconBg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                        {meta.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-stone-500 dark:text-slate-400">
                        {meta.subtitle}
                      </p>
                    </div>
                  </div>
                  {isBest && (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                      คุ้มที่สุด
                    </span>
                  )}
                </div>

                <div className="mt-4 space-y-2 text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">ดอกเบี้ยรวมทุกบัญชี</span>
                    <AnimatedNumber
                      value={strat.totalInterest}
                      prefix="฿"
                      duration={260}
                      className="font-bold text-stone-900 dark:text-slate-50"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">ประหยัดดอกเบี้ย</span>
                    <span className="font-bold text-[#3f7660] dark:text-emerald-400">
                      +฿{formatThb(strat.interestSavedVsCurrent)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">ย่นเวลาปลดหนี้</span>
                    <span className="font-semibold text-stone-800 dark:text-slate-200">
                      {formatMonthsToThaiDuration(strat.monthsSavedVsCurrent)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-stone-100 pt-2 dark:border-slate-800">
                    <span className="text-stone-500 dark:text-slate-400">หมดหนี้ครบทุกบัญชี</span>
                    <span className="font-semibold text-stone-900 dark:text-slate-100">
                      {formatThaiDate(strat.payoffDate)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payoff Order Timeline */}
              <div className="mt-4 rounded-xl border border-stone-200/70 bg-stone-50/75 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  <Sparkles className="h-3 w-3 text-[#3f7660] dark:text-emerald-400" />
                  ลำดับการปิดบัญชี
                </div>
                <ol className="mt-2 space-y-1.5 text-[11px] tabular-nums">
                  {strat.payoffOrder.map((item, stepIdx) => {
                    const accMeta = LOAN_ACCOUNT_META[item.category];
                    return (
                      <li
                        key={item.accountId}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-stone-200/80 text-[10px] font-bold text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                            {stepIdx + 1}
                          </span>
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: accMeta.dotColor }}
                          />
                          <span className="truncate font-medium text-stone-800 dark:text-slate-200">
                            {item.accountName}
                          </span>
                        </span>
                        <span className="shrink-0 text-stone-500 dark:text-slate-400">
                          {formatThaiMonthYear(item.payoffDate)}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </article>
          );
        })}
      </section>

      {/* Multi-Curve Comparison Chart */}
      <Reveal delay={40}>
        <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
          <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
            เส้นทางลดหนี้รวมทุกบัญชี: แผนปัจจุบัน vs Avalanche vs Snowball vs โปะคอนโดหลัก
          </h3>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-stone-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
              แผนปัจจุบัน (ดอกรวม ฿{formatThb(result.currentTotalInterest)})
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
              <span className="h-0.5 w-4 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
              Avalanche
            </span>
            <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
              <span className="h-0.5 w-4 rounded-full bg-sky-600 dark:bg-sky-400" />
              Snowball
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
              <span className="h-0.5 w-4 rounded-full bg-amber-600 dark:bg-amber-400" />
              โปะคอนโดหลักก่อน
            </span>
          </div>

          <div className="mt-4 h-[270px] w-full">
            {isMounted ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={result.chartSeries}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="optAvalancheGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={palette.actualFill} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={palette.actualFill} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={palette.grid} />
                  <XAxis
                    type="number"
                    dataKey="monthIndex"
                    domain={[0, Math.max(1, chartMaxMonth)]}
                    tickFormatter={(m: number) =>
                      m === 0 ? 'เริ่ม' : `ปี ${Math.round((m / 12) * 10) / 10}`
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
                  <Tooltip content={<OptimizerChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="currentBalance"
                    stroke={palette.normalStroke}
                    strokeWidth={1.75}
                    strokeDasharray="5 5"
                    fill="none"
                    isAnimationActive={!reducedMotion}
                    animationDuration={260}
                  />
                  <Area
                    type="monotone"
                    dataKey="mainFirstBalance"
                    stroke="#d97706"
                    strokeWidth={1.85}
                    fill="none"
                    isAnimationActive={!reducedMotion}
                    animationDuration={260}
                  />
                  <Area
                    type="monotone"
                    dataKey="snowballBalance"
                    stroke={palette.simStroke}
                    strokeWidth={2}
                    fill="none"
                    isAnimationActive={!reducedMotion}
                    animationDuration={260}
                  />
                  <Area
                    type="monotone"
                    dataKey="avalancheBalance"
                    stroke={palette.actualStroke}
                    strokeWidth={2.5}
                    fill="url(#optAvalancheGrad)"
                    isAnimationActive={!reducedMotion}
                    animationDuration={280}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="skeleton-shimmer h-full w-full rounded-xl" />
            )}
          </div>
        </section>
      </Reveal>
    </div>
  );
}
