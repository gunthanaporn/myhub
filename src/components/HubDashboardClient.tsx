'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  ExternalLink,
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
type LiveWidgetKey = 'condoLoan' | 'subtrack' | 'gunkey' | 'notes';

interface AttentionItem {
  id: string;
  label: string;
  tone: 'rose' | 'amber' | 'sky';
  href: string | null;
  external?: boolean;
}

const formatThb = (value: number) =>
  new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(value);

function getBangkokHeaderMeta(isoTimestamp: string): {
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

  let greeting = 'สวัสดี';
  if (hour >= 5 && hour < 12) greeting = 'สวัสดีตอนเช้า';
  else if (hour >= 12 && hour < 17) greeting = 'สวัสดีตอนบ่าย';
  else if (hour >= 17 && hour < 21) greeting = 'สวัสดีตอนเย็น';
  else greeting = 'สวัสดีตอนค่ำ';

  const dateLabel = new Intl.DateTimeFormat('th-TH', {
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
  if (slug === 'quick-notes' || url === '/apps/notes') {
    return 'notes';
  }
  return null;
}

function isWideWidgetKey(key: LiveWidgetKey): boolean {
  return key === 'condoLoan' || key === 'gunkey';
}

function getFriendlyExternalHost(url: string): string {
  if (!url) return 'ยังไม่ตั้งค่าลิงก์';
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
  const [apps, setApps] = useState<HubApp[]>(initialApps);
  const [widgets, setWidgets] = useState<HubWidgetBundle>(initialWidgets);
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

      if (initialWidgets.condoLoan.status === 'preview') {
        try {
          const scopedKey = userId
            ? `${CONDOLOAN_STORAGE_KEY}:${userId}`
            : CONDOLOAN_STORAGE_KEY;
          const rawLoan =
            localStorage.getItem(scopedKey) ??
            localStorage.getItem(CONDOLOAN_STORAGE_KEY);
          const parsedLoan = rawLoan ? validateAndNormalizeState(JSON.parse(rawLoan)) : null;
          const loanState = parsedLoan ?? createDefaultMockState();
          const summary = summarizeCondoLoanState(loanState, getBangkokTodayIso());
          setWidgets((prev) => ({ ...prev, condoLoan: summary }));
        } catch {
          const summary = summarizeCondoLoanState(
            createDefaultMockState(),
            getBangkokTodayIso()
          );
          setWidgets((prev) => ({ ...prev, condoLoan: summary }));
        }
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [
    mode,
    userId,
    initialApps,
    initialWidgets.condoLoan.status,
    initialWidgets.notes.status,
  ]);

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
        flashNotice('อัปเดตข้อมูลล่าสุดแล้ว');
      } else {
        flashNotice('ไม่สามารถรีเฟรชข้อมูลได้ในขณะนี้');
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
      setFormError('กรุณากรอกชื่อแอป');
      return;
    }

    const safeUrl = sanitizeAppUrl(url, kind);
    if (safeUrl === null) {
      setFormError(
        kind === 'internal'
          ? 'ลิงก์ภายในต้องขึ้นต้นด้วย / เช่น /apps/finance'
          : 'ลิงก์ภายนอกต้องขึ้นต้นด้วย https:// หรือ http:// (หรือเว้นว่างไว้ก่อน)'
      );
      return;
    }

    const slug = editingApp?.slug || slugifyAppName(trimmedName);
    const cleanedSchema = schemaName.trim().toLowerCase();
    if (cleanedSchema && !/^[a-z_][a-z0-9_]*$/.test(cleanedSchema)) {
      setFormError('ชื่อ Schema ต้องเป็นตัวพิมพ์เล็กภาษาอังกฤษ ตัวเลข หรือ _ เท่านั้น');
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
          flashNotice('อัปเดตข้อมูลแอปแล้ว');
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
          flashNotice('เพิ่มแอปใหม่แล้ว');
        }
        setModalOpen(false);
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) {
        setFormError('ไม่สามารถเชื่อมต่อฐานข้อมูลได้');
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
        flashNotice('บันทึกการแก้ไขเรียบร้อย');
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
        flashNotice('บันทึกแอปเรียบร้อย');
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ');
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
      flashNotice(nextPinned ? `ปักหมุด "${app.name}" แล้ว` : `เลิกปักหมุด "${app.name}" แล้ว`);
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
      flashNotice(nextPinned ? `ปักหมุด "${app.name}" แล้ว` : `เลิกปักหมุด "${app.name}" แล้ว`);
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
        flashNotice(builtInInternal ? 'ซ่อนแอปจากหน้าแรกแล้ว' : 'ลบแอปออกจากรายการแล้ว');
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
          flashNotice('ซ่อนแอปจากหน้า MyHub แล้ว');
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
        flashNotice('ลบแอปเรียบร้อยแล้ว');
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
    () => getBangkokHeaderMeta(widgets.generatedAt),
    [widgets.generatedAt]
  );

  const gunkeyApp = activeApps.find((a) => getLiveWidgetKey(a) === 'gunkey');
  const subtrackApp = activeApps.find((a) => getLiveWidgetKey(a) === 'subtrack');

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];

    if (widgets.condoLoan.status === 'ready') {
      if (widgets.condoLoan.overdueCount > 0) {
        items.push({
          id: 'condoloan-overdue',
          label: `ผ่อนคอนโดเลยกำหนด ${widgets.condoLoan.overdueCount} งวด`,
          tone: 'rose',
          href: '/apps/condo-loan',
        });
      }
      if (widgets.condoLoan.refinanceStatus === 'due') {
        items.push({
          id: 'condoloan-refinance',
          label: 'ถึงรอบรีไฟแนนซ์คอนโดแล้ว',
          tone: 'amber',
          href: '/apps/condo-loan',
        });
      }
    }

    if (widgets.gunkey.status === 'ready') {
      if (widgets.gunkey.unpaidInvoicesCount > 0) {
        items.push({
          id: 'gunkey-unpaid',
          label: `GunKey ค้างชำระ ${widgets.gunkey.unpaidInvoicesCount} บิล`,
          tone: widgets.gunkey.overdueInvoicesCount > 0 ? 'rose' : 'amber',
          href: gunkeyApp?.url || null,
          external: true,
        });
      }
      if (
        widgets.gunkey.leaseDaysRemaining !== null &&
        widgets.gunkey.leaseDaysRemaining <= 30
      ) {
        items.push({
          id: 'gunkey-lease',
          label:
            widgets.gunkey.leaseDaysRemaining <= 0
              ? 'สัญญาเช่า GunKey ครบกำหนดแล้ว'
              : `สัญญาเช่าเหลืออีก ${widgets.gunkey.leaseDaysRemaining} วัน`,
          tone: 'amber',
          href: gunkeyApp?.url || null,
          external: true,
        });
      }
    }

    if (widgets.subtrack.status === 'ready') {
      if (widgets.subtrack.unpaidMembersCount > 0) {
        items.push({
          id: 'subtrack-unpaid',
          label: `ตี้หาร SubTrack ค้างจ่าย ${widgets.subtrack.unpaidMembersCount} คน`,
          tone: 'amber',
          href: subtrackApp?.url || null,
          external: true,
        });
      }
      const nextRenewal = widgets.subtrack.upcomingRenewals[0];
      if (nextRenewal && nextRenewal.daysUntil <= 3) {
        items.push({
          id: 'subtrack-renewal',
          label:
            nextRenewal.daysUntil === 0
              ? `${nextRenewal.name} ตัดรอบวันนี้`
              : `${nextRenewal.name} ตัดรอบใน ${nextRenewal.daysUntil} วัน`,
          tone: 'sky',
          href: subtrackApp?.url || null,
          external: true,
        });
      }
    }

    return items;
  }, [widgets, gunkeyApp?.url, subtrackApp?.url]);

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
      return 'ติดตามการผ่อนคอนโดและดอกเบี้ย';
    }
    if (widgetKey === 'gunkey') {
      if (widgets.gunkey.status === 'ready') {
        return widgets.gunkey.roomNumber
          ? `${widgets.gunkey.condoName} · ห้อง ${widgets.gunkey.roomNumber}`
          : widgets.gunkey.condoName;
      }
      return 'จัดการคอนโดปล่อยเช่า';
    }
    if (widgetKey === 'subtrack') {
      return 'ค่าสมาชิกรายเดือน & ตี้หาร';
    }
    if (widgetKey === 'notes') {
      return 'สมุดโน้ตส่วนตัว';
    }
    if (app.kind === 'external') {
      return getFriendlyExternalHost(app.url);
    }
    return 'แอปใน MyHub';
  };

  const renderCardBody = (app: HubApp, widgetKey: LiveWidgetKey | null) => {
    if (widgetKey === 'condoLoan') {
      const c = widgets.condoLoan;
      if (c.status !== 'ready') {
        return (
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {c.message ?? 'เปิดเพื่อเริ่มติดตามการผ่อนคอนโด'}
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
                    ? `เงินต้นคงเหลือรวม (${c.accountsCount} บัญชี)`
                    : 'เงินต้นคงเหลือ'}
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
              <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold tabular-nums text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                {c.payoffProgressPercent.toFixed(1)}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-valuenow={Math.round(c.payoffProgressPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="ความคืบหน้าการตัดเงินต้นคอนโด"
              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-600 to-emerald-500 transition-all duration-500 ease-out"
                style={{ width: `${progressWidth}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>ชำระแล้ว {c.paidInstallmentsCount} งวด</span>
              <span>เหลือ {c.remainingInstallmentsCount} งวด</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">งวดถัดไป</div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  c.overdueCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {c.nextDueDate
                  ? c.overdueCount > 0
                    ? `เลย ${c.overdueCount} งวด`
                    : formatThaiDate(c.nextDueDate)
                  : 'ผ่อนครบแล้ว'}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                รีไฟแนนซ์ {formatMilestoneLabel(c.refinanceMilestoneMonths)}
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
                    ? 'ถึงกำหนดแล้ว'
                    : `อีก ${c.refinanceDaysRemaining} วัน`}
              </div>
            </div>

            <div className="min-w-0">
              {showBenefit ? (
                <>
                  <div className="truncate text-[11px] text-teal-600 dark:text-teal-400">
                    จ่ายเอง/เดือน
                  </div>
                  <div className="privacy-sensitive mt-0.5 truncate font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    ฿{formatThb(c.monthlyOutOfPocket ?? 0)}
                  </div>
                </>
              ) : (
                <>
                  <div className="truncate text-[11px] text-slate-400 dark:text-slate-500">
                    ประหยัดดอกเบี้ย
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
            {s.message ?? 'ติดตามค่าสมาชิกรายเดือนและวันตัดรอบ'}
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
                  ยอดเฉลี่ยสุทธิต่อเดือน
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <AnimatedNumber
                    value={s.monthlyNetThb}
                    prefix="฿"
                    format={(v) => formatThb(Math.round(v))}
                    className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                  />
                  <span className="text-xs font-medium text-slate-400">/เดือน</span>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {s.activeCount} บริการ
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
                    {isOverBudget ? 'เกินงบที่ตั้งไว้' : `ใช้ไป ${budgetPercent}% ของงบ`}
                  </span>
                  <span className="privacy-sensitive">งบ ฿{formatThb(s.monthlyBudgetThb)}</span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">ตี้หารค้างจ่าย</div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  s.unpaidMembersCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {s.unpaidMembersCount > 0 ? `${s.unpaidMembersCount} คน` : 'ครบทุกคน'}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">ตัดรอบใน 7 วัน</div>
              <div className="mt-0.5 truncate font-semibold text-slate-800 dark:text-slate-200">
                {nextRenewal
                  ? `${nextRenewal.name} (${nextRenewal.daysUntil === 0 ? 'วันนี้' : `${nextRenewal.daysUntil} วัน`})`
                  : 'ไม่มีรายการ'}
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
            {g.message ?? 'จัดการคอนโดปล่อยเช่า สัญญาเช่า และใบแจ้งหนี้'}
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
                    บิลค้างชำระ ({g.unpaidInvoicesCount} บิล)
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
                    ค่าเช่า · ผู้เช่า {g.activeTenantName}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <AnimatedNumber
                      value={g.activeMonthlyRent}
                      prefix="฿"
                      format={(v) => formatThb(Math.round(v))}
                      className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                    />
                    <span className="text-xs font-medium text-slate-400">/เดือน</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    สถานะห้องปล่อยเช่า
                  </div>
                  <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                    ห้องว่าง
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
                  ? 'เกินกำหนด'
                  : 'รอชำระ'
                : g.activeTenantName
                  ? 'ชำระครบแล้ว'
                  : 'พร้อมเช่า'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3.5 text-xs dark:border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">สัญญาเช่า</div>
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
                    ? 'ครบกำหนดแล้ว'
                    : `เหลือ ${g.leaseDaysRemaining} วัน`}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">งานแจ้งซ่อม</div>
              <div
                className={`mt-0.5 truncate font-semibold tabular-nums ${
                  g.openMaintenanceCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {g.openMaintenanceCount > 0 ? `${g.openMaintenanceCount} รายการ` : 'ไม่มีค้าง'}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">เตือนใน 7 วัน</div>
              <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                {g.upcomingRemindersCount > 0 ? `${g.upcomingRemindersCount} รายการ` : 'ไม่มี'}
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
            {n.message ?? 'เปิดเพื่อจดไอเดียและบันทึกด่วนส่วนตัว'}
          </p>
        );
      }

      return (
        <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                โน้ตที่บันทึกไว้
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <AnimatedNumber
                  value={n.totalCount}
                  format={(v) => String(Math.round(v))}
                  className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50"
                />
                <span className="text-xs font-medium text-slate-400">รายการ</span>
              </div>
            </div>

            {n.pinnedCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Pin className="h-3 w-3" />
                ปักหมุด {n.pinnedCount}
              </span>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
            <div className="border-l-2 border-amber-400/80 pl-3">
              <div className="text-[11px] text-slate-400 dark:text-slate-500">ล่าสุด</div>
              <div className="mt-0.5 line-clamp-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                {n.latestTitle ?? 'ยังไม่มีโน้ต — กดเพื่อเริ่มจดโน้ตแรก'}
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <p className="mt-4 flex-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {app.description || 'คลิกเพื่อเปิดใช้งานแอปนี้'}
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
              <span className="font-semibold">กำลังใช้งานโหมดทดลอง</span>
              <span className="text-amber-800/90 dark:text-amber-200/80">
                {' '}— ข้อมูลจะบันทึกชั่วคราวบนอุปกรณ์นี้ เชื่อมต่อบัญชีเพื่อซิงก์ข้อมูลจริงข้ามทุกอุปกรณ์
              </span>
            </div>
          </div>
          <Link
            href="/settings"
            className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-amber-700"
          >
            <Settings className="h-3.5 w-3.5" />
            ตั้งค่าการเชื่อมต่อ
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
            รวม {activeApps.length} แอปของคุณไว้หน้าเดียว · อัปเดตล่าสุด{' '}
            <span className="tabular-nums">{headerMeta.timeLabel}</span> น.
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
            {refreshingWidgets ? 'กำลังอัปเดต...' : 'รีเฟรช'}
          </button>
          <button
            type="button"
            id="hub-add-app-btn"
            onClick={openCreateModal}
            className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
          >
            <Plus className="h-4 w-4" />
            เพิ่มแอป
          </button>
        </div>
      </section>

      {/* Contextual Attention Strip (rendered only when there are actionable items) */}
      {attentionItems.length > 0 && (
        <section aria-label="รายการที่ควรติดตาม" className="flex flex-wrap items-center gap-2">
          {attentionItems.map((item) => {
            const toneClass =
              item.tone === 'rose'
                ? 'border-rose-200/90 bg-rose-50/85 text-rose-800 hover:bg-rose-100/80 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/60'
                : item.tone === 'amber'
                  ? 'border-amber-200/90 bg-amber-50/85 text-amber-900 hover:bg-amber-100/80 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/60'
                  : 'border-sky-200/90 bg-sky-50/85 text-sky-900 hover:bg-sky-100/80 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/60';
            const dotClass =
              item.tone === 'rose'
                ? 'bg-rose-500'
                : item.tone === 'amber'
                  ? 'bg-amber-500'
                  : 'bg-sky-500';

            const inner = (
              <>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
                <span>{item.label}</span>
                {item.href && <ArrowUpRight className="h-3 w-3 opacity-70" />}
              </>
            );

            if (!item.href) {
              return (
                <span
                  key={item.id}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${toneClass}`}
                >
                  {inner}
                </span>
              );
            }

            if (item.external) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`btn-interactive inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${toneClass}`}
                >
                  {inner}
                </a>
              );
            }

            return (
              <Link
                key={item.id}
                href={item.href}
                className={`btn-interactive inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${toneClass}`}
              >
                {inner}
              </Link>
            );
          })}
        </section>
      )}

      {/* Unified Bento Workspace */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            พื้นที่ทำงานของคุณ
          </h2>
          <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200/70 bg-slate-100/80 p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900/80">
            {(
              [
                { id: 'all', label: `ทั้งหมด (${filterCounts.all})` },
                { id: 'internal', label: `ใน MyHub (${filterCounts.internal})` },
                { id: 'external', label: `เว็บภายนอก (${filterCounts.external})` },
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
                    aria-label={`เปิด ${app.name}`}
                    className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
                  />
                ) : hasUrl ? (
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`เปิด ${app.name} ในแท็บใหม่`}
                    className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-200"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => openEditModal(app)}
                    aria-label={`ตั้งค่าลิงก์สำหรับ ${app.name}`}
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
                            aria-label="ปักหมุดไว้"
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
                        ตั้งค่าลิงก์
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
                        aria-label={`ตัวเลือกสำหรับ ${app.name}`}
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
                            {app.isPinned ? 'เลิกปักหมุด' : 'ปักหมุดไว้บนสุด'}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => openEditModal(app)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5 text-slate-400" />
                            แก้ไขข้อมูลแอป
                          </button>
                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void handleDeleteApp(app)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {builtInInternal ? 'ซ่อนจากหน้าแรก' : 'ลบแอป'}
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
                เพิ่มแอปหรือทางลัดใหม่
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                เชื่อมต่อเว็บแอปภายนอกหรือเพิ่มหน้าเครื่องมือใหม่เข้าพื้นที่ทำงานของคุณ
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
                {editingApp ? `แก้ไข ${editingApp.name}` : 'เพิ่มแอปใหม่เข้า MyHub'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="ปิดหน้าต่าง"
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
                  แอปใน MyHub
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
                  เว็บภายนอก
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ชื่อแอป *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="เช่น Finance Tracker"
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ชื่อ Schema (ถ้ามี)
                  </label>
                  <input
                    type="text"
                    value={schemaName}
                    onChange={(e) => setSchemaName(e.target.value)}
                    placeholder="เช่น finance"
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {kind === 'internal' ? 'เส้นทางในแอป *' : 'ลิงก์เว็บแอป (เว้นว่างไว้ก่อนได้)'}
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
                  คำอธิบายสั้นๆ
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="สรุปหน้าที่ของแอปนี้"
                  className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-500 dark:focus:ring-slate-700/50"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ไอคอน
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
                    สีประจำแอป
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
                        aria-label={`เลือกสี ${color}`}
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
                ปักหมุดไว้ด้านบนสุดของหน้าแรก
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
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-interactive rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึก'}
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
            ? `ซ่อน "${pendingDeleteApp.name}" จากหน้าแรก?`
            : `ลบ "${pendingDeleteApp?.name ?? ''}" ออกจาก MyHub?`
        }
        description={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? 'แอปจะถูกซ่อนออกจากหน้าแรกชั่วคราว แต่ข้อมูลภายในแอปยังคงอยู่ครบถ้วน'
            : 'รายการทางลัดแอปนี้จะถูกลบออกจากหน้าแรกของคุณ'
        }
        confirmLabel={
          pendingDeleteApp && isBuiltInInternalApp(pendingDeleteApp)
            ? 'ซ่อนแอป'
            : 'ลบแอป'
        }
        cancelLabel="ยกเลิก"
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
