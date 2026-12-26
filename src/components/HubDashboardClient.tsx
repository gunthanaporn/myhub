'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  Database,
  ExternalLink,
  Landmark,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  StickyNote,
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
} from '@/lib/registry';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { sanitizeAppUrl, slugifyAppName } from '@/lib/validation';
import {
  summarizeCondoLoanState,
  type HubWidgetBundle,
} from '@/lib/widgets';
import { AppIcon } from './AppIcon';
import { AnimatedNumber, FloatingToast, Reveal } from './ui/MotionPrimitives';

const PREVIEW_APPS_KEY = 'myhub-preview-apps';

interface HubDashboardClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  hubSchema: string;
  initialApps: HubApp[];
  initialWidgets: HubWidgetBundle;
}

type FilterMode = 'all' | 'internal' | 'external';

const formatThb = (value: number) =>
  new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(value);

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
  const [modalOpen, setModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<HubApp | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
  }, [mode, userId, initialApps, initialWidgets.condoLoan.status]);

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
        flashNotice('อัปเดตข้อมูลสรุปล่าสุดแล้ว');
      } else {
        flashNotice('ไม่สามารถรีเฟรชข้อมูลได้ในขณะนี้');
      }
    } finally {
      setRefreshingWidgets(false);
    }
  };

  const openCreateModal = () => {
    setEditingApp(null);
    setName('');
    setDescription('');
    setKind('internal');
    setUrl('/apps/');
    setSchemaName('');
    setCategory('personal');
    setIcon('Sparkles');
    setAccentColor('#4f46e5');
    setIsPinned(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (app: HubApp) => {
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
          ? 'URL ภายในต้องขึ้นต้นด้วย / เช่น /apps/finance'
          : 'URL ภายนอกต้องขึ้นต้นด้วย https:// หรือ http:// (หรือเว้นว่างไว้ก่อน)'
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
          flashNotice('อัปเดตแอปในโหมดพรีวิวแล้ว');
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
          flashNotice('เพิ่มแอปใหม่ในโหมดพรีวิวแล้ว');
        }
        setModalOpen(false);
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) {
        setFormError('ไม่สามารถเชื่อมต่อ Supabase ได้');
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
          icon: icon,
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
        flashNotice('บันทึกแอปลง Supabase แล้ว');
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (app: HubApp) => {
    const nextPinned = !app.isPinned;
    if (mode === 'preview' || !userId || !/^\d+$/.test(app.id)) {
      const next = apps.map((item) =>
        item.id === app.id ? { ...item, isPinned: nextPinned } : item
      );
      if (mode === 'preview') persistPreviewApps(next);
      else setApps(next);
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
    }
  };

  const handleDeleteApp = async (app: HubApp) => {
    const builtInInternal = isBuiltInInternalApp(app);
    const confirmMsg = builtInInternal
      ? `ต้องการซ่อน "${app.name}" จากหน้า MyHub ใช่ไหม?`
      : `ต้องการลบ "${app.name}" ออกจากหน้า MyHub ใช่ไหม?`;
    if (!window.confirm(confirmMsg)) return;

    if (mode === 'preview' || !userId || !/^\d+$/.test(app.id)) {
      const next = builtInInternal
        ? apps.map((item) =>
            item.id === app.id ? { ...item, isArchived: true } : item
          )
        : apps.filter((item) => item.id !== app.id);
      if (mode === 'preview') persistPreviewApps(next);
      else setApps(next);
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
      flashNotice('ลบแอปออกจาก Supabase แล้ว');
    }
  };

  const visibleApps = useMemo(() => {
    return apps
      .filter((app) => !app.isArchived)
      .filter((app) => (filter === 'all' ? true : app.kind === filter))
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return a.sortOrder - b.sortOrder;
      });
  }, [apps, filter]);

  const gunkeyApp = apps.find((a) => a.slug === 'gunkey-condo' || a.schemaName === 'gunkey');
  const subtrackApp = apps.find((a) => a.slug === 'subtrack' || a.schemaName === 'subtrack');

  return (
    <div className="space-y-8">
      {/* Preview / Setup banner */}
      {mode === 'preview' && (
        <div className="animate-fade-in flex flex-col gap-3 rounded-2xl border border-amber-200/90 bg-amber-50/90 p-4 text-sm text-amber-950 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-semibold">กำลังทำงานในโหมดพรีวิว (ยังไม่ได้เชื่อม Supabase กลาง)</div>
              <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-200/80">
                ตอนนี้สามารถทดลองเพิ่ม/แก้ไขแอปและใช้ Quick Notes ได้ทันที เมื่อพร้อมแล้วให้รันไฟล์ SQL ในโฟลเดอร์ `supabase/` และใส่ค่า ENV ตามคู่มือ
              </p>
            </div>
          </div>
          <Link
            href="/settings"
            className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-amber-700"
          >
            <Database className="h-3.5 w-3.5" />
            ดูเช็กลิสต์ตั้งค่า
          </Link>
        </div>
      )}

      <FloatingToast message={notice} onClose={() => setNotice(null)} />

      {/* Hero Heading */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50/80 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            Personal Command Center
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
            ศูนย์รวมเว็บแอปของคุณ
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            รวมทุกโปรเจกต์ไว้หน้าเดียว แชร์ Supabase โปรเจกต์กลางแบบแยก Schema เพื่อประหยัดโควต้าฟรีและต่อยอดได้ไม่จำกัด
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refreshWidgets}
            disabled={refreshingWidgets}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-indigo-500/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingWidgets ? 'animate-spin' : ''}`} />
            {refreshingWidgets ? 'กำลังอัปเดต...' : 'รีเฟรชสรุป'}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            เพิ่มแอป
          </button>
        </div>
      </section>

      {/* Live Cross-App Summary Widgets */}
      <section className="space-y-3">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            สรุปข้อมูลล่าสุดข้ามแอป
          </h2>
          <span className="text-[11px] text-slate-400">
            ดึงฝั่ง Server จาก `gunkey`, `subtrack`, `condoloan`, `hub`
          </span>
        </div>

        <div
          className={`grid gap-4 md:grid-cols-2 xl:grid-cols-4 transition-opacity duration-200 ${
            refreshingWidgets ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {/* GunKey Widget */}
          <div
            className="surface-card hover-lift stagger-item group flex flex-col rounded-2xl p-5"
            style={{ '--stagger-index': 0 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100/90 text-emerald-700 shadow-2xs transition-transform duration-200 group-hover:scale-105 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Building2 className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    GunKey Condo
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    schema: gunkey
                  </p>
                </div>
              </div>
              {gunkeyApp?.url && (
                <a
                  href={gunkeyApp.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-slate-800"
                  title="เปิด GunKey Condo"
                >
                  <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              )}
            </div>

            {widgets.gunkey.status === 'ready' ? (
              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ห้อง / ผู้เช่า</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {widgets.gunkey.roomNumber ? `ห้อง ${widgets.gunkey.roomNumber} · ` : ''}
                    {widgets.gunkey.activeTenantName ?? 'ว่าง'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">บิลค้างชำระ</span>
                  <span
                    className={`font-bold ${
                      widgets.gunkey.unpaidInvoicesCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {widgets.gunkey.unpaidInvoicesCount > 0 ? (
                      <>
                        {widgets.gunkey.unpaidInvoicesCount} บิล (
                        <AnimatedNumber
                          value={widgets.gunkey.unpaidInvoicesAmount}
                          prefix="฿"
                          format={(v) => formatThb(Math.round(v))}
                        />
                        )
                      </>
                    ) : (
                      'ไม่มีค้างชำระ'
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">งานแจ้งซ่อมเปิดอยู่</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {widgets.gunkey.openMaintenanceCount} รายการ
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">แจ้งเตือนใน 7 วัน</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {widgets.gunkey.upcomingRemindersCount} รายการ
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50/90 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                {widgets.gunkey.message ?? 'รอการเชื่อมต่อ schema gunkey'}
              </p>
            )}
          </div>

          {/* SubTrack Widget */}
          <div
            className="surface-card hover-lift stagger-item group flex flex-col rounded-2xl p-5"
            style={{ '--stagger-index': 1 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100/90 text-indigo-700 shadow-2xs transition-transform duration-200 group-hover:scale-105 dark:bg-indigo-500/15 dark:text-indigo-300">
                  <CalendarClock className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    SubTrack
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    schema: subtrack
                  </p>
                </div>
              </div>
              {subtrackApp?.url && (
                <a
                  href={subtrackApp.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-800"
                  title="เปิด SubTrack"
                >
                  <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              )}
            </div>

            {widgets.subtrack.status === 'ready' ? (
              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">เฉลี่ยสุทธิต่อเดือน</span>
                  <AnimatedNumber
                    value={widgets.subtrack.monthlyNetThb}
                    prefix="฿"
                    format={(v) => formatThb(Math.round(v))}
                    className="font-bold text-indigo-600 dark:text-indigo-300"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">รายการที่ใช้งานอยู่</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {widgets.subtrack.activeCount} บริการ
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">สมาชิกตี้หารค้างจ่าย</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      widgets.subtrack.unpaidMembersCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {widgets.subtrack.unpaidMembersCount} คน
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ตัดรอบใน 7 วัน</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {widgets.subtrack.upcomingRenewals.length > 0
                      ? `${widgets.subtrack.upcomingRenewals[0].name} (อีก ${widgets.subtrack.upcomingRenewals[0].daysUntil} วัน)`
                      : 'ไม่มี'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50/90 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                {widgets.subtrack.message ?? 'รอการเชื่อมต่อ schema subtrack'}
              </p>
            )}
          </div>

          {/* Quick Notes Widget */}
          <div
            className="surface-card hover-lift stagger-item group flex flex-col rounded-2xl p-5"
            style={{ '--stagger-index': 2 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100/90 text-amber-700 shadow-2xs transition-transform duration-200 group-hover:scale-105 dark:bg-amber-500/15 dark:text-amber-300">
                  <StickyNote className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Quick Notes
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    ใน MyHub (/apps/notes)
                  </p>
                </div>
              </div>
              <Link
                href="/apps/notes"
                className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-slate-800"
                title="เปิด Quick Notes"
              >
                <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </div>

            {widgets.notes.status === 'ready' ? (
              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">โน้ตทั้งหมด</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    <AnimatedNumber value={widgets.notes.totalCount} format={(v) => String(Math.round(v))} /> รายการ
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ปักหมุดไว้</span>
                  <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    {widgets.notes.pinnedCount} รายการ
                  </span>
                </div>
                <div className="pt-1 text-slate-500 dark:text-slate-400 truncate">
                  ล่าสุด: {widgets.notes.latestTitle ?? 'ยังไม่มีโน้ต'}
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50/90 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                {widgets.notes.message ?? 'เปิดใช้งานได้ทันทีใน /apps/notes'}
              </p>
            )}
          </div>

          {/* CondoLoan Tracker Widget */}
          <div
            className="surface-card hover-lift stagger-item group flex flex-col rounded-2xl p-5"
            style={{ '--stagger-index': 3 } as React.CSSProperties}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100/90 text-teal-700 shadow-2xs transition-transform duration-200 group-hover:scale-105 dark:bg-teal-500/15 dark:text-teal-300">
                  <Landmark className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    CondoLoan Tracker
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    ใน MyHub (/apps/condo-loan)
                  </p>
                </div>
              </div>
              <Link
                href="/apps/condo-loan"
                className="btn-interactive inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-teal-50 hover:text-teal-600 dark:hover:bg-slate-800"
                title="เปิด CondoLoan Tracker"
              >
                <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </div>

            {widgets.condoLoan.status === 'ready' ? (
              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    {(widgets.condoLoan.accountsCount ?? 1) > 1
                      ? `เงินต้นคงเหลือ (${widgets.condoLoan.accountsCount} บัญชี)`
                      : 'เงินต้นคงเหลือ'}
                  </span>
                  <AnimatedNumber
                    value={widgets.condoLoan.remainingPrincipal}
                    prefix="฿"
                    format={(v) => formatThb(Math.round(v))}
                    className="font-bold text-teal-700 dark:text-teal-300"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">ความคืบหน้า</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {widgets.condoLoan.payoffProgressPercent.toFixed(1)}% ({widgets.condoLoan.paidInstallmentsCount} งวด)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">งวดถัดไป</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      widgets.condoLoan.overdueCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {widgets.condoLoan.nextDueDate
                      ? widgets.condoLoan.overdueCount > 0
                        ? `เลยกำหนด ${widgets.condoLoan.overdueCount} งวด`
                        : formatThaiDate(widgets.condoLoan.nextDueDate)
                      : 'ผ่อนครบแล้ว'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    ครบ {formatMilestoneLabel(widgets.condoLoan.refinanceMilestoneMonths)} Refinance
                  </span>
                  <span
                    className={`font-semibold tabular-nums ${
                      widgets.condoLoan.refinanceStatus === 'due'
                        ? 'text-rose-600 dark:text-rose-400'
                        : widgets.condoLoan.refinanceStatus === 'soon'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {widgets.condoLoan.refinanceDaysRemaining === null
                      ? '-'
                      : widgets.condoLoan.refinanceDaysRemaining <= 0
                        ? 'ถึงกำหนดแล้ว'
                        : `อีก ${widgets.condoLoan.refinanceDaysRemaining} วัน`}
                  </span>
                </div>
                {widgets.condoLoan.housingBenefitEnabled &&
                  (widgets.condoLoan.housingBenefitMonthlyRate ?? 0) > 0 && (
                    <div className="mt-2 rounded-xl border border-teal-200/75 bg-teal-50/70 px-2.5 py-2 text-[11px] tabular-nums dark:border-teal-800/50 dark:bg-teal-950/35">
                      <div className="flex items-center justify-between gap-2 text-teal-800 dark:text-teal-300">
                        <span className="font-medium">
                          ธ.ก.ส. ช่วย ฿{formatThb(widgets.condoLoan.housingBenefitMonthlyRate ?? 0)}/ด.
                        </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          จ่ายเอง ฿{formatThb(widgets.condoLoan.monthlyOutOfPocket ?? 0)}/ด.
                        </span>
                      </div>
                      {(widgets.condoLoan.housingBenefitCumulative ?? 0) > 0 && (
                        <div className="mt-0.5 text-[10px] text-teal-700/85 dark:text-teal-300/80">
                          รับสวัสดิการสะสมแล้ว ฿
                          {formatThb(widgets.condoLoan.housingBenefitCumulative ?? 0)}
                        </div>
                      )}
                    </div>
                  )}
              </div>
            ) : (
              <p className="mt-4 rounded-xl bg-slate-50/90 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                {widgets.condoLoan.message ?? 'เปิดใช้งานได้ทันทีใน /apps/condo-loan'}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Apps Launcher Grid */}
      <Reveal delay={60}>
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              เว็บแอปทั้งหมด ({visibleApps.length})
            </h2>
            <div className="flex items-center gap-1 rounded-xl border border-slate-200/70 bg-slate-100/80 p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-800/80">
              {[
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'internal', label: 'ใน MyHub' },
                { id: 'external', label: 'เว็บภายนอก (.vercel.app)' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id as FilterMode)}
                  className={`btn-interactive rounded-lg px-3 py-1.5 ${
                    filter === tab.id
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div key={filter} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleApps.map((app, idx) => {
              const hasUrl = Boolean(app.url);
              return (
                <div
                  key={app.id}
                  style={{ '--stagger-index': Math.min(idx, 6) } as React.CSSProperties}
                  className="surface-card hover-lift stagger-item group relative flex flex-col rounded-2xl p-5 hover:border-indigo-300/90 dark:hover:border-indigo-500/50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white shadow-md transition-transform duration-200 ease-out group-hover:scale-105 group-hover:-rotate-3"
                      style={{ backgroundColor: app.accentColor }}
                    >
                      <AppIcon icon={app.icon} className="h-5 w-5" />
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(app)}
                        title={app.isPinned ? 'เลิกปักหมุด' : 'ปักหมุด'}
                        className={`btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                          app.isPinned
                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'
                            : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(app)}
                        title="แก้ไข"
                        className="btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteApp(app)}
                        title="ลบ"
                        className="btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {app.name}
                      </h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          app.kind === 'internal'
                            ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {app.kind === 'internal' ? 'ใน MyHub' : 'External'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {app.description || 'ไม่มีคำอธิบาย'}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="truncate font-mono text-[11px] text-slate-400">
                      {app.schemaName ? `schema: ${app.schemaName}` : 'no schema'}
                    </span>

                    {app.kind === 'internal' ? (
                      <Link
                        href={app.url || '/'}
                        className="btn-interactive inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-indigo-400"
                      >
                        เปิดแอป
                        <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </Link>
                    ) : hasUrl ? (
                      <a
                        href={app.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-interactive inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-indigo-400"
                      >
                        เปิดเว็บ
                        <ExternalLink className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openEditModal(app)}
                        className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        ตั้งค่า URL
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Add New App Card */}
            <button
              type="button"
              onClick={openCreateModal}
              className="btn-interactive hover-lift group flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200/90 bg-white/50 p-6 text-center hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900/35 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 transition-transform duration-200 group-hover:scale-110 group-hover:rotate-90 dark:bg-indigo-500/15 dark:text-indigo-300">
                <Plus className="h-5 w-5" />
              </span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                เพิ่มโปรเจกต์ใหม่
              </span>
              <span className="max-w-[200px] text-xs text-slate-500 dark:text-slate-400">
                สร้าง Route ใหม่ใต้ `/apps/...` หรือแปะลิงก์ `.vercel.app`
              </span>
            </button>
          </div>
        </section>
      </Reveal>

      {/* Add / Edit App Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="hub-app-modal-title"
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="animate-modal-enter my-auto w-full max-w-lg rounded-3xl border border-slate-200/90 bg-white p-6 shadow-2xl shadow-slate-900/20 dark:border-slate-800 dark:bg-slate-900">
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
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  ใน MyHub (/apps/...)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKind('external');
                    if (url.startsWith('/')) setUrl('');
                  }}
                  className={`btn-interactive rounded-lg py-2 ${
                    kind === 'external'
                      ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  เว็บภายนอก (.vercel.app)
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
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    PostgreSQL Schema
                  </label>
                  <input
                    type="text"
                    value={schemaName}
                    onChange={(e) => setSchemaName(e.target.value)}
                    placeholder="เช่น finance"
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {kind === 'internal' ? 'Route Path *' : 'URL (เว้นว่างไว้ก่อนได้)'}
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
                  className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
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
                  className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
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
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-2xs dark:bg-indigo-500/20 dark:text-indigo-200'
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
                            ? 'ring-2 ring-offset-2 ring-indigo-500 dark:ring-offset-slate-900'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: color }}
                        aria-label={`เลือกสี ${color}`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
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
                  className="btn-interactive rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 hover:brightness-105 disabled:opacity-50"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
