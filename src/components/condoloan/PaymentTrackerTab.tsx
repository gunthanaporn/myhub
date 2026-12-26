'use client';

import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { formatThaiDate } from '@/lib/condoloan/dates';
import type {
  CondoDocument,
  HousingBenefitEvaluationResult,
  LoanProjectionSummary,
  PortfolioScheduleRow,
} from '@/lib/condoloan/types';
import { formatBaht, formatPercent, formatThb, LOAN_ACCOUNT_META } from './formatters';

type ScheduleFilter = 'recent' | 'paid' | 'unpaid' | 'extra' | 'all';

const PAGE_SIZE = 24;
const RECENT_PAID_WINDOW = 6;
const RECENT_UNPAID_WINDOW = 18;

interface PaymentTrackerTabProps {
  rows: PortfolioScheduleRow[];
  summary: LoanProjectionSummary;
  benefitEvaluation: HousingBenefitEvaluationResult;
  documents?: CondoDocument[];
  showAccountColumn: boolean;
  onEditScheduled: (accountId: string, row: PortfolioScheduleRow) => void;
  onEditAdHoc: (accountId: string, adHocId: string) => void;
  onOpenNewAdHoc: () => void;
  onToggleMonthlyBenefit: (yearMonth: string, nextClaimed: boolean) => void;
  onOpenBenefitModal: () => void;
  onExportCsv: () => void;
  onPreviewDocument?: (doc: CondoDocument) => void;
}

