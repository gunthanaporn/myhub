'use client';

import { Moon, Sun } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { useTheme } from './ThemeProvider';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const { tr } = useLanguage();
  const isDark = theme === 'dark';

  const label = isDark
    ? tr('สลับเป็นโหมดสว่าง', 'Switch to light mode', '切换为浅色模式')
    : tr('สลับเป็นโหมดมืด', 'Switch to dark mode', '切换为深色模式');

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className="btn-interactive group relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 shadow-2xs hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-100"
    >
      {isDark ? (
        <Sun className="h-4 w-4 transition-transform duration-300 ease-out group-hover:rotate-45 group-hover:scale-110" />
      ) : (
        <Moon className="h-4 w-4 transition-transform duration-300 ease-out group-hover:-rotate-12 group-hover:scale-110" />
      )}
    </button>
  );
}
