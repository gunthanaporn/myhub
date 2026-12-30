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
import { useLanguage } from './LanguageProvider';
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
  const { tr, intlLocale } = useLanguage();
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
      setErrorMsg(
        tr(
          'กรุณาเชื่อมต่อ Supabase กลางและเข้าสู่ระบบก่อนเปิดรับแจ้งเตือน',
          'Please connect central Supabase and sign in before enabling notifications.',
          '请先连接中心 Supabase 并登录，再开启推送通知。'
        )
      );
      return;
    }
    if (!apiState?.vapidConfigured || !apiState.vapidPublicKey) {
      setErrorMsg(
        tr(
          'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_VAPID_PUBLIC_KEY และ VAPID_PRIVATE_KEY ใน Environment Variables',
          'NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not configured in Environment Variables.',
          '尚未在环境变量中配置 NEXT_PUBLIC_VAPID_PUBLIC_KEY 和 VAPID_PRIVATE_KEY。'
        )
      );
      return;
    }
    if (!pushSupported) {
      setErrorMsg(
        isIOS && !isStandalone
          ? tr(
              'บน iPhone กรุณากดแชร์ → "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอน MyHub ก่อนเปิดแจ้งเตือน',
              'On iPhone, tap Share → "Add to Home Screen", then open MyHub from the Home Screen icon before enabling notifications.',
              '在 iPhone 上，请点击“分享”→“添加到主屏幕”，然后从主屏幕的 MyHub 图标打开再启用通知。'
            )
          : tr(
              'เบราว์เซอร์นี้ยังไม่รองรับ Web Push Notification',
              'This browser does not support Web Push Notifications.',
              '当前浏览器不支持 Web 推送通知。'
            )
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
            ? tr(
                'คุณปิดสิทธิ์แจ้งเตือนไว้ กรุณาเปิดอนุญาตในการตั้งค่าเบราว์เซอร์หรือ iPhone Settings → Notifications → MyHub',
                'Notification permission is blocked. Enable it in browser settings or iPhone Settings → Notifications → MyHub.',
                '通知权限已被阻止，请在浏览器设置或 iPhone 设置 → 通知 → MyHub 中允许通知。'
              )
            : tr(
                'ยังไม่ได้รับอนุญาตให้ส่งแจ้งเตือน',
                'Notification permission was not granted.',
                '未授予通知权限。'
              )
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
        throw new Error(
          data.error ||
            tr(
              'บันทึกข้อมูลการแจ้งเตือนไม่สำเร็จ',
              'Failed to save push notification subscription.',
              '保存通知订阅失败。'
            )
        );
      }

      setCurrentEndpoint(subscription.endpoint);
      await loadPushState();
      setNotice(
        tr(
          'เปิดรับแจ้งเตือนบนอุปกรณ์นี้เรียบร้อย! ลองกดปุ่ม "ส่งแจ้งเตือนทดสอบ" ได้เลย',
          'Notifications are enabled on this device! Try clicking "Send Test Notification".',
          '已在此设备开启通知！现在可以点击“发送测试通知”体验。'
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr(
              'เปิดรับแจ้งเตือนไม่สำเร็จ',
              'Failed to enable notifications.',
              '开启通知失败。'
            )
      );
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
      setNotice(
        tr(
          'ปิดรับแจ้งเตือนสำหรับอุปกรณ์ดังกล่าวแล้ว',
          'Notifications have been disabled for that device.',
          '已关闭该设备的推送通知。'
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr(
              'ปิดรับแจ้งเตือนไม่สำเร็จ',
              'Failed to disable notifications.',
              '关闭通知失败。'
            )
      );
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
        throw new Error(
          data.error ||
            tr(
              'ส่งการแจ้งเตือนทดสอบไม่สำเร็จ',
              'Failed to send test notification.',
              '发送测试通知失败。'
            )
        );
      }
      const sentCount = data.sent ?? 1;
      setNotice(
        tr(
          `ส่งแจ้งเตือนทดสอบแล้ว (${sentCount} อุปกรณ์) — แตะที่แจ้งเตือนเพื่อทดสอบเปิด CondoLoan`,
          `Test notification sent (${sentCount} device${sentCount > 1 ? 's' : ''}) — tap it to test opening CondoLoan.`,
          `测试通知已发送（${sentCount} 台设备）— 点击通知即可测试打开 CondoLoan。`
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr(
              'ส่งแจ้งเตือนทดสอบไม่สำเร็จ',
              'Failed to send test notification.',
              '发送测试通知失败。'
            )
      );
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
        throw new Error(
          data.error ||
            tr(
              'บันทึกการตั้งค่าไม่สำเร็จ',
              'Failed to save notification settings.',
              '保存通知设置失败。'
            )
        );
      }
      setNotice(
        tr(
          'อัปเดตเงื่อนไขการแจ้งเตือน CondoLoan แล้ว',
          'Updated CondoLoan notification preferences.',
          '已更新 CondoLoan 提醒规则。'
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr(
              'อัปเดตการตั้งค่าไม่สำเร็จ',
              'Failed to update notification preferences.',
              '更新通知设置失败。'
            )
      );
    } finally {
      setBusy(null);
    }
  };

  const needsIosHomeScreen = isIOS && !isStandalone;

  return (
    <section className="surface-card rounded-2xl p-6 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
            <Smartphone className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tr(
                'ติดตั้งแอปมือถือ (Super-App PWA) & การแจ้งเตือนกลาง',
                'Mobile App (Super-App PWA) & Central Notifications',
                '移动应用（Super-App PWA）与统一通知'
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'ติดตั้ง MyHub ไว้หน้าโฮม iPhone/Android เพียง 1 ไอคอน พร้อมแจ้งเตือนงวดผ่อนคอนโดและครบกำหนด Refinance',
                'Install MyHub as a single Home Screen app on iPhone/Android with condo installment and refinance alerts.',
                '将 MyHub 安装为 iPhone/Android 主屏幕图标，接收房贷还款与转贷提醒。'
              )}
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
          {isStandalone
            ? tr('กำลังเปิดแบบแอปเต็มจอ (PWA)', 'Running as installed PWA', '正在以独立应用 (PWA) 运行')
            : tr('กำลังเปิดในเบราว์เซอร์', 'Running in browser', '正在浏览器中运行')}
        </span>
      </div>

      {/* Install section */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {tr('ขั้นตอนติดตั้งลงหน้าจอโฮม', 'How to Install on Home Screen', '添加到主屏幕步骤')}
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              <Download className="h-3.5 w-3.5" />
              {tr('ติดตั้งแอป MyHub ทันที', 'Install MyHub Now', '立即安装 MyHub')}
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
              {tr('แตะปุ่ม', 'Tap', '点击底部')}{' '}
              <strong>{tr('แชร์ (Share)', 'Share', '分享 (Share)')}</strong>{' '}
              {tr('ด้านล่างจอ → เลือก', '→ select', '→ 选择')}{' '}
              <strong>{tr('เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)', 'Add to Home Screen', '添加到主屏幕 (Add to Home Screen)')}</strong>{' '}
              {tr('→ เปิดแอปจากไอคอน', '→ open from the', '→ 从')}{' '}
              <strong>MyHub</strong>{' '}
              {tr('เพื่อเปิดรับแจ้งเตือน', 'icon to enable notifications.', '图标打开即可开启通知。')}
            </p>
          </div>
          <div className="rounded-lg bg-white/80 p-3 dark:bg-slate-900/60">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Download className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Android / Desktop (Chrome)
            </div>
            <p className="mt-1 leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
              {tr('กดปุ่ม', 'Click', '点击')}{' '}
              <strong>{tr('ติดตั้งแอป', 'Install', '安装应用')}</strong>{' '}
              {tr('หรือเมนู ⋮ →', 'or menu ⋮ →', '或菜单 ⋮ →')}{' '}
              <strong>{tr('ติดตั้งแอป', 'Install app', '安装应用')}</strong>{' '}
              {tr(
                '(บน Android กดค้างไอคอน MyHub เพื่อใช้ทางลัดเข้า CondoLoan / Quick Notes ได้ทันที)',
                '(On Android, long-press the MyHub icon for quick shortcuts to CondoLoan / Quick Notes.)',
                '（在 Android 上长按 MyHub 图标即可快速进入 CondoLoan / 快捷笔记。）'
              )}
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
              {tr('การแจ้งเตือนบนมือถือ (Web Push)', 'Mobile Push Notifications (Web Push)', '移动推送通知（Web Push）')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'รันเช็กอัตโนมัติทุกวันเวลา 09:00 น. เวลาไทย — แตะแจ้งเตือนเพื่อเด้งเข้า CondoLoan โดยตรง',
                'Checked daily at 09:00 ICT — tap any alert to jump straight into CondoLoan.',
                '每天泰国时间 09:00 自动检查 — 点击通知即可直达 CondoLoan。'
              )}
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
                  {busy === 'test'
                    ? tr('กำลังส่ง...', 'Sending...', '发送中...')
                    : tr('ส่งแจ้งเตือนทดสอบ', 'Send Test Notification', '发送测试通知')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleUnsubscribe()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-300 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  {tr('ปิดแจ้งเตือนเครื่องนี้', 'Disable on This Device', '关闭此设备通知')}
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
                {busy === 'subscribe'
                  ? tr('กำลังเปิดแจ้งเตือน...', 'Enabling...', '开启中...')
                  : tr('เปิดรับแจ้งเตือนบนอุปกรณ์นี้', 'Enable on This Device', '在此设备开启通知')}
              </button>
            )}
          </div>
        </div>

        {/* Helpful contextual callouts */}
        {needsIosHomeScreen && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {tr('บน iPhone ระบบ iOS กำหนดให้ต้องกด', 'On iPhone, iOS requires tapping', '在 iPhone 上，iOS 要求先点击')}{' '}
              <strong>{tr('เพิ่มไปยังหน้าจอโฮม', 'Add to Home Screen', '添加到主屏幕')}</strong>{' '}
              {tr('แล้วเปิดหน้านี้ผ่านไอคอน', 'and opening this page from the', '并从主屏幕的')}{' '}
              <strong>MyHub</strong>{' '}
              {tr('บนหน้าโฮมก่อน จึงจะกดเปิดรับแจ้งเตือนได้ครับ', 'icon before notifications can be enabled.', '图标打开此页面，然后才能启用通知。')}
            </span>
          </div>
        )}

        {apiState && (!apiState.vapidConfigured || (mode === 'authenticated' && !apiState.tableReady)) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 space-y-1">
            <div className="font-semibold">
              {tr(
                'ต้องตั้งค่าเพิ่มอีกเล็กน้อยก่อนเปิดแจ้งเตือน:',
                'Additional setup required before enabling notifications:',
                '启用通知前还需完成以下设置：'
              )}
            </div>
            <ul className="list-disc list-inside space-y-0.5 text-[11px]">
              {!apiState.tableReady && mode === 'authenticated' && (
                <li>
                  {tr('รันไฟล์', 'Run', '请在 Supabase SQL Editor 中运行')}{' '}
                  <code className="font-mono">supabase/05_push_notifications_schema.sql</code>{' '}
                  {tr('ใน Supabase SQL Editor', 'in Supabase SQL Editor', '')}
                </li>
              )}
              {!apiState.vapidConfigured && (
                <li>
                  {tr('สร้าง VAPID key ด้วย', 'Generate VAPID keys using', '运行')}{' '}
                  <code className="font-mono">npx web-push generate-vapid-keys</code>{' '}
                  {tr('แล้วใส่ค่า', 'and set', '生成 VAPID 密钥，并在 Vercel 环境变量中配置')}{' '}
                  <code className="font-mono">NEXT_PUBLIC_VAPID_PUBLIC_KEY</code>{' '}
                  {tr('และ', 'and', '与')}{' '}
                  <code className="font-mono">VAPID_PRIVATE_KEY</code>{' '}
                  {tr('ใน Vercel Environment Variables', 'in Vercel Environment Variables', '')}
                </li>
              )}
            </ul>
          </div>
        )}

        {permission === 'denied' && (
          <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            {tr(
              'สิทธิ์แจ้งเตือนถูกบล็อกไว้ในอุปกรณ์นี้ กรุณาไปเปิดอนุญาตแจ้งเตือนของ MyHub ใน Settings ของเบราว์เซอร์หรือ iPhone',
              'Notifications are blocked on this device. Please allow MyHub notifications in your browser or iPhone Settings.',
              '此设备已阻止通知权限，请在浏览器或 iPhone 设置中允许 MyHub 通知。'
            )}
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
            {tr('เงื่อนไขแจ้งเตือน CondoLoan Tracker', 'CondoLoan Tracker Alert Rules', 'CondoLoan Tracker 提醒规则')}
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
              {tr(
                'แจ้งเตือนก่อนครบกำหนดจ่ายงวดผ่อนคอนโด, ต่ออายุค่าส่วนกลาง/ประกัน และสวัสดิการ ธ.ก.ส.',
                'Remind before condo installment due dates, common fee/insurance renewals, and BAAC housing benefit claims.',
                '在房贷月供到期、物业费/保险续费及 BAAC 购房补贴报销前提醒。'
              )}
            </label>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {tr('เตือนล่วงหน้า:', 'Lead time:', '提前提醒：')}
              </span>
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
                <option value={0}>{tr('เฉพาะวันครบกำหนด', 'Due date only', '仅到期当天')}</option>
                <option value={1}>{tr('1 วัน', '1 day', '1 天')}</option>
                <option value={2}>{tr('2 วัน', '2 days', '2 天')}</option>
                <option value={3}>{tr('3 วัน (แนะนำ)', '3 days (Recommended)', '3 天（推荐）')}</option>
                <option value={5}>{tr('5 วัน', '5 days', '5 天')}</option>
                <option value={7}>{tr('7 วัน', '7 days', '7 天')}</option>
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
            {tr(
              'แจ้งเตือนครบกำหนด Refinance / Retention (90, 60, 30, 7, 0 วัน) และก่อนดอกเบี้ยปรับขั้น (30, 7 วัน)',
              'Remind for Refinance / Retention milestones (90, 60, 30, 7, 0 days) and rate step-ups (30, 7 days).',
              '提醒转贷/续约降息节点（提前 90、60、30、7、0 天）及阶梯利率上调（提前 30、7 天）。'
            )}
          </label>
        </div>

        {/* Registered devices list */}
        {apiState && apiState.subscriptions.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {tr(
                `อุปกรณ์ที่ลงทะเบียนรับแจ้งเตือนไว้ (${apiState.subscriptions.length})`,
                `Registered Devices (${apiState.subscriptions.length})`,
                `已注册设备 (${apiState.subscriptions.length})`
              )}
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
                            {tr('เครื่องนี้', 'This device', '当前设备')}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {sub.lastNotifiedAt
                          ? tr(
                              `ส่งล่าสุด ${new Date(sub.lastNotifiedAt).toLocaleDateString(intlLocale)}`,
                              `Last sent ${new Date(sub.lastNotifiedAt).toLocaleDateString(intlLocale)}`,
                              `上次发送 ${new Date(sub.lastNotifiedAt).toLocaleDateString(intlLocale)}`
                            )
                          : tr('พร้อมรับแจ้งเตือน', 'Ready to receive alerts', '已就绪')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUnsubscribe(sub.endpoint)}
                      disabled={busy !== null}
                      title={tr('ลบอุปกรณ์นี้', 'Remove this device', '移除此设备')}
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
