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
import { useLanguage } from '@/components/LanguageProvider';
import { formatDisplayYearLabel, formatThaiDate, isValidIsoDate } from '@/lib/condoloan/dates';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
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
  formatFileSize,
  getDocumentCategoryMeta,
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

const QUICK_DOC_PRESETS_BY_LOCALE = {
  th: [
    { category: 'receipt', title: 'ใบเสร็จชำระค่างวดธนาคาร' },
    { category: 'baac_claim', title: 'หลักฐานเบิกสวัสดิการ ธ.ก.ส.' },
    { category: 'loan_contract', title: 'สัญญากู้เงิน / สัญญารีไฟแนนซ์' },
    { category: 'title_deed', title: 'หนังสือกรรมสิทธิ์ห้องชุด (อช.2)' },
    { category: 'insurance', title: 'กรมธรรม์อัคคีภัย / ประกัน MRTA' },
    { category: 'tax_cert', title: 'หนังสือรับรองดอกเบี้ยเงินกู้ประจำปี' },
  ],
  en: [
    { category: 'receipt', title: 'Bank Payment Receipt' },
    { category: 'baac_claim', title: 'BAAC Housing Benefit Claim' },
    { category: 'loan_contract', title: 'Loan / Refinance Agreement' },
    { category: 'title_deed', title: 'Condo Title Deed (Or.Chor.2)' },
    { category: 'insurance', title: 'Fire / MRTA Insurance Policy' },
    { category: 'tax_cert', title: 'Annual Loan Interest Tax Certificate' },
  ],
  zh: [
    { category: 'receipt', title: '银行还款收据' },
    { category: 'baac_claim', title: 'BAAC 住房补贴申领凭证' },
    { category: 'loan_contract', title: '贷款 / 转贷合同' },
    { category: 'title_deed', title: '公寓产权证（Or.Chor.2）' },
    { category: 'insurance', title: '火险 / MRTA 房贷保险单' },
    { category: 'tax_cert', title: '年度房贷利息抵税证明' },
  ],
} as const;

