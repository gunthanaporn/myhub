import type {
  CondoDocumentCategory,
  ExpenseCategory,
  LoanAccountCategory,
} from '@/lib/condoloan/types';
import {
  getDocumentCategoryLabels,
  getExpenseCategoryLabels,
  getLoanAccountLabels,
} from '@/lib/i18n/messages/condoloan';
import { getIntlLocale, type Locale } from '@/lib/i18n/types';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DocumentCategoryMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
}

const DOCUMENT_CATEGORY_BADGES: Record<CondoDocumentCategory, string> = {
  receipt:
    'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  baac_claim:
    'bg-teal-50 text-teal-800 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/60',
  loan_contract:
    'bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  title_deed:
    'bg-indigo-50 text-indigo-800 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
  insurance:
    'bg-violet-50 text-violet-800 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/60',
  tax_cert:
    'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  expense_receipt:
    'bg-orange-50 text-orange-800 border-orange-200/80 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/60',
  other:
    'bg-stone-100 text-stone-700 border-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

export function getDocumentCategoryMeta(
  locale: Locale = 'th'
): Record<CondoDocumentCategory, DocumentCategoryMeta> {
  const labels = getDocumentCategoryLabels(locale);
  return {
    receipt: { ...labels.receipt, badgeClass: DOCUMENT_CATEGORY_BADGES.receipt },
    baac_claim: { ...labels.baac_claim, badgeClass: DOCUMENT_CATEGORY_BADGES.baac_claim },
    loan_contract: { ...labels.loan_contract, badgeClass: DOCUMENT_CATEGORY_BADGES.loan_contract },
    title_deed: { ...labels.title_deed, badgeClass: DOCUMENT_CATEGORY_BADGES.title_deed },
    insurance: { ...labels.insurance, badgeClass: DOCUMENT_CATEGORY_BADGES.insurance },
    tax_cert: { ...labels.tax_cert, badgeClass: DOCUMENT_CATEGORY_BADGES.tax_cert },
    expense_receipt: {
      ...labels.expense_receipt,
      badgeClass: DOCUMENT_CATEGORY_BADGES.expense_receipt,
    },
    other: { ...labels.other, badgeClass: DOCUMENT_CATEGORY_BADGES.other },
  };
}

export const DOCUMENT_CATEGORY_META: Record<CondoDocumentCategory, DocumentCategoryMeta> =
  getDocumentCategoryMeta('th');

export function formatThb(value: number, decimals = 0, locale: Locale = 'th'): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(getIntlLocale(locale), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatBaht(value: number, decimals = 0, locale: Locale = 'th'): string {
  const formatted = formatThb(value, decimals, locale);
  if (locale === 'en') return `${formatted} THB`;
  if (locale === 'zh') return `${formatted} 泰铢`;
  return `${formatted} บาท`;
}

export function formatThbCompact(value: number, locale: Locale = 'th'): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (locale === 'zh') {
    if (Math.abs(safe) >= 100_000_000) {
      return `${(safe / 100_000_000).toFixed(2)}亿`;
    }
    if (Math.abs(safe) >= 10_000) {
      const wan = safe / 10_000;
      return `${Math.abs(wan) >= 100 ? Math.round(wan) : wan.toFixed(1)}万`;
    }
    return String(Math.round(safe));
  }
  if (Math.abs(safe) >= 1_000_000) {
    return locale === 'en'
      ? `${(safe / 1_000_000).toFixed(2)}M`
      : `${(safe / 1_000_000).toFixed(2)} ล.`;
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

const LOAN_ACCOUNT_STYLES: Record<
  LoanAccountCategory,
  Omit<LoanAccountCategoryMeta, 'label' | 'shortLabel' | 'description'>
> = {
  main: {
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-sm shadow-emerald-900/15 dark:from-emerald-700 dark:to-teal-600',
    progressBarClass: 'from-[#3f7660] via-emerald-500 to-teal-500',
    accentTextClass: 'text-[#3f7660] dark:text-emerald-400',
    dotColor: '#3f7660',
  },
  decoration: {
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-sm shadow-amber-900/15 dark:from-amber-600 dark:to-orange-500',
    progressBarClass: 'from-amber-500 via-amber-400 to-orange-400',
    accentTextClass: 'text-amber-700 dark:text-amber-400',
    dotColor: '#d97706',
  },
  insurance: {
    badgeClass:
      'bg-indigo-50 text-indigo-800 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
    pillActiveClass:
      'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-900/15 dark:from-indigo-600 dark:to-violet-500',
    progressBarClass: 'from-indigo-500 via-violet-500 to-purple-500',
    accentTextClass: 'text-indigo-700 dark:text-indigo-400',
    dotColor: '#6366f1',
  },
};

export function getLoanAccountMeta(
  locale: Locale = 'th'
): Record<LoanAccountCategory, LoanAccountCategoryMeta> {
  const labels = getLoanAccountLabels(locale);
  return {
    main: { ...labels.main, ...LOAN_ACCOUNT_STYLES.main },
    decoration: { ...labels.decoration, ...LOAN_ACCOUNT_STYLES.decoration },
    insurance: { ...labels.insurance, ...LOAN_ACCOUNT_STYLES.insurance },
  };
}

export const LOAN_ACCOUNT_META: Record<LoanAccountCategory, LoanAccountCategoryMeta> =
  getLoanAccountMeta('th');

export interface ExpenseCategoryMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotColor: string;
}

const EXPENSE_CATEGORY_STYLES: Record<
  ExpenseCategory,
  Omit<ExpenseCategoryMeta, 'label' | 'shortLabel'>
> = {
  common_fee: {
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    dotColor: '#4a7c66',
  },
  fire_insurance: {
    badgeClass:
      'bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
    dotColor: '#4b6b84',
  },
  renovation: {
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    dotColor: '#b47b3a',
  },
  other: {
    badgeClass:
      'bg-stone-100 text-stone-700 border-stone-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotColor: '#78716c',
  },
};

export function getExpenseCategoryMeta(
  locale: Locale = 'th'
): Record<ExpenseCategory, ExpenseCategoryMeta> {
  const labels = getExpenseCategoryLabels(locale);
  return {
    common_fee: { ...labels.common_fee, ...EXPENSE_CATEGORY_STYLES.common_fee },
    fire_insurance: { ...labels.fire_insurance, ...EXPENSE_CATEGORY_STYLES.fire_insurance },
    renovation: { ...labels.renovation, ...EXPENSE_CATEGORY_STYLES.renovation },
    other: { ...labels.other, ...EXPENSE_CATEGORY_STYLES.other },
  };
}

export const EXPENSE_CATEGORY_META: Record<ExpenseCategory, ExpenseCategoryMeta> =
  getExpenseCategoryMeta('th');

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
