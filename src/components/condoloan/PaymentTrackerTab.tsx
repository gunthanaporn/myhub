'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react';
import { formatThaiDate } from '@/lib/condoloan/dates';
import type {
  LoanProjectionResult,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { formatPercent, formatThb } from './formatters';

type ScheduleFilter = 'recent' | 'paid' | 'unpaid' | 'extra' | 'all';

const PAGE_SIZE = 24;

interface PaymentTrackerTabProps {
  projection: LoanProjectionResult;
  onEditScheduled: (row: ScheduleRow, rowIndex: number) => void;
  onEditAdHoc: (adHocId: string) => void;
  onOpenNewAdHoc: () => void;
  onExportCsv: () => void;
}

export function PaymentTrackerTab({
  projection,
  onEditScheduled,
  onEditAdHoc,
  onOpenNewAdHoc,
  onExportCsv,
}: PaymentTrackerTabProps) {
  const [filter, setFilter] = useState<ScheduleFilter>('recent');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [page, setPage] = useState(1);

  const { rows, summary } = projection;

  // Map row id -> global index so we can pass exact preceding balance/date to PaymentModal
  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r, idx) => map.set(r.id, idx));
    return map;
  }, [rows]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      const y = r.effectiveDate.slice(0, 4);
      if (y) set.add(y);
    }
    return Array.from(set).sort();
  }, [rows]);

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
      // Show all paid rows + next 18 upcoming/overdue rows
      const paid = base.filter((r) => r.status === 'paid');
      const unpaid = base.filter((r) => r.status !== 'paid').slice(0, 18);
      return [...paid, ...unpaid];
    }
    return base;
  }, [rows, filter, selectedYear]);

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

  return (
    <div className="space-y-4">
      {/* Compact Stats & Action Toolbar */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs tabular-nums">
            <div>
              <span className="text-stone-500 dark:text-slate-400">ชำระแล้ว: </span>
              <strong className="text-stone-900 dark:text-slate-100">
                {summary.paidInstallmentsCount} งวด
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">ยอดโปะสะสม: </span>
              <strong className="text-[#3f7660] dark:text-emerald-400">
                ฿{formatThb(summary.totalExtraPaid)}
              </strong>
            </div>
            <div>
              <span className="text-stone-500 dark:text-slate-400">เงินต้นคงเหลือ: </span>
              <strong className="text-stone-900 dark:text-slate-100">
                ฿{formatThb(summary.remainingPrincipal, 2)}
              </strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              id="schedule-add-adhoc-btn"
              onClick={onOpenNewAdHoc}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#3f7660] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <Plus className="h-3.5 w-3.5" />
              โปะกลางเดือน
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                { id: 'paid', label: 'ชำระแล้ว' },
                { id: 'unpaid', label: 'รอชำระ / เลยกำหนด' },
                { id: 'extra', label: 'เฉพาะที่มีการโปะ' },
                { id: 'all', label: `ทั้งหมด (${rows.length})` },
              ] as Array<{ id: ScheduleFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleFilterChange(tab.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  filter === tab.id
                    ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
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
              className="rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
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

      {/* Schedule Table */}
      <section className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200/80 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-4 py-3">งวดที่</th>
                <th className="px-3 py-3">วันครบกำหนด</th>
                <th className="px-3 py-3">วันที่จ่ายจริง</th>
                <th className="px-3 py-3">สถานะ</th>
                <th className="px-3 py-3 text-right">ดอกเบี้ย</th>
                <th className="px-3 py-3 text-right">ค่างวดปกติ</th>
                <th className="px-3 py-3 text-right">ยอดโปะเพิ่ม</th>
                <th className="px-3 py-3 text-right">รวมจ่ายจริง</th>
                <th className="px-3 py-3 text-right">ตัดดอกเบี้ย</th>
                <th className="px-3 py-3 text-right">ตัดเงินต้น</th>
                <th className="px-3 py-3 text-right">เงินต้นคงเหลือ</th>
                <th className="px-3 py-3">หมายเหตุ</th>
                <th className="px-4 py-3 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 tabular-nums dark:divide-slate-800/80">
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={13}
                    className="px-4 py-10 text-center text-sm text-stone-400 dark:text-slate-500"
                  >
                    ไม่พบรายการตามตัวกรองที่เลือก
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isAdHoc = row.kind === 'adhoc';
                  const globalIdx = indexById.get(row.id) ?? 0;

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
                      <td className="px-3 py-3 text-right whitespace-nowrap text-amber-700 dark:text-amber-400">
                        ฿{formatThb(row.interestPaid, 2)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-medium text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(row.principalPaid, 2)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-bold text-stone-900 dark:text-slate-100">
                        ฿{formatThb(row.remainingPrincipal, 2)}
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-3 text-stone-500 dark:text-slate-400" title={row.note}>
                        {row.note || '-'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isAdHoc && row.adHocId ? (
                          <button
                            type="button"
                            onClick={() => onEditAdHoc(row.adHocId!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-semibold text-stone-600 transition hover:bg-stone-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            แก้ไข
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onEditScheduled(row, globalIdx)}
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

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3 text-xs text-stone-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              แสดง {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredRows.length)} จาก {filteredRows.length} รายการ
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
      </section>
    </div>
  );
}
