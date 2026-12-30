'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { formatThaiDate } from '@/lib/condoloan/dates';
import type {
  ApplyLoanCycleInput,
  LoanAccountDescriptor,
  LoanCycleActionType,
} from '@/lib/condoloan/types';
import { localizeKnownDefaultLabel } from '@/lib/i18n/messages/condoloan';
import { formatThb, getLoanAccountMeta } from './formatters';

export interface ApplyLoanCycleDraft {
  actionType: LoanCycleActionType;
  primaryAccountId: string;
  atMonth: number;
  refinanceDate: string;
  balanceAtRefinance: number;
  promoRate: number;
  promoMonths: number;
  postRate: number;
  upfrontFee: number;
}

interface ApplyLoanCycleModalProps {
  draft: ApplyLoanCycleDraft | null;
  accounts: LoanAccountDescriptor[];
  onClose: () => void;
  onConfirm: (input: ApplyLoanCycleInput) => void;
}

export function ApplyLoanCycleModal({
  draft,
  accounts,
  onClose,
  onConfirm,
}: ApplyLoanCycleModalProps) {
  if (!draft) return null;

  return (
    <ApplyLoanCycleModalContent
      key={`${draft.actionType}-${draft.primaryAccountId}-${draft.atMonth}-${draft.promoRate}`}
      draft={draft}
      accounts={accounts}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

function ApplyLoanCycleModalContent({
  draft,
  accounts,
  onClose,
  onConfirm,
}: Omit<ApplyLoanCycleModalProps, 'draft'> & { draft: ApplyLoanCycleDraft }) {
  const { locale, tr } = useLanguage();
  const isRefinance = draft.actionType === 'refinance';

  const [selectedIds, setSelectedIds] = useState<string[]>([draft.primaryAccountId]);
  const [bankName, setBankName] = useState('');
  const [atMonthInput, setAtMonthInput] = useState(String(draft.atMonth));
  const [promoRateInput, setPromoRateInput] = useState(String(draft.promoRate));
  const [promoMonthsInput, setPromoMonthsInput] = useState(String(draft.promoMonths));
  const [postRateInput, setPostRateInput] = useState(String(draft.postRate));
  const [upfrontFeeInput, setUpfrontFeeInput] = useState(String(draft.upfrontFee));
  const [newPaymentInput, setNewPaymentInput] = useState('');
  const [recordFeeAsExpense, setRecordFeeAsExpense] = useState(draft.upfrontFee > 0);
  const [mrtaRefundChecked, setMrtaRefundChecked] = useState(false);
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const mrtaAccounts = useMemo(
    () => accounts.filter((a) => a.category === 'insurance'),
    [accounts]
  );

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const parsedAtMonth = Math.max(1, Math.round(Number(atMonthInput) || draft.atMonth));
  const parsedPromoMonths = Math.max(1, Math.round(Number(promoMonthsInput) || 36));
  const parsedFee = Math.max(0, Number(upfrontFeeInput) || 0);
  const accountMetaMap = getLoanAccountMeta(locale);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const atMonth = Math.round(Number(atMonthInput));
    const promoRate = Number(promoRateInput);
    const promoMonths = Math.round(Number(promoMonthsInput));
    const postRate = Number(postRateInput);
    const upfrontFee = Number(upfrontFeeInput || 0);
    const newSched =
      newPaymentInput.trim() === '' ? null : Number(newPaymentInput);

    if (selectedIds.length === 0) {
      setErrorMsg(
        tr(
          'กรุณาเลือกบัญชีอย่างน้อย 1 บัญชี',
          'Please select at least 1 loan account.',
          '请至少选择 1 个贷款账户。'
        )
      );
      return;
    }
    if (!Number.isFinite(atMonth) || atMonth < 1 || atMonth > 600) {
      setErrorMsg(
        tr(
          'งวดที่เริ่มเปลี่ยนอัตราดอกเบี้ยต้องอยู่ระหว่าง 1–600',
          'Effective installment must be between 1 and 600.',
          '变更生效期数必须在 1–600 之间。'
        )
      );
      return;
    }
    if (!Number.isFinite(promoRate) || promoRate < 0 || promoRate > 30) {
      setErrorMsg(
        tr(
          'อัตราดอกเบี้ยโปรใหม่ต้องอยู่ระหว่าง 0% – 30%',
          'New promo interest rate must be between 0% and 30%.',
          '新优惠利率必须在 0% – 30% 之间。'
        )
      );
      return;
    }
    if (!Number.isFinite(promoMonths) || promoMonths < 1 || promoMonths > 600) {
      setErrorMsg(
        tr(
          'ระยะเวลาโปรใหม่ต้องอยู่ระหว่าง 1–600 เดือน',
          'Promo duration must be between 1 and 600 months.',
          '新优惠期限必须在 1–600 个月之间。'
        )
      );
      return;
    }
    if (!Number.isFinite(postRate) || postRate < 0 || postRate > 30) {
      setErrorMsg(
        tr(
          'อัตราดอกเบี้ยหลังหมดโปรต้องอยู่ระหว่าง 0% – 30%',
          'Post-promo interest rate must be between 0% and 30%.',
          '优惠期后利率必须在 0% – 30% 之间。'
        )
      );
      return;
    }
    if (!Number.isFinite(upfrontFee) || upfrontFee < 0) {
      setErrorMsg(
        tr(
          'ค่าใช้จ่ายดำเนินการต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป',
          'Upfront fee must be 0 THB or higher.',
          '手续费必须为 0 泰铢或以上。'
        )
      );
      return;
    }
    if (
      newSched !== null &&
      (!Number.isFinite(newSched) || newSched < 100 || newSched > 50_000_000)
    ) {
      setErrorMsg(
        tr(
          'ค่างวดรายเดือนใหม่ไม่ถูกต้อง (หรือเว้นว่างไว้หากใช้ค่างวดเดิม)',
          'New monthly payment is invalid (leave blank to keep existing payment).',
          '新月供金额无效（若沿用原月供请留空）。'
        )
      );
      return;
    }

    onConfirm({
      actionType: draft.actionType,
      accountIds: selectedIds,
      atMonth,
      promoRate,
      promoMonths,
      postRate,
      upfrontFee,
      bankName: bankName.trim() || undefined,
      newScheduledPayment: newSched,
      recordFeeAsExpense: recordFeeAsExpense && upfrontFee > 0,
      mrtaRefundChecked: isRefinance ? mrtaRefundChecked : undefined,
      note: note.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-cycle-modal-title"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-enter my-auto w-full max-w-xl rounded-3xl border border-stone-200/90 bg-white p-5 sm:p-6 shadow-2xl shadow-slate-900/25 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                isRefinance
                  ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                  : 'bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300'
              }`}
            >
              <RefreshCw className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2
                id="apply-cycle-modal-title"
                className="text-base font-bold text-stone-900 dark:text-slate-100"
              >
                {isRefinance
                  ? tr(
                      'บันทึกการทำ Refinance จริง (ย้ายธนาคาร)',
                      'Apply Refinance (Switch Lender)',
                      '记录实际转贷（Refinance 换银行）'
                    )
                  : tr(
                      'บันทึกการทำ Retention จริง (ขอลดดอกเบี้ยธนาคารเดิม)',
                      'Apply Retention (Rate Reduction)',
                      '记录实际续约降息（Retention 原银行）'
                    )}
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                {tr(
                  `มีผลตั้งแต่งวดที่ ${parsedAtMonth + 1} · ยอดเงินต้นคาดการณ์ ฿${formatThb(draft.balanceAtRefinance, 0, locale)} (${formatThaiDate(draft.refinanceDate, locale)})`,
                  `Effective from installment #${parsedAtMonth + 1} · Est. principal ฿${formatThb(draft.balanceAtRefinance, 0, locale)} (${formatThaiDate(draft.refinanceDate, locale)})`,
                  `自第 ${parsedAtMonth + 1} 期生效 · 预计剩余本金 ฿${formatThb(draft.balanceAtRefinance, 0, locale)}（${formatThaiDate(draft.refinanceDate, locale)}）`
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('ปิดหน้าต่าง', 'Close dialog', '关闭窗口')}
            className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Account selector when multiple accounts exist */}
          {accounts.length > 1 && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300">
                {tr(
                  'บัญชีที่จะอัปเดตตารางดอกเบี้ยรอบใหม่',
                  'Accounts to update with the new rate schedule',
                  '需要更新新利率方案的账户'
                )}
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const meta = accountMetaMap[acc.category];
                  const checked = selectedIds.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => toggleAccount(acc.id)}
                      className={`btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        checked
                          ? meta.pillActiveClass
                          : 'border border-stone-200 bg-stone-50/80 text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: checked ? '#ffffff' : meta.dotColor }}
                      />
                      {localizeKnownDefaultLabel(acc.name, locale)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="apply-cycle-bank"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {isRefinance
                  ? tr('ชื่อธนาคารใหม่ (ไม่บังคับ)', 'New Bank Name (Optional)', '新银行名称（选填）')
                  : tr('ชื่อธนาคารเดิม (ไม่บังคับ)', 'Current Bank Name (Optional)', '原银行名称（选填）')}
              </label>
              <input
                id="apply-cycle-bank"
                type="text"
                maxLength={80}
                placeholder={
                  isRefinance
                    ? tr('เช่น ธอส., กรุงศรี, กรุงไทย, กสิกรไทย', 'e.g. GHB, Krungsri, Krungthai, KBank', '例如：GHB、Krungsri、Krungthai、KBank')
                    : tr('เช่น ธนาคารเดิม (Retention รอบที่ 2)', 'e.g. Current Bank (Retention #2)', '例如：原银行（第2轮续约）')
                }
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="apply-cycle-at-month"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('เริ่มมีผลหลังจบงวดที่', 'Effective After Installment #', '于第几期结束后生效')}
              </label>
              <input
                id="apply-cycle-at-month"
                type="number"
                min={1}
                max={600}
                required
                value={atMonthInput}
                onChange={(e) => setAtMonthInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <p className="mt-0.5 text-[11px] text-stone-400">
                {tr(
                  `อัตราดอกเบี้ยใหม่เริ่มงวดที่ ${parsedAtMonth + 1}`,
                  `New rate begins at installment #${parsedAtMonth + 1}`,
                  `新利率将于第 ${parsedAtMonth + 1} 期起生效`
                )}
              </p>
            </div>

            <div>
              <label
                htmlFor="apply-cycle-promo-months"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ระยะเวลาโปรใหม่ (เดือน)', 'Promo Period (months)', '新优惠期限（月）')}
              </label>
              <input
                id="apply-cycle-promo-months"
                type="number"
                min={1}
                max={600}
                required
                value={promoMonthsInput}
                onChange={(e) => setPromoMonthsInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <p className="mt-0.5 text-[11px] text-stone-400">
                {tr(
                  `ตั้งแจ้งเตือน Refinance รอบถัดไป ณ งวดที่ ${parsedAtMonth + parsedPromoMonths}`,
                  `Next refinance reminder set at installment #${parsedAtMonth + parsedPromoMonths}`,
                  `下次转贷提醒将设在第 ${parsedAtMonth + parsedPromoMonths} 期`
                )}
              </p>
            </div>

            <div>
              <label
                htmlFor="apply-cycle-promo-rate"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ดอกเบี้ยโปรใหม่ (%/ปี)', 'New Promo Rate (%/yr)', '新优惠利率（%/年）')}
              </label>
              <input
                id="apply-cycle-promo-rate"
                type="number"
                step="0.01"
                min={0}
                max={30}
                required
                value={promoRateInput}
                onChange={(e) => setPromoRateInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="apply-cycle-post-rate"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ดอกเบี้ยหลังหมดโปร (%/ปี)', 'Post-Promo Rate (%/yr)', '优惠期后利率（%/年）')}
              </label>
              <input
                id="apply-cycle-post-rate"
                type="number"
                step="0.01"
                min={0}
                max={30}
                required
                value={postRateInput}
                onChange={(e) => setPostRateInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="apply-cycle-fee"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ค่าใช้จ่ายดำเนินการรวม (บาท)', 'Total Upfront Fee (THB)', '总手续费（泰铢）')}
              </label>
              <input
                id="apply-cycle-fee"
                type="number"
                step="100"
                min={0}
                value={upfrontFeeInput}
                onChange={(e) => setUpfrontFeeInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="apply-cycle-new-payment"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                {tr('ค่างวดใหม่รายเดือน (ไม่บังคับ)', 'New Monthly Payment (Optional)', '新月供金额（选填）')}
              </label>
              <input
                id="apply-cycle-new-payment"
                type="number"
                step="100"
                min={100}
                placeholder={tr('เว้นว่าง = ใช้ค่างวดเดิม', 'Blank = keep current', '留空 = 沿用原月供')}
                value={newPaymentInput}
                onChange={(e) => setNewPaymentInput(e.target.value)}
                className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {parsedFee > 0 && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <input
                type="checkbox"
                checked={recordFeeAsExpense}
                onChange={(e) => setRecordFeeAsExpense(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 accent-[#3f7660]"
              />
              <span className="text-stone-700 dark:text-slate-200">
                {tr(
                  'บันทึกค่าดำเนินการ ',
                  'Auto-log fee of ',
                  '自动将手续费 '
                )}
                <strong>฿{formatThb(parsedFee, 0, locale)}</strong>
                {tr(
                  ' ลงแท็บ “ค่าใช้จ่ายคอนโด” อัตโนมัติ',
                  ' into the Expenses tab',
                  ' 记入“公寓支出”标签页'
                )}
              </span>
            </label>
          )}

          {/* MRTA Policy Surrender Refund Checklist (Refinance only) */}
          {isRefinance && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <div className="font-bold text-indigo-950 dark:text-indigo-200">
                    {tr(
                      'Checklist เวนคืนประกัน MRTA ก่อนย้ายธนาคาร',
                      'MRTA Policy Surrender Refund Checklist',
                      '转贷前 MRTA 保险退保核对清单'
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-indigo-800/90 dark:text-indigo-300/90">
                    {mrtaAccounts.length > 0
                      ? tr(
                          `พบข้อมูล "${mrtaAccounts.map((a) => localizeKnownDefaultLabel(a.name, locale)).join(', ')}" ในระบบ — หากปิดบัญชีหรือ Refinance ก่อนครบอายุกรมธรรม์ สามารถติดต่อธนาคารเดิมเพื่อขอคืนเงินค่าเวนคืนประกัน MRTA ส่วนที่เหลือได้`,
                          `Found "${mrtaAccounts.map((a) => localizeKnownDefaultLabel(a.name, locale)).join(', ')}" — if closing or refinancing before the policy matures, contact your current bank to request the remaining MRTA surrender refund.`,
                          `检测到账户“${mrtaAccounts.map((a) => localizeKnownDefaultLabel(a.name, locale)).join('、')}”——如在保单到期前结清或转贷，可联系原银行申请退还剩余 MRTA 保费。`
                        )
                      : tr(
                          'หากเคยทำประกันชีวิตคุ้มครองสินเชื่อ (MRTA) กับธนาคารเดิม สามารถขอเวนคืนกรมธรรม์เพื่อรับเบี้ยประกันส่วนที่เหลือคืนได้เมื่อปิดยอดย้ายธนาคาร',
                          'If you purchased MRTA credit-life insurance with your current bank, you can surrender the policy for a prorated refund upon refinancing.',
                          '若您在原银行购买了 MRTA 房贷寿险，转贷结清后可申请退保以取回未到期保费。'
                        )}
                  </p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                    <input
                      type="checkbox"
                      checked={mrtaRefundChecked}
                      onChange={(e) => setMrtaRefundChecked(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-indigo-300 accent-indigo-600"
                    />
                    {tr(
                      'ตรวจสอบ/ยื่นเรื่องขอเวนคืนประกัน MRTA กับธนาคารเดิมเรียบร้อยแล้ว',
                      'Checked / submitted MRTA surrender refund request with previous bank',
                      '已向原银行核实或提交 MRTA 退保申请'
                    )}
                  </label>
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="apply-cycle-note"
              className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
            >
              {tr('หมายเหตุเพิ่มเติม (ไม่บังคับ)', 'Notes (Optional)', '备注（选填）')}
            </label>
            <input
              id="apply-cycle-note"
              type="text"
              maxLength={300}
              placeholder={tr(
                'เช่น ฟรีค่าประเมิน, จดจำนอง 1%, แถมประกันอัคคีภัย',
                'e.g. Free appraisal, 1% mortgage reg., free fire insurance',
                '例如：免评估费、1% 抵押登记费、赠送火灾保险'
              )}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-stone-50 px-3 py-2.5 text-[11px] text-stone-600 dark:bg-slate-800/60 dark:text-slate-300">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
            <span>
              {tr(
                `ประวัติการชำระงวดที่ 1–${parsedAtMonth} จะถูกเก็บไว้ครบถ้วนเหมือนเดิม ระบบจะอัปเดตตารางดอกเบี้ยตั้งแต่งวดที่ ${parsedAtMonth + 1} เป็นต้นไป และเลื่อนการนับถอยหลัง Refinance รอบถัดไปให้อัตโนมัติ`,
                `Payment history for installments #1–${parsedAtMonth} is preserved intact. New rates apply from installment #${parsedAtMonth + 1} onward, and your next Refinance countdown updates automatically.`,
                `第 1–${parsedAtMonth} 期的历史还款记录将完整保留。新利率自第 ${parsedAtMonth + 1} 期起生效，下次转贷倒计时也将自动更新。`
              )}
            </span>
          </div>

          {errorMsg && (
            <div className="animate-fade-in rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-interactive rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {tr('ยกเลิก', 'Cancel', '取消')}
            </button>
            <button
              type="submit"
              id="apply-cycle-confirm-btn"
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-[#2e624d] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 dark:from-emerald-600 dark:to-teal-600"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {tr('ยืนยันบันทึกและอัปเดตสัญญา', 'Confirm & Update Schedule', '确认保存并更新方案')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
