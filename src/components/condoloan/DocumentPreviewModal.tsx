'use client';

import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { formatThaiDate } from '@/lib/condoloan/dates';
import type { CondoDocument } from '@/lib/condoloan/types';
import { formatFileSize, getDocumentCategoryMeta } from './formatters';

interface DocumentPreviewModalProps {
  doc: CondoDocument | null;
  url: string | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onDelete?: (doc: CondoDocument) => void;
}

export function DocumentPreviewModal({
  doc,
  url,
  loading,
  error,
  onClose,
  onDelete,
}: DocumentPreviewModalProps) {
  const { locale, tr } = useLanguage();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmDeleteOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose, confirmDeleteOpen]);

  if (!doc) return null;

  const isPdf = doc.mimeType === 'application/pdf' || doc.fileName.toLowerCase().endsWith('.pdf');
  const isImage = doc.mimeType.startsWith('image/');
  const meta = getDocumentCategoryMeta(locale)[doc.category];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-title"
      className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !confirmDeleteOpen) onClose();
      }}
    >
      <div className="animate-sheet-enter flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-b-0 border-stone-200/90 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:my-auto sm:rounded-3xl sm:border-b sm:pb-0 dark:border-slate-800 dark:bg-slate-900">
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-200 sm:hidden dark:bg-slate-700"
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
              >
                {meta.shortLabel}
              </span>
              <span className="text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                {formatThaiDate(doc.documentDate, locale)} · {formatFileSize(doc.fileSize)}
              </span>
            </div>
            <h2
              id="doc-preview-title"
              className="mt-1 truncate text-sm font-bold text-stone-900 sm:text-base dark:text-slate-100"
            >
              {doc.title}
            </h2>
            <p className="truncate text-[11px] text-stone-500 dark:text-slate-400">
              {doc.fileName}
              {doc.note ? ` · ${doc.note}` : ''}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {url && (
              <>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-interactive inline-flex items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {tr('เปิดแท็บใหม่', 'Open in new tab', '在新标签页打开')}
                  </span>
                </a>
                <a
                  href={url}
                  download={doc.fileName}
                  className="btn-interactive inline-flex items-center gap-1 rounded-xl bg-[#3f7660] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#346451] dark:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {tr('ดาวน์โหลด', 'Download', '下载')}
                  </span>
                </a>
              </>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                aria-label={tr('ลบเอกสาร', 'Delete document', '删除文档')}
                className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-xl text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('ปิดหน้าต่าง', 'Close dialog', '关闭窗口')}
              className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="flex-1 overflow-auto bg-stone-50/70 p-4 dark:bg-slate-950/60">
          {loading ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center gap-2 text-xs text-stone-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-[#3f7660]" />
              {tr(
                'กำลังโหลดไฟล์เอกสารอย่างปลอดภัย...',
                'Loading document securely...',
                '正在安全加载文档...'
              )}
            </div>
          ) : error ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl bg-rose-50/80 p-6 text-center text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
              <FileText className="h-8 w-8 opacity-75" />
              <div className="font-semibold">
                {tr('ไม่สามารถแสดงไฟล์นี้ได้', 'Unable to preview this file', '无法预览此文件')}
              </div>
              <p className="max-w-md text-[11px]">{error}</p>
            </div>
          ) : url && isImage ? (
            <div className="flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={doc.title}
                className="max-h-[72vh] w-auto rounded-xl border border-stone-200/80 object-contain shadow-sm dark:border-slate-800"
              />
            </div>
          ) : url && isPdf ? (
            <iframe
              src={url}
              title={doc.title}
              className="h-[72vh] w-full rounded-xl border border-stone-200/80 bg-white dark:border-slate-800"
            />
          ) : (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center text-xs text-stone-500 dark:text-slate-400">
              <FileText className="h-10 w-10 opacity-60" />
              <p>
                {tr(
                  'ไฟล์ชนิดนี้ไม่สามารถพรีวิวในหน้าต่างนี้ได้ กรุณากดดาวน์โหลดหรือเปิดในแท็บใหม่',
                  'This file type cannot be previewed inline. Please download it or open in a new tab.',
                  '此文件类型无法在此窗口中预览，请下载或在新标签页中打开。'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title={tr('ลบเอกสารนี้?', 'Delete this document?', '删除此文档？')}
        description={tr(
          `ต้องการลบเอกสาร "${doc.title}" ออกจากคลังเอกสารใช่ไหม?`,
          `Remove "${doc.title}" from the Documents Vault?`,
          `确定要从文档库中删除“${doc.title}”吗？`
        )}
        confirmLabel={tr('ลบเอกสาร', 'Delete Document', '删除文档')}
        cancelLabel={tr('ยกเลิก', 'Cancel', '取消')}
        tone="danger"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          onDelete?.(doc);
          onClose();
        }}
      />
    </div>
  );
}
