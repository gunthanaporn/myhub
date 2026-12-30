'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LOCALE,
  getHtmlLang,
  getIntlLocale,
  isLocale,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  trLocale,
  type Locale,
} from '@/lib/i18n/types';

interface LanguageContextValue {
  locale: Locale;
  intlLocale: string;
  setLocale: (next: Locale) => void;
  tr: (th: string, en: string, zh: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  locale: DEFAULT_LOCALE,
  intlLocale: getIntlLocale(DEFAULT_LOCALE),
  setLocale: () => {},
  tr: (th) => th,
});

function hasLocaleCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie
    .split(';')
    .some((part) => part.trim().startsWith(`${LOCALE_COOKIE_NAME}=`));
}

function writeLocaleCookie(next: Locale): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${LOCALE_COOKIE_NAME}=${next}; path=/; max-age=31536000; samesite=lax`;
}

export function LanguageProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: {
  initialLocale?: Locale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(
    isLocale(initialLocale) ? initialLocale : DEFAULT_LOCALE
  );

  useEffect(() => {
    document.documentElement.lang = getHtmlLang(locale);
  }, [locale]);

  useEffect(() => {
    if (hasLocaleCookie()) return;
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(saved) && saved !== locale) {
        const frameId = window.requestAnimationFrame(() => {
          setLocaleState(saved);
          document.documentElement.lang = getHtmlLang(saved);
          writeLocaleCookie(saved);
        });
        return () => window.cancelAnimationFrame(frameId);
      }
    } catch {
      // Ignore storage access errors in privacy mode
    }
    return undefined;
    // Only check fallback localStorage once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = getHtmlLang(next);
      writeLocaleCookie(next);
    }
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, []);

  const tr = useCallback(
    (th: string, en: string, zh: string) => trLocale(locale, th, en, zh),
    [locale]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      intlLocale: getIntlLocale(locale),
      setLocale,
      tr,
    }),
    [locale, setLocale, tr]
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
