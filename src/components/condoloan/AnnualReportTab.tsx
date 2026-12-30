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
import { useLanguage } from '@/components/LanguageProvider';
import { formatDisplayYearLabel, formatThaiDate } from '@/lib/condoloan/dates';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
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
  formatBaht,
  formatPercent,
  formatThb,
  getExpenseCategoryMeta,
  getLoanAccountMeta,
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
  const { locale, tr } = useLanguage();
  const loanMeta = useMemo(() => getLoanAccountMeta(locale), [locale]);
  const expenseMeta = useMemo(() => getExpenseCategoryMeta(locale), [locale]);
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
        locale,
      }),
    [state, effectiveYear, includeProjected, portfolio, benefitEvaluation, todayIso, locale]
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
    const csv = exportAnnualReportToCsv(report, locale);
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
                {tr('รายงานสรุปสินเชื่อคอนโดประจำปี (Annual Loan Report)', 'Annual Condo Loan Report', '公寓房贷年度汇总报告')}
              </h2>
              <p className="text-xs text-stone-500 dark:text-slate-400">
                {tr('สรุปยอดผ่อน เงินต้นที่ลดลง ดอกเบี้ยลดหย่อนภาษี สวัสดิการ ธ.ก.ส. และค่าใช้จ่ายคอนโด — พร้อมสั่งพิมพ์หรือบันทึก PDF ได้ทันที', 'Payments, principal paid down, tax-deductible interest, BAAC benefit, and condo expenses — ready to print or save as PDF.', '汇总还款额、本金减少额、可抵税利息、BAAC 补贴与公寓费用——支持直接打印或导出 PDF。')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              id="annual-report-year-select"
              aria-label={tr('เลือกปีรายงาน', 'Select report year', '选择报告年份')}
              value={effectiveYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="input-smooth rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {tr(`ปี ${formatDisplayYearLabel(y, 'th')} (${y})`, String(y), `${y}年`)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              {tr('CSV รายปี', 'Annual CSV', '导出年度 CSV')}
            </button>

            <button
              type="button"
              id="annual-report-print-btn"
              onClick={handlePrint}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
            >
              <Printer className="h-3.5 w-3.5" />
              {tr('พิมพ์ / บันทึก PDF', 'Print / Save PDF', '打印 / 保存 PDF')}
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
              {tr(`รวมงวดคาดการณ์ที่ยังไม่ถึงกำหนดในปี พ.ศ. ${report.beYear} (เพื่อดูภาพรวมเต็มปีล่วงหน้า)`, `Include remaining projected installments in ${report.year} (full-year outlook)`, `包含 ${report.year} 年尚未到期的预计期数（全年展望）`)}
            </span>
          </label>
          <span className="text-[11px] text-stone-400 dark:text-slate-500">
            {tr('เคล็ดลับ: กด "พิมพ์ / บันทึก PDF" แล้วเลือก Save as PDF (ขนาด A4)', 'Tip: Click "Print / Save PDF" and select Save as PDF (A4)', '提示：点击“打印 / 保存 PDF”，然后选择保存为 PDF（A4）')}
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
              {tr(`รายงานสรุปการผ่อนคอนโด ประจำปี พ.ศ. ${report.beYear} (${report.year})`, `Annual Condo Loan Statement — ${report.year}`, `${report.year}年 公寓房贷年度对账单`)}
            </h1>
            <p className="mt-0.5 text-xs text-stone-600 dark:text-slate-300">
              {tr('โครงการ:', 'Property:', '项目：')}{' '}
              <strong>{localizeKnownDefaultLabel(report.condoName, locale)}</strong> · {tr('ข้อมูล:', 'Data:', '数据：')}{' '}
              {report.includeProjected
                ? tr(
                    `ชำระแล้ว ${report.paidPaymentsCount} รายการ + คาดการณ์ ${report.projectedPaymentsCount} รายการ`,
                    `${report.paidPaymentsCount} paid + ${report.projectedPaymentsCount} projected`,
                    `已付 ${report.paidPaymentsCount} 笔 + 预计 ${report.projectedPaymentsCount} 笔`
                  )
                : tr(
                    `เฉพาะรายการที่ชำระแล้วจริง (${report.paidPaymentsCount} รายการ)`,
                    `Actual paid only (${report.paidPaymentsCount})`,
                    `仅实际已付（${report.paidPaymentsCount} 笔）`
                  )}
            </p>
          </div>

          <div className="text-left sm:text-right text-[11px] tabular-nums text-stone-500 dark:text-slate-400">
            <div>{tr('ออกรายงานเมื่อ:', 'Generated:', '生成日期：')} {formatThaiDate(report.generatedDateIso, locale)}</div>
            <div>{tr(`จำนวนบัญชีสินเชื่อ: ${report.accountRows.length} บัญชี`, `Loan accounts: ${report.accountRows.length}`, `贷款账户数：${report.accountRows.length}`)}</div>
            {report.documentsInYearCount > 0 && (
              <div>{tr(`เอกสาร/ใบเสร็จแนบในปีนี้: ${report.documentsInYearCount} ไฟล์`, `Documents attached this year: ${report.documentsInYearCount}`, `本年附件文档：${report.documentsInYearCount} 个`)}</div>
            )}
          </div>
        </header>

        {/* Executive KPI Summary Grid */}
        <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
          <div className="print-avoid-break rounded-xl border border-stone-200/90 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="text-[11px] font-semibold text-stone-500 dark:text-slate-400">
              {tr('ยอดผ่อนชำระรวมทั้งปี', 'Total Annual Loan Payments', '全年还款总额')}
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
              ฿{formatThb(report.totalLoanPaid, 2, locale)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>
                {tr('ตัดต้น', 'Principal', '本金')} ฿{formatThb(report.totalPrincipalPaid, 0, locale)} ({formatPercent(principalRatio, 1)})
              </div>
              <div>
                {tr('ดอกเบี้ย', 'Interest', '利息')} ฿{formatThb(report.totalInterestPaid, 0, locale)} · {tr('โปะ', 'Extra', '提前还')} +฿
                {formatThb(report.totalExtraPaid, 0, locale)}
              </div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/25">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              {tr('เงินต้นลดลงในรอบปี', 'Principal Reduced (Year)', '本年减少本金')}
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
              -฿{formatThb(report.netPrincipalReduced, 2, locale)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>{tr('ต้นปี:', 'Opening:', '年初：')} ฿{formatThb(report.openingPrincipal, 0, locale)}</div>
              <div>{tr('ปลายปี:', 'Closing:', '年末：')} ฿{formatThb(report.closingPrincipal, 0, locale)}</div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/25">
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <span>{tr('ดอกเบี้ยลดหย่อนภาษีบ้าน', 'Tax-Deductible Interest', '可抵税房贷利息')}</span>
              <FileCheck2 className="h-3.5 w-3.5" />
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-50">
              ฿{formatThb(report.taxDeductibleInterest, 2, locale)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>{tr(`ใช้สิทธิ์แล้ว ${taxProgressPercent}% จาก ฿100,000`, `${taxProgressPercent}% of ฿100,000 cap used`, `已使用 ฿100,000 上限的 ${taxProgressPercent}%`)}</div>
              <div>
                {report.remainingTaxAllowance <= 0
                  ? tr('เต็มเพดานลดหย่อนแล้ว', 'Annual cap reached', '已达年度上限')
                  : tr(
                      `เหลือสิทธิ์ ฿${formatThb(report.remainingTaxAllowance, 0, locale)}`,
                      `Remaining ฿${formatThb(report.remainingTaxAllowance, 0, locale)}`,
                      `剩余额度 ฿${formatThb(report.remainingTaxAllowance, 0, locale)}`
                    )}
              </div>
            </div>
          </div>

          <div className="print-avoid-break rounded-xl border border-teal-200/80 bg-teal-50/55 p-4 dark:border-teal-900/50 dark:bg-teal-950/25">
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
              <span>{tr('สวัสดิการ ธ.ก.ส. & จ่ายเองสุทธิ', 'BAAC Benefit & Net Cost', 'BAAC 补贴与自付')}</span>
              <Building2 className="h-3.5 w-3.5" />
            </div>
            <div className="mt-1.5 text-xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
              {formatBaht(report.totalHousingBenefit, 0, locale)}
            </div>
            <div className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
              <div>{tr(`รับสิทธิ์ ${report.benefitClaimedMonths} งวด`, `${report.benefitClaimedMonths} mos claimed`, `已领取 ${report.benefitClaimedMonths} 期`)}</div>
              <div className="font-semibold text-stone-900 dark:text-slate-100">
                {tr('จ่ายเองสุทธิ', 'Net out-of-pocket', '实际自付')} ฿{formatThb(report.netLoanOutOfPocket, 0, locale)}
              </div>
            </div>
          </div>
        </section>

        {/* Ownership Cost Summary Bar */}
        <section className="print-avoid-break rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/40">
          <div className="grid gap-3 sm:grid-cols-3 tabular-nums">
            <div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                {tr(`ค่าใช้จ่ายคอนโดอื่นๆ ในปี พ.ศ. ${report.beYear}`, `Other Condo Expenses (${report.year})`, `${report.year}年 其他公寓费用`)}
              </div>
              <div className="mt-0.5 text-base font-bold text-stone-900 dark:text-slate-100">
                ฿{formatThb(report.totalExpenses, 2, locale)} ({tr(`${report.expensesList.length} รายการ`, `${report.expensesList.length} items`, `${report.expensesList.length} 笔`)})
              </div>
            </div>
            <div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400">
                {tr('ต้นทุนคอนโดรวมทั้งปี (ค่างวด + ค่าใช้จ่ายอื่นๆ)', 'Gross Ownership Cost (Loan + Expenses)', '年度总持有成本（还款+费用）')}
              </div>
              <div className="mt-0.5 text-base font-bold text-stone-900 dark:text-slate-100">
                ฿{formatThb(report.grossTotalOwnershipCost, 2, locale)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-teal-700 dark:text-teal-300">
                {tr('เงินสดจ่ายเองสุทธิทั้งปี (หลังหักสวัสดิการ ธ.ก.ส.)', 'Net Cash Outflow (After BAAC Benefit)', '扣除 BAAC 补贴后实际现金支出')}
              </div>
              <div className="mt-0.5 text-base font-bold text-teal-800 dark:text-teal-300">
                ฿{formatThb(report.netTotalOwnershipCost, 2, locale)}
              </div>
            </div>
          </div>
        </section>

        {/* Per-Account Breakdown (when >= 1 accounts) */}
        {report.accountRows.length > 1 && (
          <section className="print-avoid-break space-y-2.5">
            <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              {tr(`สรุปแยกตามบัญชีสินเชื่อ (${report.accountRows.length} บัญชี)`, `Breakdown by Loan Account (${report.accountRows.length})`, `按贷款账户汇总（${report.accountRows.length} 个）`)}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-3 py-2.5">{tr('บัญชีสินเชื่อ', 'Loan Account', '贷款账户')}</th>
                    <th className="px-3 py-2.5 text-center">{tr('ลดหย่อนภาษี', 'Tax Deductible', '可抵税')}</th>
                    <th className="px-3 py-2.5 text-right">{tr('จำนวนครั้ง', 'Payments', '还款次数')}</th>
                    <th className="px-3 py-2.5 text-right">{tr('รวมจ่าย', 'Total Paid', '还款总额')}</th>
                    <th className="px-3 py-2.5 text-right">{tr('ตัดเงินต้น', 'Principal', '本金')}</th>
                    <th className="px-3 py-2.5 text-right">{tr('ดอกเบี้ย', 'Interest', '利息')}</th>
                    <th className="px-3 py-2.5 text-right">{tr('คงเหลือปลายปี', 'Year-End Balance', '年末余额')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {report.accountRows.map((acc) => (
                    <tr key={acc.accountId}>
                      <td className="px-3 py-2.5 font-semibold text-stone-900 dark:text-slate-100">
                        {localizeKnownDefaultLabel(acc.accountName, locale)}{' '}
                        <span className="text-[10px] font-normal text-stone-500">
                          ({loanMeta[acc.category].shortLabel})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {acc.taxDeductible ? tr('ใช้สิทธิ์ได้', 'Yes', '是') : tr('ไม่นับ', 'No', '否')}
                      </td>
                      <td className="px-3 py-2.5 text-right">{acc.paymentsCount}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        ฿{formatThb(acc.totalPaid, 2, locale)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                        ฿{formatThb(acc.principalPaid, 2, locale)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-400">
                        ฿{formatThb(acc.interestPaid, 2, locale)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold">
                        ฿{formatThb(acc.endingPrincipal, 2, locale)}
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
              {tr(`ตารางสรุปการชำระรายเดือน (มกราคม – ธันวาคม พ.ศ. ${report.beYear})`, `Monthly Payment Summary (Jan – Dec ${report.year})`, `月度还款汇总表（${report.year}年 1月–12月）`)}
            </h2>
          </div>

          <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-3 py-2.5">{tr('เดือน', 'Month', '月份')}</th>
                  <th className="px-3 py-2.5 text-right">{tr('ค่างวดปกติ', 'Scheduled', '常规月供')}</th>
                  <th className="px-3 py-2.5 text-right">{tr('ยอดโปะเพิ่ม', 'Extra', '提前还款')}</th>
                  <th className="px-3 py-2.5 text-right">{tr('รวมจ่าย', 'Total Paid', '还款总额')}</th>
                  <th className="px-3 py-2.5 text-right">{tr('ตัดเงินต้น', 'Principal', '本金')}</th>
                  <th className="px-3 py-2.5 text-right">{tr('ดอกเบี้ย', 'Interest', '利息')}</th>
                  {report.housingBenefitEnabled && (
                    <>
                      <th className="px-3 py-2.5 text-right text-teal-700 dark:text-teal-300">
                        {tr('ธ.ก.ส. ช่วย', 'BAAC Benefit', 'BAAC 补贴')}
                      </th>
                      <th className="px-3 py-2.5 text-right">{tr('จ่ายเองสุทธิ', 'Net Paid', '实际自付')}</th>
                    </>
                  )}
                  <th className="px-3 py-2.5 text-right">{tr('คงเหลือปลายเดือน', 'Month-End Balance', '月末余额')}</th>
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
                          <span className="ml-1.5 text-[10px] text-stone-400">({tr('คาดการณ์', 'Projected', '预计')})</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {hasData ? `฿${formatThb(m.scheduledPaid, 2, locale)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#3f7660] dark:text-emerald-400">
                        {m.extraPaid > 0 ? `+฿${formatThb(m.extraPaid, 2, locale)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                        {hasData ? `฿${formatThb(m.totalPaid, 2, locale)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-[#3f7660] dark:text-emerald-400">
                        {hasData ? `฿${formatThb(m.principalPaid, 2, locale)}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-700 dark:text-amber-400">
                        {hasData ? `฿${formatThb(m.interestPaid, 2, locale)}` : '-'}
                      </td>
                      {report.housingBenefitEnabled && (
                        <>
                          <td className="px-3 py-2 text-right text-teal-700 dark:text-teal-300">
                            {m.benefitAmount > 0 ? `฿${formatThb(m.benefitAmount, 2, locale)}` : '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                            {hasData ? `฿${formatThb(m.netOutOfPocket, 2, locale)}` : '-'}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-2 text-right font-semibold text-stone-900 dark:text-slate-100">
                        {m.endingPrincipal !== null ? `฿${formatThb(m.endingPrincipal, 2, locale)}` : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-stone-200 bg-stone-50 font-bold text-stone-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-50">
                  <td className="px-3 py-2.5">{tr(`รวมปี พ.ศ. ${report.beYear}`, `Total ${report.year}`, `${report.year}年 合计`)}</td>
                  <td className="px-3 py-2.5 text-right">
                    ฿{formatThb(Math.max(0, report.totalLoanPaid - report.totalExtraPaid), 2, locale)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                    {report.totalExtraPaid > 0 ? `+฿${formatThb(report.totalExtraPaid, 2, locale)}` : '-'}
                  </td>
                  <td className="px-3 py-2.5 text-right">฿{formatThb(report.totalLoanPaid, 2, locale)}</td>
                  <td className="px-3 py-2.5 text-right text-[#3f7660] dark:text-emerald-400">
                    ฿{formatThb(report.totalPrincipalPaid, 2, locale)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-400">
                    ฿{formatThb(report.totalInterestPaid, 2, locale)}
                  </td>
                  {report.housingBenefitEnabled && (
                    <>
                      <td className="px-3 py-2.5 text-right text-teal-700 dark:text-teal-300">
                        ฿{formatThb(report.totalHousingBenefit, 2, locale)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        ฿{formatThb(report.netLoanOutOfPocket, 2, locale)}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-2.5 text-right">
                    ฿{formatThb(report.closingPrincipal, 2, locale)}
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
              {tr(`ค่าใช้จ่ายคอนโดอื่นๆ ในปี พ.ศ. ${report.beYear} (${report.expensesList.length} รายการ)`, `Other Condo Expenses in ${report.year} (${report.expensesList.length} items)`, `${report.year}年 其他公寓费用（${report.expensesList.length} 笔）`)}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/90 text-[11px] font-semibold text-stone-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-3 py-2">{tr('วันที่', 'Date', '日期')}</th>
                    <th className="px-3 py-2">{tr('หมวดหมู่', 'Category', '分类')}</th>
                    <th className="px-3 py-2">{tr('รายการ', 'Item', '项目')}</th>
                    <th className="px-3 py-2 text-right">{tr('จำนวนเงิน', 'Amount', '金额')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                  {report.expensesList.map((exp) => (
                    <tr key={exp.id}>
                      <td className="px-3 py-2 whitespace-nowrap text-stone-600 dark:text-slate-300">
                        {formatThaiDate(exp.date, locale)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {expenseMeta[exp.category].shortLabel}
                      </td>
                      <td className="px-3 py-2 text-stone-900 dark:text-slate-100">
                        {exp.title}
                        {exp.note && (
                          <span className="ml-1 text-[11px] text-stone-500">· {exp.note}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        ฿{formatThb(exp.amount, 2, locale)}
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
              {tr('ประวัติการปรับสัญญา Retention / Refinance ในปีนี้', 'Retention / Refinance Events This Year', '本年 Retention / 转贷记录')}
            </h2>
            <ul className="space-y-1.5 text-xs text-stone-700 dark:text-slate-300">
              {report.loanEventsInYear.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-lg border border-stone-200/80 px-3 py-2 dark:border-slate-800"
                >
                  <strong>{ev.actionType === 'refinance' ? 'Refinance' : 'Retention'}</strong> ·{' '}
                  {localizeKnownDefaultLabel(ev.accountName, locale)}
                  {ev.bankName ? ` (${ev.bankName})` : ''} ·{' '}
                  {tr(
                    `เริ่มงวดที่ ${ev.effectiveFromMonth}`,
                    `from #${ev.effectiveFromMonth}`,
                    `自第 ${ev.effectiveFromMonth} 期起`
                  )}{' '}
                  ({formatThaiDate(ev.effectiveDate, locale)}) ·{' '}
                  {tr(
                    `โปร ${formatPercent(ev.promoRate)} นาน ${ev.promoMonths} งวด`,
                    `Promo ${formatPercent(ev.promoRate)} for ${ev.promoMonths} mos`,
                    `优惠利率 ${formatPercent(ev.promoRate)}，共 ${ev.promoMonths} 期`
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Print Footer */}
        <footer className="border-t border-stone-200 pt-3 text-[10px] text-stone-400 dark:border-slate-800 dark:text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            {tr('จัดทำโดย CondoLoan Tracker (MyHub) · ใช้ประกอบการวางแผนการเงินส่วนบุคคลและตรวจสอบลดหย่อนภาษี', 'Generated by CondoLoan Tracker (MyHub) · For personal financial planning and tax deduction tracking.', '由 CondoLoan Tracker (MyHub) 生成 · 仅供个人财务规划及抵税核对参考。')}
          </span>
          <span>{tr('อ้างอิงข้อมูล ณ วันที่', 'As of', '数据截至')} {formatThaiDate(report.generatedDateIso, locale)}</span>
        </footer>
      </div>
    </div>
  );
}
