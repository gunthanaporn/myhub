import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale } from '@/lib/i18n/types';
import { loadHubAppsForUser, resolveExternalAppUrls } from '@/lib/server/hub-apps';
import { fetchHubAlertsBundle } from '@/lib/server/widgets-data';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request: NextRequest) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  const locale = readLocaleFromRequest(request);
  const apps = await loadHubAppsForUser(session);
  const urls = resolveExternalAppUrls(apps);
  const bundle = await fetchHubAlertsBundle(
    session.mode === 'authenticated' ? session.user.id : null,
    locale,
    urls
  );

  return NextResponse.json(bundle, { headers: NO_STORE });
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

  const { hubSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(hubSchema);
  if (!client) {
    return NextResponse.json(
      {
        error: trLocale(
          locale,
          'ไม่สามารถเชื่อมต่อ Supabase ได้',
          'Unable to connect to Supabase.',
          '无法连接 Supabase。'
        ),
      },
      { status: 500, headers: NO_STORE }
    );
  }

  const { error } = await client
    .from('push_notification_logs')
    .delete()
    .eq('user_id', session.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE });
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
