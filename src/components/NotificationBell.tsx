'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowRight,
  Bell,
  Building2,
  CalendarClock,
  Car,
  CheckCircle2,
  ExternalLink,
  Landmark,
  Settings,
} from 'lucide-react';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import { createDefaultMockState } from '@/lib/condoloan/mock-data';
import {
  CONDOLOAN_STORAGE_KEY,
  validateAndNormalizeState,
} from '@/lib/condoloan/storage';
import {
  evaluateCondoLoanHubAlerts,
  HUB_ALERTS_UPDATED_EVENT,
  readAcknowledgedAlertIds,
  sortHubAlerts,
  summarizeHubAlerts,
  type HubAlert,
  type HubAlertsBundle,
  type HubAlertSource,
} from '@/lib/hub-alerts';
import { useLanguage } from './LanguageProvider';

interface NotificationBellProps {
  mode: 'preview' | 'authenticated';
  initialAlerts?: HubAlertsBundle;
  userId?: string | null;
}

function getSourceIcon(source: HubAlertSource) {
  if (source === 'condo-loan') {
    return {
      Icon: Landmark,
      bg: 'bg-teal-600 text-white',
    };
  }
  if (source === 'gunkey-condo') {
    return {
      Icon: Building2,
      bg: 'bg-emerald-600 text-white',
    };
  }
  if (source === 'carfleet') {
    return {
      Icon: Car,
      bg: 'bg-sky-600 text-white',
    };
  }
  return {
    Icon: CalendarClock,
    bg: 'bg-indigo-600 text-white',
  };
}

