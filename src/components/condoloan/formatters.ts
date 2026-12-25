import type { ExpenseCategory, LoanAccountCategory } from '@/lib/condoloan/types';

export function formatThb(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatBaht(value: number, decimals = 0): string {
  return `${formatThb(value, decimals)} บาท`;
}

export function formatThbCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)} ล.`;
  }
  if (Math.abs(safe) >= 1_000) {
    return `${Math.round(safe / 1_000)}k`;
  }
  return String(Math.round(safe));
}

export function formatPercent(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(decimals)}%`;
}

export interface LoanAccountCategoryMeta {
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
  pillActiveClass: string;
  progressBarClass: string;
  accentTextClass: string;
  dotColor: string;
}

export const LOAN_ACCOUNT_META: Record<LoanAccountCategory, LoanAccountCategoryMeta> = {
  main: {
    label: 'สินเชื่อคอนโดหลัก',
    shortLabel: 'คอนโดหลัก',
    description: 'วงเงินหลักซื้อที่อยู่อาศัย (ลดหย่อนภาษีดอกเบี้ยบ้านได้)',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-sm shadow-emerald-900/15 dark:from-emerald-700 dark:to-teal-600',
    progressBarClass: 'from-[#3f7660] via-emerald-500 to-teal-500',
    accentTextClass: 'text-[#3f7660] dark:text-emerald-400',
    dotColor: '#3f7660',
  },
  decoration: {
    label: 'สินเชื่อตกแต่งเพิ่มเติม',
    shortLabel: 'ตกแต่งเพิ่ม',
    description: 'วงเงินกู้ตกแต่ง / เฟอร์นิเจอร์ แยกสัญญาและอัตราดอกเบี้ย',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-sm shadow-amber-900/15 dark:from-amber-600 dark:to-orange-500',
    progressBarClass: 'from-amber-500 via-amber-400 to-orange-400',
    accentTextClass: 'text-amber-700 dark:text-amber-400',
    dotColor: '#d97706',
  },
  insurance: {
    label: 'สินเชื่อซื้อประกัน (MRTA)',
    shortLabel: 'ประกัน MRTA',
    description: 'วงเงินกู้เบี้ยประกันชีวิตคุ้มครองสินเชื่อ แยกสัญญาผ่อนชำระ',
    badgeClass:
      'bg-indigo-50 text-indigo-800 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-900/15 dark:from-indigo-600 dark:to-violet-500',
    progressBarClass: 'from-indigo-500 via-violet-500 to-purple-500',
    accentTextClass: 'text-indigo-700 dark:text-indigo-400',
    dotColor: '#6366f1',
  },
};

export interface ExpenseCategoryMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotColor: string;
}

export const EXPENSE_CATEGORY_META: Record<ExpenseCategory, ExpenseCategoryMeta> = {
  common_fee: {
    label: 'ค่าส่วนกลาง',
    shortLabel: 'ส่วนกลาง',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    dotColor: '#4a7c66',
  },
  fire_insurance: {
    label: 'ประกันอัคคีภัย',
    shortLabel: 'ประกันอัคคีภัย',
    badgeClass:
      'bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    dotColor: '#4b6b84',
  },
  renovation: {
    label: 'ค่าตกแต่ง / ซ่อมแซม',
    shortLabel: 'ตกแต่ง/ซ่อมแซม',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    dotColor: '#b47b3a',
  },
  other: {
    label: 'ค่าใช้จ่ายอื่นๆ',
    shortLabel: 'อื่นๆ',
    badgeClass:
      'bg-stone-100 text-stone-700 border-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotColor: '#78716c',
  },
};

export interface ChartPalette {
  grid: string;
  axis: string;
  normalStroke: string;
  actualStroke: string;
  actualFill: string;
  simStroke: string;
  simFill: string;
  refLine: string;
  tooltipBg: string;
  tooltipBorder: string;
  benefitFill: string;
  benefitProjectedFill: string;
  benefitStroke: string;
  outOfPocketFill: string;
  outOfPocketProjectedFill: string;
}

export function getChartPalette(isDark: boolean): ChartPalette {
  if (isDark) {
    return {
      grid: '#1e293b',
      axis: '#94a3b8',
      normalStroke: '#7c93aa',
      actualStroke: '#5ea88a',
      actualFill: '#5ea88a',
      simStroke: '#38bdf8',
      simFill: '#38bdf8',
      refLine: '#d97706',
      tooltipBg: '#0f172a',
      tooltipBorder: '#334155',
      benefitFill: '#2dd4bf',
      benefitProjectedFill: 'rgba(45, 212, 191, 0.45)',
      benefitStroke: '#14b8a6',
      outOfPocketFill: '#64748b',
      outOfPocketProjectedFill: 'rgba(100, 116, 139, 0.42)',
    };
  }
  return {
    grid: '#e7e5e4',
    axis: '#78716c',
    normalStroke: '#64748b',
    actualStroke: '#3f7660',
    actualFill: '#3f7660',
    simStroke: '#2d6a8e',
    simFill: '#2d6a8e',
    refLine: '#b45309',
    tooltipBg: '#ffffff',
    tooltipBorder: '#e7e5e4',
    benefitFill: '#0d9488',
    benefitProjectedFill: 'rgba(13, 148, 136, 0.42)',
    benefitStroke: '#0f766e',
    outOfPocketFill: '#475569',
    outOfPocketProjectedFill: 'rgba(71, 85, 105, 0.38)',
  };
}
