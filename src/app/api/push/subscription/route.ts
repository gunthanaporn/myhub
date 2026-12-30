import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale, type Locale } from '@/lib/i18n/types';
import {
  clampDueDaysBefore,
  DEFAULT_PUSH_PREFERENCES,
  detectDeviceLabel,
  isValidPushEndpoint,
  type PushNotificationPreferences,
  type StoredPushSubscription,
} from '@/lib/notifications';
import { getVapidConfig, isVapidConfigured } from '@/lib/server/web-push';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

function mapSubscriptionRow(row: Record<string, unknown>, locale: Locale = 'th'): StoredPushSubscription {
  return {
    id: String(row.id),
    endpoint: String(row.endpoint ?? ''),
    deviceLabel: String(row.device_label ?? trLocale(locale, 'อุปกรณ์เว็บ', 'Web device', '网页设备')),
    enabled: Boolean(row.enabled),
    notifyCondoLoanDue: Boolean(row.notify_condoloan_due ?? true),
    notifyCondoLoanDueDaysBefore: clampDueDaysBefore(
      row.notify_condoloan_due_days_before
    ),
    notifyCondoLoanRefinance: Boolean(row.notify_condoloan_refinance ?? true),
    lastNotifiedAt: row.last_notified_at ? String(row.last_notified_at) : null,
    createdAt: String(row.created_at ?? ''),
  };
}

export async function GET(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  const { publicKey } = getVapidConfig();
  const vapidConfigured = isVapidConfigured();

  if (session.mode === 'preview') {
    return NextResponse.json(
      {
        mode: 'preview',
        vapidConfigured,
        vapidPublicKey: publicKey || null,
        tableReady: false,
        subscriptions: [] as StoredPushSubscription[],
        preferences: DEFAULT_PUSH_PREFERENCES,
      },
      { headers: NO_STORE }
    );
  }

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      {
        mode: 'supabase',
        vapidConfigured,
        vapidPublicKey: publicKey || null,
        tableReady: false,
        subscriptions: [] as StoredPushSubscription[],
        preferences: DEFAULT_PUSH_PREFERENCES,
      },
      { headers: NO_STORE }
    );
  }

  const { data, error } = await client
    .from('push_subscriptions')
    .select(
      'id, endpoint, device_label, enabled, notify_condoloan_due, notify_condoloan_due_days_before, notify_condoloan_refinance, last_notified_at, created_at'
    )
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json(
      {
        mode: 'supabase',
        vapidConfigured,
        vapidPublicKey: publicKey || null,
        tableReady: false,
        tableError: error.message,
        subscriptions: [] as StoredPushSubscription[],
        preferences: DEFAULT_PUSH_PREFERENCES,
      },
      { headers: NO_STORE }
    );
  }

  const subscriptions = (data ?? []).map((row) =>
    mapSubscriptionRow(row as Record<string, unknown>, locale)
  );
  const first = subscriptions[0];
  const preferences: PushNotificationPreferences = first
    ? {
        notifyCondoLoanDue: first.notifyCondoLoanDue,
        notifyCondoLoanDueDaysBefore: first.notifyCondoLoanDueDaysBefore,
        notifyCondoLoanRefinance: first.notifyCondoLoanRefinance,
      }
    : DEFAULT_PUSH_PREFERENCES;

  return NextResponse.json(
    {
      mode: 'supabase',
      vapidConfigured,
      vapidPublicKey: publicKey || null,
      tableReady: true,
      subscriptions,
      preferences,
    },
    { headers: NO_STORE }
  );
}