export function PaymentTrackerTab({
  rows,
  summary,
  benefitEvaluation,
  documents = [],
  showAccountColumn,
  onEditScheduled,
  onEditAdHoc,
  onOpenNewAdHoc,
  onToggleMonthlyBenefit,
  onOpenBenefitModal,
  onExportCsv,
  onPreviewDocument,
}: PaymentTrackerTabProps) {
  const [filter, setFilter] = useState<ScheduleFilter>('recent');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [page, setPage] = useState(1);

  const showBenefitColumns = !benefitEvaluation.summary.isSubLoanOnlyView;
  const { summary: benefitSummary, rowBenefitMap } = benefitEvaluation;

  const rowDocsMap = useMemo(() => {
    const map = new Map<string, CondoDocument[]>();
    for (const doc of documents) {
      if (!doc.linkedAccountId) continue;
      if (doc.linkedInstallmentNumber !== undefined) {
        const key = `${doc.linkedAccountId}:inst:${doc.linkedInstallmentNumber}`;
        const list = map.get(key) ?? [];
        list.push(doc);
        map.set(key, list);
      } else if (doc.linkedAdHocId) {
        const key = `${doc.linkedAccountId}:adhoc:${doc.linkedAdHocId}`;
        const list = map.get(key) ?? [];
        list.push(doc);
        map.set(key, list);
      }
    }
    return map;
  }, [documents]);

  const getDocsForRow = (row: PortfolioScheduleRow): CondoDocument[] => {
    if (row.kind === 'scheduled' && row.installmentNumber !== null) {
      return rowDocsMap.get(`${row.accountId}:inst:${row.installmentNumber}`) ?? [];
    }
    if (row.kind === 'adhoc' && row.adHocId) {
      return rowDocsMap.get(`${row.accountId}:adhoc:${row.adHocId}`) ?? [];
    }
    return [];
  };

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      const y = r.effectiveDate.slice(0, 4);
      if (y) set.add(y);
    }
    return Array.from(set).sort();
  }, [rows]);

  const paidRowsCount = useMemo(
    () => rows.filter((r) => r.status === 'paid').length,
    [rows]
  );

  const filteredRows = useMemo(() => {
    let base = rows;

    if (selectedYear !== 'all') {
      base = base.filter((r) => r.effectiveDate.startsWith(selectedYear));
    }

    if (filter === 'paid') {
      return base.filter((r) => r.status === 'paid');
    }
    if (filter === 'unpaid') {
      return base.filter((r) => r.status !== 'paid');
    }
    if (filter === 'extra') {
      return base.filter((r) => r.kind === 'adhoc' || r.extraPayment > 0);
    }
    if (filter === 'recent') {
      const paidWindow = showAccountColumn ? RECENT_PAID_WINDOW * 2 : RECENT_PAID_WINDOW;
      const unpaidWindow = showAccountColumn ? RECENT_UNPAID_WINDOW * 2 : RECENT_UNPAID_WINDOW;
      const indexed = base.map((row, idx) => ({ row, idx }));
      const recentPaid = indexed
        .filter((item) => item.row.status === 'paid')
        .slice(-paidWindow);
      const upcomingUnpaid = indexed
        .filter((item) => item.row.status !== 'paid')
        .slice(0, unpaidWindow);
      return [...recentPaid, ...upcomingUnpaid]
        .sort((a, b) => a.idx - b.idx)
        .map((item) => item.row);
    }
    return base;
  }, [rows, filter, selectedYear, showAccountColumn]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safePage]);

  const handleFilterChange = (next: ScheduleFilter) => {
    setFilter(next);
    setPage(1);
  };

  const desktopColCount =
    13 + (showAccountColumn ? 1 : 0) + (showBenefitColumns ? 2 : 0);

  return (
    <div className="space-y-4">
      {/* Compact Stats & Action Toolbar */}
      <section className="surface-card-warm rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-nums">
            <div>
              <span className="text-stone-500 dark:text-slate-400">ชำระแล้ว: </span>
              <strong className="text-stone-900 dark:text-slate-100">
                {paidRowsCount} รายการ
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">ยอดโปะสะสม: </span>
              <strong className="text-[#3f7660] dark:text-emerald-400">
                ฿{formatThb(summary.totalExtraPaid)}
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">
                {showAccountColumn ? 'เงินต้นคงเหลือรวม: ' : 'เงินต้นคงเหลือ: '}
              </span>
              <strong className="text-stone-900 dark:text-slate-100">
                ฿{formatThb(summary.remainingPrincipal, 2)}
              </strong>
            </div>
            {showBenefitColumns && (
              <>
                <div className="inline-flex items-center gap-1 rounded-lg bg-teal-50/85 px-2 py-0.5 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span>สวัสดิการ ธ.ก.ส. สะสม: </span>
                  <strong>{formatBaht(benefitSummary.cumulativeBenefit)}</strong>
                </div>
                <div>
                  <span className="text-stone-500 dark:text-slate-400">จ่ายเองสุทธิสะสม: </span>
                  <strong className="text-stone-900 dark:text-slate-100">
                    {formatBaht(benefitSummary.netOutOfPocket)}
                  </strong>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              id="schedule-manage-benefit-btn"
              onClick={onOpenBenefitModal}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-teal-200/90 bg-teal-50/80 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100/80 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/50"
            >
              <Settings2 className="h-3.5 w-3.5" />
              จัดการสวัสดิการ ธ.ก.ส.
            </button>
            <button
              type="button"
              id="schedule-add-adhoc-btn"
              onClick={onOpenNewAdHoc}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
            >
              <Plus className="h-3.5 w-3.5" />
              โปะกลางเดือน
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              ส่งออก CSV
            </button>
          </div>
        </div>

        {/* Filter Pills + Year Selector */}
        <div className="mt-4 flex flex-col gap-3 border-t border-stone-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'recent', label: 'ล่าสุดและถัดไป' },
                { id: 'paid', label: `ชำระแล้ว (${paidRowsCount})` },
                { id: 'unpaid', label: 'รอชำระ / เลยกำหนด' },
                { id: 'extra', label: 'เฉพาะที่มีการโปะ' },
                { id: 'all', label: `ทั้งหมด (${rows.length})` },
              ] as Array<{ id: ScheduleFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleFilterChange(tab.id)}
                className={`btn-interactive rounded-xl px-3 py-1.5 text-xs font-medium ${
                  filter === tab.id
                    ? 'bg-stone-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-stone-100/80 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="schedule-year-filter"
              className="text-xs text-stone-500 dark:text-slate-400"
            >
              ปี พ.ศ.:
            </label>
            <select
              id="schedule-year-filter"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(e.target.value);
                setPage(1);
              }}
              className="input-smooth rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="all">ทุกปี</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  พ.ศ. {Number(y) + 543} ({y})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Mobile Card List View (< md) */}
      <section key={`m-${filter}-${selectedYear}-${safePage}`} className="space-y-2.5 md:hidden">
        {pageRows.length === 0 ? (
          <div className="surface-card-warm animate-fade-in rounded-2xl px-4 py-10 text-center text-sm text-stone-400 dark:text-slate-500">
            ไม่พบรายการตามตัวกรองที่เลือก
          </div>
        ) : (
          pageRows.map((row, idx) => {
            const isAdHoc = row.kind === 'adhoc';
            const accMeta = LOAN_ACCOUNT_META[row.accountCategory];
            const rowBenefit = rowBenefitMap[row.id];
            const rowDocs = getDocsForRow(row);
            const canToggleBenefit =
              Boolean(rowBenefit?.isBenefitSlot) &&
              benefitSummary.enabled &&
              (rowBenefit?.applicableRate ?? 0) > 0;

            return (
              <article
                key={row.id}
                style={{ '--stagger-index': Math.min(idx, 6) } as React.CSSProperties}
                className={`stagger-item hover-lift rounded-2xl border p-4 shadow-xs ${
                  isAdHoc
                    ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/25'
                    : 'surface-card-warm'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {showAccountColumn && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${accMeta.badgeClass}`}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: accMeta.dotColor }}
                          />
                          {row.accountName}
                        </span>
                      )}
                      {isAdHoc ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                          <Sparkles className="h-3 w-3" />
                          โปะกลางเดือน
                        </span>
                      ) : (
                        <span className="text-sm font-bold text-stone-900 dark:text-slate-100">
                          งวดที่ {row.installmentNumber}
                        </span>
                      )}
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          row.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60'
                            : row.status === 'overdue'
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/60'
                              : 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {row.status === 'paid'
                          ? 'ชำระแล้ว'
                          : row.status === 'overdue'
                            ? 'เลยกำหนด'
                            : 'รอชำระ'}
                      </span>
                      {row.isInterestOverridden && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                          <ReceiptText className="h-2.5 w-2.5" />
                          ตามใบเสร็จ
                        </span>
                      )}
                      {rowDocs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onPreviewDocument?.(rowDocs[0])}
                          title={rowDocs.map((d) => d.title).join(', ')}
                          className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200/80 transition hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/60"
                        >
                          <Paperclip className="h-2.5 w-2.5" />
                          ใบเสร็จ{rowDocs.length > 1 ? ` (${rowDocs.length})` : ''}
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
                      {row.paidDate
                        ? `จ่ายจริง ${formatThaiDate(row.paidDate)}`
                        : `ครบกำหนด ${formatThaiDate(row.dueDate)}`}{' '}
                      · {formatPercent(row.annualRate)} ({row.daysElapsed} วัน)
                    </p>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="text-sm font-bold text-stone-900 dark:text-slate-100">
                      ฿{formatThb(row.totalPaid, 2)}
                    </div>
                    {row.extraPayment > 0 && (
                      <div className="text-[11px] font-semibold text-[#3f7660] dark:text-emerald-400">
                        โปะ +฿{formatThb(row.extraPayment)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-stone-50/90 px-3 py-2 text-[11px] tabular-nums dark:bg-slate-800/60">
                  <div>
                    <div className="text-stone-400 dark:text-slate-500">ตัดดอกเบี้ย</div>
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      ฿{formatThb(row.interestPaid, 2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-stone-400 dark:text-slate-500">ตัดเงินต้น</div>
                    <div className="font-semibold text-[#3f7660] dark:text-emerald-400">
                      ฿{formatThb(row.principalPaid, 2)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-stone-400 dark:text-slate-500">
                      {showAccountColumn ? 'คงเหลือบัญชี' : 'คงเหลือ'}
                    </div>
                    <div className="font-bold text-stone-900 dark:text-slate-100">
                      ฿{formatThb(row.remainingPrincipal, 0)}
                    </div>
                  </div>
                </div>

                {/* Mobile BAAC Benefit & Net Out-of-Pocket Strip */}
                {showBenefitColumns && rowBenefit && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-teal-200/70 bg-teal-50/45 px-3 py-2 text-[11px] tabular-nums dark:border-teal-900/50 dark:bg-teal-950/25">
                    {rowBenefit.isBenefitSlot ? (
                      <label className="flex cursor-pointer items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!canToggleBenefit}
                          checked={rowBenefit.isClaimed}
                          onChange={(e) =>
                            onToggleMonthlyBenefit(rowBenefit.benefitMonth, e.target.checked)
                          }
                          aria-label={`รับสวัสดิการ ธ.ก.ส. งวดที่ ${row.installmentNumber}`}
                          className="h-3.5 w-3.5 shrink-0 rounded border-stone-300 accent-teal-600 disabled:opacity-40"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-teal-800 dark:text-teal-300">
                            ธ.ก.ส.:{' '}
                            {rowBenefit.benefitAmount > 0
                              ? `${formatBaht(rowBenefit.benefitAmount)} (${formatPercent(rowBenefit.benefitSharePercent, 1)})`
                              : '0 บาท'}
                          </div>
                          <div className="text-[10px] text-stone-500 dark:text-slate-400">
                            {rowBenefit.applicableRate > 0
                              ? `อัตรา ${formatThb(rowBenefit.applicableRate)} บ./ด.${
                                  !rowBenefit.isClaimed && benefitSummary.enabled
                                    ? ' · ไม่เบิกงวดนี้'
                                    : ''
                                }`
                              : 'ยังไม่เริ่มรับสิทธิ์'}
                          </div>
                        </div>
                      </label>
                    ) : (
                      <div className="text-[10px] text-stone-500 dark:text-slate-400">
                        {rowBenefit.ineligibleReason === 'adhoc_same_month'
                          ? 'สวัสดิการ ธ.ก.ส. รวมในงวดประจำเดือนแล้ว'
                          : 'สวัสดิการ ธ.ก.ส. เฉพาะสินเชื่อคอนโดหลัก'}
                      </div>
                    )}

                    <div className="shrink-0 text-right">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400">
                        จ่ายเองสุทธิ
                      </div>
                      <div className="font-bold text-stone-900 dark:text-slate-100">
                        {formatBaht(rowBenefit.netOutOfPocket, 2)}
                      </div>
                    </div>
                  </div>
                )}

                {row.note && (
                  <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
                    หมายเหตุ: {row.note}
                  </p>
                )}

                <div className="mt-3">
                  {isAdHoc && row.adHocId ? (
                    <button
                      type="button"
                      onClick={() => onEditAdHoc(row.accountId, row.adHocId!)}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไขรายการโปะ
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onEditScheduled(row.accountId, row)}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        row.status === 'paid'
                          ? 'border border-stone-200 text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                          : 'bg-[#3f7660] text-white hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600'
                      }`}
                    >
                      {row.status === 'paid' ? (
                        <>
                          <Pencil className="h-3.5 w-3.5" />
                          แก้ไขการชำระ
                        </>
                      ) : (
                        'บันทึกการชำระงวดนี้'
                      )}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Desktop Schedule Table (>= md) */}
      <section
        key={`d-${filter}-${selectedYear}-${safePage}`}
        className="surface-card-warm animate-fade-in hidden overflow-hidden rounded-2xl md:block"
      >
        <div className="overflow-x-auto">
          <table
            className={`w-full border-collapse text-left text-xs ${
              showBenefitColumns
                ? showAccountColumn
                  ? 'min-w-[1400px]'
                  : 'min-w-[1280px]'
                : showAccountColumn
                  ? 'min-w-[1160px]'
                  : 'min-w-[1040px]'
            }`}
          >
            <thead>
              <tr className="border-b border-stone-200/80 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                {showAccountColumn && <th className="px-4 py-3">บัญชี</th>}
                <th className="px-4 py-3">งวดที่</th>
                <th className="px-3 py-3">วันครบกำหนด</th>
                <th className="px-3 py-3">วันที่จ่ายจริง</th>
                <th className="px-3 py-3">สถานะ</th>
                <th className="px-3 py-3 text-right">ดอกเบี้ย</th>
                <th className="px-3 py-3 text-right">ค่างวดปกติ</th>
                <th className="px-3 py-3 text-right">ยอดโปะเพิ่ม</th>
                <th className="px-3 py-3 text-right">รวมจ่ายจริง</th>
                {showBenefitColumns && (
                  <>
                    <th className="px-3 py-3 text-right text-teal-700 dark:text-teal-300">
                      สวัสดิการ ธ.ก.ส.
                    </th>
                    <th className="px-3 py-3 text-right">จ่ายเองสุทธิ</th>
                  </>
                )}
                <th className="px-3 py-3 text-right">ตัดดอกเบี้ย</th>
                <th className="px-3 py-3 text-right">ตัดเงินต้น</th>
                <th className="px-3 py-3 text-right">
                  {showAccountColumn ? 'คงเหลือ (บัญชี)' : 'เงินต้นคงเหลือ'}
                </th>
                <th className="px-3 py-3">หมายเหตุ</th>
                <th className="px-4 py-3 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 tabular-nums dark:divide-slate-800/80">
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={desktopColCount}
                    className="px-4 py-10 text-center text-sm text-stone-400 dark:text-slate-500"
                  >
                    ไม่พบรายการตามตัวกรองที่เลือก
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isAdHoc = row.kind === 'adhoc';
                  const accMeta = LOAN_ACCOUNT_META[row.accountCategory];
                  const rowBenefit = rowBenefitMap[row.id];
                  const rowDocs = getDocsForRow(row);
                  const canToggleBenefit =
                    Boolean(rowBenefit?.isBenefitSlot) &&
                    benefitSummary.enabled &&
                    (rowBenefit?.applicableRate ?? 0) > 0;

                  return (
                    <tr
                      key={row.id}
                      className={`transition hover:bg-stone-50/80 dark:hover:bg-slate-800/40 ${
                        isAdHoc
                          ? 'bg-emerald-50/35 dark:bg-emerald-950/15'
                          : row.status === 'paid'
                            ? ''
                            : 'text-stone-600 dark:text-slate-300'
                      }`}
                    >
                      {showAccountColumn && (
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${accMeta.badgeClass}`}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: accMeta.dotColor }}
                            />
                            {row.accountName}
                          </span>
                        </td>
                      )}
                      <td className="px-4 py-3 font-semibold text-stone-900 dark:text-slate-100 whitespace-nowrap">
                        {isAdHoc ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                            <Sparkles className="h-3 w-3" />
                            โปะกลางเดือน
                          </span>
                        ) : (
                          `งวด ${row.installmentNumber}`
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-stone-500 dark:text-slate-400">
                        {row.dueDate ? formatThaiDate(row.dueDate) : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-medium text-stone-800 dark:text-slate-200">
                        {row.paidDate ? formatThaiDate(row.paidDate) : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            row.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60'
                              : row.status === 'overdue'
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/60'
                                : 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {row.status === 'paid'
                            ? 'ชำระแล้ว'
                            : row.status === 'overdue'
                              ? 'เลยกำหนด'
                              : 'รอชำระ'}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-stone-500 dark:text-slate-400">
                        <div>{formatPercent(row.annualRate)}</div>
                        <div className="text-[10px] text-stone-400 dark:text-slate-500">
                          {row.daysElapsed} วัน
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-stone-600 dark:text-slate-300">
                        {row.scheduledPayment > 0 ? `฿${formatThb(row.scheduledPayment)}` : '-'}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        {row.extraPayment > 0 ? (
                          <span className="font-semibold text-[#3f7660] dark:text-emerald-400">
                            +฿{formatThb(row.extraPayment)}
                          </span>
                        ) : (
                          <span className="text-stone-300 dark:text-slate-700">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-semibold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(row.totalPaid, 2)}
                      </td>
                      {showBenefitColumns && (
                        <>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            {rowBenefit?.isBenefitSlot ? (
                              <div className="inline-flex flex-col items-end">
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    disabled={!canToggleBenefit}
                                    checked={rowBenefit.isClaimed}
                                    onChange={(e) =>
                                      onToggleMonthlyBenefit(
                                        rowBenefit.benefitMonth,
                                        e.target.checked
                                      )
                                    }
                                    title={
                                      canToggleBenefit
                                        ? 'ติ๊กเปิด/ปิดการรับสวัสดิการ ธ.ก.ส. ในงวดนี้'
                                        : 'ยังไม่มีอัตราที่มีผลหรือปิดใช้งานชั่วคราว'
                                    }
                                    aria-label={`สถานะรับสวัสดิการ ธ.ก.ส. งวดที่ ${row.installmentNumber}`}
                                    className="h-3.5 w-3.5 rounded border-stone-300 accent-teal-600 disabled:opacity-35"
                                  />
                                  <span
                                    className={`font-semibold ${
                                      rowBenefit.benefitAmount > 0
                                        ? 'text-teal-700 dark:text-teal-300'
                                        : 'text-stone-400 dark:text-slate-500'
                                    }`}
                                  >
                                    {rowBenefit.benefitAmount > 0
                                      ? formatBaht(rowBenefit.benefitAmount, 2)
                                      : '0 บาท'}
                                  </span>
                                </label>
                                <span className="text-[10px] text-stone-400 dark:text-slate-500">
                                  {rowBenefit.applicableRate > 0
                                    ? rowBenefit.isClaimed
                                      ? `เรต ${formatThb(rowBenefit.applicableRate)} บ./ด. · ${formatPercent(rowBenefit.benefitSharePercent, 1)}`
                                      : `เรต ${formatThb(rowBenefit.applicableRate)} บ./ด. · ไม่เบิก`
                                    : 'ยังไม่เริ่มรับสิทธิ์'}
                                </span>
                              </div>
                            ) : (
                              <div className="text-stone-400 dark:text-slate-500">
                                <div>-</div>
                                <div className="text-[10px]">
                                  {rowBenefit?.ineligibleReason === 'adhoc_same_month'
                                    ? 'รวมในงวดหลัก'
                                    : 'เฉพาะคอนโดหลัก'}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap font-bold text-stone-900 dark:text-slate-100">
                            {formatBaht(
                              rowBenefit ? rowBenefit.netOutOfPocket : row.totalPaid,
                              2
                            )}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3 text-right whitespace-nowrap text-amber-700 dark:text-amber-400">
                        <div>฿{formatThb(row.interestPaid, 2)}</div>
                        {row.isInterestOverridden && (
                          <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            ตามใบเสร็จ
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-medium text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(row.principalPaid, 2)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-bold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(row.remainingPrincipal, 2)}
                      </td>
                      <td
                        className="max-w-[200px] px-3 py-3 text-stone-500 dark:text-slate-400"
                        title={row.note}
                      >
                        <div className="flex items-center gap-1.5">
                          {rowDocs.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onPreviewDocument?.(rowDocs[0])}
                              title={rowDocs.map((d) => d.title).join(', ')}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200/80 transition hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/60"
                            >
                              <Paperclip className="h-2.5 w-2.5" />
                              {rowDocs.length > 1 ? rowDocs.length : 'ใบเสร็จ'}
                            </button>
                          )}
                          <span className="truncate">{row.note || (rowDocs.length > 0 ? '' : '-')}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isAdHoc && row.adHocId ? (
                          <button
                            type="button"
                            onClick={() => onEditAdHoc(row.accountId, row.adHocId!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-semibold text-stone-600 transition hover:bg-stone-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            แก้ไข
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onEditScheduled(row.accountId, row)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                              row.status === 'paid'
                                ? 'border border-stone-200 text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                                : 'bg-[#3f7660] text-white hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600'
                            }`}
                          >
                            {row.status === 'paid' ? (
                              <>
                                <Pencil className="h-3 w-3" />
                                แก้ไข
                              </>
                            ) : (
                              'บันทึกการชำระ'
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Shared Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-stone-200/80 bg-white px-4 py-3 text-xs text-stone-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <span>
            แสดง {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredRows.length)} จาก {filteredRows.length}{' '}
            รายการ
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 transition hover:bg-stone-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              aria-label="หน้าก่อนหน้า"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-semibold tabular-nums text-stone-700 dark:text-slate-200">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 transition hover:bg-stone-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              aria-label="หน้าถัดไป"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
