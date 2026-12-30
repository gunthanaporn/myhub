'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Building2,
  CalendarClock,
  Car,
  Check,
  CheckCircle2,
  ExternalLink,
  Landmark,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatMilestoneLabel,
  formatThaiDate,
  getBangkokTodayIso,
} from '@/lib/condoloan/dates';
import { createDefaultMockState } from '@/lib/condoloan/mock-data';
import {
  CONDOLOAN_STORAGE_KEY,
  validateAndNormalizeState,
} from '@/lib/condoloan/storage';
import {
  dispatchHubAlertsUpdated,
  evaluateCondoLoanHubAlerts,
  HUB_ALERTS_UPDATED_EVENT,
  readAcknowledgedAlertIds,
  sortHubAlerts,
  summarizeHubAlerts,
  writeAcknowledgedAlertIds,
  type HubAlert,
  type HubAlertSource,
} from '@/lib/hub-alerts';
import {
  getLocalizedAppDescription,
  getLocalizedWidgetStatusMessage,
} from '@/lib/i18n/messages/common';
import { getIntlLocale, trLocale, type Locale } from '@/lib/i18n/types';
import {
  HUB_ACCENT_OPTIONS,
  HUB_ICON_OPTIONS,
  isBuiltInInternalApp,
  mergeMissingBuiltInApps,
  type HubApp,
  type HubAppIconKey,
  type HubAppKind,
  type HubNote,
} from '@/lib/registry';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { sanitizeAppUrl, slugifyAppName } from '@/lib/validation';
import {
  summarizeCondoLoanState,
  type HubWidgetBundle,
} from '@/lib/widgets';
import { AppIcon } from './AppIcon';
import { useLanguage } from './LanguageProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { AnimatedNumber, FloatingToast } from './ui/MotionPrimitives';

const PREVIEW_APPS_KEY = 'myhub-preview-apps';
const PREVIEW_NOTES_KEY = 'myhub-preview-notes';

interface HubDashboardClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  hubSchema: string;
  initialApps: HubApp[];
  initialWidgets: HubWidgetBundle;
}

type FilterMode = 'all' | 'internal' | 'external';
type LiveWidgetKey = 'condoLoan' | 'subtrack' | 'gunkey' | 'carfleet' | 'notes';

function getAlertSourceIcon(source: HubAlertSource) {
  if (source === 'condo-loan') {
    return { Icon: Landmark, bg: 'bg-teal-600 text-white' };
  }
  if (source === 'gunkey-condo') {
    return { Icon: Building2, bg: 'bg-emerald-600 text-white' };
  }
  if (source === 'carfleet') {
    return { Icon: Car, bg: 'bg-sky-600 text-white' };
  }
  return { Icon: CalendarClock, bg: 'bg-indigo-600 text-white' };
}

