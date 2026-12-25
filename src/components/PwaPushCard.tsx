'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Download,
  Send,
  Share,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_PUSH_PREFERENCES,
  type PushNotificationPreferences,
  type StoredPushSubscription,
} from '@/lib/notifications';
import { usePwa } from './PwaProvider';

interface PushApiState {
  mode: 'preview' | 'supabase';
  vapidConfigured: boolean;
  vapidPublicKey: string | null;
  tableReady: boolean;
  tableError?: string;
  subscriptions: StoredPushSubscription[];
  preferences: PushNotificationPreferences;
}

interface PwaPushCardProps {
  mode: 'preview' | 'authenticated';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PwaPushCard({ mode }: PwaPushCardProps) {
  const { isStandalone, isIOS, canInstall, swReady, swError, promptInstall } = usePwa();

  const [pushSupported, setPushSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    'default'
  );
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [apiState, setApiState] = useState<PushApiState | null>(null);
  const [prefs, setPrefs] = useState<PushNotificationPreferences>(DEFAULT_PUSH_PREFERENCES);
  const [busy, setBusy] = useState<'subscribe' | 'unsubscribe' | 'test' | 'prefs' | null>(
    null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPushState = useCallback(async () => {
    try {
      const res = await fetch('/api/push/subscription', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as PushApiState;
      setApiState(data);
      setPrefs(data.preferences);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const supported =
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;

    const frameId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      setPushSupported(supported);
      setPermission(supported ? Notification.permission : 'unsupported');
    });

    if (supported) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          if (!cancelled) {
            setCurrentEndpoint(sub?.endpoint ?? null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCurrentEndpoint(null);
          }
        });
    }

    fetch('/api/push/subscription', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<PushApiState>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setApiState(data);
          setPrefs(data.preferences);
        }
      })
      .catch(() => {
        // Ignore transient network errors
      });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  const isDeviceSubscribed = Boolean(
    currentEndpoint &&
      apiState?.subscriptions.some((sub) => sub.endpoint === currentEndpoint && sub.enabled)
  );

