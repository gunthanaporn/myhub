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
import { useLanguage } from '@/components/LanguageProvider';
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
  formatDisplayYear,
  formatMonthsToThaiDuration,
  formatThaiDate,
  getFullMonths,
} from '@/lib/condoloan/dates';
import {
  getExtraIncomeFrequencyLabel,
  getGoalOptionLabels,
  getPriorityLabel,
} from '@/lib/i18n/messages/condoloan';
import type { Locale } from '@/lib/i18n/types';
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

type TrFn = (th: string, en: string, zh: string) => string;

const GOAL_IDS: Array<{
  id: PayoffGoalPriority;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'balanced', icon: Target },
  { id: 'fastest_payoff', icon: Zap },
  { id: 'cashflow_first', icon: ShieldCheck },
  { id: 'wealth_max', icon: TrendingUp },
];

const PRIORITY_BADGE_CLASS: Record<'high' | 'medium' | 'low', string> = {
  high: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  medium: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  low: 'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300',
};

function WealthTooltip({
  active,
  payload,
  locale,
  tr,
}: {
  active?: boolean;
  payload?: Array<{ payload?: PayoffVsInvestChartPoint }>;
  locale: Locale;
  tr: TrFn;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 dark:border-slate-700 dark:bg-slate-900/95">
      <div className="text-xs font-semibold text-stone-900 dark:text-slate-100">
        {pt.yearOffset === 0 ? tr('เริ่มต้นคำนวณ', 'Start', '起始') : tr(`ครบ ${pt.label} (ปี ${formatDisplayYear(pt.year, 'th')})`, `${pt.label} (${pt.year})`, `满 ${pt.label}（${pt.year}年）`)}
      </div>
      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-700 dark:text-emerald-300">{tr('โปะหนี้ 100%', '100% Payoff', '100% 提前还款')}</span>
          <span className="privacy-sensitive font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.payoff100NetWealth, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-700 dark:text-sky-300">{tr('ผสม 50 / 50', '50/50 Split', '50/50 平衡')}</span>
          <span className="privacy-sensitive font-semibold text-sky-800 dark:text-sky-300">
            ฿{formatThb(pt.hybrid5050NetWealth, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-700 dark:text-amber-300">{tr('ลงทุน 100%', '100% Invest', '100% 投资')}</span>
          <span className="privacy-sensitive font-semibold text-amber-800 dark:text-amber-300">
            ฿{formatThb(pt.invest100NetWealth, 0, locale)}
          </span>
        </div>
      </div>
    </div>
  );
}

function makeProfileSignature(
  profile: FinancialProfile,
  state: CondoLoanState,
  question: string,
  locale: Locale
): string {
  return JSON.stringify({
    l: locale,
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
  const { locale, tr } = useLanguage();
  const { theme } = useTheme();
  const monthNames = useMemo(() => getFullMonths(locale), [locale]);
  const goalLabels = useMemo(() => getGoalOptionLabels(locale), [locale]);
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
    const portfolio = calculatePortfolioProjection(state, todayIso, locale);
    const benefit = evaluateHousingBenefit({
      state,
      rows: portfolio.rows,
      summary: portfolio.summary,
      selectedAccountId: 'all',
      todayIso,
      locale,
    });
    return benefit.summary.enabled ? benefit.summary.currentMonthlyRate : 0;
  }, [state, todayIso, locale]);

  const analysis = useMemo(
    () => evaluatePayoffAdvisor(state, profile, todayIso, locale),
    [state, profile, todayIso, locale]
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
    () => makeProfileSignature(profile, state, customQuestion, locale),
    [profile, state, customQuestion, locale]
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
      label: nextIdx === 1 ? tr('โบนัสปลายปี', 'Year-end Bonus', '年终奖') : tr(`โบนัสรอบที่ ${nextIdx}`, `Bonus #${nextIdx}`, `第${nextIdx}笔奖金`),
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
      label: tr('รายได้เสริม / OT / เงินปันผล', 'Side Income / OT / Dividend', '副业 / 加班 / 分红'),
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
          locale,
        }),
      });
      const data = (await res.json().catch(() => null)) as PayoffAdvisorApiResponse | null;
      if (!res.ok || !data || !data.ok || !data.narrative) {
        setAiError(
          data?.error ?? tr('ไม่สามารถวิเคราะห์แผนโปะได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง', 'Unable to analyze your payoff plan right now. Please try again.', '暂时无法分析还款计划，请稍后重试。')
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
      setAiError(tr('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง', 'Connection error while contacting the server. Please try again.', '连接服务器出错，请稍后重试。'));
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
    monthNames[Math.max(0, Math.min(11, recommendedScenario.primaryBonusMonth - 1))];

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
                  {tr('AI วางแผนและวิเคราะห์การโปะหนี้', 'AI Payoff Advisor', 'AI 智能还款规划顾问')}
                </h2>
                {isDirty && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                    {tr('ยังไม่บันทึก', 'Unsaved', '未保存')}
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                {tr('คำนวณจากฐานเงินเดือน โบนัส รายได้พิเศษ สิทธิลดหย่อนภาษี ฿100,000 และเทียบโปะบ้าน vs ลงทุน', 'Uses your salary, bonuses, extra income, ฿100,000 tax deduction cap, and payoff-vs-invest modeling.', '结合薪资、奖金、额外收入、฿100,000 抵税上限与“还贷 vs 投资”对比测算。')}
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
                    {tr('ย่อฟอร์ม', 'Collapse Form', '收起表单')}
                  </>
                ) : (
                  <>
                    <Pencil className="h-3.5 w-3.5" />
                    {tr('แก้ไขโปรไฟล์รายได้', 'Edit Income Profile', '编辑收入档案')}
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
                {tr('เงินเดือน:', 'Salary:', '月薪：')}{' '}
                <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                  ฿{formatThb(profile.monthlySalary, 0, locale)}
                </strong>
              </span>
              {analysis.cashflow.annualBonusTotal > 0 && (
                <span>
                  {tr('โบนัส:', 'Bonus:', '奖金：')}{' '}
                  <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                    ฿{formatThb(analysis.cashflow.annualBonusTotal, 0, locale)}{tr('/ปี', '/yr', '/年')}
                  </strong>
                </span>
              )}
              {analysis.cashflow.monthlyRecurringOtherIncome > 0 && (
                <span>
                  {tr('รายได้เพิ่ม:', 'Extra income:', '额外收入：')}{' '}
                  <strong className="privacy-sensitive text-stone-900 dark:text-slate-100">
                    +฿{formatThb(analysis.cashflow.monthlyRecurringOtherIncome, 0, locale)}{tr('/ด.', '/mo', '/月')}
                  </strong>
                </span>
              )}
              <span>
                {tr('ฐานภาษี:', 'Tax bracket:', '税率档：')}{' '}
                <strong className="text-stone-900 dark:text-slate-100">
                  {profile.marginalTaxRatePercent}%
                </strong>
              </span>
              <span>
                {tr('ลงทุนคาดหวัง:', 'Est. return:', '预期收益：')}{' '}
                <strong className="text-stone-900 dark:text-slate-100">
                  {formatPercent(profile.expectedInvestmentReturnPercent, 1)}{tr('/ปี', '/yr', '/年')}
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
              {isAnalyzing ? tr('กำลังวิเคราะห์...', 'Analyzing...', '正在分析…') : aiResponse ? tr('วิเคราะห์ใหม่ด้วย AI', 'Re-analyze with AI', '重新使用 AI 分析') : tr('วิเคราะห์แผนโปะด้วย AI', 'Analyze with AI', '使用 AI 分析还款计划')}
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
                  {tr('เงินเดือนสุทธิต่อเดือน (บาท)', 'Net Monthly Salary (THB)', '每月税后薪资（泰铢）')}
                </label>
                <input
                  id="advisor-salary-input"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder={tr('เช่น 45000', 'e.g., 45000', '例如 45000')}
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
                  {tr('ค่าใช้จ่ายประจำอื่นๆ (ไม่รวมค่างวด)', 'Other Fixed Monthly Expenses (excl. loan)', '其他固定月支出（不含房贷）')}
                </label>
                <input
                  id="advisor-fixed-exp-input"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder={tr('เช่น 18000', 'e.g., 18000', '例如 18000')}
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
                  {tr('เงินสำรองฉุกเฉินที่มีอยู่ (บาท)', 'Current Emergency Fund (THB)', '现有应急储备金（泰铢）')}
                </label>
                <input
                  id="advisor-emergency-input"
                  type="number"
                  min={0}
                  step={5000}
                  placeholder={tr('เช่น 150000', 'e.g., 150000', '例如 150000')}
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
                    {tr('นำสวัสดิการค่าเช่าซื้อบ้านปัจจุบัน (', 'Include current BAAC housing benefit (', '将当前 BAAC 住房补贴（')}
                    <strong className="privacy-sensitive">
                      ฿{formatThb(currentBenefitMonthly, 0, locale)}{tr('/เดือน', '/mo', '/月')}
                    </strong>
                    {tr(') มาหักลดภาระค่างวดจริงในกระแสเงินสด', ') to offset loan outflow in cashflow calculation', '）抵扣现金流中的实际月供支出')}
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
                      {tr('โบนัสรายปี (เพิ่มได้หลายรอบ)', 'Annual Bonuses (Multiple Allowed)', '年度奖金（可添加多笔）')}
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
                    {tr('เพิ่มโบนัส', 'Add Bonus', '添加奖金')}
                  </button>
                </div>

                {profile.annualBonuses.length === 0 ? (
                  <p className="mt-3 text-[11px] text-stone-400 dark:text-slate-500">
                    {tr('ยังไม่มีรายการโบนัส กด "+ เพิ่มโบนัส" เพื่อวางแผนโปะก้อนใหญ่ (เช่น โบนัสกลางปี/ปลายปี)', 'No bonuses added yet. Click "+ Add Bonus" to plan lump-sum payoffs (e.g., mid-year or year-end).', '暂无奖金记录。点击“+ 添加奖金”以规划大额还款（如年中/年终奖）。')}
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
                          placeholder={tr('ชื่อโบนัส', 'Bonus label', '奖金名称')}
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
                          placeholder={tr('บาท', 'THB', '泰铢')}
                          className="input-smooth privacy-sensitive w-24 rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-right text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <select
                          value={bonus.month}
                          onChange={(e) =>
                            handleUpdateBonus(bonus.id, { month: Number(e.target.value) })
                          }
                          className="input-smooth rounded-lg border border-stone-200 bg-stone-50/70 px-2 py-1 text-[11px] font-medium text-stone-700 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          {monthNames.map((mName, idx) => (
                            <option key={idx} value={idx + 1}>
                              {mName}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveBonus(bonus.id)}
                          aria-label={tr('ลบรายการโบนัส', 'Remove bonus', '删除奖金')}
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
                      {tr('เพดานนำโบนัส/เงินก้อนมาโปะสูงสุด', 'Max Bonus Allocation to Payoff', '奖金/大额收入用于还款上限')}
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
                      {tr('รายได้พิเศษ / รายได้อื่นๆ (OT, ปันผล, งานเสริม)', 'Extra / Other Income (OT, Dividends, Side Job)', '额外/其他收入（加班、分红、副业）')}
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
                    {tr('เพิ่มรายได้', 'Add Income', '添加收入')}
                  </button>
                </div>

                {profile.otherIncomes.length === 0 ? (
                  <p className="mt-3 text-[11px] text-stone-400 dark:text-slate-500">
                    {tr('รองรับทั้งรายได้พิเศษรายเดือน (เช่น OT/ค่าเช่า), รายปี (เช่น เงินปันผล) และเงินก้อนครั้งเดียว', 'Supports monthly (OT/rent), annual (dividends), and one-time lump-sum extra income.', '支持每月（加班/租金）、每年（分红）及一次性额外收入。')}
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
                          placeholder={tr('แหล่งรายได้', 'Income source', '收入来源')}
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
                          placeholder={tr('บาท', 'THB', '泰铢')}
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
                              {getExtraIncomeFrequencyLabel(f, locale)}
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
                            {monthNames.map((mName, idx) => (
                              <option key={idx} value={idx + 1}>
                                {mName}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveIncome(inc.id)}
                          aria-label={tr('ลบรายการรายได้พิเศษ', 'Remove extra income', '删除额外收入')}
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
                    {tr('เป้าหมายเงินสำรองฉุกเฉิน (เท่าของค่าใช้จ่ายจำเป็น)', 'Emergency Fund Target (months of expenses)', '应急储备金目标（必要月支出倍数）')}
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
                        {tr(`${m} เดือน`, `${m} mos`, `${m} 个月`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                    {tr('เพดานภาระผ่อนรวมยอดโปะ (Max DSR % ของรายได้เดือน)', 'Max Debt-Service Ratio (DSR % incl. extra)', '最高负债收入比（含提前还款 DSR %）')}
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
                        {tr(`ไม่เกิน ${d}%`, `≤ ${d}%`, `不超过 ${d}%`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-stone-200/70 bg-stone-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                      {tr('ฐานภาษีเงินได้บุคคลธรรมดา (Marginal Tax Bracket)', 'Marginal Income Tax Bracket', '个人所得税边际税率')}
                    </span>
                    <button
                      type="button"
                      id="advisor-auto-tax-btn"
                      onClick={handleAutoEstimateTax}
                      className="btn-interactive inline-flex items-center gap-1 text-[11px] font-semibold text-[#3f7660] underline hover:text-emerald-800 dark:text-emerald-400"
                    >
                      <Calculator className="h-3 w-3" />
                      {tr('ประเมินอัตโนมัติ', 'Auto-estimate', '自动估算')} ({analysis.cashflow.estimatedMarginalTaxRatePercent}%)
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
                      {tr('ผลตอบแทนลงทุนที่คาดหวัง (% ต่อปี)', 'Expected Investment Return (% p.a.)', '预期投资年化收益率（%/年）')}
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
                        {r}%{tr('/ปี', '/yr', '/年')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Goal Priority */}
            <div>
              <div className="text-xs font-semibold text-stone-700 dark:text-slate-300">
                {tr('เป้าหมายหลักในการวางแผนโปะ', 'Primary Payoff Goal', '核心还款目标')}
              </div>
              <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {GOAL_IDS.map((goal) => {
                  const Icon = goal.icon;
                  const gLabel = goalLabels[goal.id];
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
                          {gLabel.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
                          {gLabel.desc}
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
                {tr('ถาม AI เพิ่มเติม (ไม่บังคับ)', 'Ask AI a Follow-Up Question (Optional)', '向 AI 追加提问（可选）')}
              </label>
              <input
                id="advisor-custom-question"
                type="text"
                maxLength={300}
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder={tr('เช่น ถ้าได้โบนัสปลายปี 100,000 บาท ควรแบ่งโปะกับซื้อ RMF เท่าไหร่ดี?', 'e.g., With a ฿100,000 year-end bonus, how should I split between loan payoff and investing?', '例如：如果年终奖有 100,000 泰铢，该如何分配提前还贷与投资？')}
                className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {/* Form Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-stone-400 dark:text-slate-500">
                {tr('โปรไฟล์รายได้ถูกบันทึกไว้ในบัญชี CondoLoan ของคุณ · ส่งให้ AI เฉพาะตัวเลขสรุป (ไม่ส่งชื่อคอนโดหรือเลขบัญชี)', 'Your income profile is saved in CondoLoan. Only anonymized numerical summaries are sent to AI (no condo name or account numbers).', '收入档案保存在您的 CondoLoan 账户中；仅向 AI 发送脱敏汇总数字（不含公寓名称或账号）。')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  id="advisor-save-profile-btn"
                  onClick={() => void handleSaveProfile()}
                  className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isDirty ? tr('บันทึกโปรไฟล์', 'Save Profile', '保存档案') : tr('บันทึกแล้ว', 'Saved', '已保存')}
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
                  {isAnalyzing ? tr('กำลังวิเคราะห์แผนโปะ...', 'Analyzing payoff plan...', '正在分析还款计划…') : tr('วิเคราะห์แผนโปะด้วย AI', 'Analyze with AI', '使用 AI 分析还款计划')}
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
            {tr('กระแสเงินสดรายเดือนสุทธิไม่เหลือส่วนเกินหลังหักค่างวดและค่าใช้จ่ายประจำ แนะนำคงการจ่ายตามค่างวดปกติและใช้เฉพาะโบนัสหรือรายได้พิเศษมาโปะ', 'No monthly cash surplus remains after loan payments and fixed expenses. Keep paying the scheduled amount and allocate only bonuses or extra income to principal.', '扣除月供与固定支出后无月度结余。建议维持正常月供，仅使用奖金或额外收入进行提前还款。')}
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
              {tr('งบโปะรายเดือนที่ปลอดภัย', 'Safe Monthly Extra Budget', '安全月度额外还款预算')}
            </span>
            <Wallet className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
          </div>
          <div className="privacy-sensitive mt-3 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            <AnimatedNumber value={analysis.cashflow.safeMaxMonthlyExtra} prefix="฿" duration={260} />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            {tr('DSR ปัจจุบัน', 'Current DSR', '当前 DSR')} {analysis.cashflow.currentDsrPercent.toFixed(1)}% · {tr('เพดาน', 'Cap', '上限')}{' '}
            {profile.maxDsrPercent}%
          </p>
        </article>

        <article
          style={{ '--stagger-index': 1 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {tr('โบนัส & รายได้พิเศษต่อปี', 'Annual Bonuses & Extra Income', '年度奖金与额外收入')}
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
            {tr(`แบ่งโปะได้สูงสุด ${profile.maxBonusAllocationPercent}% · เดือนหลัก ${bonusMonthName}`, `Up to ${profile.maxBonusAllocationPercent}% allocated · Main month: ${bonusMonthName}`, `最高投入比例 ${profile.maxBonusAllocationPercent}% · 主月份：${bonusMonthName}`)}
          </p>
        </article>

        <article
          style={{ '--stagger-index': 2 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {tr('ดอกเบี้ยสุทธิหลังภาษี', 'After-Tax Effective Rate', '税后实际利率')}
            </span>
            <Percent className="h-4.5 w-4.5 text-sky-700 dark:text-sky-400" />
          </div>
          <div className="mt-3 text-xl font-bold tabular-nums text-sky-800 dark:text-sky-300">
            {formatPercent(analysis.tax.effectiveAfterTaxRatePercent, 2)}{tr('/ปี', '/yr', '/年')}
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            {tr('หน้าสัญญา', 'Nominal', '名义利率')} {formatPercent(analysis.tax.weightedNominalRatePercent, 2)} · {tr('ฐานภาษี', 'Tax bracket', '税率档')}{' '}
            {analysis.tax.marginalTaxRatePercent}%
          </p>
        </article>

        <article
          style={{ '--stagger-index': 3 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {tr('เงินสำรองฉุกเฉิน', 'Emergency Fund', '应急储备金')}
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
              {analysis.cashflow.emergencyFundMonthsCovered.toFixed(1)} {tr('เดือน', 'mos', '个月')}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                analysis.cashflow.emergencyFundGap > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              {analysis.cashflow.emergencyFundGap > 0 ? tr('ควรเติมเพิ่ม', 'Build First', '建议先补足') : tr('พร้อมโปะ', 'Ready', '可安心提前还')}
            </span>
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-stone-500 dark:text-slate-400">
            {analysis.cashflow.emergencyFundGap > 0 ? (
              <>
                {tr('ขาดอีก', 'Shortfall', '尚缺')}{' '}
                <span className="privacy-sensitive font-semibold text-amber-700 dark:text-amber-300">
                  ฿{formatThb(analysis.cashflow.emergencyFundGap, 0, locale)}
                </span>{' '}
                ({tr(`เป้า ${profile.targetEmergencyMonths} เดือน`, `target ${profile.targetEmergencyMonths} mos`, `目标 ${profile.targetEmergencyMonths} 个月`)})
              </>
            ) : (
              <>{tr(`ครบเป้าหมาย ${profile.targetEmergencyMonths} เดือนแล้ว`, `Target of ${profile.targetEmergencyMonths} mos met`, `已达 ${profile.targetEmergencyMonths} 个月目标`)}</>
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
                {tr('กำลังให้ AI วิเคราะห์โครงสร้างรายได้ ดอกเบี้ย และผลภาษีของคุณ...', 'AI is analyzing your income, interest rates, and tax impact...', 'AI 正在分析您的收入结构、利率与税务影响…')}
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
                        ? tr(
                            `วิเคราะห์โดย Gemini AI${aiResponse.model ? ` (${aiResponse.model})` : ''}`,
                            `Gemini AI Analysis${aiResponse.model ? ` (${aiResponse.model})` : ''}`,
                            `由 Gemini AI 分析${aiResponse.model ? `（${aiResponse.model}）` : ''}`
                          )
                        : tr('คำแนะนำจากสูตรคำนวณอัตโนมัติ', 'Rule-Based Financial Analysis', '基于规则引擎的自动建议')}
                    </span>
                    {isAiStale && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        {tr('ข้อมูลเปลี่ยนแล้ว · กดวิเคราะห์ใหม่', 'Inputs changed · Re-analyze', '输入已变更 · 请重新分析')}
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
                  {tr('วิเคราะห์ใหม่', 'Re-analyze', '重新分析')}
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
                        {getPriorityLabel(step.priority, locale)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">
                      {step.detail}
                    </p>
                    <div className="mt-2 inline-flex rounded-md bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                      {tr('จังหวะ:', 'Timing:', '时机：')} {step.timing}
                    </div>
                  </div>
                ))}
              </div>

              {/* Verdict + Tax Tip */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 p-3.5 text-xs dark:border-sky-800/60 dark:bg-sky-950/35">
                  <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200">
                    <TrendingUp className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" />
                    {tr('สรุป: โปะหนี้ vs ลงทุน', 'Verdict: Payoff vs Invest', '结论：提前还贷 vs 投资')}
                  </div>
                  <p className="mt-1.5 leading-relaxed text-sky-900/90 dark:text-sky-200/90">
                    {aiResponse.narrative.payoffVsInvestVerdict}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/35">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
                    <Calculator className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                    {tr('มุมมองลดหย่อนภาษี', 'Tax Optimization Tip', '税务优化建议')}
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
                  {tr('ข้อเสนอแนะเบื้องต้นจากเครื่องคำนวณ', 'Initial Calculator Recommendation', '测算引擎初步建议')}
                </div>
                <h3 className="text-base font-bold text-stone-900 dark:text-slate-50">
                  {hasIncomeEntered ? (
                    <>
                      {recommendedScenario.title}: {tr('โปะเพิ่ม', 'Extra', '额外')}{' '}
                      <span className="privacy-sensitive">
                        ฿{formatThb(recommendedScenario.extraMonthly, 0, locale)}{tr('/เดือน', '/mo', '/月')}
                      </span>
                      {recommendedScenario.annualBonusAllocated > 0 && (
                        <>
                          {' '}
                          + {tr('โบนัส', 'Bonus', '奖金')}{' '}
                          <span className="privacy-sensitive">
                            ฿{formatThb(recommendedScenario.annualBonusAllocated, 0, locale)}{tr('/ปี', '/yr', '/年')}
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    tr('กรอกฐานเงินเดือนและโบนัสด้านบน เพื่อคำนวณแผนโปะที่คุ้มที่สุด', 'Enter your salary and bonus above to compute your optimal payoff plan', '在上方填写薪资与奖金，即可测算最优还款方案')
                  )}
                </h3>
                <p className="text-xs leading-relaxed text-stone-600 dark:text-slate-300">
                  {hasIncomeEntered ? (
                    <>
                      {tr('ประหยัดดอกเบี้ยสุทธิหลังภาษีราว', 'Est. after-tax interest saved', '预计税后净省利息约')}{' '}
                      <strong className="privacy-sensitive text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(recommendedScenario.netInterestSavedAfterTax, 0, locale)}
                      </strong>{' '}
                      · {tr('ย่นเวลา', 'Saves', '缩短')} {formatMonthsToThaiDuration(recommendedScenario.monthsSavedVsCurrent, locale)}{' '}
                      · {tr('จุดคุ้มทุนลงทุน', 'Invest break-even', '投资回本收益率')}{' '}
                      <strong>
                        {formatPercent(
                          recommendedScenario.investComparison.breakEvenInvestmentReturnPercent,
                          2
                        )}
                        {tr('/ปี', '/yr', '/年')}
                      </strong>
                    </>
                  ) : (
                    tr('ระบบจะคำนวณเพดาน DSR เงินสำรองฉุกเฉิน ผลกระทบลดหย่อนภาษี 100,000 บาท และเปรียบเทียบโปะบ้าน vs ลงทุนให้อัตโนมัติ', 'Automatically evaluates DSR limits, emergency fund buffer, ฿100,000 tax deduction impact, and payoff vs invest comparison.', '自动测算 DSR 上限、应急储备金、฿100,000 抵税影响以及“还贷 vs 投资”对比。')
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
                {tr('วิเคราะห์เชิงลึกด้วย Gemini AI', 'Deep Analysis with Gemini AI', '使用 Gemini AI 深度分析')}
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
              {tr(`เปรียบเทียบแผนการโปะที่เหมาะกับรายได้คุณ (${analysis.scenarios.length} แผน)`, `Tailored Payoff Scenarios (${analysis.scenarios.length} plans)`, `为您定制的还款方案对比（${analysis.scenarios.length} 套方案）`)}
            </h3>
            <p className="text-xs text-stone-500 dark:text-slate-400">
              {tr('คลิกเลือกแผนเพื่อดูกราฟเทียบ "โปะหนี้ vs ลงทุน" หรือส่งตัวเลขเข้าตัวจำลองหลักได้ทันที', 'Click a plan to view its Payoff vs Invest chart, or send it straight into the main simulator.', '点击任意方案查看“还贷 vs 投资”走势图，或一键导入模拟器。')}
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
                        {tr('แนะนำ', 'Best Fit', '推荐')}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-stone-500 dark:text-slate-400">
                    {sc.tagline}
                  </p>

                  <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-xs tabular-nums dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">{tr('โปะรายเดือน', 'Monthly Extra', '每月额外还款')}</span>
                      <span className="privacy-sensitive font-bold text-stone-900 dark:text-slate-100">
                        +฿{formatThb(sc.extraMonthly, 0, locale)}{tr('/ด.', '/mo', '/月')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">{tr('โปะโบนัส/รายปี', 'Annual Bonus', '年度奖金投入')}</span>
                      <span className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                        ฿{formatThb(sc.annualBonusAllocated, 0, locale)}{tr('/ปี', '/yr', '/年')}
                      </span>
                    </div>
                    {sc.oneTimeAllocated > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-stone-500 dark:text-slate-400">{tr('เงินก้อนครั้งเดียว', 'One-time Lump Sum', '一次性投入')}</span>
                        <span className="privacy-sensitive font-semibold text-stone-800 dark:text-slate-200">
                          ฿{formatThb(sc.oneTimeAllocated, 0, locale)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 border-t border-stone-100 pt-2 dark:border-slate-800">
                      <span className="text-stone-500 dark:text-slate-400">{tr('ประหยัดสุทธิหลังภาษี', 'After-Tax Savings', '税后净省利息')}</span>
                      <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(sc.netInterestSavedAfterTax, 0, locale)}
                      </span>
                    </div>
                    {sc.taxShieldLost > 0 && (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-stone-400 dark:text-slate-500">
                          {tr('ก่อนภาษี / คืนภาษีลดลง', 'Pre-tax / Tax Shield Lost', '税前 / 抵税减少')}
                        </span>
                        <span className="privacy-sensitive text-stone-500 dark:text-slate-400">
                          ฿{formatThbCompact(sc.grossInterestSavedVsCurrent, locale)} / -฿
                          {formatThbCompact(sc.taxShieldLost, locale)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500 dark:text-slate-400">{tr('ย่นเวลาผ่อน', 'Time Saved', '缩短周期')}</span>
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {formatMonthsToThaiDuration(sc.monthsSavedVsCurrent, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-stone-500 dark:text-slate-400">{tr('DSR หลังโปะ', 'DSR After Extra', '还款后 DSR')}</span>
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
                      <span>{tr('คาดผ่อนหมด', 'Est. payoff', '预计还清')}</span>
                      <span>{formatThaiDate(sc.payoffDate, locale)}</span>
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
                      {isSelected ? tr('กำลังเทียบโปะ vs ลงทุน', 'Selected for comparison', '当前正在对比') : tr('คลิกเพื่อดูกราฟแผนนี้', 'Click to view chart', '点击查看图表')}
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
                    {tr('ใช้แผนนี้ในตัวจำลอง', 'Use in Simulator', '导入模拟器')}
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
                  {tr('เทียบความคุ้มค่า: โปะหนี้ vs ลงทุน', 'Payoff vs Invest Comparison', '提前还贷 vs 投资对比')} ({selectedScenario.title})
                </h3>
                <p className="text-xs text-stone-500 dark:text-slate-400">
                  {tr(`คิดบนงบประมาณรายเดือนเท่ากันตลอดช่วงเวลา ${formatMonthsToThaiDuration(cmp.horizonMonths, locale)} รวมผลคืนภาษีแล้ว`, `Same monthly budget over ${formatMonthsToThaiDuration(cmp.horizonMonths, locale)}, including tax refund impact.`, `基于相同月度预算测算 ${formatMonthsToThaiDuration(cmp.horizonMonths, locale)}，已计入退税影响。`)}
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
              {tr('ผู้ชนะความมั่งคั่ง:', 'Wealth Winner:', '财富胜出方：')}{' '}
              {cmp.wealthWinner === 'invest_100'
                ? tr('ลงทุน 100%', '100% Invest', '100% 投资')
                : cmp.wealthWinner === 'hybrid_50_50'
                  ? tr('ผสม 50 / 50', '50/50 Split', '50/50 平衡')
                  : tr('โปะหนี้ 100%', '100% Payoff', '100% 提前还款')}
            </span>
          </div>

          {/* Break-even Visual Scale Bar */}
          <div className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-stone-700 dark:text-slate-200">
                {tr('จุดคุ้มทุนผลตอบแทนลงทุน (Break-Even Return)', 'Break-Even Investment Return', '投资回本收益率（Break-Even）')}
              </span>
              <span className="font-bold tabular-nums text-stone-900 dark:text-slate-100">
                {tr(`ต้องได้ > ${formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}/ปี จึงชนะการโปะหนี้`, `Needs > ${formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}/yr to beat payoff`, `需高于 ${formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}/年 才能跑赢还贷`)}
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
                {tr('ดอกเบี้ยสุทธิหลังภาษี:', 'After-tax loan rate:', '税后贷款利率：')} <strong>{formatPercent(analysis.tax.effectiveAfterTaxRatePercent, 2)}{tr('/ปี', '/yr', '/年')}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-slate-200">
                <span className="h-3 w-1 rounded-xs bg-stone-900 dark:bg-white" />
                {tr('จุดคุ้มทุน:', 'Break-even:', '回本线：')} <strong>{formatPercent(cmp.breakEvenInvestmentReturnPercent, 2)}{tr('/ปี', '/yr', '/年')}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-600 dark:bg-sky-400" />
                {tr('ลงทุนคาดหวัง:', 'Est. return:', '预期收益：')} <strong>{formatPercent(cmp.expectedInvestmentReturnPercent, 1)}{tr('/ปี', '/yr', '/年')}</strong>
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
                        {tr('สูงสุด', 'Highest', '最高')}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">{tr('พอร์ตลงทุนปลายทาง', 'Ending Portfolio', '期末投资组合')}</span>
                      <span className="privacy-sensitive font-semibold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(path.endingInvestmentPortfolio, 0, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">{tr('ดอกเบี้ยอนาคตรวม', 'Future Interest Paid', '未来总利息')}</span>
                      <span className="privacy-sensitive font-semibold text-stone-700 dark:text-slate-300">
                        ฿{formatThb(path.totalFutureInterestPaid, 0, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500 dark:text-slate-400">{tr('คืนภาษีสะสม', 'Total Tax Refund', '累计退税')}</span>
                      <span className="privacy-sensitive font-semibold text-emerald-700 dark:text-emerald-400">
                        +฿{formatThb(path.totalFutureTaxRefund, 0, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-stone-200/70 pt-2 dark:border-slate-800">
                      <span className="font-semibold text-stone-700 dark:text-slate-200">
                        {tr('ความมั่งคั่งสุทธิ', 'Net Wealth', '净财富')}
                      </span>
                      <span className={`privacy-sensitive text-sm font-bold ${accentClass}`}>
                        ฿{formatThb(path.netWealthAtHorizon, 0, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-slate-400">
                      <span>{tr('หมดหนี้', 'Debt-free', '结清')}</span>
                      <span>{formatThaiDate(path.payoffDate, locale)}</span>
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
                  {tr('เส้นทางความมั่งคั่งสุทธิ (พอร์ตลงทุน + คืนภาษี − หนี้คงเหลือ)', 'Net Wealth Trajectory (Portfolio + Tax Refund − Remaining Debt)', '净财富趋势（投资组合 + 退税 − 剩余负债）')}
                </span>
                <div className="flex flex-wrap gap-3">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
                    {tr('โปะหนี้ 100%', '100% Payoff', '100% 提前还款')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-sky-700 dark:bg-sky-400" />
                    {tr('ผสม 50/50', '50/50 Split', '50/50 平衡')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span className="h-0.5 w-3.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                    {tr('ลงทุน 100%', '100% Invest', '100% 投资')}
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
                        tickFormatter={(v: number) => `฿${formatThbCompact(v, locale)}`}
                        tick={{ fontSize: 11, fill: palette.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={76}
                      />
                      <Tooltip content={<WealthTooltip locale={locale} tr={tr} />} />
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
                {tr('สิทธิลดหย่อนดอกเบี้ยบ้านปีนี้', 'This Year Tax Deduction', '今年房贷利息抵税')}
              </div>
              <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                {tr('คาดใช้สิทธิ์', 'Projected', '预计使用')}{' '}
                <span className="privacy-sensitive font-semibold">
                  ฿{formatThb(analysis.tax.currentYearProjectedDeductibleInterest, 0, locale)}
                </span>{' '}
                / ฿{formatThb(analysis.tax.taxCapThb, 0, locale)} · {tr('คืนภาษี ~', 'Est. refund ~', '预计退税 ~')}
                <span className="privacy-sensitive font-semibold text-[#3f7660] dark:text-emerald-400">
                  ฿{formatThb(analysis.tax.currentYearTaxRefund, 0, locale)}
                </span>
              </p>
            </div>

            {analysis.monthlyVsLumpEfficiency && (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  {tr('โปะทุกเดือน vs เก็บโปะก้อนปลายปี', 'Monthly vs Year-End Lump Sum', '按月提前还 vs 年末一次性还')}
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  {tr('ด้วยงบเท่ากัน', 'Same budget:', '相同预算：')}{' '}
                  <span className="privacy-sensitive font-semibold">
                    ฿{formatThb(analysis.monthlyVsLumpEfficiency.annualizedBudget, 0, locale)}{tr('/ปี', '/yr', '/年')}
                  </span>{' '}
                  {tr('โปะทุกเดือนประหยัดกว่า', 'monthly saves', '按月还款多省')}{' '}
                  <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(Math.max(0, analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb), 0, locale)}
                  </span>
                </p>
              </div>
            )}

            {analysis.multiAccountOrderAdvantage ? (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  {tr(`จัดลำดับโปะ ${analysis.accountsCount} บัญชี`, `Payoff Order (${analysis.accountsCount} Accounts)`, `${analysis.accountsCount} 个账户还款顺序`)}
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  {tr('กลยุทธ์', 'Strategy', '策略')}{' '}
                  <strong>
                    {analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche'
                      ? tr('Avalanche (ดอกสูงสุดก่อน)', 'Avalanche (Highest Rate First)', '雪崩法（高利率优先）')
                      : tr('โปะคอนโดหลักก่อน', 'Main Loan First', '优先还主房贷')}
                  </strong>{' '}
                  {tr('ประหยัดต่างกัน', 'saves an extra', '多省')}{' '}
                  <span className="privacy-sensitive font-bold text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(analysis.multiAccountOrderAdvantage.spreadThb, 0, locale)}
                  </span>
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-stone-50/80 p-3 dark:bg-slate-950/50">
                <div className="font-bold text-stone-800 dark:text-slate-200">
                  {tr('รอบ Refinance / Retention', 'Refinance / Retention Cycle', '转贷 / 续贷周期')}
                </div>
                <p className="mt-1 tabular-nums text-stone-600 dark:text-slate-300">
                  {tr(`ครบงวดที่ ${analysis.refinanceMilestoneMonths}`, `Milestone #${analysis.refinanceMilestoneMonths}`, `第 ${analysis.refinanceMilestoneMonths} 期节点`)} ·{' '}
                  {analysis.refinanceDaysRemaining > 0
                    ? tr(`เหลืออีก ${analysis.refinanceDaysRemaining} วัน`, `${analysis.refinanceDaysRemaining} days left`, `剩余 ${analysis.refinanceDaysRemaining} 天`)
                    : tr('ถึงกำหนดตรวจสอบข้อเสนอลดดอกเบี้ยแล้ว', 'Due to review lower rate offers', '已到评估降息方案时间')}
                </p>
              </div>
            )}
          </div>
        </section>
      </Reveal>
    </div>
  );
}
