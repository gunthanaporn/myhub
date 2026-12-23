import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { HubDashboardClient } from '@/components/HubDashboardClient';
import {
  getDefaultHubApps,
  isValidIconKey,
  type HubApp,
} from '@/lib/registry';
import { fetchHubWidgetBundle } from '@/lib/server/widgets-data';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const { hubSchema } = getSupabasePublicConfig();
  const fallbackApps = getDefaultHubApps({
    gunkeyUrl: process.env.NEXT_PUBLIC_GUNKEY_URL,
    subtrackUrl: process.env.NEXT_PUBLIC_SUBTRACK_URL,
  });

  let apps: HubApp[] = fallbackApps;
  if (session.mode === 'authenticated') {
    const client = await getSupabaseServerClient(hubSchema);
    if (client) {
      const { data, error } = await client
        .from('apps')
        .select('*')
        .eq('user_id', session.user.id)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        apps = data.map((row) => ({
          id: String(row.id),
          slug: String(row.slug),
          name: String(row.name),
          description: String(row.description ?? ''),
          kind: row.kind === 'internal' ? 'internal' : 'external',
          url: String(row.url ?? ''),
          schemaName: String(row.schema_name ?? ''),
          icon: isValidIconKey(String(row.icon ?? ''))
            ? (row.icon as HubApp['icon'])
            : 'LayoutGrid',
          accentColor: String(row.accent_color ?? '#4f46e5'),
          category: String(row.category ?? 'personal'),
          isPinned: Boolean(row.is_pinned),
          isArchived: Boolean(row.is_archived),
          sortOrder: Number(row.sort_order ?? 0),
        }));
      }
    }
  }

  const userId = session.mode === 'authenticated' ? session.user.id : null;
  const initialWidgets = await fetchHubWidgetBundle(userId);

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
