'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  CloudCheck,
  HardDrive,
  Landmark,
  LayoutDashboard,
  Plus,
  Receipt,
  Settings2,
  Table2,
} from 'lucide-react';
import { calculateLoanProjection } from '@/lib/condoloan/engine';
import { createDefaultMockState } from '@/lib/condoloan/mock-data';
import {
  CONDOLOAN_STORAGE_KEY,
  exportExpensesToCsv,
  exportScheduleToCsv,
  serializeBackupJson,
  triggerTextDownload,
  validateAndNormalizeState,
} from '@/lib/condoloan/storage';
import type {
  CondoExpense,
  CondoLoanState,
  LoanConfig,
  ScheduleRow,
} from '@/lib/condoloan/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { DashboardTab } from './DashboardTab';
import { ExpensesTab } from './ExpensesTab';
import { LoanSetupTab } from './LoanSetupTab';
import { PaymentModal, type PaymentModalTarget } from './PaymentModal';
import { PaymentTrackerTab } from './PaymentTrackerTab';
import { SimulatorTab } from './SimulatorTab';

type ActiveTab = 'dashboard' | 'schedule' | 'simulator' | 'expenses' | 'setup';

interface CondoLoanClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  condoloanSchema: string;
  supabaseReady: boolean;
  initialState: CondoLoanState | null;
  initialTodayIso: string;
}

