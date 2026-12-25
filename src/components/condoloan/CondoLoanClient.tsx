'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calculator,
  CloudCheck,
  CloudOff,
  HardDrive,
  Info,
  Landmark,
  Layers,
  LayoutDashboard,
  Paintbrush,
  Plus,
  Receipt,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Table2,
} from 'lucide-react';
import { formatMonthsToThaiDuration, getBangkokTodayIso } from '@/lib/condoloan/dates';
import {
  createDefaultHousingBenefitConfig,
  evaluateHousingBenefit,
  getEffectiveHousingBenefitConfig,
} from '@/lib/condoloan/benefit';
import {
  applyLoanCycleAction,
  calculatePortfolioProjection,
  MAIN_LOAN_ACCOUNT_ID,
} from '@/lib/condoloan/engine';
import {
  createDefaultMockState,
  createSubLoanTemplate,
} from '@/lib/condoloan/mock-data';
import {
  CONDOLOAN_STORAGE_KEY,
  exportExpensesToCsv,
  exportScheduleToCsv,
  MAX_SUB_LOANS,
  serializeBackupJson,
  serializeLoanWorkspaceRow,
  triggerTextDownload,
  validateAndNormalizeState,
} from '@/lib/condoloan/storage';
import type {
  ApplyLoanCycleInput,
  CondoExpense,
  CondoLoanState,
  HousingBenefitConfig,
  LoanConfig,
  PortfolioScheduleRow,
  ScheduleRow,
  SubLoanAccount,
  SubLoanCategory,
} from '@/lib/condoloan/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { DashboardTab } from './DashboardTab';
import { ExpensesTab } from './ExpensesTab';
import { formatThbCompact, LOAN_ACCOUNT_META } from './formatters';
import { HousingBenefitModal } from './HousingBenefitModal';
import { LoanSetupTab } from './LoanSetupTab';
import { PaymentModal, type PaymentModalTarget } from './PaymentModal';
import { PaymentTrackerTab } from './PaymentTrackerTab';
import { SimulatorTab } from './SimulatorTab';
import { FloatingToast } from '@/components/ui/MotionPrimitives';

export type CondoLoanTab = 'dashboard' | 'schedule' | 'simulator' | 'expenses' | 'setup';

interface CondoLoanClientProps {
  mode: 'preview' | 'authenticated';
  userId: string | null;
  condoloanSchema: string;
  supabaseReady: boolean;
  cloudLoadError: string | null;
  initialState: CondoLoanState | null;
  initialTodayIso: string;
  initialTab?: CondoLoanTab;
  initialAccountId?: string | null;
}

interface ToastState {
  tone: 'ok' | 'error';
  message: string;
}

function updateAccountInState(
  prev: CondoLoanState,
  accountId: string,
  updater: (data: {
    scheduledPayments: CondoLoanState['scheduledPayments'];
    adHocPayments: CondoLoanState['adHocPayments'];
  }) => {
    scheduledPayments: CondoLoanState['scheduledPayments'];
    adHocPayments: CondoLoanState['adHocPayments'];
  }
): CondoLoanState {
  if (accountId === MAIN_LOAN_ACCOUNT_ID) {
    const next = updater({
      scheduledPayments: prev.scheduledPayments,
      adHocPayments: prev.adHocPayments,
    });
    return {
      ...prev,
      scheduledPayments: next.scheduledPayments,
      adHocPayments: next.adHocPayments,
    };
  }
  const subLoans = prev.subLoans ?? [];
  const nextSubLoans = subLoans.map((sub) => {
    if (sub.id !== accountId) return sub;
    const next = updater({
      scheduledPayments: sub.scheduledPayments,
      adHocPayments: sub.adHocPayments,
    });
    return {
      ...sub,
      scheduledPayments: next.scheduledPayments,
      adHocPayments: next.adHocPayments,
    };
  });
  return {
    ...prev,
    subLoans: nextSubLoans,
  };
}

