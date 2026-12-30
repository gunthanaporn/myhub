import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { HubDashboardClient } from '@/components/HubDashboardClient';
import { getServerLocale } from '@/lib/i18n/server';
import { loadHubAppsForUser } from '@/lib/server/hub-apps';
import { fetchHubWidgetBundle } from '@/lib/server/widgets-data';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const locale = await getServerLocale();
  const { hubSchema } = getSupabasePublicConfig();
  const userId = session.mode === 'authenticated' ? session.user.id : null;
  const [apps, initialWidgets] = await Promise.all([
    loadHubAppsForUser(session),
    fetchHubWidgetBundle(userId, locale),
  ]);

  return (
    <AppShell
      mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
      userEmail={session.mode === 'authenticated' ? session.user.email ?? null : null}
      switcherApps={apps}
    >
      <HubDashboardClient
        mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
        userId={userId}
        hubSchema={hubSchema}
        initialApps={apps}
        initialWidgets={initialWidgets}
      />
    </AppShell>
  );
}
