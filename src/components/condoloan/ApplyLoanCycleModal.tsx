'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatThaiDate } from '@/lib/condoloan/dates';
import type {
  ApplyLoanCycleInput,
  LoanAccountDescriptor,
  LoanCycleActionType,
} from '@/lib/condoloan/types';
import { formatThb, LOAN_ACCOUNT_META } from './formatters';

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
      setErrorMsg('กรุณาเลือกบัญชีอย่างน้อย 1 บัญชี');
      return;
    }
    if (!Number.isFinite(atMonth) || atMonth < 1 || atMonth > 600) {
      setErrorMsg('งวดที่เริ่มเปลี่ยนอัตราดอกเบี้ยต้องอยู่ระหว่าง 1–600');
      return;
    }
    if (!Number.isFinite(promoRate) || promoRate < 0 || promoRate > 30) {
      setErrorMsg('อัตราดอกเบี้ยโปรใหม่ต้องอยู่ระหว่าง 0% – 30%');
      return;
    }
    if (!Number.isFinite(promoMonths) || promoMonths < 1 || promoMonths > 600) {
      setErrorMsg('ระยะเวลาโปรใหม่ต้องอยู่ระหว่าง 1–600 เดือน');
      return;
    }
    if (!Number.isFinite(postRate) || postRate < 0 || postRate > 30) {
      setErrorMsg('อัตราดอกเบี้ยหลังหมดโปรต้องอยู่ระหว่าง 0% – 30%');
      return;
    }
    if (!Number.isFinite(upfrontFee) || upfrontFee < 0) {
      setErrorMsg('ค่าใช้จ่ายดำเนินการต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป');
      return;
    }
    if (
      newSched !== null &&
      (!Number.isFinite(newSched) || newSched < 100 || newSched > 50_000_000)
    ) {
      setErrorMsg('ค่างวดรายเดือนใหม่ไม่ถูกต้อง (หรือเว้นว่างไว้หากใช้ค่างวดเดิม)');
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
                  ? 'บันทึกการทำ Refinance จริง (ย้ายธนาคาร)'
                  : 'บันทึกการทำ Retention จริง (ขอลดดอกเบี้ยธนาคารเดิม)'}
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                มีผลตั้งแต่งวดที่ {parsedAtMonth + 1} · ยอดเงินต้นคาดการณ์ ฿
                {formatThb(draft.balanceAtRefinance)} ({formatThaiDate(draft.refinanceDate)})
              </p>
            </div>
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
          {/* Account selector when multiple accounts exist */}
          {accounts.length > 1 && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-slate-300">
                บัญชีที่จะอัปเดตตารางดอกเบี้ยรอบใหม่
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const meta = LOAN_ACCOUNT_META[acc.category];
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
                      {acc.name}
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
                {isRefinance ? 'ชื่อธนาคารใหม่ (ไม่บังคับ)' : 'ชื่อธนาคารเดิม (ไม่บังคับ)'}
              </label>
              <input
                id="apply-cycle-bank"
                type="text"
                maxLength={80}
                placeholder={
                  isRefinance
                    ? 'เช่น ธอส., กรุงศรี, กรุงไทย, กสิกรไทย'
                    : 'เช่น ธนาคารเดิม (Retention รอบที่ 2)'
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
                เริ่มมีผลหลังจบงวดที่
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
                อัตราดอกเบี้ยใหม่เริ่มงวดที่ {parsedAtMonth + 1}
              </p>
            </div>

            <div>
              <label
                htmlFor="apply-cycle-promo-months"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ระยะเวลาโปรใหม่ (เดือน)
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
                ตั้งแจ้งเตือน Refinance รอบถัดไป ณ งวดที่ {parsedAtMonth + parsedPromoMonths}
              </p>
            </div>

            <div>
              <label
                htmlFor="apply-cycle-promo-rate"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ดอกเบี้ยโปรใหม่ (%/ปี)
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
                ดอกเบี้ยหลังหมดโปร (%/ปี)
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
                ค่าใช้จ่ายดำเนินการรวม (บาท)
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
                ค่างวดใหม่รายเดือน (ไม่บังคับ)
              </label>
              <input
                id="apply-cycle-new-payment"
                type="number"
                step="100"
                min={100}
                placeholder="เว้นว่าง = ใช้ค่างวดเดิม"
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
                บันทึกค่าดำเนินการ <strong>฿{formatThb(parsedFee)}</strong> ลงแท็บ &ldquo;ค่าใช้จ่ายคอนโด&rdquo; อัตโนมัติ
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
                    Checklist เวนคืนประกัน MRTA ก่อนย้ายธนาคาร
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-indigo-800/90 dark:text-indigo-300/90">
                    {mrtaAccounts.length > 0
                      ? `พบข้อมูล "${mrtaAccounts.map((a) => a.name).join(', ')}" ในระบบ — หากปิดบัญชีหรือ Refinance ก่อนครบอายุกรมธรรม์ สามารถติดต่อธนาคารเดิมเพื่อขอคืนเงินค่าเวนคืนประกัน MRTA ส่วนที่เหลือได้`
                      : 'หากเคยทำประกันชีวิตคุ้มครองสินเชื่อ (MRTA) กับธนาคารเดิม สามารถขอเวนคืนกรมธรรม์เพื่อรับเบี้ยประกันส่วนที่เหลือคืนได้เมื่อปิดยอดย้ายธนาคาร'}
                  </p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                    <input
                      type="checkbox"
                      checked={mrtaRefundChecked}
                      onChange={(e) => setMrtaRefundChecked(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-indigo-300 accent-indigo-600"
                    />
                    ตรวจสอบ/ยื่นเรื่องขอเวนคืนประกัน MRTA กับธนาคารเดิมเรียบร้อยแล้ว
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
              หมายเหตุเพิ่มเติม (ไม่บังคับ)
            </label>
            <input
              id="apply-cycle-note"
              type="text"
              maxLength={300}
              placeholder="เช่น ฟรีค่าประเมิน, จดจำนอง 1%, แถมประกันอัคคีภัย"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-stone-50 px-3 py-2.5 text-[11px] text-stone-600 dark:bg-slate-800/60 dark:text-slate-300">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
            <span>
              ประวัติการชำระงวดที่ 1–{parsedAtMonth} จะถูกเก็บไว้ครบถ้วนเหมือนเดิม ระบบจะอัปเดตตารางดอกเบี้ยตั้งแต่งวดที่{' '}
              {parsedAtMonth + 1} เป็นต้นไป และเลื่อนการนับถอยหลัง Refinance รอบถัดไปให้อัตโนมัติ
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
              ยกเลิก
            </button>
            <button
              type="submit"
              id="apply-cycle-confirm-btn"
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-[#2e624d] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 dark:from-emerald-600 dark:to-teal-600"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              ยืนยันบันทึกและอัปเดตสัญญา
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
