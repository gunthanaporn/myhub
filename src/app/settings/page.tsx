import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { SettingsClient } from '@/components/SettingsClient';
import { getDefaultHubApps } from '@/lib/registry';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const { hubSchema, gunkeySchema, subtrackSchema } = getSupabasePublicConfig();
  const gunkeyUrl = process.env.NEXT_PUBLIC_GUNKEY_URL?.trim() ?? '';
  const subtrackUrl = process.env.NEXT_PUBLIC_SUBTRACK_URL?.trim() ?? '';

  return (
    <AppShell
      mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
      userEmail={session.mode === 'authenticated' ? session.user.email ?? null : null}
      switcherApps={getDefaultHubApps({ gunkeyUrl, subtrackUrl })}
    >
      <SettingsClient
        hubSchema={hubSchema}
        gunkeySchema={gunkeySchema}
        subtrackSchema={subtrackSchema}
        gunkeyUrl={gunkeyUrl}
        subtrackUrl={subtrackUrl}
      />
    </AppShell>
  );
}
