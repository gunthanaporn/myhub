'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Eye,
  EyeOff,
  FileText,
  ImageUp,
  KeyRound,
  Loader2,
  Lock,
  Paperclip,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  getEffectiveBenefitRateForMonth,
  getEffectiveHousingBenefitConfig,
  getRowBenefitMonth,
} from '@/lib/condoloan/benefit';
import { formatThaiDate, formatThaiMonthYearFromYm, isValidIsoDate } from '@/lib/condoloan/dates';
import {
  getScheduledPaymentForInstallment,
  MAIN_LOAN_ACCOUNT_ID,
  previewPaymentImpact,
  round2,
  toAccountLoanState,
} from '@/lib/condoloan/engine';
import { parseBankReceiptText } from '@/lib/condoloan/receipt-parser';
import { ALLOWED_DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/condoloan/storage';
import type {
  AdHocPayment,
  CondoDocument,
  CondoDocumentCategory,
  CondoLoanState,
  LoanAccountDescriptor,
  ParsedBankReceipt,
  ReceiptScanResult,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  DOCUMENT_CATEGORY_META,
  formatBaht,
  formatFileSize,
  formatPercent,
  formatThb,
  LOAN_ACCOUNT_META,
} from './formatters';

const MAX_SCAN_UPLOAD_BYTES = Math.round(4.2 * 1024 * 1024);
const COMPRESS_IMAGE_THRESHOLD_BYTES = Math.round(2.0 * 1024 * 1024);
const MAX_SCAN_IMAGE_DIMENSION = 2000;
const PDF_PASSWORD_STORAGE_KEY = 'myhub:condoloan:pdf-password:v1';

function isPdfFile(file: File): boolean {
  return (
    file.type.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

function readSavedPdfPassword(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(PDF_PASSWORD_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Downscales large camera receipt photos (> 2 MB) on the client via Canvas so
 * they stay crisp for OCR/Vision while staying safely under Vercel's 4.5 MB body cap.
 */
async function prepareFileForScan(file: File): Promise<File> {
  const mime = (file.type || '').toLowerCase();
  const isCanvasImage =
    mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
  if (!isCanvasImage || file.size <= COMPRESS_IMAGE_THRESHOLD_BYTES) {
    return file;
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl!;
    });

    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = maxSide > MAX_SCAN_IMAGE_DIMENSION ? MAX_SCAN_IMAGE_DIMENSION / maxSide : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88)
    );
    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export type PaymentModalTarget =
  | {
      mode: 'scheduled';
      accountId: string;
      row: ScheduleRow;
    }
  | {
      mode: 'adhoc';
      accountId: string;
      existing?: AdHocPayment;
      defaultDate?: string;
    };

export interface PaymentDocumentUploadInput {
  file: File;
  title: string;
  category: CondoDocumentCategory;
  documentDate: string;
  linkedAccountId: string;
  linkedInstallmentNumber?: number;
  linkedAdHocId?: string;
  note: string;
}

interface PaymentModalProps {
  target: PaymentModalTarget | null;
  state: CondoLoanState;
  accounts: LoanAccountDescriptor[];
  nextDueRowByAccount?: Record<string, ScheduleRow | null>;
  documents?: CondoDocument[];
  todayIso: string;
  onClose: () => void;
  onSaveScheduled: (
    accountId: string,
    payload: {
      installmentNumber: number;
      paidDate: string;
      totalPaid: number;
      actualInterestPaid?: number | null;
      note: string;
      benefitClaim?: {
        yearMonth: string;
        isClaimed: boolean;
      };
    }
  ) => void;
  onUnmarkScheduled: (accountId: string, installmentNumber: number) => void;
  onSaveAdHoc: (
    accountId: string,
    payload: {
      id?: string;
      paidDate: string;
      amount: number;
      actualInterestPaid?: number | null;
      note: string;
    }
  ) => void;
  onDeleteAdHoc: (accountId: string, id: string) => void;
  onUploadPaymentDocument?: (
    input: PaymentDocumentUploadInput
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteDocument?: (doc: CondoDocument) => Promise<void>;
  onPreviewDocument?: (doc: CondoDocument) => void;
}

export function PaymentModal({
  target,
  state,
  accounts,
  nextDueRowByAccount,
  documents = [],
  todayIso,
  onClose,
  onSaveScheduled,
  onUnmarkScheduled,
  onSaveAdHoc,
  onDeleteAdHoc,
  onUploadPaymentDocument,
  onDeleteDocument,
  onPreviewDocument,
}: PaymentModalProps) {
  if (!target) return null;

  return (
    <PaymentModalContent
      key={
        target.mode === 'scheduled'
          ? `sched-${target.accountId}-${target.row.installmentNumber}-${target.row.paidDate ?? 'unpaid'}-${target.row.totalPaid}`
          : `adhoc-${target.accountId}-${target.existing?.id ?? 'new'}`
      }
      target={target}
      state={state}
      accounts={accounts}
      nextDueRowByAccount={nextDueRowByAccount}
      documents={documents}
      todayIso={todayIso}
      onClose={onClose}
      onSaveScheduled={onSaveScheduled}
      onUnmarkScheduled={onUnmarkScheduled}
      onSaveAdHoc={onSaveAdHoc}
      onDeleteAdHoc={onDeleteAdHoc}
      onUploadPaymentDocument={onUploadPaymentDocument}
      onDeleteDocument={onDeleteDocument}
      onPreviewDocument={onPreviewDocument}
    />
  );
}

function PaymentModalContent({
  target,
  state,
  accounts,
  nextDueRowByAccount,
  documents = [],
  todayIso,
  onClose,
  onSaveScheduled,
  onUnmarkScheduled,
  onSaveAdHoc,
  onDeleteAdHoc,
  onUploadPaymentDocument,
  onDeleteDocument,
  onPreviewDocument,
}: Omit<PaymentModalProps, 'target'> & { target: PaymentModalTarget }) {
  const [selectedAccountId, setSelectedAccountId] = useState(target.accountId);

  const scheduledRowByAccount = useMemo<Record<string, ScheduleRow | null>>(() => {
    if (target.mode !== 'scheduled') return {};
    const map: Record<string, ScheduleRow | null> = {};
    for (const acc of accounts) {
      map[acc.id] =
        acc.id === target.accountId
          ? target.row
          : nextDueRowByAccount?.[acc.id] ?? null;
    }
    return map;
  }, [target, accounts, nextDueRowByAccount]);

  const switchableScheduledCount = useMemo(() => {
    if (target.mode !== 'scheduled' || target.row.status === 'paid') return 0;
    return accounts.filter((acc) => {
      const row = scheduledRowByAccount[acc.id];
      return row !== null && row !== undefined && row.installmentNumber !== null;
    }).length;
  }, [target, accounts, scheduledRowByAccount]);

  const canSwitchAccount =
    (target.mode === 'adhoc' && !target.existing && accounts.length > 1) ||
    (target.mode === 'scheduled' &&
      target.row.status !== 'paid' &&
      switchableScheduledCount > 1);

  // Pre-generate a stable ID for newly created ad-hoc payments so receipts attached before saving link cleanly
  const [draftAdHocId] = useState<string | undefined>(() =>
    target.mode === 'adhoc'
      ? target.existing?.id ??
        `adhoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      : undefined
  );

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? accounts[0],
    [accounts, selectedAccountId]
  );

  const activeRow: ScheduleRow | null =
    target.mode === 'scheduled'
      ? scheduledRowByAccount[activeAccount.id] ?? target.row
      : null;

  const accountState = useMemo(
    () => toAccountLoanState(state, activeAccount.id) ?? state,
    [state, activeAccount.id]
  );

  const { config } = accountState;
  const existingScheduledOverride =
    target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null
      ? accountState.scheduledPayments[activeRow.installmentNumber]
      : undefined;

  const tierScheduledPayment =
    target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null
      ? getScheduledPaymentForInstallment(config, activeRow.installmentNumber)
      : config.scheduledPayment;

  const [paidDate, setPaidDate] = useState(() => {
    if (target.mode === 'scheduled') {
      return target.row.paidDate ?? target.row.dueDate ?? todayIso;
    }
    return target.existing?.paidDate ?? target.defaultDate ?? todayIso;
  });

  const [amountInput, setAmountInput] = useState(() => {
    if (target.mode === 'scheduled') {
      return String(target.row.totalPaid);
    }
    return String(target.existing?.amount ?? 20_000);
  });

  const [reconcileMode, setReconcileMode] = useState<'interest' | 'balance'>('interest');
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<CondoDocument | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);

  const [actualInterestInput, setActualInterestInput] = useState(() => {
    if (target.mode === 'scheduled') {
      const val = existingScheduledOverride?.actualInterestPaid;
      return val !== undefined && val !== null ? String(val) : '';
    }
    const val = target.existing?.actualInterestPaid;
    return val !== undefined && val !== null ? String(val) : '';
  });

  const [bankBalanceInput, setBankBalanceInput] = useState('');

  const [note, setNote] = useState(() => {
    if (target.mode === 'scheduled') return target.row.note ?? '';
    return target.existing?.note ?? '';
  });

  // Quick Fill: Hybrid File Scan (PDF Text + Gemini Vision) OR Paste Text
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [quickFillTab, setQuickFillTab] = useState<'scan' | 'text'>('scan');
  const [quickFillText, setQuickFillText] = useState('');
  const [quickFillApplied, setQuickFillApplied] = useState(false);

  const [scannedFile, setScannedFile] = useState<File | null>(null);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [scanResult, setScanResult] = useState<ReceiptScanResult | null>(null);
  const [scanDragActive, setScanDragActive] = useState(false);
  const [autoAttachScanned, setAutoAttachScanned] = useState(true);
  const [scannedFileAttached, setScannedFileAttached] = useState(false);
  const [savedPdfPassword, setSavedPdfPassword] = useState<string>(() => readSavedPdfPassword());
  const [pdfPasswordInput, setPdfPasswordInput] = useState('');
  const [showPdfPassword, setShowPdfPassword] = useState(false);
  const [rememberPdfPassword, setRememberPdfPassword] = useState(true);
  const scanFileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedTextReceipt = useMemo(
    () => (quickFillText.trim() ? parseBankReceiptText(quickFillText) : null),
    [quickFillText]
  );

  // Linked receipt attachments
  const [attachCategory, setAttachCategory] = useState<CondoDocumentCategory>('receipt');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachFileInputRef = useRef<HTMLInputElement | null>(null);

  const attachedDocs = useMemo(() => {
    if (!documents.length) return [];
    return documents.filter((d) => {
      if (d.linkedAccountId !== activeAccount.id) return false;
      if (target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null) {
        return d.linkedInstallmentNumber === activeRow.installmentNumber;
      }
      if (target.mode === 'adhoc' && draftAdHocId) {
        return d.linkedAdHocId === draftAdHocId;
      }
      return false;
    });
  }, [documents, activeAccount.id, target.mode, activeRow, draftAdHocId]);

  const benefitConfig = useMemo(() => getEffectiveHousingBenefitConfig(state), [state]);
  const isMainScheduled =
    target.mode === 'scheduled' && activeAccount.id === MAIN_LOAN_ACCOUNT_ID;
  const benefitMonth =
    target.mode === 'scheduled' && activeRow ? getRowBenefitMonth(activeRow) : '';
  const { rate: applicableBenefitRate } = useMemo(
    () =>
      isMainScheduled && benefitMonth
        ? getEffectiveBenefitRateForMonth(benefitConfig.rateHistory, benefitMonth)
        : { rate: 0, entry: null },
    [isMainScheduled, benefitMonth, benefitConfig.rateHistory]
  );
  const initialBenefitClaimed =
    isMainScheduled &&
    benefitConfig.enabled &&
    applicableBenefitRate > 0 &&
    benefitConfig.monthlyClaimOverrides[benefitMonth] !== false;
  const [claimBenefitThisMonth, setClaimBenefitThisMonth] = useState<boolean>(
    initialBenefitClaimed
  );

  const [confirmDestructive, setConfirmDestructive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSwitchAccount = (nextAccountId: string) => {
    if (nextAccountId === activeAccount.id) return;

    if (target.mode === 'scheduled') {
      const nextRow = scheduledRowByAccount[nextAccountId];
      if (!nextRow || nextRow.installmentNumber === null) return;
      const nextAccountState = toAccountLoanState(state, nextAccountId) ?? state;
      const nextOverride = nextAccountState.scheduledPayments[nextRow.installmentNumber];
      const nextInterest = nextOverride?.actualInterestPaid;

      setSelectedAccountId(nextAccountId);
      setPaidDate(nextRow.paidDate ?? nextRow.dueDate ?? todayIso);
      setAmountInput(String(nextRow.totalPaid));
      setActualInterestInput(
        nextInterest !== undefined && nextInterest !== null ? String(nextInterest) : ''
      );
      setBankBalanceInput('');
      setNote(nextRow.note ?? '');

      const nextIsMain = nextAccountId === MAIN_LOAN_ACCOUNT_ID;
      const nextBenefitMonth = getRowBenefitMonth(nextRow);
      const nextBenefitRate =
        nextIsMain && nextBenefitMonth
          ? getEffectiveBenefitRateForMonth(benefitConfig.rateHistory, nextBenefitMonth).rate
          : 0;
      setClaimBenefitThisMonth(
        nextIsMain &&
          benefitConfig.enabled &&
          nextBenefitRate > 0 &&
          benefitConfig.monthlyClaimOverrides[nextBenefitMonth] !== false
      );
      if (!nextIsMain) {
        setAttachCategory('receipt');
      }
      setQuickFillApplied(false);
      setScannedFileAttached(false);
      setConfirmDestructive(false);
      setAttachError(null);
      setErrorMsg(null);
      return;
    }

    setSelectedAccountId(nextAccountId);
    setBankBalanceInput('');
    setQuickFillApplied(false);
    setScannedFileAttached(false);
    setAttachError(null);
    setErrorMsg(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingDeleteDoc) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pendingDeleteDoc]);

  const uploadPaymentFile = async (
    file: File,
    options?: {
      category?: CondoDocumentCategory;
      overrideDate?: string;
      overrideNote?: string;
    }
  ): Promise<boolean> => {
    if (!onUploadPaymentDocument) return false;
    setAttachError(null);
    const mime = (file.type || '').toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isAllowedExt = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext);
    if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mime) && !isAllowedExt) {
      setAttachError('รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น');
      return false;
    }
    if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
      setAttachError('ขนาดไฟล์ต้องไม่เกิน 15 MB');
      return false;
    }

    const chosenCategory = options?.category ?? attachCategory;
    const candidateDate = options?.overrideDate ?? paidDate;
    const docDate = isValidIsoDate(candidateDate) ? candidateDate : todayIso;
    const isBaac = chosenCategory === 'baac_claim';
    const defaultTitle =
      target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null
        ? isBaac
          ? `หลักฐานเบิก ธ.ก.ส. งวดที่ ${activeRow.installmentNumber}`
          : `ใบเสร็จงวดที่ ${activeRow.installmentNumber} (${activeAccount.name})`
        : `สลิปโปะกลางเดือน ${formatThaiDate(docDate)}`;

    setUploadingDoc(true);
    try {
      const res = await onUploadPaymentDocument({
        file,
        title: defaultTitle,
        category: chosenCategory,
        documentDate: docDate,
        linkedAccountId: activeAccount.id,
        linkedInstallmentNumber:
          target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null
            ? activeRow.installmentNumber
            : undefined,
        linkedAdHocId: target.mode === 'adhoc' ? draftAdHocId : undefined,
        note: (options?.overrideNote ?? note).trim(),
      });
      if (!res.ok) {
        setAttachError(res.error ?? 'อัปโหลดไฟล์ไม่สำเร็จ');
        return false;
      }
      return true;
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleClearSavedPdfPassword = () => {
    try {
      window.localStorage.removeItem(PDF_PASSWORD_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    setSavedPdfPassword('');
    setPdfPasswordInput('');
  };

  const runReceiptScan = async (
    file: File,
    options?: { preferAi?: boolean; passwordOverride?: string }
  ) => {
    const preferAi = Boolean(options?.preferAi);
    const manualPassword = options?.passwordOverride;
    const effectivePassword =
      manualPassword !== undefined
        ? manualPassword
        : isPdfFile(file) && savedPdfPassword
          ? savedPdfPassword
          : '';

    setScannedFile(file);
    setScannedFileAttached(false);
    setQuickFillApplied(false);
    setScanResult(null);
    setScanningReceipt(true);

    try {
      const prepared = await prepareFileForScan(file);
      if (prepared.size > MAX_SCAN_UPLOAD_BYTES) {
        setScanResult({
          ok: false,
          aiVisionConfigured: true,
          error: 'ขนาดไฟล์เกิน 4.2 MB สำหรับสแกน (แนะนำครอปภาพหรือลดขนาดไฟล์ PDF ก่อนลองใหม่)',
        });
        return;
      }

      const fd = new FormData();
      fd.append('file', prepared);
      if (preferAi) fd.append('preferAi', 'true');
      if (effectivePassword) fd.append('pdfPassword', effectivePassword);

      const res = await fetch('/api/condoloan/receipts/scan', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json().catch(() => null)) as ReceiptScanResult | null;
      if (!data) {
        setScanResult({
          ok: false,
          aiVisionConfigured: true,
          error: `ไม่สามารถอ่านผลลัพธ์จากเซิร์ฟเวอร์ได้ (HTTP ${res.status})`,
        });
        return;
      }

      // Persist working PDF password in device-local localStorage ONLY when user explicitly opted in
      if (data.ok && data.wasEncryptedPdf && manualPassword) {
        if (rememberPdfPassword) {
          try {
            window.localStorage.setItem(PDF_PASSWORD_STORAGE_KEY, manualPassword);
            setSavedPdfPassword(manualPassword);
          } catch {
            // Ignore localStorage quota errors
          }
        }
        setPdfPasswordInput('');
      }

      setScanResult(data);
    } catch (err) {
      setScanResult({
        ok: false,
        aiVisionConfigured: true,
        error:
          err instanceof Error
            ? `เชื่อมต่อระบบสแกนไม่สำเร็จ: ${err.message}`
            : 'เชื่อมต่อระบบสแกนไม่สำเร็จ',
      });
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleScanFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPdfPasswordInput('');
    void runReceiptScan(file);
  };

  const applyParsedReceipt = async (
    receipt: ParsedBankReceipt | null | undefined,
    options?: { attachFile?: File | null }
  ) => {
    if (!receipt || receipt.matchedFieldsCount === 0) return;

    let appliedDate = paidDate;
    if (receipt.paidDate && receipt.paidDate >= config.startDate) {
      setPaidDate(receipt.paidDate);
      appliedDate = receipt.paidDate;
    }
    if (receipt.totalPaid !== undefined && receipt.totalPaid > 0) {
      setAmountInput(String(receipt.totalPaid));
    }
    if (receipt.interestPaid !== undefined) {
      setReconcileMode('interest');
      setActualInterestInput(String(receipt.interestPaid));
      setBankBalanceInput('');
    } else if (receipt.remainingPrincipal !== undefined) {
      setReconcileMode('balance');
      setBankBalanceInput(String(receipt.remainingPrincipal));
      setActualInterestInput('');
    }

    let appliedNote = note;
    if (!note.trim()) {
      const noteParts: string[] = [];
      if (receipt.annualRate !== undefined) {
        noteParts.push(`ดอกเบี้ยใบเสร็จ ${receipt.annualRate.toFixed(2)}%`);
      }
      if (receipt.accountNumber) {
        noteParts.push(`บช. ${receipt.accountNumber}`);
      }
      if (noteParts.length > 0) {
        appliedNote = noteParts.join(' · ');
        setNote(appliedNote);
      }
    }

    setQuickFillApplied(true);
    setErrorMsg(null);

    if (
      options?.attachFile &&
      autoAttachScanned &&
      !scannedFileAttached &&
      onUploadPaymentDocument
    ) {
      const uploaded = await uploadPaymentFile(options.attachFile, {
        category: 'receipt',
        overrideDate: appliedDate,
        overrideNote: appliedNote,
      });
      if (uploaded) {
        setScannedFileAttached(true);
      }
    }
  };

  const handleAttachReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadPaymentFile(file);
  };

  const parsedAmount = Number(amountInput);

  // Compute baseline preview (without interest override) to obtain exact previousPrincipal before this event
  const basePreview = useMemo(() => {
    if (!isValidIsoDate(paidDate) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return null;
    }
    if (target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null) {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'scheduled',
          installmentNumber: activeRow.installmentNumber,
          paidDate,
          totalPaid: parsedAmount,
          actualInterestPaid: null,
        },
        todayIso
      );
    }
    if (target.mode === 'adhoc') {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'adhoc',
          existingId: target.existing?.id,
          paidDate,
          amount: parsedAmount,
          actualInterestPaid: null,
        },
        todayIso
      );
    }
    return null;
  }, [target, activeRow, accountState, todayIso, paidDate, parsedAmount]);

  const reconciliation = useMemo(() => {
    if (reconcileMode === 'interest') {
      const trimmed = actualInterestInput.trim();
      if (!trimmed) {
        return {
          hasOverride: false,
          validActualInterest: null as number | null,
          impliedPrincipal: null as number | null,
          error: null as string | null,
        };
      }
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num < 0) {
        return {
          hasOverride: true,
          validActualInterest: null,
          impliedPrincipal: null,
          error: 'ยอดดอกเบี้ยตามใบเสร็จต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป',
        };
      }
      return {
        hasOverride: true,
        validActualInterest: round2(num),
        impliedPrincipal: null,
        error: null,
      };
    }

    // Quick Balance Reconcile mode: compute implied bank interest from latest remaining principal in bank app
    const trimmedBal = bankBalanceInput.trim();
    if (!trimmedBal) {
      return {
        hasOverride: false,
        validActualInterest: null as number | null,
        impliedPrincipal: null as number | null,
        error: null as string | null,
      };
    }
    const targetBal = Number(trimmedBal);
    if (!Number.isFinite(targetBal) || targetBal < 0) {
      return {
        hasOverride: true,
        validActualInterest: null,
        impliedPrincipal: null,
        error: 'ยอดเงินต้นคงเหลือตามแอปธนาคารต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป',
      };
    }
    if (!basePreview || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return {
        hasOverride: true,
        validActualInterest: null,
        impliedPrincipal: null,
        error: null,
      };
    }

    const prevBal = basePreview.previousPrincipal;
    if (targetBal > prevBal + 0.005) {
      return {
        hasOverride: true,
        validActualInterest: null,
        impliedPrincipal: null,
        error: `ยอดคงเหลือตามแอปต้องไม่สูงกว่าเงินต้นก่อนจ่าย (฿${formatThb(prevBal, 2)})`,
      };
    }
    const impliedPrincipal = round2(Math.max(0, prevBal - targetBal));
    const impliedInterest = round2(parsedAmount - impliedPrincipal);
    if (impliedInterest < -0.005) {
      return {
        hasOverride: true,
        validActualInterest: null,
        impliedPrincipal,
        error: `เงินต้นลดลง (฿${formatThb(impliedPrincipal, 2)}) มากกว่ายอดที่จ่ายครั้งนี้ (฿${formatThb(parsedAmount, 2)}) กรุณาตรวจสอบตัวเลข`,
      };
    }

    return {
      hasOverride: true,
      validActualInterest: Math.max(0, impliedInterest),
      impliedPrincipal,
      error: null,
    };
  }, [reconcileMode, actualInterestInput, bankBalanceInput, basePreview, parsedAmount]);

  const validActualInterest = reconciliation.validActualInterest;

  const preview = useMemo(() => {
    if (validActualInterest === null) return basePreview;
    if (!isValidIsoDate(paidDate) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return null;
    }
    if (target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null) {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'scheduled',
          installmentNumber: activeRow.installmentNumber,
          paidDate,
          totalPaid: parsedAmount,
          actualInterestPaid: validActualInterest,
        },
        todayIso
      );
    }
    if (target.mode === 'adhoc') {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'adhoc',
          existingId: target.existing?.id,
          paidDate,
          amount: parsedAmount,
          actualInterestPaid: validActualInterest,
        },
        todayIso
      );
    }
    return null;
  }, [
    basePreview,
    validActualInterest,
    target,
    activeRow,
    accountState,
    todayIso,
    paidDate,
    parsedAmount,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isValidIsoDate(paidDate)) {
      setErrorMsg('กรุณาเลือกวันที่ชำระให้ถูกต้อง');
      return;
    }
    if (paidDate < config.startDate) {
      setErrorMsg(
        `วันที่ชำระต้องไม่ก่อนวันเริ่มสัญญา (${formatThaiDate(config.startDate)})`
      );
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท');
      return;
    }
    if (reconciliation.error) {
      setErrorMsg(reconciliation.error);
      return;
    }

    if (target.mode === 'scheduled' && activeRow && activeRow.installmentNumber !== null) {
      onSaveScheduled(activeAccount.id, {
        installmentNumber: activeRow.installmentNumber,
        paidDate,
        totalPaid: round2(parsedAmount),
        actualInterestPaid: validActualInterest,
        note: note.trim(),
        ...(isMainScheduled &&
        benefitConfig.enabled &&
        applicableBenefitRate > 0 &&
        benefitMonth
          ? {
              benefitClaim: {
                yearMonth: benefitMonth,
                isClaimed: claimBenefitThisMonth,
              },
            }
          : {}),
      });
      onClose();
      return;
    }

    if (target.mode === 'adhoc') {
      onSaveAdHoc(activeAccount.id, {
        id: draftAdHocId,
        paidDate,
        amount: round2(parsedAmount),
        actualInterestPaid: validActualInterest,
        note: note.trim(),
      });
      onClose();
    }
  };

  const addQuickAmount = (delta: number) => {
    const base = target.mode === 'scheduled' ? tierScheduledPayment : 0;
    const current = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : base;
    setAmountInput(String(round2(current + delta)));
  };

  const activeAccountMeta = LOAN_ACCOUNT_META[activeAccount.category];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pendingDeleteDoc) onClose();
      }}
    >
      <div className="animate-sheet-enter max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-b-0 border-stone-200/90 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl shadow-slate-900/25 sm:my-auto sm:max-h-none sm:rounded-3xl sm:border-b sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-200 sm:hidden dark:bg-slate-700"
        />
        <div className="flex items-start justify-between gap-3">
          <div>
            {accounts.length > 1 && (
              <span
                className={`mb-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${activeAccountMeta.badgeClass}`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: activeAccountMeta.dotColor }}
                />
                {activeAccount.name}
              </span>
            )}
            <h2
              id="payment-modal-title"
              className="text-base font-bold text-stone-900 dark:text-slate-100"
            >
              {target.mode === 'scheduled'
                ? (activeRow ?? target.row).status === 'paid'
                  ? `แก้ไขการชำระ · งวดที่ ${(activeRow ?? target.row).installmentNumber}`
                  : `บันทึกการชำระ · งวดที่ ${(activeRow ?? target.row).installmentNumber}`
                : target.existing
                  ? 'แก้ไขการโปะกลางเดือน'
                  : 'บันทึกการโปะกลางเดือน (Ad-hoc)'}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
              {target.mode === 'scheduled'
                ? `วันครบกำหนด ${formatThaiDate((activeRow ?? target.row).dueDate)} · ค่างวดปกติ ฿${formatThb(tierScheduledPayment)}`
                : 'ระบบจะคำนวณดอกเบี้ยตามจำนวนวันจริงถึงวันที่โปะ และส่วนที่เหลือจะตัดเงินต้น 100% ทันที'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {canSwitchAccount && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300">
                {target.mode === 'scheduled'
                  ? 'เลือกบัญชีเงินกู้ที่ต้องการบันทึกค่างวด'
                  : 'เลือกบัญชีเงินกู้ที่ต้องการโปะ'}
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const meta = LOAN_ACCOUNT_META[acc.category];
                  const selected = acc.id === activeAccount.id;
                  const rowForAcc =
                    target.mode === 'scheduled' ? scheduledRowByAccount[acc.id] ?? null : null;
                  const isDisabled =
                    target.mode === 'scheduled' &&
                    (!rowForAcc || rowForAcc.installmentNumber === null);
                  return (
                    <button
                      key={acc.id}
                      id={`modal-account-pill-${acc.id}`}
                      type="button"
                      disabled={isDisabled}
                      aria-pressed={selected}
                      onClick={() => handleSwitchAccount(acc.id)}
                      className={`btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        selected
                          ? meta.pillActiveClass
                          : isDisabled
                            ? 'cursor-not-allowed border border-stone-200/70 bg-stone-100/70 text-stone-400 opacity-65 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500'
                            : 'border border-stone-200 bg-stone-50/80 text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: selected
                            ? '#ffffff'
                            : isDisabled
                              ? '#a8a29e'
                              : meta.dotColor,
                        }}
                      />
                      <span>{acc.name}</span>
                      {target.mode === 'scheduled' && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                            selected
                              ? 'bg-white/20 text-white'
                              : isDisabled
                                ? 'bg-stone-200/70 text-stone-500 dark:bg-slate-800 dark:text-slate-500'
                                : rowForAcc?.status === 'overdue'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                  : 'bg-stone-200/70 text-stone-600 dark:bg-slate-700/80 dark:text-slate-300'
                          }`}
                        >
                          {rowForAcc && rowForAcc.installmentNumber !== null
                            ? `งวด ${rowForAcc.installmentNumber}`
                            : 'ผ่อนครบแล้ว'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Collapsible Hybrid Bank Receipt Scanner & Quick Fill */}
          <div className="rounded-xl border border-sky-200/80 bg-sky-50/45 dark:border-sky-900/60 dark:bg-sky-950/20">
            <button
              type="button"
              id="modal-quick-fill-toggle"
              onClick={() => setQuickFillOpen((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-sky-900 transition hover:bg-sky-50/80 dark:text-sky-200 dark:hover:bg-sky-950/40"
            >
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <ScanLine className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>สแกนใบเสร็จ / วางข้อความช่วยกรอก</span>
                <span className="rounded-full bg-sky-100/90 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                  PDF ฟรี + AI รูปภาพ
                </span>
              </span>
              {quickFillOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
              )}
            </button>

            {quickFillOpen && (
              <div className="space-y-2.5 border-t border-sky-200/60 px-3 py-3 text-xs dark:border-sky-900/50">
                {/* Mode Toggle: Scan Image/PDF vs Paste Text */}
                <div className="inline-flex w-full rounded-lg bg-sky-100/80 p-0.5 text-[11px] font-semibold dark:bg-slate-800/90">
                  <button
                    type="button"
                    id="modal-quickfill-tab-scan"
                    onClick={() => {
                      setQuickFillTab('scan');
                      setQuickFillApplied(false);
                    }}
                    className={`btn-interactive inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 ${
                      quickFillTab === 'scan'
                        ? 'bg-white text-sky-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-sky-700/80 hover:text-sky-950 dark:text-slate-400'
                    }`}
                  >
                    <ImageUp className="h-3.5 w-3.5" />
                    สแกนจากรูป / PDF
                  </button>
                  <button
                    type="button"
                    id="modal-quickfill-tab-text"
                    onClick={() => {
                      setQuickFillTab('text');
                      setQuickFillApplied(false);
                    }}
                    className={`btn-interactive inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 ${
                      quickFillTab === 'text'
                        ? 'bg-white text-sky-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-sky-700/80 hover:text-sky-950 dark:text-slate-400'
                    }`}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    วางข้อความสลิป
                  </button>
                </div>

                {quickFillTab === 'scan' ? (
                  <div className="space-y-2.5">
                    <input
                      ref={scanFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                      onChange={handleScanFileSelected}
                      className="hidden"
                    />
                    <div
                      role="button"
                      tabIndex={0}
                      id="modal-receipt-scan-dropzone"
                      onClick={() => {
                        if (!scanningReceipt) scanFileInputRef.current?.click();
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !scanningReceipt) {
                          e.preventDefault();
                          scanFileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setScanDragActive(true);
                      }}
                      onDragLeave={() => setScanDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setScanDragActive(false);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped && !scanningReceipt) {
                          setPdfPasswordInput('');
                          void runReceiptScan(dropped);
                        }
                      }}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 py-4 text-center transition ${
                        scanDragActive
                          ? 'border-sky-500 bg-sky-100/60 dark:border-sky-400 dark:bg-sky-950/50'
                          : 'border-sky-200/90 bg-white/85 hover:border-sky-400 hover:bg-white dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-sky-700'
                      }`}
                    >
                      {scanningReceipt ? (
                        <div className="flex flex-col items-center gap-1.5 text-sky-700 dark:text-sky-300">
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span className="text-xs font-semibold">
                            กำลังอ่านข้อมูลจากใบเสร็จ...
                          </span>
                          <span className="text-[10px] text-stone-500 dark:text-slate-400">
                            {scannedFile?.name} (ระบบจะปลดล็อก/อ่านข้อความ PDF ฟรีก่อน และใช้ Gemini Vision อัตโนมัติสำหรับรูปภาพ)
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400">
                            <ImageUp className="h-4.5 w-4.5" />
                            <FileText className="h-4.5 w-4.5" />
                          </div>
                          <p className="mt-1.5 text-xs font-semibold text-stone-800 dark:text-slate-100">
                            {scannedFile
                              ? `สแกนไฟล์ใหม่ (ล่าสุด: ${scannedFile.name})`
                              : 'แตะเพื่อเลือกรูปใบเสร็จ / e-Receipt PDF หรือวางไฟล์ที่นี่'}
                          </p>
                          <p className="mt-0.5 text-[10px] text-stone-500 dark:text-slate-400">
                            รองรับ PDF เข้ารหัสจากอีเมล (อ่านฟรี) · รูปภาพ (JPG/PNG/WebP/HEIC) อ่านด้วย Gemini Vision
                          </p>
                        </>
                      )}
                    </div>

                    {/* Saved device-local PDF password status strip */}
                    {savedPdfPassword && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/70 bg-emerald-50/55 px-2.5 py-1.5 text-[10px] text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <KeyRound className="h-3 w-3 shrink-0" />
                          จำรหัสผ่าน PDF ไว้ในเครื่องนี้แล้ว (ปลดล็อกอัตโนมัติ · ไม่เก็บบนคลาวด์)
                        </span>
                        <button
                          type="button"
                          onClick={handleClearSavedPdfPassword}
                          className="font-semibold underline hover:text-emerald-950 dark:hover:text-emerald-100"
                        >
                          ล้างรหัสที่จำไว้
                        </button>
                      </div>
                    )}

                    {/* Inline Password Prompt for Encrypted Bank e-Receipt PDF */}
                    {scanResult && !scanResult.ok && scanResult.needsPassword && scannedFile && (
                      <div className="space-y-2.5 rounded-xl border border-amber-300/90 bg-amber-50/90 p-3 text-xs text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-100">
                        <div className="flex items-start gap-2">
                          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                          <div>
                            <p className="font-semibold">
                              {scanResult.passwordIncorrect
                                ? 'รหัสผ่านเปิดไฟล์ PDF ไม่ถูกต้อง'
                                : 'ไฟล์ PDF นี้มีการใส่รหัสผ่าน (Encrypted PDF)'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-amber-800/90 dark:text-amber-300">
                              {scanResult.passwordIncorrect
                                ? 'รหัสผ่านที่กรอกหรือที่จำไว้ในเครื่องไม่ตรงกับไฟล์นี้ กรุณากรอกรหัสผ่านใหม่ (เช่น วันเดือนปีเกิด หรือเลขท้ายบัตรตามที่ธนาคารกำหนด)'
                                : 'กรอกรหัสผ่านเปิดไฟล์ PDF จากอีเมลธนาคาร ระบบจะปลดล็อกในหน่วยความจำชั่วคราวเพื่อดึงตัวเลขลงฟอร์มทันที'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row">
                          <div className="relative flex-1">
                            <input
                              id="modal-pdf-password-input"
                              type={showPdfPassword ? 'text' : 'password'}
                              autoComplete="off"
                              placeholder="กรอกรหัสผ่าน PDF เช่น 15082535"
                              value={pdfPasswordInput}
                              onChange={(e) => setPdfPasswordInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  if (pdfPasswordInput.trim() && !scanningReceipt) {
                                    void runReceiptScan(scannedFile, {
                                      passwordOverride: pdfPasswordInput.trim(),
                                    });
                                  }
                                }
                              }}
                              className="input-smooth w-full rounded-lg border border-amber-300 bg-white py-1.5 pr-8 pl-2.5 text-xs text-stone-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 dark:border-amber-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPdfPassword((v) => !v)}
                              aria-label={showPdfPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                              className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200"
                            >
                              {showPdfPassword ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            id="modal-unlock-pdf-btn"
                            disabled={!pdfPasswordInput.trim() || scanningReceipt}
                            onClick={() =>
                              void runReceiptScan(scannedFile, {
                                passwordOverride: pdfPasswordInput.trim(),
                              })
                            }
                            className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-600 dark:hover:bg-amber-500"
                          >
                            {scanningReceipt ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Unlock className="h-3.5 w-3.5" />
                            )}
                            ปลดล็อกและอ่านใบเสร็จ
                          </button>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-amber-900/90 dark:text-amber-200">
                          <input
                            type="checkbox"
                            checked={rememberPdfPassword}
                            onChange={(e) => setRememberPdfPassword(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-amber-400 accent-amber-700"
                          />
                          <span>
                            จำรหัสผ่าน PDF ไว้ในเครื่องนี้เท่านั้น (ไม่เก็บบนคลาวด์ · เดือนหน้าไม่ต้องกรอกใหม่)
                          </span>
                        </label>
                      </div>
                    )}

                    {/* Generic Scan Error (non-password errors) */}
                    {scanResult && !scanResult.ok && !scanResult.needsPassword && (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/90 p-2.5 text-[11px] text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                        <p className="font-medium">{scanResult.error}</p>
                        {!scanResult.aiVisionConfigured && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/70 pt-2 dark:border-amber-800/50">
                            <span className="text-[10px] text-amber-800/90 dark:text-amber-300">
                              ทิป: เพิ่ม <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">GEMINI_API_KEY</code> ใน Vercel Settings → Environment Variables เพื่อเปิด AI อ่านรูปภาพฟรี
                            </span>
                            <button
                              type="button"
                              onClick={() => setQuickFillTab('text')}
                              className="rounded-lg bg-amber-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-amber-800"
                            >
                              สลับไปวางข้อความ
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {scanResult?.ok && scanResult.parsed && (
                      <div className="space-y-2 rounded-xl border border-sky-200/70 bg-white/95 p-2.5 dark:border-slate-800 dark:bg-slate-900/95">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                scanResult.method === 'pdf_text'
                                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60'
                                  : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/60'
                              }`}
                            >
                              <Sparkles className="h-2.5 w-2.5" />
                              {scanResult.method === 'pdf_text'
                                ? 'อ่านจาก PDF โดยตรง (ฟรี)'
                                : 'อ่านด้วย Gemini AI Vision'}
                            </span>
                            {scanResult.wasEncryptedPdf && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 ring-1 ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/60">
                                <Unlock className="h-2.5 w-2.5" />
                                ปลดล็อก PDF แล้ว
                              </span>
                            )}
                            <span className="text-[11px] font-semibold text-stone-700 dark:text-slate-300">
                              พบ {scanResult.parsed.matchedFieldsCount} รายการ
                            </span>
                          </div>
                          {scanResult.parsed.mathVerified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              ยอดตรงเป๊ะ (ต้น+ดอก = รวม)
                            </span>
                          )}
                        </div>

                        {scanResult.fallbackReason && (
                          <p className="text-[10px] text-sky-700/85 dark:text-sky-300/85">
                            {scanResult.fallbackReason}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                          {scanResult.parsed.totalPaid !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 font-semibold text-stone-900 dark:bg-slate-800 dark:text-slate-100">
                              รวมชำระ: ฿{formatThb(scanResult.parsed.totalPaid, 2)}
                            </span>
                          )}
                          {scanResult.parsed.interestPaid !== undefined && (
                            <span className="rounded-lg bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              ดอกเบี้ย: ฿{formatThb(scanResult.parsed.interestPaid, 2)}
                            </span>
                          )}
                          {scanResult.parsed.principalPaid !== undefined && (
                            <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
                              เงินต้น: ฿{formatThb(scanResult.parsed.principalPaid, 2)}
                            </span>
                          )}
                          {scanResult.parsed.remainingPrincipal !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                              คงเหลือหลังจ่าย: ฿{formatThb(scanResult.parsed.remainingPrincipal, 2)}
                            </span>
                          )}
                          {scanResult.parsed.paidDate && (
                            <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                              วันที่ชำระ: {formatThaiDate(scanResult.parsed.paidDate)}
                            </span>
                          )}
                          {scanResult.parsed.annualRate !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                              อัตราดอกเบี้ย: {scanResult.parsed.annualRate.toFixed(3)}%
                            </span>
                          )}
                          {scanResult.parsed.nextDueDate && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                              งวดถัดไป: {formatThaiDate(scanResult.parsed.nextDueDate)}
                              {scanResult.parsed.nextDueAmount !== undefined
                                ? ` (฿${formatThb(scanResult.parsed.nextDueAmount, 2)})`
                                : ''}
                            </span>
                          )}
                        </div>

                        {scanResult.parsed.warnings.length > 0 && (
                          <div className="rounded-lg bg-amber-50/80 px-2 py-1 text-[10px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                            {scanResult.parsed.warnings.join(' · ')}
                          </div>
                        )}

                        {onUploadPaymentDocument && scannedFile && !scannedFileAttached && (
                          <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-stone-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={autoAttachScanned}
                              onChange={(e) => setAutoAttachScanned(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-stone-300 accent-[#3f7660]"
                            />
                            <span>แนบไฟล์ใบเสร็จนี้เข้าคลังเอกสารของงวดนี้ด้วยเลย</span>
                          </label>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              id="modal-apply-scan-btn"
                              disabled={uploadingDoc}
                              onClick={() =>
                                void applyParsedReceipt(scanResult.parsed, {
                                  attachFile: scannedFile,
                                })
                              }
                              className="btn-interactive inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                            >
                              {uploadingDoc ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              {onUploadPaymentDocument &&
                              scannedFile &&
                              autoAttachScanned &&
                              !scannedFileAttached
                                ? 'กรอกฟอร์ม + แนบใบเสร็จ'
                                : 'นำข้อมูลมากรอกฟอร์ม'}
                            </button>

                            {scanResult.method === 'pdf_text' &&
                              !scanResult.wasEncryptedPdf &&
                              scanResult.aiVisionConfigured &&
                              scannedFile && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runReceiptScan(scannedFile, { preferAi: true })
                                  }
                                  className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  อ่านใหม่ด้วย AI
                                </button>
                              )}
                          </div>

                          {quickFillApplied && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              {scannedFileAttached
                                ? 'กรอกฟอร์มและแนบใบเสร็จแล้ว'
                                : 'กรอกลงฟอร์มแล้ว — ตรวจสอบก่อนบันทึก'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <textarea
                      id="modal-quick-fill-textarea"
                      rows={4}
                      value={quickFillText}
                      onChange={(e) => {
                        setQuickFillText(e.target.value);
                        setQuickFillApplied(false);
                      }}
                      placeholder="คัดลอกข้อความจากใบเสร็จ PDF / แอปธนาคาร / SMS มาวางที่นี่ เช่น จำนวนต้นเงิน 3,306.70 ดอกเบี้ย 2,693.30 รวมจำนวนเงินที่ชำระ 6,000.00..."
                      className="input-smooth w-full rounded-xl border border-sky-200/90 bg-white px-3 py-2 text-xs text-stone-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />

                    {parsedTextReceipt && parsedTextReceipt.matchedFieldsCount > 0 ? (
                      <div className="space-y-2 rounded-xl border border-sky-200/70 bg-white/90 p-2.5 dark:border-slate-800 dark:bg-slate-900/90">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                            <Sparkles className="h-3 w-3" />
                            ตรวจพบ {parsedTextReceipt.matchedFieldsCount} รายการจากใบเสร็จ
                          </span>
                          {parsedTextReceipt.mathVerified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              ยอดตรงเป๊ะ (ต้น+ดอก = รวม)
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                          {parsedTextReceipt.totalPaid !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 font-semibold text-stone-900 dark:bg-slate-800 dark:text-slate-100">
                              รวมชำระ: ฿{formatThb(parsedTextReceipt.totalPaid, 2)}
                            </span>
                          )}
                          {parsedTextReceipt.interestPaid !== undefined && (
                            <span className="rounded-lg bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              ดอกเบี้ย: ฿{formatThb(parsedTextReceipt.interestPaid, 2)}
                            </span>
                          )}
                          {parsedTextReceipt.principalPaid !== undefined && (
                            <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
                              เงินต้น: ฿{formatThb(parsedTextReceipt.principalPaid, 2)}
                            </span>
                          )}
                          {parsedTextReceipt.remainingPrincipal !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-700 dark:bg-slate-800 dark:text-slate-300">
                              คงเหลือหลังจ่าย: ฿{formatThb(parsedTextReceipt.remainingPrincipal, 2)}
                            </span>
                          )}
                          {parsedTextReceipt.paidDate && (
                            <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                              วันที่ชำระ: {formatThaiDate(parsedTextReceipt.paidDate)}
                            </span>
                          )}
                          {parsedTextReceipt.annualRate !== undefined && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                              อัตราดอกเบี้ย: {parsedTextReceipt.annualRate.toFixed(3)}%
                            </span>
                          )}
                          {parsedTextReceipt.nextDueDate && (
                            <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                              งวดถัดไป: {formatThaiDate(parsedTextReceipt.nextDueDate)}
                              {parsedTextReceipt.nextDueAmount !== undefined
                                ? ` (฿${formatThb(parsedTextReceipt.nextDueAmount, 2)})`
                                : ''}
                            </span>
                          )}
                        </div>

                        {parsedTextReceipt.warnings.length > 0 && (
                          <div className="rounded-lg bg-amber-50/80 px-2 py-1 text-[10px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                            {parsedTextReceipt.warnings.join(' · ')}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            id="modal-apply-quick-fill-btn"
                            onClick={() => void applyParsedReceipt(parsedTextReceipt)}
                            className="btn-interactive inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                          >
                            <Sparkles className="h-3 w-3" />
                            นำข้อมูลมากรอกฟอร์ม
                          </button>
                          {quickFillApplied && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              กรอกลงฟอร์มแล้ว — ตรวจสอบก่อนกดบันทึก
                            </span>
                          )}
                        </div>
                      </div>
                    ) : quickFillText.trim() ? (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        ยังไม่พบตัวเลขยอดชำระหรือดอกเบี้ยในข้อความนี้ ลองคัดลอกส่วนตารางรายละเอียดการชำระเงินกู้จากใบเสร็จ PDF หรือสลิปอีกครั้ง
                      </p>
                    ) : (
                      <p className="text-[11px] text-sky-800/75 dark:text-sky-300/75">
                        รองรับใบเสร็จ e-Receipt ธนาคาร (ทั้งแบบตาราง 2 คอลัมน์, ตัวเลขไทย และวันที่ พ.ศ.) และข้อความสลิป/SMS ทั่วไป
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="modal-paid-date"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {target.mode === 'scheduled' ? 'วันที่จ่ายจริง' : 'วันที่โปะเพิ่ม'}
              </label>
              <input
                id="modal-paid-date"
                type="date"
                min={config.startDate}
                required
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="modal-total-paid"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {target.mode === 'scheduled' ? 'รวมยอดที่จ่ายจริง (บาท)' : 'จำนวนเงินที่โปะ (บาท)'}
              </label>
              <input
                id="modal-total-paid"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Quick Amount Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {target.mode === 'scheduled' && (
              <button
                type="button"
                onClick={() => setAmountInput(String(tierScheduledPayment))}
                className="btn-interactive rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                ตามค่างวด (฿{formatThb(tierScheduledPayment)})
              </button>
            )}
            {[5_000, 10_000, 20_000, 50_000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() =>
                  target.mode === 'scheduled'
                    ? addQuickAmount(val)
                    : setAmountInput(String(val))
                }
                className="btn-interactive rounded-lg border border-emerald-200/70 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-[#3f7660] hover:bg-emerald-100/70 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {target.mode === 'scheduled' ? `+฿${formatThb(val)}` : `฿${formatThb(val)}`}
              </button>
            ))}
          </div>

          {/* Bank Reconciliation: By Receipt Interest OR Quick Balance Reconcile */}
          <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-slate-300">
                <ReceiptText className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                ปรับยอดให้ตรงธนาคาร (ไม่บังคับ)
              </span>
              {reconciliation.hasOverride && (
                <button
                  type="button"
                  onClick={() => {
                    setActualInterestInput('');
                    setBankBalanceInput('');
                  }}
                  className="text-[11px] font-medium text-stone-500 underline transition hover:text-stone-800 dark:text-slate-400"
                >
                  ใช้สูตรอัตโนมัติ
                </button>
              )}
            </div>

            {/* 2-Mode Toggle */}
            <div className="mt-2 inline-flex w-full rounded-lg bg-stone-200/60 p-0.5 text-[11px] font-semibold dark:bg-slate-800">
              <button
                type="button"
                id="reconcile-mode-interest"
                onClick={() => {
                  if (reconcileMode === 'balance' && validActualInterest !== null) {
                    setActualInterestInput(String(validActualInterest));
                  }
                  setReconcileMode('interest');
                }}
                className={`btn-interactive flex-1 rounded-md px-2.5 py-1.5 ${
                  reconcileMode === 'interest'
                    ? 'bg-white text-stone-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-stone-500 hover:text-stone-800 dark:text-slate-400'
                }`}
              >
                กรอกดอกเบี้ยตามใบเสร็จ
              </button>
              <button
                type="button"
                id="reconcile-mode-balance"
                onClick={() => {
                  if (
                    reconcileMode === 'interest' &&
                    actualInterestInput.trim() !== '' &&
                    preview
                  ) {
                    setBankBalanceInput(String(preview.remainingPrincipal));
                  }
                  setReconcileMode('balance');
                }}
                className={`btn-interactive flex-1 rounded-md px-2.5 py-1.5 ${
                  reconcileMode === 'balance'
                    ? 'bg-white text-stone-900 shadow-2xs dark:bg-slate-700 dark:text-slate-100'
                    : 'text-stone-500 hover:text-stone-800 dark:text-slate-400'
                }`}
              >
                กรอกเงินต้นคงเหลือตามแอปธนาคาร
              </button>
            </div>

            {reconcileMode === 'interest' ? (
              <div className="mt-2">
                <input
                  id="modal-actual-interest"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={
                    basePreview
                      ? `เว้นว่างเพื่อคำนวณอัตโนมัติ (฿${formatThb(basePreview.calculatedInterest, 2)})`
                      : 'เว้นว่างเพื่อคำนวณอัตโนมัติตามจำนวนวัน'
                  }
                  value={actualInterestInput}
                  onChange={(e) => setActualInterestInput(e.target.value)}
                  className="input-smooth w-full rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <p className="mt-1 text-[11px] text-stone-400 dark:text-slate-500">
                  ระบุยอดตัดดอกเบี้ยจากใบเสร็จธนาคาร เพื่อให้ยอดเงินต้นตรงกับธนาคาร 100%
                </p>
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                <input
                  id="modal-bank-balance"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={
                    basePreview
                      ? `กรอกยอดเงินต้นคงเหลือในแอปธนาคาร (สูตรคาดว่า ฿${formatThb(basePreview.remainingPrincipal, 2)})`
                      : 'กรอกยอดเงินต้นคงเหลือล่าสุดในแอปธนาคาร'
                  }
                  value={bankBalanceInput}
                  onChange={(e) => setBankBalanceInput(e.target.value)}
                  className="input-smooth w-full rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                {basePreview && (
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                    <span>เงินต้นก่อนจ่ายงวดนี้: ฿{formatThb(basePreview.previousPrincipal, 2)}</span>
                    {validActualInterest !== null && !reconciliation.error && (
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        คำนวณย้อนกลับ → ดอกเบี้ยจริง ฿{formatThb(validActualInterest, 2)}
                      </span>
                    )}
                  </div>
                )}
                {reconciliation.error && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {reconciliation.error}
                  </p>
                )}
                <p className="text-[11px] text-stone-400 dark:text-slate-500">
                  กรอกแค่ยอดคงเหลือล่าสุดที่เห็นในแอปธนาคาร ระบบจะคำนวณย้อนกลับหาดอกเบี้ยและปรับยอดให้ตรงเป๊ะทันที
                </p>
              </div>
            )}
          </div>

          {/* Live Calculation Preview (Both Scheduled & Ad-hoc) */}
          {preview && (
            <div className="animate-fade-in rounded-xl border border-stone-200/80 bg-stone-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center justify-between text-stone-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Calculator className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                  ประมาณการตัดยอดทันที
                  {validActualInterest !== null && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                      ตามใบเสร็จ
                    </span>
                  )}
                </span>
                <span className="tabular-nums text-[11px] text-stone-500 dark:text-slate-400">
                  {preview.days} วัน · {formatPercent(preview.effectiveAnnualRate)}/ปี
                </span>
              </div>

              {preview.unpaidInterestCarryIn > 0 && validActualInterest === null && (
                <div className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  รวมดอกเบี้ยค้างชำระยกยอดมา ฿{formatThb(preview.unpaidInterestCarryIn, 2)}
                </div>
              )}

              {preview.isBeforeStartDate && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  วันที่เลือกอยู่ก่อนวันเริ่มสัญญา ({formatThaiDate(config.startDate)})
                </div>
              )}

              {preview.isOverpayingLoan && preview.cappedPayoffAmount > 0 && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                  <span>
                    ยอดที่กรอกสูงกว่ายอดปิดบัญชีคงเหลือ (฿{formatThb(preview.cappedPayoffAmount, 2)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(preview.cappedPayoffAmount))}
                    className="font-semibold underline hover:text-sky-950 dark:hover:text-white"
                  >
                    ใช้ยอดปิดพอดี
                  </button>
                </div>
              )}

              <div className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums">
                <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">
                    {target.mode === 'scheduled' ? 'ยอดโปะเพิ่ม' : 'ยอดจ่ายครั้งนี้'}
                  </div>
                  <div className="mt-0.5 font-bold text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(preview.extraPayment, 2)}
                  </div>
                </div>
                <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">ตัดดอกเบี้ย</div>
                  <div className="mt-0.5 font-semibold text-amber-700 dark:text-amber-400">
                    ฿{formatThb(preview.interestPaid, 2)}
                  </div>
                </div>
                <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">ตัดเงินต้น</div>
                  <div className="mt-0.5 font-semibold text-stone-900 dark:text-slate-100">
                    ฿{formatThb(preview.principalPaid, 2)}
                  </div>
                </div>
                <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">เงินต้นคงเหลือหลังจ่าย</div>
                  <div className="mt-0.5 font-bold text-stone-900 dark:text-slate-100">
                    ฿{formatThb(preview.remainingPrincipal, 2)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* BAAC Housing Benefit Toggle & Out-of-Pocket Preview (Scheduled Main Loan) */}
          {isMainScheduled && benefitConfig.enabled && (
            <div className="rounded-xl border border-teal-200/80 bg-teal-50/45 p-3 text-xs dark:border-teal-900/60 dark:bg-teal-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
                  <input
                    id="modal-baac-benefit-checkbox"
                    type="checkbox"
                    disabled={applicableBenefitRate <= 0}
                    checked={claimBenefitThisMonth}
                    onChange={(e) => setClaimBenefitThisMonth(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 accent-teal-600 disabled:opacity-40"
                  />
                  <Building2 className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  <span>รับสวัสดิการ ธ.ก.ส. งวดนี้ ({formatThaiMonthYearFromYm(benefitMonth)})</span>
                </label>
                <span className="tabular-nums text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  อัตรา {formatBaht(applicableBenefitRate)}/ด.
                </span>
              </div>

              {Number.isFinite(parsedAmount) && parsedAmount > 0 && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-teal-200/60 pt-2 text-[11px] tabular-nums dark:border-teal-900/50">
                  {(() => {
                    const effectiveBen =
                      claimBenefitThisMonth && applicableBenefitRate > 0
                        ? round2(Math.min(applicableBenefitRate, parsedAmount))
                        : 0;
                    const oop = round2(Math.max(0, parsedAmount - effectiveBen));
                    const pct = parsedAmount > 0 ? round2((effectiveBen / parsedAmount) * 100) : 0;
                    return (
                      <>
                        <span className="text-teal-800 dark:text-teal-300">
                          สวัสดิการช่วยผ่อน: <strong>{formatBaht(effectiveBen, 2)}</strong> (
                          {formatPercent(pct, 1)})
                        </span>
                        <span className="font-bold text-stone-900 dark:text-slate-100">
                          จ่ายเองสุทธิ: {formatBaht(oop, 2)}
                        </span>
                      </>
                    );
                  })()}
                </div>
              )}
              <p className="mt-1.5 text-[10px] text-teal-800/75 dark:text-teal-300/75">
                ลดเฉพาะยอดจ่ายเงินสดของตัวเอง ไม่มีผลต่อยอดเงินต้น ดอกเบี้ย หรือหนี้คงเหลือธนาคาร
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="modal-payment-note"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              หมายเหตุ (ไม่บังคับ)
            </label>
            <input
              id="modal-payment-note"
              type="text"
              maxLength={300}
              placeholder="เช่น โปะเพิ่มจากโบนัส / หักบัญชีอัตโนมัติ"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Receipt & Claim Document Attachment Section */}
          {onUploadPaymentDocument && (
            <div className="rounded-xl border border-stone-200/80 bg-stone-50/55 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700 dark:text-slate-200">
                  <Paperclip className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                  แนบใบเสร็จ / เอกสารงวดนี้ ({attachedDocs.length})
                </span>
                <div className="flex items-center gap-1.5">
                  {isMainScheduled && benefitConfig.enabled && (
                    <select
                      aria-label="ประเภทไฟล์ที่จะแนบ"
                      value={attachCategory}
                      onChange={(e) =>
                        setAttachCategory(e.target.value as CondoDocumentCategory)
                      }
                      className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <option value="receipt">ใบเสร็จธนาคาร</option>
                      <option value="baac_claim">หลักฐานเบิก ธ.ก.ส.</option>
                    </select>
                  )}
                  <input
                    ref={attachFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                    onChange={handleAttachReceiptFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    id="modal-attach-receipt-btn"
                    disabled={uploadingDoc}
                    onClick={() => attachFileInputRef.current?.click()}
                    className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3f7660] hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    {uploadingDoc ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        กำลังอัปโหลด...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3 w-3" />
                        แนบไฟล์ (รูป / PDF)
                      </>
                    )}
                  </button>
                </div>
              </div>

              {attachError && (
                <p className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {attachError}
                </p>
              )}

              {attachedDocs.length > 0 ? (
                <ul className="mt-2.5 space-y-1.5">
                  {attachedDocs.map((doc) => {
                    const catMeta = DOCUMENT_CATEGORY_META[doc.category];
                    return (
                      <li
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-stone-200/80 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${catMeta.badgeClass}`}
                            >
                              {catMeta.shortLabel}
                            </span>
                            <span className="truncate text-[11px] font-semibold text-stone-800 dark:text-slate-200">
                              {doc.title}
                            </span>
                          </div>
                          <p className="truncate text-[10px] text-stone-400 dark:text-slate-500">
                            {doc.fileName} · {formatFileSize(doc.fileSize)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {onPreviewDocument && (
                            <button
                              type="button"
                              onClick={() => onPreviewDocument(doc)}
                              className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[10px] font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-3 w-3" />
                              ดูไฟล์
                            </button>
                          )}
                          {onDeleteDocument && (
                            <button
                              type="button"
                              aria-label={`ลบไฟล์ ${doc.title}`}
                              onClick={() => setPendingDeleteDoc(doc)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-1.5 text-[11px] text-stone-400 dark:text-slate-500">
                  เก็บใบเสร็จ PDF หรือสลิปรูปภาพไว้ผูกกับงวดนี้ได้ทันที (ไม่เกิน 15 MB · แสดงในคลังเอกสารอัตโนมัติ)
                </p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="animate-fade-in rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div>
              {target.mode === 'scheduled' &&
                activeRow &&
                activeRow.status === 'paid' &&
                activeRow.installmentNumber !== null &&
                (!confirmDestructive ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDestructive(true)}
                    className="btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    ยกเลิกสถานะชำระแล้ว
                  </button>
                ) : (
                  <div className="animate-fade-in flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onUnmarkScheduled(activeAccount.id, activeRow.installmentNumber!);
                        onClose();
                      }}
                      className="btn-interactive rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      ยืนยันยกเลิก
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDestructive(false)}
                      className="btn-interactive rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      ไม่ยกเลิก
                    </button>
                  </div>
                ))}
              {target.mode === 'adhoc' &&
                target.existing &&
                (!confirmDestructive ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDestructive(true)}
                    className="btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    ลบรายการโปะนี้
                  </button>
                ) : (
                  <div className="animate-fade-in flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteAdHoc(activeAccount.id, target.existing!.id);
                        onClose();
                      }}
                      className="btn-interactive rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      ยืนยันลบ
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDestructive(false)}
                      className="btn-interactive rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      ยกเลิก
                    </button>
                  </div>
                ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-interactive rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="modal-save-payment-btn"
                className="btn-interactive rounded-xl bg-gradient-to-r from-[#3f7660] to-[#2e624d] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 dark:from-emerald-600 dark:to-teal-600"
              >
                บันทึกและคำนวณใหม่
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteDoc)}
        title="ลบไฟล์แนบนี้?"
        description={
          pendingDeleteDoc
            ? `ต้องการลบไฟล์ "${pendingDeleteDoc.title}" ออกจากรายการชำระและคลังเอกสารใช่ไหม?`
            : undefined
        }
        confirmLabel="ลบไฟล์"
        cancelLabel="ยกเลิก"
        tone="danger"
        busy={deletingDoc}
        onCancel={() => setPendingDeleteDoc(null)}
        onConfirm={() => {
          const docToDelete = pendingDeleteDoc;
          if (!docToDelete || !onDeleteDocument) {
            setPendingDeleteDoc(null);
            return;
          }
          setDeletingDoc(true);
          void onDeleteDocument(docToDelete).finally(() => {
            setDeletingDoc(false);
            setPendingDeleteDoc(null);
          });
        }}
      />
    </div>
  );
}
