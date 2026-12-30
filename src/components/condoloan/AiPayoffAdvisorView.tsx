'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Layers,
  Loader2,
  Pencil,
  Percent,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  Zap,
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
  createDefaultFinancialProfile,
  estimateThaiMarginalTaxRate,
  evaluatePayoffAdvisor,
  THAI_TAX_BRACKETS,
} from '@/lib/condoloan/advisor';
import { evaluateHousingBenefit } from '@/lib/condoloan/benefit';
import {
  formatMonthsToThaiDuration,
  formatThaiDate,
  THAI_FULL_MONTHS,
} from '@/lib/condoloan/dates';
import { calculatePortfolioProjection } from '@/lib/condoloan/engine';
import type {
  AiAdvisorNarrative,
  BonusIncomeEntry,
  CondoLoanState,
  ExtraIncomeEntry,
  ExtraIncomeFrequency,
  FinancialProfile,
  LoanAccountDescriptor,
  PayoffAdvisorApiResponse,
  PayoffGoalPriority,
  PayoffPlanId,
  PayoffVsInvestChartPoint,
} from '@/lib/condoloan/types';
import {
  formatPercent,
  formatThb,
  formatThbCompact,
  getChartPalette,
} from './formatters';

export interface SimulatorPlanPreset {
  extraMonthly: number;
  annualLumpSum: number;
  annualLumpSumMonth: number;
  preferMultiAccount: boolean;
}

interface AiPayoffAdvisorViewProps {
  state: CondoLoanState;
  accounts: LoanAccountDescriptor[];
  todayIso: string;
  onSaveFinancialProfile: (profile: FinancialProfile) => void | Promise<void>;
  onApplyPlanToSimulator: (preset: SimulatorPlanPreset) => void;
}

const GOAL_OPTIONS: Array<{
  id: PayoffGoalPriority;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'balanced',
    label: 'สมดุล',
    desc: 'ลดดอกเบี้ยไว + เหลือสภาพคล่อง',
    icon: Target,
  },
  {
    id: 'fastest_payoff',
    label: 'ปิดหนี้เร็วสุด',
    desc: 'เร่งลดต้นเต็มเพดานปลอดภัย',
    icon: Zap,
  },
  {
    id: 'cashflow_first',
    label: 'เน้นเงินสดอุ่นใจ',
    desc: 'คงสภาพคล่องรายเดือนสูง',
    icon: ShieldCheck,
  },
  {
    id: 'wealth_max',
    label: 'ความมั่งคั่งสูงสุด',
    desc: 'เทียบโปะบ้าน vs ลงทุน',
    icon: TrendingUp,
  },
];

const FREQUENCY_LABEL: Record<ExtraIncomeFrequency, string> = {
  monthly: 'ทุกเดือน',
  annual: 'รายปี (ทุกปี)',
  one_time: 'ก้อนเดียวครั้งเดียว',
};

const PRIORITY_BADGE_CLASS: Record<'high' | 'medium' | 'low', string> = {
  high: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  medium: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  low: 'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300',
};

const PRIORITY_LABEL: Record<'high' | 'medium' | 'low', string> = {
  high: 'สำคัญมาก',
  medium: 'แนะนำ',
  low: 'เสริม',
};

function WealthTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: PayoffVsInvestChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {pt.yearOffset === 0 ? 'เริ่มต้นคำนวณ' : `ครบ ${pt.label} (ปี ${pt.year + 543})`}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-300">โปะหนี้ 100%</span>
          <span className="privacy-sensitive font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.payoff100NetWealth)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-700 dark:text-sky-300">ผสม 50 / 50</span>
          <span className="privacy-sensitive font-semibold text-sky-800 dark:text-sky-300">
            ฿{formatThb(pt.hybrid5050NetWealth)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-700 dark:text-amber-300">ลงทุน 100%</span>
          <span className="privacy-sensitive font-semibold text-amber-800 dark:text-amber-300">
            ฿{formatThb(pt.invest100NetWealth)}
          </span>
        </div>
      </div>
    </div>
  );
}

function makeProfileSignature(profile: FinancialProfile, state: CondoLoanState, question: string): string {
  return JSON.stringify({
    s: profile.monthlySalary,
    e: profile.monthlyFixedExpenses,
    ef: profile.currentEmergencyFund,
    em: profile.targetEmergencyMonths,
    dsr: profile.maxDsrPercent,
    b: profile.annualBonuses,
    o: profile.otherIncomes,
    t: profile.marginalTaxRatePercent,
    r: profile.expectedInvestmentReturnPercent,
    g: profile.goalPriority,
    bc: profile.maxBonusAllocationPercent,
    hb: profile.includeHousingBenefitInCashflow,
    q: question.trim(),
    upd: state.config.scheduledPayment,
    sub: state.subLoans?.length ?? 0,
  });
}

