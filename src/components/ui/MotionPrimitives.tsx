'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

/**
 * Tracks user's `prefers-reduced-motion: reduce` preference safely without SSR mismatch.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    const frameId = window.requestAnimationFrame(sync);
    mq.addEventListener('change', sync);
    return () => {
      window.cancelAnimationFrame(frameId);
      mq.removeEventListener('change', sync);
    };
  }, []);

  return reduced;
}

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
  sensitive?: boolean;
  format?: (val: number) => string;
}

/**
 * Smoothly interpolates KPI statistics on mount and updates with zero layout shift
 * (uses tabular-nums and respects `prefers-reduced-motion`).
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  duration = 380,
  className,
  sensitive,
  format,
}: AnimatedNumberProps) {
  const { intlLocale } = useLanguage();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const reducedMotion = usePrefersReducedMotion();
  const [displayValue, setDisplayValue] = useState(safeTarget);
  const prevTargetRef = useRef<number | null>(null);
  const isSensitive =
    sensitive ??
    (prefix.includes('฿') ||
      suffix.includes('บาท') ||
      suffix.includes('THB') ||
      suffix.includes('泰铢'));

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      const frame = window.requestAnimationFrame(() => setDisplayValue(safeTarget));
      prevTargetRef.current = safeTarget;
      return () => window.cancelAnimationFrame(frame);
    }

    const isInitial = prevTargetRef.current === null;
    // Start subtle initial count-up at 82% of value so digit count stays stable (zero width jitter)
    const from = isInitial ? safeTarget * 0.82 : prevTargetRef.current!;
    prevTargetRef.current = safeTarget;

    if (Math.abs(safeTarget - from) < 0.001) {
      const frame = window.requestAnimationFrame(() => setDisplayValue(safeTarget));
      return () => window.cancelAnimationFrame(frame);
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Ease-out quartic for crisp, decelerating SaaS metric feel
      const eased = 1 - Math.pow(1 - progress, 4);
      const next = from + (safeTarget - from) * eased;
      setDisplayValue(progress >= 1 ? safeTarget : next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeTarget, duration, reducedMotion]);

  const formatted = format
    ? format(displayValue)
    : new Intl.NumberFormat(intlLocale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(displayValue);

  const classes = [
    'tabular-nums',
    isSensitive ? 'privacy-sensitive' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

interface RevealProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

/**
 * Performant scroll-reveal wrapper powered by IntersectionObserver.
 * Reserves layout dimensions immediately (zero CLS) and disables motion for reduced-motion users.
 */
export function Reveal({ children, className = '', delay = 0 }: RevealProps) {
  const reducedMotion = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (reducedMotion || typeof IntersectionObserver === 'undefined') {
      const id = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(id);
    }

    const node = ref.current;
    if (!node) return;

    // Immediately reveal elements already within or near viewport to avoid flash on initial paint
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.98) {
      const id = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(id);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [reducedMotion]);

  const shown = reducedMotion || visible;

  return (
    <div
      ref={ref}
      style={
        reducedMotion
          ? undefined
          : {
              transitionProperty: 'opacity, transform',
              transitionDuration: '340ms',
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              transitionDelay: `${Math.min(delay, 320)}ms`,
              opacity: shown ? 1 : 0,
              transform: shown ? 'none' : 'translate3d(0, 12px, 0)',
            }
      }
      className={className}
    >
      {children}
    </div>
  );
}

interface FloatingToastProps {
  message: string | null;
  tone?: 'ok' | 'error' | 'info';
  onClose?: () => void;
}

/**
 * Floating glassmorphic toast notification with entrance animation and zero layout shift.
 */
export function FloatingToast({
  message,
  tone = 'ok',
  onClose,
}: FloatingToastProps) {
  const { tr } = useLanguage();
  if (!message) return null;

  const toneStyle =
    tone === 'error'
      ? 'border-rose-300/80 bg-rose-50/92 text-rose-950 dark:border-rose-800/80 dark:bg-rose-950/90 dark:text-rose-100'
      : tone === 'info'
        ? 'border-sky-300/80 bg-sky-50/92 text-sky-950 dark:border-sky-800/80 dark:bg-sky-950/90 dark:text-sky-100'
        : 'border-emerald-300/80 bg-white/95 text-slate-900 dark:border-emerald-800/70 dark:bg-slate-900/95 dark:text-slate-100';

  const Icon =
    tone === 'error' ? AlertCircle : tone === 'info' ? Info : CheckCircle2;
  const iconColor =
    tone === 'error'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'info'
        ? 'text-sky-600 dark:text-sky-400'
        : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 flex justify-center md:inset-x-auto md:right-6 md:bottom-6 md:justify-end"
    >
      <div
        className={`animate-toast-enter pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-xl shadow-slate-900/12 backdrop-blur-xl dark:shadow-black/50 ${toneStyle}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
        <span className="leading-snug">{message}</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('ปิดการแจ้งเตือน', 'Dismiss notification', '关闭通知')}
            className="btn-interactive ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-current/60 hover:bg-black/5 hover:text-current dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