export function NotificationBell({
  mode,
  initialAlerts,
  userId,
}: NotificationBellProps) {
  const pathname = usePathname();
  const { locale, intlLocale, tr } = useLanguage();
  const [open, setOpen] = useState(false);
  const [bundle, setBundle] = useState<HubAlertsBundle | null>(initialAlerts ?? null);
  const [ackedIds, setAckedIds] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const todayIso = bundle?.todayIso ?? getBangkokTodayIso();
  const isActivePage = pathname.startsWith('/notifications');

  const formatThb = (amount: number) =>
    new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 0 }).format(
      Math.round(amount)
    );

  const formatTimingPill = (alert: HubAlert): string => {
    if (alert.timing === 'overdue') {
      const days = alert.daysUntil !== null ? Math.abs(alert.daysUntil) : null;
      return days && days > 0
        ? tr(`เลย ${days} วัน`, `${days}d overdue`, `逾期${days}天`)
        : tr('เลยกำหนด', 'Overdue', '已逾期');
    }
    if (alert.timing === 'today') {
      return tr('วันนี้', 'Today', '今天');
    }
    if (alert.daysUntil !== null && alert.daysUntil === 1) {
      return tr('พรุ่งนี้', 'Tomorrow', '明天');
    }
    if (alert.daysUntil !== null && alert.daysUntil > 1) {
      return tr(
        `อีก ${alert.daysUntil} วัน`,
        `In ${alert.daysUntil}d`,
        `${alert.daysUntil}天后`
      );
    }
    return tr('รอดำเนินการ', 'Action needed', '待处理');
  };

  const loadPreviewAlerts = useCallback((): HubAlertsBundle => {
    const day = getBangkokTodayIso();
    let loanState = createDefaultMockState(locale);
    try {
      const scopedKey = userId
        ? `${CONDOLOAN_STORAGE_KEY}:${userId}`
        : CONDOLOAN_STORAGE_KEY;
      const raw =
        window.localStorage.getItem(scopedKey) ??
        window.localStorage.getItem(CONDOLOAN_STORAGE_KEY);
      if (raw) {
        const parsed = validateAndNormalizeState(JSON.parse(raw));
        if (parsed) loanState = parsed;
      }
    } catch {
      // Fall back to default mock state
    }
    const alerts = sortHubAlerts(evaluateCondoLoanHubAlerts(loanState, day, locale));
    return {
      generatedAt: new Date().toISOString(),
      todayIso: day,
      alerts,
      summary: summarizeHubAlerts(alerts),
      pushLogs: [],
      sources: {
        condoLoan: 'preview',
        gunkey: 'preview',
        subtrack: 'preview',
        carfleet: 'preview',
      },
    };
  }, [locale, userId]);

  const fetchAlerts = useCallback(async () => {
    if (mode === 'preview') {
      setBundle(loadPreviewAlerts());
      return;
    }
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as HubAlertsBundle;
        setBundle(data);
      }
    } catch {
      // Ignore transient network errors in header bell
    }
  }, [mode, loadPreviewAlerts]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      if (initialAlerts) {
        setBundle(initialAlerts);
        setAckedIds(readAcknowledgedAlertIds(initialAlerts.todayIso));
      } else {
        setAckedIds(readAcknowledgedAlertIds(getBangkokTodayIso()));
        void fetchAlerts();
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [initialAlerts, fetchAlerts]);

  useEffect(() => {
    const syncAlerts = () => {
      const day = getBangkokTodayIso();
      setAckedIds(readAcknowledgedAlertIds(day));
      void fetchAlerts();
    };
    const onStorage = (event: StorageEvent) => {
      if (
        !event.key ||
        event.key.startsWith('myhub-alerts-ack:') ||
        event.key.startsWith(CONDOLOAN_STORAGE_KEY)
      ) {
        syncAlerts();
      }
    };
    window.addEventListener(HUB_ALERTS_UPDATED_EVENT, syncAlerts);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(HUB_ALERTS_UPDATED_EVENT, syncAlerts);
      window.removeEventListener('storage', onStorage);
    };
  }, [fetchAlerts]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  const unackedAlerts = useMemo(() => {
    const all = bundle?.alerts ?? [];
    if (ackedIds.length === 0) return all;
    const ackSet = new Set(ackedIds);
    return all.filter((alert) => !ackSet.has(alert.id));
  }, [bundle, ackedIds]);

  const badgeTone = useMemo(() => {
    if (unackedAlerts.some((a) => a.severity === 'urgent')) {
      return 'bg-rose-600 text-white';
    }
    if (unackedAlerts.some((a) => a.severity === 'warning')) {
      return 'bg-amber-500 text-white';
    }
    return 'bg-sky-600 text-white';
  }, [unackedAlerts]);

  const previewAlerts = unackedAlerts.slice(0, 5);
  const count = unackedAlerts.length;
  const badgeText = count > 99 ? '99+' : String(count);

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      setAckedIds(readAcknowledgedAlertIds(todayIso));
      void fetchAlerts();
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        id="hub-notification-bell-btn"
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={
          count > 0
            ? tr(
                `แจ้งเตือนสำคัญ (${count} รายการ)`,
                `Important alerts (${count})`,
                `重要提醒（${count} 项）`
              )
            : tr('แจ้งเตือน', 'Notifications', '通知中心')
        }
        title={tr('ศูนย์รวมแจ้งเตือน', 'Alerts Center', '通知中心')}
        className={`btn-interactive relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${
          open || isActivePage
            ? 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
            : 'border-slate-200/90 bg-white/85 text-slate-700 hover:border-slate-300 hover:text-slate-950 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-200 dark:hover:border-slate-600'
        }`}
      >
        <Bell className="h-4 w-4 shrink-0" />
        {count > 0 && (
          <span
            className={`absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums shadow-sm ring-2 ring-white dark:ring-slate-950 ${badgeTone}`}
          >
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={tr('แจ้งเตือนสำคัญ', 'Important Alerts', '重要提醒')}
          className="animate-popover-enter surface-glass fixed inset-x-3 top-[4.25rem] z-40 overflow-hidden rounded-2xl border border-slate-200/90 shadow-2xl shadow-slate-900/15 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[380px] dark:border-slate-800 dark:shadow-black/50"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {tr('แจ้งเตือนสำคัญ', 'Important Alerts', '重要提醒')}
              </span>
              {count > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${badgeTone}`}
                >
                  {count}
                </span>
              )}
            </div>
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              {tr('ดูทั้งหมด', 'View all', '查看全部')}
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="max-h-[360px] overflow-y-auto p-2">
            {previewAlerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <p className="mt-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {tr(
                    'ทุกแอปเรียบร้อย ไม่มีรายการค้างวันนี้',
                    'All caught up — no pending alerts today',
                    '一切就绪，今日暂无待处理提醒'
                  )}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {tr(
                    'เปิดศูนย์แจ้งเตือนเพื่อดูรายการที่รับทราบแล้วหรือประวัติ Web Push',
                    'Open the Alerts Center for acknowledged items and Web Push history.',
                    '打开通知中心查看已确认事项及 Web Push 历史记录。'
                  )}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {previewAlerts.map((alert) => {
                  const { Icon, bg } = getSourceIcon(alert.source);
                  const pillTone =
                    alert.severity === 'urgent'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                      : alert.severity === 'warning'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                        : 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300';

                  const rowContent = (
                    <div className="group flex items-start gap-2.5 rounded-xl p-2.5 transition-colors hover:bg-slate-100/90 dark:hover:bg-slate-800/80">
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-2xs ${bg}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="line-clamp-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {alert.title}
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${pillTone}`}
                          >
                            {formatTimingPill(alert)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">{alert.sourceName}</span>
                          {alert.amountThb !== null && (
                            <span className="privacy-sensitive shrink-0 font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                              ฿{formatThb(alert.amountThb)}
                            </span>
                          )}
                        </div>
                      </div>
                      {alert.external && alert.href && (
                        <ExternalLink className="mt-1 h-3 w-3 shrink-0 text-slate-400" />
                      )}
                    </div>
                  );

                  if (!alert.href) {
                    return <div key={alert.id}>{rowContent}</div>;
                  }
                  if (alert.external) {
                    return (
                      <a
                        key={alert.id}
                        href={alert.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setOpen(false)}
                      >
                        {rowContent}
                      </a>
                    );
                  }
                  return (
                    <Link
                      key={alert.id}
                      href={alert.href}
                      onClick={() => setOpen(false)}
                    >
                      {rowContent}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 bg-slate-50/70 px-3 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-900/60">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="btn-interactive inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
            >
              {tr('เปิดศูนย์แจ้งเตือนทั้งหมด', 'Open Alerts Center', '打开通知中心')}
            </Link>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              {tr('ตั้งค่า Push', 'Push Settings', '推送设置')}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
