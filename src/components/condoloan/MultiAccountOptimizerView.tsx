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
import { useLanguage } from '@/components/LanguageProvider';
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
  getFullMonths,
} from '@/lib/condoloan/dates';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
import type { Locale } from '@/lib/i18n/types';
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
  getLoanAccountMeta,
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

type TrFn = (th: string, en: string, zh: string) => string;

interface OptimizerTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: MultiAccountChartPoint;
  }>;
  locale: Locale;
  tr: TrFn;
}

function OptimizerChartTooltip({ active, payload, locale, tr }: OptimizerTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {pt.monthIndex === 0
          ? tr('เริ่มต้นสัญญา', 'Loan Start', '贷款起始')
          : `${tr(`งวดที่ ${pt.monthIndex}`, `Installment #${pt.monthIndex}`, `第 ${pt.monthIndex} 期`)} (${formatThaiMonthYear(pt.date, locale)})`}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-slate-400">{tr('แผนปัจจุบัน', 'Current Plan', '当前计划')}</span>
          <span className="font-medium text-stone-700 dark:text-slate-200">
            ฿{formatThb(pt.currentBalance, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-300">{tr('Avalanche (ดอกสูงสุดก่อน)', 'Avalanche (Highest Rate First)', '雪崩法（高利率优先）')}</span>
          <span className="font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.avalancheBalance, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-700 dark:text-sky-300">{tr('Snowball (ยอดเล็กสุดก่อน)', 'Snowball (Smallest Balance First)', '滚雪球法（小余额优先）')}</span>
          <span className="font-semibold text-sky-800 dark:text-sky-300">
            ฿{formatThb(pt.snowballBalance, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-700 dark:text-amber-300">{tr('โปะคอนโดหลักก่อน', 'Main Loan First', '优先还主房贷')}</span>
          <span className="font-semibold text-amber-800 dark:text-amber-300">
            ฿{formatThb(pt.mainFirstBalance, 0, locale)}
          </span>
        </div>
      </div>
    </div>
  );
}

function getStrategyMeta(tr: TrFn): Record<
  PayoffStrategyId,
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accentRing: string;
    iconBg: string;
  }
> {
  return {
    avalanche: {
      title: tr('Avalanche · โปะดอกเบี้ยสูงสุดก่อน', 'Avalanche · Highest Rate First', '雪崩法 · 高利率优先'),
      subtitle: tr(
        'ทุ่มงบโปะไปบัญชีที่เรตดอกเบี้ยแพงที่สุดก่อน เพื่อตัดดอกเบี้ยรวมให้น้อยที่สุด',
        'Direct extra payments to the highest-rate loan first to minimize total interest paid.',
        '优先把额外预算投入利率最高的账户，最大限度减少总利息。'
      ),
      icon: Flame,
      accentRing: 'ring-2 ring-emerald-500/45 border-emerald-400/90 dark:border-emerald-600',
      iconBg: 'bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    snowball: {
      title: tr('Snowball · ปิดยอดหนี้เล็กสุดก่อน', 'Snowball · Smallest Balance First', '滚雪球法 · 小余额优先'),
      subtitle: tr(
        'เร่งปิดบัญชีที่ยอดคงเหลือน้อยสุดให้จบไว ปลดล็อกค่างวดรายเดือนและสร้างกำลังใจ',
        'Clear the smallest balance first to free up monthly cashflow and build momentum.',
        '先还清余额最小的账户，快速释放月度现金流并提升信心。'
      ),
      icon: Snowflake,
      accentRing: 'ring-2 ring-sky-500/45 border-sky-400/90 dark:border-sky-600',
      iconBg: 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
    },
    main_first: {
      title: tr('โปะสินเชื่อคอนโดหลักก่อน', 'Main Condo Loan First', '优先还主房贷'),
      subtitle: tr(
        'โฟกัสลดเงินต้นก้อนใหญ่ในบัญชีหลักก่อน แล้วจึงค่อยไปปิดบัญชีตกแต่ง / ประกัน',
        'Focus on reducing the largest main loan principal before tackling decoration or insurance loans.',
        '先集中压降主房贷本金，再逐步清偿装修或保险贷款。'
      ),
      icon: TrendingDown,
      accentRing: 'ring-2 ring-amber-500/45 border-amber-400/90 dark:border-amber-600',
      iconBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    },
  };
}

export function MultiAccountOptimizerView({
  state,
  accounts,
  todayIso,
  onAddSubLoan,
  initialPreset = null,
}: MultiAccountOptimizerViewProps) {
  const { locale, tr } = useLanguage();
  const { theme } = useTheme();
  const monthNames = useMemo(() => getFullMonths(locale), [locale]);
  const loanMeta = useMemo(() => getLoanAccountMeta(locale), [locale]);
  const strategyMeta = useMemo(() => getStrategyMeta(tr), [tr]);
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
        todayIso,
        locale
      ),
    [state, extraMonthly, annualLumpSum, annualLumpSumMonth, rolloverFreedPayment, todayIso, locale]
  );

  const palette = getChartPalette(theme === 'dark');

  if (accounts.length < 2) {
    return (
      <section className="surface-card-warm animate-tab-enter rounded-2xl p-6 sm:p-8 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
          <Layers className="h-6 w-6" />
        </span>
        <h2 className="mt-4 text-base font-bold text-stone-900 dark:text-slate-100">
          {tr('เครื่องมือจัดลำดับการโปะหลายบัญชี (Avalanche vs Snowball)', 'Multi-Account Payoff Optimizer (Avalanche vs Snowball)', '多账户还款排序优化（雪崩法 vs 滚雪球法）')}
        </h2>
        <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-stone-500 dark:text-slate-400">
          {tr('ตอนนี้คุณมีเฉพาะบัญชีสินเชื่อคอนโดหลักเพียง 1 บัญชี หากเพิ่มบัญชีเงินกู้ตกแต่งเพิ่มเติม หรือเงินกู้ซื้อประกัน (MRTA) เครื่องมือนี้จะช่วยคำนวณเปรียบเทียบทันทีว่าควรโปะบัญชีไหนก่อนจึงจะประหยัดดอกเบี้ยและปลดหนี้ได้เร็วที่สุด', 'You currently have only 1 main condo loan account. Add a decoration or MRTA insurance loan to compare which payoff order saves the most interest.', '目前您仅有 1 个主房贷账户。添加装修贷款或 MRTA 保险贷款后，可即时对比哪种还款顺序最省利息。')}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => onAddSubLoan('decoration')}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/85 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <Paintbrush className="h-3.5 w-3.5" />
            {tr('+ เพิ่มบัญชีตกแต่งเพิ่ม', '+ Add Decoration Loan', '+ 添加装修贷款')}
          </button>
          <button
            type="button"
            onClick={() => onAddSubLoan('insurance')}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/85 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {tr('+ เพิ่มบัญชีประกัน MRTA', '+ Add MRTA Loan', '+ 添加 MRTA 保险贷')}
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
                {tr(`จัดลำดับการโปะหลายบัญชี (${accounts.length} บัญชีพร้อมกัน)`, `Multi-Account Payoff Optimizer (${accounts.length} Accounts)`, `多账户还款排序优化（同时计算 ${accounts.length} 个账户）`)}
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                {tr('เปรียบเทียบแผน Avalanche vs Snowball vs โปะคอนโดหลัก เพื่อดูว่าควรโปะบัญชีไหนก่อน', 'Compare Avalanche vs Snowball vs Main Loan First to see the optimal payoff sequence.', '对比雪崩法、滚雪球法与优先还主房贷，找出最优还款顺序。')}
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
            {tr('รีเซ็ตงบโปะ', 'Reset Budget', '重置预算')}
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
                {tr('งบโปะเพิ่มรวมต่อเดือน (บาท/เดือน)', 'Total Extra Monthly Budget (THB/mo)', '每月额外还款总预算（泰铢/月）')}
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
              aria-label={tr('เลื่อนปรับงบโปะเพิ่มต่อเดือน', 'Adjust extra monthly budget', '调整每月额外还款预算')}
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
                  {v === 0 ? tr('฿0 (ดูเฉพาะ Rollover)', '฿0 (Rollover only)', '฿0（仅看结转）') : `+฿${formatThb(v, 0, locale)}`}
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
                {tr('งบโปะก้อนใหญ่รายปี (เช่น โบนัส)', 'Annual Lump-Sum Budget (e.g., Bonus)', '年度大额还款预算（如奖金）')}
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
              aria-label={tr('เลื่อนปรับงบโปะก้อนใหญ่รายปี', 'Adjust annual lump-sum budget', '调整年度大额还款预算')}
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
                    {v === 0 ? tr('ไม่มี', 'None', '无') : `฿${formatThbCompact(v, locale)}`}
                  </button>
                ))}
              </div>
              <select
                aria-label={tr('เดือนที่โปะก้อนใหญ่', 'Annual lump-sum month', '年度大额还款月份')}
                value={annualLumpSumMonth}
                onChange={(e) => setAnnualLumpSumMonth(Number(e.target.value))}
                className="input-smooth rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {monthNames.map((mName, idx) => (
                  <option key={idx} value={idx + 1}>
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
              {tr('นำค่างวดบัญชีที่ปิดหมดแล้วมาทบโปะบัญชีที่เหลือต่อ (Debt Rollover)', 'Roll over freed payments from paid-off loans (Debt Rollover)', '已结清账户月供自动滚入剩余账户（Debt Rollover）')}
            </span>
            <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-slate-400">
              {tr('เมื่อบัญชีตกแต่งหรือประกัน MRTA ผ่อนหมดแล้ว ระบบจะนำค่างวดรายเดือนที่เคยจ่ายในบัญชีนั้นมาทบโปะบัญชีที่เหลืออัตโนมัติ (รายจ่ายต่อเดือนเท่าเดิม แต่หมดหนี้เร็วขึ้นมาก)', 'Once a decoration or MRTA loan is paid off, its monthly payment automatically rolls into the remaining accounts—same total budget, faster payoff.', '装修贷或 MRTA 保险贷结清后，其月供将自动叠加至其余账户——月度支出不变，大幅加快还清速度。')}
            </span>
          </span>
        </label>
      </section>

      {winner.isAmortizationWarning && (
        <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            {tr('มีอย่างน้อยหนึ่งบัญชีที่ยังไม่สามารถปิดหมดภายใน 60 ปี ลองเพิ่มงบโปะหรือปรับค่างวดขั้นต่ำในหน้าตั้งค่า', 'At least one account will not be paid off within 60 years. Try increasing the extra budget or minimum monthly payment in Setup.', '至少有一个账户无法在 60 年内还清。请尝试增加额外预算或在设置中提高月供。')}
          </span>
        </div>
      )}

      {/* Recommendation Banner */}
      <div className="animate-fade-in flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50/90 to-teal-50/50 p-4 text-xs text-emerald-950 shadow-2xs dark:border-emerald-800/60 dark:from-emerald-950/40 dark:to-teal-950/25 dark:text-emerald-100">
        <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#3f7660] dark:text-emerald-400" />
        <div>
          <div className="font-bold">
            {tr('กลยุทธ์ที่คุ้มที่สุด:', 'Best Strategy:', '最优策略：')} {strategyMeta[result.recommended].title}
          </div>
          <p className="mt-1 leading-relaxed text-emerald-800/90 dark:text-emerald-200/90">
            {tr('ประหยัดดอกเบี้ยรวมกว่าแผนปัจจุบัน', 'Saves vs current plan:', '较当前计划节省利息：')}{' '}
            <strong>฿{formatThb(winner.interestSavedVsCurrent, 0, locale)}</strong>{' '}
            {tr('และหมดหนี้ครบทุกบัญชีเร็วขึ้น', 'and pays off all accounts sooner by', '，全部结清提前')}{' '}
            <strong>{formatMonthsToThaiDuration(winner.monthsSavedVsCurrent, locale)}</strong> ({tr('ครบทั้งหมด', 'debt-free', '预计结清')}{' '}
            {formatThaiDate(winner.payoffDate, locale)})
            {spreadVsWorst > 0 && (
              <>
                {' '}
                · {tr('ประหยัดดอกเบี้ยกว่าอีกแผนถึง', 'beats worst strategy by', '比最差方案多省')}{' '}
                <strong>฿{formatThb(spreadVsWorst, 0, locale)}</strong>
              </>
            )}
          </p>
        </div>
      </div>

      {/* 3 Strategy Comparison Cards */}
      <section className="grid gap-4 lg:grid-cols-3">
        {strategies.map((strat, idx) => {
          const meta = strategyMeta[strat.strategy];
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
                      {tr('คุ้มที่สุด', 'Best', '最优')}
                    </span>
                  )}
                </div>

                <div className="mt-4 space-y-2 text-xs tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">{tr('ดอกเบี้ยรวมทุกบัญชี', 'Total Interest (All)', '全部账户总利息')}</span>
                    <AnimatedNumber
                      value={strat.totalInterest}
                      prefix="฿"
                      duration={260}
                      className="font-bold text-stone-900 dark:text-slate-50"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">{tr('ประหยัดดอกเบี้ย', 'Interest Saved', '节省利息')}</span>
                    <span className="font-bold text-[#3f7660] dark:text-emerald-400">
                      +฿{formatThb(strat.interestSavedVsCurrent, 0, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500 dark:text-slate-400">{tr('ย่นเวลาปลดหนี้', 'Time Saved', '缩短时间')}</span>
                    <span className="font-semibold text-stone-800 dark:text-slate-200">
                      {formatMonthsToThaiDuration(strat.monthsSavedVsCurrent, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-stone-100 pt-2 dark:border-slate-800">
                    <span className="text-stone-500 dark:text-slate-400">{tr('หมดหนี้ครบทุกบัญชี', 'All Paid Off', '全部还清日期')}</span>
                    <span className="font-semibold text-stone-900 dark:text-slate-100">
                      {formatThaiDate(strat.payoffDate, locale)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payoff Order Timeline */}
              <div className="mt-4 rounded-xl border border-stone-200/70 bg-stone-50/75 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-600 dark:text-slate-300">
                  <Sparkles className="h-3 w-3 text-[#3f7660] dark:text-emerald-400" />
                  {tr('ลำดับการปิดบัญชี', 'Payoff Order', '结清顺序')}
                </div>
                <ol className="mt-2 space-y-1.5 text-[11px] tabular-nums">
                  {strat.payoffOrder.map((item, stepIdx) => {
                    const accMeta = loanMeta[item.category];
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
                            {localizeKnownDefaultLabel(item.accountName, locale)}
                          </span>
                        </span>
                        <span className="shrink-0 text-stone-500 dark:text-slate-400">
                          {formatThaiMonthYear(item.payoffDate, locale)}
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
            {tr('เส้นทางลดหนี้รวมทุกบัญชี: แผนปัจจุบัน vs Avalanche vs Snowball vs โปะคอนโดหลัก', 'Combined Debt Path: Current vs Avalanche vs Snowball vs Main First', '多账户总负债趋势：当前 vs 雪崩法 vs 滚雪球法 vs 优先主贷')}
          </h3>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-stone-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
              {tr('แผนปัจจุบัน', 'Current Plan', '当前计划')} ({tr('ดอกรวม', 'Total int.', '总利息')} ฿{formatThb(result.currentTotalInterest, 0, locale)})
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
              {tr('โปะคอนโดหลักก่อน', 'Main Loan First', '优先还主房贷')}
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
                      m === 0 ? tr('เริ่ม', 'Start', '起始') : tr(`ปี ${Math.round((m / 12) * 10) / 10}`, `Yr ${Math.round((m / 12) * 10) / 10}`, `第${Math.round((m / 12) * 10) / 10}年`)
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
                  <Tooltip content={<OptimizerChartTooltip locale={locale} tr={tr} />} />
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
