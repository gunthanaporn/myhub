'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  History,
  Layers,
  PiggyBank,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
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
  formatThaiMonthYear,
  THAI_FULL_MONTHS,
} from '@/lib/condoloan/dates';
import {
  simulateExtraPayments,
  simulateRefinanceComparison,
  toAccountLoanState,
} from '@/lib/condoloan/engine';
import type {
  ApplyLoanCycleInput,
  CondoLoanState,
  FinancialProfile,
  LoanAccountDescriptor,
  LoanCycleEvent,
  PortfolioProjectionSummary,
  SimulationChartPoint,
  SubLoanCategory,
} from '@/lib/condoloan/types';
import {
  AiPayoffAdvisorView,
  type SimulatorPlanPreset,
} from './AiPayoffAdvisorView';
import {
  ApplyLoanCycleModal,
  type ApplyLoanCycleDraft,
} from './ApplyLoanCycleModal';
import {
  formatPercent,
  formatThb,
  formatThbCompact,
  getChartPalette,
  LOAN_ACCOUNT_META,
} from './formatters';
import { MultiAccountOptimizerView } from './MultiAccountOptimizerView';

interface SimulatorTabProps {
  state: CondoLoanState;
  accounts: LoanAccountDescriptor[];
  selectedAccountId: 'all' | string;
  onSelectAccount?: (accountId: 'all' | string) => void;
  highestRateAccount?: PortfolioProjectionSummary['highestRateAccount'];
  todayIso: string;
  onAddSubLoan: (category: SubLoanCategory) => void;
  onApplyLoanCycle: (input: ApplyLoanCycleInput) => void;
  onDeleteLoanCycleEvent: (eventId: string) => void;
  onSaveFinancialProfile: (profile: FinancialProfile) => void | Promise<void>;
}

type SimMode = 'extra' | 'optimizer' | 'refinance' | 'ai_advisor';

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
        {pt.monthIndex === 0
          ? 'เริ่มต้นสัญญา'
          : `งวดที่ ${pt.monthIndex} (${formatThaiMonthYear(pt.date)})`}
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