export function CondoLoanClient({
  mode,
  userId,
  condoloanSchema,
  supabaseReady,
  initialState,
  initialTodayIso,
}: CondoLoanClientProps) {
  const [state, setState] = useState<CondoLoanState>(
    () => initialState ?? createDefaultMockState()
  );
  const [setupKey, setSetupKey] = useState(0);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [modalTarget, setModalTarget] = useState<PaymentModalTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<'local' | 'saving' | 'synced' | 'error'>(
    mode === 'authenticated' && supabaseReady && initialState ? 'synced' : 'local'
  );

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3500);
  }, []);

  // Hydrate from LocalStorage when no cloud workspace was loaded
  useEffect(() => {
    if (initialState !== null) return;
    const id = window.requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem(CONDOLOAN_STORAGE_KEY);
        if (!raw) return;
        const parsed = validateAndNormalizeState(JSON.parse(raw));
        if (parsed) {
          setState(parsed);
          setSetupKey((k) => k + 1);
        }
      } catch {
        // Ignore corrupt localStorage payload
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [initialState]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const persistState = useCallback(
    async (next: CondoLoanState) => {
      const stamped: CondoLoanState = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      setState(stamped);

      try {
        localStorage.setItem(CONDOLOAN_STORAGE_KEY, JSON.stringify(stamped));
      } catch {
        // Ignore quota errors
      }

      if (mode === 'authenticated' && userId && supabaseReady) {
        const client = getSupabaseBrowserClient(condoloanSchema);
        if (!client) return;
        setSyncState('saving');
        try {
          const { error } = await client.from('loan_workspaces').upsert(
            {
              user_id: userId,
              condo_name: stamped.config.condoName,
              initial_loan_amount: stamped.config.initialLoanAmount,
              start_date: stamped.config.startDate,
              term_months: stamped.config.termMonths,
              scheduled_payment: stamped.config.scheduledPayment,
              due_day: stamped.config.dueDay,
              refinance_milestone_months: stamped.config.refinanceMilestoneMonths,
              rate_schedule: stamped.config.rateSchedule,
              scheduled_payments: stamped.scheduledPayments,
              ad_hoc_payments: stamped.adHocPayments,
              expenses: stamped.expenses,
            },
            { onConflict: 'user_id' }
          );
          if (error) {
            setSyncState('error');
          } else {
            setSyncState('synced');
          }
        } catch {
          setSyncState('error');
        }
      } else {
        setSyncState('local');
      }
    },
    [mode, userId, supabaseReady, condoloanSchema]
  );

  const projection = useMemo(
    () => calculateLoanProjection(state, initialTodayIso),
    [state, initialTodayIso]
  );

  const openScheduledModal = useCallback(
    (row: ScheduleRow, rowIndex?: number) => {
      const idx =
        typeof rowIndex === 'number'
          ? rowIndex
          : projection.rows.findIndex((r) => r.id === row.id);
      const prevRow = idx > 0 ? projection.rows[idx - 1] : null;
      setModalTarget({
        mode: 'scheduled',
        row,
        previousDate: prevRow ? prevRow.effectiveDate : state.config.startDate,
        previousBalance: prevRow
          ? prevRow.remainingPrincipal
          : state.config.initialLoanAmount,
      });
    },
    [projection.rows, state.config.initialLoanAmount, state.config.startDate]
  );

  const openNewAdHocModal = useCallback(() => {
    setModalTarget({
      mode: 'adhoc',
      defaultDate: initialTodayIso,
    });
  }, [initialTodayIso]);

  const openEditAdHocModal = useCallback(
    (adHocId: string) => {
      const existing = state.adHocPayments.find((a) => a.id === adHocId);
      if (!existing) return;
      setModalTarget({
        mode: 'adhoc',
        existing,
      });
    },
    [state.adHocPayments]
  );

  const handleSaveScheduled = useCallback(
    (payload: {
      installmentNumber: number;
      paidDate: string;
      totalPaid: number;
      note: string;
    }) => {
      const next: CondoLoanState = {
        ...state,
        scheduledPayments: {
          ...state.scheduledPayments,
          [payload.installmentNumber]: {
            installmentNumber: payload.installmentNumber,
            isPaid: true,
            paidDate: payload.paidDate,
            totalPaid: payload.totalPaid,
            note: payload.note,
          },
        },
      };
      void persistState(next);
      showToast(`บันทึกการชำระงวดที่ ${payload.installmentNumber} และคำนวณยอดคงเหลือใหม่แล้ว`);
    },
    [state, persistState, showToast]
  );

  const handleUnmarkScheduled = useCallback(
    (installmentNumber: number) => {
      const nextPayments = { ...state.scheduledPayments };
      delete nextPayments[installmentNumber];
      void persistState({
        ...state,
        scheduledPayments: nextPayments,
      });
      showToast(`ยกเลิกสถานะชำระแล้วของงวดที่ ${installmentNumber} และคำนวณใหม่แล้ว`);
    },
    [state, persistState, showToast]
  );

  const handleSaveAdHoc = useCallback(
    (payload: { id?: string; paidDate: string; amount: number; note: string }) => {
      let nextAdHocs = [...state.adHocPayments];
      if (payload.id) {
        nextAdHocs = nextAdHocs.map((a) =>
          a.id === payload.id
            ? {
                ...a,
                paidDate: payload.paidDate,
                amount: payload.amount,
                note: payload.note,
              }
            : a
        );
      } else {
        nextAdHocs.push({
          id: `adhoc-${Date.now()}`,
          paidDate: payload.paidDate,
          amount: payload.amount,
          note: payload.note,
        });
      }
      void persistState({
        ...state,
        adHocPayments: nextAdHocs,
      });
      showToast('บันทึกการโปะกลางเดือนและคำนวณดอกเบี้ยใหม่เรียบร้อยแล้ว');
    },
    [state, persistState, showToast]
  );

  const handleDeleteAdHoc = useCallback(
    (id: string) => {
      void persistState({
        ...state,
        adHocPayments: state.adHocPayments.filter((a) => a.id !== id),
      });
      showToast('ลบรายการโปะกลางเดือนและคำนวณยอดใหม่แล้ว');
    },
    [state, persistState, showToast]
  );

  const handleAddOrUpdateExpense = useCallback(
    (expense: Omit<CondoExpense, 'id'> & { id?: string }) => {
      let nextExpenses: CondoExpense[];
      if (expense.id) {
        nextExpenses = state.expenses.map((item) =>
          item.id === expense.id ? { ...expense, id: expense.id } : item
        );
        showToast('แก้ไขรายการค่าใช้จ่ายคอนโดเรียบร้อยแล้ว');
      } else {
        nextExpenses = [
          {
            ...expense,
            id: `exp-${Date.now()}`,
          },
          ...state.expenses,
        ];
        showToast('เพิ่มรายการค่าใช้จ่ายคอนโดเรียบร้อยแล้ว');
      }
      void persistState({
        ...state,
        expenses: nextExpenses,
      });
    },
    [state, persistState, showToast]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      void persistState({
        ...state,
        expenses: state.expenses.filter((e) => e.id !== id),
      });
      showToast('ลบรายการค่าใช้จ่ายคอนโดแล้ว');
    },
    [state, persistState, showToast]
  );

  const handleSaveConfig = useCallback(
    (nextConfig: LoanConfig) => {
      void persistState({
        ...state,
        config: nextConfig,
      });
      showToast('อัปเดตการตั้งค่าสินเชื่อและคำนวณตารางผ่อนใหม่แล้ว');
    },
    [state, persistState, showToast]
  );

  const handleExportScheduleCsv = useCallback(() => {
    const csv = exportScheduleToCsv(projection.rows);
    triggerTextDownload(
      csv,
      `condoloan-schedule-${initialTodayIso}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast('ส่งออกตารางผ่อนชำระเป็นไฟล์ CSV เรียบร้อยแล้ว');
  }, [projection.rows, initialTodayIso, showToast]);

  const handleExportExpensesCsv = useCallback(() => {
    const csv = exportExpensesToCsv(state.expenses);
    triggerTextDownload(
      csv,
      `condoloan-expenses-${initialTodayIso}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast('ส่งออกบันทึกค่าใช้จ่ายคอนโดเป็นไฟล์ CSV เรียบร้อยแล้ว');
  }, [state.expenses, initialTodayIso, showToast]);

  const handleDownloadJsonBackup = useCallback(() => {
    const json = serializeBackupJson(state);
    triggerTextDownload(
      json,
      `condoloan-backup-${initialTodayIso}.json`,
      'application/json;charset=utf-8'
    );
    showToast('ดาวน์โหลดไฟล์สำรองข้อมูล JSON เรียบร้อยแล้ว');
  }, [state, initialTodayIso, showToast]);

  const handleRestoreJsonBackup = useCallback(
    (jsonText: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(jsonText);
        const validated = validateAndNormalizeState(parsed);
        if (!validated) {
          return {
            ok: false,
            message: 'รูปแบบไฟล์ JSON ไม่ถูกต้อง หรือข้อมูลสินเชื่อไม่ครบถ้วน',
          };
        }
        void persistState(validated);
        setSetupKey((k) => k + 1);
        showToast('กู้คืนข้อมูลสินเชื่อจากไฟล์ JSON สำเร็จแล้ว');
        return {
          ok: true,
          message: `กู้คืนข้อมูล "${validated.config.condoName}" เรียบร้อยแล้ว`,
        };
      } catch {
        return {
          ok: false,
          message: 'ไม่สามารถแปลงไฟล์ JSON ได้ กรุณาตรวจสอบไฟล์อีกครั้ง',
        };
      }
    },
    [persistState, showToast]
  );

  const handleResetMockData = useCallback(() => {
    const fresh = createDefaultMockState();
    void persistState(fresh);
    setSetupKey((k) => k + 1);
    showToast('รีเซ็ตเป็นข้อมูลตัวอย่างเริ่มต้นเรียบร้อยแล้ว');
  }, [persistState, showToast]);

  const tabs: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'ภาพรวม', icon: LayoutDashboard },
    { id: 'schedule', label: 'ตารางผ่อนชำระ', icon: Table2 },
    { id: 'simulator', label: 'จำลองการโปะ', icon: Calculator },
    { id: 'expenses', label: 'ค่าใช้จ่ายคอนโด', icon: Receipt },
    { id: 'setup', label: 'ตั้งค่าสินเชื่อ', icon: Settings2 },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 transition hover:text-[#3f7660] dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับหน้าหลัก MyHub
          </Link>

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#3f7660]/12 text-[#3f7660] dark:bg-emerald-500/15 dark:text-emerald-300">
              <Landmark className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl dark:text-slate-50">
                CondoLoan Tracker
              </h1>
              <p className="text-xs text-stone-500 sm:text-sm dark:text-slate-400">
                {state.config.condoName} · ระบบจัดการและติดตามการผ่อนคอนโด (ลดต้นลดดอกรายวัน)
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/80 bg-white px-3 py-1.5 text-[11px] font-medium text-stone-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            {syncState === 'synced' ? (
              <>
                <CloudCheck className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                ซิงก์คลาวด์แล้ว
              </>
            ) : syncState === 'saving' ? (
              <>
                <CloudCheck className="h-3.5 w-3.5 animate-pulse text-sky-600" />
                กำลังซิงก์...
              </>
            ) : (
              <>
                <HardDrive className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                บันทึกอัตโนมัติในเบราว์เซอร์
              </>
            )}
          </span>

          <button
            type="button"
            id="header-adhoc-btn"
            onClick={openNewAdHocModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#3f7660] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
          >
            <Plus className="h-3.5 w-3.5" />
            โปะกลางเดือน
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-200"
        >
          {toast}
        </div>
      )}

      {/* Amortization Warning */}
      {projection.summary.isAmortizationWarning && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>คำเตือนค่างวดขั้นต่ำ:</strong> ค่างวดรายเดือนที่ตั้งไว้ยังไม่เพียงพอสำหรับตัดเงินต้นให้หมดภายใน 60 ปี (อาจน้อยกว่าดอกเบี้ยช่วงปีที่ 4 เป็นต้นไป) แนะนำให้ตรวจสอบค่างวดหรือวางแผน Refinance / โปะเพิ่ม
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav
        aria-label="เมนู CondoLoan Tracker"
        className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-stone-200/80 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-slate-800 dark:bg-slate-900"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`condoloan-tab-${tab.id}`}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                active
                  ? 'bg-[#3f7660] text-white shadow-xs dark:bg-emerald-700'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Active Tab View */}
      <div>
        {activeTab === 'dashboard' && (
          <DashboardTab
            config={state.config}
            projection={projection}
            onRecordNextPayment={(row) => openScheduledModal(row)}
            onOpenAdHocModal={openNewAdHocModal}
            onGoToSchedule={() => setActiveTab('schedule')}
            onGoToSimulator={() => setActiveTab('simulator')}
          />
        )}

        {activeTab === 'schedule' && (
          <PaymentTrackerTab
            projection={projection}
            onEditScheduled={(row, idx) => openScheduledModal(row, idx)}
            onEditAdHoc={openEditAdHocModal}
            onOpenNewAdHoc={openNewAdHocModal}
            onExportCsv={handleExportScheduleCsv}
          />
        )}

        {activeTab === 'simulator' && (
          <SimulatorTab state={state} todayIso={initialTodayIso} />
        )}

        {activeTab === 'expenses' && (
          <ExpensesTab
            expenses={state.expenses}
            totalLoanPaid={projection.summary.totalPaid}
            onAddOrUpdateExpense={handleAddOrUpdateExpense}
            onDeleteExpense={handleDeleteExpense}
            onExportExpensesCsv={handleExportExpensesCsv}
          />
        )}

        {activeTab === 'setup' && (
          <LoanSetupTab
            key={setupKey}
            config={state.config}
            onSaveConfig={handleSaveConfig}
            onExportScheduleCsv={handleExportScheduleCsv}
            onExportExpensesCsv={handleExportExpensesCsv}
            onDownloadJsonBackup={handleDownloadJsonBackup}
            onRestoreJsonBackup={handleRestoreJsonBackup}
            onResetMockData={handleResetMockData}
          />
        )}
      </div>

      {/* Shared Payment / Ad-Hoc Modal */}
      <PaymentModal
        target={modalTarget}
        config={state.config}
        onClose={() => setModalTarget(null)}
        onSaveScheduled={handleSaveScheduled}
        onUnmarkScheduled={handleUnmarkScheduled}
        onSaveAdHoc={handleSaveAdHoc}
        onDeleteAdHoc={handleDeleteAdHoc}
      />
    </div>
  );
}
