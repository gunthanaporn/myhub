'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  Download,
  FileJson,
  FileSpreadsheet,
  Landmark,
  Paintbrush,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatMilestoneLabel,
  formatThaiDate,
  getFirstDueDate,
  isValidIsoDate,
} from '@/lib/condoloan/dates';
import {
  calculateSuggestedMonthlyPayment,
  MAIN_LOAN_ACCOUNT_ID,
} from '@/lib/condoloan/engine';
import { useLanguage } from '@/components/LanguageProvider';
import { getRatePresets, getSubLoanRatePresets } from '@/lib/condoloan/mock-data';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
import {
  MAX_LOAN_AMOUNT,
  MAX_SCHEDULED_PAYMENT,
  MAX_SUB_LOANS,
  MIN_LOAN_AMOUNT,
  MIN_SCHEDULED_PAYMENT,
  MIN_SUB_LOAN_AMOUNT,
  MIN_SUB_LOAN_PAYMENT,
  validateRateSchedule,
} from '@/lib/condoloan/storage';
import type {
  DayCountBasis,
  InterestRateTier,
  LoanAccountCategory,
  LoanConfig,
  SubLoanAccount,
  SubLoanCategory,
} from '@/lib/condoloan/types';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Reveal } from '@/components/ui/MotionPrimitives';
import { formatThb, getLoanAccountMeta } from './formatters';

interface LoanSetupTabProps {
  config: LoanConfig;
  subLoans: SubLoanAccount[];
  editingAccountId: string;
  onSelectEditingAccount: (accountId: string) => void;
  onAddSubLoan: (category: SubLoanCategory) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaveConfig: (nextConfig: LoanConfig) => void;
  onSaveSubLoan: (updated: SubLoanAccount) => void;
  onDeleteSubLoan: (subLoanId: string) => void;
  onExportScheduleCsv: () => void;
  onExportExpensesCsv: () => void;
  onDownloadJsonBackup: () => void;
  onRestoreJsonBackup: (jsonText: string) => { ok: boolean; message: string };
  onResetMockData: () => void;
}

interface TierDraft {
  id: string;
  label: string;
  fromMonth: string;
  toMonth: string;
  annualRate: string;
  scheduledPayment: string;
}

function toTierDrafts(tiers: InterestRateTier[]): TierDraft[] {
  return tiers.map((t) => ({
    id: t.id,
    label: t.label,
    fromMonth: String(t.fromMonth),
    toMonth: t.toMonth === null ? '' : String(t.toMonth),
    annualRate: String(t.annualRate),
    scheduledPayment:
      t.scheduledPayment !== undefined && t.scheduledPayment !== null
        ? String(t.scheduledPayment)
        : '',
  }));
}

function AccountIcon({
  category,
  className = 'h-4 w-4',
}: {
  category: LoanAccountCategory;
  className?: string;
}) {
  if (category === 'decoration') return <Paintbrush className={className} />;
  if (category === 'insurance') return <ShieldCheck className={className} />;
  return <Landmark className={className} />;
}