export function CondoLoanClient({
  mode,
  userId,
  condoloanSchema,
  supabaseReady,
  cloudLoadError,
  initialState,
  initialTodayIso,
  initialTab = 'dashboard',
  initialAccountId = null,
}: CondoLoanClientProps) {
  const storageKey = userId ? `${CONDOLOAN_STORAGE_KEY}:${userId}` : CONDOLOAN_STORAGE_KEY;

  const [state, setState] = useState<CondoLoanState>(
    () => initialState ?? createDefaultMockState()
  );
  const [isDemoData, setIsDemoData] = useState<boolean>(() => initialState === null);
  const [todayIso, setTodayIso] = useState<string>(initialTodayIso);
  const [setupKey, setSetupKey] = useState(0);
  const [setupDirty, setSetupDirty] = useState(false);
  const [activeTab, setActiveTab] = useState<CondoLoanTab>(initialTab);
  const [selectedAccountId, setSelectedAccountId] = useState<'all' | string>(() => {
    if (initialAccountId) return initialAccountId;
    const hasSubs = Boolean(initialState?.subLoans && initialState.subLoans.length > 0);
    return hasSubs ? 'all' : MAIN_LOAN_ACCOUNT_ID;
  });
  const [setupEditingAccountId, setSetupEditingAccountId] = useState<string>(() =>
    initialAccountId && initialAccountId !== 'all' ? initialAccountId : MAIN_LOAN_ACCOUNT_ID
  );
  const [modalTarget, setModalTarget] = useState<PaymentModalTarget | null>(null);
  const [benefitModalOpen, setBenefitModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncState, setSyncState] = useState<'local' | 'saving' | 'synced' | 'error'>(() => {
    if (mode === 'authenticated' && cloudLoadError) return 'error';
    if (mode === 'authenticated' && supabaseReady && initialState) return 'synced';
    return 'local';
  });
  const [syncErrorDetail, setSyncErrorDetail] = useState<string | null>(cloudLoadError);

  const stateRef = useRef<CondoLoanState>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const toastTimerRef = useRef<number | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestSyncSeqRef = useRef(0);

  const showToast = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ message, tone });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, tone === 'error' ? 5000 : 3500);
  }, []);

  // Keep Bangkok date fresh when PWA tab stays open across midnight
  useEffect(() => {
    const refreshToday = () => {
      const next = getBangkokTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshToday();
    };
    window.addEventListener('focus', refreshToday);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(refreshToday, 15 * 60 * 1000);
    return () => {
      window.removeEventListener('focus', refreshToday);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, []);

  // Hydrate from LocalStorage when no cloud workspace was loaded
  useEffect(() => {
    if (initialState !== null) return;
    const id = window.requestAnimationFrame(() => {
      try {
        const raw =
          localStorage.getItem(storageKey) ??
          (storageKey !== CONDOLOAN_STORAGE_KEY
            ? localStorage.getItem(CONDOLOAN_STORAGE_KEY)
            : null);
        if (!raw) return;
        const parsed = validateAndNormalizeState(JSON.parse(raw));
        if (parsed) {
          setState(parsed);
          stateRef.current = parsed;
          setIsDemoData(false);
          setSetupKey((k) => k + 1);
          if (!initialAccountId && parsed.subLoans && parsed.subLoans.length > 0) {
            setSelectedAccountId('all');
          }
        }
      } catch {
        // Ignore corrupt localStorage payload
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [initialState, storageKey, initialAccountId]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const syncToCloud = useCallback(
    (stamped: CondoLoanState, seq: number): Promise<boolean> => {
      if (mode !== 'authenticated' || !userId) {
        setSyncState('local');
        setSyncErrorDetail(null);
        return Promise.resolve(true);
      }

      const client = getSupabaseBrowserClient(condoloanSchema);
      if (!client) {
        setSyncState('local');
        setSyncErrorDetail(null);
        return Promise.resolve(true);
      }

      setSyncState('saving');
      setSyncErrorDetail(null);

      let succeeded = false;
      const run = async () => {
        try {
          const payload = serializeLoanWorkspaceRow(userId, stamped);
          const { error } = await client
            .from('loan_workspaces')
            .upsert(payload, { onConflict: 'user_id' });
          if (seq === latestSyncSeqRef.current) {
            if (error) {
              setSyncState('error');
              setSyncErrorDetail(error.message);
            } else {
              setSyncState('synced');
              setSyncErrorDetail(null);
              succeeded = true;
            }
          } else {
            succeeded = !error;
          }
        } catch (err) {
          if (seq === latestSyncSeqRef.current) {
            setSyncState('error');
            setSyncErrorDetail(
              err instanceof Error ? err.message : 'เชื่อมต่อ Supabase ไม่สำเร็จ'
            );
          }
        }
      };

      // Chain onto queue so older slow upserts can never overwrite newer edits
      syncQueueRef.current = syncQueueRef.current.then(run, run);
      return syncQueueRef.current.then(() => succeeded);
    },
    [mode, userId, condoloanSchema]
  );

  const persistState = useCallback(
    async (
      updater: CondoLoanState | ((prev: CondoLoanState) => CondoLoanState),
      successToast?: string,
      options?: { markAsRealData?: boolean }
    ) => {
      const current = stateRef.current;
      const next = typeof updater === 'function' ? updater(current) : updater;
      const stamped: CondoLoanState = {
        ...next,
        updatedAt: new Date().toISOString(),
      };

      stateRef.current = stamped;
      setState(stamped);
      if (options?.markAsRealData !== false) {
        setIsDemoData(false);
      }

      try {
        localStorage.setItem(storageKey, JSON.stringify(stamped));
      } catch {
        // Ignore quota errors
      }

      const seq = latestSyncSeqRef.current + 1;
      latestSyncSeqRef.current = seq;

      if (mode === 'authenticated' && userId && (supabaseReady || syncState === 'error')) {
        const ok = await syncToCloud(stamped, seq);
        if (ok) {
          if (successToast) showToast(successToast, 'ok');
        } else {
          showToast(
            'บันทึกไว้ในเบราว์เซอร์แล้ว แต่ซิงก์ขึ้นคลาวด์ไม่สำเร็จ กรุณากด "ลองซิงก์ใหม่"',
            'error'
          );
        }
      } else {
        setSyncState('local');
        if (successToast) showToast(successToast, 'ok');
      }
    },
    [mode, userId, supabaseReady, syncState, storageKey, syncToCloud, showToast]
  );

  const handleRetrySync = useCallback(async () => {
    const seq = latestSyncSeqRef.current + 1;
    latestSyncSeqRef.current = seq;
    const ok = await syncToCloud(stateRef.current, seq);
    if (ok) {
      setIsDemoData(false);
      showToast('ซิงก์ข้อมูลขึ้น Supabase สำเร็จแล้ว', 'ok');
    } else {
      showToast('ยังซิงก์ขึ้น Supabase ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตหรือ Schema', 'error');
    }
  }, [syncToCloud, showToast]);

  const updateUrlParams = useCallback((nextTab: CondoLoanTab, nextAccount: 'all' | string) => {
    try {
      const url = new URL(window.location.href);
      if (nextTab === 'dashboard') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', nextTab);
      }
      if (nextAccount === 'all' || nextAccount === MAIN_LOAN_ACCOUNT_ID) {
        url.searchParams.delete('account');
      } else {
        url.searchParams.set('account', nextAccount);
      }
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      // Ignore history restrictions
    }
  }, []);

  const portfolio = useMemo(
    () => calculatePortfolioProjection(state, todayIso),
    [state, todayIso]
  );

  const accounts = useMemo(
    () => portfolio.accounts.map((entry) => entry.account),
    [portfolio.accounts]
  );

  const hasSubLoans = accounts.length > 1;

  const effectiveSelectedAccountId: 'all' | string = useMemo(() => {
    if (!hasSubLoans) return MAIN_LOAN_ACCOUNT_ID;
    if (selectedAccountId === 'all') return 'all';
    if (accounts.some((a) => a.id === selectedAccountId)) return selectedAccountId;
    return 'all';
  }, [hasSubLoans, selectedAccountId, accounts]);

  const activeEntry = useMemo(() => {
    if (effectiveSelectedAccountId === 'all') return null;
    return (
      portfolio.accounts.find((e) => e.account.id === effectiveSelectedAccountId) ??
      portfolio.accounts[0]
    );
  }, [effectiveSelectedAccountId, portfolio.accounts]);

  const activeSummary = activeEntry ? activeEntry.projection.summary : portfolio.summary;

  const scopedScheduleRows: PortfolioScheduleRow[] = useMemo(() => {
    if (effectiveSelectedAccountId === 'all') return portfolio.rows;
    const entry = activeEntry ?? portfolio.accounts[0];
    return entry.projection.rows.map((row) => ({
      ...row,
      id: `${entry.account.id}:${row.id}`,
      accountId: entry.account.id,
      accountCategory: entry.account.category,
      accountName: entry.account.name,
    }));
  }, [effectiveSelectedAccountId, portfolio.rows, portfolio.accounts, activeEntry]);

  const referenceMonthlyInstallment = useMemo(() => {
    if (effectiveSelectedAccountId === 'all' && hasSubLoans) {
      return portfolio.summary.totalScheduledMonthlyPayment;
    }
    const entry = activeEntry ?? portfolio.accounts[0];
    return entry.projection.summary.nextDueRow &&
      entry.projection.summary.nextDueRow.scheduledPayment > 0
      ? entry.projection.summary.nextDueRow.scheduledPayment
      : entry.account.config.scheduledPayment;
  }, [effectiveSelectedAccountId, hasSubLoans, portfolio, activeEntry]);

  const benefitEvaluation = useMemo(
    () =>
      evaluateHousingBenefit({
        state,
        rows: scopedScheduleRows,
        summary: activeSummary,
        selectedAccountId: effectiveSelectedAccountId,
        referenceMonthlyInstallment,
        todayIso,
      }),
    [
      state,
      scopedScheduleRows,
      activeSummary,
      effectiveSelectedAccountId,
      referenceMonthlyInstallment,
      todayIso,
    ]
  );

  const navigateTab = useCallback(
    (nextTab: CondoLoanTab) => {
      if (nextTab === activeTab) return;
      if (activeTab === 'setup' && setupDirty) {
        const leave = window.confirm(
          'คุณมีการแก้ไขในหน้าตั้งค่าสินเชื่อที่ยังไม่ได้บันทึก ต้องการออกจากหน้านี้โดยไม่บันทึกใช่ไหม?'
        );
        if (!leave) return;
        setSetupDirty(false);
      }
      setActiveTab(nextTab);
      updateUrlParams(nextTab, effectiveSelectedAccountId);
    },
    [activeTab, setupDirty, updateUrlParams, effectiveSelectedAccountId]
  );

  const handleSelectAccount = useCallback(
    (nextAccountId: 'all' | string) => {
      if (activeTab === 'setup' && setupDirty) {
        const leave = window.confirm(
          'คุณมีการแก้ไขในหน้าตั้งค่าสินเชื่อที่ยังไม่ได้บันทึก ต้องการสลับบัญชีโดยไม่บันทึกใช่ไหม?'
        );
        if (!leave) return;
        setSetupDirty(false);
      }
      setSelectedAccountId(nextAccountId);
      if (nextAccountId !== 'all') {
        setSetupEditingAccountId(nextAccountId);
      }
      updateUrlParams(activeTab, nextAccountId);
    },
    [activeTab, setupDirty, updateUrlParams]
  );

  const openScheduledModal = useCallback((accountId: string, row: ScheduleRow) => {
    setModalTarget({
      mode: 'scheduled',
      accountId,
      row,
    });
  }, []);

  const openNewAdHocModal = useCallback(
    (preferredAccountId?: string) => {
      const targetAccountId =
        preferredAccountId ??
        (effectiveSelectedAccountId !== 'all'
          ? effectiveSelectedAccountId
          : portfolio.summary.highestRateAccount?.accountId ?? MAIN_LOAN_ACCOUNT_ID);
      setModalTarget({
        mode: 'adhoc',
        accountId: targetAccountId,
        defaultDate: todayIso,
      });
    },
    [effectiveSelectedAccountId, portfolio.summary.highestRateAccount, todayIso]
  );

  const openEditAdHocModal = useCallback((accountId: string, adHocId: string) => {
    const current = stateRef.current;
    const list =
      accountId === MAIN_LOAN_ACCOUNT_ID
        ? current.adHocPayments
        : current.subLoans?.find((s) => s.id === accountId)?.adHocPayments ?? [];
    const existing = list.find((a) => a.id === adHocId);
    if (!existing) return;
    setModalTarget({
      mode: 'adhoc',
      accountId,
      existing,
    });
  }, []);

  const getAccountName = useCallback((accountId: string): string => {
    if (accountId === MAIN_LOAN_ACCOUNT_ID) return 'สินเชื่อคอนโดหลัก';
    return (
      stateRef.current.subLoans?.find((s) => s.id === accountId)?.name ?? 'บัญชีเงินกู้ย่อย'
    );
  }, []);

  const handleSaveScheduled = useCallback(
    (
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
    ) => {
      const accLabel =
        (stateRef.current.subLoans?.length ?? 0) > 0 ? ` (${getAccountName(accountId)})` : '';
      void persistState((prev) => {
        let next = updateAccountInState(prev, accountId, (acc) => ({
          ...acc,
          scheduledPayments: {
            ...acc.scheduledPayments,
            [payload.installmentNumber]: {
              installmentNumber: payload.installmentNumber,
              isPaid: true,
              paidDate: payload.paidDate,
              totalPaid: payload.totalPaid,
              ...(payload.actualInterestPaid !== undefined &&
              payload.actualInterestPaid !== null
                ? { actualInterestPaid: payload.actualInterestPaid }
                : {}),
              note: payload.note,
            },
          },
        }));

        if (payload.benefitClaim) {
          const currentBenefit = getEffectiveHousingBenefitConfig(next);
          const nextOverrides = { ...currentBenefit.monthlyClaimOverrides };
          if (payload.benefitClaim.isClaimed) {
            delete nextOverrides[payload.benefitClaim.yearMonth];
          } else {
            nextOverrides[payload.benefitClaim.yearMonth] = false;
          }
          next = {
            ...next,
            housingBenefit: {
              ...currentBenefit,
              monthlyClaimOverrides: nextOverrides,
            },
          };
        }

        return next;
      }, `บันทึกการชำระงวดที่ ${payload.installmentNumber}${accLabel} และคำนวณยอดคงเหลือใหม่แล้ว`);
    },
    [persistState, getAccountName]
  );

  const handleSaveHousingBenefit = useCallback(
    (nextBenefit: HousingBenefitConfig) => {
      void persistState(
        (prev) => ({
          ...prev,
          housingBenefit: nextBenefit,
        }),
        'บันทึกการตั้งค่าสวัสดิการ ธ.ก.ส. และคำนวณยอดจ่ายเองสุทธิใหม่แล้ว'
      );
    },
    [persistState]
  );

  const handleToggleMonthlyBenefit = useCallback(
    (yearMonth: string, nextClaimed: boolean) => {
      void persistState(
        (prev) => {
          const currentBenefit = getEffectiveHousingBenefitConfig(prev);
          const nextOverrides = { ...currentBenefit.monthlyClaimOverrides };
          if (nextClaimed) {
            delete nextOverrides[yearMonth];
          } else {
            nextOverrides[yearMonth] = false;
          }
          return {
            ...prev,
            housingBenefit: {
              ...currentBenefit,
              monthlyClaimOverrides: nextOverrides,
            },
          };
        },
        nextClaimed
          ? 'เปิดรับสวัสดิการ ธ.ก.ส. ในงวดนี้แล้ว'
          : 'ปิดการรับสวัสดิการ ธ.ก.ส. ในงวดนี้แล้ว'
      );
    },
    [persistState]
  );

  const handleRecordAllDueThisCycle = useCallback(
    (items: Array<{ accountId: string; row: ScheduleRow }>) => {
      if (items.length === 0) return;
      void persistState((prev) => {
        let next = prev;
        for (const item of items) {
          if (item.row.installmentNumber === null) continue;
          const instNum = item.row.installmentNumber;
          const payDate = item.row.dueDate ?? todayIso;
          next = updateAccountInState(next, item.accountId, (acc) => ({
            ...acc,
            scheduledPayments: {
              ...acc.scheduledPayments,
              [instNum]: {
                installmentNumber: instNum,
                isPaid: true,
                paidDate: payDate,
                totalPaid: item.row.totalPaid,
                note: 'บันทึกจ่ายพร้อมกันทุกบัญชีตามค่างวด',
              },
            },
          }));
        }
        return next;
      }, `บันทึกการชำระตามค่างวดครบทั้ง ${items.length} บัญชีเรียบร้อยแล้ว`);
    },
    [persistState, todayIso]
  );

  const handleUnmarkScheduled = useCallback(
    (accountId: string, installmentNumber: number) => {
      const accLabel =
        (stateRef.current.subLoans?.length ?? 0) > 0 ? ` (${getAccountName(accountId)})` : '';
      void persistState(
        (prev) =>
          updateAccountInState(prev, accountId, (acc) => {
            const nextPayments = { ...acc.scheduledPayments };
            delete nextPayments[installmentNumber];
            return {
              ...acc,
              scheduledPayments: nextPayments,
            };
          }),
        `ยกเลิกสถานะชำระแล้วของงวดที่ ${installmentNumber}${accLabel} และคำนวณใหม่แล้ว`
      );
    },
    [persistState, getAccountName]
  );

  const handleSaveAdHoc = useCallback(
    (
      accountId: string,
      payload: {
        id?: string;
        paidDate: string;
        amount: number;
        actualInterestPaid?: number | null;
        note: string;
      }
    ) => {
      const accLabel =
        (stateRef.current.subLoans?.length ?? 0) > 0 ? ` (${getAccountName(accountId)})` : '';
      void persistState(
        (prev) =>
          updateAccountInState(prev, accountId, (acc) => {
            let nextAdHocs = [...acc.adHocPayments];
            const receiptField =
              payload.actualInterestPaid !== undefined && payload.actualInterestPaid !== null
                ? { actualInterestPaid: payload.actualInterestPaid }
                : {};
            if (payload.id) {
              nextAdHocs = nextAdHocs.map((a) =>
                a.id === payload.id
                  ? {
                      id: a.id,
                      paidDate: payload.paidDate,
                      amount: payload.amount,
                      ...receiptField,
                      note: payload.note,
                    }
                  : a
              );
            } else {
              nextAdHocs.push({
                id: `adhoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                paidDate: payload.paidDate,
                amount: payload.amount,
                ...receiptField,
                note: payload.note,
              });
            }
            return {
              ...acc,
              adHocPayments: nextAdHocs,
            };
          }),
        `บันทึกการโปะกลางเดือน${accLabel} และคำนวณดอกเบี้ยใหม่เรียบร้อยแล้ว`
      );
    },
    [persistState, getAccountName]
  );

  const handleDeleteAdHoc = useCallback(
    (accountId: string, id: string) => {
      void persistState(
        (prev) =>
          updateAccountInState(prev, accountId, (acc) => ({
            ...acc,
            adHocPayments: acc.adHocPayments.filter((a) => a.id !== id),
          })),
        'ลบรายการโปะกลางเดือนและคำนวณยอดใหม่แล้ว'
      );
    },
    [persistState]
  );

  const handleAddSubLoan = useCallback(
    (category: SubLoanCategory) => {
      const currentSubs = stateRef.current.subLoans ?? [];
      if (currentSubs.length >= MAX_SUB_LOANS) {
        showToast(`สามารถเพิ่มบัญชีเงินกู้ย่อยได้สูงสุด ${MAX_SUB_LOANS} บัญชี`, 'error');
        return;
      }
      const newSub = createSubLoanTemplate(category, stateRef.current.config, currentSubs);
      setSetupDirty(false);
      void persistState(
        (prev) => ({
          ...prev,
          subLoans: [...(prev.subLoans ?? []), newSub],
        }),
        `เพิ่มบัญชี "${newSub.name}" แล้ว กรุณาตรวจสอบวงเงินและดอกเบี้ยตามสัญญาจริง`
      );
      setSetupEditingAccountId(newSub.id);
      setSelectedAccountId('all');
      setActiveTab('setup');
      updateUrlParams('setup', 'all');
    },
    [persistState, showToast, updateUrlParams]
  );

  const handleSaveSubLoan = useCallback(
    (updated: SubLoanAccount) => {
      setSetupDirty(false);
      void persistState(
        (prev) => ({
          ...prev,
          subLoans: (prev.subLoans ?? []).map((s) => (s.id === updated.id ? updated : s)),
        }),
        `อัปเดตบัญชี "${updated.name}" และคำนวณตารางผ่อนใหม่แล้ว`
      );
    },
    [persistState]
  );

  const handleDeleteSubLoan = useCallback(
    (subLoanId: string) => {
      const targetName = getAccountName(subLoanId);
      setSetupDirty(false);
      void persistState((prev) => {
        const remaining = (prev.subLoans ?? []).filter((s) => s.id !== subLoanId);
        return {
          ...prev,
          ...(remaining.length > 0 ? { subLoans: remaining } : { subLoans: undefined }),
        };
      }, `ลบบัญชี "${targetName}" เรียบร้อยแล้ว`);
      setSetupEditingAccountId(MAIN_LOAN_ACCOUNT_ID);
      if (selectedAccountId === subLoanId) {
        setSelectedAccountId('all');
      }
    },
    [persistState, getAccountName, selectedAccountId]
  );

  const handleAddOrUpdateExpense = useCallback(
    (expense: Omit<CondoExpense, 'id'> & { id?: string }) => {
      const isEdit = Boolean(expense.id);
      void persistState((prev) => {
        const nextExpenses = expense.id
          ? prev.expenses.map((item) =>
              item.id === expense.id ? { ...expense, id: expense.id } : item
            )
          : [
              {
                ...expense,
                id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              },
              ...prev.expenses,
            ];
        return {
          ...prev,
          expenses: nextExpenses,
        };
      }, isEdit ? 'แก้ไขรายการค่าใช้จ่ายคอนโดเรียบร้อยแล้ว' : 'เพิ่มรายการค่าใช้จ่ายคอนโดเรียบร้อยแล้ว');
    },
    [persistState]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      void persistState(
        (prev) => ({
          ...prev,
          expenses: prev.expenses.filter((e) => e.id !== id),
        }),
        'ลบรายการค่าใช้จ่ายคอนโดแล้ว'
      );
    },
    [persistState]
  );

  const handleSaveConfig = useCallback(
    (nextConfig: LoanConfig) => {
      setSetupDirty(false);
      void persistState(
        (prev) => ({
          ...prev,
          config: nextConfig,
        }),
        'อัปเดตการตั้งค่าสินเชื่อหลักและคำนวณตารางผ่อนใหม่แล้ว'
      );
    },
    [persistState]
  );

  const handleApplyLoanCycle = useCallback(
    (input: ApplyLoanCycleInput) => {
      const actionLabel = input.actionType === 'refinance' ? 'Refinance' : 'Retention';
      setSetupDirty(false);
      void persistState(
        (prev) => applyLoanCycleAction(prev, input, todayIso),
        `บันทึกการทำ ${actionLabel} และอัปเดตตารางดอกเบี้ยรอบใหม่เรียบร้อยแล้ว`
      );
      setSetupKey((k) => k + 1);
    },
    [persistState, todayIso]
  );

  const handleDeleteLoanCycleEvent = useCallback(
    (eventId: string) => {
      void persistState((prev) => {
        const remaining = (prev.loanEvents ?? []).filter((ev) => ev.id !== eventId);
        return {
          ...prev,
          ...(remaining.length > 0 ? { loanEvents: remaining } : { loanEvents: undefined }),
        };
      }, 'ลบบันทึกประวัติรอบสัญญาแล้ว');
    },
    [persistState]
  );

  const handleStartFreshWorkspace = useCallback(() => {
    setSetupDirty(false);
    const freshEmpty: CondoLoanState = {
      version: 1,
      config: {
        ...stateRef.current.config,
        condoName: 'คอนโดของฉัน',
        startDate: todayIso,
        firstDueDate: null,
      },
      scheduledPayments: {},
      adHocPayments: [],
      housingBenefit: createDefaultHousingBenefitConfig({ startDate: todayIso }),
      expenses: [],
      updatedAt: new Date().toISOString(),
    };
    stateRef.current = freshEmpty;
    setState(freshEmpty);
    setSelectedAccountId(MAIN_LOAN_ACCOUNT_ID);
    setSetupEditingAccountId(MAIN_LOAN_ACCOUNT_ID);
    setSetupKey((k) => k + 1);
    navigateTab('setup');
    showToast('ล้างข้อมูลตัวอย่างแล้ว กรอกข้อมูลสินเชื่อจริงของคุณแล้วกดบันทึกได้เลย', 'ok');
  }, [todayIso, navigateTab, showToast]);

  const handleExportScheduleCsv = useCallback(() => {
    const csv = exportScheduleToCsv(
      effectiveSelectedAccountId === 'all' && hasSubLoans
        ? portfolio.rows
        : (activeEntry ?? portfolio.accounts[0]).projection.rows,
      benefitEvaluation.summary.isSubLoanOnlyView
        ? undefined
        : benefitEvaluation.rowBenefitMap
    );
    const suffix =
      effectiveSelectedAccountId === 'all' && hasSubLoans
        ? 'all-accounts'
        : effectiveSelectedAccountId;
    triggerTextDownload(
      csv,
      `condoloan-schedule-${suffix}-${todayIso}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast('ส่งออกตารางผ่อนชำระเป็นไฟล์ CSV เรียบร้อยแล้ว');
  }, [
    effectiveSelectedAccountId,
    hasSubLoans,
    portfolio.rows,
    portfolio.accounts,
    activeEntry,
    benefitEvaluation,
    todayIso,
    showToast,
  ]);

  const handleExportExpensesCsv = useCallback(() => {
    const csv = exportExpensesToCsv(state.expenses);
    triggerTextDownload(
      csv,
      `condoloan-expenses-${todayIso}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast('ส่งออกบันทึกค่าใช้จ่ายคอนโดเป็นไฟล์ CSV เรียบร้อยแล้ว');
  }, [state.expenses, todayIso, showToast]);

  const handleDownloadJsonBackup = useCallback(() => {
    const json = serializeBackupJson(state);
    triggerTextDownload(
      json,
      `condoloan-backup-${todayIso}.json`,
      'application/json;charset=utf-8'
    );
    showToast('ดาวน์โหลดไฟล์สำรองข้อมูล JSON เรียบร้อยแล้ว');
  }, [state, todayIso, showToast]);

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
        setSetupDirty(false);
        void persistState(validated, 'กู้คืนข้อมูลสินเชื่อจากไฟล์ JSON สำเร็จแล้ว');
        setSetupEditingAccountId(MAIN_LOAN_ACCOUNT_ID);
        setSelectedAccountId(
          validated.subLoans && validated.subLoans.length > 0 ? 'all' : MAIN_LOAN_ACCOUNT_ID
        );
        setSetupKey((k) => k + 1);
        const totalAccs = 1 + (validated.subLoans?.length ?? 0);
        return {
          ok: true,
          message: `กู้คืนข้อมูล "${validated.config.condoName}" (${totalAccs} บัญชี) เรียบร้อยแล้ว`,
        };
      } catch {
        return {
          ok: false,
          message: 'ไม่สามารถแปลงไฟล์ JSON ได้ กรุณาตรวจสอบไฟล์อีกครั้ง',
        };
      }
    },
    [persistState]
  );

  const handleResetMockData = useCallback(() => {
    setSetupDirty(false);
    const fresh = createDefaultMockState();
    void persistState(fresh, 'รีเซ็ตเป็นข้อมูลตัวอย่างเริ่มต้นเรียบร้อยแล้ว', {
      markAsRealData: false,
    });
    setIsDemoData(true);
    setSelectedAccountId(MAIN_LOAN_ACCOUNT_ID);
    setSetupEditingAccountId(MAIN_LOAN_ACCOUNT_ID);
    setSetupKey((k) => k + 1);
  }, [persistState]);

  const tabs: Array<{
    id: CondoLoanTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'ภาพรวม', icon: LayoutDashboard },
    { id: 'schedule', label: 'ตารางผ่อนชำระ', icon: Table2 },
    { id: 'simulator', label: 'จำลองโปะ / รีไฟแนนซ์', icon: Calculator },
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
            className="group inline-flex items-center gap-1 text-xs font-medium text-stone-500 transition-colors hover:text-[#3f7660] dark:text-slate-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
            กลับหน้าหลัก MyHub
          </Link>

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#3f7660] to-emerald-600 text-white shadow-md shadow-emerald-900/15 dark:from-emerald-600 dark:to-teal-600">
              <Landmark className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl dark:text-slate-50">
                CondoLoan Tracker
              </h1>
              <p className="text-xs text-stone-500 sm:text-sm dark:text-slate-400">
                {state.config.condoName} · ลดต้นลดดอกรายวัน (
                {state.config.dayCountBasis === 'actual' ? 'ฐาน 365/366 วัน' : 'ฐาน 365 วัน'})
                {hasSubLoans && ` · ${accounts.length} บัญชีเงินกู้`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {syncState === 'error' ? (
            <button
              type="button"
              onClick={() => void handleRetrySync()}
              title={syncErrorDetail ?? 'ซิงก์คลาวด์ไม่สำเร็จ กดเพื่อลองใหม่'}
              className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
            >
              <CloudOff className="h-3.5 w-3.5" />
              ซิงก์คลาวด์ไม่สำเร็จ · ลองใหม่
              <RefreshCw className="h-3 w-3" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200/80 bg-white/90 px-3 py-1.5 text-[11px] font-medium text-stone-600 shadow-2xs dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300">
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
          )}

          <button
            type="button"
            id="header-manage-benefit-btn"
            onClick={() => setBenefitModalOpen(true)}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-teal-200/90 bg-teal-50/85 px-3 py-2 text-xs font-semibold text-teal-800 shadow-2xs hover:bg-teal-100/80 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/50"
          >
            <Building2 className="h-3.5 w-3.5" />
            จัดการสวัสดิการ ธ.ก.ส.
          </button>

          <button
            type="button"
            id="header-adhoc-btn"
            onClick={() => openNewAdHocModal()}
            className="btn-interactive inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-900/15 hover:brightness-110 dark:from-emerald-700 dark:to-teal-600"
          >
            <Plus className="h-3.5 w-3.5" />
            โปะกลางเดือน
          </button>
        </div>
      </header>

      {/* Demo Data Banner */}
      {isDemoData && (
        <div className="animate-fade-in flex flex-col gap-3 rounded-2xl border border-sky-200/90 bg-sky-50/85 p-4 text-xs text-sky-950 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-100">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <div>
              <strong>กำลังแสดงข้อมูลตัวอย่าง (Demo Mode)</strong> —{' '}
              {mode === 'authenticated'
                ? 'ยังไม่มีข้อมูลสินเชื่อจริงในบัญชีคลาวด์ของคุณ สามารถทดลองดูภาพรวมหรือเริ่มกรอกสัญญาจริงได้เลย'
                : 'ระบบกำลังทำงานในโหมดพรีวิว ข้อมูลที่บันทึกจะเก็บไว้ในเบราว์เซอร์นี้'}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartFreshWorkspace}
              className="btn-interactive rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              เริ่มกรอกสินเชื่อจริง
            </button>
            <button
              type="button"
              onClick={() => navigateTab('setup')}
              className="btn-interactive rounded-xl border border-sky-300/80 bg-white/85 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-white dark:border-sky-700 dark:bg-slate-900 dark:text-sky-200"
            >
              แก้ไขจากตัวอย่าง
            </button>
          </div>
        </div>
      )}

      {/* Cloud Sync Error Detail Banner */}
      {syncState === 'error' && syncErrorDetail && (
        <div className="animate-fade-in flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-900 sm:flex-row sm:items-center sm:justify-between dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex items-start gap-2.5">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <strong>การเชื่อมต่อ Supabase ขัดข้อง:</strong> ข้อมูลล่าสุดยังปลอดภัยในเบราว์เซอร์นี้ ({syncErrorDetail})
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRetrySync()}
            className="btn-interactive inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            ลองซิงก์ขึ้นคลาวด์ใหม่
          </button>
        </div>
      )}

      {/* Floating Glass Toast Notification (Zero Layout Shift) */}
      <FloatingToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'ok'}
        onClose={() => setToast(null)}
      />

      {/* Amortization Warning */}
      {activeSummary.isAmortizationWarning && (
        <div className="animate-fade-in flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>คำเตือนค่างวดขั้นต่ำ:</strong> ค่างวดรายเดือนที่ตั้งไว้ยังไม่เพียงพอสำหรับตัดเงินต้นให้หมดภายใน 60 ปี (อาจน้อยกว่าดอกเบี้ยช่วงปีที่ 4 เป็นต้นไป) แนะนำให้ตรวจสอบค่างวดหรือวางแผน Refinance / โปะเพิ่ม
          </div>
        </div>
      )}

      {/* Term Exceeded Warning */}
      {activeSummary.isTermExceededWarning && (
        <div className="animate-fade-in flex items-start gap-3 rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>ค่างวดอาจผ่อนนานกว่าอายุสัญญา:</strong> คาดการณ์ปัจจุบันใช้เวลา{' '}
            <strong>{formatMonthsToThaiDuration(activeSummary.projectedTotalMonths)}</strong>{' '}
            ซึ่งเกินระยะเวลากู้ที่ตั้งไว้ ({formatMonthsToThaiDuration(activeSummary.termMonths)}) แนะนำใช้ปุ่มคำนวณค่างวด (PMT) ในหน้าตั้งค่า หรือวางแผนโปะ/รีไฟแนนซ์
          </div>
        </div>
      )}

      {/* Out-of-order / Unmarked earlier installment notice */}
      {activeSummary.hasOutOfOrderPaymentWarning && (
        <div className="animate-fade-in flex flex-col gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-800/60 dark:bg-amber-950/25 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              พบงวดผ่อนก่อนหน้าที่ยังไม่ได้บันทึกสถานะชำระแล้ว ทำให้ยอดดอกเบี้ย/เงินต้นในตารางคาดการณ์อาจต่างจากยอดจริงบนการ์ดภาพรวม
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigateTab('schedule')}
            className="btn-interactive shrink-0 self-start rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 sm:self-center dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
          >
            ตรวจสอบตารางผ่อน
          </button>
        </div>
      )}

      {/* Multi-Account Switcher Bar (shown whenever decoration / insurance accounts exist) */}
      {hasSubLoans && (
        <div
          role="region"
          aria-label="เลือกบัญชีเงินกู้"
          className="surface-card-warm no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl p-1.5"
        >
          <button
            type="button"
            id="account-filter-all"
            onClick={() => handleSelectAccount('all')}
            className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              effectiveSelectedAccountId === 'all'
                ? 'bg-stone-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900'
                : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            รวมทุกบัญชี ({accounts.length})
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${
                effectiveSelectedAccountId === 'all'
                  ? 'bg-white/15 text-white dark:bg-slate-900/15 dark:text-slate-900'
                  : 'bg-stone-200/70 text-stone-600 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              ฿{formatThbCompact(portfolio.summary.remainingPrincipal)}
            </span>
          </button>

          {portfolio.accounts.map(({ account, projection: accProj }) => {
            const meta = LOAN_ACCOUNT_META[account.category];
            const active = effectiveSelectedAccountId === account.id;
            return (
              <button
                key={account.id}
                type="button"
                id={`account-filter-${account.id}`}
                onClick={() => handleSelectAccount(account.id)}
                className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  active
                    ? meta.pillActiveClass
                    : 'text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {account.category === 'decoration' ? (
                  <Paintbrush className="h-3.5 w-3.5" />
                ) : account.category === 'insurance' ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <Landmark className="h-3.5 w-3.5" />
                )}
                <span>{account.name}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-stone-100 text-stone-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  ฿{formatThbCompact(accProj.summary.remainingPrincipal)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Navigation Tabs */}
      <nav
        aria-label="เมนู CondoLoan Tracker"
        className="surface-card-warm no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl p-1.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`condoloan-tab-${tab.id}`}
              type="button"
              onClick={() => navigateTab(tab.id)}
              className={`btn-interactive group inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold sm:text-sm ${
                active
                  ? 'bg-gradient-to-r from-[#3f7660] to-emerald-700 text-white shadow-sm shadow-emerald-900/15 dark:from-emerald-700 dark:to-teal-600'
                  : 'text-stone-600 hover:bg-stone-100/90 hover:text-stone-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-4 w-4 transition-transform duration-150 ${
                  active ? '' : 'group-hover:scale-110'
                }`}
              />
              {tab.label}
              {tab.id === 'setup' && setupDirty && (
                <span
                  className="h-2 w-2 rounded-full bg-amber-400"
                  title="มีการแก้ไขที่ยังไม่ได้บันทึก"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Tab View with Smooth Transition */}
      <div key={`${activeTab}-${effectiveSelectedAccountId}`} className="animate-tab-enter">
        {activeTab === 'dashboard' && (
          <DashboardTab
            selectedAccountId={effectiveSelectedAccountId}
            portfolio={portfolio}
            activeEntry={activeEntry}
            benefitEvaluation={benefitEvaluation}
            onSelectAccount={handleSelectAccount}
            onAddSubLoan={handleAddSubLoan}
            onRecordNextPayment={openScheduledModal}
            onRecordAllDueThisCycle={handleRecordAllDueThisCycle}
            onOpenAdHocModal={openNewAdHocModal}
            onOpenBenefitModal={() => setBenefitModalOpen(true)}
            onGoToSchedule={() => navigateTab('schedule')}
            onGoToSimulator={() => navigateTab('simulator')}
          />
        )}

        {activeTab === 'schedule' && (
          <PaymentTrackerTab
            rows={scopedScheduleRows}
            summary={activeSummary}
            benefitEvaluation={benefitEvaluation}
            showAccountColumn={effectiveSelectedAccountId === 'all' && hasSubLoans}
            onEditScheduled={openScheduledModal}
            onEditAdHoc={openEditAdHocModal}
            onOpenNewAdHoc={() => openNewAdHocModal()}
            onToggleMonthlyBenefit={handleToggleMonthlyBenefit}
            onOpenBenefitModal={() => setBenefitModalOpen(true)}
            onExportCsv={handleExportScheduleCsv}
          />
        )}

        {activeTab === 'simulator' && (
          <SimulatorTab
            state={state}
            accounts={accounts}
            selectedAccountId={effectiveSelectedAccountId}
            onSelectAccount={handleSelectAccount}
            highestRateAccount={portfolio.summary.highestRateAccount}
            todayIso={todayIso}
            onAddSubLoan={handleAddSubLoan}
            onApplyLoanCycle={handleApplyLoanCycle}
            onDeleteLoanCycleEvent={handleDeleteLoanCycleEvent}
          />
        )}

        {activeTab === 'expenses' && (
          <ExpensesTab
            expenses={state.expenses}
            totalLoanPaid={portfolio.summary.totalPaid}
            todayIso={todayIso}
            onAddOrUpdateExpense={handleAddOrUpdateExpense}
            onDeleteExpense={handleDeleteExpense}
            onExportExpensesCsv={handleExportExpensesCsv}
          />
        )}

        {activeTab === 'setup' && (
          <LoanSetupTab
            key={setupKey}
            config={state.config}
            subLoans={state.subLoans ?? []}
            editingAccountId={setupEditingAccountId}
            onSelectEditingAccount={setSetupEditingAccountId}
            onAddSubLoan={handleAddSubLoan}
            onDirtyChange={setSetupDirty}
            onSaveConfig={handleSaveConfig}
            onSaveSubLoan={handleSaveSubLoan}
            onDeleteSubLoan={handleDeleteSubLoan}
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
        state={state}
        accounts={accounts}
        todayIso={todayIso}
        onClose={() => setModalTarget(null)}
        onSaveScheduled={handleSaveScheduled}
        onUnmarkScheduled={handleUnmarkScheduled}
        onSaveAdHoc={handleSaveAdHoc}
        onDeleteAdHoc={handleDeleteAdHoc}
      />

      {/* BAAC Housing Benefit Management Modal */}
      <HousingBenefitModal
        isOpen={benefitModalOpen}
        config={benefitEvaluation.config}
        mainLoanConfig={state.config}
        mainScheduleRows={portfolio.accounts[0]?.projection.rows ?? []}
        todayIso={todayIso}
        onClose={() => setBenefitModalOpen(false)}
        onSave={handleSaveHousingBenefit}
      />
    </div>
  );
}
