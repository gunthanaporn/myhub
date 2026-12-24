'use client';

import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  FileJson,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { isValidIsoDate } from '@/lib/condoloan/dates';
import { RATE_PRESETS } from '@/lib/condoloan/mock-data';
import type { InterestRateTier, LoanConfig } from '@/lib/condoloan/types';

interface LoanSetupTabProps {
  config: LoanConfig;
  onSaveConfig: (nextConfig: LoanConfig) => void;
  onExportScheduleCsv: () => void;
  onExportExpensesCsv: () => void;
  onDownloadJsonBackup: () => void;
  onRestoreJsonBackup: (jsonText: string) => { ok: boolean; message: string };
  onResetMockData: () => void;
}

export function LoanSetupTab({
  config,
  onSaveConfig,
  onExportScheduleCsv,
  onExportExpensesCsv,
  onDownloadJsonBackup,
  onRestoreJsonBackup,
  onResetMockData,
}: LoanSetupTabProps) {
  const [condoName, setCondoName] = useState(config.condoName);
  const [initialLoanAmount, setInitialLoanAmount] = useState(
    String(config.initialLoanAmount)
  );
  const [startDate, setStartDate] = useState(config.startDate);
  const [termYears, setTermYears] = useState(
    String(Math.max(1, Math.round(config.termMonths / 12)))
  );
  const [scheduledPayment, setScheduledPayment] = useState(
    String(config.scheduledPayment)
  );
  const [dueDay, setDueDay] = useState(String(config.dueDay));
  const [refinanceYears, setRefinanceYears] = useState(
    String(Math.max(1, Math.round(config.refinanceMilestoneMonths / 12)))
  );
  const [rateSchedule, setRateSchedule] = useState<InterestRateTier[]>(() =>
    config.rateSchedule.map((t) => ({ ...t }))
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applyPreset = (tiers: InterestRateTier[]) => {
    setRateSchedule(tiers.map((t, idx) => ({ ...t, id: `tier-${Date.now()}-${idx}` })));
    setErrorMsg(null);
  };

  const updateTier = (
    idx: number,
    patch: Partial<Pick<InterestRateTier, 'label' | 'fromMonth' | 'toMonth' | 'annualRate'>>
  ) => {
    setRateSchedule((prev) =>
      prev.map((tier, i) => (i === idx ? { ...tier, ...patch } : tier))
    );
  };

  const addTier = () => {
    const last = rateSchedule[rateSchedule.length - 1];
    const nextFrom = last ? (last.toMonth ? last.toMonth + 1 : last.fromMonth + 12) : 1;
    setRateSchedule((prev) => {
      const updated = prev.map((t, idx) =>
        idx === prev.length - 1 && t.toMonth === null
          ? { ...t, toMonth: Math.max(t.fromMonth, nextFrom - 1) }
          : t
      );
      return [
        ...updated,
        {
          id: `tier-${Date.now()}`,
          label: `ช่วงที่ ${updated.length + 1}`,
          fromMonth: nextFrom,
          toMonth: null,
          annualRate: 5.0,
        },
      ];
    });
  };

  const removeTier = (idx: number) => {
    if (rateSchedule.length <= 1) return;
    setRateSchedule((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(null);

    const loanAmt = Number(initialLoanAmount);
    const years = Math.round(Number(termYears));
    const payment = Number(scheduledPayment);
    const day = Math.round(Number(dueDay));
    const refiY = Math.round(Number(refinanceYears));

    if (!condoName.trim()) {
      setErrorMsg('กรุณาระบุชื่อโครงการคอนโด');
      return;
    }
    if (!Number.isFinite(loanAmt) || loanAmt < 10_000) {
      setErrorMsg('วงเงินกู้เริ่มต้นต้องไม่น้อยกว่า 10,000 บาท');
      return;
    }
    if (!isValidIsoDate(startDate)) {
      setErrorMsg('กรุณาเลือกวันที่เริ่มผ่อนให้ถูกต้อง');
      return;
    }
    if (!Number.isFinite(years) || years < 1 || years > 50) {
      setErrorMsg('ระยะเวลากู้ต้องอยู่ระหว่าง 1–50 ปี');
      return;
    }
    if (!Number.isFinite(payment) || payment < 500) {
      setErrorMsg('ค่างวดขั้นต่ำรายเดือนต้องไม่น้อยกว่า 500 บาท');
      return;
    }
    if (!Number.isFinite(day) || day < 1 || day > 31) {
      setErrorMsg('วันครบกำหนดชำระต้องอยู่ระหว่างวันที่ 1–31');
      return;
    }
    if (!Number.isFinite(refiY) || refiY < 1 || refiY > 30) {
      setErrorMsg('ระยะเวลาแจ้งเตือน Refinance ต้องอยู่ระหว่าง 1–30 ปี');
      return;
    }
    if (rateSchedule.length === 0) {
      setErrorMsg('กรุณาระบุช่วงอัตราดอกเบี้ยอย่างน้อย 1 ช่วง');
      return;
    }

    const sortedTiers = [...rateSchedule]
      .map((t, i) => ({
        ...t,
        label: t.label.trim() || `ช่วงที่ ${i + 1}`,
        fromMonth: Math.max(1, Math.round(Number(t.fromMonth) || 1)),
        toMonth:
          t.toMonth === null
            ? null
            : Math.max(1, Math.round(Number(t.toMonth) || 1)),
        annualRate: Number(t.annualRate),
      }))
      .sort((a, b) => a.fromMonth - b.fromMonth);

    for (let i = 0; i < sortedTiers.length; i += 1) {
      const tier = sortedTiers[i];
      if (!Number.isFinite(tier.annualRate) || tier.annualRate < 0 || tier.annualRate > 30) {
        setErrorMsg(`อัตราดอกเบี้ยของ "${tier.label}" ต้องอยู่ระหว่าง 0% – 30%`);
        return;
      }
      if (tier.toMonth !== null && tier.toMonth < tier.fromMonth) {
        setErrorMsg(`ช่วงงวดของ "${tier.label}" ไม่ถูกต้อง (งวดสิ้นสุดน้อยกว่างวดเริ่มต้น)`);
        return;
      }
      if (i > 0) {
        const prev = sortedTiers[i - 1];
        if (prev.toMonth === null || tier.fromMonth <= prev.toMonth) {
          setErrorMsg(
            `ช่วงงวดของ "${tier.label}" ทับซ้อนกับ "${prev.label}" กรุณาตรวจสอบลำดับงวด`
          );
          return;
        }
      }
    }

    onSaveConfig({
      condoName: condoName.trim(),
      initialLoanAmount: Math.round(loanAmt * 100) / 100,
      startDate,
      termMonths: years * 12,
      scheduledPayment: Math.round(payment * 100) / 100,
      dueDay: day,
      refinanceMilestoneMonths: refiY * 12,
      rateSchedule: sortedTiers,
    });
    setRateSchedule(sortedTiers);
    setSavedNotice('บันทึกการตั้งค่าสินเชื่อและคำนวณตารางผ่อนใหม่เรียบร้อยแล้ว');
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
        text: 'ไม่สามารถอ่านไฟล์ JSON ที่เลือกได้',
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        {/* Core Loan Parameters */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
            ข้อมูลสัญญาและเงื่อนไขสินเชื่อคอนโด
          </h2>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
            ปรับข้อมูลได้ตลอดเวลา ระบบจะคำนวณดอกเบี้ยลดต้นลดดอกรายวันใหม่ทั้งตารางให้อัตโนมัติ
          </p>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="setup-condo-name"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ชื่อโครงการคอนโด / เลขห้อง
              </label>
              <input
                id="setup-condo-name"
                type="text"
                required
                maxLength={120}
                value={condoName}
                onChange={(e) => setCondoName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-loan-amount"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                วงเงินกู้เริ่มต้น (บาท)
              </label>
              <input
                id="setup-loan-amount"
                type="number"
                step="1000"
                min="10000"
                required
                value={initialLoanAmount}
                onChange={(e) => setInitialLoanAmount(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-start-date"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                วันที่เริ่มกู้ / วันทำสัญญา
              </label>
              <input
                id="setup-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-term-years"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ระยะเวลากู้ (ปี) · {Math.max(1, Math.round(Number(termYears) || 0)) * 12} งวด
              </label>
              <input
                id="setup-term-years"
                type="number"
                min="1"
                max="50"
                required
                value={termYears}
                onChange={(e) => setTermYears(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-scheduled-payment"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ค่างวดขั้นต่ำรายเดือน (บาท)
              </label>
              <input
                id="setup-scheduled-payment"
                type="number"
                step="100"
                min="500"
                required
                value={scheduledPayment}
                onChange={(e) => setScheduledPayment(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-due-day"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                วันครบกำหนดชำระทุกเดือน (1–31)
              </label>
              <input
                id="setup-due-day"
                type="number"
                min="1"
                max="31"
                required
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="setup-refinance-years"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                แจ้งเตือนครบ Refinance / Retention (ปี)
              </label>
              <input
                id="setup-refinance-years"
                type="number"
                min="1"
                max="30"
                required
                value={refinanceYears}
                onChange={(e) => setRefinanceYears(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>
        </section>

        {/* Stepped Interest Rate Schedule */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
                ตารางอัตราดอกเบี้ยขั้นบันได (Interest Rate Schedule)
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                รองรับโปรดอกเบี้ยธนาคารไทย เช่น ปีที่ 1–3 คงที่/ขั้นบันได และปีที่ 4 เป็นต้นไป (MRR ลบส่วนลด)
              </p>
            </div>

            <button
              type="button"
              onClick={addTier}
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              เพิ่มช่วงดอกเบี้ย
            </button>
          </div>

          {/* Quick Thai Bank Presets */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-stone-400 dark:text-slate-500">
              รูปแบบแนะนำ:
            </span>
            {RATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.tiers)}
                title={preset.description}
                className="rounded-lg border border-stone-200 bg-stone-50/80 px-2.5 py-1 text-[11px] font-medium text-stone-600 transition hover:border-emerald-300 hover:text-[#3f7660] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:text-emerald-300"
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-2.5">
            {rateSchedule.map((tier, idx) => (
              <div
                key={tier.id}
                className="grid gap-3 rounded-xl border border-stone-200/70 bg-stone-50/60 p-3 sm:grid-cols-12 sm:items-end dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    ชื่อช่วงดอกเบี้ย
                  </label>
                  <input
                    type="text"
                    value={tier.label}
                    onChange={(e) => updateTier(idx, { label: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    ตั้งแต่งวดที่
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={tier.fromMonth}
                    onChange={(e) =>
                      updateTier(idx, { fromMonth: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    ถึงงวด (ว่าง=จบ)
                  </label>
                  <input
                    type="number"
                    min={tier.fromMonth}
                    placeholder="จนจบสัญญา"
                    value={tier.toMonth ?? ''}
                    onChange={(e) =>
                      updateTier(idx, {
                        toMonth:
                          e.target.value.trim() === ''
                            ? null
                            : Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-slate-400">
                    อัตราดอกเบี้ย (% ต่อปี)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={30}
                    value={tier.annualRate}
                    onChange={(e) =>
                      updateTier(idx, { annualRate: Number(e.target.value) || 0 })
                    }
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex justify-end sm:col-span-1">
                  <button
                    type="button"
                    disabled={rateSchedule.length <= 1}
                    onClick={() => removeTier(idx)}
                    aria-label="ลบช่วงดอกเบี้ย"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-xl bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {savedNotice && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              {savedNotice}
            </div>
          )}

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              id="setup-save-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#3f7660] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <Save className="h-4 w-4" />
              บันทึกการตั้งค่าและคำนวณใหม่
            </button>
          </div>
        </section>
      </form>

      {/* Data Export, Backup & Restore */}
      <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-bold text-stone-900 dark:text-slate-100">
          ส่งออกข้อมูล / สำรองและกู้คืน (Export &amp; Backup)
        </h2>
        <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
          ไฟล์ CSV รองรับภาษาไทยเปิดใน Excel ได้ทันที และไฟล์ JSON ใช้สำรองหรือย้ายข้อมูลข้ามเครื่อง
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={onExportScheduleCsv}
            className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#3f7660] dark:text-emerald-400" />
            ส่งออกตารางผ่อน (CSV)
          </button>

          <button
            type="button"
            onClick={onExportExpensesCsv}
            className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-sky-700 dark:text-sky-400" />
            ส่งออกค่าใช้จ่าย (CSV)
          </button>

          <button
            type="button"
            onClick={onDownloadJsonBackup}
            className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileJson className="h-4 w-4 text-amber-700 dark:text-amber-400" />
            สำรองข้อมูล (JSON)
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-4 w-4 text-stone-600 dark:text-slate-300" />
            กู้คืนข้อมูล (JSON)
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
            className={`mt-4 rounded-xl px-4 py-2.5 text-xs font-medium ${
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
            ต้องการเริ่มทดลองใหม่ด้วยข้อมูลตัวอย่างเริ่มต้น (วงเงิน 2,000,000 บาท)?
          </span>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              รีเซ็ตเป็นข้อมูลตัวอย่าง
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetMockData();
                  setConfirmReset(false);
                }}
                className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700"
              >
                ยืนยันรีเซ็ตข้อมูล
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 dark:border-slate-700 dark:text-slate-300"
              >
                ยกเลิก
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
