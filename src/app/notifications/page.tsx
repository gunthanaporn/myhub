import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { NotificationsCenterClient } from '@/components/NotificationsCenterClient';
import { getNotificationsMetadata } from '@/lib/i18n/messages/common';
import { getServerLocale } from '@/lib/i18n/server';
import { loadHubAppsForUser, resolveExternalAppUrls } from '@/lib/server/hub-apps';
import { fetchHubAlertsBundle } from '@/lib/server/widgets-data';
import { requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const meta = getNotificationsMetadata(locale);
  return {
    title: meta.title,
    description: meta.description,
  };
}

export default async function NotificationsPage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const locale = await getServerLocale();
  const apps = await loadHubAppsForUser(session);
  const urls = resolveExternalAppUrls(apps);
  const userId = session.mode === 'authenticated' ? session.user.id : null;
  const initialBundle = await fetchHubAlertsBundle(userId, locale, urls);
  const mode = session.mode === 'authenticated' ? 'authenticated' : 'preview';

  return (
    <AppShell
      mode={mode}
      userEmail={session.mode === 'authenticated' ? session.user.email ?? null : null}
      switcherApps={apps}
      initialAlerts={initialBundle}
      userId={userId}
    >
      <NotificationsCenterClient
        mode={mode}
        userId={userId}
        initialBundle={initialBundle}
      />
    </AppShell>
  );
}
