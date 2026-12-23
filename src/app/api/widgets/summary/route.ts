import { NextResponse } from 'next/server';
import { fetchHubWidgetBundle } from '@/lib/server/widgets-data';
import { requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  const bundle = await fetchHubWidgetBundle(
    session.mode === 'authenticated' ? session.user.id : null
  );
  return NextResponse.json(bundle, { headers: NO_STORE });
}
