import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { NotesAppClient } from '@/components/NotesAppClient';
import { getDefaultHubApps, type HubNote } from '@/lib/registry';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function NotesPage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const { hubSchema } = getSupabasePublicConfig();
  const switcherApps = getDefaultHubApps({
    gunkeyUrl: process.env.NEXT_PUBLIC_GUNKEY_URL,
    subtrackUrl: process.env.NEXT_PUBLIC_SUBTRACK_URL,
  });

  let notes: HubNote[] = [];
  if (session.mode === 'authenticated') {
    const client = await getSupabaseServerClient(hubSchema);
    if (client) {
      const { data, error } = await client
        .from('quick_notes')
        .select('*')
        .eq('user_id', session.user.id)
        .order('is_pinned', { ascending: false })
        .order('updated_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        notes = data.map((row) => ({
          id: String(row.id),
          title: String(row.title),
          content: String(row.content ?? ''),
          tag: String(row.tag ?? 'general'),
          isPinned: Boolean(row.is_pinned),
          createdAt: String(row.created_at),
          updatedAt: String(row.updated_at),
        }));
      }
    }
  }

  return (
    <AppShell
      mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
      userEmail={session.mode === 'authenticated' ? session.user.email ?? null : null}
      switcherApps={switcherApps}
    >
      <NotesAppClient
        mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
        userId={session.mode === 'authenticated' ? session.user.id : null}
        hubSchema={hubSchema}
        initialNotes={notes}
      />
    </AppShell>
  );
}