export function AiPayoffAdvisorView({
  state,
  accounts,
  todayIso,
  onSaveFinancialProfile,
  onApplyPlanToSimulator,
}: AiPayoffAdvisorViewProps) {
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const palette = getChartPalette(theme === 'dark');

  const savedProfile = state.financialProfile;
  const hasSavedIncome = Boolean(
    savedProfile &&
      (savedProfile.monthlySalary > 0 ||
        savedProfile.annualBonuses.some((b) => b.amount > 0) ||
        savedProfile.otherIncomes.some((o) => o.amount > 0))
  );

  const [profile, setProfile] = useState<FinancialProfile>(
    () => savedProfile ?? createDefaultFinancialProfile()
  );
  const [salaryText, setSalaryText] = useState(() =>
    savedProfile && savedProfile.monthlySalary > 0 ? String(savedProfile.monthlySalary) : ''
  );
  const [fixedExpText, setFixedExpText] = useState(() =>
    savedProfile && savedProfile.monthlyFixedExpenses > 0
      ? String(savedProfile.monthlyFixedExpenses)
      : ''
  );
  const [emergencyText, setEmergencyText] = useState(() =>
    savedProfile && savedProfile.currentEmergencyFund > 0
      ? String(savedProfile.currentEmergencyFund)
      : ''
  );
  const [expectedReturnText, setExpectedReturnText] = useState(() =>
    String(savedProfile?.expectedInvestmentReturnPercent ?? 6)
  );
  const [customQuestion, setCustomQuestion] = useState('');

  const [isDirty, setIsDirty] = useState(false);
  const [formOpen, setFormOpen] = useState(() => !hasSavedIncome);
  const [selectedPlanId, setSelectedPlanId] = useState<PayoffPlanId | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResponse, setAiResponse] = useState<{
    source: 'gemini_ai' | 'rule_based';
    model?: string;
    fallbackReason?: string;
    narrative: AiAdvisorNarrative;
    signature: string;
    generatedAt: string;
  } | null>(null);

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  const currentBenefitMonthly = useMemo(() => {
    const portfolio = calculatePortfolioProjection(state, todayIso);
    const benefit = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'all',
      todayIso,
    });
    return benefit.summary.enabled ? benefit.summary.currentMonthlyRate : 0;
  }, [state, todayIso]);

  const analysis = useMemo(
    () => evaluatePayoffAdvisor(state, profile, todayIso),
    [state, profile, todayIso]
  );

  const effectiveSelectedPlanId: PayoffPlanId = useMemo(() => {
    if (selectedPlanId && analysis.scenarios.some((s) => s.id === selectedPlanId)) {
      return selectedPlanId;
    }
    if (
      aiResponse?.narrative.recommendedPlanId &&
      analysis.scenarios.some((s) => s.id === aiResponse.narrative.recommendedPlanId)
    ) {
      return aiResponse.narrative.recommendedPlanId;
    }
    return analysis.recommendedPlanId;
  }, [selectedPlanId, aiResponse, analysis]);

  const selectedScenario = useMemo(
    () =>
      analysis.scenarios.find((s) => s.id === effectiveSelectedPlanId) ??
      analysis.scenarios[0],
    [analysis.scenarios, effectiveSelectedPlanId]
  );

  const recommendedScenario = useMemo(
    () =>
      analysis.scenarios.find(
        (s) => s.id === (aiResponse?.narrative.recommendedPlanId ?? analysis.recommendedPlanId)
      ) ?? analysis.scenarios[0],
    [analysis.scenarios, analysis.recommendedPlanId, aiResponse]
  );

  const currentSignature = useMemo(
    () => makeProfileSignature(profile, state, customQuestion),
    [profile, state, customQuestion]
  );
  const isAiStale = Boolean(aiResponse && aiResponse.signature !== currentSignature);

  const hasIncomeEntered =
    profile.monthlySalary > 0 ||
    profile.annualBonuses.some((b) => b.amount > 0) ||
    profile.otherIncomes.some((o) => o.amount > 0);

  const patchProfile = (patch: Partial<FinancialProfile>) => {
    setProfile((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
  };

  const handleAddBonus = () => {
    const nextIdx = profile.annualBonuses.length + 1;
    const entry: BonusIncomeEntry = {
      id: `bonus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: nextIdx === 1 ? 'โบนัสปลายปี' : `โบนัสรอบที่ ${nextIdx}`,
      amount: 0,
      month: nextIdx === 1 ? 12 : 6,
    };
    patchProfile({ annualBonuses: [...profile.annualBonuses, entry] });
  };

  const handleUpdateBonus = (id: string, patch: Partial<BonusIncomeEntry>) => {
    patchProfile({
      annualBonuses: profile.annualBonuses.map((b) =>
        b.id === id ? { ...b, ...patch } : b
      ),
    });
  };

  const handleRemoveBonus = (id: string) => {
    patchProfile({
      annualBonuses: profile.annualBonuses.filter((b) => b.id !== id),
    });
  };

  const handleAddIncome = () => {
    const entry: ExtraIncomeEntry = {
      id: `income-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'รายได้เสริม / OT / เงินปันผล',
      amount: 0,
      frequency: 'monthly',
      month: null,
    };
    patchProfile({ otherIncomes: [...profile.otherIncomes, entry] });
  };

  const handleUpdateIncome = (id: string, patch: Partial<ExtraIncomeEntry>) => {
    patchProfile({
      otherIncomes: profile.otherIncomes.map((inc) =>
        inc.id === id ? { ...inc, ...patch } : inc
      ),
    });
  };

  const handleRemoveIncome = (id: string) => {
    patchProfile({
      otherIncomes: profile.otherIncomes.filter((inc) => inc.id !== id),
    });
  };

  const handleAutoEstimateTax = () => {
    const est = estimateThaiMarginalTaxRate(
      analysis.cashflow.totalAnnualIncome,
      analysis.tax.currentYearProjectedDeductibleInterest
    );
    patchProfile({ marginalTaxRatePercent: est });
  };

  const handleSaveProfile = async () => {
    await onSaveFinancialProfile({
      ...profile,
      updatedAt: new Date().toISOString(),
    });
    setIsDirty(false);
  };

  const handleRunAiAnalysis = async () => {
    setAiError(null);
    if (isDirty) {
      await onSaveFinancialProfile({
        ...profile,
        updatedAt: new Date().toISOString(),
      });
      setIsDirty(false);
    }

    setIsAnalyzing(true);
    try {
      const res = await fetch('/api/condoloan/advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: { ...state, financialProfile: profile },
          financialProfile: profile,
          todayIso,
          customQuestion: customQuestion.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as PayoffAdvisorApiResponse | null;
      if (!res.ok || !data || !data.ok || !data.narrative) {
        setAiError(
          data?.error ?? 'ไม่สามารถวิเคราะห์แผนโปะได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
        );
        return;
      }

      setAiResponse({
        source: data.source ?? 'rule_based',
        model: data.model,
        fallbackReason: data.fallbackReason,
        narrative: data.narrative,
        signature: currentSignature,
        generatedAt: data.generatedAt ?? new Date().toISOString(),
      });
      setSelectedPlanId(data.narrative.recommendedPlanId);
      setFormOpen(false);
    } catch {
      setAiError('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const cmp = selectedScenario.investComparison;
  const maxRateAxis = Math.max(
    10,
    Math.ceil(
      Math.max(
        analysis.tax.effectiveAfterTaxRatePercent,
        cmp.breakEvenInvestmentReturnPercent,
        cmp.expectedInvestmentReturnPercent
      ) + 2
    )
  );

  const bonusMonthName =
    THAI_FULL_MONTHS[Math.max(0, Math.min(11, recommendedScenario.primaryBonusMonth - 1))];

  return (
    <div key="sim-ai-advisor" className="animate-tab-enter space-y-6">
      {/* 1. Financial Profile Input Card (Collapsible once saved) */}
      <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-50 to-teal-50 text-[#3f7660] ring-1 ring-emerald-200/70 dark:from-emerald-950/60 dark:to-teal-950/60 dark:text-emerald-300 dark:ring-emerald-800/60">
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                  AI วางแผนและวิเคราะห์การโปะหนี้
                </h2>
                {isDirty && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                    ยังไม่บันทึก
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                คำนวณจากฐานเงินเดือน โบนัส รายได้พิเศษ สิทธิลดหย่อนภาษี ฿100,000 และเทียบโปะบ้าน vs ลงทุน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasIncomeEntered && (
              <button
                type="button"
                id="advisor-toggle-form-btn"
                onClick={() => setFormOpen((open) => !open)}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {formOpen ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    ย่อฟอร์ม
                  </>
                ) : (
                  <>
                    <Pencil className="h-3.5 w-3.5" />
                    แก้ไขโปรไฟล์รายได้
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Compact Summary Strip when collapsed */}
        {!formOpen && hasIncomeEntered && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200/70 bg-stone-50/70 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-stone-600 dark:text-slate-300">
              <span>
                เงินเดือน:{' '}
                <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                  ฿{formatThb(profile.monthlySalary)}
                </strong>
              </span>
              {analysis.cashflow.annualBonusTotal > 0 && (
                <span>
                  โบนัส:{' '}
                  <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                    ฿{formatThb(analysis.cashflow.annualBonusTotal)}/ปี
                  </strong>
                </span>
              )}
              {analysis.cashflow.monthlyRecurringOtherIncome > 0 && (
                <span>
                  รายได้เพิ่ม:{' '}
                  <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                    +฿{formatThb(analysis.cashflow.monthlyRecurringOtherIncome)}/ด.
                  </strong>
                </span>
              )}
              <span>
                ฐานภาษี:{' '}
                <strong className="text-stone-900 dark:text-slate-100">
                  {profile.marginalTaxRatePercent}%
                </strong>
              </span>
              <span>
                ลงทุนคาดหวัง:{' '}
                <strong className="text-stone-900 dark:text-slate-100">
                  {formatPercent(profile.expectedInvestmentReturnPercent, 1)}/ปี
                </strong>
              </span>
            </div>

            <button
              type="button"
              id="advisor-analyze-compact-btn"
              onClick={() => void handleRunAiAnalysis()}
              disabled={isAnalyzing}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 disabled:opacity-60 dark:from-emerald-700 dark:to-teal-600"
            >
              {isAnalyzing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {isAnalyzing ? 'กำลังวิเคราะห์...' : aiResponse ? 'วิเคราะห์ใหม่ด้วย AI' : 'วิเคราะห์แผนโปะด้วย AI'}
            </button>
          </div>
        )}

        {/* Full Editable Profile Form */}
        {formOpen && (
          <div className="mt-5 space-y-5 border-t border-stone-100 pt-5 dark:border-slate-800">
            {/* Income & Liquidity */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="advisor-salary-input"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-200"
                >
                  เงินเดือนสุทธิต่อเดือน (บาท)
                </label>
                <input
                  id="advisor-salary-input"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder="เช่น 45000"
                  value={salaryText}
                  onChange={(e) => {
                    setSalaryText(e.target.value);
                    patchProfile({
                      monthlySalary: Math.max(0, Math.min(100_000_000, Number(e.target.value) || 0)),
                    });
                  }}
                  onBlur={() =>
                    setSalaryText(profile.monthlySalary > 0 ? String(profile.monthlySalary) : '')
                  }
                  className="input-smooth privacy-sensitive mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="advisor-fixed-exp-input"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-200"
                >
                  ค่าใช้จ่ายประจำอื่นๆ (ไม่รวมค่างวด)
                </label>
                <input
                  id="advisor-fixed-exp-input"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder="เช่น 18000"
                  value={fixedExpText}
                  onChange={(e) => {
                    setFixedExpText(e.target.value);
                    patchProfile({
                      monthlyFixedExpenses: Math.max(
                        0,
                        Math.min(100_000_000, Number(e.target.value) || 0)
                      ),
                    });
                  }}
                  onBlur={() =>
                    setFixedExpText(
                      profile.monthlyFixedExpenses > 0 ? String(profile.monthlyFixedExpenses) : ''
                    )
                  }
                  className="input-smooth privacy-sensitive mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="advisor-emergency-input"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-200"
                >
                  เงินสำรองฉุกเฉินที่มีอยู่ (บาท)
                </label>
                <input
                  id="advisor-emergency-input"
                  type="number"
                  min={0}
                  step={5000}
                  placeholder="เช่น 150000"
                  value={emergencyText}
                  onChange={(e) => {
                    setEmergencyText(e.target.value);
                    patchProfile({
                      currentEmergencyFund: Math.max(
                        0,
                        Math.min(1_000_000_000, Number(e.target.value) || 0)
                      ),
                    });
                  }}
                  onBlur={() =>
                    setEmergencyText(
                      profile.currentEmergencyFund > 0 ? String(profile.currentEmergencyFund) : ''
                    )
                  }
                  className="input-smooth privacy-sensitive mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            {/* BAAC Housing Benefit Toggle */}
            {currentBenefitMonthly > 0 && (
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-teal-200/80 bg-teal-50/55 px-4 py-2.5 text-xs dark:border-teal-800/60 dark:bg-teal-950/30">
                <span className="flex items-center gap-2 text-teal-900 dark:text-teal-200">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span>
                    นำสวัสดิการค่าเช่าซื้อบ้านปัจจุบัน (
                    <strong className="privacy-sensitive">
                      ฿{formatThb(currentBenefitMonthly)}/เดือน
                    </strong>
                    ) มาหักลดภาระค่างวดจริงในกระแสเงินสด
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={profile.includeHousingBenefitInCashflow}
                  onChange={(e) =>
                    patchProfile({ includeHousingBenefitInCashflow: e.target.checked })
                  }
                  className="h-4 w-4 rounded accent-teal-600"
                />
              </label>
            )}

            {/* Bonuses & Other Incomes */}
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Annual Bonuses */}
              <div className="rounded-2xl border border-stone-200/70 bg-stone-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Coins className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    <h3 className="text-xs font-bold text-stone-900 dark:text-slate-100">
                      โบนัสรายปี (เพิ่มได้หลายรอบ)
                    </h3>
                  </div>
                  <button
                    type="button"
                    id="advisor-add-bonus-btn"
                    onClick={handleAddBonus}
                    disabled={profile.annualBonuses.length >= 12}
                    className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-amber-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800/60 dark:bg-slate-900 dark:text-amber-300"
                  >
                    <Plus className="h-3 w-3" />
                    เพิ่มโบนัส
                  </button>
                </div>

                {profile.annualBonuses.length === 0 ? (
                  <p className="mt-3 text-[11px] text-stone-400 dark:text-slate-500">
                    ยังไม่มีรายการโบนัส กด &ldquo;+ เพิ่มโบนัส&rdquo; เพื่อวางแผนโปะก้อนใหญ่ (เช่น โบนัสกลางปี/ปลายปี)
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {profile.annualBonuses.map((bonus) => (
                      <div
                        key={bonus.id}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-white p-2 dark:border-slate-700/80 dark:bg-slate-900"
                      >
                        <input
                          type="text"
                          value={bonus.label}
                          onChange={(e) =>
                            handleUpdateBonus(bonus.id, { label: e.target.value })
                          }
                          placeholder="ชื่อโบนัส"
                          className="input-smooth min-w-[110px] flex-1 rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-xs text-stone-800 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        />
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={bonus.amount === 0 ? '' : String(bonus.amount)}
                          onChange={(e) =>
                            handleUpdateBonus(bonus.id, {
                              amount:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.min(100_000_000, Number(e.target.value) || 0)),
                            })
                          }
                          placeholder="บาท"
                          className="input-smooth privacy-sensitive w-24 rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-right text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <select
                          value={bonus.month}
                          onChange={(e) =>
                            handleUpdateBonus(bonus.id, { month: Number(e.target.value) })
                          }
                          className="input-smooth rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          {THAI_FULL_MONTHS.map((mName, idx) => (
                            <option key={mName} value={idx + 1}>
                              {mName}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveBonus(bonus.id)}
                          aria-label="ลบรายการโบนัส"
                          className="btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 border-t border-stone-200/70 pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[11px]">
                    <label
                      htmlFor="advisor-bonus-cap"
                      className="font-medium text-stone-600 dark:text-slate-300"
                    >
                      เพดานนำโบนัส/เงินก้อนมาโปะสูงสุด
                    </label>
                    <span className="font-bold tabular-nums text-amber-700 dark:text-amber-300">
                      {profile.maxBonusAllocationPercent}%
                    </span>
                  </div>
                  <input
                    id="advisor-bonus-cap"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={profile.maxBonusAllocationPercent}
                    onChange={(e) =>
                      patchProfile({ maxBonusAllocationPercent: Number(e.target.value) })
                    }
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-amber-600"
                  />
                </div>
              </div>

              {/* Other Incomes */}
              <div className="rounded-2xl border border-stone-200/70 bg-stone-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Wallet className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                    <h3 className="text-xs font-bold text-stone-900 dark:text-slate-100">
                      รายได้พิเศษ / รายได้อื่นๆ (OT, ปันผล, งานเสริม)
                    </h3>
                  </div>
                  <button
                    type="button"
                    id="advisor-add-income-btn"
                    onClick={handleAddIncome}
                    disabled={profile.otherIncomes.length >= 20}
                    className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-sky-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-800/60 dark:bg-slate-900 dark:text-sky-300"
                  >
                    <Plus className="h-3 w-3" />
                    เพิ่มรายได้
                  </button>
                </div>

                {profile.otherIncomes.length === 0 ? (
                  <p className="mt-3 text-[11px] text-stone-400 dark:text-slate-500">
                    รองรับทั้งรายได้พิเศษรายเดือน (เช่น OT/ค่าเช่า), รายปี (เช่น เงินปันผล) และเงินก้อนครั้งเดียว
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {profile.otherIncomes.map((inc) => (
                      <div
                        key={inc.id}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-white p-2 dark:border-slate-700/80 dark:bg-slate-900"
                      >
                        <input
                          type="text"
                          value={inc.label}
                          onChange={(e) =>
                            handleUpdateIncome(inc.id, { label: e.target.value })
                          }
                          placeholder="แหล่งรายได้"
                          className="input-smooth min-w-[100px] flex-1 rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-xs text-stone-800 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        />
                        <input
                          type="number"
                          min={0}
                          step={500}
                          value={inc.amount === 0 ? '' : String(inc.amount)}
                          onChange={(e) =>
                            handleUpdateIncome(inc.id, {
                              amount:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.min(100_000_000, Number(e.target.value) || 0)),
                            })
                          }
                          placeholder="บาท"
                          className="input-smooth privacy-sensitive w-24 rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-right text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <select
                          value={inc.frequency}
                          onChange={(e) => {
                            const freq = e.target.value as ExtraIncomeFrequency;
                            handleUpdateIncome(inc.id, {
                              frequency: freq,
                              month: freq === 'monthly' ? null : inc.month ?? 12,
                            });
                          }}
                          className="input-smooth rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          {(['monthly', 'annual', 'one_time'] as const).map((f) => (
                            <option key={f} value={f}>
                              {FREQUENCY_LABEL[f]}
                            </option>
                          ))}
                        </select>
                        {inc.frequency !== 'monthly' && (
                          <select
                            value={inc.month ?? 12}
                            onChange={(e) =>
                              handleUpdateIncome(inc.id, { month: Number(e.target.value) })
                            }
                            className="input-smooth rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            {THAI_FULL_MONTHS.map((mName, idx) => (
                              <option key={mName} value={idx + 1}>
                                {mName}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveIncome(inc.id)}
                          aria-label="ลบรายการรายได้พิเศษ"
                          className="btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Guardrails, Tax Bracket, Investment Return */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-stone-200/70 bg-stone-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div>
                  <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                    เป้าหมายเงินสำรองฉุกเฉิน (เท่าของค่าใช้จ่ายจำเป็น)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[3, 6, 9, 12].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => patchProfile({ targetEmergencyMonths: m })}
                        className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          profile.targetEmergencyMonths === m
                            ? 'bg-[#3f7660] text-white dark:bg-emerald-700'
                            : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {m} เดือน
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                    เพดานภาระผ่อนรวมยอดโปะ (Max DSR % ของรายได้เดือน)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[35, 40, 45, 50, 60].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => patchProfile({ maxDsrPercent: d })}
                        className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          profile.maxDsrPercent === d
                            ? 'bg-[#3f7660] text-white dark:bg-emerald-700'
                            : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        ไม่เกิน {d}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-stone-200/70 bg-stone-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                      ฐานภาษีเงินได้บุคคลธรรมดา (Marginal Tax Bracket)
                    </span>
                    <button
                      type="button"
                      id="advisor-auto-tax-btn"
                      onClick={handleAutoEstimateTax}
                      className="btn-interactive inline-flex items-center gap-1 text-[11px] font-semibold text-[#3f7660] underline hover:text-emerald-800 dark:text-emerald-400"
                    >
                      <Calculator className="h-3 w-3" />
                      ประเมินอัตโนมัติ ({analysis.cashflow.estimatedMarginalTaxRatePercent}%)
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {THAI_TAX_BRACKETS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => patchProfile({ marginalTaxRatePercent: rate })}
                        className={`btn-interactive rounded-lg px-2 py-1 text-[11px] font-semibold tabular-nums ${
                          profile.marginalTaxRatePercent === rate
                            ? 'bg-sky-700 text-white dark:bg-sky-600'
                            : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="advisor-return-input"
                      className="text-[11px] font-semibold text-stone-700 dark:text-slate-300"
                    >
                      ผลตอบแทนลงทุนที่คาดหวัง (% ต่อปี)
                    </label>
                    <input
                      id="advisor-return-input"
                      type="number"
                      min={0}
                      max={25}
                      step={0.5}
                      value={expectedReturnText}
                      onChange={(e) => {
                        setExpectedReturnText(e.target.value);
                        patchProfile({
                          expectedInvestmentReturnPercent: Math.max(
                            0,
                            Math.min(25, Number(e.target.value) || 0)
                          ),
                        });
                      }}
                      onBlur={() =>
                        setExpectedReturnText(String(profile.expectedInvestmentReturnPercent))
                      }
                      className="input-smooth w-20 rounded-lg border border-stone-200 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums text-stone-900 outline-none focus:border-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[3, 5, 6, 7, 9].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setExpectedReturnText(String(r));
                          patchProfile({ expectedInvestmentReturnPercent: r });
                        }}
                        className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                          profile.expectedInvestmentReturnPercent === r
                            ? 'bg-sky-700 text-white dark:bg-sky-600'
                            : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {r}%/ปี
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Goal Priority */}
            <div>
              <div className="text-xs font-semibold text-stone-700 dark:text-slate-300">
                เป้าหมายหลักในการวางแผนโปะ
              </div>
              <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {GOAL_OPTIONS.map((goal) => {
                  const Icon = goal.icon;
                  const active = profile.goalPriority === goal.id;
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      onClick={() => patchProfile({ goalPriority: goal.id })}
                      className={`btn-interactive flex items-start gap-2.5 rounded-xl border p-3 text-left ${
                        active
                          ? 'border-[#3f7660] bg-emerald-50/75 ring-1 ring-emerald-500/35 dark:border-emerald-600 dark:bg-emerald-950/40'
                          : 'border-stone-200/90 bg-white hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-[#3f7660] text-white dark:bg-emerald-700'
                            : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-stone-900 dark:text-slate-100">
                          {goal.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                          {goal.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Custom Question */}
            <div>
              <label
                htmlFor="advisor-custom-question"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ถาม AI เพิ่มเติม (ไม่บังคับ)
              </label>
              <input
                id="advisor-custom-question"
                type="text"
                maxLength={300}
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="เช่น ถ้าได้โบนัสปลายปี 100,000 บาท ควรแบ่งโปะกับซื้อ RMF เท่าไหร่ดี?"
                className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {/* Form Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-stone-400 dark:text-slate-500">
                โปรไฟล์รายได้ถูกบันทึกไว้ในบัญชี CondoLoan ของคุณ · ส่งให้ AI เฉพาะตัวเลขสรุป (ไม่ส่งชื่อคอนโดหรือเลขบัญชี)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  id="advisor-save-profile-btn"
                  onClick={() => void handleSaveProfile()}
                  className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isDirty ? 'บันทึกโปรไฟล์' : 'บันทึกแล้ว'}
                </button>
                <button
                  type="button"
                  id="advisor-analyze-btn"
                  onClick={() => void handleRunAiAnalysis()}
                  disabled={isAnalyzing}
                  className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:from-[#356452] hover:to-emerald-800 disabled:opacity-60 dark:from-emerald-700 dark:to-teal-600"
                >
                  {isAnalyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {isAnalyzing ? 'กำลังวิเคราะห์แผนโปะ...' : 'วิเคราะห์แผนโปะด้วย AI'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {aiError && (
        <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{aiError}</span>
        </div>
      )}

      {!analysis.isAlreadyPaidOff && hasIncomeEntered && analysis.cashflow.monthlyFreeCashflow <= 0 && (
        <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            กระแสเงินสดรายเดือนสุทธิไม่เหลือส่วนเกินหลังหักค่างวดและค่าใช้จ่ายประจำ แนะนำคงการจ่ายตามค่างวดปกติและใช้เฉพาะโบนัสหรือรายได้พิเศษมาโปะ
          </span>
        </div>
      )}

      {/* 2. Live Cashflow & Capacity KPI Row (4 cards) */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article
          style={{ '--stagger-index': 0 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              งบโปะรายเดือนที่ปลอดภัย
            </span>
            <Wallet className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
          </div>
          <div className="privacy-sensitive mt-3 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            <AnimatedNumber value={analysis.cashflow.safeMaxMonthlyExtra} prefix="฿" duration={260} />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            DSR ปัจจุบัน {analysis.cashflow.currentDsrPercent.toFixed(1)}% · เพดาน{' '}
            {profile.maxDsrPercent}%
          </p>
        </article>

        <article
          style={{ '--stagger-index': 1 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              โบนัส &amp; รายได้พิเศษต่อปี
            </span>
            <Coins className="h-4.5 w-4.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="privacy-sensitive mt-3 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            <AnimatedNumber
              value={
                analysis.cashflow.annualBonusTotal +
                analysis.cashflow.annualOtherLumpSumTotal +
                analysis.cashflow.oneTimeExtraIncomeTotal
              }
              prefix="฿"
              duration={260}
            />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            แบ่งโปะได้สูงสุด {profile.maxBonusAllocationPercent}% · เดือนหลัก {bonusMonthName}
          </p>
        </article>

        <article
          style={{ '--stagger-index': 2 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              ดอกเบี้ยสุทธิหลังภาษี
            </span>
            <Percent className="h-4.5 w-4.5 text-sky-700 dark:text-sky-400" />
          </div>
          <div className="mt-3 text-xl font-bold tabular-nums text-sky-800 dark:text-sky-300">
            {formatPercent(analysis.tax.effectiveAfterTaxRatePercent, 2)}/ปี
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            หน้าสัญญา {formatPercent(analysis.tax.weightedNominalRatePercent, 2)} · ฐานภาษี{' '}
            {analysis.tax.marginalTaxRatePercent}%
          </p>
        </article>

        <article
          style={{ '--stagger-index': 3 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              เงินสำรองฉุกเฉิน
            </span>
            <ShieldCheck
              className={`h-4.5 w-4.5 ${
                analysis.cashflow.emergencyFundGap > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
              {analysis.cashflow.emergencyFundMonthsCovered.toFixed(1)} เดือน
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                analysis.cashflow.emergencyFundGap > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              {analysis.cashflow.emergencyFundGap > 0 ? 'ควรเติมเพิ่ม' : 'พร้อมโปะ'}
            </span>
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            {analysis.cashflow.emergencyFundGap > 0 ? (
              <>
                ขาดอีก{' '}
                <span className="privacy-sensitive font-semibold text-amber-700 dark:text-amber-300">
                  ฿{formatThb(analysis.cashflow.emergencyFundGap)}
                </span>{' '}
                (เป้า {profile.targetEmergencyMonths} เดือน)
              </>
            ) : (
              <>ครบเป้าหมาย {profile.targetEmergencyMonths} เดือนแล้ว</>
            )}
          </p>
        </article>
      </section>

      {/* 3. AI Strategy Briefing Card */}
      <Reveal delay={20}>
        <section className="relative overflow-hidden rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 p-5 sm:p-6 shadow-xs dark:border-emerald-800/60 dark:from-emerald-950/40 dark:via-slate-900/90 dark:to-teal-950/30">
          {isAnalyzing ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                กำลังให้ AI วิเคราะห์โครงสร้างรายได้ ดอกเบี้ย และผลภาษีของคุณ...
              </div>
              <div className="skeleton-shimmer h-5 w-3/4 rounded-lg" />
              <div className="skeleton-shimmer h-4 w-full rounded-lg" />
              <div className="skeleton-shimmer h-4 w-5/6 rounded-lg" />
            </div>
          ) : aiResponse ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        aiResponse.source === 'gemini_ai'
                          ? 'bg-gradient-to-r from-[#3f7660] to-teal-600 text-white'
                          : 'bg-stone-200/80 text-stone-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      {aiResponse.source === 'gemini_ai'
                        ? `วิเคราะห์โดย Gemini AI${aiResponse.model ? ` (${aiResponse.model})` : ''}`
                        : 'คำแนะนำจากสูตรคำนวณอัตโนมัติ'}
                    </span>
                    {isAiStale && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        ข้อมูลเปลี่ยนแล้ว · กดวิเคราะห์ใหม่
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-slate-50">
                    {aiResponse.narrative.headline}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunAiAnalysis()}
                  className="btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#3f7660] hover:bg-emerald-50 dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  วิเคราะห์ใหม่
                </button>
              </div>

              {aiResponse.fallbackReason && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {aiResponse.fallbackReason}
                </div>
              )}

              <p className="text-xs leading-relaxed text-stone-700 dark:text-slate-200 sm:text-[13px]">
                {aiResponse.narrative.executiveSummary}
              </p>

              {/* Prioritized Action Steps */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {aiResponse.narrative.actionSteps.map((step, idx) => (
                  <div
                    key={`${step.title}-${idx}`}
                    className="rounded-xl border border-stone-200/80 bg-white/90 p-3.5 dark:border-slate-700/80 dark:bg-slate-900/80"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-stone-900 dark:text-slate-100">
                        {idx + 1}. {step.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${PRIORITY_BADGE_CLASS[step.priority]}`}
                      >
                        {PRIORITY_LABEL[step.priority]}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">
                      {step.detail}
                    </p>
                    <div className="mt-2 inline-flex rounded-md bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                      จังหวะ: {step.timing}
                    </div>
                  </div>
                ))}
              </div>

              {/* Verdict + Tax Tip */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 p-3.5 text-xs dark:border-sky-800/60 dark:bg-sky-950/35">
                  <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200">
                    <TrendingUp className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" />
                    สรุป: โปะหนี้ vs ลงทุน
                  </div>
                  <p className="mt-1.5 leading-relaxed text-sky-900/90 dark:text-sky-200/90">
                    {aiResponse.narrative.payoffVsInvestVerdict}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/35">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
                    <Calculator className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                    มุมมองลดหย่อนภาษี
                  </div>
                  <p className="mt-1.5 leading-relaxed text-emerald-900/90 dark:text-emerald-200/90">
                    {aiResponse.narrative.taxOptimizationTip}
                  </p>
                </div>
              </div>

              {aiResponse.narrative.multiAccountAdvice && (
                <div className="flex items-start gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/65 p-3 text-xs text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/35 dark:text-indigo-200">
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span>{aiResponse.narrative.multiAccountAdvice}</span>
                </div>
              )}

              {aiResponse.narrative.riskWarnings.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-amber-200/80 bg-amber-50/75 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
                  {aiResponse.narrative.riskWarnings.map((warn, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>{warn}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                  <Award className="h-3 w-3" />
                  ข้อเสนอแนะเบื้องต้นจากเครื่องคำนวณ
                </div>
                <h3 className="text-base font-bold text-stone-900 dark:text-slate-50">
                  {hasIncomeEntered ? (
                    <>
                      {recommendedScenario.title}: โปะเพิ่ม{' '}
                      <span className="privacy-sensitive">
                        ฿{formatThb(recommendedScenario.extraMonthly)}/เดือน
                      </span>
                      {recommendedScenario.annualBonusAllocated > 0 && (
                        <>
                          {' '}
                          + โบนัส{' '}
                          <span className="privacy-sensitive">
                            ฿{formatThb(recommendedScenario.annualBonusAllocated)}/ปี
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    'กรอกฐานเงินเดือนและโบนัสด้านบน เพื่อคำนวณแผนโปะที่คุ้มที่สุด'
                  )}
                </h3>
                <p className="text-xs leading-relaxed text-stone-600 dark:text-slate-300">
                  {hasIncomeEntered ? (
                    <>
                      ประหยัดดอกเบี้ยสุทธิหลังภาษีราว{' '}
                      <strong className="privacy-sensitive text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(recommendedScenario.netInterestSavedAfterTax)}
                      </strong>{' '}
                      · ย่นเวลา {formatMonthsToThaiDuration(recommendedScenario.monthsSavedVsCurrent)}{' '}
                      · จุดคุ้มทุนลงทุน{' '}
                      <strong>
                        {formatPercent(
                          recommendedScenario.investComparison.breakEvenInvestmentReturnPercent,
                          2
                        )}
                        /ปี
                      </strong>
                    </>
                  ) : (
                    'ระบบจะคำนวณเพดาน DSR เงินสำรองฉุกเฉิน ผลกระทบลดหย่อนภาษี 100,000 บาท และเปรียบเทียบโปะบ้าน vs ลงทุนให้อัตโนมัติ'
                  )}
                </p>
              </div>
              <button
                type="button"
                id="advisor-run-cta-btn"
                onClick={() => void handleRunAiAnalysis()}
                className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:from-[#356452] hover:to-emerald-800 dark:from-emerald-700 dark:to-teal-600"
              >
                <Sparkles className="h-3.5 w-3.5" />
                วิเคราะห์เชิงลึกด้วย Gemini AI
              </button>
            </div>
          )}
        </section>
      </Reveal>

      {/* 4. Scenario Comparison Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              เปรียบเทียบแผนการโปะที่เหมาะกับรายได้คุณ ({analysis.scenarios.length} แผน)
            </h3>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              คลิกเลือกแผนเพื่อดูกราฟเทียบ &ldquo;โปะหนี้ vs ลงทุน&rdquo; หรือส่งตัวเลขเข้าตัวจำลองหลักได้ทันที
            </p>
          </div>
        </div>

        <div
          className={`grid gap-4 sm:grid-cols-2 ${
            analysis.scenarios.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'
          }`}
        >
          {analysis.scenarios.map((sc, idx) => {
            const isSelected = sc.id === selectedScenario.id;
            const isRecommended =
              sc.id === (aiResponse?.narrative.recommendedPlanId ?? analysis.recommendedPlanId);
            return (
              <article
                key={sc.id}
                onClick={() => setSelectedPlanId(sc.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedPlanId(sc.id);
                  }
                }}
                style={{ '--stagger-index': idx } as React.CSSProperties}
                className={`surface-card-warm hover-lift stagger-item flex cursor-pointer flex-col justify-between rounded-2xl p-5 outline-none transition-all ${
                  isSelected
                    ? 'border-[#3f7660] ring-2 ring-emerald-500/35 dark:border-emerald-500'
                    : 'hover:border-stone-300 dark:hover:border-slate-600'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                      {sc.title}
                    </h4>
                    {isRecommended && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                        แนะนำ
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-stone-500 dark:text-slate-400">
                    {sc.tagline}
                  </p>

                  <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs tabular-nums dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">โปะรายเดือน</span>
                      <span className="privacy-sensitive font-bold text-stone-900 dark:text-slate-100">
                        +฿{formatThb(sc.extraMonthly)}/ด.
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">โปะโบนัส/รายปี</span>
                      <span className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                        ฿{formatThb(sc.annualBonusAllocated)}/ปี
                      </span>
                    </div>
                    {sc.oneTimeAllocated > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-stone-500 dark:text-slate-400">เงินก้อนครั้งเดียว</span>
                        <span className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                          ฿{formatThb(sc.oneTimeAllocated)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 border-t border-stone-100 pt-2 dark:border-slate-800">
                      <span className="text-stone-500 dark:text-slate-400">ประหยัดสุทธิหลังภาษี</span>
                      <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(sc.netInterestSavedAfterTax)}
                      </span>
                    </div>
                    {sc.taxShieldLost > 0 && (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-stone-400 dark:text-slate-500">
                          ก่อนภาษี / คืนภาษีลดลง
                        </span>
                        <span className="privacy-sensitive text-stone-500 dark:text-slate-400">
                          ฿{formatThbCompact(sc.grossInterestSavedVsCurrent)} / -฿
                          {formatThbCompact(sc.taxShieldLost)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">ย่นเวลาผ่อน</span>
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {formatMonthsToThaiDuration(sc.monthsSavedVsCurrent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-stone-500 dark:text-slate-400">DSR หลังโปะ</span>
                      <span
                        className={`font-semibold ${
                          sc.dsrAfterExtraPercent > profile.maxDsrPercent + 0.5
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-stone-700 dark:text-slate-300'
                        }`}
                      >
                        {sc.dsrAfterExtraPercent.toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-slate-400">
                      <span>คาดผ่อนหมด</span>
                      <span>{formatThaiDate(sc.payoffDate)}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isSelected
                          ? 'text-[#3f7660] dark:text-emerald-400'
                          : 'text-stone-400 dark:text-slate-500'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isSelected ? 'กำลังเทียบโปะ vs ลงทุน' : 'คลิกเพื่อดูกราฟแผนนี้'}
                    </span>
                  </div>
                  <button
                    type="button"
                    id={`advisor-apply-${sc.id}-btn`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onApplyPlanToSimulator({
                        extraMonthly: sc.extraMonthly,
                        annualLumpSum: Math.round(sc.annualBonusAllocated + sc.oneTimeAllocated),
                        annualLumpSumMonth: sc.primaryBonusMonth,
                        preferMultiAccount: accounts.length > 1,
                      });
                    }}
                    className="btn-interactive inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-[#3f7660] dark:bg-slate-800 dark:hover:bg-emerald-700"
                  >
                    ใช้แผนนี้ในตัวจำลอง
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 5. Payoff vs Invest & Tax Optimization Panel */}
      <Reveal delay={40}>
        <section className="surface-card-warm rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                <TrendingUp className="h-4.5 w-4.5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                  เทียบความคุ้มค่า: โปะหนี้ vs ลงทุน ({selectedScenario.title})
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  คิดบนงบประมาณรายเดือนเท่ากันตลอดช่วงเวลา {formatMonthsToThaiDuration(cmp.horizonMonths)} รวมผลคืนภาษีแล้ว
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center self-start rounded-full px-3 py-1 text-xs font-bold ${
                cmp.wealthWinner === 'invest_100'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : cmp.wealthWinner === 'hybrid_50_50'
                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              ผู้ชนะความมั่งคั่ง:{' '}
              {cmp.wealthWinner === 'invest_100'
                ? 'ลงทุน 100%'
                : cmp.wealthWinner === 'hybrid_50_50'
                  ? 'ผสม 50 / 50'
                  : 'โปะหนี้ 100%'}
            </span>
          </div>

          {/* Break-even Visual Scale Bar */}
          <div className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-stone-700 dark:text-slate-200">
                จุดคุ้มทุนผลตอบแทนลงทุน (Break-Even Return)
              </span>
              <span className="font-bold tabular-nums text-stone-900 dark:text-slate-100">
                ต้องได้ &gt; {formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}/ปี จึงชนะการโปะหนี้
              </span>
            </div>

            <div className="relative mt-4 h-3 w-full overflow-hidden rounded-full bg-gradient-to-r from-emerald-200 via-sky-200 to-amber-200 dark:from-emerald-900/80 dark:via-sky-900/80 dark:to-amber-900/80">
              {/* Break-even marker */}
              <div
                className="absolute top-0 bottom-0 w-1 bg-stone-900 dark:bg-white"
                style={{
                  left: `${Math.min(98, Math.max(2, (cmp.breakEvenInvestmentReturnPercent / maxRateAxis) * 100))}%`,
                }}
              />
              {/* Expected Return marker */}
              <div
                className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sky-600 shadow-sm dark:border-slate-900 dark:bg-sky-400"
                style={{
                  left: `${Math.min(98, Math.max(2, (cmp.expectedInvestmentReturnPercent / maxRateAxis) * 100))}%`,
                }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px] tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                ดอกเบี้ยสุทธิหลังภาษี: <strong>{formatPercent(analysis.tax.effectiveAfterTaxRatePercent, 2)}/ปี</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-slate-200">
                <span className="h-3 w-1 rounded-xs bg-stone-900 dark:bg-white" />
                จุดคุ้มทุน: <strong>{formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}/ปี</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-600 dark:bg-sky-400" />
                ลงทุนคาดหวัง: <strong>{formatPercent(cmp.expectedInvestmentReturnPercent, 1)}/ปี</strong>
              </span>
            </div>
          </div>

          {/* 3 Path Cards */}
          <div className="grid gap-4 md:grid-cols-3">
            {[cmp.payoff100, cmp.hybrid5050, cmp.invest100].map((path) => {
              const isWinner = cmp.wealthWinner === path.id;
              const accentClass =
                path.id === 'payoff_100'
                  ? 'text-[#3f7660] dark:text-emerald-400'
                  : path.id === 'hybrid_50_50'
                    ? 'text-sky-700 dark:text-sky-300'
                    : 'text-amber-700 dark:text-amber-300';
              return (
                <article
                  key={path.id}
                  className={`rounded-2xl border p-4 transition-colors ${
                    isWinner
                      ? 'border-emerald-400/90 bg-emerald-50/40 ring-1 ring-emerald-500/30 dark:border-emerald-600 dark:bg-emerald-950/25'
                      : 'border-stone-200/80 bg-white/70 dark:border-slate-800 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className={`text-xs font-bold ${accentClass}`}>{path.label}</h4>
                    {isWinner && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                        สูงสุด
                      </span>
                    )}
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">พอร์ตลงทุนปลายทาง</span>
                      <span className="privacy-sensitive font-semibold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(path.endingInvestmentPortfolio)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">ดอกเบี้ยอนาคตรวม</span>
                      <span className="privacy-sensitive font-semibold text-stone-700 dark:text-slate-300">
                        ฿{formatThb(path.totalFutureInterestPaid)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">คืนภาษีสะสม</span>
                      <span className="privacy-sensitive font-semibold text-emerald-700 dark:text-emerald-400">
                        +฿{formatThb(path.totalFutureTaxRefund)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-stone-200/70 pt-2 dark:border-slate-800">
                      <span className="font-semibold text-stone-700 dark:text-slate-200">
                        ความมั่งคั่งสุทธิ
                      </span>
                      <span className={`privacy-sensitive text-sm font-bold ${accentClass}`}>
                        ฿{formatThb(path.netWealthAtHorizon)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-slate-400">
                      <span>หมดหนี้</span>
                      <span>{formatThaiDate(path.payoffDate)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Wealth Trajectory Chart */}
          {cmp.chartSeries.length > 1 && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-slate-400">
                <span className="font-semibold text-stone-800 dark:text-slate-200">
                  เส้นทางความมั่งคั่งสุทธิ (พอร์ตลงทุน + คืนภาษี − หนี้คงเหลือ)
                </span>
                <div className="flex flex-wrap gap-3">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
                    โปะหนี้ 100%
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-sky-700 dark:bg-sky-400" />
                    ผสม 50/50
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                    ลงทุน 100%
                  </span>
                </div>
              </div>

              <div className="mt-3 h-[260px] w-full">
                {isMounted ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={cmp.chartSeries}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="advisorPayoffGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={palette.actualFill} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={palette.actualFill} stopOpacity={0.01} />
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
                        minTickGap={24}
                      />
                      <YAxis
                        tickFormatter={(v: number) => `฿${formatThbCompact(v)}`}
                        tick={{ fontSize: 11, fill: palette.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={76}
                      />
                      <Tooltip content={<WealthTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="invest100NetWealth"
                        stroke="#d97706"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                        fill="none"
                        isAnimationActive={!reducedMotion}
                        animationDuration={260}
                      />
                      <Area
                        type="monotone"
                        dataKey="hybrid5050NetWealth"
                        stroke={palette.simStroke}
                        strokeWidth={2}
                        fill="none"
                        isAnimationActive={!reducedMotion}
                        animationDuration={260}
                      />
                      <Area
                        type="monotone"
                        dataKey="payoff100NetWealth"
                        stroke={palette.actualStroke}
                        strokeWidth={2.5}
                        fill="url(#advisorPayoffGrad)"
                        isAnimationActive={!reducedMotion}
                        animationDuration={280}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="skeleton-shimmer h-full w-full rounded-xl" />
                )}
              </div>
            </div>
          )}

          {/* Compact Insights Footer */}
          <div className="grid gap-3 border-t border-stone-100 pt-4 text-xs dark:border-slate-800 md:grid-cols-3">
            <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
              <div className="font-bold text-stone-800 dark:text-slate-200">
                สิทธิลดหย่อนดอกเบี้ยบ้านปีนี้
              </div>
              <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                คาดใช้สิทธิ์{' '}
                <span className="privacy-sensitive font-semibold">
                  ฿{formatThb(analysis.tax.currentYearProjectedDeductibleInterest)}
                </span>{' '}
                / ฿{formatThb(analysis.tax.taxCapThb)} · คืนภาษี ~
                <span className="privacy-sensitive font-semibold text-[#3f7660] dark:text-emerald-400">
                  ฿{formatThb(analysis.tax.currentYearTaxRefund)}
                </span>
              </p>
            </div>

            {analysis.monthlyVsLumpEfficiency && (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  โปะทุกเดือน vs เก็บโปะก้อนปลายปี
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  ด้วยงบเท่ากัน{' '}
                  <span className="privacy-sensitive font-semibold">
                    ฿{formatThb(analysis.monthlyVsLumpEfficiency.annualizedBudget)}/ปี
                  </span>{' '}
                  โปะทุกเดือนประหยัดกว่า{' '}
                  <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(Math.max(0, analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb))}
                  </span>
                </p>
              </div>
            )}

            {analysis.multiAccountOrderAdvantage ? (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  จัดลำดับโปะ {analysis.accountsCount} บัญชี
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  กลยุทธ์{' '}
                  <strong>
                    {analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche'
                      ? 'Avalanche (ดอกสูงสุดก่อน)'
                      : 'โปะคอนโดหลักก่อน'}
                  </strong>{' '}
                  ประหยัดต่างกัน{' '}
                  <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(analysis.multiAccountOrderAdvantage.spreadThb)}
                  </span>
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  รอบ Refinance / Retention
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  ครบงวดที่ {analysis.refinanceMilestoneMonths} ·{' '}
                  {analysis.refinanceDaysRemaining > 0
                    ? `เหลืออีก ${analysis.refinanceDaysRemaining} วัน`
                    : 'ถึงกำหนดตรวจสอบข้อเสนอลดดอกเบี้ยแล้ว'}
                </p>
              </div>
            )}
          </div>
        </section>
      </Reveal>
    </div>
  );
}