export function LoanSetupTab({
  config,
  subLoans,
  editingAccountId,
  onSelectEditingAccount,
  onAddSubLoan,
  onDirtyChange,
  onSaveConfig,
  onSaveSubLoan,
  onDeleteSubLoan,
  onExportScheduleCsv,
  onExportExpensesCsv,
  onDownloadJsonBackup,
  onRestoreJsonBackup,
  onResetMockData,
}: LoanSetupTabProps) {
  const { locale, tr } = useLanguage();
  const accountMetaMap = getLoanAccountMeta(locale);
  const [formDirty, setFormDirty] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pendingLeaveConfirm, setPendingLeaveConfirm] = useState<{
    title: string;
    description: string;
    onProceed: () => void;
  } | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSubLoan = useMemo(
    () => subLoans.find((s) => s.id === editingAccountId) ?? null,
    [subLoans, editingAccountId]
  );
  const effectiveEditingId = activeSubLoan ? activeSubLoan.id : MAIN_LOAN_ACCOUNT_ID;

  const handleDirtyForward = (dirty: boolean) => {
    setFormDirty(dirty);
    onDirtyChange?.(dirty);
  };

  const handleSwitchAccount = (nextId: string) => {
    if (nextId === effectiveEditingId) return;
    if (formDirty) {
      setPendingLeaveConfirm({
        title: tr('ยังไม่ได้บันทึกการแก้ไขบัญชีนี้', 'Unsaved Account Changes', '当前账户更改尚未保存'),
        description: tr(
          'คุณมีการแก้ไขในบัญชีนี้ที่ยังไม่ได้บันทึก ต้องการสลับบัญชีโดยไม่บันทึกใช่ไหม?',
          'You have unsaved changes on this account. Switch accounts without saving?',
          '当前账户有未保存的更改，确定要切换账户而不保存吗？'
        ),
        onProceed: () => {
          handleDirtyForward(false);
          onSelectEditingAccount(nextId);
        },
      });
      return;
    }
    onSelectEditingAccount(nextId);
  };

  const handleAddSubLoanSafe = (category: SubLoanCategory) => {
    if (formDirty) {
      setPendingLeaveConfirm({
        title: tr('ยังไม่ได้บันทึกการแก้ไขก่อนหน้า', 'Unsaved Previous Changes', '先前更改尚未保存'),
        description: tr(
          'คุณมีการแก้ไขที่ยังไม่ได้บันทึก ต้องการเพิ่มบัญชีใหม่โดยไม่บันทึกการแก้ไขก่อนหน้าใช่ไหม?',
          'You have unsaved changes. Add a new account without saving your previous edits?',
          '您有未保存的更改，确定要不保存并直接添加新账户吗？'
        ),
        onProceed: () => {
          handleDirtyForward(false);
          onAddSubLoan(category);
        },
      });
      return;
    }
    onAddSubLoan(category);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = onRestoreJsonBackup(text);
      setBackupNotice({
        type: result.ok ? 'ok' : 'error',
        text: result.message,
      });
    } catch {
      setBackupNotice({
        type: 'error',
        text: tr('ไม่สามารถอ่านไฟล์ JSON ที่เลือกได้', 'Unable to read the selected JSON file.', '无法读取所选 JSON 文件。'),
      });
    } finally {
      e.target.value = '';
    }
  };

  const canAddMoreSubLoans = subLoans.length < MAX_SUB_LOANS;

  return (
    <div className="space-y-6">
      {/* Multi-Account Loan Manager */}
      <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
              {tr(`จัดการบัญชีเงินกู้คอนโด (${1 + subLoans.length} บัญชี)`, `Manage Condo Loan Accounts (${1 + subLoans.length})`, `管理公寓贷款账户（${1 + subLoans.length} 个）`)}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
              {tr('แยกบัญชีเงินกู้หลัก เงินกู้ตกแต่งเพิ่มเติม และเงินกู้ซื้อประกัน (MRTA) เพื่อตั้งวงเงิน ดอกเบี้ย และค่างวดแยกตามสัญญาจริงของธนาคาร', 'Separate your main loan, decoration loan, and MRTA insurance loan to match each bank contract.', '分开管理主房贷、装修贷款和 MRTA 保险贷款，独立设置额度、利率与月供。')}
            </p>
          </div>
          {canAddMoreSubLoans && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="setup-add-decoration-btn"
                onClick={() => handleAddSubLoanSafe('decoration')}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/85 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <Paintbrush className="h-3.5 w-3.5" />
                {tr('+ เพิ่มเงินกู้ตกแต่งเพิ่ม', '+ Decoration Loan', '+ 添加装修贷款')}
              </button>
              <button
                type="button"
                id="setup-add-insurance-btn"
                onClick={() => handleAddSubLoanSafe('insurance')}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50/85 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100/80 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {tr('+ เพิ่มเงินกู้ซื้อประกัน (MRTA)', '+ MRTA Insurance Loan', '+ 添加 MRTA 保险贷')}
              </button>
            </div>
          )}
        </div>

        {/* Account Cards Selector */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* Main Account Card */}
          <button
            type="button"
            onClick={() => handleSwitchAccount(MAIN_LOAN_ACCOUNT_ID)}
            className={`btn-interactive text-left rounded-xl border p-3.5 transition-all ${
              effectiveEditingId === MAIN_LOAN_ACCOUNT_ID
                ? 'border-[#3f7660] bg-emerald-50/50 ring-2 ring-[#3f7660]/25 dark:border-emerald-600 dark:bg-emerald-950/25 dark:ring-emerald-500/25'
                : 'border-stone-200/80 bg-stone-50/50 hover:bg-white dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-900 dark:text-slate-100">
                <AccountIcon category="main" className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                {tr('สินเชื่อคอนโดหลัก', 'Main Condo Loan', '主房贷账户')}
              </span>
              <span className="rounded-full bg-emerald-100/90 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                {tr('บัญชีหลัก', 'Primary', '主账户')}
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between text-xs tabular-nums text-stone-600 dark:text-slate-300">
              <span className="font-semibold text-stone-900 dark:text-slate-100">
                ฿{formatThb(config.initialLoanAmount)}
              </span>
              <span>฿{formatThb(config.scheduledPayment, 0, locale)}{tr('/ด.', '/mo', '/月')}</span>
            </div>
          </button>

          {/* Sub-loan Account Cards */}
          {subLoans.map((sub) => {
            const meta = accountMetaMap[sub.category];
            const isEditing = effectiveEditingId === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => handleSwitchAccount(sub.id)}
                className={`btn-interactive text-left rounded-xl border p-3.5 transition-all ${
                  isEditing
                    ? sub.category === 'decoration'
                      ? 'border-amber-500 bg-amber-50/55 ring-2 ring-amber-500/25 dark:border-amber-600 dark:bg-amber-950/25'
                      : 'border-indigo-500 bg-indigo-50/55 ring-2 ring-indigo-500/25 dark:border-indigo-600 dark:bg-indigo-950/25'
                    : 'border-stone-200/80 bg-stone-50/50 hover:bg-white dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 truncate text-xs font-bold text-stone-900 dark:text-slate-100">
                    <AccountIcon
                      category={sub.category}
                      className={`h-3.5 w-3.5 shrink-0 ${meta.accentTextClass}`}
                    />
                    <span className="truncate">{localizeKnownDefaultLabel(sub.name, locale)}</span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                  >
                    {meta.shortLabel}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between text-xs tabular-nums text-stone-600 dark:text-slate-300">
                  <span className="font-semibold text-stone-900 dark:text-slate-100">
                    ฿{formatThb(sub.config.initialLoanAmount)}
                  </span>
                  <span>฿{formatThb(sub.config.scheduledPayment, 0, locale)}{tr('/ด.', '/mo', '/月')}</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Account Editor Form */}
      <AccountConfigEditor
        key={`${effectiveEditingId}-${activeSubLoan ? activeSubLoan.config.initialLoanAmount : config.initialLoanAmount}-${activeSubLoan ? activeSubLoan.config.rateSchedule.length : config.rateSchedule.length}`}
        mainCondoName={config.condoName}
        subLoan={activeSubLoan}
        config={activeSubLoan ? activeSubLoan.config : config}
        onDirtyChange={handleDirtyForward}
        onSaveMain={onSaveConfig}
        onSaveSubLoan={onSaveSubLoan}
        onDeleteSubLoan={onDeleteSubLoan}
      />

      {/* Data Export, Backup & Restore */}
      <Reveal delay={70}>
        <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
          <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
            {tr('ส่งออกข้อมูล / สำรองและกู้คืน (Export & Backup)', 'Export, Backup & Restore', '导出、备份与恢复')}
          </h2>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
            {tr('ไฟล์ CSV รองรับภาษาไทยเปิดใน Excel ได้ทันที และไฟล์ JSON สำรองข้อมูลครบทุกบัญชี (คอนโดหลัก + ตกแต่งเพิ่ม + ประกัน MRTA + สวัสดิการ ธ.ก.ส.)', 'UTF-8 CSV files open cleanly in Excel, and JSON backups include all accounts and BAAC housing benefit settings.', 'CSV 文件采用 UTF-8 编码可直接用 Excel 打开；JSON 备份涵盖全部账户及 BAAC 购房补贴设置。')}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={onExportScheduleCsv}
              className="btn-interactive hover-lift flex items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/75 px-4 py-3 text-xs font-semibold text-stone-700 hover:border-emerald-300/80 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-4 w-4 text-[#3f7660] dark:text-emerald-400" />
              {tr('ส่งออกตารางผ่อน (CSV)', 'Export Schedule (CSV)', '导出还款计划（CSV）')}
            </button>

            <button
              type="button"
              onClick={onExportExpensesCsv}
              className="btn-interactive hover-lift flex items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/75 px-4 py-3 text-xs font-semibold text-stone-700 hover:border-sky-300/80 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-4 w-4 text-sky-700 dark:text-sky-400" />
              {tr('ส่งออกค่าใช้จ่าย (CSV)', 'Export Expenses (CSV)', '导出支出记录（CSV）')}
            </button>

            <button
              type="button"
              onClick={onDownloadJsonBackup}
              className="btn-interactive hover-lift flex items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/75 px-4 py-3 text-xs font-semibold text-stone-700 hover:border-amber-300/80 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileJson className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              {tr('สำรองข้อมูล (JSON)', 'Backup (JSON)', '备份数据（JSON）')}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-interactive hover-lift flex items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/75 px-4 py-3 text-xs font-semibold text-stone-700 hover:border-stone-300 hover:bg-white dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-4 w-4 text-stone-600 dark:text-slate-300" />
              {tr('กู้คืนข้อมูล (JSON)', 'Restore (JSON)', '恢复数据（JSON）')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {backupNotice && (
            <div
              className={`animate-fade-in mt-4 rounded-xl px-4 py-2.5 text-xs font-medium ${
                backupNotice.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
              }`}
            >
              {backupNotice.text}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-slate-800">
            <span className="text-xs text-stone-500 dark:text-slate-400">
              {tr('ต้องการเริ่มทดลองใหม่ด้วยข้อมูลตัวอย่างเริ่มต้น (วงเงิน 2,000,000 บาท)?', 'Start over with default demo data (฿2,000,000 loan)?', '是否重置为默认演示数据（贷款总额 2,000,000 泰铢）？')}
            </span>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {tr('รีเซ็ตเป็นข้อมูลตัวอย่าง', 'Reset Demo Data', '重置为演示数据')}
              </button>
            ) : (
              <div className="animate-fade-in flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetMockData();
                    setConfirmReset(false);
                  }}
                  className="btn-interactive rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  {tr('ยืนยันรีเซ็ตข้อมูล', 'Confirm Reset', '确认重置')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="btn-interactive rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {tr('ยกเลิก', 'Cancel', '取消')}
                </button>
              </div>
            )}
          </div>
        </section>
      </Reveal>

      <ConfirmDialog
        open={Boolean(pendingLeaveConfirm)}
        title={pendingLeaveConfirm?.title ?? ''}
        description={pendingLeaveConfirm?.description}
        confirmLabel={tr('ดำเนินการต่อโดยไม่บันทึก', 'Continue Without Saving', '不保存并继续')}
        cancelLabel={tr('อยู่หน้านี้ต่อ', 'Stay Here', '留在此页')}
        tone="warning"
        onCancel={() => setPendingLeaveConfirm(null)}
        onConfirm={() => {
          const proceed = pendingLeaveConfirm?.onProceed;
          setPendingLeaveConfirm(null);
          proceed?.();
        }}
      />
    </div>
  );
}

