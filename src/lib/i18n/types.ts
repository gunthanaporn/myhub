export type Locale = 'th' | 'en' | 'zh';

export const SUPPORTED_LOCALES: readonly Locale[] = ['th', 'en', 'zh'] as const;

export const DEFAULT_LOCALE: Locale = 'th';

export const LOCALE_COOKIE_NAME = 'myhub-locale';
export const LOCALE_STORAGE_KEY = 'myhub-locale';

export interface LocaleMeta {
  code: Locale;
  shortLabel: string;
  nativeName: string;
  htmlLang: string;
  intlLocale: string;
  calendarNote: string;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  th: {
    code: 'th',
    shortLabel: 'TH',
    nativeName: 'ไทย',
    htmlLang: 'th',
    intlLocale: 'th-TH',
    calendarNote: 'ปี พ.ศ. (BE)',
  },
  en: {
    code: 'en',
    shortLabel: 'EN',
    nativeName: 'English',
    htmlLang: 'en',
    intlLocale: 'en-US',
    calendarNote: 'Year CE',
  },
  zh: {
    code: 'zh',
    shortLabel: '中文',
    nativeName: '简体中文',
    htmlLang: 'zh-CN',
    intlLocale: 'zh-CN',
    calendarNote: '公历年份',
  },
};

export function isLocale(value: unknown): value is Locale {
  return value === 'th' || value === 'en' || value === 'zh';
}

export function normalizeLocale(value: unknown): Locale {
  if (typeof value !== 'string') return DEFAULT_LOCALE;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'en' || trimmed.startsWith('en-')) return 'en';
  if (trimmed === 'zh' || trimmed.startsWith('zh-')) return 'zh';
  return 'th';
}

export function getHtmlLang(locale: Locale): string {
  return LOCALE_META[locale].htmlLang;
}

export function getIntlLocale(locale: Locale): string {
  return LOCALE_META[locale].intlLocale;
}

export function pickLocale<T>(
  locale: Locale,
  values: { th: T; en: T; zh: T }
): T {
  return values[locale] ?? values[DEFAULT_LOCALE];
}

export function trLocale(
  locale: Locale,
  th: string,
  en: string,
  zh: string
): string {
  if (locale === 'en') return en;
  if (locale === 'zh') return zh;
  return th;
}
