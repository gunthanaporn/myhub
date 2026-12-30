import * as webpush from 'web-push';
import { trLocale, type Locale } from '../i18n/types.ts';

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface WebPushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushDeliveryResult {
  ok: boolean;
  gone: boolean;
  statusCode?: number;
  error?: string;
}

let configuredKeyPair: string | null = null;

export function getVapidConfig(): VapidConfig {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
  const ownerEmail = process.env.MYHUB_OWNER_EMAIL?.split(',')[0]?.trim();
  const rawSubject = process.env.VAPID_SUBJECT?.trim();
  const subject =
    rawSubject ||
    (ownerEmail ? `mailto:${ownerEmail}` : 'mailto:myhub@example.com');

  return { publicKey, privateKey, subject };
}

export function isVapidConfigured(): boolean {
  const { publicKey, privateKey } = getVapidConfig();
  return Boolean(publicKey && privateKey);
}

function ensureVapidInitialized(): VapidConfig | null {
  const cfg = getVapidConfig();
  if (!cfg.publicKey || !cfg.privateKey) return null;
  const fingerprint = `${cfg.subject}:${cfg.publicKey}`;
  if (configuredKeyPair !== fingerprint) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    configuredKeyPair = fingerprint;
  }
  return cfg;
}

export async function sendWebPushNotification(
  target: WebPushTarget,
  payload: PushPayload,
  locale: Locale = 'th'
): Promise<WebPushDeliveryResult> {
  if (!ensureVapidInitialized()) {
    return {
      ok: false,
      gone: false,
      error: trLocale(
        locale,
        'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY',
        'NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are not configured.',
        '尚未配置 NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY。'
      ),
    };
  }

  try {
    const res = await webpush.sendNotification(
      {
        endpoint: target.endpoint,
        keys: {
          p256dh: target.p256dh,
          auth: target.auth,
        },
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url.startsWith('/') ? payload.url : '/',
        tag: payload.tag ?? 'myhub-general',
        icon: payload.icon ?? '/icons/icon-192.png',
        badge: payload.badge ?? '/icons/icon-192.png',
      }),
      { TTL: 86_400 }
    );

    return { ok: true, gone: false, statusCode: res.statusCode };
  } catch (err) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : undefined;
    const gone = statusCode === 404 || statusCode === 410;
    const message =
      err instanceof Error
        ? err.message
        : trLocale(locale, 'ส่งการแจ้งเตือนไม่สำเร็จ', 'Failed to send push notification.', '推送通知发送失败。');
    return {
      ok: false,
      gone,
      statusCode,
      error: message,
    };
  }
}