export function DocumentsTab({
  mode,
  documents,
  accounts,
  todayIso,
  onUploadDocument,
  onDeleteDocument,
  onPreviewDocument,
}: DocumentsTabProps) {
  const { locale, tr } = useLanguage();
  const docMeta = useMemo(() => getDocumentCategoryMeta(locale), [locale]);
  const quickPresets = QUICK_DOC_PRESETS_BY_LOCALE[locale];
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
    () => new Map(accounts.map((a) => [a.id, localizeKnownDefaultLabel(a.name, locale)])),
    [accounts, locale]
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
      setFormError(tr('รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น', 'Only images (JPG, PNG, WebP, HEIC) and PDF files are supported.', '仅支持图片（JPG、PNG、WebP、HEIC）和 PDF 文件。'));
      return;
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      setFormError(tr('ขนาดไฟล์ต้องไม่เกิน 15 MB', 'File size must not exceed 15 MB.', '文件大小不能超过 15 MB。'));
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
      setFormError(tr('กรุณาเลือกไฟล์รูปภาพหรือ PDF ที่ต้องการอัปโหลด', 'Please select an image or PDF file to upload.', '请选择要上传的图片或 PDF 文件。'));
      return;
    }
    if (!title.trim()) {
      setFormError(tr('กรุณากรอกชื่อเอกสาร', 'Please enter a document title.', '请输入文档标题。'));
      return;
    }
    if (!isValidIsoDate(documentDate)) {
      setFormError(tr('กรุณาเลือกวันที่เอกสารให้ถูกต้อง', 'Please enter a valid document date.', '请选择有效的文档日期。'));
      return;
    }

    const parsedInst = linkedInstText.trim() ? Math.round(Number(linkedInstText)) : undefined;
    if (
      parsedInst !== undefined &&
      (!Number.isFinite(parsedInst) || parsedInst < 1 || parsedInst > 720)
    ) {
      setFormError(tr('เลขงวดที่ผูกต้องอยู่ระหว่าง 1–720', 'Installment number must be between 1 and 720.', '关联期数必须在 1–720 之间。'));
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
        setFormError(res.error ?? tr('อัปโหลดเอกสารไม่สำเร็จ', 'Failed to upload document.', '上传文档失败。'));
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
            <span>{tr('เอกสารในคลังทั้งหมด', 'Total Documents', '文档总数')}</span>
            <FolderArchive className="h-4 w-4 text-[#3f7660] dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
            <AnimatedNumber value={counts.total} format={(v) => String(Math.round(v))} /> {tr('ไฟล์', 'files', '个文件')}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr('พื้นที่ใช้ไปรวม', 'Total storage used', '已用空间')} {formatFileSize(counts.totalBytes)}
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>{tr('ใบเสร็จค่างวดธนาคาร', 'Bank Receipts', '银行还款收据')}</span>
            <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            {counts.receipts} {tr('ไฟล์', 'files', '个文件')}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr('แนบได้ทั้งจากหน้านี้และหน้าบันทึกค่างวด', 'Attach from here or when logging a payment', '可在此处或记录还款时上传附件')}
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>{tr('หลักฐานเบิกสวัสดิการ ธ.ก.ส.', 'BAAC Claim Proofs', 'BAAC 补贴凭证')}</span>
            <Building2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
            {counts.baac} {tr('ไฟล์', 'files', '个文件')}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr('เก็บใบเสร็จ/เอกสารเบิกย้อนหลังทุกเดือน', 'Archive monthly benefit claims and receipts', '按月归档补贴申领凭证')}
          </p>
        </article>

        <article className="surface-card-warm hover-lift rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-slate-400">
            <span>{tr('สัญญา / อช.2 / ประกัน / ภาษี', 'Contracts / Deed / Insurance / Tax', '合同 / 产权证 / 保险 / 税务')}</span>
            <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
            {counts.coreDocs} {tr('ไฟล์', 'files', '个文件')}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {mode === 'authenticated'
              ? tr('จัดเก็บแบบส่วนตัว (Private Storage + RLS)', 'Private Storage + RLS', '私密存储（Private Storage + RLS）')
              : tr('โหมดพรีวิว (เก็บในเบราว์เซอร์ชั่วคราว)', 'Preview mode (temporary local browser)', '预览模式（仅浏览器临时保存）')}
          </p>
        </article>
      </section>

      <Reveal delay={40}>
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Upload New Document Card */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
            <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              {tr('อัปโหลดใบเสร็จ / เอกสารคอนโด', 'Upload Receipt / Document', '上传收据 / 公寓文档')}
            </h2>
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-slate-400">
              {tr('รองรับ JPG, PNG, WebP, HEIC และ PDF ขนาดไม่เกิน 15 MB', 'Supports JPG, PNG, WebP, HEIC, and PDF up to 15 MB', '支持 JPG、PNG、WebP、HEIC 和 PDF，最大 15 MB')}
            </p>

            {/* Quick preset chips */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {quickPresets.map((preset) => (
                <button
                  key={preset.category}
                  type="button"
                  onClick={() => {
                    setCategory(preset.category);
                    if (!title.trim()) setTitle(preset.title);
                  }}
                  className="rounded-lg border border-stone-200/80 bg-stone-50 px-2 py-1 text-[10px] font-semibold text-stone-600 transition hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  + {docMeta[preset.category].shortLabel}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {/* Drop/File Picker */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300">
                  {tr('เลือกไฟล์ (รูปภาพ / PDF)', 'Select File (Image / PDF)', '选择文件（图片 / PDF）')}
                </label>
                <label
                  htmlFor="vault-file-input"
                  className="mt-1 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-200 bg-stone-50/70 px-4 py-5 text-center transition hover:border-[#3f7660] hover:bg-emerald-50/30 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-emerald-600"
                >
                  <Upload className="h-5 w-5 text-[#3f7660] dark:text-emerald-400" />
                  <span className="mt-1.5 text-xs font-semibold text-stone-700 dark:text-slate-200">
                    {selectedFile ? selectedFile.name : tr('แตะเพื่อเลือกไฟล์จากเครื่อง', 'Tap to choose a file', '点击从设备选择文件')}
                  </span>
                  <span className="mt-0.5 text-[11px] text-stone-400 dark:text-slate-500">
                    {selectedFile
                      ? `${formatFileSize(selectedFile.size)} · ${tr('พร้อมอัปโหลด', 'Ready to upload', '准备上传')}`
                      : tr('ใบเสร็จธนาคาร PDF, รูปสลิป, โฉนด อช.2, กรมธรรม์', 'Bank PDF receipts, transfer slips, title deed, policy', '银行 PDF 收据、转账凭证、产权证、保单')}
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
                  {tr('หมวดหมู่เอกสาร', 'Category', '文档分类')}
                </label>
                <select
                  id="vault-doc-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CondoDocumentCategory)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {docMeta[cat].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="vault-doc-title"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('ชื่อเอกสาร', 'Document Title', '文档标题')}
                </label>
                <input
                  id="vault-doc-title"
                  type="text"
                  required
                  maxLength={160}
                  placeholder={tr('เช่น ใบเสร็จค่างวด ธ.ค. 69, สัญญาเงินกู้หลัก', 'e.g., Dec 2026 Payment Receipt, Main Loan Contract', '例如 2026年12月还款收据、主贷合同')}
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
                    {tr('วันที่เอกสาร', 'Document Date', '文档日期')}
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
                    {tr('ผูกงวดที่ (ไม่บังคับ)', 'Installment # (Optional)', '关联期数（可选）')}
                  </label>
                  <input
                    id="vault-doc-inst"
                    type="number"
                    min={1}
                    max={720}
                    placeholder={tr('เช่น 12', 'e.g., 12', '例如 12')}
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
                    {tr('ผูกบัญชีสินเชื่อ (ไม่บังคับ)', 'Loan Account (Optional)', '关联贷款账户（可选）')}
                  </label>
                  <select
                    id="vault-doc-account"
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="">{tr('เอกสารระดับคอนโดรวม (ไม่ระบุบัญชี)', 'Condo-wide (no specific account)', '公寓通用文档（不限账户）')}</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {localizeKnownDefaultLabel(acc.name, locale)}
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
                  {tr('หมายเหตุ (ไม่บังคับ)', 'Note (Optional)', '备注（可选）')}
                </label>
                <input
                  id="vault-doc-note"
                  type="text"
                  maxLength={300}
                  placeholder={tr('เช่น เลขที่กรมธรรม์, เลขที่ใบเสร็จ...', 'e.g., Policy no., receipt no....', '例如 保单号、收据编号…')}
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
                    {tr('กำลังอัปโหลดเอกสาร...', 'Uploading document...', '正在上传文档…')}
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    {tr('อัปโหลดเก็บเข้าคลังเอกสาร', 'Upload to Vault', '上传至文档库')}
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
                  {tr('คลังเอกสารและใบเสร็จคอนโด', 'Condo Document Vault', '公寓文档与收据库')} ({filteredDocs.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    placeholder={tr('ค้นหาชื่อเอกสาร...', 'Search documents...', '搜索文档名称…')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="input-smooth w-44 rounded-xl border border-stone-200 bg-white py-1.5 pr-3 pl-8 text-xs text-stone-800 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                </div>
                <select
                  aria-label={tr('กรองตามปี พ.ศ.', 'Filter by year', '按年份筛选')}
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="input-smooth rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="all">{tr('ทุกปี', 'All years', '全部年份')}</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {formatDisplayYearLabel(Number(y), locale)}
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
                {tr('ทั้งหมด', 'All', '全部')} ({documents.length})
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
                    {docMeta[cat].shortLabel} ({count})
                  </button>
                );
              })}
            </div>

            {/* List */}
            <div className="mt-4 divide-y divide-stone-100 dark:divide-slate-800">
              {filteredDocs.length === 0 ? (
                <div className="py-12 text-center text-xs text-stone-400 dark:text-slate-500">
                  <FolderArchive className="mx-auto h-8 w-8 opacity-40" />
                  <p className="mt-2 font-medium">{tr('ยังไม่มีเอกสารตามตัวกรองที่เลือก', 'No documents match your filters', '暂无符合筛选条件的文档')}</p>
                  <p className="mt-0.5 text-[11px]">
                    {tr('อัปโหลดใบเสร็จค่างวด, อช.2, สัญญาเงินกู้ หรือกรมธรรม์ไว้เรียกดูได้ทุกที่', 'Upload payment receipts, title deeds, loan contracts, or policies for anytime access.', '上传还款收据、产权证、贷款合同或保单，随时随地查阅。')}
                  </p>
                </div>
              ) : (
                filteredDocs.map((doc) => {
                  const meta = docMeta[doc.category];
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
                              {formatThaiDate(doc.documentDate, locale)} · {formatFileSize(doc.fileSize)}
                            </span>
                            {doc.linkedInstallmentNumber !== undefined && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                <Link2 className="h-2.5 w-2.5" />
                                {tr(`งวดที่ ${doc.linkedInstallmentNumber}`, `#${doc.linkedInstallmentNumber}`, `第 ${doc.linkedInstallmentNumber} 期`)}
                                {linkedAccName ? ` · ${linkedAccName}` : ''}
                              </span>
                            )}
                            {doc.linkedAdHocId && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                <Link2 className="h-2.5 w-2.5" />
                                {tr('รายการโปะกลางเดือน', 'Mid-month extra', '月中提前还款')}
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
                          {tr('เปิดดู', 'View', '查看')}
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
                              {tr('ยืนยันลบ', 'Confirm', '确认删除')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-interactive rounded-lg border border-stone-200 px-2 py-1.5 text-[11px] text-stone-600 dark:border-slate-700 dark:text-slate-300"
                            >
                              {tr('ยกเลิก', 'Cancel', '取消')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(doc.id)}
                            aria-label={tr(`ลบเอกสาร ${doc.title}`, `Delete ${doc.title}`, `删除 ${doc.title}`)}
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
