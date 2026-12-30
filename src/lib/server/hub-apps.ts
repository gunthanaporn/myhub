import {
  findMissingBuiltInInternalApps,
  getDefaultHubApps,
  isValidIconKey,
  type HubApp,
} from '@/lib/registry';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import {
  getSupabaseServerClient,
  type OwnerSessionResult,
} from '@/lib/supabase/server';

function mapAppRow(row: Record<string, unknown>): HubApp {
  return {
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
  };
}

/**
 * Loads the owner's Hub apps from `hub.apps` and automatically syncs any newly added
 * built-in internal apps (e.g., CondoLoan Tracker) into the database for existing users.
 */
export async function loadHubAppsForUser(
  session: OwnerSessionResult
): Promise<HubApp[]> {
  const defaults = getDefaultHubApps({
    gunkeyUrl: process.env.NEXT_PUBLIC_GUNKEY_URL,
    subtrackUrl: process.env.NEXT_PUBLIC_SUBTRACK_URL,
    carfleetUrl: process.env.NEXT_PUBLIC_CARFLEET_URL,
  });

  if (session.mode !== 'authenticated') {
    return defaults;
  }

  try {
    const { hubSchema } = getSupabasePublicConfig();
    const client = await getSupabaseServerClient(hubSchema);
    if (!client) return defaults;

    const { data, error } = await client
      .from('apps')
      .select('*')
      .eq('user_id', session.user.id)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (error || !Array.isArray(data) || data.length === 0) {
      return defaults;
    }

    const dbApps = data.map((row) => mapAppRow(row as Record<string, unknown>));
    const missingBuiltIns = findMissingBuiltInInternalApps(dbApps, defaults);
    if (missingBuiltIns.length === 0) {
      return dbApps;
    }

    // Auto-persist newly shipped built-in internal apps so they get real DB rows
    const { data: inserted, error: insertError } = await client
      .from('apps')
      .upsert(
        missingBuiltIns.map((app) => ({
          user_id: session.user.id,
          slug: app.slug,
          name: app.name,
          description: app.description,
          kind: app.kind,
          url: app.url,
          schema_name: app.schemaName,
          icon: app.icon,
          accent_color: app.accentColor,
          category: app.category,
          is_pinned: app.isPinned,
          is_archived: false,
          sort_order: app.sortOrder,
        })),
        { onConflict: 'user_id,slug', ignoreDuplicates: true }
      )
      .select('*');

    const addedApps =
      !insertError && Array.isArray(inserted) && inserted.length > 0
        ? inserted.map((row) => mapAppRow(row as Record<string, unknown>))
        : missingBuiltIns;

    return [...dbApps, ...addedApps].sort((a, b) => a.sortOrder - b.sortOrder);
  } catch {
    return defaults;
  }
}

export function resolveExternalAppUrls(apps: HubApp[]): {
  gunkeyUrl: string | null;
  subtrackUrl: string | null;
  carfleetUrl: string | null;
} {
  const activeApps = apps.filter((a) => !a.isArchived);
  const gunkeyApp = activeApps.find(
    (a) =>
      a.slug.trim().toLowerCase() === 'gunkey-condo' ||
      a.schemaName.trim().toLowerCase() === 'gunkey'
  );
  const subtrackApp = activeApps.find(
    (a) =>
      a.slug.trim().toLowerCase() === 'subtrack' ||
      a.schemaName.trim().toLowerCase() === 'subtrack'
  );
  const carfleetApp = activeApps.find(
    (a) =>
      a.slug.trim().toLowerCase() === 'carfleet' ||
      a.schemaName.trim().toLowerCase() === 'carfleet'
  );

  return {
    gunkeyUrl:
      gunkeyApp?.url?.trim() || process.env.NEXT_PUBLIC_GUNKEY_URL?.trim() || null,
    subtrackUrl:
      subtrackApp?.url?.trim() || process.env.NEXT_PUBLIC_SUBTRACK_URL?.trim() || null,
    carfleetUrl:
      carfleetApp?.url?.trim() || process.env.NEXT_PUBLIC_CARFLEET_URL?.trim() || null,
  };
}

