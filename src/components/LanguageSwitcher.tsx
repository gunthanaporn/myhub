'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { LOCALE_META, SUPPORTED_LOCALES, type Locale } from '@/lib/i18n/types';
import { useLanguage } from './LanguageProvider';

interface LanguageSwitcherProps {
  variant?: 'compact' | 'segmented';
}

export function LanguageSwitcher({ variant = 'compact' }: LanguageSwitcherProps) {
  const { locale, setLocale, tr } = useLanguage();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (variant !== 'compact' || !open) return;
    const onDocClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, variant]);

  const handleSelect = (next: Locale) => {
    setLocale(next);
    setOpen(false);
  };

  if (variant === 'segmented') {
    return (
      <div
        role="radiogroup"
        aria-label={tr('เลือกภาษาของระบบ', 'Select interface language', '选择界面语言')}
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
      >
        {SUPPORTED_LOCALES.map((code) => {
          const meta = LOCALE_META[code];
          const active = locale === code;
          return (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => handleSelect(code)}
              className={`btn-interactive flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left ${
                active
                  ? 'border-indigo-500/80 bg-indigo-50/90 text-indigo-950 shadow-xs ring-1 ring-indigo-500/20 dark:border-indigo-400/60 dark:bg-indigo-500/15 dark:text-indigo-100'
                  : 'border-slate-200/90 bg-white/80 text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/90 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-slate-600'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-6 min-w-8 items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${
                      active
                        ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {meta.shortLabel}
                  </span>
                  <span className="text-sm font-bold">{meta.nativeName}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {meta.calendarNote}
                </div>
              </div>
              {active && (
                <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const activeMeta = LOCALE_META[locale];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        id="myhub-language-switcher"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tr('เปลี่ยนภาษา', 'Change language', '切换语言')}
        title={tr('เปลี่ยนภาษา (ไทย / English / 简体中文)', 'Change language (TH / EN / ZH)', '切换语言（泰语 / 英语 / 简体中文）')}
        className={`btn-interactive group inline-flex h-9 shrink-0 whitespace-nowrap items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold shadow-2xs ${
          open
            ? 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
            : 'border-slate-200/90 bg-white/85 text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-200 dark:hover:border-slate-600'
        }`}
      >
        <Languages className="h-3.5 w-3.5 shrink-0 opacity-80" />
        <span className="text-[11px] font-bold tracking-wide">
          {activeMeta.shortLabel}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={tr('ตัวเลือกภาษา', 'Language options', '语言选项')}
          className="animate-popover-enter surface-glass absolute right-0 z-40 mt-2 w-44 rounded-2xl border border-slate-200/90 p-1.5 shadow-2xl shadow-slate-900/15 dark:border-slate-800 dark:shadow-black/50"
        >
          {SUPPORTED_LOCALES.map((code) => {
            const meta = LOCALE_META[code];
            const active = locale === code;
            return (
              <button
                key={code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => handleSelect(code)}
                className={`btn-interactive flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'text-slate-700 hover:bg-slate-100/90 dark:text-slate-200 dark:hover:bg-slate-800/80'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex h-5 min-w-7 items-center justify-center rounded px-1 text-[10px] font-bold ${
                      active
                        ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {meta.shortLabel}
                  </span>
                  <span className="font-semibold truncate">{meta.nativeName}</span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
