'use client';

import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarRange,
  Download,
  FileCheck2,
  FileText,
  Landmark,
  Printer,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { formatThaiDate } from '@/lib/condoloan/dates';
import {
  buildAnnualLoanReport,
  exportAnnualReportToCsv,
  getAvailableReportYears,
} from '@/lib/condoloan/report';
import { triggerTextDownload } from '@/lib/condoloan/storage';
import type {
  CondoLoanState,
  HousingBenefitEvaluationResult,
  PortfolioProjectionResult,
} from '@/lib/condoloan/types';
import {
  EXPENSE_CATEGORY_META,
  formatBaht,
  formatPercent,
  formatThb,
  LOAN_ACCOUNT_META,
} from './formatters';

interface AnnualReportTabProps {
  state: CondoLoanState;
  portfolio: PortfolioProjectionResult;
  benefitEvaluation: HousingBenefitEvaluationResult;
  todayIso: string;
}

export function AnnualReportTab({
  state,
  portfolio,
  benefitEvaluation,
  todayIso,
}: AnnualReportTabProps) {
  const availableYears = useMemo(
    () => getAvailableReportYears(state, portfolio, todayIso),
    [state, portfolio, todayIso]
  );

  const defaultYear = useMemo(() => {
    const paidYear = portfolio.summary.yearlyInterestSummaries[0]?.year;
    if (paidYear && availableYears.includes(paidYear)) return paidYear;
    return availableYears[0] ?? new Date().getFullYear();
  }, [availableYears, portfolio.summary.yearlyInterestSummaries]);

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [includeProjected, setIncludeProjected] = useState<boolean>(false);

  const effectiveYear = availableYears.includes(selectedYear)
    ? selectedYear
    : availableYears[0] ?? defaultYear;

  const report = useMemo(
    () =>
      buildAnnualLoanReport({
        state,
        year: effectiveYear,
        includeProjected,
        portfolio,
        benefitEvaluation,
        todayIso,
      }),
    [state, effectiveYear, includeProjected, portfolio, benefitEvaluation, todayIso]
  );

  const taxProgressPercent = Math.min(
    100,
    Math.round((report.taxDeductibleInterest / report.taxCapThb) * 100)
  );
  const principalRatio =
    report.totalLoanPaid > 0
      ? (report.totalPrincipalPaid / report.totalLoanPaid) * 100
      : 0;

  const handlePrint = () => {
    window.print();
  };

  const handleExportCsv = () => {
    const csv = exportAnnualReportToCsv(report);
    triggerTextDownload(
      csv,
      `condoloan-annual-report-${report.year}-${includeProjected ? 'full' : 'actual'}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-5">
      {/* Screen-only Controls Toolbar */}
      <section className="surface-card-warm print:hidden rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
              <CalendarRange className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                รายงานสรุปสินเชื่อคอนโดประจำปี (Annual Loan Report)
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                สรุปยอดผ่อน เงินต้นที่ลดลง ดอกเบี้ยลดหย่อนภาษี สวัสดิการ ธ.ก.ส. และค่าใช้จ่ายคอนโด — พร้อมสั่งพิมพ์หรือบันทึก PDF ได้ทันที
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              id="annual-report-year-select"
              aria-label="เลือกปีรายงาน"
              value={effectiveYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="input-smooth rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  ปี พ.ศ. {y + 543} ({y})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              CSV รายปี
            </button>

            <button
              type="button"
              id="annual-report-print-btn"
              onClick={handlePrint}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
            >
              <Printer className="h-3.5 w-3.5" />
              พิมพ์ / บันทึก PDF
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-xs dark:border-slate-800">
          <label className="inline-flex cursor-pointer items-center gap-2 text-stone-600 dark:text-slate-300">
            <input
              id="annual-report-include-projected"
              type="checkbox"
              checked={includeProjected}
              onChange={(e) => setIncludeProjected(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300 accent-[#3f7660]"
            />
            <span>
              รวมงวดคาดการณ์ที่ยังไม่ถึงกำหนดในปี พ.ศ. {report.beYear} (เพื่อดูภาพรวมเต็มปีล่วงหน้า)
            </span>
          </label>
          <span className="text-[11px] text-stone-400 dark:text-slate-500">
            เคล็ดลับ: กด &ldquo;พิมพ์ / บันทึก PDF&rdquo; แล้วเลือก Save as PDF (ขนาด A4)
          </span>
        </div>
      </section>

      {/* Printable A4 Executive Report Sheet */}
      <div
        id="condoloan-annual-report-sheet"
        className="print-report-sheet surface-card-warm rounded-2xl p-6 sm:p-8 space-y-6"
      >
        {/* Report Header */}
        <header className="flex flex-col gap-3 border-b-2 border-stone-200 pb-4 sm:flex-row sm:items-end sm:justify-between dark:border-slate-700">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3f7660] dark:text-emerald-400">
              <Landmark className="h-3.5 w-3.5" />
              MyHub · CondoLoan Tracker Annual Statement
            </div>
            <h1 className="mt-1 text-xl font-bold text-stone-900 sm:text-2xl dark:text-slate-50">
              รายงานสรุปการผ่อนคอนโด ประจำปี พ.ศ. {report.beYear} ({report.year})
            </h1>
            <p className="mt-0.5 text-xs text-stone-600 dark:text-slate-300">
              โครงการ: <strong>{report.condoName}</strong> · ข้อมูล:{' '}
              {report.includeProjected
                ? `ชำระแล้ว ${report.paidPaymentsCount} รายการ + คาดการณ์ ${report.projectedPaymentsCount} รายการ`
                : `เฉพาะรายการที่ชำระแล้วจริง (${report.paidPaymentsCount} รายการ)`}
            </p>
          </div>

          <div className="text-left sm:text-right text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
            <div>ออกรายงานเมื่อ: {formatThaiDate(report.generatedDateIso)}</div>
            <div>จำนวนบัญชีสินเชื่อ: {report.accountRows.length} บัญชี</div>
            {report.documentsInYearCount > 0 && (
              <div>เอกสาร/ใบเสร็จแนบในปีนี้: {report.documentsInYearCount} ไฟล์</div>
            )}
          </div>
        </header>

        {/* Executive KPI Summary Grid */}
        <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
          <div className="print-avoid-break rounded-xl border border-stone-200/90 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] font-semibold text-stone-500 dark:text-slate-400">
              ยอดผ่อนชำระรวมทั้งปี
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
              ฿{formatThb(report.totalLoanPaid, 2)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>
                ตัดต้น ฿{formatThb(report.totalPrincipalPaid)} ({formatPercent(principalRatio, 1)})
              </div>
              <div>
                ดอกเบี้ย ฿{formatThb(report.totalInterestPaid)} · โปะ +฿
                {formatThb(report.totalExtraPaid)}
              </div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/25">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              เงินต้นลดลงในรอบปี
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
              -฿{formatThb(report.netPrincipalReduced, 2)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>ต้นปี: ฿{formatThb(report.openingPrincipal)}</div>
              <div>ปลายปี: ฿{formatThb(report.closingPrincipal)}</div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/25">
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <span>ดอกเบี้ยลดหย่อนภาษีบ้าน</span>
              <FileCheck2 className="h-3.5 w-3.5" />
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
              ฿{formatThb(report.taxDeductibleInterest, 2)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>ใช้สิทธิ์แล้ว {taxProgressPercent}% จาก ฿100,000</div>
              <div>
                {report.remainingTaxAllowance <= 0
                  ? 'เต็มเพดานลดหย่อนแล้ว'
                  : `เหลือสิทธิ์ ฿${formatThb(report.remainingTaxAllowance)}`}
              </div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-teal-200/80 bg-teal-50/55 p-4 dark:border-teal-900/50 dark:bg-teal-950/25">
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
              <span>สวัสดิการ ธ.ก.ส. & จ่ายเองสุทธิ</span>
              <Building2 className="h-3.5 w-3.5" />
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
              {formatBaht(report.totalHousingBenefit)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>รับสิทธิ์ {report.benefitClaimedMonths} งวด</div>
              <div className="font-semibold text-stone-900 dark:text-slate-100">
                จ่ายเองสุทธิ ฿{formatThb(report.netLoanOutOfPocket)}
              </div>
            </div>
          </div>
        </section>

        {/* Ownership Cost Summary Bar */}
        <section className="print-avoid-break rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/40">
          <div className="grid gap-3 sm:grid-cols-3 tabular-nums">
            <div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                ค่าใช้จ่ายคอนโดอื่นๆ ในปี พ.ศ. {report.beYear}
              </div>
              <div className="mt-0.5 text-base font-bold text-stone-900 dark:text-slate-100">
                ฿{formatThb(report.totalExpenses, 2)} ({report.expensesList.length} รายการ)
              </div>
            </div>
            <div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                ต้นทุนคอนโดรวมทั้งปี (ค่างวด + ค่าใช้จ่ายอื่นๆ)
              </div>
              <div className="mt-0.5 text-base font-bold text-stone-900 dark:text-slate-100">
                ฿{formatThb(report.grossTotalOwnershipCost, 2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-teal-700 dark:text-teal-300">
                เงินสดจ่ายเองสุทธิทั้งปี (หลังหักสวัสดิการ ธ.ก.ส.)
              </div>
              <div className="mt-0.5 text-base font-bold text-teal-800 dark:text-teal-300">
                ฿{formatThb(report.netTotalOwnershipCost, 2)}
              </div>
            </div>
          </div>
        </section>

        {/* Per-Account Breakdown (when >= 1 accounts) */}
        {report.accountRows.length > 1 && (
          <section className="print-avoid-break space-y-2.5">
            <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              สรุปแยกตามบัญชีสินเชื่อ ({report.accountRows.length} บัญชี)
            </h2>
            <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-3 py-2.5">บัญชีสินเชื่อ</th>
                    <th className="px-3 py-2.5 text-center">ลดหย่อนภาษี</th>
                    <th className="px-3 py-2.5 text-right">จำนวนครั้ง</th>
                    <th className="px-3 py-2.5 text-right">รวมจ่าย</th>
                    <th className="px-3 py-2.5 text-right">ตัดเงินต้น</th>
                    <th className="px-3 py-2.5 text-right">ดอกเบี้ย</th>
                    <th className="px-3 py-2.5 text-right">คงเหลือปลายปี</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {report.accountRows.map((acc) => (
                    <tr key={acc.accountId}>
                      <td className="px-3 py-2.5 font-semibold text-stone-900 dark:text-slate-100">
                        {acc.accountName}{' '}
                        <span className="text-[10px] font-normal text-stone-500">
                          ({LOAN_ACCOUNT_META[acc.category].shortLabel})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {acc.taxDeductible ? 'ใช้สิทธิ์ได้' : 'ไม่นับ'}
                      </td>
                      <td className="px-3 py-2.5 text-right">{acc.paymentsCount}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        ฿{formatThb(acc.totalPaid, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(acc.principalPaid, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-400">
                        ฿{formatThb(acc.interestPaid, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold">
                        ฿{formatThb(acc.endingPrincipal, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Monthly Ledger Table (Jan–Dec) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900 dark:text-slate-100">
              <FileText className="h-4 w-4 text-[#3f7660] dark:text-emerald-400" />
              ตารางสรุปการชำระรายเดือน (มกราคม – ธันวาคม พ.ศ. {report.beYear})
            </h2>
          </div>

          <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-3 py-2.5">เดือน</th>
                  <th className="px-3 py-2.5 text-right">ค่างวดปกติ</th>
                  <th className="px-3 py-2.5 text-right">ยอดโปะเพิ่ม</th>
                  <th className="px-3 py-2.5 text-right">รวมจ่าย</th>
                  <th className="px-3 py-2.5 text-right">ตัดเงินต้น</th>
                  <th className="px-3 py-2.5 text-right">ดอกเบี้ย</th>
                  {report.housingBenefitEnabled && (
                    <>
                      <th className="px-3 py-2.5 text-right text-teal-700 dark:text-teal-300">
                        ธ.ก.ส. ช่วย
                      </th>
                      <th className="px-3 py-2.5 text-right">จ่ายเองสุทธิ</th>
                    </>
                  )}
                  <th className="px-3 py-2.5 text-right">คงเหลือปลายเดือน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                {report.monthlyRows.map((m) => {
                  const hasData = m.paidCount > 0 || m.projectedCount > 0;
                  return (
                    <tr
                      key={m.yearMonth}
                      className={hasData ? '' : 'text-stone-400 dark:text-slate-600'}
                    >
                      <td className="px-3 py-2 font-medium text-stone-800 dark:text-slate-200">
                        {m.monthLabel}
                        {m.projectedCount > 0 && m.paidCount === 0 && (
                          <span className="ml-1.5 text-[10px] text-stone-400">(คาดการณ์)</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {hasData ? `฿${formatThb(m.scheduledPaid, 2)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#3f7660] dark:text-emerald-400">
                        {m.extraPaid > 0 ? `+฿${formatThb(m.extraPaid, 2)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                        {hasData ? `฿${formatThb(m.totalPaid, 2)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#3f7660] dark:text-emerald-400">
                        {hasData ? `฿${formatThb(m.principalPaid, 2)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-700 dark:text-amber-400">
                        {hasData ? `฿${formatThb(m.interestPaid, 2)}` : '-'}
                      </td>
                      {report.housingBenefitEnabled && (
                        <>
                          <td className="px-3 py-2 text-right text-teal-700 dark:text-teal-300">
                            {m.benefitAmount > 0 ? `฿${formatThb(m.benefitAmount, 2)}` : '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                            {hasData ? `฿${formatThb(m.netOutOfPocket, 2)}` : '-'}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                        {m.endingPrincipal !== null ? `฿${formatThb(m.endingPrincipal, 2)}` : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-stone-200 bg-stone-50 font-bold text-stone-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-50">
                  <td className="px-3 py-2.5">รวมปี พ.ศ. {report.beYear}</td>
                  <td className="px-3 py-2.5 text-right">
                    ฿{formatThb(Math.max(0, report.totalLoanPaid - report.totalExtraPaid), 2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                    {report.totalExtraPaid > 0 ? `+฿${formatThb(report.totalExtraPaid, 2)}` : '-'}
                  </td>
                  <td className="px-3 py-2.5 text-right">฿{formatThb(report.totalLoanPaid, 2)}</td>
                  <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(report.totalPrincipalPaid, 2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-400">
                    ฿{formatThb(report.totalInterestPaid, 2)}
                  </td>
                  {report.housingBenefitEnabled && (
                    <>
                      <td className="px-3 py-2.5 text-right text-teal-700 dark:text-teal-300">
                        ฿{formatThb(report.totalHousingBenefit, 2)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        ฿{formatThb(report.netLoanOutOfPocket, 2)}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-2.5 text-right">
                    ฿{formatThb(report.closingPrincipal, 2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Condo Expenses List in Year */}
        {report.expensesList.length > 0 && (
          <section className="print-avoid-break space-y-2.5">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900 dark:text-slate-100">
              <Receipt className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              ค่าใช้จ่ายคอนโดอื่นๆ ในปี พ.ศ. {report.beYear} ({report.expensesList.length} รายการ)
            </h2>
            <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-3 py-2">วันที่</th>
                    <th className="px-3 py-2">หมวดหมู่</th>
                    <th className="px-3 py-2">รายการ</th>
                    <th className="px-3 py-2 text-right">จำนวนเงิน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {report.expensesList.map((exp) => (
                    <tr key={exp.id}>
                      <td className="px-3 py-2 whitespace-nowrap text-stone-600 dark:text-slate-300">
                        {formatThaiDate(exp.date)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {EXPENSE_CATEGORY_META[exp.category].shortLabel}
                      </td>
                      <td className="px-3 py-2 text-stone-900 dark:text-slate-100">
                        {exp.title}
                        {exp.note && (
                          <span className="ml-1 text-[11px] text-stone-500">· {exp.note}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        ฿{formatThb(exp.amount, 2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Loan Cycle Events in Year (Refinance / Retention) */}
        {report.loanEventsInYear.length > 0 && (
          <section className="print-avoid-break space-y-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-900 dark:text-slate-100">
              <RefreshCw className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              ประวัติการปรับสัญญา Retention / Refinance ในปีนี้
            </h2>
            <ul className="space-y-1.5 text-xs text-stone-700 dark:text-slate-300">
              {report.loanEventsInYear.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-lg border border-stone-200/80 px-3 py-2 dark:border-slate-800"
                >
                  <strong>{ev.actionType === 'refinance' ? 'Refinance' : 'Retention'}</strong> ·{' '}
                  {ev.accountName}
                  {ev.bankName ? ` (${ev.bankName})` : ''} · เริ่มงวดที่ {ev.effectiveFromMonth} (
                  {formatThaiDate(ev.effectiveDate)}) · โปร {formatPercent(ev.promoRate)} นาน{' '}
                  {ev.promoMonths} งวด
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Print Footer */}
        <footer className="border-t border-stone-200 pt-3 text-[10px] text-stone-400 dark:border-slate-800 dark:text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            จัดทำโดย CondoLoan Tracker (MyHub) · ใช้ประกอบการวางแผนการเงินส่วนบุคคลและตรวจสอบลดหย่อนภาษี
          </span>
          <span>อ้างอิงข้อมูล ณ วันที่ {formatThaiDate(report.generatedDateIso)}</span>
        </footer>
      </div>
    </div>
  );
}
