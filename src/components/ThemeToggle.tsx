'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from './ThemeProvider';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
      title={isDark ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
      className="btn-interactive group relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white/85 text-slate-600 shadow-2xs hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-600 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-300 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
    >
      {isDark ? (
        <Sun className="h-4 w-4 transition-transform duration-300 ease-out group-hover:rotate-45 group-hover:scale-110" />
      ) : (
        <Moon className="h-4 w-4 transition-transform duration-300 ease-out group-hover:-rotate-12 group-hover:scale-110" />
      )}
    </button>
  );
}
