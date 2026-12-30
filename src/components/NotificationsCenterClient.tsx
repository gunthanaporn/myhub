'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BellRing,
  Building2,
  CalendarClock,
  Car,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Landmark,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
} from 'lucide-react';
import { formatThaiDate, getBangkokTodayIso } from '@/lib/condoloan/dates';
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
  writeAcknowledgedAlertIds,
  type HubAlert,
  type HubAlertsBundle,
  type HubAlertSeverity,
  type HubAlertSource,
  type HubSourceStatus,
} from '@/lib/hub-alerts';
import { getIntlLocale, type Locale } from '@/lib/i18n/types';
import { useLanguage } from './LanguageProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { FloatingToast } from './ui/MotionPrimitives';

interface NotificationsCenterClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  initialBundle: HubAlertsBundle;
}

type MainTab = 'alerts' | 'history';
type SourceFilter = 'all' | HubAlertSource;
type SeverityFilter = 'all' | HubAlertSeverity;

function formatBangkokTime(isoTimestamp: string, locale: Locale): string {
  const parsed = new Date(isoTimestamp);
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = timeParts.find((p) => p.type === 'hour')?.value ?? '00';
  const m = timeParts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h}:${m}${locale === 'th' ? ' น.' : ''}`;
}

function formatBangkokDateTime(isoTimestamp: string, intlLocale: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;
  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function getSourceMeta(source: HubAlertSource) {
  if (source === 'condo-loan') {
    return {
      label: 'CondoLoan Tracker',
      shortLabel: 'CondoLoan',
      Icon: Landmark,
      iconBg: 'bg-teal-600 text-white',
      chip: 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300',
    };
  }
  if (source === 'gunkey-condo') {
    return {
      label: 'GunKey Condo',
      shortLabel: 'GunKey',
      Icon: Building2,
      iconBg: 'bg-emerald-600 text-white',
      chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    };
  }
  if (source === 'carfleet') {
    return {
      label: 'CarFleet',
      shortLabel: 'CarFleet',
      Icon: Car,
      iconBg: 'bg-sky-600 text-white',
      chip: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    };
  }
  return {
    label: 'SubTrack',
    shortLabel: 'SubTrack',
    Icon: CalendarClock,
    iconBg: 'bg-indigo-600 text-white',
    chip: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  };
}

export function NotificationsCenterClient({
  mode,
  userId,
  initialBundle,
}: NotificationsCenterClientProps) {
  const { locale, intlLocale, tr } = useLanguage();
  const [bundle, setBundle] = useState<HubAlertsBundle>(initialBundle);
  const [ackedIds, setAckedIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>('alerts');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [showAcked, setShowAcked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const formatThb = (value: number) =>
    new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 0 }).format(
      Math.round(value)
    );

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  }, []);

  const buildPreviewBundle = useCallback((): HubAlertsBundle => {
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
      // Ignore corrupt localStorage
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

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const today = initialBundle.todayIso || getBangkokTodayIso();
      setAckedIds(readAcknowledgedAlertIds(today));
      if (mode === 'preview' || initialBundle.sources.condoLoan === 'preview') {
        if (mode === 'preview') {
          setBundle(buildPreviewBundle());
        } else {
          const day = initialBundle.todayIso || getBangkokTodayIso();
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
            // Ignore corrupt localStorage
          }
          const loanAlerts = evaluateCondoLoanHubAlerts(loanState, day, locale);
          const otherAlerts = initialBundle.alerts.filter(
            (a) => a.source !== 'condo-loan'
          );
          const merged = sortHubAlerts([...loanAlerts, ...otherAlerts]);
          setBundle({
            ...initialBundle,
            alerts: merged,
            summary: summarizeHubAlerts(merged),
          });
        }
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [mode, userId, locale, initialBundle, buildPreviewBundle]);

  useEffect(() => {
    const onUpdated = () => {
      setAckedIds(readAcknowledgedAlertIds(bundle.todayIso));
    };
    window.addEventListener(HUB_ALERTS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(HUB_ALERTS_UPDATED_EVENT, onUpdated);
  }, [bundle.todayIso]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (mode === 'preview') {
        setBundle(buildPreviewBundle());
        setAckedIds(readAcknowledgedAlertIds(getBangkokTodayIso()));
        flashNotice(tr('อัปเดตรายการแจ้งเตือนแล้ว', 'Alerts refreshed', '提醒已更新'));
        return;
      }

      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as HubAlertsBundle;
        setBundle(data);
        setAckedIds(readAcknowledgedAlertIds(data.todayIso));
        flashNotice(tr('อัปเดตรายการแจ้งเตือนแล้ว', 'Alerts refreshed', '提醒已更新'));
      } else {
        flashNotice(
          tr(
            'ไม่สามารถรีเฟรชข้อมูลได้ในขณะนี้',
            'Unable to refresh alerts right now',
            '暂时无法刷新提醒'
          )
        );
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleAck = (alertId: string) => {
    const isAcked = ackedIds.includes(alertId);
    const next = isAcked
      ? ackedIds.filter((id) => id !== alertId)
      : [...ackedIds, alertId];
    setAckedIds(next);
    writeAcknowledgedAlertIds(bundle.todayIso, next);
    flashNotice(
      isAcked
        ? tr('คืนค่ารายการแจ้งเตือนแล้ว', 'Alert restored', '已恢复该提醒')
        : tr('รับทราบรายการนี้สำหรับวันนี้แล้ว', 'Acknowledged for today', '今日已确认')
    );
  };

  const handleResetAllAcks = () => {
    setAckedIds([]);
    writeAcknowledgedAlertIds(bundle.todayIso, []);
    flashNotice(
      tr('แสดงรายการแจ้งเตือนทั้งหมดกลับมาแล้ว', 'All acknowledged alerts restored', '已恢复所有已确认提醒')
    );
  };

  const handleClearPushLogs = async () => {
    setClearingLogs(true);
    try {
      const res = await fetch('/api/notifications', { method: 'DELETE' });
      if (res.ok) {
        setBundle((prev) => ({ ...prev, pushLogs: [] }));
        setConfirmClearLogs(false);
        flashNotice(tr('ล้างประวัติ Web Push แล้ว', 'Push history cleared', '已清空推送历史'));
      } else {
        flashNotice(
          tr('ล้างประวัติไม่สำเร็จ', 'Failed to clear push history', '清空历史失败')
        );
      }
    } finally {
      setClearingLogs(false);
    }
  };

  const ackSet = useMemo(() => new Set(ackedIds), [ackedIds]);

  const activeAlerts = useMemo(
    () => bundle.alerts.filter((alert) => !ackSet.has(alert.id)),
    [bundle.alerts, ackSet]
  );

  const ackedCount = useMemo(
    () => bundle.alerts.filter((alert) => ackSet.has(alert.id)).length,
    [bundle.alerts, ackSet]
  );

  const kpiCounts = useMemo(() => {
    const urgent = activeAlerts.filter(
      (a) => a.severity === 'urgent' || a.timing === 'overdue' || a.timing === 'today'
    ).length;
    const warning = activeAlerts.filter(
      (a) => a.severity === 'warning' && a.timing !== 'overdue' && a.timing !== 'today'
    ).length;
    const info = activeAlerts.filter((a) => a.severity === 'info').length;
    return { urgent, warning, info };
  }, [activeAlerts]);

  const baseForFiltering = showAcked ? bundle.alerts : activeAlerts;

  const sourceCounts = useMemo(() => {
    const counts: Record<SourceFilter, number> = {
      all: baseForFiltering.length,
      'condo-loan': 0,
      'gunkey-condo': 0,
      carfleet: 0,
      subtrack: 0,
    };
    for (const a of baseForFiltering) {
      counts[a.source] += 1;
    }
    return counts;
  }, [baseForFiltering]);

  const filteredAlerts = useMemo(() => {
    return baseForFiltering.filter((alert) => {
      if (sourceFilter !== 'all' && alert.source !== sourceFilter) return false;
      if (severityFilter !== 'all' && alert.severity !== severityFilter) return false;
      return true;
    });
  }, [baseForFiltering, sourceFilter, severityFilter]);

  const groupedAlerts = useMemo(() => {
    const urgentGroup: HubAlert[] = [];
    const warningGroup: HubAlert[] = [];
    const infoGroup: HubAlert[] = [];

    for (const alert of filteredAlerts) {
      if (alert.severity === 'urgent') {
        urgentGroup.push(alert);
      } else if (alert.severity === 'warning') {
        warningGroup.push(alert);
      } else {
        infoGroup.push(alert);
      }
    }

    return [
      {
        id: 'urgent',
        title: tr(
          'เลยกำหนด & ครบกำหนดวันนี้',
          'Overdue & Due Today',
          '逾期与今日到期'
        ),
        tone: 'rose' as const,
        items: urgentGroup,
      },
      {
        id: 'warning',
        title: tr(
          'ใกล้ครบกำหนด & รอดำเนินการ',
          'Due Soon & Action Needed',
          '即将到期与待处理'
        ),
        tone: 'amber' as const,
        items: warningGroup,
      },
      {
        id: 'info',
        title: tr('แจ้งเตือนล่วงหน้า', 'Upcoming Notices', '提前提醒'),
        tone: 'sky' as const,
        items: infoGroup,
      },
    ].filter((g) => g.items.length > 0);
  }, [filteredAlerts, tr]);

  const formatTimingPill = (alert: HubAlert): string => {
    if (alert.timing === 'overdue') {
      const days = alert.daysUntil !== null ? Math.abs(alert.daysUntil) : null;
      return days && days > 0
        ? tr(`เลยกำหนด ${days} วัน`, `${days}d overdue`, `逾期 ${days} 天`)
        : tr('เลยกำหนด', 'Overdue', '已逾期');
    }
    if (alert.timing === 'today') {
      return tr('ครบกำหนดวันนี้', 'Due today', '今日到期');
    }
    if (alert.daysUntil !== null && alert.daysUntil === 1) {
      return tr('พรุ่งนี้', 'Tomorrow', '明天');
    }
    if (alert.daysUntil !== null && alert.daysUntil > 1) {
      return tr(
        `อีก ${alert.daysUntil} วัน`,
        `In ${alert.daysUntil}d`,
        `${alert.daysUntil} 天后`
      );
    }
    return tr('รอดำเนินการ', 'Action needed', '待处理');
  };

  const renderSourceStatusPill = (label: string, status: HubSourceStatus) => {
    const tone =
      status === 'ready'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
        : status === 'preview'
          ? 'bg-amber-50 text-amber-800 border-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
          : 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    const statusText =
      status === 'ready'
        ? tr('เชื่อมต่อแล้ว', 'Connected', '已连接')
        : status === 'preview'
          ? tr('โหมดทดลอง', 'Preview', '预览模式')
          : status === 'unconfigured'
            ? tr('ยังไม่ตั้งค่า', 'Unconfigured', '未配置')
            : tr('ผิดพลาด', 'Error', '异常');
    const dot =
      status === 'ready'
        ? 'bg-emerald-500'
        : status === 'preview'
          ? 'bg-amber-500'
          : 'bg-rose-500';

    return (
      <span
        key={label}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        <span>{label}</span>
        <span className="opacity-75">· {statusText}</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <FloatingToast message={notice} onClose={() => setNotice(null)} />

      <ConfirmDialog
        open={confirmClearLogs}
        title={tr(
          'ล้างประวัติการส่ง Web Push ทั้งหมด?',
          'Clear all Web Push delivery history?',
          '确认清空所有 Web Push 发送历史？'
        )}
        description={tr(
          'การล้างประวัติจะลบรายการบันทึกในฐานข้อมูล และอาจทำให้แจ้งเตือนรอบวันนี้ถูกส่งซ้ำหาก Cron ทำงานอีกครั้ง',
          'Clearing delivery logs removes sent history from the database and could allow today’s reminders to send again if cron runs.',
          '清空历史记录会删除数据库中的发送日志，若定时任务再次运行可能会导致今日提醒重复发送。'
        )}
        confirmLabel={tr('ล้างประวัติ', 'Clear History', '清空历史')}
        busy={clearingLogs}
        onConfirm={() => void handleClearPushLogs()}
        onCancel={() => setConfirmClearLogs(false)}
      />

      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            href="/"
            className="group inline-flex items-center gap-1 text-xs font-semibold text-teal-700 transition-colors hover:text-teal-800 dark:text-teal-400"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
            {tr('กลับหน้า MyHub', 'Back to MyHub', '返回 MyHub')}
          </Link>
          <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950">
              <BellRing className="h-5 w-5" />
            </span>
            <span>{tr('ศูนย์รวมแจ้งเตือน', 'Alerts Center', '通知中心')}</span>
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {tr(
              `รวมทุกแจ้งเตือนสำคัญจาก CondoLoan, GunKey, CarFleet และ SubTrack · อัปเดตล่าสุด `,
              `All important alerts from CondoLoan, GunKey, CarFleet, and SubTrack · Updated `,
              `汇总 CondoLoan、GunKey、CarFleet 与 SubTrack 的全部重要提醒 · 最近更新 `
            )}
            <span className="tabular-nums">
              {formatBangkokTime(bundle.generatedAt, locale)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 text-xs font-semibold text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-white disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-slate-600"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing
              ? tr('กำลังอัปเดต...', 'Refreshing...', '刷新中...')
              : tr('รีเฟรช', 'Refresh', '刷新')}
          </button>
          <Link
            href="/settings"
            className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            <Settings className="h-3.5 w-3.5" />
            {tr('ตั้งค่า Push', 'Push Settings', '推送设置')}
          </Link>
        </div>
      </section>

      {/* 4 KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <span>{tr('เร่งด่วน / วันนี้', 'Urgent / Today', '紧急 / 今日')}</span>
            <AlertCircle className="h-4 w-4 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-slate-50">
            {kpiCounts.urgent}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {tr('เลยกำหนดหรือถึงกำหนดวันนี้', 'Overdue or due today', '已逾期或今日到期')}
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
            <span>{tr('ใกล้ครบกำหนด', 'Due Soon / Action', '即将到期 / 待办')}</span>
            <AlertTriangle className="h-4 w-4 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-slate-50">
            {kpiCounts.warning}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {tr('ควรดำเนินการเร็วๆ นี้', 'Needs attention soon', '需要近期处理')}
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
            <span>{tr('แจ้งเตือนล่วงหน้า', 'Upcoming', '提前提醒')}</span>
            <Clock className="h-4 w-4 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-slate-50">
            {kpiCounts.info}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {tr('วางแผนล่วงหน้าได้สบาย', 'Early heads-up items', '可提前安排事项')}
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <span>{tr('รับทราบแล้ววันนี้', 'Acknowledged Today', '今日已确认')}</span>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900 sm:text-3xl dark:text-slate-50">
            {ackedCount}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {tr('ซ่อนชั่วคราวเฉพาะวันนี้', 'Muted for today only', '仅今日暂隐藏')}
          </p>
        </div>
      </section>

      {/* Main Tabs + Source Status */}
      <section className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/85 p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900/85">
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`btn-interactive inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 ${
              activeTab === 'alerts'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            <span>
              {tr(
                `แจ้งเตือนที่ต้องติดตาม (${activeAlerts.length})`,
                `Live Alerts (${activeAlerts.length})`,
                `实时提醒 (${activeAlerts.length})`
              )}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`btn-interactive inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 ${
              activeTab === 'history'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>
              {tr(
                `ประวัติ Web Push (${bundle.pushLogs.length})`,
                `Web Push History (${bundle.pushLogs.length})`,
                `推送历史 (${bundle.pushLogs.length})`
              )}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {renderSourceStatusPill('CondoLoan', bundle.sources.condoLoan)}
          {renderSourceStatusPill('GunKey', bundle.sources.gunkey)}
          {renderSourceStatusPill('CarFleet', bundle.sources.carfleet)}
          {renderSourceStatusPill('SubTrack', bundle.sources.subtrack)}
        </div>
      </section>

      {activeTab === 'alerts' ? (
        <section className="space-y-5">
          {/* Filters */}
          <div className="surface-card flex flex-col gap-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: tr('ทั้งหมด', 'All Apps', '全部应用') },
                    { id: 'condo-loan', label: 'CondoLoan Tracker' },
                    { id: 'gunkey-condo', label: 'GunKey Condo' },
                    { id: 'carfleet', label: 'CarFleet' },
                    { id: 'subtrack', label: 'SubTrack' },
                  ] as Array<{ id: SourceFilter; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSourceFilter(item.id)}
                    className={`btn-interactive rounded-xl px-3 py-1.5 text-xs font-semibold tabular-nums ${
                      sourceFilter === item.id
                        ? 'bg-slate-900 text-white shadow-2xs dark:bg-slate-100 dark:text-slate-950'
                        : 'bg-slate-100/90 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700/80'
                    }`}
                  >
                    {item.label} ({sourceCounts[item.id]})
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAcked((prev) => !prev)}
                  className={`btn-interactive inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    showAcked
                      ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                  {tr(
                    `แสดงที่รับทราบแล้ว (${ackedCount})`,
                    `Show acknowledged (${ackedCount})`,
                    `显示已确认 (${ackedCount})`
                  )}
                </button>
                {ackedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllAcks}
                    className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {tr('คืนค่าทั้งหมด', 'Restore all', '全部恢复')}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800/80">
              <span className="mr-1 text-[11px] font-semibold text-slate-400">
                {tr('ระดับความสำคัญ:', 'Priority:', '优先级：')}
              </span>
              {(
                [
                  { id: 'all', label: tr('ทุกระดับ', 'All', '全部') },
                  { id: 'urgent', label: tr('เร่งด่วน', 'Urgent', '紧急') },
                  { id: 'warning', label: tr('ควรติดตาม', 'Warning', '关注') },
                  { id: 'info', label: tr('ล่วงหน้า', 'Upcoming', '提醒') },
                ] as Array<{ id: SeverityFilter; label: string }>
              ).map((sev) => (
                <button
                  key={sev.id}
                  type="button"
                  onClick={() => setSeverityFilter(sev.id)}
                  className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    severityFilter === sev.id
                      ? sev.id === 'urgent'
                        ? 'bg-rose-600 text-white'
                        : sev.id === 'warning'
                          ? 'bg-amber-500 text-white'
                          : sev.id === 'info'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                  }`}
                >
                  {sev.label}
                </button>
              ))}
            </div>
          </div>

          {/* Grouped Alert Feed */}
          {groupedAlerts.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                {tr(
                  'ไม่พบรายการแจ้งเตือนที่ตรงกับเงื่อนไข',
                  'No matching alerts right now',
                  '当前没有符合条件的提醒'
                )}
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {ackedCount > 0 && !showAcked
                  ? tr(
                      `คุณรับทราบไปแล้ว ${ackedCount} รายการสำหรับวันนี้ สามารถกดปุ่ม "แสดงที่รับทราบแล้ว" เพื่อดูย้อนหลังได้`,
                      `You have acknowledged ${ackedCount} item(s) today. Toggle "Show acknowledged" to review them.`,
                      `您今日已确认 ${ackedCount} 项提醒，可点击“显示已确认”重新查看。`
                    )
                  : tr(
                      'ทุกแอปใน MyHub ไม่มีรายการเร่งด่วนหรือใกล้ครบกำหนดในตอนนี้',
                      'All connected MyHub apps are clear with no pending alerts.',
                      'MyHub 中所有应用目前均无待处理或即将到期的提醒。'
                    )}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {groupedAlerts.map((group) => {
                const headingDot =
                  group.tone === 'rose'
                    ? 'bg-rose-500'
                    : group.tone === 'amber'
                      ? 'bg-amber-500'
                      : 'bg-sky-500';
                const borderAccent =
                  group.tone === 'rose'
                    ? 'border-l-rose-500'
                    : group.tone === 'amber'
                      ? 'border-l-amber-500'
                      : 'border-l-sky-500';
                const pillTone =
                  group.tone === 'rose'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                    : group.tone === 'amber'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300';

                return (
                  <div key={group.id} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${headingDot}`} />
                      <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                        {group.title}
                      </h2>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {group.items.length}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {group.items.map((alert) => {
                        const meta = getSourceMeta(alert.source);
                        const Icon = meta.Icon;
                        const isAcked = ackSet.has(alert.id);

                        return (
                          <article
                            key={alert.id}
                            className={`surface-card rounded-2xl border-l-4 p-4 sm:p-5 transition-opacity ${borderAccent} ${
                              isAcked ? 'opacity-65' : ''
                            }`}
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-2xs ${meta.iconBg}`}
                                >
                                  <Icon className="h-5 w-5" />
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.chip}`}
                                    >
                                      {meta.shortLabel}
                                    </span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${pillTone}`}
                                    >
                                      {formatTimingPill(alert)}
                                    </span>
                                    {isAcked && (
                                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                        {tr('รับทราบแล้ว', 'Acknowledged', '已确认')}
                                      </span>
                                    )}
                                  </div>
                                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                                    {alert.title}
                                  </h3>
                                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                                    {alert.detail}
                                  </p>
                                  {alert.dueDate && (
                                    <p className="text-[11px] font-medium tabular-nums text-slate-400 dark:text-slate-500">
                                      {tr('วันที่อ้างอิง:', 'Date:', '日期：')}{' '}
                                      {formatThaiDate(alert.dueDate, locale)}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                                {alert.amountThb !== null && (
                                  <div className="sm:text-right">
                                    <div className="privacy-sensitive text-lg font-bold tabular-nums text-slate-900 dark:text-slate-50">
                                      ฿{formatThb(alert.amountThb)}
                                    </div>
                                    {alert.amountNote && (
                                      <div className="privacy-sensitive text-[11px] text-slate-500 dark:text-slate-400">
                                        {alert.amountNote}
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleAck(alert.id)}
                                    className="btn-interactive inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    {isAcked ? (
                                      <>
                                        <RotateCcw className="h-3 w-3" />
                                        {tr('เลิกซ่อน', 'Restore', '恢复')}
                                      </>
                                    ) : (
                                      <>
                                        <Check className="h-3 w-3" />
                                        {tr('รับทราบวันนี้', 'Acknowledge', '今日已知晓')}
                                      </>
                                    )}
                                  </button>

                                  {alert.href &&
                                    (alert.external ? (
                                      <a
                                        href={alert.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn-interactive inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                                      >
                                        <span>{alert.actionLabel}</span>
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    ) : (
                                      <Link
                                        href={alert.href}
                                        className="btn-interactive inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-3 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                                      >
                                        <span>{alert.actionLabel}</span>
                                        <ArrowUpRight className="h-3 w-3" />
                                      </Link>
                                    ))}
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'แสดงประวัติการส่ง Web Push ล่าสุด 50 รายการจาก Cron รายวัน (09:00 น. เวลาไทย)',
                'Showing the latest 50 Web Push notifications delivered by the daily cron job (09:00 ICT).',
                '显示每日定时任务（泰国时间 09:00）发送的最近 50 条 Web Push 通知记录。'
              )}
            </p>
            {mode === 'authenticated' && bundle.pushLogs.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearLogs(true)}
                className="btn-interactive inline-flex h-8 w-fit items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {tr('ล้างประวัติ', 'Clear History', '清空历史')}
              </button>
            )}
          </div>

          {bundle.pushLogs.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <History className="h-6 w-6" />
              </span>
              <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                {tr('ยังไม่มีประวัติการส่ง Web Push', 'No Web Push history yet', '暂无 Web Push 发送历史')}
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                {mode === 'preview'
                  ? tr(
                      'เชื่อมต่อ Supabase กลางและเปิดใช้งานแจ้งเตือนมือถือในหน้าตั้งค่าเพื่อเริ่มบันทึกประวัติ',
                      'Connect central Supabase and enable mobile push alerts in Settings to track delivery history.',
                      '连接中心 Supabase 并在设置中开启移动推送通知后即可查看历史记录。'
                    )
                  : tr(
                      'เมื่อ Cron แจ้งเตือนทำงานและส่งข้อความถึงอุปกรณ์ของคุณ รายการจะปรากฏที่นี่',
                      'Once scheduled push notifications are sent to your devices, they will appear here.',
                      '定时推送通知发送至您的设备后，记录会显示在此处。'
                    )}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {bundle.pushLogs.map((log) => (
                <article
                  key={log.id}
                  className="surface-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {log.appSlug}
                      </span>
                      <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                        {formatBangkokDateTime(log.sentAt, getIntlLocale(locale))}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {log.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {log.body}
                    </p>
                  </div>
                  <Link
                    href={log.targetUrl || '/'}
                    className="btn-interactive inline-flex h-8 w-fit shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-3 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span>{tr('เปิดดู', 'Open', '查看')}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
