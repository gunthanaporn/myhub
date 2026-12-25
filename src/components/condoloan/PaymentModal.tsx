'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, Calculator, ReceiptText, Trash2, Undo2, X } from 'lucide-react';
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
import type {
  AdHocPayment,
  CondoLoanState,
  LoanAccountDescriptor,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { formatBaht, formatPercent, formatThb, LOAN_ACCOUNT_META } from './formatters';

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

interface PaymentModalProps {
  target: PaymentModalTarget | null;
  state: CondoLoanState;
  accounts: LoanAccountDescriptor[];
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
}

export function PaymentModal({
  target,
  state,
  accounts,
  todayIso,
  onClose,
  onSaveScheduled,
  onUnmarkScheduled,
  onSaveAdHoc,
  onDeleteAdHoc,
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
      todayIso={todayIso}
      onClose={onClose}
      onSaveScheduled={onSaveScheduled}
      onUnmarkScheduled={onUnmarkScheduled}
      onSaveAdHoc={onSaveAdHoc}
      onDeleteAdHoc={onDeleteAdHoc}
    />
  );
}

function PaymentModalContent({
  target,
  state,
  accounts,
  todayIso,
  onClose,
  onSaveScheduled,
  onUnmarkScheduled,
  onSaveAdHoc,
  onDeleteAdHoc,
}: Omit<PaymentModalProps, 'target'> & { target: PaymentModalTarget }) {
  const [selectedAccountId, setSelectedAccountId] = useState(target.accountId);
  const canSwitchAccount =
    target.mode === 'adhoc' && !target.existing && accounts.length > 1;

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? accounts[0],
    [accounts, selectedAccountId]
  );

  const accountState = useMemo(
    () => toAccountLoanState(state, activeAccount.id) ?? state,
    [state, activeAccount.id]
  );

  const { config } = accountState;
  const existingScheduledOverride =
    target.mode === 'scheduled' && target.row.installmentNumber !== null
      ? accountState.scheduledPayments[target.row.installmentNumber]
      : undefined;

  const tierScheduledPayment =
    target.mode === 'scheduled' && target.row.installmentNumber !== null
      ? getScheduledPaymentForInstallment(config, target.row.installmentNumber)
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

  const benefitConfig = useMemo(() => getEffectiveHousingBenefitConfig(state), [state]);
  const isMainScheduled =
    target.mode === 'scheduled' && activeAccount.id === MAIN_LOAN_ACCOUNT_ID;
  const benefitMonth =
    target.mode === 'scheduled' ? getRowBenefitMonth(target.row) : '';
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parsedAmount = Number(amountInput);

  // Compute baseline preview (without interest override) to obtain exact previousPrincipal before this event
  const basePreview = useMemo(() => {
    if (!isValidIsoDate(paidDate) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return null;
    }
    if (target.mode === 'scheduled' && target.row.installmentNumber !== null) {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'scheduled',
          installmentNumber: target.row.installmentNumber,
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
  }, [target, accountState, todayIso, paidDate, parsedAmount]);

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
    if (target.mode === 'scheduled' && target.row.installmentNumber !== null) {
      return previewPaymentImpact(
        accountState,
        {
          mode: 'scheduled',
          installmentNumber: target.row.installmentNumber,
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
  }, [basePreview, validActualInterest, target, accountState, todayIso, paidDate, parsedAmount]);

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

    if (target.mode === 'scheduled' && target.row.installmentNumber !== null) {
      onSaveScheduled(activeAccount.id, {
        installmentNumber: target.row.installmentNumber,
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
        id: target.existing?.id,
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
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-modal-enter my-auto w-full max-w-lg rounded-3xl border border-stone-200/90 bg-white p-5 sm:p-6 shadow-2xl shadow-slate-900/25 dark:border-slate-800 dark:bg-slate-900">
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
                ? target.row.status === 'paid'
                  ? `แก้ไขการชำระ · งวดที่ ${target.row.installmentNumber}`
                  : `บันทึกการชำระ · งวดที่ ${target.row.installmentNumber}`
                : target.existing
                  ? 'แก้ไขการโปะกลางเดือน'
                  : 'บันทึกการโปะกลางเดือน (Ad-hoc)'}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
              {target.mode === 'scheduled'
                ? `วันครบกำหนด ${formatThaiDate(target.row.dueDate)} · ค่างวดปกติ ฿${formatThb(tierScheduledPayment)}`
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
                เลือกบัญชีเงินกู้ที่ต้องการโปะ
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {accounts.map((acc) => {
                  const meta = LOAN_ACCOUNT_META[acc.category];
                  const selected = acc.id === activeAccount.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setSelectedAccountId(acc.id);
                        setBankBalanceInput('');
                        setErrorMsg(null);
                      }}
                      className={`btn-interactive inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        selected
                          ? meta.pillActiveClass
                          : 'border border-stone-200 bg-stone-50/80 text-stone-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: selected ? '#ffffff' : meta.dotColor,
                        }}
                      />
                      {acc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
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

          {errorMsg && (
            <div className="animate-fade-in rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div>
              {target.mode === 'scheduled' &&
                target.row.status === 'paid' &&
                target.row.installmentNumber !== null &&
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
                        onUnmarkScheduled(activeAccount.id, target.row.installmentNumber!);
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
    </div>
  );
}
