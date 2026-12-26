'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  Download,
  HardDriveUpload,
  Laptop,
  Server,
} from 'lucide-react';
import { calculatePortfolioProjection } from '@/lib/condoloan/engine';
import type { CondoLoanState } from '@/lib/condoloan/types';
import { formatThb } from './formatters';

export interface SyncConflictInfo {
  localState: CondoLoanState;
  remoteState: CondoLoanState | null;
  localRevision: number | null;
  remoteRevision: number | null;
  remoteUpdatedAt: string | null;
}

interface SyncConflictModalProps {
  conflict: SyncConflictInfo | null;
  todayIso: string;
  resolving: boolean;
  onUseRemote: () => void;
  onForceLocal: () => void;
  onDownloadLocalBackup: () => void;
}

function formatDateTimeThai(iso: string | null | undefined): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function summarizeSnapshot(state: CondoLoanState | null, todayIso: string) {
  if (!state) return null;
  const proj = calculatePortfolioProjection(state, todayIso);
  const totalPaidEvents = proj.rows.filter((r) => r.status === 'paid').length;
  return {
    condoName: state.config.condoName,
    remainingPrincipal: proj.summary.remainingPrincipal,
    paidEventsCount: totalPaidEvents,
    accountsCount: proj.accounts.length,
    expensesCount: state.expenses.length,
    documentsCount: state.documents?.length ?? 0,
    updatedAt: state.updatedAt,
  };
}

export function SyncConflictModal({
  conflict,
  todayIso,
  resolving,
  onUseRemote,
  onForceLocal,
  onDownloadLocalBackup,
}: SyncConflictModalProps) {
  const localSummary = useMemo(
    () => (conflict ? summarizeSnapshot(conflict.localState, todayIso) : null),
    [conflict, todayIso]
  );
  const remoteSummary = useMemo(
    () => (conflict ? summarizeSnapshot(conflict.remoteState, todayIso) : null),
    [conflict, todayIso]
  );

  if (!conflict || !localSummary) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-conflict-modal-title"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="animate-modal-enter my-auto w-full max-w-2xl rounded-3xl border border-amber-300/90 bg-white p-5 sm:p-6 shadow-2xl shadow-slate-900/30 dark:border-amber-700/70 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h2
              id="sync-conflict-modal-title"
              className="text-base font-bold text-stone-900 dark:text-slate-100"
            >
              พบการแก้ไขข้อมูลจากอุปกรณ์อื่น (Sync Conflict)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600 dark:text-slate-300">
              ข้อมูลบนคลาวด์ถูกอัปเดตโดยอุปกรณ์อื่นระหว่างที่เปิดหน้านี้ค้างไว้ ระบบจึงหยุดการบันทึกอัตโนมัติเพื่อป้องกันข้อมูลสูญหาย กรุณาเลือกเวอร์ชันที่ต้องการเก็บไว้
            </p>
          </div>
        </div>

        {/* Side-by-side comparison */}
        <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
          {/* Local version */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-xs dark:border-slate-700 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-stone-900 dark:text-slate-100">
                <Laptop className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                ข้อมูลในเครื่องนี้ (Local)
              </span>
              {conflict.localRevision !== null && (
                <span className="rounded-full bg-stone-200/80 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                  Rev #{conflict.localRevision}
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
              แก้ไขเมื่อ {formatDateTimeThai(localSummary.updatedAt)}
            </div>
            <dl className="mt-3 space-y-1.5 tabular-nums text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500 dark:text-slate-400">เงินต้นคงเหลือ</dt>
                <dd className="font-bold text-stone-900 dark:text-slate-100">
                  ฿{formatThb(localSummary.remainingPrincipal, 2)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500 dark:text-slate-400">รายการชำระแล้ว</dt>
                <dd className="font-semibold text-stone-800 dark:text-slate-200">
                  {localSummary.paidEventsCount} รายการ
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-stone-500 dark:text-slate-400">บัญชี / ค่าใช้จ่าย / เอกสาร</dt>
                <dd className="font-semibold text-stone-800 dark:text-slate-200">
                  {localSummary.accountsCount} / {localSummary.expensesCount} /{' '}
                  {localSummary.documentsCount}
                </dd>
              </div>
            </dl>
          </div>

          {/* Remote cloud version */}
          <div className="rounded-2xl border border-teal-200/90 bg-teal-50/50 p-4 text-xs dark:border-teal-800/70 dark:bg-teal-950/25">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-teal-950 dark:text-teal-200">
                <Server className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                ข้อมูลล่าสุดบนคลาวด์ (Cloud)
              </span>
              {conflict.remoteRevision !== null && (
                <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-teal-800 dark:bg-teal-900/70 dark:text-teal-200">
                  Rev #{conflict.remoteRevision}
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-teal-800/80 dark:text-teal-300/80">
              อัปเดตเมื่อ {formatDateTimeThai(conflict.remoteUpdatedAt ?? remoteSummary?.updatedAt)}
            </div>
            {remoteSummary ? (
              <dl className="mt-3 space-y-1.5 tabular-nums text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-600 dark:text-slate-300">เงินต้นคงเหลือ</dt>
                  <dd className="font-bold text-teal-900 dark:text-teal-200">
                    ฿{formatThb(remoteSummary.remainingPrincipal, 2)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-600 dark:text-slate-300">รายการชำระแล้ว</dt>
                  <dd className="font-semibold text-stone-800 dark:text-slate-200">
                    {remoteSummary.paidEventsCount} รายการ
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-stone-600 dark:text-slate-300">บัญชี / ค่าใช้จ่าย / เอกสาร</dt>
                  <dd className="font-semibold text-stone-800 dark:text-slate-200">
                    {remoteSummary.accountsCount} / {remoteSummary.expensesCount} /{' '}
                    {remoteSummary.documentsCount}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-[11px] text-stone-500 dark:text-slate-400">
                ไม่สามารถแสดงรายละเอียดจากคลาวด์ได้
              </p>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-stone-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            disabled={resolving}
            onClick={onDownloadLocalBackup}
            className="btn-interactive inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            สำรองข้อมูลเครื่องนี้ (JSON) ก่อน
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              id="sync-conflict-force-local-btn"
              disabled={resolving}
              onClick={onForceLocal}
              className="btn-interactive inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              {resolving ? 'กำลังบันทึก...' : 'เขียนทับด้วยข้อมูลเครื่องนี้'}
            </button>
            <button
              type="button"
              id="sync-conflict-use-remote-btn"
              disabled={resolving || !conflict.remoteState}
              onClick={onUseRemote}
              className="btn-interactive inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              ใช้ข้อมูลล่าสุดจากคลาวด์ (แนะนำ)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
