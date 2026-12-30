'use client';

import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'neutral';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible confirmation dialog that opens as a Bottom Sheet on mobile PWA
 * and a centered modal on desktop. Replaces native window.confirm().
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { tr } = useLanguage();
  const effectiveConfirmLabel = confirmLabel ?? tr('ยืนยัน', 'Confirm', '确认');
  const effectiveCancelLabel = cancelLabel ?? tr('ยกเลิก', 'Cancel', '取消');
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const frameId = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(frameId);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const iconBgClass =
    tone === 'danger'
      ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'
        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200';

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/20 hover:bg-rose-700'
      : tone === 'warning'
        ? 'bg-amber-600 text-white shadow-sm shadow-amber-600/20 hover:bg-amber-700'
        : 'bg-slate-900 text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white';

  const Icon = tone === 'danger' ? Trash2 : AlertTriangle;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className="animate-fade-in fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="animate-sheet-enter w-full rounded-t-3xl border border-b-0 border-slate-200/90 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl shadow-slate-900/25 sm:max-w-md sm:rounded-3xl sm:border-b sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        {/* Mobile bottom-sheet grab handle */}
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden dark:bg-slate-700"
        />

        <div className="flex items-start gap-3.5">
          <span
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${iconBgClass}`}
          >
            <Icon className="h-5 w-5" />
          </span>

          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="text-base font-bold leading-snug text-slate-900 dark:text-slate-50"
            >
              {title}
            </h3>
            {description && (
              <p
                id={descId}
                className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400"
              >
                {description}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={tr('ปิดหน้าต่าง', 'Close dialog', '关闭对话框')}
            className="btn-interactive -mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="btn-interactive inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:h-9 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {effectiveCancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`btn-interactive inline-flex h-10 items-center justify-center rounded-xl px-4 text-xs font-semibold disabled:opacity-50 sm:h-9 ${confirmBtnClass}`}
          >
            {busy
              ? tr('กำลังดำเนินการ...', 'Processing...', '处理中...')
              : effectiveConfirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
