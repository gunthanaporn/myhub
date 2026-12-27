'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CalendarCheck2,
  Check,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  createDefaultHousingBenefitConfig,
  DEFAULT_HOUSING_BENEFIT_RATE,
  getEffectiveBenefitRateForMonth,
  getRowBenefitMonth,
  sortHousingBenefitRates,
  validateHousingBenefitRateInput,
} from '@/lib/condoloan/benefit';
import {
  formatThaiMonthYearFromYm,
  parseYearMonth,
  THAI_FULL_MONTHS,
} from '@/lib/condoloan/dates';
import { round2 } from '@/lib/condoloan/engine';
import type {
  HousingBenefitConfig,
  HousingBenefitRateEntry,
  LoanConfig,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { formatBaht, formatThb } from './formatters';

interface HousingBenefitModalProps {
  isOpen: boolean;
  config: HousingBenefitConfig;
  mainLoanConfig: LoanConfig;
  mainScheduleRows: ScheduleRow[];
  todayIso: string;
  onClose: () => void;
  onSave: (nextConfig: HousingBenefitConfig) => void;
}

const RATE_PRESETS = [3_300, 4_000, 5_000, 6_000, 8_000, 10_000];
const NOTE_CHIPS = [
  'อัตราเริ่มต้น',
  'เลื่อนตำแหน่งระดับ 5',
  'เลื่อนตำแหน่งระดับ 6',
  'เลื่อนตำแหน่งระดับ 7',
  'ปรับสิทธิ์ตามระเบียบ ธ.ก.ส.',
];

function formatPreviousMonthYm(ym: string): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  let year = parsed.year;
  let month = parsed.month - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getNextMonthYm(ym: string): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  let year = parsed.year;
  let month = parsed.month + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function HousingBenefitModal({
  isOpen,
  config,
  mainLoanConfig,
  mainScheduleRows,
  todayIso,
  onClose,
  onSave,
}: HousingBenefitModalProps) {
  if (!isOpen) return null;

  return (
    <HousingBenefitModalContent
      key={`${config.enabled}-${config.rateHistory.length}-${Object.keys(config.monthlyClaimOverrides).length}-${todayIso}`}
      config={config}
      mainLoanConfig={mainLoanConfig}
      mainScheduleRows={mainScheduleRows}
      todayIso={todayIso}
      onClose={onClose}
      onSave={onSave}
    />
  );
}

function HousingBenefitModalContent({
  config,
  mainLoanConfig,
  mainScheduleRows,
  todayIso,
  onClose,
  onSave,
}: Omit<HousingBenefitModalProps, 'isOpen'>) {
  const currentMonth = todayIso.slice(0, 7);
  const currentYear = Number(todayIso.slice(0, 4)) || 2026;
  const loanStartYear = Number(mainLoanConfig.startDate.slice(0, 4)) || currentYear;

  const [activeModalTab, setActiveModalTab] = useState<'rates' | 'months'>('rates');
  const [enabled, setEnabled] = useState<boolean>(config.enabled);
  const [rateHistory, setRateHistory] = useState<HousingBenefitRateEntry[]>(() =>
    sortHousingBenefitRates(config.rateHistory)
  );
  const [monthlyClaimOverrides, setMonthlyClaimOverrides] = useState<Record<string, boolean>>(
    () => ({ ...config.monthlyClaimOverrides })
  );

  // Add / Edit form state
  const defaultNewYm = useMemo(() => {
    const sorted = sortHousingBenefitRates(config.rateHistory);
    if (sorted.length === 0) return mainLoanConfig.startDate.slice(0, 7);
    const latest = sorted[sorted.length - 1].effectiveMonth;
    return latest >= currentMonth ? getNextMonthYm(latest) : currentMonth;
  }, [config.rateHistory, mainLoanConfig.startDate, currentMonth]);

  const initialParts = parseYearMonth(defaultNewYm) ?? { year: currentYear, month: 1 };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formYear, setFormYear] = useState<number>(initialParts.year);
  const [formMonth, setFormMonth] = useState<number>(initialParts.month);
  const [amountInput, setAmountInput] = useState<string>(() =>
    config.rateHistory.length === 0 ? String(DEFAULT_HOUSING_BENEFIT_RATE) : ''
  );
  const [noteInput, setNoteInput] = useState<string>(() =>
    config.rateHistory.length === 0 ? 'อัตราเริ่มต้น' : ''
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState<'recent' | 'paid' | 'all'>('recent');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const yearOptions = useMemo(() => {
    const minY = Math.min(loanStartYear, currentYear) - 5;
    const maxY = Math.max(loanStartYear + 35, currentYear + 20);
    const list: number[] = [];
    for (let y = minY; y <= maxY; y += 1) {
      list.push(y);
    }
    return list;
  }, [loanStartYear, currentYear]);

  const sortedRates = useMemo(() => sortHousingBenefitRates(rateHistory), [rateHistory]);
  const { entry: activeRateEntry } = useMemo(
    () => getEffectiveBenefitRateForMonth(sortedRates, currentMonth),
    [sortedRates, currentMonth]
  );

  const scheduledMainRows = useMemo(
    () => mainScheduleRows.filter((row) => row.kind === 'scheduled'),
    [mainScheduleRows]
  );

  const visibleMonthRows = useMemo(() => {
    if (monthFilter === 'paid') {
      return scheduledMainRows.filter((r) => r.status === 'paid');
    }
    if (monthFilter === 'recent') {
      const paid = scheduledMainRows.filter((r) => r.status === 'paid').slice(-12);
      const upcoming = scheduledMainRows.filter((r) => r.status !== 'paid').slice(0, 12);
      return [...paid, ...upcoming];
    }
    return scheduledMainRows;
  }, [scheduledMainRows, monthFilter]);

  const uncheckedCount = useMemo(
    () => Object.values(monthlyClaimOverrides).filter((val) => val === false).length,
    [monthlyClaimOverrides]
  );

  const resetRateForm = (nextRates: HousingBenefitRateEntry[]) => {
    setEditingId(null);
    setFormError(null);
    const sorted = sortHousingBenefitRates(nextRates);
    const suggestedYm =
      sorted.length === 0
        ? mainLoanConfig.startDate.slice(0, 7)
        : sorted[sorted.length - 1].effectiveMonth >= currentMonth
          ? getNextMonthYm(sorted[sorted.length - 1].effectiveMonth)
          : currentMonth;
    const parts = parseYearMonth(suggestedYm) ?? { year: currentYear, month: 1 };
    setFormYear(parts.year);
    setFormMonth(parts.month);
    setAmountInput(sorted.length === 0 ? String(DEFAULT_HOUSING_BENEFIT_RATE) : '');
    setNoteInput(sorted.length === 0 ? 'อัตราเริ่มต้น' : '');
  };

  const handleStartEditRate = (entry: HousingBenefitRateEntry) => {
    const parsed = parseYearMonth(entry.effectiveMonth);
    setEditingId(entry.id);
    if (parsed) {
      setFormYear(parsed.year);
      setFormMonth(parsed.month);
    }
    setAmountInput(String(entry.monthlyAmount));
    setNoteInput(entry.note);
    setFormError(null);
    setConfirmDeleteId(null);
  };

  const handleSubmitRate = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const effectiveMonth = `${formYear}-${String(formMonth).padStart(2, '0')}`;
    const trimmedAmt = amountInput.trim();
    if (trimmedAmt === '') {
      setFormError('กรุณาระบุจำนวนเงินสวัสดิการต่อเดือน (บาท)');
      return;
    }

    const parsedAmount = Number(trimmedAmt);
    const result = validateHousingBenefitRateInput(
      {
        id: editingId ?? undefined,
        effectiveMonth,
        monthlyAmount: parsedAmount,
        note: noteInput,
      },
      sortedRates,
      editingId
    );

    if (!result.ok || !result.entry) {
      setFormError(result.error ?? 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง');
      return;
    }

    const nextRates = editingId
      ? sortHousingBenefitRates(
          sortedRates.map((item) => (item.id === editingId ? result.entry! : item))
        )
      : sortHousingBenefitRates([...sortedRates, result.entry]);

    setRateHistory(nextRates);
    resetRateForm(nextRates);
  };

  const handleDeleteRate = (id: string) => {
    const nextRates = sortedRates.filter((item) => item.id !== id);
    setRateHistory(nextRates);
    setConfirmDeleteId(null);
    if (editingId === id) {
      resetRateForm(nextRates);
    }
  };

  const handleResetToDefault = () => {
    const fresh = createDefaultHousingBenefitConfig(mainLoanConfig);
    setEnabled(true);
    setRateHistory(fresh.rateHistory);
    setMonthlyClaimOverrides({});
    resetRateForm(fresh.rateHistory);
  };

  const handleToggleMonthClaim = (yearMonth: string, nextClaimed: boolean) => {
    setMonthlyClaimOverrides((prev) => {
      const next = { ...prev };
      if (nextClaimed) {
        delete next[yearMonth];
      } else {
        next[yearMonth] = false;
      }
      return next;
    });
  };

  const handleEnableAllMonths = () => {
    setMonthlyClaimOverrides({});
  };

  const handleSaveAndClose = () => {
    onSave({
      enabled,
      rateHistory: sortedRates,
      monthlyClaimOverrides,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="housing-benefit-modal-title"
      className="animate-fade-in fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-enter flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-b-0 border-stone-200/90 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl shadow-slate-900/25 sm:my-auto sm:rounded-3xl sm:border-b sm:pb-0 dark:border-slate-800 dark:bg-slate-900">
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-200 sm:hidden dark:bg-slate-700"
        />
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 pt-5 pb-4 sm:px-6 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-700 text-white shadow-sm shadow-teal-900/20">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="housing-benefit-modal-title"
                className="text-base font-bold text-stone-900 dark:text-slate-100"
              >
                จัดการสวัสดิการค่าเช่าซื้อบ้าน/ที่อยู่อาศัย (ธ.ก.ส.)
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                ตั้งค่าอัตราเงินสวัสดิการ บันทึกประวัติปรับเพิ่มตามตำแหน่ง และเปิด/ปิดสถานะการเบิกรายเดือน
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="btn-interactive inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Master Enable Toggle + Logic Reminder */}
          <div className="flex flex-col gap-3 rounded-2xl border border-teal-200/80 bg-teal-50/55 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-teal-900/60 dark:bg-teal-950/30">
            <div className="flex items-start gap-2.5 text-xs">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <div className="text-teal-950 dark:text-teal-100">
                <div className="font-semibold">
                  ใช้ลดภาระเงินสดที่ต้องจ่ายเอง (Out-of-Pocket) เท่านั้น
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-teal-800/85 dark:text-teal-300/90">
                  ไม่แก้ไขหรือหักออกจากยอดเงินต้น ดอกเบี้ย หรือยอดหนี้คงเหลือของธนาคาร และเมื่อเพิ่มอัตราใหม่ในอนาคต ยอดย้อนหลังจะไม่ถูกเปลี่ยนตาม
                </p>
              </div>
            </div>

            <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 self-start rounded-xl border border-teal-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs sm:self-center dark:border-teal-800/70 dark:bg-slate-900 dark:text-slate-200">
              <input
                id="baac-benefit-enabled-toggle"
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 accent-teal-600"
              />
              <span>{enabled ? 'เปิดใช้งาน' : 'ปิดชั่วคราว'}</span>
            </label>
          </div>

          {/* Modal Sub-tabs */}
          <div className="inline-flex w-full rounded-xl bg-stone-100/90 p-1 text-xs font-semibold dark:bg-slate-800">
            <button
              type="button"
              id="benefit-modal-tab-rates"
              onClick={() => setActiveModalTab('rates')}
              className={`btn-interactive flex-1 rounded-lg px-3 py-2 ${
                activeModalTab === 'rates'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              ประวัติอัตราเงินสวัสดิการ ({sortedRates.length})
            </button>
            <button
              type="button"
              id="benefit-modal-tab-months"
              onClick={() => setActiveModalTab('months')}
              className={`btn-interactive flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 ${
                activeModalTab === 'months'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <CalendarCheck2 className="h-3.5 w-3.5" />
              สถานะรับรายเดือน
              {uncheckedCount > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                  งด {uncheckedCount}
                </span>
              )}
            </button>
          </div>

          {activeModalTab === 'rates' ? (
            <div className="space-y-4">
              {/* Add / Edit Rate Form */}
              <form
                onSubmit={handleSubmitRate}
                noValidate
                className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/45"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-stone-800 dark:text-slate-100">
                    {editingId
                      ? 'แก้ไขรายการอัตราเงินสวัสดิการ'
                      : 'เพิ่มประวัติอัตราเงินสวัสดิการ (เช่น เลื่อนตำแหน่ง)'}
                  </h3>
                  {editingId && (
                    <button
                      type="button"
                      onClick={() => resetRateForm(sortedRates)}
                      className="text-[11px] font-medium text-stone-500 underline hover:text-stone-800 dark:text-slate-400"
                    >
                      ยกเลิกการแก้ไข
                    </button>
                  )}
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-12">
                  {/* Effective Month */}
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="baac-effective-month"
                      className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300"
                    >
                      เดือนที่มีผล
                    </label>
                    <select
                      id="baac-effective-month"
                      value={formMonth}
                      onChange={(e) => {
                        setFormMonth(Number(e.target.value));
                        setFormError(null);
                      }}
                      className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-medium text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {THAI_FULL_MONTHS.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Effective Year */}
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="baac-effective-year"
                      className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300"
                    >
                      ปี พ.ศ. (ค.ศ.)
                    </label>
                    <select
                      id="baac-effective-year"
                      value={formYear}
                      onChange={(e) => {
                        setFormYear(Number(e.target.value));
                        setFormError(null);
                      }}
                      className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-medium tabular-nums text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          พ.ศ. {y + 543} ({y})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Monthly Amount */}
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="baac-monthly-amount"
                      className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300"
                    >
                      เงินสวัสดิการต่อเดือน (บาท)
                    </label>
                    <input
                      id="baac-monthly-amount"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="เช่น 3300 หรือ 4500"
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        setFormError(null);
                      }}
                      className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold tabular-nums text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Quick Amount Presets */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-stone-400 dark:text-slate-500">
                    เลือกด่วน:
                  </span>
                  {RATE_PRESETS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setAmountInput(String(val));
                        setFormError(null);
                      }}
                      className="btn-interactive rounded-lg border border-teal-200/70 bg-teal-50/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-teal-800 hover:bg-teal-100/80 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300"
                    >
                      {formatThb(val)} บ.
                    </button>
                  ))}
                </div>

                {/* Note + Quick Chips */}
                <div className="mt-3">
                  <label
                    htmlFor="baac-rate-note"
                    className="block text-[11px] font-semibold text-stone-600 dark:text-slate-300"
                  >
                    หมายเหตุ
                  </label>
                  <input
                    id="baac-rate-note"
                    type="text"
                    maxLength={150}
                    placeholder="เช่น อัตราเริ่มต้น, เลื่อนตำแหน่งระดับ 6"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {NOTE_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setNoteInput(chip)}
                        className="rounded-md bg-stone-200/60 px-2 py-0.5 text-[10px] font-medium text-stone-600 transition hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="animate-fade-in mt-3 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="mt-3.5 flex justify-end">
                  <button
                    type="submit"
                    id="baac-submit-rate-btn"
                    className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-teal-900/15 hover:brightness-110"
                  >
                    {editingId ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        อัปเดตรายการนี้
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        เพิ่มรายการอัตราใหม่
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Chronological Rate History List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-stone-800 dark:text-slate-100">
                    ลำดับประวัติอัตราเงินสวัสดิการ ({sortedRates.length} รายการ)
                  </h3>
                  <button
                    type="button"
                    onClick={handleResetToDefault}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 transition hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    คืนค่าเริ่มต้น 3,300 บาท/ด.
                  </button>
                </div>

                {sortedRates.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/50 p-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:bg-slate-950/30 dark:text-slate-400">
                    ยังไม่มีรายการอัตราเงินสวัสดิการ (ระบบจะคำนวณเป็น 0 บาท/เดือน) กรุณาเพิ่มรายการด้านบนหรือกดคืนค่าเริ่มต้น
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sortedRates.map((entry, idx) => {
                      const nextEntry = sortedRates[idx + 1];
                      const periodLabel = nextEntry
                        ? `${formatThaiMonthYearFromYm(entry.effectiveMonth)} – ${formatThaiMonthYearFromYm(
                            formatPreviousMonthYm(nextEntry.effectiveMonth)
                          )}`
                        : `${formatThaiMonthYearFromYm(entry.effectiveMonth)} เป็นต้นไป`;
                      const isActiveNow = activeRateEntry?.id === entry.id;
                      const isFuture = entry.effectiveMonth > currentMonth;

                      return (
                        <div
                          key={entry.id}
                          className={`rounded-2xl border p-3.5 transition ${
                            editingId === entry.id
                              ? 'border-teal-500 bg-teal-50/50 ring-2 ring-teal-500/20 dark:border-teal-500 dark:bg-teal-950/30'
                              : isActiveNow
                                ? 'border-teal-200/90 bg-teal-50/30 dark:border-teal-800/70 dark:bg-teal-950/20'
                                : 'border-stone-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/70'
                          }`}
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold tabular-nums text-teal-700 dark:text-teal-300">
                                  {formatBaht(entry.monthlyAmount)}/เดือน
                                </span>
                                {isActiveNow && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800 dark:bg-teal-900/60 dark:text-teal-300">
                                    <Sparkles className="h-2.5 w-2.5" />
                                    อัตราปัจจุบัน
                                  </span>
                                )}
                                {isFuture && (
                                  <span className="inline-flex rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/50 dark:text-sky-300">
                                    มีผลในอนาคต
                                  </span>
                                )}
                                {!isActiveNow && !isFuture && (
                                  <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                                    อัตราเดิมย้อนหลัง
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-xs text-stone-600 dark:text-slate-300">
                                มีผลช่วง: <strong className="font-semibold">{periodLabel}</strong>
                                {entry.note && (
                                  <span className="text-stone-500 dark:text-slate-400">
                                    {' '}
                                    · {entry.note}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {confirmDeleteId === entry.id ? (
                                <div className="animate-fade-in flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRate(entry.id)}
                                    className="btn-interactive rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                                  >
                                    ยืนยันลบ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="btn-interactive rounded-lg border border-stone-200 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300"
                                  >
                                    ยกเลิก
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditRate(entry)}
                                    aria-label={`แก้ไขอัตราเดือน ${formatThaiMonthYearFromYm(entry.effectiveMonth)}`}
                                    className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    แก้ไข
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(entry.id)}
                                    aria-label={`ลบอัตราเดือน ${formatThaiMonthYearFromYm(entry.effectiveMonth)}`}
                                    className="btn-interactive inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Monthly Claim Toggle Tab */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'recent', label: 'ล่าสุดและถัดไป' },
                      { id: 'paid', label: 'เฉพาะที่ชำระแล้ว' },
                      { id: 'all', label: `ทั้งหมด (${scheduledMainRows.length} งวด)` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMonthFilter(f.id)}
                      className={`btn-interactive rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        monthFilter === f.id
                          ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {uncheckedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleEnableAllMonths}
                    className="text-[11px] font-semibold text-teal-700 underline hover:text-teal-800 dark:text-teal-400"
                  >
                    เปิดรับทุกงวด ({uncheckedCount} งวดที่ปิดอยู่)
                  </button>
                )}
              </div>

              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                ติ๊กเปิด/ปิดเพื่อระบุว่างวดใดได้รับสวัสดิการ ธ.ก.ส. จริง (เผื่อกรณีบางเดือนไม่ได้เบิกหรือเริ่มเบิกกลางทาง)
              </p>

              <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                {visibleMonthRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-200 py-8 text-center text-xs text-stone-400 dark:border-slate-700">
                    ไม่พบงวดผ่อนตามตัวกรองที่เลือก
                  </div>
                ) : (
                  visibleMonthRows.map((row) => {
                    const ym = getRowBenefitMonth(row);
                    const { rate } = getEffectiveBenefitRateForMonth(sortedRates, ym);
                    const isManuallyOff = monthlyClaimOverrides[ym] === false;
                    const isClaimed = enabled && rate > 0 && !isManuallyOff;
                    const benefitAmt = isClaimed ? round2(Math.min(rate, row.totalPaid)) : 0;
                    const outOfPocket = round2(Math.max(0, row.totalPaid - benefitAmt));

                    return (
                      <label
                        key={row.id}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs transition ${
                          isClaimed
                            ? 'border-teal-200/75 bg-teal-50/35 dark:border-teal-900/60 dark:bg-teal-950/20'
                            : 'border-stone-200/75 bg-stone-50/60 opacity-80 dark:border-slate-800 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!enabled || rate <= 0}
                            checked={isClaimed}
                            onChange={(e) => handleToggleMonthClaim(ym, e.target.checked)}
                            className="h-4 w-4 shrink-0 rounded border-stone-300 accent-teal-600 disabled:opacity-40"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-stone-900 dark:text-slate-100">
                                งวดที่ {row.installmentNumber} · {formatThaiMonthYearFromYm(ym)}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                  row.status === 'paid'
                                    ? 'bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-stone-200/70 text-stone-600 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {row.status === 'paid' ? 'ชำระแล้ว' : 'รอชำระ'}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
                              อัตราสิทธิ์เดือนนี้: {formatBaht(rate)} · จ่ายธนาคาร{' '}
                              {formatBaht(row.totalPaid)}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <div
                            className={`font-bold ${
                              benefitAmt > 0
                                ? 'text-teal-700 dark:text-teal-300'
                                : 'text-stone-400 dark:text-slate-500'
                            }`}
                          >
                            {benefitAmt > 0 ? `+${formatBaht(benefitAmt)}` : 'ไม่รับงวดนี้'}
                          </div>
                          <div className="text-[10px] text-stone-500 dark:text-slate-400">
                            จ่ายเอง {formatBaht(outOfPocket)}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/70 px-5 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="text-[11px] text-stone-500 tabular-nums dark:text-slate-400">
            อัตราปัจจุบัน:{' '}
            <strong className="text-teal-700 dark:text-teal-300">
              {enabled
                ? `${formatBaht(activeRateEntry?.monthlyAmount ?? 0)}/เดือน`
                : 'ปิดใช้งานชั่วคราว'}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-interactive rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              id="baac-save-modal-btn"
              onClick={handleSaveAndClose}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
            >
              <Save className="h-3.5 w-3.5" />
              บันทึกการตั้งค่าสวัสดิการ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