export function SimulatorTab({
  state,
  accounts,
  selectedAccountId,
  onSelectAccount,
  highestRateAccount,
  todayIso,
  onAddSubLoan,
  onApplyLoanCycle,
  onDeleteLoanCycleEvent,
  onSaveFinancialProfile,
}: SimulatorTabProps) {
  const [simMode, setSimMode] = useState<SimMode>('extra');
  const [applyDraft, setApplyDraft] = useState<ApplyLoanCycleDraft | null>(null);
  const [appliedPreset, setAppliedPreset] = useState<
    (SimulatorPlanPreset & { version: number }) | null
  >(null);
  const [localAccountId, setLocalAccountId] = useState<string>(() =>
    selectedAccountId !== 'all' ? selectedAccountId : accounts[0]?.id ?? 'main'
  );

  const effectiveAccountId = useMemo(() => {
    if (selectedAccountId !== 'all' && accounts.some((a) => a.id === selectedAccountId)) {
      return selectedAccountId;
    }
    if (accounts.some((a) => a.id === localAccountId)) {
      return localAccountId;
    }
    return accounts[0]?.id ?? 'main';
  }, [selectedAccountId, localAccountId, accounts]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === effectiveAccountId) ?? accounts[0],
    [accounts, effectiveAccountId]
  );

  const activeState = useMemo(
    () => toAccountLoanState(state, activeAccount.id) ?? state,
    [state, activeAccount.id]
  );

  const handlePickAccount = (accId: string) => {
    setLocalAccountId(accId);
    if (selectedAccountId !== 'all' && onSelectAccount) {
      onSelectAccount(accId);
    }
  };

  const handleApplyPlanToSimulator = (preset: SimulatorPlanPreset) => {
    setAppliedPreset((prev) => ({
      ...preset,
      version: (prev?.version ?? 0) + 1,
    }));
    setSimMode(preset.preferMultiAccount && accounts.length > 1 ? 'optimizer' : 'extra');
  };

  return (
    <div className="space-y-5">
      {/* 4-Mode Switcher */}
      <div className="surface-card-warm no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl p-1 text-xs font-semibold sm:inline-flex">
        <button
          type="button"
          id="sim-mode-extra"
          onClick={() => setSimMode('extra')}
          className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 ${
            simMode === 'extra'
              ? 'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-xs dark:from-emerald-700 dark:to-teal-600'
              : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          จำลองการโปะเพิ่ม
        </button>
        <button
          type="button"
          id="sim-mode-ai-advisor"
          onClick={() => setSimMode('ai_advisor')}
          className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 ${
            simMode === 'ai_advisor'
              ? 'bg-gradient-to-r from-[#3f7660] to-teal-600 text-white shadow-xs dark:from-emerald-700 dark:to-teal-600'
              : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          AI วางแผนโปะ
        </button>
        <button
          type="button"
          id="sim-mode-optimizer"
          onClick={() => setSimMode('optimizer')}
          className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 ${
            simMode === 'optimizer'
              ? 'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-xs dark:from-emerald-700 dark:to-teal-600'
              : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          จัดลำดับโปะหลายบัญชี
          {accounts.length > 1 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                simMode === 'optimizer'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
              }`}
            >
              {accounts.length} บัญชี
            </span>
          )}
        </button>
        <button
          type="button"
          id="sim-mode-refinance"
          onClick={() => setSimMode('refinance')}
          className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 ${
            simMode === 'refinance'
              ? 'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-xs dark:from-emerald-700 dark:to-teal-600'
              : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          เทียบ Refinance vs Retention
        </button>
      </div>

      {simMode === 'ai_advisor' ? (
        <AiPayoffAdvisorView
          state={state}
          accounts={accounts}
          todayIso={todayIso}
          onSaveFinancialProfile={onSaveFinancialProfile}
          onApplyPlanToSimulator={handleApplyPlanToSimulator}
        />
      ) : simMode === 'optimizer' ? (
        <MultiAccountOptimizerView
          key={`opt-${appliedPreset?.version ?? 0}`}
          state={state}
          accounts={accounts}
          todayIso={todayIso}
          onAddSubLoan={onAddSubLoan}
          initialPreset={appliedPreset}
        />
      ) : (
        <>
          {accounts.length > 1 && (
            <section className="surface-card-warm rounded-2xl p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-xs font-bold text-stone-900 dark:text-slate-100">
                    เลือกบัญชีเงินกู้ที่ต้องการจำลอง
                  </div>
                  {highestRateAccount && highestRateAccount.category !== 'main' && (
                    <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                      เคล็ดลับประหยัดดอกเบี้ย:{' '}
                      <strong>{highestRateAccount.accountName}</strong> มีดอกเบี้ยสูงสุด (
                      {formatPercent(highestRateAccount.currentAnnualRate)}/ปี)
                      ลองเทียบในแท็บ &ldquo;จัดลำดับโปะหลายบัญชี&rdquo; ได้เลย
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((acc) => {
                    const meta = LOAN_ACCOUNT_META[acc.category];
                    const active = acc.id === activeAccount.id;
                    const isHighest =
                      highestRateAccount?.accountId === acc.id && accounts.length > 1;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => handlePickAccount(acc.id)}
                        className={`btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          active
                            ? meta.pillActiveClass
                            : 'border border-stone-200 bg-stone-50/80 text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: active ? '#ffffff' : meta.dotColor }}
                        />
                        {acc.name}
                        {isHighest && acc.category !== 'main' && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            เรตสูงสุด
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          <SimulatorTabContent
            key={`${activeAccount.id}-${appliedPreset?.version ?? 0}`}
            simMode={simMode}
            activeAccount={activeAccount}
            state={activeState}
            loanEvents={state.loanEvents ?? []}
            todayIso={todayIso}
            initialPreset={appliedPreset}
            onOpenApplyModal={setApplyDraft}
            onDeleteLoanCycleEvent={onDeleteLoanCycleEvent}
          />
        </>
      )}

      <ApplyLoanCycleModal
        draft={applyDraft}
        accounts={accounts}
        onClose={() => setApplyDraft(null)}
        onConfirm={onApplyLoanCycle}
      />
    </div>
  );
}

function SimulatorTabContent({
  simMode,
  activeAccount,
  state,
  loanEvents,
  todayIso,
  initialPreset = null,
  onOpenApplyModal,
  onDeleteLoanCycleEvent,
}: {
  simMode: 'extra' | 'refinance';
  activeAccount: LoanAccountDescriptor;
  state: CondoLoanState;
  loanEvents: LoanCycleEvent[];
  todayIso: string;
  initialPreset?: {
    extraMonthly: number;
    annualLumpSum: number;
    annualLumpSumMonth: number;
  } | null;
  onOpenApplyModal: (draft: ApplyLoanCycleDraft) => void;
  onDeleteLoanCycleEvent: (eventId: string) => void;
}) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);

  // Extra payment inputs (string-backed so clearing digits doesn't jump to 0)
  const [extraMonthlyText, setExtraMonthlyText] = useState(() =>
    String(initialPreset?.extraMonthly ?? 5000)
  );
  const [annualLumpSumText, setAnnualLumpSumText] = useState(() =>
    String(initialPreset?.annualLumpSum ?? 50000)
  );
  const [annualLumpSumMonth, setAnnualLumpSumMonth] = useState(
    () => initialPreset?.annualLumpSumMonth ?? 12
  );

  // Refinance vs Retention inputs
  const defaultMilestone = Math.max(
    1,
    Math.round(state.config.refinanceMilestoneMonths || 36)
  );
  const defaultPostRate =
    state.config.rateSchedule[state.config.rateSchedule.length - 1]?.annualRate ?? 5.0;
  const [refiAtMonthText, setRefiAtMonthText] = useState(String(defaultMilestone));
  const [retentionRateText, setRetentionRateText] = useState('3.35');
  const [retentionFeeText, setRetentionFeeText] = useState('0');
  const [refiRateText, setRefiRateText] = useState('2.85');
  const [refiFeeText, setRefiFeeText] = useState('25000');
  const [postRateText, setPostRateText] = useState(String(defaultPostRate));

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const extraMonthly = Math.max(0, Math.min(200_000, Number(extraMonthlyText) || 0));
  const annualLumpSum = Math.max(0, Math.min(2_000_000, Number(annualLumpSumText) || 0));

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

  const refiComparison = useMemo(
    () =>
      simulateRefinanceComparison(
        state,
        {
          atMonth: Math.max(1, Math.min(600, Math.round(Number(refiAtMonthText) || defaultMilestone))),
          retentionPromoRate: Math.max(0, Math.min(30, Number(retentionRateText) || 0)),
          retentionPromoMonths: 36,
          retentionPostRate: Math.max(0, Math.min(30, Number(postRateText) || defaultPostRate)),
          retentionFee: Math.max(0, Number(retentionFeeText) || 0),
          refinancePromoRate: Math.max(0, Math.min(30, Number(refiRateText) || 0)),
          refinancePromoMonths: 36,
          refinancePostRate: Math.max(0, Math.min(30, Number(postRateText) || defaultPostRate)),
          refinanceFee: Math.max(0, Number(refiFeeText) || 0),
          compareHorizonMonths: 36,
        },
        todayIso
      ),
    [
      state,
      todayIso,
      refiAtMonthText,
      defaultMilestone,
      retentionRateText,
      retentionFeeText,
      refiRateText,
      refiFeeText,
      postRateText,
      defaultPostRate,
    ]
  );

  const palette = getChartPalette(theme === 'dark');
  const milestoneLabel = formatMilestoneLabel(sim.milestoneMonths);
  const simMaxMonth = sim.chartSeries[sim.chartSeries.length - 1]?.monthIndex ?? 1;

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
      {simMode === 'extra' ? (
        <div key="sim-extra" className="animate-tab-enter space-y-6">
          {/* Interactive Sliders Card */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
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
                    ลองปรับยอดโปะรายเดือนหรือโปะก้อนใหญ่รายปี เพื่อดูเวลา ดอกเบี้ย และเงินต้น ณ ครบ {milestoneLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setExtraMonthlyText('0');
                  setAnnualLumpSumText('0');
                  setAnnualLumpSumMonth(12);
                }}
                className="btn-interactive inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ล้างค่าจำลอง
              </button>
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              {/* Monthly Extra Payment Control */}
              <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 sm:p-5 transition-colors hover:border-emerald-300/70 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-emerald-700/60">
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
                      value={extraMonthlyText}
                      onChange={(e) => setExtraMonthlyText(e.target.value)}
                      onBlur={() => setExtraMonthlyText(String(extraMonthly))}
                      className="input-smooth w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                  onChange={(e) => setExtraMonthlyText(e.target.value)}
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
                      onClick={() => setExtraMonthlyText(String(v))}
                      className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                        extraMonthly === v
                          ? 'bg-[#3f7660] text-white shadow-xs dark:bg-emerald-700'
                          : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {v === 0 ? 'ไม่โปะเพิ่ม' : `+฿${formatThb(v)}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Annual Lump-Sum Control */}
              <div className="rounded-2xl border border-stone-200/70 bg-stone-50/70 p-4 sm:p-5 transition-colors hover:border-sky-300/70 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-sky-700/60">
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
                      value={annualLumpSumText}
                      onChange={(e) => setAnnualLumpSumText(e.target.value)}
                      onBlur={() => setAnnualLumpSumText(String(annualLumpSum))}
                      className="input-smooth w-28 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-right text-sm font-bold tabular-nums text-stone-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                  onChange={(e) => setAnnualLumpSumText(e.target.value)}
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
            </div>
          </section>

          {sim.isAmortizationWarning && (
            <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                แม้จะเพิ่มยอดโปะตามค่าจำลองนี้ เงินต้นก็ยังไม่หมดภายใน 60 ปี ลองเพิ่มยอดโปะรายเดือนหรือปรับค่างวดขั้นต่ำในหน้าตั้งค่า
              </span>
            </div>
          )}

          {/* Instant Impact KPI Cards (4 cards including Milestone Balance) */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <article
              style={{ '--stagger-index': 0 } as React.CSSProperties}
              className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  ย่นเวลาผ่อนได้เพิ่ม
                </span>
                <Clock className="h-4.5 w-4.5 text-sky-700 dark:text-sky-400" />
              </div>
              <div className="mt-3 text-xl font-bold tabular-nums text-sky-800 dark:text-sky-300">
                {formatMonthsToThaiDuration(sim.monthsSavedVsCurrent)}
              </div>
              <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
                ลดลง {sim.monthsSavedVsCurrent} งวด · เร็วกว่าแผนปกติ{' '}
                <strong className="text-stone-700 dark:text-slate-200">
                  {formatMonthsToThaiDuration(sim.monthsSavedVsBaseline)}
                </strong>
              </p>
            </article>

            <article
              style={{ '--stagger-index': 1 } as React.CSSProperties}
              className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  ประหยัดดอกเบี้ยเพิ่มอีก
                </span>
                <PiggyBank className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
              </div>
              <div className="mt-3 text-xl font-bold text-[#3f7660] dark:text-emerald-400">
                <AnimatedNumber value={sim.interestSavedVsCurrent} prefix="฿" duration={280} />
              </div>
              <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
                รวมประหยัดจากแผนปกติ{' '}
                <strong className="text-stone-700 dark:text-slate-200">
                  ฿{formatThb(sim.interestSavedVsBaseline)}
                </strong>
              </p>
            </article>

            <article
              style={{ '--stagger-index': 2 } as React.CSSProperties}
              className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  เงินต้น ณ ครบ {milestoneLabel}
                </span>
                <Target className="h-4.5 w-4.5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="mt-3 text-xl font-bold text-stone-900 dark:text-slate-100">
                <AnimatedNumber value={sim.simulatedBalanceAtMilestone} prefix="฿" duration={280} />
              </div>
              <p className="mt-1.5 text-xs text-stone-500 tabular-nums dark:text-slate-400">
                ลดลงจากแผนปัจจุบัน{' '}
                <strong className="text-[#3f7660] dark:text-emerald-400">
                  ฿
                  {formatThb(
                    Math.max(
                      0,
                      sim.currentBalanceAtMilestone - sim.simulatedBalanceAtMilestone
                    )
                  )}
                </strong>
              </p>
            </article>

            <article
              style={{ '--stagger-index': 3 } as React.CSSProperties}
              className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
                  วันที่คาดว่าจะผ่อนหมดใหม่
                </span>
                <CalendarCheck2 className="h-4.5 w-4.5 text-stone-500 dark:text-slate-400" />
              </div>
              <div className="mt-3 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
                {formatThaiDate(sim.simulatedPayoffDate)}
              </div>
              <p className="mt-1.5 text-xs text-stone-500 dark:text-slate-400">
                แผนปัจจุบันคาดหมด {formatThaiDate(sim.currentPayoffDate)}
              </p>
            </article>
          </section>

          {/* Visual Comparison Charts */}
          <Reveal delay={40}>
            <div className="grid gap-6 lg:grid-cols-3">
              {/* 3-Curve Payoff Comparison (True Linear XAxis) */}
              <section className="surface-card-warm rounded-2xl p-5 sm:p-6 lg:col-span-2">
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
                            <stop offset="5%" stopColor={palette.simFill} stopOpacity={0.25} />
                            <stop offset="95%" stopColor={palette.simFill} stopOpacity={0.01} />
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
                          domain={[0, Math.max(1, simMaxMonth)]}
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
                        <Tooltip content={<SimBalanceTooltip />} />
                        {sim.milestoneMonths <= simMaxMonth && (
                          <ReferenceLine
                            x={sim.milestoneMonths}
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
                          stroke={palette.normalStroke}
                          strokeWidth={1.75}
                          strokeDasharray="5 5"
                          fill="none"
                          isAnimationActive={!reducedMotion}
                          animationDuration={260}
                          animationEasing="ease-out"
                        />
                        <Area
                          type="monotone"
                          dataKey="currentBalance"
                          stroke={palette.actualStroke}
                          strokeWidth={2}
                          fill="none"
                          isAnimationActive={!reducedMotion}
                          animationDuration={260}
                          animationEasing="ease-out"
                        />
                        <Area
                          type="monotone"
                          dataKey="simulatedBalance"
                          stroke={palette.simStroke}
                          strokeWidth={2.5}
                          fill="url(#simGrad)"
                          isAnimationActive={!reducedMotion}
                          animationDuration={280}
                          animationEasing="ease-out"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="skeleton-shimmer h-full w-full rounded-xl" />
                  )}
                </div>
              </section>

              {/* Total Interest Comparison Bar Chart */}
              <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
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
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke={palette.grid}
                        />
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
                        <Bar
                          dataKey="interest"
                          radius={[8, 8, 0, 0]}
                          isAnimationActive={!reducedMotion}
                          animationDuration={300}
                          animationEasing="ease-out"
                        >
                          {interestComparisonData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="skeleton-shimmer h-full w-full rounded-xl" />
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
          </Reveal>
        </div>
      ) : (
        /* Refinance vs Retention Comparator */
        <div key="sim-refi" className="animate-tab-enter space-y-6">
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
                <RefreshCw className="h-4.5 w-4.5" />
              </span>
              <div>
                <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                  เปรียบเทียบความคุ้มค่า: Refinance vs Retention
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  คำนวณต้นทุนดอกเบี้ย + ค่าจดจำนอง/ค่าประเมิน ในช่วง 3 ปีถัดไป พร้อมหาจุดคุ้มทุน
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label
                  htmlFor="refi-at-month"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  เริ่มดำเนินการหลังจบงวดที่
                </label>
                <input
                  id="refi-at-month"
                  type="number"
                  min={1}
                  max={600}
                  value={refiAtMonthText}
                  onChange={(e) => setRefiAtMonthText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="mt-1 text-[11px] text-stone-400">
                  ยอดเงินต้นคาดการณ์: ฿{formatThb(refiComparison.balanceAtRefinance)} ({formatThaiDate(refiComparison.refinanceDate)})
                </p>
              </div>

              <div>
                <label
                  htmlFor="refi-retention-rate"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  ดอกเบี้ย Retention ธนาคารเดิม (% ต่อปี · 3 ปี)
                </label>
                <input
                  id="refi-retention-rate"
                  type="number"
                  step="0.05"
                  min={0}
                  max={30}
                  value={retentionRateText}
                  onChange={(e) => setRetentionRateText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="refi-retention-fee"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  ค่าธรรมเนียม Retention (บาท)
                </label>
                <input
                  id="refi-retention-fee"
                  type="number"
                  step="500"
                  min={0}
                  value={retentionFeeText}
                  onChange={(e) => setRetentionFeeText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="refi-new-rate"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  ดอกเบี้ย Refinance ธนาคารใหม่ (% ต่อปี · 3 ปี)
                </label>
                <input
                  id="refi-new-rate"
                  type="number"
                  step="0.05"
                  min={0}
                  max={30}
                  value={refiRateText}
                  onChange={(e) => setRefiRateText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="refi-fee"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  ค่าใช้จ่าย Refinance รวม (จดจำนอง/ประเมิน/อากร)
                </label>
                <input
                  id="refi-fee"
                  type="number"
                  step="1000"
                  min={0}
                  value={refiFeeText}
                  onChange={(e) => setRefiFeeText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    setRefiFeeText(
                      String(Math.round(refiComparison.balanceAtRefinance * 0.01 + 5000))
                    )
                  }
                  className="mt-1 text-[11px] font-medium text-sky-700 underline hover:text-sky-900 dark:text-sky-400"
                >
                  ประมาณการอัตโนมัติ (1% จดจำนอง + ฿5,000 ประเมิน)
                </button>
              </div>

              <div>
                <label
                  htmlFor="refi-post-rate"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  อัตราดอกเบี้ยลอยตัวหลังหมดโปรใหม่ (% ต่อปี)
                </label>
                <input
                  id="refi-post-rate"
                  type="number"
                  step="0.05"
                  min={0}
                  max={30}
                  value={postRateText}
                  onChange={(e) => setPostRateText(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>
          </section>

          {/* Recommendation Banner */}
          <div className="animate-fade-in flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50/90 to-teal-50/50 p-4 text-xs text-emerald-950 shadow-2xs dark:border-emerald-800/60 dark:from-emerald-950/40 dark:to-teal-950/25 dark:text-emerald-100">
            <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#3f7660] dark:text-emerald-400" />
            <div>
              <div className="font-bold">
                ทางเลือกที่คุ้มที่สุดในช่วง 3 ปีหลังครบกำหนด:{' '}
                {refiComparison.recommended === 'refinance'
                  ? 'Refinance ย้ายธนาคาร'
                  : refiComparison.recommended === 'retention'
                    ? 'Retention ขอลดดอกเบี้ยธนาคารเดิม'
                    : 'คงสัญญาเดิม (Stay)'}
              </div>
              <p className="mt-1 leading-relaxed text-emerald-800/90 dark:text-emerald-200/90">
                {refiComparison.recommended === 'refinance' ? (
                  <>
                    ประหยัดสุทธิกว่าอยู่ต่อเรตเดิม{' '}
                    <strong>฿{formatThb(refiComparison.refinance.horizonNetSavingVsStay)}</strong>{' '}
                    และคุ้มกว่า Retention อยู่{' '}
                    <strong>
                      ฿
                      {formatThb(
                        Math.max(
                          0,
                          refiComparison.retention.horizonNetCost -
                            refiComparison.refinance.horizonNetCost
                        )
                      )}
                    </strong>
                    {refiComparison.refinance.breakEvenMonths !== null &&
                      ` (คุ้มค่าธรรมเนียมคืนทุนภายใน ${refiComparison.refinance.breakEvenMonths} เดือน)`}
                  </>
                ) : refiComparison.recommended === 'retention' ? (
                  <>
                    ประหยัดสุทธิกว่าอยู่ต่อเรตเดิม{' '}
                    <strong>฿{formatThb(refiComparison.retention.horizonNetSavingVsStay)}</strong>{' '}
                    และคุ้มกว่า Refinance อยู่{' '}
                    <strong>
                      ฿
                      {formatThb(
                        Math.max(
                          0,
                          refiComparison.refinance.horizonNetCost -
                            refiComparison.retention.horizonNetCost
                        )
                      )}
                    </strong>{' '}
                    เพราะไม่ต้องเสียค่าจดจำนอง/ค่าประเมินก้อนใหญ่
                  </>
                ) : (
                  'อัตราดอกเบี้ยเดิมของคุณต่ำกว่าข้อเสนอใหม่ที่กรอกไว้แล้ว'
                )}
              </p>
            </div>
          </div>

          {/* 3 Option Cards */}
          <section className="grid gap-4 lg:grid-cols-3">
            {(
              [
                {
                  id: 'stay',
                  title: 'อยู่ต่อเรตเดิม (ไม่ดำเนินการ)',
                  subtitle: 'ปล่อยลอยตัวตามตารางสัญญาเดิม',
                  metrics: refiComparison.stay,
                  accent: '',
                },
                {
                  id: 'retention',
                  title: 'Retention (ธนาคารเดิม)',
                  subtitle: `ดอกเบี้ย ${retentionRateText}% นาน 3 ปี · ไม่ต้องจดจำนองใหม่`,
                  metrics: refiComparison.retention,
                  accent:
                    refiComparison.recommended === 'retention'
                      ? 'ring-2 ring-emerald-500/45 border-emerald-400/90 dark:border-emerald-600'
                      : '',
                },
                {
                  id: 'refinance',
                  title: 'Refinance (ย้ายธนาคาร)',
                  subtitle: `ดอกเบี้ย ${refiRateText}% นาน 3 ปี · รวมค่าดำเนินการ`,
                  metrics: refiComparison.refinance,
                  accent:
                    refiComparison.recommended === 'refinance'
                      ? 'ring-2 ring-sky-500/45 border-sky-400/90 dark:border-sky-600'
                      : '',
                },
              ] as const
            ).map((opt, idx) => {
              const isBest = refiComparison.recommended === opt.id;
              return (
                <article
                  key={opt.id}
                  style={{ '--stagger-index': idx } as React.CSSProperties}
                  className={`surface-card-warm hover-lift stagger-item rounded-2xl p-5 ${opt.accent}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                        {opt.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                        {opt.subtitle}
                      </p>
                    </div>
                    {isBest && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                        คุ้มที่สุด
                      </span>
                    )}
                  </div>

                  <div className="mt-4 space-y-2.5 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">ดอกเบี้ยช่วง 3 ปี</span>
                      <span className="font-semibold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(opt.metrics.horizonInterest)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">ค่าใช้จ่ายดำเนินการ</span>
                      <span className="font-semibold text-stone-700 dark:text-slate-300">
                        ฿{formatThb(opt.metrics.upfrontFee)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-stone-100 pt-2 dark:border-slate-800">
                      <span className="font-semibold text-stone-700 dark:text-slate-200">
                        ต้นทุนรวม 3 ปี
                      </span>
                      <AnimatedNumber
                        value={opt.metrics.horizonNetCost}
                        prefix="฿"
                        duration={260}
                        className="text-sm font-bold text-stone-900 dark:text-slate-50"
                      />
                    </div>
                    {opt.id !== 'stay' && (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500 dark:text-slate-400">
                            ประหยัดสุทธิ (3 ปี)
                          </span>
                          <span
                            className={`font-bold ${
                              opt.metrics.horizonNetSavingVsStay >= 0
                                ? 'text-[#3f7660] dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {opt.metrics.horizonNetSavingVsStay >= 0 ? '+' : ''}฿
                            {formatThb(opt.metrics.horizonNetSavingVsStay)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-stone-500 dark:text-slate-400">จุดคุ้มทุนค่าธรรมเนียม</span>
                          <span className="font-semibold text-stone-800 dark:text-slate-200">
                            {opt.metrics.breakEvenMonths === null
                              ? 'ไม่คุ้มทุน'
                              : opt.metrics.breakEvenMonths === 0
                                ? 'คุ้มทันที (ไม่มีค่าธรรมเนียม)'
                                : `${opt.metrics.breakEvenMonths} เดือน`}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-slate-400">
                      <span>คาดผ่อนหมด</span>
                      <span>{formatThaiDate(opt.metrics.payoffDate)}</span>
                    </div>
                  </div>

                  {opt.id !== 'stay' && (
                    <button
                      type="button"
                      id={`apply-${opt.id}-btn`}
                      onClick={() =>
                        onOpenApplyModal({
                          actionType: opt.id,
                          primaryAccountId: activeAccount.id,
                          atMonth: refiComparison.atMonth,
                          refinanceDate: refiComparison.refinanceDate,
                          balanceAtRefinance: refiComparison.balanceAtRefinance,
                          promoRate:
                            opt.id === 'retention'
                              ? Math.max(0, Math.min(30, Number(retentionRateText) || 0))
                              : Math.max(0, Math.min(30, Number(refiRateText) || 0)),
                          promoMonths: 36,
                          postRate: Math.max(
                            0,
                            Math.min(30, Number(postRateText) || defaultPostRate)
                          ),
                          upfrontFee:
                            opt.id === 'retention'
                              ? Math.max(0, Number(retentionFeeText) || 0)
                              : Math.max(0, Number(refiFeeText) || 0),
                        })
                      }
                      className={`btn-interactive mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                        opt.id === 'refinance'
                          ? 'bg-sky-700 text-white shadow-2xs hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500'
                          : 'bg-[#3f7660] text-white shadow-2xs hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {opt.id === 'retention'
                        ? 'บันทึกทำ Retention จริงตามแผนนี้'
                        : 'บันทึกทำ Refinance จริงตามแผนนี้'}
                    </button>
                  )}
                </article>
              );
            })}
          </section>

          {/* Loan Cycles History (Real Retention / Refinance records) */}
          {loanEvents.length > 0 && (
            <Reveal delay={40}>
              <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
                <div className="flex items-center gap-2">
                  <History className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                      ประวัติการทำ Retention / Refinance ({loanEvents.length} รายการ)
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400">
                      บันทึกทุกรอบการปรับอัตราดอกเบี้ยและย้ายธนาคารไว้ย้อนดูได้ตลอดสัญญา
                    </p>
                  </div>
                </div>

                <div className="mt-4 divide-y divide-stone-100 dark:divide-slate-800">
                  {loanEvents.map((ev) => {
                    const isRefi = ev.actionType === 'refinance';
                    const isConfirming = confirmDeleteEventId === ev.id;
                    return (
                      <div
                        key={ev.id}
                        className="flex flex-col gap-2 py-3.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                isRefi
                                  ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {isRefi ? 'Refinance' : 'Retention'}
                            </span>
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                              {ev.accountName}
                            </span>
                            {ev.bankName && (
                              <span className="text-xs font-semibold text-stone-900 dark:text-slate-100">
                                · {ev.bankName}
                              </span>
                            )}
                            {ev.mrtaRefundChecked && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                                <ShieldCheck className="h-3 w-3" />
                                เช็กเวนคืน MRTA แล้ว
                              </span>
                            )}
                          </div>
                          <div className="text-xs tabular-nums text-stone-600 dark:text-slate-300">
                            เริ่มงวดที่ {ev.effectiveFromMonth} ({formatThaiDate(ev.effectiveDate)}) · โปร{' '}
                            <strong>{formatPercent(ev.promoRate)}</strong> นาน {ev.promoMonths} งวด → หลังโปร{' '}
                            {formatPercent(ev.postRate)}
                            {ev.newScheduledPayment && (
                              <> · ค่างวดใหม่ ฿{formatThb(ev.newScheduledPayment)}/ด.</>
                            )}
                          </div>
                          <div className="text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                            ยอดเงินต้น ณ วันปรับสัญญา ฿{formatThb(ev.balanceAtEvent)}
                            {ev.upfrontFee > 0 && ` · ค่าดำเนินการ ฿${formatThb(ev.upfrontFee)}`}
                            {ev.note && ` · ${ev.note}`}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {isConfirming ? (
                            <div className="animate-fade-in flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteLoanCycleEvent(ev.id);
                                  setConfirmDeleteEventId(null);
                                }}
                                className="btn-interactive rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                              >
                                ยืนยันลบบันทึก
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEventId(null)}
                                className="btn-interactive rounded-lg border border-stone-200 px-2 py-1 text-[11px] text-stone-600 dark:border-slate-700 dark:text-slate-300"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEventId(ev.id)}
                              aria-label="ลบบันทึกประวัติรอบสัญญา"
                              title="ลบบันทึกประวัติ (ไม่ย้อนตารางดอกเบี้ย)"
                              className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </Reveal>
          )}
        </div>
      )}
    </div>
  );
}
