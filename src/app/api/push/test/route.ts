import { NextRequest, NextResponse } from 'next/server';
import { isVapidConfigured, sendWebPushNotification } from '@/lib/server/web-push';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function POST(request: NextRequest) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: 'ต้องเชื่อมต่อ Supabase กลางก่อนจึงจะส่งแจ้งเตือนทดสอบได้' },
      { status: 400, headers: NO_STORE }
    );
  }
  if (!isVapidConfigured()) {
    return NextResponse.json(
      { error: 'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_VAPID_PUBLIC_KEY และ VAPID_PRIVATE_KEY' },
      { status: 503, headers: NO_STORE }
    );
  }

  let targetEndpoint: string | null = null;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.endpoint === 'string' && body.endpoint.trim()) {
      targetEndpoint = body.endpoint.trim();
    }
  } catch {
    // Optional body
  }

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      { error: 'ไม่สามารถเชื่อมต่อ Supabase ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  let query = client
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', session.user.id)
    .eq('enabled', true);

  if (targetEndpoint) {
    query = query.eq('endpoint', targetEndpoint);
  }

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE });
  }

  const subs = rows ?? [];
  if (subs.length === 0) {
    return NextResponse.json(
      { error: 'ยังไม่มีอุปกรณ์ที่เปิดรับแจ้งเตือนไว้ กรุณากดเปิดรับแจ้งเตือนก่อน' },
      { status: 404, headers: NO_STORE }
    );
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  let lastError: string | null = null;

  for (const sub of subs) {
    const res = await sendWebPushNotification(
      {
        endpoint: String(sub.endpoint),
        p256dh: String(sub.p256dh),
        auth: String(sub.auth),
      },
      {
        title: 'CondoLoan · ทดสอบการแจ้งเตือนจาก MyHub',
        body: 'แจ้งเตือนทำงานปกติแล้ว! แตะข้อความนี้เพื่อเปิด CondoLoan Tracker ทันที',
        url: '/apps/condo-loan',
        tag: 'myhub-test-notification',
        icon: '/icons/shortcut-condoloan.png',
      }
    );

    if (res.ok) {
      sent += 1;
    } else {
      failed += 1;
      lastError = res.error ?? lastError;
      if (res.gone) {
        await client
          .from('push_subscriptions')
          .delete()
          .eq('id', sub.id)
          .eq('user_id', session.user.id);
        pruned += 1;
      }
    }
  }

  return NextResponse.json(
    {
      ok: sent > 0,
      sent,
      failed,
      pruned,
      ...(sent === 0 && lastError ? { error: lastError } : {}),
    },
    { status: sent > 0 ? 200 : 502, headers: NO_STORE }
  );
}
