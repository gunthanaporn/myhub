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
import { useLanguage } from '@/components/LanguageProvider';
import { formatDisplayYearLabel, formatThaiDate } from '@/lib/condoloan/dates';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
import type {
  CondoDocument,
  HousingBenefitEvaluationResult,
  LoanProjectionSummary,
  PortfolioScheduleRow,
} from '@/lib/condoloan/types';
import { formatBaht, formatPercent, formatThb, getLoanAccountMeta } from './formatters';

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
  const { locale, tr } = useLanguage();
  const accountMetaMap = getLoanAccountMeta(locale);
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
              <span className="text-stone-500 dark:text-slate-400">{tr('ชำระแล้ว: ', 'Paid: ', '已支付：')}</span>
              <strong className="text-stone-900 dark:text-slate-100">
                {tr(`${paidRowsCount} รายการ`, `${paidRowsCount} entries`, `${paidRowsCount} 笔`)}
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">{tr('ยอดโปะสะสม: ', 'Extra paid: ', '累计提前还款：')}</span>
              <strong className="text-[#3f7660] dark:text-emerald-400">
                ฿{formatThb(summary.totalExtraPaid, 0, locale)}
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">
                {showAccountColumn ? tr('เงินต้นคงเหลือรวม: ', 'Total balance: ', '总剩余本金：') : tr('เงินต้นคงเหลือ: ', 'Remaining: ', '剩余本金：')}
              </span>
              <strong className="text-stone-900 dark:text-slate-100">
                ฿{formatThb(summary.remainingPrincipal, 2, locale)}
              </strong>
            </div>
            {showBenefitColumns && (
              <>
                <div className="inline-flex items-center gap-1 rounded-lg bg-teal-50/85 px-2 py-0.5 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span>{tr('สวัสดิการ ธ.ก.ส. สะสม: ', 'BAAC Benefit: ', '累计 BAAC 补贴：')}</span>
                  <strong>{formatBaht(benefitSummary.cumulativeBenefit, 0, locale)}</strong>
                </div>
                <div>
                  <span className="text-stone-500 dark:text-slate-400">{tr('จ่ายเองสุทธิสะสม: ', 'Net out-of-pocket: ', '累计实际自付：')}</span>
                  <strong className="text-stone-900 dark:text-slate-100">
                    {formatBaht(benefitSummary.netOutOfPocket, 0, locale)}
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
              {tr('จัดการสวัสดิการ ธ.ก.ส.', 'BAAC Benefit', '管理 BAAC 补贴')}
            </button>
            <button
              type="button"
              id="schedule-add-adhoc-btn"
              onClick={onOpenNewAdHoc}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
            >
              <Plus className="h-3.5 w-3.5" />
              {tr('โปะกลางเดือน', 'Mid-month Pay', '月中提前还款')}
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              {tr('ส่งออก CSV', 'Export CSV', '导出 CSV')}
            </button>
          </div>
        </div>

        {/* Filter Pills + Year Selector */}
        <div className="mt-4 flex flex-col gap-3 border-t border-stone-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'recent', label: tr('ล่าสุดและถัดไป', 'Recent & Next', '近期与待还') },
                { id: 'paid', label: tr(`ชำระแล้ว (${paidRowsCount})`, `Paid (${paidRowsCount})`, `已支付（${paidRowsCount}）`) },
                { id: 'unpaid', label: tr('รอชำระ / เลยกำหนด', 'Upcoming / Overdue', '待还 / 逾期') },
                { id: 'extra', label: tr('เฉพาะที่มีการโปะ', 'Extra Only', '仅含提前还款') },
                { id: 'all', label: tr(`ทั้งหมด (${rows.length})`, `All (${rows.length})`, `全部（${rows.length}）`) },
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
              {tr('ปี พ.ศ.:', 'Year:', '年份：')}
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
              <option value="all">{tr('ทุกปี', 'All Years', '全部年份')}</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {locale === 'th' ? `${formatDisplayYearLabel(Number(y), 'th')} (${y})` : formatDisplayYearLabel(Number(y), locale)}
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
            {tr('ไม่พบรายการตามตัวกรองที่เลือก', 'No entries match your filter.', '未找到符合筛选条件的记录。')}
          </div>
        ) : (
          pageRows.map((row, idx) => {
            const isAdHoc = row.kind === 'adhoc';
            const accMeta = accountMetaMap[row.accountCategory];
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
                          {localizeKnownDefaultLabel(row.accountName, locale)}
                        </span>
                      )}
                      {isAdHoc ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                          <Sparkles className="h-3 w-3" />
                          {tr('โปะกลางเดือน', 'Mid-month', '月中提前还款')}
                        </span>
                      ) : (
                        <span className="text-sm font-bold text-stone-900 dark:text-slate-100">
                          {tr(`งวดที่ ${row.installmentNumber}`, `Installment #${row.installmentNumber}`, `第 ${row.installmentNumber} 期`)}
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
                          ? tr('ชำระแล้ว', 'Paid', '已支付')
                          : row.status === 'overdue'
                            ? tr('เลยกำหนด', 'Overdue', '已逾期')
                            : tr('รอชำระ', 'Upcoming', '待支付')}
                      </span>
                      {row.isInterestOverridden && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                          <ReceiptText className="h-2.5 w-2.5" />
                          {tr('ตามใบเสร็จ', 'Receipt', '按收据')}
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
                          {tr('ใบเสร็จ', 'Receipt', '收据')}{rowDocs.length > 1 ? ` (${rowDocs.length})` : ''}
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
                      {row.paidDate
                        ? tr(`จ่ายจริง ${formatThaiDate(row.paidDate, locale)}`, `Paid ${formatThaiDate(row.paidDate, locale)}`, `实付 ${formatThaiDate(row.paidDate, locale)}`)
                        : tr(`ครบกำหนด ${formatThaiDate(row.dueDate, locale)}`, `Due ${formatThaiDate(row.dueDate, locale)}`, `应还 ${formatThaiDate(row.dueDate, locale)}`)}{' '}
                      · {formatPercent(row.annualRate)} ({tr(`${row.daysElapsed} วัน`, `${row.daysElapsed}d`, `${row.daysElapsed}天`)})
                    </p>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="text-sm font-bold text-stone-900 dark:text-slate-100">
                      ฿{formatThb(row.totalPaid, 2)}
                    </div>
                    {row.extraPayment > 0 && (
                      <div className="text-[11px] font-semibold text-[#3f7660] dark:text-emerald-400">
                        {tr('โปะ', 'Extra', '加还')} +฿{formatThb(row.extraPayment, 0, locale)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-stone-50/90 px-3 py-2 text-[11px] tabular-nums dark:bg-slate-800/60">
                  <div>
                    <div className="text-stone-400 dark:text-slate-500">{tr('ตัดดอกเบี้ย', 'Interest', '利息')}</div>
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      ฿{formatThb(row.interestPaid, 2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-stone-400 dark:text-slate-500">{tr('ตัดเงินต้น', 'Principal', '本金')}</div>
                    <div className="font-semibold text-[#3f7660] dark:text-emerald-400">
                      ฿{formatThb(row.principalPaid, 2)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-stone-400 dark:text-slate-500">
                      {showAccountColumn ? tr('คงเหลือบัญชี', 'Acct Bal.', '账户余额') : tr('คงเหลือ', 'Balance', '剩余本金')}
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
                          aria-label={tr(`รับสวัสดิการ ธ.ก.ส. งวดที่ ${row.installmentNumber}`, `Claim BAAC benefit #${row.installmentNumber}`, `第 ${row.installmentNumber} 期领取 BAAC 补贴`)}
                          className="h-3.5 w-3.5 shrink-0 rounded border-stone-300 accent-teal-600 disabled:opacity-40"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-teal-800 dark:text-teal-300">
                            {tr('ธ.ก.ส.:', 'BAAC:', 'BAAC：')}{' '}
                            {rowBenefit.benefitAmount > 0
                              ? `${formatBaht(rowBenefit.benefitAmount, 0, locale)} (${formatPercent(rowBenefit.benefitSharePercent, 1)})`
                              : tr('0 บาท', '฿0', '0 泰铢')}
                          </div>
                          <div className="text-[10px] text-stone-500 dark:text-slate-400">
                            {rowBenefit.applicableRate > 0
                              ? tr(
                                  `อัตรา ${formatThb(rowBenefit.applicableRate, 0, locale)} บ./ด.${!rowBenefit.isClaimed && benefitSummary.enabled ? ' · ไม่เบิกงวดนี้' : ''}`,
                                  `Rate ฿${formatThb(rowBenefit.applicableRate, 0, locale)}/mo${!rowBenefit.isClaimed && benefitSummary.enabled ? ' · skipped' : ''}`,
                                  `额度 ฿${formatThb(rowBenefit.applicableRate, 0, locale)}/月${!rowBenefit.isClaimed && benefitSummary.enabled ? ' · 本期未申领' : ''}`
                                )
                              : tr('ยังไม่เริ่มรับสิทธิ์', 'Not active yet', '尚未生效')}
                          </div>
                        </div>
                      </label>
                    ) : (
                      <div className="text-[10px] text-stone-500 dark:text-slate-400">
                        {rowBenefit.ineligibleReason === 'adhoc_same_month'
                          ? tr('สวัสดิการ ธ.ก.ส. รวมในงวดประจำเดือนแล้ว', 'BAAC benefit included in scheduled installment', 'BAAC 补贴已计入当月正期月供')
                          : tr('สวัสดิการ ธ.ก.ส. เฉพาะสินเชื่อคอนโดหลัก', 'BAAC benefit applies to main loan only', 'BAAC 补贴仅适用于主房贷')}
                      </div>
                    )}

                    <div className="shrink-0 text-right">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400">
                        {tr('จ่ายเองสุทธิ', 'Net Paid', '实际自付')}
                      </div>
                      <div className="font-bold text-stone-900 dark:text-slate-100">
                        {formatBaht(rowBenefit.netOutOfPocket, 2, locale)}
                      </div>
                    </div>
                  </div>
                )}

                {row.note && (
                  <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
                    {tr('หมายเหตุ:', 'Note:', '备注：')} {row.note}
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
                      {tr('แก้ไขรายการโปะ', 'Edit Prepayment', '编辑提前还款')}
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
                          {tr('แก้ไขการชำระ', 'Edit Payment', '编辑还款')}
                        </>
                      ) : (
                        tr('บันทึกการชำระงวดนี้', 'Record Payment', '记录本期还款')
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
                {showAccountColumn && <th className="px-4 py-3">{tr('บัญชี', 'Account', '账户')}</th>}
                <th className="px-4 py-3">{tr('งวดที่', 'No.', '期数')}</th>
                <th className="px-3 py-3">{tr('วันครบกำหนด', 'Due Date', '应还日')}</th>
                <th className="px-3 py-3">{tr('วันที่จ่ายจริง', 'Paid Date', '实付日')}</th>
                <th className="px-3 py-3">{tr('สถานะ', 'Status', '状态')}</th>
                <th className="px-3 py-3 text-right">{tr('ดอกเบี้ย', 'Rate / Days', '利率/天数')}</th>
                <th className="px-3 py-3 text-right">{tr('ค่างวดปกติ', 'Scheduled', '常规月供')}</th>
                <th className="px-3 py-3 text-right">{tr('ยอดโปะเพิ่ม', 'Extra', '提前还款')}</th>
                <th className="px-3 py-3 text-right">{tr('รวมจ่ายจริง', 'Total Paid', '实付总额')}</th>
                {showBenefitColumns && (
                  <>
                    <th className="px-3 py-3 text-right text-teal-700 dark:text-teal-300">
                      {tr('สวัสดิการ ธ.ก.ส.', 'BAAC Benefit', 'BAAC 补贴')}
                    </th>
                    <th className="px-3 py-3 text-right">{tr('จ่ายเองสุทธิ', 'Net Paid', '实际自付')}</th>
                  </>
                )}
                <th className="px-3 py-3 text-right">{tr('ตัดดอกเบี้ย', 'Interest', '利息')}</th>
                <th className="px-3 py-3 text-right">{tr('ตัดเงินต้น', 'Principal', '本金')}</th>
                <th className="px-3 py-3 text-right">
                  {showAccountColumn ? tr('คงเหลือ (บัญชี)', 'Acct Balance', '账户剩余本金') : tr('เงินต้นคงเหลือ', 'Balance', '剩余本金')}
                </th>
                <th className="px-3 py-3">{tr('หมายเหตุ', 'Note', '备注')}</th>
                <th className="px-4 py-3 text-right">{tr('จัดการ', 'Action', '操作')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 tabular-nums dark:divide-slate-800/80">
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={desktopColCount}
                    className="px-4 py-10 text-center text-sm text-stone-400 dark:text-slate-500"
                  >
                    {tr('ไม่พบรายการตามตัวกรองที่เลือก', 'No entries match your filter.', '未找到符合筛选条件的记录。')}
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isAdHoc = row.kind === 'adhoc';
                  const accMeta = accountMetaMap[row.accountCategory];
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
                            {localizeKnownDefaultLabel(row.accountName, locale)}
                          </span>
                        </td>
                      )}
                      <td className="px-4 py-3 font-semibold text-stone-900 dark:text-slate-100 whitespace-nowrap">
                        {isAdHoc ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                            <Sparkles className="h-3 w-3" />
                            {tr('โปะกลางเดือน', 'Mid-month', '月中提前还款')}
                          </span>
                        ) : (
                          tr(`งวด ${row.installmentNumber}`, `#${row.installmentNumber}`, `第${row.installmentNumber}期`)
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-stone-500 dark:text-slate-400">
                        {row.dueDate ? formatThaiDate(row.dueDate, locale) : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-medium text-stone-800 dark:text-slate-200">
                        {row.paidDate ? formatThaiDate(row.paidDate, locale) : '-'}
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
                            ? tr('ชำระแล้ว', 'Paid', '已支付')
                            : row.status === 'overdue'
                              ? tr('เลยกำหนด', 'Overdue', '已逾期')
                              : tr('รอชำระ', 'Upcoming', '待支付')}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-stone-500 dark:text-slate-400">
                        <div>{formatPercent(row.annualRate)}</div>
                        <div className="text-[10px] text-stone-400 dark:text-slate-500">
                          {tr(`${row.daysElapsed} วัน`, `${row.daysElapsed}d`, `${row.daysElapsed}天`)}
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
                                        ? tr('ติ๊กเปิด/ปิดการรับสวัสดิการ ธ.ก.ส. ในงวดนี้', 'Toggle BAAC benefit for this installment', '切换本期 BAAC 补贴状态')
                                        : tr('ยังไม่มีอัตราที่มีผลหรือปิดใช้งานชั่วคราว', 'No active benefit rate or disabled', '无生效额度或已停用')
                                    }
                                    aria-label={tr(`สถานะรับสวัสดิการ ธ.ก.ส. งวดที่ ${row.installmentNumber}`, `BAAC benefit claim for #${row.installmentNumber}`, `第 ${row.installmentNumber} 期 BAAC 补贴状态`)}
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
                                      ? formatBaht(rowBenefit.benefitAmount, 2, locale)
                                      : tr('0 บาท', '฿0', '0 泰铢')}
                                  </span>
                                </label>
                                <span className="text-[10px] text-stone-400 dark:text-slate-500">
                                  {rowBenefit.applicableRate > 0
                                    ? rowBenefit.isClaimed
                                      ? tr(`เรต ${formatThb(rowBenefit.applicableRate, 0, locale)} บ./ด. · ${formatPercent(rowBenefit.benefitSharePercent, 1)}`, `฿${formatThb(rowBenefit.applicableRate, 0, locale)}/mo · ${formatPercent(rowBenefit.benefitSharePercent, 1)}`, `฿${formatThb(rowBenefit.applicableRate, 0, locale)}/月 · ${formatPercent(rowBenefit.benefitSharePercent, 1)}`)
                                      : tr(`เรต ${formatThb(rowBenefit.applicableRate, 0, locale)} บ./ด. · ไม่เบิก`, `฿${formatThb(rowBenefit.applicableRate, 0, locale)}/mo · skipped`, `฿${formatThb(rowBenefit.applicableRate, 0, locale)}/月 · 未申领`)
                                    : tr('ยังไม่เริ่มรับสิทธิ์', 'Not active', '未生效')}
                                </span>
                              </div>
                            ) : (
                              <div className="text-stone-400 dark:text-slate-500">
                                <div>-</div>
                                <div className="text-[10px]">
                                  {rowBenefit?.ineligibleReason === 'adhoc_same_month'
                                    ? tr('รวมในงวดหลัก', 'In main cycle', '已计入主期')
                                    : tr('เฉพาะคอนโดหลัก', 'Main loan only', '仅主房贷')}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap font-bold text-stone-900 dark:text-slate-100">
                            {formatBaht(
                              rowBenefit ? rowBenefit.netOutOfPocket : row.totalPaid,
                              2,
                              locale
                            )}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3 text-right whitespace-nowrap text-amber-700 dark:text-amber-400">
                        <div>฿{formatThb(row.interestPaid, 2)}</div>
                        {row.isInterestOverridden && (
                          <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                            {tr('ตามใบเสร็จ', 'Receipt', '按收据')}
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
                              {rowDocs.length > 1 ? rowDocs.length : tr('ใบเสร็จ', 'Receipt', '收据')}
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
                            {tr('แก้ไข', 'Edit', '编辑')}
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
                                {tr('แก้ไข', 'Edit', '编辑')}
                              </>
                            ) : (
                              tr('บันทึกการชำระ', 'Record', '记录')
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
            {tr('แสดง', 'Showing', '显示')} {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredRows.length)} {tr('จาก', 'of', '/')} {filteredRows.length}{' '}
            {tr('รายการ', 'entries', '条记录')}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 transition hover:bg-stone-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              aria-label={tr('หน้าก่อนหน้า', 'Previous page', '上一页')}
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
              aria-label={tr('หน้าถัดไป', 'Next page', '下一页')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
