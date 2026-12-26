'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  Eye,
  FileImage,
  FileText,
  FolderArchive,
  Link2,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatThaiDate, isValidIsoDate } from '@/lib/condoloan/dates';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_BYTES,
} from '@/lib/condoloan/storage';
import type {
  CondoDocument,
  CondoDocumentCategory,
  LoanAccountDescriptor,
} from '@/lib/condoloan/types';
import { AnimatedNumber, Reveal } from '@/components/ui/MotionPrimitives';
import {
  DOCUMENT_CATEGORY_META,
  formatFileSize,
} from './formatters';

interface DocumentsTabProps {
  mode: 'preview' | 'authenticated';
  documents: CondoDocument[];
  accounts: LoanAccountDescriptor[];
  todayIso: string;
  onUploadDocument: (input: {
    file: File;
    title: string;
    category: CondoDocumentCategory;
    documentDate: string;
    linkedAccountId?: string;
    linkedInstallmentNumber?: number;
    note: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDocument: (doc: CondoDocument) => Promise<void>;
  onPreviewDocument: (doc: CondoDocument) => void;
}

const ALL_CATEGORIES: CondoDocumentCategory[] = [
  'receipt',
  'baac_claim',
  'loan_contract',
  'title_deed',
  'insurance',
  'tax_cert',
  'expense_receipt',
  'other',
];

const QUICK_DOC_PRESETS: Array<{
  category: CondoDocumentCategory;
  title: string;
}> = [
  { category: 'receipt', title: 'ใบเสร็จชำระค่างวดธนาคาร' },
  { category: 'baac_claim', title: 'หลักฐานเบิกสวัสดิการ ธ.ก.ส.' },
  { category: 'loan_contract', title: 'สัญญากู้เงิน / สัญญารีไฟแนนซ์' },
  { category: 'title_deed', title: 'หนังสือกรรมสิทธิ์ห้องชุด (อช.2)' },
  { category: 'insurance', title: 'กรมธรรม์อัคคีภัย / ประกัน MRTA' },
  { category: 'tax_cert', title: 'หนังสือรับรองดอกเบี้ยเงินกู้ประจำปี' },
];

export function DocumentsTab({
  mode,
  documents,
  accounts,
  todayIso,
  onUploadDocument,
  onDeleteDocument,
  onPreviewDocument,
}: DocumentsTabProps) {
  const [filterCategory, setFilterCategory] = useState<'all' | CondoDocumentCategory>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Upload form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CondoDocumentCategory>('receipt');
  const [documentDate, setDocumentDate] = useState(todayIso);
  const [linkedAccountId, setLinkedAccountId] = useState<string>('');
  const [linkedInstText, setLinkedInstText] = useState<string>('');
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const accountNameMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const d of documents) {
      const y = d.documentDate.slice(0, 4);
      if (y) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [documents]);

  const counts = useMemo(() => {
    let receipts = 0;
    let baac = 0;
    let coreDocs = 0;
    let totalBytes = 0;
    for (const d of documents) {
      totalBytes += d.fileSize || 0;
      if (d.category === 'receipt') receipts += 1;
      if (d.category === 'baac_claim') baac += 1;
      if (
        d.category === 'loan_contract' ||
        d.category === 'title_deed' ||
        d.category === 'insurance' ||
        d.category === 'tax_cert'
      ) {
        coreDocs += 1;
      }
    }
    return { total: documents.length, receipts, baac, coreDocs, totalBytes };
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...documents]
      .filter((doc) => {
        if (filterCategory !== 'all' && doc.category !== filterCategory) return false;
        if (selectedYear !== 'all' && !doc.documentDate.startsWith(selectedYear)) return false;
        if (q) {
          const hay = `${doc.title} ${doc.fileName} ${doc.note}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.documentDate !== b.documentDate) {
          return b.documentDate.localeCompare(a.documentDate);
        }
        return b.uploadedAt.localeCompare(a.uploadedAt);
      });
  }, [documents, filterCategory, selectedYear, searchQuery]);

  const handleFileSelected = (file: File | null) => {
    setFormError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const mime = (file.type || '').toLowerCase();
    if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mime)) {
      setFormError('รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น');
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      setFormError('ขนาดไฟล์ต้องไม่เกิน 15 MB');
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const cleanedName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(cleanedName || file.name);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedFile) {
      setFormError('กรุณาเลือกไฟล์รูปภาพหรือ PDF ที่ต้องการอัปโหลด');
      return;
    }
    if (!title.trim()) {
      setFormError('กรุณากรอกชื่อเอกสาร');
      return;
    }
    if (!isValidIsoDate(documentDate)) {
      setFormError('กรุณาเลือกวันที่เอกสารให้ถูกต้อง');
      return;
    }

    const parsedInst = linkedInstText.trim() ? Math.round(Number(linkedInstText)) : undefined;
    if (
      parsedInst !== undefined &&
      (!Number.isFinite(parsedInst) || parsedInst < 1 || parsedInst > 720)
    ) {
      setFormError('เลขงวดที่ผูกต้องอยู่ระหว่าง 1–720');
      return;
    }

    setUploading(true);
    try {
      const res = await onUploadDocument({
        file: selectedFile,
        title: title.trim(),
        category,
        documentDate,
        linkedAccountId: linkedAccountId || undefined,
        linkedInstallmentNumber: parsedInst,
        note: note.trim(),
      });
      if (!res.ok) {
        setFormError(res.error ?? 'อัปโหลดเอกสารไม่สำเร็จ');
        return;
      }
      setSelectedFile(null);
      setTitle('');
      setLinkedInstText('');
      setNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>เอกสารในคลังทั้งหมด</span>
            <FolderArchive className="h-4 w-4 text-[#3f7660] dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
            <AnimatedNumber value={counts.total} format={(v) => String(Math.round(v))} /> ไฟล์
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            พื้นที่ใช้ไปรวม {formatFileSize(counts.totalBytes)}
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>ใบเสร็จค่างวดธนาคาร</span>
            <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            {counts.receipts} ไฟล์
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            แนบได้ทั้งจากหน้านี้และหน้าบันทึกค่างวด
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>หลักฐานเบิกสวัสดิการ ธ.ก.ส.</span>
            <Building2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
            {counts.baac} ไฟล์
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            เก็บใบเสร็จ/เอกสารเบิกย้อนหลังทุกเดือน
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>สัญญา / อช.2 / ประกัน / ภาษี</span>
            <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
            {counts.coreDocs} ไฟล์
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {mode === 'authenticated'
              ? 'จัดเก็บแบบส่วนตัว (Private Storage + RLS)'
              : 'โหมดพรีวิว (เก็บในเบราว์เซอร์ชั่วคราว)'}
          </p>
        </article>
      </section>

      <Reveal delay={40}>
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Upload New Document Card */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
            <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              อัปโหลดใบเสร็จ / เอกสารคอนโด
            </h2>
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
              รองรับ JPG, PNG, WebP, HEIC และ PDF ขนาดไม่เกิน 15 MB
            </p>

            {/* Quick preset chips */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK_DOC_PRESETS.map((preset) => (
                <button
                  key={preset.category}
                  type="button"
                  onClick={() => {
                    setCategory(preset.category);
                    if (!title.trim()) setTitle(preset.title);
                  }}
                  className="rounded-lg border border-stone-200/80 bg-stone-50 px-2 py-1 text-[10px] font-semibold text-stone-600 transition hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  + {DOCUMENT_CATEGORY_META[preset.category].shortLabel}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {/* Drop/File Picker */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300">
                  เลือกไฟล์ (รูปภาพ / PDF)
                </label>
                <label
                  htmlFor="vault-file-input"
                  className="mt-1 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-200 bg-stone-50/70 px-4 py-5 text-center transition hover:border-[#3f7660] hover:bg-emerald-50/30 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-emerald-600"
                >
                  <Upload className="h-5 w-5 text-[#3f7660] dark:text-emerald-400" />
                  <span className="mt-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200">
                    {selectedFile ? selectedFile.name : 'แตะเพื่อเลือกไฟล์จากเครื่อง'}
                  </span>
                  <span className="mt-0.5 text-[11px] text-stone-400 dark:text-slate-500">
                    {selectedFile
                      ? `${formatFileSize(selectedFile.size)} · พร้อมอัปโหลด`
                      : 'ใบเสร็จธนาคาร PDF, รูปสลิป, โฉนด อช.2, กรมธรรม์'}
                  </span>
                  <input
                    ref={fileInputRef}
                    id="vault-file-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                    onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label
                  htmlFor="vault-doc-category"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  หมวดหมู่เอกสาร
                </label>
                <select
                  id="vault-doc-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CondoDocumentCategory)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {DOCUMENT_CATEGORY_META[cat].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="vault-doc-title"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  ชื่อเอกสาร
                </label>
                <input
                  id="vault-doc-title"
                  type="text"
                  required
                  maxLength={160}
                  placeholder="เช่น ใบเสร็จค่างวด ธ.ค. 69, สัญญาเงินกู้หลัก"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="vault-doc-date"
                    className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                  >
                    วันที่เอกสาร
                  </label>
                  <input
                    id="vault-doc-date"
                    type="date"
                    required
                    value={documentDate}
                    onChange={(e) => setDocumentDate(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vault-doc-inst"
                    className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                  >
                    ผูกงวดที่ (ไม่บังคับ)
                  </label>
                  <input
                    id="vault-doc-inst"
                    type="number"
                    min={1}
                    max={720}
                    placeholder="เช่น 12"
                    value={linkedInstText}
                    onChange={(e) => setLinkedInstText(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              {accounts.length > 1 && (
                <div>
                  <label
                    htmlFor="vault-doc-account"
                    className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                  >
                    ผูกบัญชีสินเชื่อ (ไม่บังคับ)
                  </label>
                  <select
                    id="vault-doc-account"
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="">เอกสารระดับคอนโดรวม (ไม่ระบุบัญชี)</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="vault-doc-note"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  หมายเหตุ (ไม่บังคับ)
                </label>
                <input
                  id="vault-doc-note"
                  type="text"
                  maxLength={300}
                  placeholder="เช่น เลขที่กรมธรรม์, เลขที่ใบเสร็จ..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {formError && (
                <div className="animate-fade-in rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                id="vault-upload-submit-btn"
                disabled={uploading}
                className="btn-interactive inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-55 dark:from-emerald-700 dark:to-teal-600"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    กำลังอัปโหลดเอกสาร...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    อัปโหลดเก็บเข้าคลังเอกสาร
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Document Vault List */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6 lg:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <FolderArchive className="h-4.5 w-4.5 text-[#3f7660] dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                  คลังเอกสารและใบเสร็จคอนโด ({filteredDocs.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    placeholder="ค้นหาชื่อเอกสาร..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="input-smooth w-44 rounded-xl border border-stone-200 bg-white py-1.5 pr-3 pl-8 text-xs text-stone-800 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                </div>
                <select
                  aria-label="กรองตามปี พ.ศ."
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="input-smooth rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="all">ทุกปี</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      พ.ศ. {Number(y) + 543}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Category filter pills */}
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className={`btn-interactive rounded-xl px-2.5 py-1 text-[11px] font-semibold ${
                  filterCategory === 'all'
                    ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                ทั้งหมด ({documents.length})
              </button>
              {ALL_CATEGORIES.map((cat) => {
                const count = documents.filter((d) => d.category === cat).length;
                if (count === 0 && filterCategory !== cat) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilterCategory(cat)}
                    className={`btn-interactive rounded-xl px-2.5 py-1 text-[11px] font-semibold ${
                      filterCategory === cat
                        ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {DOCUMENT_CATEGORY_META[cat].shortLabel} ({count})
                  </button>
                );
              })}
            </div>

            {/* List */}
            <div className="mt-4 divide-y divide-stone-100 dark:divide-slate-800">
              {filteredDocs.length === 0 ? (
                <div className="py-12 text-center text-xs text-stone-400 dark:text-slate-500">
                  <FolderArchive className="mx-auto h-8 w-8 opacity-40" />
                  <p className="mt-2 font-medium">ยังไม่มีเอกสารตามตัวกรองที่เลือก</p>
                  <p className="mt-0.5 text-[11px]">
                    อัปโหลดใบเสร็จค่างวด, อช.2, สัญญาเงินกู้ หรือกรมธรรม์ไว้เรียกดูได้ทุกที่
                  </p>
                </div>
              ) : (
                filteredDocs.map((doc) => {
                  const meta = DOCUMENT_CATEGORY_META[doc.category];
                  const isPdf =
                    doc.mimeType === 'application/pdf' ||
                    doc.fileName.toLowerCase().endsWith('.pdf');
                  const isConfirming = confirmDeleteId === doc.id;
                  const linkedAccName = doc.linkedAccountId
                    ? accountNameMap.get(doc.linkedAccountId)
                    : null;

                  return (
                    <div
                      key={doc.id}
                      className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            isPdf
                              ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-300'
                          }`}
                        >
                          {isPdf ? (
                            <FileText className="h-4.5 w-4.5" />
                          ) : (
                            <FileImage className="h-4.5 w-4.5" />
                          )}
                        </span>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.shortLabel}
                            </span>
                            <span className="text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                              {formatThaiDate(doc.documentDate)} · {formatFileSize(doc.fileSize)}
                            </span>
                            {doc.linkedInstallmentNumber !== undefined && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                <Link2 className="h-2.5 w-2.5" />
                                งวดที่ {doc.linkedInstallmentNumber}
                                {linkedAccName ? ` · ${linkedAccName}` : ''}
                              </span>
                            )}
                            {doc.linkedAdHocId && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                <Link2 className="h-2.5 w-2.5" />
                                รายการโปะกลางเดือน
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onPreviewDocument(doc)}
                            className="block truncate text-left text-sm font-semibold text-stone-900 hover:text-[#3f7660] dark:text-slate-100 dark:hover:text-emerald-400"
                          >
                            {doc.title}
                          </button>
                          <div className="truncate text-[11px] text-stone-500 dark:text-slate-400">
                            {doc.fileName}
                            {doc.note ? ` · ${doc.note}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPreviewDocument(doc)}
                          className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          เปิดดู
                        </button>

                        {isConfirming ? (
                          <div className="animate-fade-in flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void onDeleteDocument(doc);
                                setConfirmDeleteId(null);
                              }}
                              className="btn-interactive rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                            >
                              ยืนยันลบ
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-interactive rounded-lg border border-stone-200 px-2 py-1.5 text-[11px] text-stone-600 dark:border-slate-700 dark:text-slate-300"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(doc.id)}
                            aria-label={`ลบเอกสาร ${doc.title}`}
                            className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </Reveal>
    </div>
  );
}