interface AccountConfigEditorProps {
  mainCondoName: string;
  subLoan: SubLoanAccount | null;
  config: LoanConfig;
  onDirtyChange: (dirty: boolean) => void;
  onSaveMain: (nextConfig: LoanConfig) => void;
  onSaveSubLoan: (updated: SubLoanAccount) => void;
  onDeleteSubLoan: (subLoanId: string) => void;
}

function AccountConfigEditor({
  mainCondoName,
  subLoan,
  config,
  onDirtyChange,
  onSaveMain,
  onSaveSubLoan,
  onDeleteSubLoan,
}: AccountConfigEditorProps) {
  const { locale, tr } = useLanguage();
  const accountMetaMap = getLoanAccountMeta(locale);
  const isSubLoan = Boolean(subLoan);
  const minAmount = isSubLoan ? MIN_SUB_LOAN_AMOUNT : MIN_LOAN_AMOUNT;
  const minPayment = isSubLoan ? MIN_SUB_LOAN_PAYMENT : MIN_SCHEDULED_PAYMENT;

  const [condoName, setCondoName] = useState(config.condoName);
  const [accountName, setAccountName] = useState(subLoan?.name ?? '');
  const [subCategory, setSubCategory] = useState<SubLoanCategory>(
    subLoan?.category ?? 'decoration'
  );
  const [taxDeductible, setTaxDeductible] = useState(Boolean(subLoan?.taxDeductible));
  const [initialLoanAmount, setInitialLoanAmount] = useState(
    String(config.initialLoanAmount)
  );
  const [startDate, setStartDate] = useState(config.startDate);
  const [firstDueDate, setFirstDueDate] = useState(config.firstDueDate ?? '');
  const [termYears, setTermYears] = useState(
    String(Math.max(1, Math.round(config.termMonths / 12)))
  );
  const [scheduledPayment, setScheduledPayment] = useState(
    String(config.scheduledPayment)
  );
  const [dueDay, setDueDay] = useState(String(config.dueDay));
  const [refinanceMonths, setRefinanceMonths] = useState(
    String(Math.max(1, Math.round(config.refinanceMilestoneMonths || 36)))
  );
  const [dayCountBasis, setDayCountBasis] = useState<DayCountBasis>(
    config.dayCountBasis === 'actual' ? 'actual' : '365'
  );
  const [tierDrafts, setTierDrafts] = useState<TierDraft[]>(() =>
    toTierDrafts(config.rateSchedule)
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmDeleteSub, setConfirmDeleteSub] = useState(false);

  const isDirty = useMemo(() => {
    const initialDrafts = toTierDrafts(config.rateSchedule);
    if (
      (!isSubLoan && condoName !== config.condoName) ||
      (isSubLoan &&
        (accountName !== (subLoan?.name ?? '') ||
          subCategory !== (subLoan?.category ?? 'decoration') ||
          taxDeductible !== Boolean(subLoan?.taxDeductible))) ||
      initialLoanAmount !== String(config.initialLoanAmount) ||
      startDate !== config.startDate ||
      firstDueDate !== (config.firstDueDate ?? '') ||
      termYears !== String(Math.max(1, Math.round(config.termMonths / 12))) ||
      scheduledPayment !== String(config.scheduledPayment) ||
      dueDay !== String(config.dueDay) ||
      refinanceMonths !== String(Math.max(1, Math.round(config.refinanceMilestoneMonths || 36))) ||
      dayCountBasis !== (config.dayCountBasis === 'actual' ? 'actual' : '365') ||
      tierDrafts.length !== initialDrafts.length
    ) {
      return true;
    }
    return tierDrafts.some((d, idx) => {
      const orig = initialDrafts[idx];
      return (
        d.label !== orig.label ||
        d.fromMonth !== orig.fromMonth ||
        d.toMonth !== orig.toMonth ||
        d.annualRate !== orig.annualRate ||
        d.scheduledPayment !== orig.scheduledPayment
      );
    });
  }, [
    isSubLoan,
    subLoan,
    config,
    condoName,
    accountName,
    subCategory,
    taxDeductible,
    initialLoanAmount,
    startDate,
    firstDueDate,
    termYears,
    scheduledPayment,
    dueDay,
    refinanceMonths,
    dayCountBasis,
    tierDrafts,
  ]);

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const previewFirstDue = useMemo(() => {
    if (!isValidIsoDate(startDate)) return null;
    const day = Math.min(31, Math.max(1, Math.round(Number(dueDay) || 25)));
    const override =
      firstDueDate.trim() && isValidIsoDate(firstDueDate.trim())
        ? firstDueDate.trim()
        : null;
    return getFirstDueDate(startDate, day, override);
  }, [startDate, dueDay, firstDueDate]);

  const pmtSuggestions = useMemo(() => {
    const amt = Number(initialLoanAmount);
    const months = Math.max(12, Math.round(Number(termYears) || 0) * 12);
    if (!Number.isFinite(amt) || amt < minAmount) return null;
    const lastRate = Number(tierDrafts[tierDrafts.length - 1]?.annualRate);
    const firstRate = Number(tierDrafts[0]?.annualRate);
    const postRate = Number.isFinite(lastRate) && lastRate >= 0 ? lastRate : 5.0;
    const promoRate = Number.isFinite(firstRate) && firstRate >= 0 ? firstRate : 3.0;
    return {
      postRate,
      promoRate,
      postPmt: calculateSuggestedMonthlyPayment(amt, postRate, months),
      promoPmt: calculateSuggestedMonthlyPayment(amt, promoRate, months),
    };
  }, [initialLoanAmount, termYears, tierDrafts, minAmount]);

  const availablePresets = useMemo(() => {
    const mainPresets = getRatePresets(locale);
    if (!isSubLoan) return mainPresets;
    const subPresets = getSubLoanRatePresets(locale);
    return [...subPresets[subCategory], ...mainPresets];
  }, [isSubLoan, subCategory, locale]);

  const applyPreset = (tiers: InterestRateTier[]) => {
    setTierDrafts(
      toTierDrafts(tiers.map((t, idx) => ({ ...t, id: `tier-${Date.now()}-${idx}` })))
    );
    setErrorMsg(null);
  };

  const updateTier = (idx: number, patch: Partial<TierDraft>) => {
    setTierDrafts((prev) =>
      prev.map((tier, i) => (i === idx ? { ...tier, ...patch } : tier))
    );
  };

  const addTier = () => {
    setTierDrafts((prev) => {
      const last = prev[prev.length - 1];
      const lastFrom = Math.max(1, Math.round(Number(last?.fromMonth) || 1));
      const lastTo = last?.toMonth.trim() ? Math.round(Number(last.toMonth)) : null;
      const nextFrom = last ? (lastTo ? lastTo + 1 : lastFrom + 12) : 1;

      const updated = prev.map((t, idx) =>
        idx === prev.length - 1 && t.toMonth.trim() === ''
          ? { ...t, toMonth: String(Math.max(lastFrom, nextFrom - 1)) }
          : t
      );
      return [
        ...updated,
        {
          id: `tier-${Date.now()}`,
          label: tr(`ช่วงที่ ${updated.length + 1}`, `Tier ${updated.length + 1}`, `第${updated.length + 1}阶段`),
          fromMonth: String(nextFrom),
          toMonth: '',
          annualRate: isSubLoan ? '6.0' : '5.0',
          scheduledPayment: '',
        },
      ];
    });
  };

  const removeTier = (idx: number) => {
    if (tierDrafts.length <= 1) return;
    setTierDrafts((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);

    const loanAmt = Number(initialLoanAmount);
    const years = Math.round(Number(termYears));
    const payment = Number(scheduledPayment);
    const day = Math.round(Number(dueDay));
    const refiM = Math.round(Number(refinanceMonths));
    const trimmedFirstDue = firstDueDate.trim();

    if (!isSubLoan && !condoName.trim()) {
      setErrorMsg(tr('กรุณาระบุชื่อโครงการคอนโด', 'Please enter your condo name.', '请输入公寓项目名称。'));
      return;
    }
    if (isSubLoan && !accountName.trim()) {
      setErrorMsg(tr('กรุณาระบุชื่อบัญชีเงินกู้', 'Please enter the account name.', '请输入贷款账户名称。'));
      return;
    }
    if (!Number.isFinite(loanAmt) || loanAmt < minAmount || loanAmt > MAX_LOAN_AMOUNT) {
      setErrorMsg(
        tr(`วงเงินกู้เริ่มต้นต้องอยู่ระหว่าง ฿${formatThb(minAmount, 0, locale)} – ฿${formatThb(MAX_LOAN_AMOUNT, 0, locale)}`, `Initial loan amount must be between ฿${formatThb(minAmount, 0, locale)} and ฿${formatThb(MAX_LOAN_AMOUNT, 0, locale)}.`, `初始贷款金额必须在 ฿${formatThb(minAmount, 0, locale)} 至 ฿${formatThb(MAX_LOAN_AMOUNT, 0, locale)} 之间。`)
      );
      return;
    }
    if (!isValidIsoDate(startDate)) {
      setErrorMsg(tr('กรุณาเลือกวันที่เริ่มกู้ให้ถูกต้อง', 'Please enter a valid start date.', '请选择有效的起贷日期。'));
      return;
    }
    if (trimmedFirstDue) {
      if (!isValidIsoDate(trimmedFirstDue)) {
        setErrorMsg(tr('รูปแบบวันครบกำหนดงวดแรกไม่ถูกต้อง', 'Invalid first due date format.', '首期还款日格式无效。'));
        return;
      }
      if (trimmedFirstDue < startDate) {
        setErrorMsg(tr('วันครบกำหนดงวดแรกต้องไม่ก่อนวันที่เริ่มกู้', 'First due date cannot precede start date.', '首期还款日不能早于起贷日期。'));
        return;
      }
    }
    if (!Number.isFinite(years) || years < 1 || years > 50) {
      setErrorMsg(tr('ระยะเวลากู้ต้องอยู่ระหว่าง 1–50 ปี', 'Loan term must be between 1 and 50 years.', '贷款期限必须在 1–50 年之间。'));
      return;
    }
    if (
      !Number.isFinite(payment) ||
      payment < minPayment ||
      payment > MAX_SCHEDULED_PAYMENT
    ) {
      setErrorMsg(
        tr(`ค่างวดขั้นต่ำรายเดือนต้องอยู่ระหว่าง ฿${formatThb(minPayment, 0, locale)} – ฿${formatThb(MAX_SCHEDULED_PAYMENT, 0, locale)}`, `Minimum monthly payment must be between ฿${formatThb(minPayment, 0, locale)} and ฿${formatThb(MAX_SCHEDULED_PAYMENT, 0, locale)}.`, `最低月供必须在 ฿${formatThb(minPayment, 0, locale)} 至 ฿${formatThb(MAX_SCHEDULED_PAYMENT, 0, locale)} 之间。`)
      );
      return;
    }
    if (!Number.isFinite(day) || day < 1 || day > 31) {
      setErrorMsg(tr('วันครบกำหนดชำระต้องอยู่ระหว่างวันที่ 1–31', 'Due day must be between 1 and 31.', '每月还款日必须在 1–31 之间。'));
      return;
    }
    if (!Number.isFinite(refiM) || refiM < 1 || refiM > 600) {
      setErrorMsg(tr('ระยะเวลาแจ้งเตือน Refinance ต้องอยู่ระหว่าง 1–600 เดือน', 'Refinance milestone must be between 1 and 600 months.', '转贷提醒周期必须在 1–600 个月之间。'));
      return;
    }

    const parsedTiers: InterestRateTier[] = [];
    for (let i = 0; i < tierDrafts.length; i += 1) {
      const d = tierDrafts[i];
      if (d.fromMonth.trim() === '' || d.annualRate.trim() === '') {
        setErrorMsg(tr(`กรุณากรอกงวดเริ่มต้นและอัตราดอกเบี้ยของ "${d.label || `ช่วงที่ ${i + 1}`}"`, `Please fill start month and rate for "${d.label || `Tier ${i + 1}`}".`, `请填写“${d.label || `第${i + 1}阶段`}”的起始期数与利率。`));
        return;
      }
      const parsedFrom = Number(d.fromMonth);
      const parsedTo = d.toMonth.trim() === '' ? null : Number(d.toMonth);
      const parsedRate = Number(d.annualRate);
      const parsedTierSched =
        d.scheduledPayment.trim() === '' ? null : Number(d.scheduledPayment);

      if (
        d.scheduledPayment.trim() !== '' &&
        (parsedTierSched === null || !Number.isFinite(parsedTierSched) || parsedTierSched <= 0)
      ) {
        setErrorMsg(tr(`ค่างวดเฉพาะช่วงของ "${d.label || `ช่วงที่ ${i + 1}`}" ไม่ถูกต้อง`, `Invalid tier payment for "${d.label || `Tier ${i + 1}`}".`, `“${d.label || `第${i + 1}阶段`}”的阶段月供无效。`));
        return;
      }

      parsedTiers.push({
        id: d.id,
        label: d.label,
        fromMonth: parsedFrom,
        toMonth: parsedTo,
        annualRate: parsedRate,
        ...(parsedTierSched !== null ? { scheduledPayment: parsedTierSched } : {}),
      });
    }

    const validation = validateRateSchedule(parsedTiers, {
      minScheduledPayment: minPayment,
      locale,
    });
    if (!validation.ok) {
      setErrorMsg(validation.error ?? tr('ตารางอัตราดอกเบี้ยไม่ถูกต้อง', 'Invalid rate schedule.', '利率表无效。'));
      return;
    }

    const nextConfig: LoanConfig = {
      condoName: isSubLoan ? mainCondoName : condoName.trim(),
      initialLoanAmount: Math.round(loanAmt * 100) / 100,
      startDate,
      ...(trimmedFirstDue ? { firstDueDate: trimmedFirstDue } : { firstDueDate: null }),
      termMonths: years * 12,
      scheduledPayment: Math.round(payment * 100) / 100,
      dueDay: day,
      refinanceMilestoneMonths: refiM,
      dayCountBasis,
      rateSchedule: validation.sortedTiers,
    };

    if (subLoan) {
      onSaveSubLoan({
        ...subLoan,
        category: subCategory,
        name: accountName.trim(),
        taxDeductible,
        config: nextConfig,
      });
      setTierDrafts(toTierDrafts(validation.sortedTiers));
      setSavedNotice(tr(`บันทึกข้อมูลบัญชี "${accountName.trim()}" และคำนวณตารางผ่อนใหม่แล้ว`, `Saved "${accountName.trim()}" and recalculated schedule.`, `已保存“${accountName.trim()}”并重新计算还款表。`));
    } else {
      onSaveMain(nextConfig);
      setTierDrafts(toTierDrafts(validation.sortedTiers));
      setSavedNotice(tr('บันทึกการตั้งค่าสินเชื่อหลักและคำนวณตารางผ่อนใหม่เรียบร้อยแล้ว', 'Saved main loan settings and recalculated schedule.', '已保存主房贷设置并重新计算还款表。'));
    }
  };

  const activeCategory: LoanAccountCategory = subLoan ? subCategory : 'main';
  const activeMeta = accountMetaMap[activeCategory];

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Core Loan Parameters */}
      <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${activeMeta.badgeClass}`}
              >
                <AccountIcon category={activeCategory} className="h-3 w-3" />
                {activeMeta.shortLabel}
              </span>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                {isSubLoan
                  ? tr(`ตั้งค่าสัญญา · ${accountName || activeMeta.label}`, `Account Setup · ${accountName || activeMeta.label}`, `账户设置 · ${accountName || activeMeta.label}`)
                  : tr('ข้อมูลสัญญาและเงื่อนไขสินเชื่อคอนโดหลัก', 'Main Condo Loan Terms & Settings', '主房贷合同与参数设置')}
              </h2>
            </div>
            <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">
              {tr('ปรับข้อมูลได้ตลอดเวลา ระบบจะคำนวณดอกเบี้ยลดต้นลดดอกรายวันใหม่ทั้งตารางให้อัตโนมัติ', 'Edit anytime — the daily reducing-balance schedule recalculates automatically.', '随时可调整参数，系统将自动按日递减重新计算完整还款计划。')}
            </p>
          </div>
          {isDirty && (
            <span className="animate-fade-in rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              {tr('มีการแก้ไขที่ยังไม่บันทึก', 'Unsaved changes', '有未保存更改')}
            </span>
          )}
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {!isSubLoan ? (
            <div className="sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="setup-condo-name"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ชื่อโครงการคอนโด / เลขห้อง', 'Condo Project / Unit Name', '公寓项目名称 / 房号')}
              </label>
              <input
                id="setup-condo-name"
                type="text"
                required
                maxLength={120}
                value={condoName}
                onChange={(e) => setCondoName(e.target.value)}
                className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          ) : (
            <>
              <div className="sm:col-span-2">
                <label
                  htmlFor="setup-sub-name"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('ชื่อบัญชีเงินกู้ย่อย', 'Sub-Loan Account Name', '子贷款账户名称')}
                </label>
                <input
                  id="setup-sub-name"
                  type="text"
                  required
                  maxLength={100}
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-sub-category"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('ประเภทบัญชีเงินกู้', 'Account Type', '账户类型')}
                </label>
                <select
                  id="setup-sub-category"
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value as SubLoanCategory)}
                  className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="decoration">{tr('สินเชื่อตกแต่งเพิ่มเติม', 'Decoration Loan', '装修贷款')}</option>
                  <option value="insurance">{tr('สินเชื่อซื้อประกัน (MRTA)', 'MRTA Insurance Loan', 'MRTA 保险贷款')}</option>
                </select>
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="setup-loan-amount"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('วงเงินกู้เริ่มต้น (บาท)', 'Initial Loan Amount (THB)', '初始贷款金额（泰铢）')}
            </label>
            <input
              id="setup-loan-amount"
              type="number"
              step={isSubLoan ? '500' : '1000'}
              min={minAmount}
              max={MAX_LOAN_AMOUNT}
              required
              value={initialLoanAmount}
              onChange={(e) => setInitialLoanAmount(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="setup-start-date"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('วันที่เริ่มกู้ / วันทำสัญญา', 'Start / Contract Date', '起贷 / 合同日期')}
            </label>
            <input
              id="setup-start-date"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="setup-term-years"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr(`ระยะเวลากู้ (ปี) · ${Math.max(1, Math.round(Number(termYears) || 0)) * 12} งวด`, `Loan Term (years) · ${Math.max(1, Math.round(Number(termYears) || 0)) * 12} mo`, `贷款期限（年）· ${Math.max(1, Math.round(Number(termYears) || 0)) * 12} 期`)}
            </label>
            <input
              id="setup-term-years"
              type="number"
              min="1"
              max="50"
              required
              value={termYears}
              onChange={(e) => setTermYears(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="setup-scheduled-payment"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('ค่างวดขั้นต่ำรายเดือน (บาท)', 'Min Monthly Payment (THB)', '最低月供（泰铢）')}
            </label>
            <input
              id="setup-scheduled-payment"
              type="number"
              step="100"
              min={minPayment}
              max={MAX_SCHEDULED_PAYMENT}
              required
              value={scheduledPayment}
              onChange={(e) => setScheduledPayment(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            {pmtSuggestions && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() =>
                    setScheduledPayment(String(pmtSuggestions.postPmt.roundedUp100))
                  }
                  className="btn-interactive inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 font-medium text-[#3f7660] hover:bg-emerald-100/70 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                  title={tr(`คำนวณ PMT ที่อัตราดอกเบี้ยลอยตัว ${pmtSuggestions.postRate}%`, `Calculate PMT at post-promo rate ${pmtSuggestions.postRate}%`, `按后续利率 ${pmtSuggestions.postRate}% 计算 PMT`)}
                >
                  <Calculator className="h-3 w-3" />
                  {tr('แนะนำ PMT:', 'Suggested PMT:', '建议 PMT：')} ฿{formatThb(pmtSuggestions.postPmt.roundedUp100, 0, locale)}
                </button>
                <span className="text-[10px]">({tr(`ที่เรต ${pmtSuggestions.postRate}%`, `at ${pmtSuggestions.postRate}%`, `利率 ${pmtSuggestions.postRate}%`)})</span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="setup-due-day"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('วันครบกำหนดชำระทุกเดือน (1–31)', 'Monthly Due Day (1–31)', '每月还款日（1–31）')}
            </label>
            <input
              id="setup-due-day"
              type="number"
              min="1"
              max="31"
              required
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="setup-first-due-date"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('วันครบกำหนดงวดแรก (ไม่บังคับ)', 'First Due Date (Optional)', '首期还款日（选填）')}
            </label>
            <input
              id="setup-first-due-date"
              type="date"
              min={startDate}
              value={firstDueDate}
              onChange={(e) => setFirstDueDate(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-stone-400 dark:text-slate-500">
              <span>
                {previewFirstDue
                  ? tr(`งวดที่ 1: ${formatThaiDate(previewFirstDue, locale)}`, `1st due: ${formatThaiDate(previewFirstDue, locale)}`, `第1期：${formatThaiDate(previewFirstDue, locale)}`)
                  : tr('เว้นว่างเพื่อคำนวณอัตโนมัติ', 'Blank = auto-calculate', '留空则自动计算')}
              </span>
              {firstDueDate && (
                <button
                  type="button"
                  onClick={() => setFirstDueDate('')}
                  className="underline transition hover:text-stone-700 dark:hover:text-slate-300"
                >
                  {tr('อัตโนมัติ', 'Auto', '自动')}
                </button>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="setup-refinance-months"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('ครบกำหนด Refinance / Retention (เดือน)', 'Refinance / Retention Milestone (mo)', '转贷 / 续约降息周期（月）')} ·{' '}
              {formatMilestoneLabel(Math.max(1, Math.round(Number(refinanceMonths) || 36)), locale)}
            </label>
            <input
              id="setup-refinance-months"
              type="number"
              min="1"
              max="600"
              required
              value={refinanceMonths}
              onChange={(e) => setRefinanceMonths(e.target.value)}
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {[24, 36, 48, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setRefinanceMonths(String(m))}
                  className={`btn-interactive rounded-md px-2 py-0.5 text-[10px] font-medium ${
                    Number(refinanceMonths) === m
                      ? 'bg-[#3f7660] text-white shadow-2xs dark:bg-emerald-700'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {tr(`${m / 12} ปี`, `${m / 12} yr`, `${m / 12} 年`)}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="setup-day-count"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('ฐานจำนวนวันคิดดอกเบี้ยต่อปี (สูตรธนาคาร)', 'Day-Count Basis (Bank Formula)', '年计息天数基准')}
            </label>
            <select
              id="setup-day-count"
              value={dayCountBasis}
              onChange={(e) =>
                setDayCountBasis(e.target.value === 'actual' ? 'actual' : '365')
              }
              className="input-smooth mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="365">{tr('365 วันคงที่ทุกปี (Actual/365 — มาตรฐานส่วนใหญ่)', 'Fixed 365 days/yr (Actual/365 — standard)', '固定每年 365 天（Actual/365 — 常规标准）')}</option>
              <option value="actual">{tr('365 / 366 วันตามปีอธิกสุรทิน (Actual/Actual — เช่น ธอส./กรุงไทย)', '365 / 366 leap-year days (Actual/Actual — e.g. GHB/KTB)', '按闰年 365/366 天计息（Actual/Actual）')}</option>
            </select>
          </div>

          {isSubLoan && (
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40">
                <input
                  type="checkbox"
                  checked={taxDeductible}
                  onChange={(e) => setTaxDeductible(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-[#3f7660]"
                />
                <span>
                  <strong className="text-stone-800 dark:text-slate-200">
                    {tr('นับดอกเบี้ยบัญชีนี้เข้าสิทธิ์ลดหย่อนภาษีดอกเบี้ยบ้าน (สูงสุด ฿100,000/ปี)', 'Include interest in Thai mortgage tax deduction (up to ฿100,000/yr)', '计入房贷利息个税抵扣额度（最高 ฿100,000/年）')}
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-slate-400">
                    {tr('โดยทั่วไปตามหลักเกณฑ์กรมสรรพากร ดอกเบี้ยเงินกู้ตกแต่งและกู้ซื้อประกัน (MRTA) ไม่สามารถนำมาลดหย่อนภาษีดอกเบี้ยบ้านได้ (ค่าเริ่มต้นจึงปิดไว้)', 'Under Thai Revenue Department rules, decoration and MRTA loan interest is typically not tax-deductible (unchecked by default).', '依据泰国税务局规定，装修贷与 MRTA 保险贷利息通常不可抵扣个税（默认关闭）。')}
                  </span>
                </span>
              </label>
            </div>
          )}
        </div>
      </section>

      {/* Stepped Interest Rate Schedule */}
      <Reveal delay={40}>
        <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                {tr('ตารางอัตราดอกเบี้ย & ค่างวดขั้นบันได', 'Tiered Interest Rate & Payment Schedule', '阶梯利率与阶段月供计划')}
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                {tr('รองรับดอกเบี้ยขั้นบันไดและค่างวดขั้นบันไดของธนาคารไทย (เว้นช่องค่างวดช่วงไว้หากใช้ค่างวดปกติเท่ากันทุกช่วง)', 'Supports stepped rates and payments (leave tier payment blank to use the default monthly payment).', '支持阶梯利率与阶段月供（阶段月供留空即沿用常规月供）。')}
              </p>
            </div>

            <button
              type="button"
              onClick={addTier}
              className="btn-interactive inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              {tr('เพิ่มช่วงดอกเบี้ย', 'Add Rate Tier', '添加利率阶段')}
            </button>
          </div>

          {/* Quick Thai Bank Presets */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-stone-400 dark:text-slate-500">
              {tr('รูปแบบแนะนำ:', 'Presets:', '推荐模板：')}
            </span>
            {availablePresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.tiers)}
                title={preset.description}
                className="btn-interactive rounded-lg border border-stone-200 bg-stone-50/80 px-2.5 py-1 text-[11px] font-medium text-stone-600 hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:text-emerald-300"
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-2.5">
            {tierDrafts.map((tier, idx) => (
              <div
                key={tier.id}
                className="animate-fade-in grid gap-3 rounded-xl border border-stone-200/70 bg-stone-50/60 p-3 transition-colors hover:border-stone-300/80 sm:grid-cols-12 sm:items-end dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
              >
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {tr('ชื่อช่วงดอกเบี้ย', 'Tier Label', '阶段名称')}
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={tier.label}
                    onChange={(e) => updateTier(idx, { label: e.target.value })}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {tr('ตั้งแต่งวดที่', 'From Mo.', '起始期数')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={tier.fromMonth}
                    onChange={(e) => updateTier(idx, { fromMonth: e.target.value })}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {tr('ถึงงวด (ว่าง=จบ)', 'To Mo. (blank=end)', '结束期数（空=至末期）')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    placeholder={tr('จนจบสัญญา', 'End of term', '至合同结束')}
                    value={tier.toMonth}
                    onChange={(e) => updateTier(idx, { toMonth: e.target.value })}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {tr('ดอกเบี้ย (%/ปี)', 'Rate (%/yr)', '利率（%/年）')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={30}
                    value={tier.annualRate}
                    onChange={(e) => updateTier(idx, { annualRate: e.target.value })}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    {tr('ค่างวดช่วงนี้ (฿)', 'Tier Pmt (฿)', '阶段月供（฿）')}
                  </label>
                  <input
                    type="number"
                    step="100"
                    min={minPayment}
                    placeholder={tr('ใช้ค่าปกติ', 'Default', '沿用常规')}
                    value={tier.scheduledPayment}
                    onChange={(e) => updateTier(idx, { scheduledPayment: e.target.value })}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex justify-end sm:col-span-1">
                  <button
                    type="button"
                    disabled={tierDrafts.length <= 1}
                    onClick={() => removeTier(idx)}
                    aria-label={tr('ลบช่วงดอกเบี้ย', 'Remove rate tier', '删除利率阶段')}
                    className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {errorMsg && (
            <div className="animate-fade-in mt-4 rounded-xl bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {savedNotice && (
            <div className="animate-fade-in mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              {savedNotice}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              {subLoan &&
                (!confirmDeleteSub ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSub(true)}
                    className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {tr('ลบบัญชีนี้', 'Delete Account', '删除此账户')}
                  </button>
                ) : (
                  <div className="animate-fade-in flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDirtyChange(false);
                        onDeleteSubLoan(subLoan.id);
                      }}
                      className="btn-interactive rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      {tr(`ยืนยันลบบัญชี “${subLoan.name}”`, `Confirm Delete “${subLoan.name}”`, `确认删除“${subLoan.name}”`)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSub(false)}
                      className="btn-interactive rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {tr('ยกเลิก', 'Cancel', '取消')}
                    </button>
                  </div>
                ))}
            </div>

            <button
              type="submit"
              id="setup-save-btn"
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-[#2e624d] px-5 py-2.5 text-xs font-semibold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 dark:from-emerald-600 dark:to-teal-600"
            >
              <Save className="h-4 w-4" />
              {tr('บันทึกการตั้งค่าและคำนวณใหม่', 'Save Settings & Recalculate', '保存设置并重新计算')}
            </button>
          </div>
        </section>
      </Reveal>
    </form>
  );
}