function getBangkokHeaderMeta(
  isoTimestamp: string,
  locale: Locale
): {
  greeting: string;
  dateLabel: string;
  timeLabel: string;
} {
  const parsed = new Date(isoTimestamp);
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = Number(timeParts.find((p) => p.type === 'hour')?.value ?? '12');
  const minute = timeParts.find((p) => p.type === 'minute')?.value ?? '00';
  const paddedHour = String(hour).padStart(2, '0');

  let greeting = trLocale(locale, 'สวัสดี', 'Hello', '你好');
  if (hour >= 5 && hour < 12) {
    greeting = trLocale(locale, 'สวัสดีตอนเช้า', 'Good morning', '早上好');
  } else if (hour >= 12 && hour < 17) {
    greeting = trLocale(locale, 'สวัสดีตอนบ่าย', 'Good afternoon', '下午好');
  } else if (hour >= 17 && hour < 21) {
    greeting = trLocale(locale, 'สวัสดีตอนเย็น', 'Good evening', '晚上好');
  } else {
    greeting = trLocale(locale, 'สวัสดีตอนค่ำ', 'Good evening', '晚上好');
  }

  const dateLabel = new Intl.DateTimeFormat(getIntlLocale(locale), {
    timeZone: 'Asia/Bangkok',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);

  return {
    greeting,
    dateLabel,
    timeLabel: `${paddedHour}:${minute}`,
  };
}

function getLiveWidgetKey(app: HubApp): LiveWidgetKey | null {
  const slug = app.slug.trim().toLowerCase();
  const schema = app.schemaName.trim().toLowerCase();
  const url = app.url.trim().toLowerCase();

  if (slug === 'condo-loan' || schema === 'condoloan' || url === '/apps/condo-loan') {
    return 'condoLoan';
  }
  if (slug === 'subtrack' || schema === 'subtrack') {
    return 'subtrack';
  }
  if (slug === 'gunkey-condo' || schema === 'gunkey') {
    return 'gunkey';
  }
  if (slug === 'carfleet' || schema === 'carfleet') {
    return 'carfleet';
  }
  if (slug === 'quick-notes' || url === '/apps/notes') {
    return 'notes';
  }
  return null;
}

function isWideWidgetKey(key: LiveWidgetKey): boolean {
  return key === 'condoLoan' || key === 'gunkey' || key === 'carfleet';
}

function getFriendlyExternalHost(url: string, locale: Locale): string {
  if (!url) {
    return trLocale(locale, 'ยังไม่ตั้งค่าลิงก์', 'URL not configured', '尚未配置链接');
  }
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function computeBentoSpanMap(apps: HubApp[]): Record<string, string> {
  const spans: Record<string, string> = {};
  const liveApps = apps.filter((a) => getLiveWidgetKey(a) !== null);
  const customApps = apps.filter((a) => getLiveWidgetKey(a) === null);

  // Pair live widget cards cleanly so every desktop 12-col row sums to 12
  for (let i = 0; i < liveApps.length; i += 2) {
    const first = liveApps[i];
    const second = liveApps[i + 1];
    if (!second) {
      spans[first.id] = 'lg:col-span-12';
      continue;
    }
    const firstWide = isWideWidgetKey(getLiveWidgetKey(first)!);
    const secondWide = isWideWidgetKey(getLiveWidgetKey(second)!);

    if (firstWide && !secondWide) {
      spans[first.id] = 'lg:col-span-7';
      spans[second.id] = 'lg:col-span-5';
    } else if (!firstWide && secondWide) {
      spans[first.id] = 'lg:col-span-5';
      spans[second.id] = 'lg:col-span-7';
    } else {
      spans[first.id] = 'lg:col-span-6';
      spans[second.id] = 'lg:col-span-6';
    }
  }

  for (const app of customApps) {
    spans[app.id] = customApps.length === 1 ? 'lg:col-span-6' : 'lg:col-span-4';
  }

  return spans;
}

export function HubDashboardClient({
  mode,
  userId,
  hubSchema,
  initialApps,
  initialWidgets,
}: HubDashboardClientProps) {
  const { locale, intlLocale, tr } = useLanguage();
  const formatThb = (value: number) =>
    new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 0 }).format(value);
  const [apps, setApps] = useState<HubApp[]>(initialApps);
  const [widgets, setWidgets] = useState<HubWidgetBundle>(initialWidgets);
  const [ackedIds, setAckedIds] = useState<string[]>([]);
  const [refreshingWidgets, setRefreshingWidgets] = useState(false);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [openMenuAppId, setOpenMenuAppId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<HubApp | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDeleteApp, setPendingDeleteApp] = useState<HubApp | null>(null);
  const [deletingApp, setDeletingApp] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Modal form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<HubAppKind>('internal');
  const [url, setUrl] = useState('/apps/');
  const [schemaName, setSchemaName] = useState('');
  const [category, setCategory] = useState('personal');
  const [icon, setIcon] = useState<HubAppIconKey>('LayoutGrid');
  const [accentColor, setAccentColor] = useState(HUB_ACCENT_OPTIONS[0]);
  const [isPinned, setIsPinned] = useState(true);

  useEffect(() => {
    if (!openMenuAppId) return;
    const onDocMouseDown = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setOpenMenuAppId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuAppId(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuAppId]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      if (mode === 'preview') {
        try {
          const raw = localStorage.getItem(PREVIEW_APPS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as HubApp[];
            if (Array.isArray(parsed) && parsed.length > 0) {
              const merged = mergeMissingBuiltInApps(parsed, initialApps);
              setApps(merged);
              if (merged.length !== parsed.length) {
                localStorage.setItem(PREVIEW_APPS_KEY, JSON.stringify(merged));
              }
            }
          }
        } catch {
          // Ignore corrupt localStorage data
        }

        if (initialWidgets.notes.status === 'preview') {
          try {
            const rawNotes = localStorage.getItem(PREVIEW_NOTES_KEY);
            if (rawNotes) {
              const parsedNotes = JSON.parse(rawNotes) as HubNote[];
              if (Array.isArray(parsedNotes)) {
                const sorted = [...parsedNotes].sort((a, b) => {
                  if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                  return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
                });
                setWidgets((prev) => ({
                  ...prev,
                  notes: {
                    status: 'ready',
                    totalCount: sorted.length,
                    pinnedCount: sorted.filter((n) => n.isPinned).length,
                    latestTitle: sorted[0]?.title ?? null,
                  },
                }));
              }
            }
          } catch {
            // Ignore corrupt localStorage notes
          }
        }
      }

      setAckedIds(
        readAcknowledgedAlertIds(initialWidgets.todayIso || getBangkokTodayIso())
      );

      if (initialWidgets.condoLoan.status === 'preview') {
        const todayIso = initialWidgets.todayIso || getBangkokTodayIso();
        let loanState = createDefaultMockState(locale);
        try {
          const scopedKey = userId
            ? `${CONDOLOAN_STORAGE_KEY}:${userId}`
            : CONDOLOAN_STORAGE_KEY;
          const rawLoan =
            localStorage.getItem(scopedKey) ??
            localStorage.getItem(CONDOLOAN_STORAGE_KEY);
          const parsedLoan = rawLoan ? validateAndNormalizeState(JSON.parse(rawLoan)) : null;
          if (parsedLoan) loanState = parsedLoan;
        } catch {
          // Use default mock state
        }
        const summary = summarizeCondoLoanState(loanState, todayIso);
        const loanAlerts = evaluateCondoLoanHubAlerts(loanState, todayIso, locale);
        setWidgets((prev) => {
          const otherAlerts = prev.alerts.filter((a) => a.source !== 'condo-loan');
          const merged = sortHubAlerts([...loanAlerts, ...otherAlerts]);
          return {
            ...prev,
            condoLoan: summary,
            alerts: merged,
            alertsSummary: summarizeHubAlerts(merged),
          };
        });
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [
    mode,
    userId,
    locale,
    initialApps,
    initialWidgets.todayIso,
    initialWidgets.condoLoan.status,
    initialWidgets.notes.status,
  ]);

  useEffect(() => {
    const onAlertsUpdated = () => {
      const todayIso = widgets.todayIso || getBangkokTodayIso();
      setAckedIds(readAcknowledgedAlertIds(todayIso));
    };
    window.addEventListener(HUB_ALERTS_UPDATED_EVENT, onAlertsUpdated);
    return () => window.removeEventListener(HUB_ALERTS_UPDATED_EVENT, onAlertsUpdated);
  }, [widgets.todayIso]);

  const persistPreviewApps = (next: HubApp[]) => {
    setApps(next);
    try {
      localStorage.setItem(PREVIEW_APPS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const refreshWidgets = async () => {
    setRefreshingWidgets(true);
    try {
      const res = await fetch('/api/widgets/summary', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as HubWidgetBundle;
        setWidgets(data);
        setAckedIds(readAcknowledgedAlertIds(data.todayIso || getBangkokTodayIso()));
        dispatchHubAlertsUpdated();
        flashNotice(tr('อัปเดตข้อมูลล่าสุดแล้ว', 'Widgets refreshed', '数据已更新'));
      } else {
        flashNotice(
          tr(
            'ไม่สามารถรีเฟรชข้อมูลได้ในขณะนี้',
            'Unable to refresh data right now',
            '暂时无法刷新数据'
          )
        );
      }
    } finally {
      setRefreshingWidgets(false);
    }
  };

  const openCreateModal = () => {
    setOpenMenuAppId(null);
    setEditingApp(null);
    setName('');
    setDescription('');
    setKind('internal');
    setUrl('/apps/');
    setSchemaName('');
    setCategory('personal');
    setIcon('Sparkles');
    setAccentColor('#0d9488');
    setIsPinned(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (app: HubApp) => {
    setOpenMenuAppId(null);
    setEditingApp(app);
    setName(app.name);
    setDescription(app.description);
    setKind(app.kind);
    setUrl(app.url);
    setSchemaName(app.schemaName);
    setCategory(app.category);
    setIcon(app.icon);
    setAccentColor(app.accentColor);
    setIsPinned(app.isPinned);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError(tr('กรุณากรอกชื่อแอป', 'Please enter an app name.', '请输入应用名称。'));
      return;
    }

    const safeUrl = sanitizeAppUrl(url, kind);
    if (safeUrl === null) {
      setFormError(
        kind === 'internal'
          ? tr(
              'ลิงก์ภายในต้องขึ้นต้นด้วย / เช่น /apps/finance',
              'Internal paths must start with /, e.g. /apps/finance',
              '内部路径必须以 / 开头，例如 /apps/finance'
            )
          : tr(
              'ลิงก์ภายนอกต้องขึ้นต้นด้วย https:// หรือ http:// (หรือเว้นว่างไว้ก่อน)',
              'External URLs must start with https:// or http:// (or leave blank).',
              '外部链接必须以 https:// 或 http:// 开头（或暂时留空）。'
            )
      );
      return;
    }

    const slug = editingApp?.slug || slugifyAppName(trimmedName);
    const cleanedSchema = schemaName.trim().toLowerCase();
    if (cleanedSchema && !/^[a-z_][a-z0-9_]*$/.test(cleanedSchema)) {
      setFormError(
        tr(
          'ชื่อ Schema ต้องเป็นตัวพิมพ์เล็กภาษาอังกฤษ ตัวเลข หรือ _ เท่านั้น',
          'Schema name must use lowercase letters, digits, or _ only.',
          'Schema 名称仅限小写英文字母、数字或下划线 _。'
        )
      );
      return;
    }

    setSaving(true);
    try {
      if (mode === 'preview' || !userId) {
        if (editingApp) {
          const next = apps.map((item) =>
            item.id === editingApp.id
              ? {
                  ...item,
                  name: trimmedName,
                  description: description.trim(),
                  kind,
                  url: safeUrl,
                  schemaName: cleanedSchema,
                  category: category.trim() || 'personal',
                  icon,
                  accentColor,
                  isPinned,
                }
              : item
          );
          persistPreviewApps(next);
          flashNotice(tr('อัปเดตข้อมูลแอปแล้ว', 'App updated', '应用信息已更新'));
        } else {
          const newApp: HubApp = {
            id: `preview-${Date.now()}`,
            slug: `${slug}-${Date.now().toString(36)}`,
            name: trimmedName,
            description: description.trim(),
            kind,
            url: safeUrl,
            schemaName: cleanedSchema,
            category: category.trim() || 'personal',
            icon,
            accentColor,
            isPinned,
            isArchived: false,
            sortOrder: (apps.length + 1) * 10,
          };
          persistPreviewApps([...apps, newApp]);
          flashNotice(tr('เพิ่มแอปใหม่แล้ว', 'New app added', '已添加新应用'));
        }
        setModalOpen(false);
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) {
        setFormError(
          tr('ไม่สามารถเชื่อมต่อฐานข้อมูลได้', 'Unable to connect to database.', '无法连接数据库。')
        );
        return;
      }

      const payload = {
        user_id: userId,
        slug,
        name: trimmedName,
        description: description.trim(),
        kind,
        url: safeUrl,
        schema_name: cleanedSchema,
        icon,
        accent_color: accentColor,
        category: category.trim() || 'personal',
        is_pinned: isPinned,
      };

      const isDbId = editingApp && /^\d+$/.test(editingApp.id);
      if (isDbId) {
        const { error } = await client
          .from('apps')
          .update(payload)
          .eq('id', Number(editingApp.id))
          .eq('user_id', userId);
        if (error) throw error;

        setApps((prev) =>
          prev.map((item) =>
            item.id === editingApp.id
              ? {
                  ...item,
                  name: trimmedName,
                  description: description.trim(),
                  kind,
                  url: safeUrl,
                  schemaName: cleanedSchema,
                  icon,
                  accentColor,
                  category: category.trim() || 'personal',
                  isPinned,
                }
              : item
          )
        );
        flashNotice(tr('บันทึกการแก้ไขเรียบร้อย', 'Changes saved', '修改已保存'));
      } else {
        const uniqueSlug = apps.some((a) => a.slug === slug && a.id !== editingApp?.id)
          ? `${slug}-${Date.now().toString(36)}`
          : slug;
        const { data, error } = await client
          .from('apps')
          .insert({
            ...payload,
            slug: uniqueSlug,
            sort_order: editingApp?.sortOrder ?? (apps.length + 1) * 10,
          })
          .select()
          .single();
        if (error) throw error;

        const created: HubApp = {
          id: String(data.id),
          slug: String(data.slug),
          name: String(data.name),
          description: String(data.description ?? ''),
          kind: data.kind === 'internal' ? 'internal' : 'external',
          url: String(data.url ?? ''),
          schemaName: String(data.schema_name ?? ''),
          icon,
          accentColor: String(data.accent_color ?? accentColor),
          category: String(data.category ?? 'personal'),
          isPinned: Boolean(data.is_pinned),
          isArchived: Boolean(data.is_archived),
          sortOrder: Number(data.sort_order ?? 0),
        };

        if (editingApp) {
          setApps((prev) =>
            prev.map((item) => (item.id === editingApp.id ? created : item))
          );
        } else {
          setApps((prev) => [...prev, created]);
        }
        flashNotice(tr('บันทึกแอปเรียบร้อย', 'App saved', '应用已保存'));
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr('บันทึกข้อมูลไม่สำเร็จ', 'Failed to save app.', '保存失败。')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (app: HubApp) => {
    setOpenMenuAppId(null);
    const nextPinned = !app.isPinned;
    if (mode === 'preview' || !userId || !/^\d+$/.test(app.id)) {
      const next = apps.map((item) =>
        item.id === app.id ? { ...item, isPinned: nextPinned } : item
      );
      if (mode === 'preview') persistPreviewApps(next);
      else setApps(next);
      flashNotice(
        nextPinned
          ? tr(`ปักหมุด "${app.name}" แล้ว`, `Pinned "${app.name}"`, `已置顶“${app.name}”`)
          : tr(`เลิกปักหมุด "${app.name}" แล้ว`, `Unpinned "${app.name}"`, `已取消置顶“${app.name}”`)
      );
      return;
    }

    const client = getSupabaseBrowserClient(hubSchema);
    if (!client) return;
    const { error } = await client
      .from('apps')
      .update({ is_pinned: nextPinned })
      .eq('id', Number(app.id))
      .eq('user_id', userId);
    if (!error) {
      setApps((prev) =>
        prev.map((item) => (item.id === app.id ? { ...item, isPinned: nextPinned } : item))
      );
      flashNotice(
        nextPinned
          ? tr(`ปักหมุด "${app.name}" แล้ว`, `Pinned "${app.name}"`, `已置顶“${app.name}”`)
          : tr(`เลิกปักหมุด "${app.name}" แล้ว`, `Unpinned "${app.name}"`, `已取消置顶“${app.name}”`)
      );
    }
  };

  const handleDeleteApp = (app: HubApp) => {
    setOpenMenuAppId(null);
    setPendingDeleteApp(app);
  };

  const confirmDeleteApp = async () => {
    if (!pendingDeleteApp) return;
    const app = pendingDeleteApp;
    const builtInInternal = isBuiltInInternalApp(app);

    setDeletingApp(true);
    try {
      if (mode === 'preview' || !userId || !/^\d+$/.test(app.id)) {
        const next = builtInInternal
          ? apps.map((item) =>
              item.id === app.id ? { ...item, isArchived: true } : item
            )
          : apps.filter((item) => item.id !== app.id);
        if (mode === 'preview') persistPreviewApps(next);
        else setApps(next);
        setPendingDeleteApp(null);
        flashNotice(
          builtInInternal
            ? tr('ซ่อนแอปจากหน้าแรกแล้ว', 'App hidden from home', '已从首页隐藏该应用')
            : tr('ลบแอปออกจากรายการแล้ว', 'App removed', '已移除应用')
        );
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) return;

      if (builtInInternal) {
        const { error } = await client
          .from('apps')
          .update({ is_archived: true })
          .eq('id', Number(app.id))
          .eq('user_id', userId);
        if (!error) {
          setApps((prev) =>
            prev.map((item) =>
              item.id === app.id ? { ...item, isArchived: true } : item
            )
          );
          setPendingDeleteApp(null);
          flashNotice(tr('ซ่อนแอปจากหน้า MyHub แล้ว', 'App hidden from MyHub', '已从 MyHub 隐藏该应用'));
        }
        return;
      }

      const { error } = await client
        .from('apps')
        .delete()
        .eq('id', Number(app.id))
        .eq('user_id', userId);
      if (!error) {
        setApps((prev) => prev.filter((item) => item.id !== app.id));
        setPendingDeleteApp(null);
        flashNotice(tr('ลบแอปเรียบร้อยแล้ว', 'App deleted', '应用已删除'));
      }
    } finally {
      setDeletingApp(false);
    }
  };

  const activeApps = useMemo(
    () => apps.filter((app) => !app.isArchived),
    [apps]
  );

  const visibleApps = useMemo(() => {
    return activeApps
      .filter((app) => (filter === 'all' ? true : app.kind === filter))
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return a.sortOrder - b.sortOrder;
      });
  }, [activeApps, filter]);

  const hasMixedPinState = useMemo(() => {
    const pinnedCount = visibleApps.filter((a) => a.isPinned).length;
    return pinnedCount > 0 && pinnedCount < visibleApps.length;
  }, [visibleApps]);

  const spanMap = useMemo(() => computeBentoSpanMap(visibleApps), [visibleApps]);

  const headerMeta = useMemo(
    () => getBangkokHeaderMeta(widgets.generatedAt, locale),
    [widgets.generatedAt, locale]
  );

  const ackSet = useMemo(() => new Set(ackedIds), [ackedIds]);

  const activeAlerts = useMemo<HubAlert[]>(
    () => widgets.alerts.filter((alert) => !ackSet.has(alert.id)),
    [widgets.alerts, ackSet]
  );

  const ackedAlertCount = useMemo(
    () => widgets.alerts.filter((alert) => ackSet.has(alert.id)).length,
    [widgets.alerts, ackSet]
  );

  const alertCounts = useMemo(() => {
    let overdue = 0;
    let today = 0;
    let soon = 0;
    for (const a of activeAlerts) {
      if (a.timing === 'overdue') overdue += 1;
      else if (a.timing === 'today') today += 1;
      else if (a.timing === 'soon' || a.timing === 'action') soon += 1;
    }
    return { overdue, today, soon };
  }, [activeAlerts]);

  const handleQuickAck = (alertId: string) => {
    const todayIso = widgets.todayIso || getBangkokTodayIso();
    const next = ackedIds.includes(alertId) ? ackedIds : [...ackedIds, alertId];
    setAckedIds(next);
    writeAcknowledgedAlertIds(todayIso, next);
    flashNotice(
      tr('รับทราบรายการนี้สำหรับวันนี้แล้ว', 'Acknowledged for today', '今日已确认')
    );
  };

  const formatAlertTimingPill = (alert: HubAlert): string => {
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

  const filterCounts = useMemo(
    () => ({
      all: activeApps.length,
      internal: activeApps.filter((a) => a.kind === 'internal').length,
      external: activeApps.filter((a) => a.kind === 'external').length,
    }),
    [activeApps]
  );

  const renderCardSubtitle = (app: HubApp, widgetKey: LiveWidgetKey | null): string => {
    if (widgetKey === 'condoLoan') {
      if (widgets.condoLoan.status === 'ready' && widgets.condoLoan.condoName) {
        return widgets.condoLoan.condoName;
      }
      return tr(
        'ติดตามการผ่อนคอนโดและดอกเบี้ย',
        'Track condo mortgage & interest',
        '追踪公寓房贷与利息'
      );
    }
    if (widgetKey === 'gunkey') {
      if (widgets.gunkey.status === 'ready') {
        const displayName =
          widgets.gunkey.condoName === 'คอนโดของคุณ'
            ? tr('คอนโดของคุณ', 'Your Condo', '您的公寓')
            : widgets.gunkey.condoName;
        return widgets.gunkey.roomNumber
          ? tr(
              `${displayName} · ห้อง ${widgets.gunkey.roomNumber}`,
              `${displayName} · Room ${widgets.gunkey.roomNumber}`,
              `${displayName} · ${widgets.gunkey.roomNumber}室`
            )
          : displayName;
      }
      return tr('จัดการคอนโดปล่อยเช่า', 'Rental condo management', '出租公寓管理');
    }
    if (widgetKey === 'subtrack') {
      return tr(
        'ค่าสมาชิกรายเดือน & ตี้หาร',
        'Monthly subscriptions & splits',
        '月度订阅与拼车分摊'
      );
    }
    if (widgetKey === 'notes') {
      return tr('สมุดโน้ตส่วนตัว', 'Personal quick notes', '个人快捷记事本');
    }
    if (app.kind === 'external') {
      return getFriendlyExternalHost(app.url, locale);
    }
    return tr('แอปใน MyHub', 'Built-in MyHub app', 'MyHub 内置应用');
  };

  const renderCardBody = (app: HubApp, widgetKey: LiveWidgetKey | null) => {
    if (widgetKey === 'condoLoan') {
      const c = widgets.condoLoan;
      if (c.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getLocalizedWidgetStatusMessage('condoLoan', c.status, locale, c.message)}
          </p>
        );
      }

      const progressWidth =
        c.payoffProgressPercent > 0 ? Math.max(2, Math.min(100, c.payoffProgressPercent)) : 0;
      const showBenefit =
        Boolean(c.housingBenefitEnabled) && (c.housingBenefitMonthlyRate ?? 0) > 0;

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {(c.accountsCount ?? 1) > 1
                    ? tr(
                        `เงินต้นคงเหลือรวม (${c.accountsCount} บัญชี)`,
                        `Total Remaining Principal (${c.accountsCount} accounts)`,
                        `剩余本金合计（${c.accountsCount} 个账户）`
                      )
                    : tr('เงินต้นคงเหลือ', 'Remaining Principal', '剩余本金')}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <AnimatedNumber
                    value={c.remainingPrincipal}
                    prefix="฿"
                    format={(v) => formatThb(Math.round(v))}
                    className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                  />
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                {c.overdueCount > 0 ? (
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                    {tr('เลยกำหนด', 'Overdue', '已逾期')}
                  </span>
                ) : (c.dueTodayCount ?? 0) > 0 || c.nextDueDaysUntil === 0 ? (
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                    {tr('ครบกำหนดวันนี้', 'Due today', '今日到期')}
                  </span>
                ) : null}
                <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold tabular-nums text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                  {c.payoffProgressPercent.toFixed(1)}%
                </span>
              </div>
            </div>

            <div
              role="progressbar"
              aria-valuenow={Math.round(c.payoffProgressPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={tr(
                'ความคืบหน้าการตัดเงินต้นคอนโด',
                'Condo loan principal payoff progress',
                '公寓房贷本金偿还进度'
              )}
              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-500 ease-out"
                style={{ width: `${progressWidth}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {tr(
                  `ชำระแล้ว ${c.paidInstallmentsCount} งวด`,
                  `Paid ${c.paidInstallmentsCount}`,
                  `已还 ${c.paidInstallmentsCount} 期`
                )}
              </span>
              <span>
                {tr(
                  `เหลือ ${c.remainingInstallmentsCount} งวด`,
                  `${c.remainingInstallmentsCount} left`,
                  `剩余 ${c.remainingInstallmentsCount} 期`
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('งวดถัดไป', 'Next Due', '下期还款')}
              </div>
              <div
                className={`mt-0.5 truncate tabular-nums ${
                  c.overdueCount > 0 ||
                  (c.dueTodayCount ?? 0) > 0 ||
                  c.nextDueDaysUntil === 0
                    ? 'font-bold text-rose-600 dark:text-rose-400'
                    : c.nextDueDaysUntil !== null &&
                        c.nextDueDaysUntil !== undefined &&
                        c.nextDueDaysUntil >= 1 &&
                        c.nextDueDaysUntil <= 3
                      ? 'font-semibold text-amber-600 dark:text-amber-400'
                      : 'font-semibold text-slate-800 dark:text-slate-200'
                }`}
              >
                {c.nextDueDate
                  ? c.overdueCount > 0
                    ? tr(
                        `เลย ${c.overdueCount} งวด`,
                        `${c.overdueCount} overdue`,
                        `逾期 ${c.overdueCount} 期`
                      )
                    : (c.dueTodayCount ?? 0) > 1
                      ? tr(
                          `วันนี้ (${c.dueTodayCount} บัญชี)`,
                          `Today (${c.dueTodayCount})`,
                          `今天 (${c.dueTodayCount})`
                        )
                      : (c.dueTodayCount ?? 0) > 0 || c.nextDueDaysUntil === 0
                        ? tr('วันนี้', 'Today', '今天')
                        : formatThaiDate(c.nextDueDate, locale)
                  : tr('ผ่อนครบแล้ว', 'Paid off', '已还清')}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr(
                  `รีไฟแนนซ์ ${formatMilestoneLabel(c.refinanceMilestoneMonths, locale)}`,
                  `Refinance ${formatMilestoneLabel(c.refinanceMilestoneMonths, locale)}`,
                  `${formatMilestoneLabel(c.refinanceMilestoneMonths, locale)}转贷`
                )}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  c.refinanceStatus === 'due'
                    ? 'text-rose-600 dark:text-rose-400'
                    : c.refinanceStatus === 'soon'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {c.refinanceDaysRemaining === null
                  ? '—'
                  : c.refinanceDaysRemaining <= 0
                    ? tr('ถึงกำหนดแล้ว', 'Due now', '已到期')
                    : tr(
                        `อีก ${c.refinanceDaysRemaining} วัน`,
                        `In ${c.refinanceDaysRemaining}d`,
                        `${c.refinanceDaysRemaining} 天后`
                      )}
              </div>
            </div>

            <div className="min-w-0">
              {showBenefit ? (
                <>
                  <div className="truncate text-[11px] text-teal-600 dark:text-teal-400">
                    {tr('จ่ายเอง/เดือน', 'Out-of-pocket/mo', '月均自付')}
                  </div>
                  <div className="privacy-sensitive mt-0.5 truncate font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    ฿{formatThb(c.monthlyOutOfPocket ?? 0)}
                  </div>
                </>
              ) : (
                <>
                  <div className="truncate text-[11px] text-slate-400 dark:text-slate-500">
                    {tr('ประหยัดดอกเบี้ย', 'Interest Saved', '节省利息')}
                  </div>
                  <div className="privacy-sensitive mt-0.5 truncate font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    ฿{formatThb(c.estimatedInterestSaved)}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (widgetKey === 'subtrack') {
      const s = widgets.subtrack;
      if (s.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getLocalizedWidgetStatusMessage('subtrack', s.status, locale, s.message)}
          </p>
        );
      }

      const budgetPercent =
        s.monthlyBudgetThb > 0
          ? Math.min(100, Math.round((s.monthlyNetThb / s.monthlyBudgetThb) * 100))
          : null;
      const isOverBudget =
        s.monthlyBudgetThb > 0 && s.monthlyNetThb > s.monthlyBudgetThb;
      const isNearBudget =
        budgetPercent !== null && budgetPercent >= 85 && !isOverBudget;
      const nextRenewal = s.upcomingRenewals[0];

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tr('ยอดเฉลี่ยสุทธิต่อเดือน', 'Net Monthly Average', '月均净支出')}
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <AnimatedNumber
                    value={s.monthlyNetThb}
                    prefix="฿"
                    format={(v) => formatThb(Math.round(v))}
                    className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                  />
                  <span className="text-xs font-medium text-slate-400">
                    {tr('/เดือน', '/mo', '/月')}
                  </span>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {tr(`${s.activeCount} บริการ`, `${s.activeCount} active`, `${s.activeCount} 项订阅`)}
              </span>
            </div>

            {budgetPercent !== null && (
              <div className="mt-3">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      isOverBudget
                        ? 'bg-rose-500'
                        : isNearBudget
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.max(budgetPercent, 2)}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    {isOverBudget
                      ? tr('เกินงบที่ตั้งไว้', 'Over budget', '超出预算')
                      : tr(
                          `ใช้ไป ${budgetPercent}% ของงบ`,
                          `${budgetPercent}% of budget`,
                          `已用预算 ${budgetPercent}%`
                        )}
                  </span>
                  <span className="privacy-sensitive">
                    {tr(
                      `งบ ฿${formatThb(s.monthlyBudgetThb)}`,
                      `Budget ฿${formatThb(s.monthlyBudgetThb)}`,
                      `预算 ฿${formatThb(s.monthlyBudgetThb)}`
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('ตี้หารค้างจ่าย', 'Unpaid Shares', '待收分摊')}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  s.unpaidMembersCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {s.unpaidMembersCount > 0
                  ? tr(
                      `${s.unpaidMembersCount} คน`,
                      `${s.unpaidMembersCount} member${s.unpaidMembersCount > 1 ? 's' : ''}`,
                      `${s.unpaidMembersCount} 人`
                    )
                  : tr('ครบทุกคน', 'All paid', '全部已付')}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('ตัดรอบใน 7 วัน', 'Due in 7 Days', '7天内续费')}
              </div>
              <div
                className={`mt-0.5 truncate ${
                  nextRenewal
                    ? nextRenewal.daysUntil === 0
                      ? 'font-bold text-rose-600 dark:text-rose-400'
                      : nextRenewal.daysUntil <= 3
                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                        : 'font-semibold text-slate-800 dark:text-slate-200'
                    : 'font-semibold text-slate-800 dark:text-slate-200'
                }`}
              >
                {nextRenewal
                  ? `${nextRenewal.name} (${
                      nextRenewal.daysUntil === 0
                        ? tr('วันนี้', 'Today', '今天')
                        : tr(`${nextRenewal.daysUntil} วัน`, `${nextRenewal.daysUntil}d`, `${nextRenewal.daysUntil}天`)
                    })`
                  : tr('ไม่มีรายการ', 'None', '暂无')}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (widgetKey === 'gunkey') {
      const g = widgets.gunkey;
      if (g.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getLocalizedWidgetStatusMessage('gunkey', g.status, locale, g.message)}
          </p>
        );
      }

      const hasUnpaid = g.unpaidInvoicesCount > 0;

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              {hasUnpaid ? (
                <>
                  <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {tr(
                      `บิลค้างชำระ (${g.unpaidInvoicesCount} บิล)`,
                      `Unpaid Invoices (${g.unpaidInvoicesCount})`,
                      `待缴账单（${g.unpaidInvoicesCount} 张）`
                    )}
                  </div>
                  <div className="mt-1">
                    <AnimatedNumber
                      value={g.unpaidInvoicesAmount}
                      prefix="฿"
                      format={(v) => formatThb(Math.round(v))}
                      className="text-2xl font-bold tracking-tight text-rose-600 sm:text-3xl dark:text-rose-400"
                    />
                  </div>
                </>
              ) : g.activeTenantName ? (
                <>
                  <div className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                    {tr(
                      `ค่าเช่า · ผู้เช่า ${g.activeTenantName}`,
                      `Rent · Tenant ${g.activeTenantName}`,
                      `月租 · 租客 ${g.activeTenantName}`
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <AnimatedNumber
                      value={g.activeMonthlyRent}
                      prefix="฿"
                      format={(v) => formatThb(Math.round(v))}
                      className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                    />
                    <span className="text-xs font-medium text-slate-400">
                      {tr('/เดือน', '/mo', '/月')}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {tr('สถานะห้องปล่อยเช่า', 'Rental Status', '出租状态')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                    {tr('ห้องว่าง', 'Vacant', '空置')}
                  </div>
                </>
              )}
            </div>

            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                hasUnpaid
                  ? g.overdueInvoicesCount > 0
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                  : g.activeTenantName
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {hasUnpaid
                ? g.overdueInvoicesCount > 0
                  ? tr('เกินกำหนด', 'Overdue', '已逾期')
                  : tr('รอชำระ', 'Pending', '待支付')
                : g.activeTenantName
                  ? tr('ชำระครบแล้ว', 'All Paid', '已结清')
                  : tr('พร้อมเช่า', 'Available', '可出租')}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('สัญญาเช่า', 'Lease', '租约')}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  g.leaseDaysRemaining !== null && g.leaseDaysRemaining <= 30
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {g.leaseDaysRemaining === null
                  ? '—'
                  : g.leaseDaysRemaining <= 0
                    ? tr('ครบกำหนดแล้ว', 'Expired', '已到期')
                    : tr(
                        `เหลือ ${g.leaseDaysRemaining} วัน`,
                        `${g.leaseDaysRemaining}d left`,
                        `剩 ${g.leaseDaysRemaining} 天`
                      )}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('งานแจ้งซ่อม', 'Maintenance', '维修工单')}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  g.openMaintenanceCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {g.openMaintenanceCount > 0
                  ? tr(
                      `${g.openMaintenanceCount} รายการ`,
                      `${g.openMaintenanceCount} open`,
                      `${g.openMaintenanceCount} 项`
                    )
                  : tr('ไม่มีค้าง', 'None', '无待办')}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('เตือนใน 7 วัน', 'Alerts (7d)', '7天内提醒')}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  g.upcomingRemindersCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {g.upcomingRemindersCount > 0
                  ? tr(
                      `${g.upcomingRemindersCount} รายการ`,
                      `${g.upcomingRemindersCount} alert${g.upcomingRemindersCount > 1 ? 's' : ''}`,
                      `${g.upcomingRemindersCount} 项`
                    )
                  : tr('ไม่มี', 'None', '无')}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (widgetKey === 'carfleet') {
      const c = widgets.carfleet;
      if (c.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getLocalizedWidgetStatusMessage('carfleet', c.status, locale, c.message)}
          </p>
        );
      }

      const isCashPositive = c.monthlyNetCashFlow >= 0;

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {tr(
                  'เงินสดสุทธิเดือนนี้ (หลังหักค่างวด)',
                  'Monthly Net Cash Flow',
                  '本月净现金流（扣车贷后）'
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={c.monthlyNetCashFlow}
                  prefix={c.monthlyNetCashFlow < 0 ? '-฿' : '฿'}
                  format={(v) => formatThb(Math.abs(Math.round(v)))}
                  className={`text-2xl font-bold tracking-tight sm:text-3xl ${
                    isCashPositive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                />
                <span className="text-xs font-medium text-slate-400">
                  {tr('/เดือน', '/mo', '/月')}
                </span>
              </div>
            </div>

            <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
              {tr(
                `${c.activeVehiclesCount} คัน · ผ่อน ${c.financedVehiclesCount}`,
                `${c.activeVehiclesCount} cars · ${c.financedVehiclesCount} financed`,
                `${c.activeVehiclesCount} 辆 · 分期 ${c.financedVehiclesCount}`
              )}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('รายรับสุทธิ', 'Net Rental', '净租金')}
              </div>
              <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-800 privacy-sensitive dark:text-slate-200">
                ฿{formatThb(Math.round(c.monthlyNetRentalIncome))}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('ค่างวด/เดือน', 'Installments', '本月车贷')}
              </div>
              <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-800 privacy-sensitive dark:text-slate-200">
                ฿{formatThb(Math.round(c.monthlyInstallmentsTotal))}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('รอโอน / เตือน', 'Pending / Alerts', '待结算/提醒')}
              </div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  c.overdueInstallmentsCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : c.pendingPayoutCount > 0 || c.upcomingDocsCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {c.pendingPayoutCount > 0
                  ? tr(
                      `รอโอน ${c.pendingPayoutCount}`,
                      `${c.pendingPayoutCount} payout${c.pendingPayoutCount > 1 ? 's' : ''}`,
                      `待收 ${c.pendingPayoutCount} 笔`
                    )
                  : c.overdueInstallmentsCount > 0
                    ? tr(
                        `ค่างวดเลย ${c.overdueInstallmentsCount}`,
                        `${c.overdueInstallmentsCount} overdue`,
                        `逾期 ${c.overdueInstallmentsCount} 期`
                      )
                    : c.upcomingDocsCount > 0
                      ? tr(
                          `เอกสาร ${c.upcomingDocsCount}`,
                          `${c.upcomingDocsCount} doc${c.upcomingDocsCount > 1 ? 's' : ''}`,
                          `证件 ${c.upcomingDocsCount} 项`
                        )
                      : tr('ปกติ', 'All clear', '正常')}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (widgetKey === 'notes') {
      const n = widgets.notes;
      if (n.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getLocalizedWidgetStatusMessage('notes', n.status, locale, n.message)}
          </p>
        );
      }

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {tr('โน้ตที่บันทึกไว้', 'Saved Notes', '已保存笔记')}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={n.totalCount}
                  format={(v) => String(Math.round(v))}
                  className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                />
                <span className="text-xs font-medium text-slate-400">
                  {tr('รายการ', 'notes', '条')}
                </span>
              </div>
            </div>

            {n.pinnedCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Pin className="h-3 w-3" />
                {tr(`ปักหมุด ${n.pinnedCount}`, `${n.pinnedCount} pinned`, `已置顶 ${n.pinnedCount}`)}
              </span>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
            <div className="border-l-2 border-amber-400/80 pl-3">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {tr('ล่าสุด', 'Latest', '最新')}
              </div>
              <div className="mt-0.5 line-clamp-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {n.latestTitle ??
                  tr(
                    'ยังไม่มีโน้ต — กดเพื่อเริ่มจดโน้ตแรก',
                    'No notes yet — click to write your first note',
                    '暂无笔记 — 点击写下第一条'
                  )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <p className="mt-4 flex-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {getLocalizedAppDescription(app, locale) ||
          tr('คลิกเพื่อเปิดใช้งานแอปนี้', 'Click to open this app', '点击打开此应用')}
      </p>
    );
  };

  return (
    <div className="space-y-6">
      {/* Preview / Setup Banner (clean, non-technical wording) */}
      {mode === 'preview' && (
        <div className="animate-fade-in flex flex-col gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/85 px-4 py-3.5 text-xs text-amber-950 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="font-semibold">
                {tr('กำลังใช้งานโหมดทดลอง', 'Preview Mode Active', '当前为预览模式')}
              </span>
              <span className="text-amber-800/90 dark:text-amber-200/80">
                {' '}—{' '}
                {tr(
                  'ข้อมูลจะบันทึกชั่วคราวบนอุปกรณ์นี้ เชื่อมต่อบัญชีเพื่อซิงก์ข้อมูลจริงข้ามทุกอุปกรณ์',
                  'Data is stored locally on this device. Connect your account to sync across all devices.',
                  '数据仅暂存于当前设备，连接账号即可多端云同步。'
                )}
              </span>
            </div>
          </div>
          <Link
            href="/settings"
            className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-amber-700"
          >
            <Settings className="h-3.5 w-3.5" />
            {tr('ตั้งค่าการเชื่อมต่อ', 'Setup Connection', '配置连接')}
          </Link>
        </div>
      )}

      <FloatingToast message={notice} onClose={() => setNotice(null)} />

      {/* Personal Hero Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {headerMeta.dateLabel}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
            {headerMeta.greeting}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tr(
              `รวม ${activeApps.length} แอปของคุณไว้หน้าเดียว · อัปเดตล่าสุด `,
              `${activeApps.length} apps in one dashboard · Updated `,
              `共汇总 ${activeApps.length} 个应用 · 最近更新 `
            )}
            <span className="tabular-nums">{headerMeta.timeLabel}</span>
            {tr(' น.', '', '')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="hub-refresh-widgets-btn"
            onClick={refreshWidgets}
            disabled={refreshingWidgets}
            className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 text-xs font-semibold text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-white disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-slate-600"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingWidgets ? 'animate-spin' : ''}`} />
            {refreshingWidgets
              ? tr('กำลังอัปเดต...', 'Refreshing...', '刷新中...')
              : tr('รีเฟรช', 'Refresh', '刷新')}
          </button>
          <button
            type="button"
            id="hub-add-app-btn"
            onClick={openCreateModal}
            className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            <Plus className="h-4 w-4" />
            {tr('เพิ่มแอป', 'Add App', '添加应用')}
          </button>
        </div>
      </section>

      {/* Unified Home Important Alerts Panel */}
      {activeAlerts.length > 0 ? (
        <section
          aria-label={tr('แจ้งเตือนสำคัญ', 'Important alerts', '重要提醒')}
          className={`surface-card overflow-hidden rounded-2xl border ${
            activeAlerts.some((a) => a.severity === 'urgent')
              ? 'border-rose-200/85 dark:border-rose-900/65'
              : activeAlerts.some((a) => a.severity === 'warning')
                ? 'border-amber-200/85 dark:border-amber-900/65'
                : 'border-sky-200/85 dark:border-sky-900/65'
          }`}
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5 ${
              activeAlerts.some((a) => a.severity === 'urgent')
                ? 'border-rose-100 bg-rose-50/70 dark:border-rose-950/60 dark:bg-rose-950/30'
                : activeAlerts.some((a) => a.severity === 'warning')
                  ? 'border-amber-100 bg-amber-50/70 dark:border-amber-950/60 dark:bg-amber-950/30'
                  : 'border-sky-100 bg-sky-50/70 dark:border-sky-950/60 dark:bg-sky-950/30'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  activeAlerts.some((a) => a.severity === 'urgent')
                    ? 'bg-rose-600 text-white'
                    : activeAlerts.some((a) => a.severity === 'warning')
                      ? 'bg-amber-500 text-white'
                      : 'bg-sky-600 text-white'
                }`}
              >
                <BellRing className="h-3.5 w-3.5" />
              </span>
              <h2 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                {tr('แจ้งเตือนสำคัญ', 'Important Alerts', '重要提醒')}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold tabular-nums">
                {alertCounts.overdue > 0 && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                    {tr(
                      `เลยกำหนด ${alertCounts.overdue}`,
                      `${alertCounts.overdue} overdue`,
                      `逾期 ${alertCounts.overdue}`
                    )}
                  </span>
                )}
                {alertCounts.today > 0 && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                    {tr(
                      `ครบกำหนดวันนี้ ${alertCounts.today}`,
                      `${alertCounts.today} due today`,
                      `今日到期 ${alertCounts.today}`
                    )}
                  </span>
                )}
                {alertCounts.soon > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                    {tr(
                      `ใกล้ครบกำหนด ${alertCounts.soon}`,
                      `${alertCounts.soon} soon`,
                      `即将到期 ${alertCounts.soon}`
                    )}
                  </span>
                )}
              </div>
            </div>

            <Link
              href="/notifications"
              className="btn-interactive inline-flex items-center gap-1 rounded-xl bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs ring-1 ring-slate-200/80 hover:bg-white dark:bg-slate-900/90 dark:text-slate-100 dark:ring-slate-700/80"
            >
              <span>
                {tr(
                  `ดูทั้งหมด (${activeAlerts.length})`,
                  `View all (${activeAlerts.length})`,
                  `查看全部 (${activeAlerts.length})`
                )}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {activeAlerts.slice(0, 4).map((alert) => {
              const { Icon, bg } = getAlertSourceIcon(alert.source);
              const pillTone =
                alert.severity === 'urgent'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                  : alert.severity === 'warning'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300';

              const linkInner = (
                <>
                  <span className="hidden sm:inline">{alert.actionLabel}</span>
                  {alert.external ? (
                    <ExternalLink className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  )}
                </>
              );

              return (
                <div
                  key={alert.id}
                  className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-2xs ${bg}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-50">
                          {alert.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${pillTone}`}
                        >
                          {formatAlertTimingPill(alert)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {alert.detail}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-2 pl-11 sm:justify-end sm:pl-0">
                    {alert.amountThb !== null && (
                      <div className="text-left sm:text-right">
                        <div className="privacy-sensitive text-xs font-bold tabular-nums text-slate-900 sm:text-sm dark:text-slate-50">
                          ฿{formatThb(alert.amountThb)}
                        </div>
                        {alert.amountNote && (
                          <div className="privacy-sensitive text-[10px] text-slate-500 dark:text-slate-400">
                            {alert.amountNote}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleQuickAck(alert.id)}
                        title={tr('รับทราบวันนี้', 'Acknowledge for today', '今日已知晓')}
                        aria-label={tr(
                          `รับทราบ ${alert.title} สำหรับวันนี้`,
                          `Acknowledge ${alert.title} for today`,
                          `今日已知晓 ${alert.title}`
                        )}
                        className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-500 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>

                      {alert.href &&
                        (alert.external ? (
                          <a
                            href={alert.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-interactive inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                          >
                            {linkInner}
                          </a>
                        ) : (
                          <Link
                            href={alert.href}
                            className="btn-interactive inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                          >
                            {linkInner}
                          </Link>
                        ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {activeAlerts.length > 4 && (
            <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-center sm:px-5 dark:border-slate-800/80 dark:bg-slate-900/50">
              <Link
                href="/notifications"
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
              >
                {tr(
                  `ดูอีก ${activeAlerts.length - 4} รายการในศูนย์แจ้งเตือน`,
                  `View ${activeAlerts.length - 4} more in Alerts Center`,
                  `在通知中心查看其余 ${activeAlerts.length - 4} 项`
                )}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </section>
      ) : (
        <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/75 px-4 py-2.5 text-xs text-slate-600 shadow-2xs dark:border-slate-800/80 dark:bg-slate-900/60 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span className="font-medium">
              {tr(
                'ไม่มีรายการแจ้งเตือนค้างในวันนี้',
                'No pending alerts for today',
                '今日暂无待处理提醒'
              )}
            </span>
            {ackedAlertCount > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {tr(
                  `รับทราบแล้ว ${ackedAlertCount} รายการ`,
                  `${ackedAlertCount} acknowledged`,
                  `已确认 ${ackedAlertCount} 项`
                )}
              </span>
            )}
          </div>
          <Link
            href="/notifications"
            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
          >
            <span>{tr('ศูนย์แจ้งเตือน', 'Alerts Center', '通知中心')}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </section>
      )}

      {/* Unified Bento Workspace */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {tr('พื้นที่ทำงานของคุณ', 'Your Workspace', '我的工作台')}
          </h2>
          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200/70 bg-slate-100/80 p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900/80">
            {(
              [
                { id: 'all', label: tr(`ทั้งหมด (${filterCounts.all})`, `All (${filterCounts.all})`, `全部 (${filterCounts.all})`) },
                { id: 'internal', label: tr(`ใน MyHub (${filterCounts.internal})`, `Internal (${filterCounts.internal})`, `内置应用 (${filterCounts.internal})`) },
                { id: 'external', label: tr(`เว็บภายนอก (${filterCounts.external})`, `External (${filterCounts.external})`, `外部应用 (${filterCounts.external})`) },
              ] as Array<{ id: FilterMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`btn-interactive rounded-lg px-3 py-1.5 tabular-nums ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div
          key={filter}
          className={`grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12 transition-opacity duration-200 ${
            refreshingWidgets ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {visibleApps.map((app, idx) => {
            const widgetKey = getLiveWidgetKey(app);
            const hasUrl = Boolean(app.url);
            const colSpan = spanMap[app.id] ?? 'lg:col-span-6';
            const isMenuOpen = openMenuAppId === app.id;
            const builtInInternal = isBuiltInInternalApp(app);

            return (
              <article
                key={app.id}
                style={{ '--stagger-index': Math.min(idx, 6) } as React.CSSProperties}
                className={`surface-card hover-lift stagger-item group relative flex flex-col rounded-2xl p-5 sm:p-6 ${colSpan} ${
                  isMenuOpen ? 'z-20' : ''
                }`}
              >
                {/* Whole-card interactive overlay */}
                {app.kind === 'internal' ? (
                  <Link
                    href={app.url || '/'}
                    aria-label={tr(`เปิด ${app.name}`, `Open ${app.name}`, `打开 ${app.name}`)}
                    className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
                  />
                ) : hasUrl ? (
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={tr(
                      `เปิด ${app.name} ในแท็บใหม่`,
                      `Open ${app.name} in a new tab`,
                      `在新标签页打开 ${app.name}`
                    )}
                    className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => openEditModal(app)}
                    aria-label={tr(
                      `ตั้งค่าลิงก์สำหรับ ${app.name}`,
                      `Configure URL for ${app.name}`,
                      `配置 ${app.name} 的链接`
                    )}
                    className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
                  />
                )}

                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs transition-transform duration-200 ease-out group-hover:scale-105"
                      style={{ backgroundColor: app.accentColor }}
                    >
                      <AppIcon icon={app.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-slate-50">
                          {app.name}
                        </h3>
                        {hasMixedPinState && app.isPinned && (
                          <Pin
                            className="h-3 w-3 shrink-0 text-slate-400"
                            aria-label={tr('ปักหมุดไว้', 'Pinned', '已置顶')}
                          />
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {renderCardSubtitle(app, widgetKey)}
                      </p>
                    </div>
                  </div>

                  {/* Right controls: Menu + directional launch cue */}
                  <div className="relative z-20 flex shrink-0 items-center gap-1">
                    {!hasUrl && app.kind === 'external' ? (
                      <span className="rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">
                        {tr('ตั้งค่าลิงก์', 'Set URL', '设置链接')}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors group-hover:text-slate-700 dark:group-hover:text-slate-200"
                      >
                        {app.kind === 'external' ? (
                          <ExternalLink className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        )}
                      </span>
                    )}

                    <div ref={isMenuOpen ? menuContainerRef : undefined} className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuAppId((curr) => (curr === app.id ? null : app.id));
                        }}
                        aria-label={tr(`ตัวเลือกสำหรับ ${app.name}`, `Options for ${app.name}`, `${app.name} 的选项`)}
                        aria-expanded={isMenuOpen}
                        aria-haspopup="menu"
                        className={`btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 ${
                          isMenuOpen
                            ? 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                            : 'sm:opacity-60 sm:group-hover:opacity-100'
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      {isMenuOpen && (
                        <div
                          role="menu"
                          className="animate-popover-enter surface-glass absolute right-0 mt-1.5 w-44 rounded-xl border border-slate-200/90 p-1.5 text-xs shadow-xl shadow-slate-900/15 dark:border-slate-700/90 dark:shadow-black/50"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void handleTogglePin(app)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Pin className="h-3.5 w-3.5 text-slate-400" />
                            {app.isPinned
                              ? tr('เลิกปักหมุด', 'Unpin', '取消置顶')
                              : tr('ปักหมุดไว้บนสุด', 'Pin to top', '置顶显示')}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => openEditModal(app)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-400" />
                            {tr('แก้ไขข้อมูลแอป', 'Edit app', '编辑应用')}
                          </button>
                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void handleDeleteApp(app)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {builtInInternal
                              ? tr('ซ่อนจากหน้าแรก', 'Hide from home', '从首页隐藏')
                              : tr('ลบแอป', 'Delete app', '删除应用')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live KPI Body or Custom App Description */}
                {renderCardBody(app, widgetKey)}
              </article>
            );
          })}
        </div>

        {/* Subtle Add Project Strip */}
        <button
          type="button"
          onClick={openCreateModal}
          className="btn-interactive group flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-200/90 bg-white/45 px-5 py-3.5 text-left transition-colors hover:border-slate-400 hover:bg-white/80 dark:border-slate-800 dark:bg-slate-900/30 dark:hover:border-slate-600 dark:hover:bg-slate-900/60"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition-transform duration-200 group-hover:scale-105 group-hover:rotate-90 dark:bg-slate-800 dark:text-slate-300">
              <Plus className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {tr('เพิ่มแอปหรือทางลัดใหม่', 'Add a new app or shortcut', '添加新应用或快捷方式')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr(
                  'เชื่อมต่อเว็บแอปภายนอกหรือเพิ่มหน้าเครื่องมือใหม่เข้าพื้นที่ทำงานของคุณ',
                  'Link an external web app or register a new internal tool in your workspace.',
                  '连接外部 Web 应用或在工作台中添加新的内部工具。'
                )}
              </div>
            </div>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-slate-700 dark:group-hover:text-slate-200" />
        </button>
      </section>

      {/* Add / Edit App Modal (Bottom Sheet on mobile, centered modal on desktop) */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hub-app-modal-title"
          className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="animate-sheet-enter max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-b-0 border-slate-200/90 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl shadow-slate-900/20 sm:my-auto sm:max-h-none sm:rounded-3xl sm:border-b sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-200 sm:hidden dark:bg-slate-700"
            />
            <div className="flex items-center justify-between">
              <h3
                id="hub-app-modal-title"
                className="text-lg font-bold text-slate-900 dark:text-slate-100"
              >
                {editingApp
                  ? tr(`แก้ไข ${editingApp.name}`, `Edit ${editingApp.name}`, `编辑 ${editingApp.name}`)
                  : tr('เพิ่มแอปใหม่เข้า MyHub', 'Add New App to MyHub', '向 MyHub 添加新应用')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tr('ปิดหน้าต่าง', 'Close dialog', '关闭对话框')}
                className="btn-interactive rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveApp} className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setKind('internal');
                    if (!url.startsWith('/')) setUrl('/apps/');
                  }}
                  className={`btn-interactive rounded-lg py-2 ${
                    kind === 'internal'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tr('แอปใน MyHub', 'Internal App', '内置应用')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKind('external');
                    if (url.startsWith('/')) setUrl('');
                  }}
                  className={`btn-interactive rounded-lg py-2 ${
                    kind === 'external'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tr('เว็บภายนอก', 'External Web App', '外部应用')}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tr('ชื่อแอป *', 'App Name *', '应用名称 *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={tr('เช่น Finance Tracker', 'e.g. Finance Tracker', '例如 Finance Tracker')}
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tr('ชื่อ Schema (ถ้ามี)', 'Schema Name (optional)', 'Schema 名称（可选）')}
                  </label>
                  <input
                    type="text"
                    value={schemaName}
                    onChange={(e) => setSchemaName(e.target.value)}
                    placeholder={tr('เช่น finance', 'e.g. finance', '例如 finance')}
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {kind === 'internal'
                    ? tr('เส้นทางในแอป *', 'Internal Route *', '内部路由路径 *')
                    : tr('ลิงก์เว็บแอป (เว้นว่างไว้ก่อนได้)', 'Web App URL (optional)', '应用链接（可先留空）')}
                </label>
                <input
                  type="text"
                  required={kind === 'internal'}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={
                    kind === 'internal'
                      ? '/apps/finance'
                      : 'https://my-app.vercel.app'
                  }
                  className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {tr('คำอธิบายสั้นๆ', 'Short Description', '简短描述')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={tr('สรุปหน้าที่ของแอปนี้', 'Brief summary of what this app does', '简要说明该应用的用途')}
                  className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tr('ไอคอน', 'Icon', '图标')}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {HUB_ICON_OPTIONS.map((iconKey) => (
                      <button
                        key={iconKey}
                        type="button"
                        onClick={() => setIcon(iconKey)}
                        className={`btn-interactive flex h-8 w-8 items-center justify-center rounded-lg border ${
                          icon === iconKey
                            ? 'border-slate-900 bg-slate-900 text-white shadow-2xs dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950'
                            : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400'
                        }`}
                      >
                        <AppIcon icon={iconKey} className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tr('สีประจำแอป', 'Accent Color', '主题色')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {HUB_ACCENT_OPTIONS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setAccentColor(color)}
                        className={`btn-interactive h-7 w-7 rounded-full ${
                          accentColor === color
                            ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-slate-200 dark:ring-offset-slate-900'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color }}
                        aria-label={tr(`เลือกสี ${color}`, `Select color ${color}`, `选择颜色 ${color}`)}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                />
                {tr('ปักหมุดไว้ด้านบนสุดของหน้าแรก', 'Pin to the top of the dashboard', '置顶显示在首页顶部')}
              </label>

              {formError && (
                <div className="animate-fade-in rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-interactive rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {tr('ยกเลิก', 'Cancel', '取消')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-interactive rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  {saving ? tr('กำลังบันทึก...', 'Saving...', '保存中...') : tr('บันทึก', 'Save', '保存')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hide / Delete App Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteApp)}
        title={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? tr(
                `ซ่อน "${pendingDeleteApp.name}" จากหน้าแรก?`,
                `Hide "${pendingDeleteApp.name}" from home?`,
                `从首页隐藏“${pendingDeleteApp.name}”？`
              )
            : tr(
                `ลบ "${pendingDeleteApp?.name ?? ''}" ออกจาก MyHub?`,
                `Delete "${pendingDeleteApp?.name ?? ''}" from MyHub?`,
                `从 MyHub 删除“${pendingDeleteApp?.name ?? ''}”？`
              )
        }
        description={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? tr(
                'แอปจะถูกซ่อนออกจากหน้าแรกชั่วคราว แต่ข้อมูลภายในแอปยังคงอยู่ครบถ้วน',
                'The app will be hidden from the dashboard, but all data inside remains intact.',
                '该应用将暂时从首页隐藏，但应用内数据会完整保留。'
              )
            : tr(
                'รายการทางลัดแอปนี้จะถูกลบออกจากหน้าแรกของคุณ',
                'This app shortcut will be removed from your dashboard.',
                '此应用快捷方式将从首页移除。'
              )
        }
        confirmLabel={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? tr('ซ่อนแอป', 'Hide App', '隐藏应用')
            : tr('ลบแอป', 'Delete App', '删除应用')
        }
        cancelLabel={tr('ยกเลิก', 'Cancel', '取消')}
        tone={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? 'warning'
            : 'danger'
        }
        busy={deletingApp}
        onCancel={() => setPendingDeleteApp(null)}
        onConfirm={() => void confirmDeleteApp()}
      />
    </div>
  );
}
