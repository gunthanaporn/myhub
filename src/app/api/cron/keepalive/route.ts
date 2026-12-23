import { NextRequest, NextResponse } from 'next/server';
import { getSupabasePublicConfig, isAdminConfigured } from '@/lib/supabase/config';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { verifyCronBearerToken } from '@/lib/validation';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

async function handleKeepalive(request: NextRequest): Promise<NextResponse> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: 'CRON_SECRET is not configured' },
      { status: 503, headers: NO_STORE }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!verifyCronBearerToken(authHeader, cronSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_STORE }
    );
  }

  if (!isAdminConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        skipped: true,
        reason: 'SUPABASE_SERVICE_ROLE_KEY is not configured yet',
      },
      { headers: NO_STORE }
    );
  }

  const { hubSchema } = getSupabasePublicConfig();
  const admin = getSupabaseAdminClient(hubSchema);
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Admin client unavailable' },
      { status: 500, headers: NO_STORE }
    );
  }

  const ping = await admin.from('apps').select('id').limit(1);
  if (!ping.error) {
    return NextResponse.json(
      { ok: true, target: `${hubSchema}.apps`, timestamp: new Date().toISOString() },
      { headers: NO_STORE }
    );
  }

  // Fallback when hub schema SQL hasn't been executed yet
  const authFallback = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (authFallback.error) {
    return NextResponse.json(
      { ok: false, error: authFallback.error.message, hubError: ping.error.message },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      target: 'auth.users',
      note: `${hubSchema}.apps not ready yet (${ping.error.message})`,
      timestamp: new Date().toISOString(),
    },
    { headers: NO_STORE }
  );
}

export async function GET(request: NextRequest) {
  return handleKeepalive(request);
}

export async function POST(request: NextRequest) {
  return handleKeepalive(request);
}
