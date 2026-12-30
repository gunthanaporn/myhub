'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useLanguage } from './LanguageProvider';
import { usePrivacy } from './PrivacyProvider';

export function PrivacyToggle() {
  const { isPrivate, togglePrivacy } = usePrivacy();
  const { tr } = useLanguage();

  return (
    <button
      type="button"
      id="myhub-privacy-toggle"
      onClick={togglePrivacy}
      aria-pressed={isPrivate}
      aria-label={
        isPrivate
          ? tr('แสดงตัวเลขการเงิน', 'Show financial amounts', '显示金额')
          : tr('ซ่อนตัวเลขการเงิน', 'Hide financial amounts', '隐藏金额')
      }
      title={
        isPrivate
          ? tr(
              'กำลังซ่อนตัวเลขการเงิน (กดเพื่อแสดง)',
              'Financial amounts are hidden (click to show)',
              '金额已隐藏（点击显示）'
            )
          : tr('ซ่อนตัวเลขการเงิน', 'Hide financial amounts', '隐藏金额')
      }
      className={`btn-interactive group relative inline-flex h-9 shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold shadow-2xs ${
        isPrivate
          ? 'w-9 px-0 xl:w-auto xl:px-2.5 border-amber-300/90 bg-amber-50/90 text-amber-800 hover:bg-amber-100/80 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25'
          : 'w-9 px-0 border-slate-200/90 bg-white/85 text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-100'
      }`}
    >
      {isPrivate ? (
        <>
          <EyeOff className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-105" />
          <span className="hidden xl:inline">{tr('ซ่อนยอด', 'Hidden', '已隐藏')}</span>
        </>
      ) : (
        <Eye className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110" />
      )}
    </button>
  );
}
