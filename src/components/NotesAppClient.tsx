'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Pencil,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { HubNote } from '@/lib/registry';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useLanguage } from './LanguageProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { FloatingToast } from './ui/MotionPrimitives';
import { ScrollStrip } from './ui/ScrollStrip';

const PREVIEW_NOTES_KEY = 'myhub-preview-notes';
const TAG_OPTIONS = ['general', 'idea', 'condo', 'sub', 'todo'];

interface NotesAppClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  hubSchema: string;
  initialNotes: HubNote[];
}

export function NotesAppClient({
  mode,
  userId,
  hubSchema,
  initialNotes,
}: NotesAppClientProps) {
  const { tr, intlLocale } = useLanguage();
  const [notes, setNotes] = useState<HubNote[]>(initialNotes);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tag, setTag] = useState('general');
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [pendingDeleteNote, setPendingDeleteNote] = useState<HubNote | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const mobileTitleInputRef = useRef<HTMLInputElement | null>(null);
  const desktopTitleInputRef = useRef<HTMLInputElement | null>(null);

  const getTagLabel = (t: string): string => {
    switch (t) {
      case 'general':
        return tr('ทั่วไป', 'general', '常规');
      case 'idea':
        return tr('ไอเดีย', 'idea', '想法');
      case 'condo':
        return tr('คอนโด', 'condo', '公寓');
      case 'sub':
        return tr('สมาชิก', 'sub', '订阅');
      case 'todo':
        return tr('ต้องทำ', 'todo', '待办');
      default:
        return t;
    }
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (mode !== 'preview') return;
    try {
      const raw = localStorage.getItem(PREVIEW_NOTES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as HubNote[];
        if (Array.isArray(parsed)) {
          const id = window.requestAnimationFrame(() => setNotes(parsed));
          return () => window.cancelAnimationFrame(id);
        }
      }
    } catch {
      // Ignore corrupt localStorage data
    }
  }, [mode]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const frameId = window.requestAnimationFrame(() => {
      mobileTitleInputRef.current?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(frameId);
    };
  }, [mobileSheetOpen]);

  const persistPreviewNotes = (next: HubNote[]) => {
    setNotes(next);
    try {
      localStorage.setItem(PREVIEW_NOTES_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setTag('general');
    setIsPinned(false);
    setErrorMsg(null);
  };

  const openMobileCreateSheet = () => {
    resetForm();
    if (activeTag !== 'all') {
      setTag(activeTag);
    }
    setMobileSheetOpen(true);
  };

  const startEdit = (note: HubNote) => {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setTag(note.tag);
    setIsPinned(note.isPinned);
    setErrorMsg(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileSheetOpen(true);
    } else {
      window.requestAnimationFrame(() => desktopTitleInputRef.current?.focus());
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg(tr('กรุณากรอกหัวข้อโน้ต', 'Please enter a note title.', '请输入笔记标题。'));
      return;
    }

    const wasEditing = Boolean(editingId);
    setSaving(true);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      if (mode === 'preview' || !userId) {
        if (editingId) {
          const next = notes.map((n) =>
            n.id === editingId
              ? { ...n, title: trimmedTitle, content, tag, isPinned, updatedAt: nowIso }
              : n
          );
          persistPreviewNotes(next);
        } else {
          const newNote: HubNote = {
            id: `note-${now.getTime()}`,
            title: trimmedTitle,
            content,
            tag,
            isPinned,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          persistPreviewNotes([newNote, ...notes]);
        }
        resetForm();
        setMobileSheetOpen(false);
        flashNotice(
          wasEditing
            ? tr('อัปเดตโน้ตแล้ว', 'Note updated', '笔记已更新')
            : tr('บันทึกโน้ตใหม่แล้ว', 'New note saved', '新笔记已保存')
        );
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) {
        setErrorMsg(tr('ไม่สามารถเชื่อมต่อฐานข้อมูลได้', 'Unable to connect to database.', '无法连接数据库。'));
        return;
      }

      if (editingId) {
        const { data, error } = await client
          .from('quick_notes')
          .update({ title: trimmedTitle, content, tag, is_pinned: isPinned })
          .eq('id', Number(editingId))
          .eq('user_id', userId)
          .select()
          .single();
        if (error) throw error;
        setNotes((prev) =>
          prev.map((n) =>
            n.id === editingId
              ? {
                  id: String(data.id),
                  title: String(data.title),
                  content: String(data.content ?? ''),
                  tag: String(data.tag ?? 'general'),
                  isPinned: Boolean(data.is_pinned),
                  createdAt: String(data.created_at),
                  updatedAt: String(data.updated_at),
                }
              : n
          )
        );
      } else {
        const { data, error } = await client
          .from('quick_notes')
          .insert({
            user_id: userId,
            title: trimmedTitle,
            content,
            tag,
            is_pinned: isPinned,
          })
          .select()
          .single();
        if (error) throw error;
        const created: HubNote = {
          id: String(data.id),
          title: String(data.title),
          content: String(data.content ?? ''),
          tag: String(data.tag ?? 'general'),
          isPinned: Boolean(data.is_pinned),
          createdAt: String(data.created_at),
          updatedAt: String(data.updated_at),
        };
        setNotes((prev) => [created, ...prev]);
      }

      resetForm();
      setMobileSheetOpen(false);
      flashNotice(
        wasEditing
          ? tr('อัปเดตโน้ตเรียบร้อย', 'Note updated', '笔记已更新')
          : tr('บันทึกโน้ตเรียบร้อย', 'Note saved', '笔记已保存')
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr('บันทึกไม่สำเร็จ', 'Failed to save note.', '保存失败。')
      );
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (note: HubNote) => {
    const nextPinned = !note.isPinned;
    if (mode === 'preview' || !userId) {
      persistPreviewNotes(
        notes.map((n) => (n.id === note.id ? { ...n, isPinned: nextPinned } : n))
      );
      flashNotice(
        nextPinned
          ? tr('ปักหมุดโน้ตแล้ว', 'Note pinned', '笔记已置顶')
          : tr('เลิกปักหมุดโน้ตแล้ว', 'Note unpinned', '已取消置顶')
      );
      return;
    }

    const client = getSupabaseBrowserClient(hubSchema);
    if (!client) return;
    const { error } = await client
      .from('quick_notes')
      .update({ is_pinned: nextPinned })
      .eq('id', Number(note.id))
      .eq('user_id', userId);
    if (!error) {
      setNotes((prev) =>
        prev.map((n) => (n.id === note.id ? { ...n, isPinned: nextPinned } : n))
      );
      flashNotice(
        nextPinned
          ? tr('ปักหมุดโน้ตแล้ว', 'Note pinned', '笔记已置顶')
          : tr('เลิกปักหมุดโน้ตแล้ว', 'Note unpinned', '已取消置顶')
      );
    }
  };

  const confirmDeleteNote = async () => {
    if (!pendingDeleteNote) return;
    const note = pendingDeleteNote;
    setDeleting(true);
    try {
      if (mode === 'preview' || !userId) {
        persistPreviewNotes(notes.filter((n) => n.id !== note.id));
        if (editingId === note.id) {
          resetForm();
          setMobileSheetOpen(false);
        }
        setPendingDeleteNote(null);
        flashNotice(
          tr(
            `ลบโน้ต "${note.title}" แล้ว`,
            `Deleted note "${note.title}"`,
            `已删除笔记“${note.title}”`
          )
        );
        return;
      }

      const client = getSupabaseBrowserClient(hubSchema);
      if (!client) return;
      const { error } = await client
        .from('quick_notes')
        .delete()
        .eq('id', Number(note.id))
        .eq('user_id', userId);
      if (!error) {
        setNotes((prev) => prev.filter((n) => n.id !== note.id));
        if (editingId === note.id) {
          resetForm();
          setMobileSheetOpen(false);
        }
        setPendingDeleteNote(null);
        flashNotice(
          tr(
            `ลบโน้ต "${note.title}" แล้ว`,
            `Deleted note "${note.title}"`,
            `已删除笔记“${note.title}”`
          )
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter((n) => (activeTag === 'all' ? true : n.tag === activeTag))
      .filter((n) =>
        q
          ? n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [notes, query, activeTag]);

  const renderFormFields = (titleInputRef: React.RefObject<HTMLInputElement | null>, isSheet: boolean) => (
    <>
      <div>
        <input
          ref={titleInputRef}
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={tr('หัวข้อโน้ต...', 'Note title...', '笔记标题...')}
          className="input-smooth w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-3 focus:ring-amber-500/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-amber-500/25"
        />
      </div>

      <div>
        <textarea
          rows={isSheet ? 4 : 5}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={tr(
            'จดไอเดีย ลิงก์ หรือรายการที่ต้องทำ...',
            'Write ideas, links, or to-dos...',
            '记录想法、链接或待办事项...'
          )}
          className="input-smooth w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-3 focus:ring-amber-500/15 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-amber-500/25"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TAG_OPTIONS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTag(t)}
            className={`btn-interactive rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              tag === t
                ? 'bg-amber-500 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            #{getTagLabel(t)}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
        <input
          type="checkbox"
          checked={isPinned}
          onChange={(e) => setIsPinned(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
        />
        {tr('ปักหมุดโน้ตนี้ไว้บนสุด', 'Pin this note to top', '置顶此笔记')}
      </label>

      {errorMsg && (
        <div className="animate-fade-in rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          disabled={saving}
          className="btn-interactive flex-1 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-2.5 text-xs font-semibold text-white shadow-sm shadow-amber-500/20 hover:brightness-105 disabled:opacity-50"
        >
          {saving
            ? tr('กำลังบันทึก...', 'Saving...', '保存中...')
            : editingId
              ? tr('อัปเดตโน้ต', 'Update Note', '更新笔记')
              : tr('บันทึกโน้ต', 'Save Note', '保存笔记')}
        </button>
        {(editingId || isSheet) && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setMobileSheetOpen(false);
            }}
            className="btn-interactive rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {tr('ยกเลิก', 'Cancel', '取消')}
          </button>
        )}
      </div>
    </>
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <FloatingToast message={notice} onClose={() => setNotice(null)} />

      {/* Page Header */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <Link
            href="/"
            className="group inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
            {tr('กลับหน้า MyHub', 'Back to MyHub', '返回 MyHub')}
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/20">
              <StickyNote className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                {tr('Quick Notes', 'Quick Notes', '快捷笔记')}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  'จดไอเดีย ลิงก์ และรายการสำคัญส่วนตัว',
                  'Capture personal ideas, links, and important tasks',
                  '记录个人想法、链接和重要事项'
                )}
                {mode === 'preview'
                  ? tr(
                      ' · บันทึกชั่วคราวบนอุปกรณ์นี้',
                      ' · Saved locally on this device',
                      ' · 暂存于当前设备'
                    )
                  : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Mobile Quick Add button */}
        <button
          type="button"
          id="notes-mobile-add-btn"
          onClick={openMobileCreateSheet}
          className="btn-interactive inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 text-xs font-semibold text-white shadow-sm shadow-amber-500/20 hover:brightness-105 lg:hidden"
        >
          <Plus className="h-4 w-4" />
          {tr('โน้ตใหม่', 'New Note', '新建笔记')}
        </button>
      </div>

      {/* Mobile Quick Capture Bar (so notes appear immediately on small screens) */}
      <button
        type="button"
        id="notes-mobile-quick-capture"
        onClick={openMobileCreateSheet}
        className="surface-card btn-interactive flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left lg:hidden"
      >
        <span className="flex items-center gap-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
            <Plus className="h-4 w-4" />
          </span>
          {tr(
            'จดโน้ตด่วน ไอเดีย หรือสิ่งที่ต้องทำ...',
            'Quick note, idea, or to-do...',
            '速记想法或待办事项...'
          )}
        </span>
        <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {tr('เขียน', 'Write', '记一笔')}
        </span>
      </button>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Desktop Persistent Form Column */}
        <form
          onSubmit={handleSubmit}
          className="surface-card hidden lg:col-span-4 lg:sticky lg:top-24 lg:block space-y-3 rounded-2xl p-5 h-fit"
        >
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Plus className="h-4 w-4 text-amber-500" />
            {editingId
              ? tr('แก้ไขโน้ต', 'Edit Note', '编辑笔记')
              : tr('เพิ่มโน้ตใหม่', 'Add New Note', '新建笔记')}
          </h2>
          {renderFormFields(desktopTitleInputRef, false)}
        </form>

        {/* Notes List Column */}
        <div className="min-w-0 lg:col-span-8 space-y-4">
          <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tr('ค้นหาโน้ต...', 'Search notes...', '搜索笔记...')}
                className="input-smooth w-full rounded-xl border border-slate-200 bg-white/90 py-2 pr-3 pl-9 text-sm outline-none focus:border-amber-500 focus:ring-3 focus:ring-amber-500/15 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <ScrollStrip
              ariaLabel={tr('กรองโน้ตตามแท็ก', 'Filter notes by tag', '按标签筛选笔记')}
              className="w-full sm:w-auto sm:max-w-[55%]"
              innerClassName="flex items-center gap-1.5 py-0.5"
            >
              {['all', ...TAG_OPTIONS].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setActiveTag(t)}
                  className={`btn-interactive shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    activeTag === t
                      ? 'bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-950'
                      : 'border border-slate-200 bg-white/90 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {t === 'all' ? tr('ทั้งหมด', 'All', '全部') : `#${getTagLabel(t)}`}
                </button>
              ))}
            </ScrollStrip>
          </div>

          {filteredNotes.length === 0 ? (
            <div className="animate-fade-in rounded-2xl border border-dashed border-slate-200 bg-white/60 p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
              {query.trim()
                ? tr('ไม่พบโน้ตที่ตรงกับคำค้นหา', 'No notes match your search.', '未找到匹配的笔记。')
                : tr(
                    'ยังไม่มีโน้ตในหมวดนี้ — กดเพิ่มโน้ตใหม่เพื่อเริ่มจดได้เลย',
                    'No notes in this tag yet — add a new note to get started.',
                    '该标签下暂无笔记 — 新建一条开始记录吧。'
                  )}
            </div>
          ) : (
            <div key={activeTag} className="grid gap-3 sm:grid-cols-2">
              {filteredNotes.map((note, idx) => (
                <article
                  key={note.id}
                  style={{ '--stagger-index': Math.min(idx, 6) } as React.CSSProperties}
                  className={`surface-card hover-lift stagger-item flex flex-col rounded-2xl p-4 ${
                    editingId === note.id
                      ? 'ring-2 ring-amber-400/70 dark:ring-amber-500/60'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {note.title}
                    </h3>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePin(note)}
                        aria-label={
                          note.isPinned
                            ? tr('เลิกปักหมุดโน้ต', 'Unpin note', '取消置顶笔记')
                            : tr('ปักหมุดโน้ต', 'Pin note', '置顶笔记')
                        }
                        className={`btn-interactive rounded-lg p-1.5 ${
                          note.isPinned
                            ? 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-400'
                            : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title={
                          note.isPinned
                            ? tr('เลิกปักหมุด', 'Unpin', '取消置顶')
                            : tr('ปักหมุด', 'Pin', '置顶')
                        }
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(note)}
                        aria-label={tr(
                          `แก้ไขโน้ต ${note.title}`,
                          `Edit note ${note.title}`,
                          `编辑笔记 ${note.title}`
                        )}
                        className="btn-interactive rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        title={tr('แก้ไข', 'Edit', '编辑')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteNote(note)}
                        aria-label={tr(
                          `ลบโน้ต ${note.title}`,
                          `Delete note ${note.title}`,
                          `删除笔记 ${note.title}`
                        )}
                        className="btn-interactive rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        title={tr('ลบ', 'Delete', '删除')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {note.content && (
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-slate-300 flex-1">
                      {note.content}
                    </p>
                  )}
                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      #{getTagLabel(note.tag)}
                    </span>
                    <span className="tabular-nums">
                      {new Date(note.updatedAt).toLocaleDateString(intlLocale, {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Bottom Sheet Note Composer */}
      {mobileSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="notes-mobile-sheet-title"
          className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setMobileSheetOpen(false);
            }
          }}
        >
          <form
            onSubmit={handleSubmit}
            className="animate-sheet-enter w-full max-h-[90vh] overflow-y-auto rounded-t-3xl border border-b-0 border-slate-200/90 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl shadow-slate-900/25 space-y-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-200 dark:bg-slate-700"
            />
            <div className="flex items-center justify-between gap-2 pb-1">
              <h2
                id="notes-mobile-sheet-title"
                className="flex items-center gap-1.5 text-base font-bold text-slate-900 dark:text-slate-50"
              >
                <Plus className="h-4 w-4 text-amber-500" />
                {editingId
                  ? tr('แก้ไขโน้ต', 'Edit Note', '编辑笔记')
                  : tr('เพิ่มโน้ตใหม่', 'Add New Note', '新建笔记')}
              </h2>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label={tr('ปิดหน้าต่าง', 'Close dialog', '关闭对话框')}
                className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderFormFields(mobileTitleInputRef, true)}
          </form>
        </div>
      )}

      {/* Delete Note Custom Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDeleteNote)}
        title={tr('ลบโน้ตนี้?', 'Delete this note?', '删除此笔记？')}
        description={
          pendingDeleteNote
            ? tr(
                `โน้ต "${pendingDeleteNote.title}" จะถูกลบออกอย่างถาวรและไม่สามารถกู้คืนได้`,
                `Note "${pendingDeleteNote.title}" will be permanently deleted and cannot be recovered.`,
                `笔记“${pendingDeleteNote.title}”将被永久删除，无法恢复。`
              )
            : undefined
        }
        confirmLabel={tr('ลบโน้ต', 'Delete Note', '删除笔记')}
        cancelLabel={tr('ยกเลิก', 'Cancel', '取消')}
        tone="danger"
        busy={deleting}
        onCancel={() => setPendingDeleteNote(null)}
        onConfirm={() => void confirmDeleteNote()}
      />
    </div>
  );
}