export async function POST(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: trLocale(locale, 'ต้องเชื่อมต่อ Supabase กลางก่อนจึงจะบันทึกการรับแจ้งเตือนได้', 'Connect the central Supabase project before saving push subscriptions.', '请先连接中心 Supabase 项目后再保存通知订阅。') },
      { status: 400, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400, headers: NO_STORE });
  }

  const subscription =
    typeof body.subscription === 'object' && body.subscription !== null
      ? (body.subscription as Record<string, unknown>)
      : body;

  const endpoint = subscription.endpoint;
  const keys =
    typeof subscription.keys === 'object' && subscription.keys !== null
      ? (subscription.keys as Record<string, unknown>)
      : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';

  if (!isValidPushEndpoint(endpoint) || !p256dh || !auth) {
    return NextResponse.json(
      { error: trLocale(locale, 'ข้อมูล Push Subscription ไม่ถูกต้องหรือไม่ครบถ้วน', 'Invalid or incomplete Push Subscription payload.', '推送订阅信息无效或不完整。') },
      { status: 400, headers: NO_STORE }
    );
  }

  const userAgent = request.headers.get('user-agent') ?? '';
  const deviceLabel =
    typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
      ? body.deviceLabel.trim().slice(0, 60)
      : detectDeviceLabel(userAgent, locale);

  const notifyDue =
    typeof body.notifyCondoLoanDue === 'boolean'
      ? body.notifyCondoLoanDue
      : DEFAULT_PUSH_PREFERENCES.notifyCondoLoanDue;
  const dueDaysBefore = clampDueDaysBefore(body.notifyCondoLoanDueDaysBefore);
  const notifyRefinance =
    typeof body.notifyCondoLoanRefinance === 'boolean'
      ? body.notifyCondoLoanRefinance
      : DEFAULT_PUSH_PREFERENCES.notifyCondoLoanRefinance;

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่สามารถเชื่อมต่อ Supabase ได้', 'Unable to connect to Supabase.', '无法连接 Supabase。') },
      { status: 500, headers: NO_STORE }
    );
  }

  const { data, error } = await client
    .from('push_subscriptions')
    .upsert(
      {
        user_id: session.user.id,
        endpoint: endpoint.trim(),
        p256dh,
        auth,
        user_agent: userAgent.slice(0, 300),
        device_label: deviceLabel,
        enabled: true,
        notify_condoloan_due: notifyDue,
        notify_condoloan_due_days_before: dueDaysBefore,
        notify_condoloan_refinance: notifyRefinance,
      },
      { onConflict: 'user_id,endpoint' }
    )
    .select(
      'id, endpoint, device_label, enabled, notify_condoloan_due, notify_condoloan_due_days_before, notify_condoloan_refinance, last_notified_at, created_at'
    )
    .single();

  if (error) {
    return NextResponse.json(
      {
        error: trLocale(
          locale,
          `บันทึก Push Subscription ไม่สำเร็จ (${error.message}) — ตรวจสอบว่ารันไฟล์ 05_push_notifications_schema.sql แล้ว`,
          `Failed to save Push Subscription (${error.message}) — verify 05_push_notifications_schema.sql has been executed.`,
          `保存推送订阅失败（${error.message}）— 请确认已执行 05_push_notifications_schema.sql。`
        ),
      },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      subscription: mapSubscriptionRow(data as Record<string, unknown>, locale),
    },
    { headers: NO_STORE }
  );
}

export async function PATCH(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: trLocale(locale, 'ต้องเชื่อมต่อ Supabase กลางก่อนจึงจะบันทึกการตั้งค่าแจ้งเตือนได้', 'Connect the central Supabase project before saving notification preferences.', '请先连接中心 Supabase 项目后再保存通知设置。') },
      { status: 400, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400, headers: NO_STORE });
  }

  const updatePayload: Record<string, unknown> = {};
  if (typeof body.notifyCondoLoanDue === 'boolean') {
    updatePayload.notify_condoloan_due = body.notifyCondoLoanDue;
  }
  if (body.notifyCondoLoanDueDaysBefore !== undefined) {
    updatePayload.notify_condoloan_due_days_before = clampDueDaysBefore(
      body.notifyCondoLoanDueDaysBefore
    );
  }
  if (typeof body.notifyCondoLoanRefinance === 'boolean') {
    updatePayload.notify_condoloan_refinance = body.notifyCondoLoanRefinance;
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่มีข้อมูลการตั้งค่าที่จะอัปเดต', 'No notification settings to update.', '没有需要更新的通知设置。') },
      { status: 400, headers: NO_STORE }
    );
  }

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่สามารถเชื่อมต่อ Supabase ได้', 'Unable to connect to Supabase.', '无法连接 Supabase。') },
      { status: 500, headers: NO_STORE }
    );
  }

  const { error } = await client
    .from('push_subscriptions')
    .update(updatePayload)
    .eq('user_id', session.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  let endpoint: string | null = null;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.endpoint === 'string' && body.endpoint.trim()) {
      endpoint = body.endpoint.trim();
    }
  } catch {
    // Allow empty body to delete by query param or clear all
  }
  if (!endpoint) {
    const qp = request.nextUrl.searchParams.get('endpoint')?.trim();
    if (qp) endpoint = qp;
  }

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่สามารถเชื่อมต่อ Supabase ได้', 'Unable to connect to Supabase.', '无法连接 Supabase。') },
      { status: 500, headers: NO_STORE }
    );
  }

  let query = client
    .from('push_subscriptions')
    .delete()
    .eq('user_id', session.user.id);

  if (endpoint) {
    query = query.eq('endpoint', endpoint);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
