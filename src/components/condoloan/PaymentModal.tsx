'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Trash2, Undo2, X } from 'lucide-react';
import { formatThaiDate, getBangkokTodayIso, isValidIsoDate } from '@/lib/condoloan/dates';
import { calculatePeriodInterest, round2 } from '@/lib/condoloan/engine';
import type {
  AdHocPayment,
  LoanConfig,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { formatPercent, formatThb } from './formatters';

export type PaymentModalTarget =
  | {
      mode: 'scheduled';
      row: ScheduleRow;
      previousDate: string;
      previousBalance: number;
    }
  | {
      mode: 'adhoc';
      existing?: AdHocPayment;
      defaultDate?: string;
    };

interface PaymentModalProps {
  target: PaymentModalTarget | null;
  config: LoanConfig;
  onClose: () => void;
  onSaveScheduled: (payload: {
    installmentNumber: number;
    paidDate: string;
    totalPaid: number;
    note: string;
  }) => void;
  onUnmarkScheduled: (installmentNumber: number) => void;
  onSaveAdHoc: (payload: {
    id?: string;
    paidDate: string;
    amount: number;
    note: string;
  }) => void;
  onDeleteAdHoc: (id: string) => void;
}

export function PaymentModal({
  target,
  config,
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
          ? `sched-${target.row.installmentNumber}-${target.row.paidDate ?? 'unpaid'}-${target.row.totalPaid}`
          : `adhoc-${target.existing?.id ?? 'new'}`
      }
      target={target}
      config={config}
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
  config,
  onClose,
  onSaveScheduled,
  onUnmarkScheduled,
  onSaveAdHoc,
  onDeleteAdHoc,
}: Omit<PaymentModalProps, 'target'> & { target: PaymentModalTarget }) {
  const [paidDate, setPaidDate] = useState(() => {
    if (target.mode === 'scheduled') {
      return target.row.paidDate ?? target.row.dueDate ?? getBangkokTodayIso();
    }
    return target.existing?.paidDate ?? target.defaultDate ?? getBangkokTodayIso();
  });

  const [amountInput, setAmountInput] = useState(() => {
    if (target.mode === 'scheduled') {
      return String(
        target.row.status === 'paid' ? target.row.totalPaid : target.row.totalPaid
      );
    }
    return String(target.existing?.amount ?? 20_000);
  });

  const [note, setNote] = useState(() => {
    if (target.mode === 'scheduled') return target.row.note ?? '';
    return target.existing?.note ?? '';
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parsedAmount = Number(amountInput);

  const preview = useMemo(() => {
    if (target.mode !== 'scheduled') return null;
    if (!isValidIsoDate(paidDate) || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return null;
    }
    const { interest, effectiveAnnualRate, days } = calculatePeriodInterest(
      target.previousBalance,
      target.previousDate,
      paidDate < target.previousDate ? target.previousDate : paidDate,
      config.startDate,
      config.rateSchedule
    );
    const interestPaid = round2(Math.min(parsedAmount, interest));
    const principalPaid = round2(
      Math.min(target.previousBalance, Math.max(0, parsedAmount - interestPaid))
    );
    const remainingPrincipal = round2(Math.max(0, target.previousBalance - principalPaid));
    const extraPayment = Math.max(0, round2(parsedAmount - config.scheduledPayment));
    return {
      days,
      effectiveAnnualRate,
      interestPaid,
      principalPaid,
      remainingPrincipal,
      extraPayment,
    };
  }, [target, paidDate, parsedAmount, config]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isValidIsoDate(paidDate)) {
      setErrorMsg('กรุณาเลือกวันที่ชำระให้ถูกต้อง');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท');
      return;
    }

    if (target.mode === 'scheduled' && target.row.installmentNumber !== null) {
      onSaveScheduled({
        installmentNumber: target.row.installmentNumber,
        paidDate,
        totalPaid: round2(parsedAmount),
        note: note.trim(),
      });
      onClose();
      return;
    }

    if (target.mode === 'adhoc') {
      onSaveAdHoc({
        id: target.existing?.id,
        paidDate,
        amount: round2(parsedAmount),
        note: note.trim(),
      });
      onClose();
    }
  };

  const addQuickAmount = (delta: number) => {
    const base = target.mode === 'scheduled' ? config.scheduledPayment : 0;
    const current = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : base;
    setAmountInput(String(round2(current + delta)));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl shadow-slate-900/20 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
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
                ? `วันครบกำหนด ${formatThaiDate(target.row.dueDate)} · ค่างวดปกติ ฿${formatThb(config.scheduledPayment)}`
                : 'ระบบจะคำนวณดอกเบี้ยตามจำนวนวันจริงถึงวันที่โปะ และส่วนที่เหลือจะตัดเงินต้น 100% ทันที'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
                required
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                min="1"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Quick Amount Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {target.mode === 'scheduled' && (
              <button
                type="button"
                onClick={() => setAmountInput(String(config.scheduledPayment))}
                className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-600 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                ตามค่างวด (฿{formatThb(config.scheduledPayment)})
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
                className="rounded-lg border border-emerald-200/70 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-[#3f7660] transition hover:bg-emerald-100/70 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {target.mode === 'scheduled' ? `+฿${formatThb(val)}` : `฿${formatThb(val)}`}
              </button>
            ))}
          </div>

          {/* Live Calculation Preview (Scheduled Mode) */}
          {preview && (
            <div className="rounded-xl border border-stone-200/80 bg-stone-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center justify-between text-stone-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Calculator className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                  ประมาณการตัดยอดทันที
                </span>
                <span className="tabular-nums text-[11px] text-stone-500 dark:text-slate-400">
                  {preview.days} วัน · {formatPercent(preview.effectiveAnnualRate)}/ปี
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums">
                <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">ยอดโปะเพิ่ม</div>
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
              className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div>
              {target.mode === 'scheduled' &&
                target.row.status === 'paid' &&
                target.row.installmentNumber !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      onUnmarkScheduled(target.row.installmentNumber!);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    ยกเลิกสถานะชำระแล้ว
                  </button>
                )}
              {target.mode === 'adhoc' && target.existing && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAdHoc(target.existing!.id);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  ลบรายการโปะนี้
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="modal-save-payment-btn"
                className="rounded-xl bg-[#3f7660] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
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