  const handleSubscribe = async () => {
    setErrorMsg(null);
    setNotice(null);

    if (mode === 'preview') {
      setErrorMsg('กรุณาเชื่อมต่อ Supabase กลางและเข้าสู่ระบบก่อนเปิดรับแจ้งเตือน');
      return;
    }
    if (!apiState?.vapidConfigured || !apiState.vapidPublicKey) {
      setErrorMsg(
        'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_VAPID_PUBLIC_KEY และ VAPID_PRIVATE_KEY ใน Environment Variables'
      );
      return;
    }
    if (!pushSupported) {
      setErrorMsg(
        isIOS && !isStandalone
          ? 'บน iPhone กรุณากดแชร์ → "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอน MyHub ก่อนเปิดแจ้งเตือน'
          : 'เบราว์เซอร์นี้ยังไม่รองรับ Web Push Notification'
      );
      return;
    }

    setBusy('subscribe');
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setErrorMsg(
          perm === 'denied'
            ? 'คุณปิดสิทธิ์แจ้งเตือนไว้ กรุณาเปิดอนุญาตในการตั้งค่าเบราว์เซอร์หรือ iPhone Settings → Notifications → MyHub'
            : 'ยังไม่ได้รับอนุญาตให้ส่งแจ้งเตือน'
        );
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(apiState.vapidPublicKey),
        });
      }

      const jsonSub = subscription.toJSON();
      const res = await fetch('/api/push/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: jsonSub,
          notifyCondoLoanDue: prefs.notifyCondoLoanDue,
          notifyCondoLoanDueDaysBefore: prefs.notifyCondoLoanDueDaysBefore,
          notifyCondoLoanRefinance: prefs.notifyCondoLoanRefinance,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'บันทึกข้อมูลการแจ้งเตือนไม่สำเร็จ');
      }

      setCurrentEndpoint(subscription.endpoint);
      await loadPushState();
      setNotice('เปิดรับแจ้งเตือนบนอุปกรณ์นี้เรียบร้อย! ลองกดปุ่ม "ส่งแจ้งเตือนทดสอบ" ได้เลย');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เปิดรับแจ้งเตือนไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const handleUnsubscribe = async (targetEndpoint?: string) => {
    setErrorMsg(null);
    setNotice(null);
    setBusy('unsubscribe');
    try {
      const endpointToDelete = targetEndpoint ?? currentEndpoint;
      if (!targetEndpoint && pushSupported) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe();
        }
        setCurrentEndpoint(null);
      }

      if (endpointToDelete) {
        await fetch('/api/push/subscription', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: endpointToDelete }),
        });
      }

      await loadPushState();
      setNotice('ปิดรับแจ้งเตือนสำหรับอุปกรณ์ดังกล่าวแล้ว');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ปิดรับแจ้งเตือนไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const handleSendTest = async () => {
    setErrorMsg(null);
    setNotice(null);
    setBusy('test');
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(currentEndpoint ? { endpoint: currentEndpoint } : {}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sent?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'ส่งการแจ้งเตือนทดสอบไม่สำเร็จ');
      }
      setNotice(
        `ส่งแจ้งเตือนทดสอบแล้ว (${data.sent ?? 1} อุปกรณ์) — แตะที่แจ้งเตือนเพื่อทดสอบเปิด CondoLoan`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ส่งแจ้งเตือนทดสอบไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const updatePreferences = async (next: PushNotificationPreferences) => {
    setPrefs(next);
    setErrorMsg(null);
    if (!apiState?.subscriptions.length) return;
    setBusy('prefs');
    try {
      const res = await fetch('/api/push/subscription', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || 'บันทึกการตั้งค่าไม่สำเร็จ');
      }
      setNotice('อัปเดตเงื่อนไขการแจ้งเตือน CondoLoan แล้ว');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตการตั้งค่าไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const needsIosHomeScreen = isIOS && !isStandalone;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
            <Smartphone className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ติดตั้งแอปมือถือ (Super-App PWA) & การแจ้งเตือนกลาง
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ติดตั้ง MyHub ไว้หน้าโฮม iPhone/Android เพียง 1 ไอคอน พร้อมแจ้งเตือนงวดผ่อนคอนโดและครบกำหนด Refinance
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-3 py-1 text-[11px] font-semibold sm:self-center ${
            isStandalone
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isStandalone ? 'bg-emerald-500' : 'bg-slate-400'
            }`}
          />
          {isStandalone ? 'กำลังเปิดแบบแอปเต็มจอ (PWA)' : 'กำลังเปิดในเบราว์เซอร์'}
        </span>
      </div>

      {/* Install section */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            ขั้นตอนติดตั้งลงหน้าจอโฮม
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              <Download className="h-3.5 w-3.5" />
              ติดตั้งแอป MyHub ทันที
            </button>
          )}
        </div>

        <div className="grid gap-2 text-xs text-slate-600 dark:text-slate-300 sm:grid-cols-2">
          <div className="rounded-lg bg-white/80 p-3 dark:bg-slate-900/60">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Share className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              iPhone / iPad (Safari)
            </div>
            <p className="mt-1 leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              แตะปุ่ม <strong>แชร์ (Share)</strong> ด้านล่างจอ → เลือก{' '}
              <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong> → เปิดแอปจากไอคอน{' '}
              <strong>MyHub</strong> เพื่อเปิดรับแจ้งเตือน
            </p>
          </div>
          <div className="rounded-lg bg-white/80 p-3 dark:bg-slate-900/60">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Download className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Android / Desktop (Chrome)
            </div>
            <p className="mt-1 leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              กดปุ่ม <strong>ติดตั้งแอป</strong> หรือเมนู ⋮ → <strong>ติดตั้งแอป</strong>{' '}
              (บน Android กดค้างไอคอน MyHub เพื่อใช้ทางลัดเข้า CondoLoan / Quick Notes ได้ทันที)
            </p>
          </div>
        </div>

        {swError && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            Service Worker: {swError}
          </p>
        )}
      </div>

      {/* Push Notifications Controls */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              การแจ้งเตือนบนมือถือ (Web Push)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              รันเช็กอัตโนมัติทุกวันเวลา 09:00 น. เวลาไทย — แตะแจ้งเตือนเพื่อเด้งเข้า CondoLoan โดยตรง
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDeviceSubscribed ? (
              <>
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-700 transition hover:bg-teal-100 disabled:opacity-50 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busy === 'test' ? 'กำลังส่ง...' : 'ส่งแจ้งเตือนทดสอบ'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleUnsubscribe()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  ปิดแจ้งเตือนเครื่องนี้
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleSubscribe}
                disabled={
                  busy !== null ||
                  mode === 'preview' ||
                  !swReady ||
                  !apiState?.vapidConfigured ||
                  !apiState?.tableReady
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" />
                {busy === 'subscribe' ? 'กำลังเปิดแจ้งเตือน...' : 'เปิดรับแจ้งเตือนบนอุปกรณ์นี้'}
              </button>
            )}
          </div>
        </div>

        {/* Helpful contextual callouts */}
        {needsIosHomeScreen && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              บน iPhone ระบบ iOS กำหนดให้ต้องกด <strong>เพิ่มไปยังหน้าจอโฮม</strong> แล้วเปิดหน้านี้ผ่านไอคอน{' '}
              <strong>MyHub</strong> บนหน้าโฮมก่อน จึงจะกดเปิดรับแจ้งเตือนได้ครับ
            </span>
          </div>
        )}

        {apiState && (!apiState.vapidConfigured || (mode === 'authenticated' && !apiState.tableReady)) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 space-y-1">
            <div className="font-semibold">ต้องตั้งค่าเพิ่มอีกเล็กน้อยก่อนเปิดแจ้งเตือน:</div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px]">
              {!apiState.tableReady && mode === 'authenticated' && (
                <li>
                  รันไฟล์ <code className="font-mono">supabase/05_push_notifications_schema.sql</code> ใน Supabase SQL Editor
                </li>
              )}
              {!apiState.vapidConfigured && (
                <li>
                  สร้าง VAPID key ด้วย <code className="font-mono">npx web-push generate-vapid-keys</code> แล้วใส่ค่า{' '}
                  <code className="font-mono">NEXT_PUBLIC_VAPID_PUBLIC_KEY</code> และ{' '}
                  <code className="font-mono">VAPID_PRIVATE_KEY</code> ใน Vercel Environment Variables
                </li>
              )}
            </ul>
          </div>
        )}

        {permission === 'denied' && (
          <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            สิทธิ์แจ้งเตือนถูกบล็อกไว้ในอุปกรณ์นี้ กรุณาไปเปิดอนุญาตแจ้งเตือนของ MyHub ใน Settings ของเบราว์เซอร์หรือ iPhone
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* CondoLoan reminder preferences */}
        <div className="rounded-xl border border-slate-200/80 p-4 dark:border-slate-800 space-y-3">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            เงื่อนไขแจ้งเตือน CondoLoan Tracker
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={prefs.notifyCondoLoanDue}
                disabled={busy === 'prefs'}
                onChange={(e) =>
                  void updatePreferences({
                    ...prefs,
                    notifyCondoLoanDue: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              แจ้งเตือนก่อนครบกำหนดจ่ายงวดผ่อนคอนโด (และวันครบกำหนด)
            </label>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">เตือนล่วงหน้า:</span>
              <select
                value={prefs.notifyCondoLoanDueDaysBefore}
                disabled={!prefs.notifyCondoLoanDue || busy === 'prefs'}
                onChange={(e) =>
                  void updatePreferences({
                    ...prefs,
                    notifyCondoLoanDueDaysBefore: Number(e.target.value),
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value={0}>เฉพาะวันครบกำหนด</option>
                <option value={1}>1 วัน</option>
                <option value={2}>2 วัน</option>
                <option value={3}>3 วัน (แนะนำ)</option>
                <option value={5}>5 วัน</option>
                <option value={7}>7 วัน</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={prefs.notifyCondoLoanRefinance}
              disabled={busy === 'prefs'}
              onChange={(e) =>
                void updatePreferences({
                  ...prefs,
                  notifyCondoLoanRefinance: e.target.checked,
                })
              }
              className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            แจ้งเตือนครบกำหนด 3 ปี Refinance / Retention (ล่วงหน้า 90, 60, 30, 7 วัน และวันครบกำหนด)
          </label>
        </div>

        {/* Registered devices list */}
        {apiState && apiState.subscriptions.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              อุปกรณ์ที่ลงทะเบียนรับแจ้งเตือนไว้ ({apiState.subscriptions.length})
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {apiState.subscriptions.map((sub) => {
                const isThisDevice = sub.endpoint === currentEndpoint;
                return (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                        <span>{sub.deviceLabel}</span>
                        {isThisDevice && (
                          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
                            เครื่องนี้
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {sub.lastNotifiedAt
                          ? `ส่งล่าสุด ${new Date(sub.lastNotifiedAt).toLocaleDateString('th-TH')}`
                          : 'พร้อมรับแจ้งเตือน'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUnsubscribe(sub.endpoint)}
                      disabled={busy !== null}
                      title="ลบอุปกรณ์นี้"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
