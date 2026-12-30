import { resolveSchemaName } from '../validation.ts';

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
  hubSchema: string;
  gunkeySchema: string;
  subtrackSchema: string;
  condoloanSchema: string;
  carfleetSchema: string;
}

export function getSupabasePublicConfig(): SupabasePublicConfig {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '',
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '',
    hubSchema: resolveSchemaName(process.env.NEXT_PUBLIC_HUB_SCHEMA, 'hub'),
    gunkeySchema: resolveSchemaName(process.env.GUNKEY_SUPABASE_SCHEMA, 'gunkey'),
    subtrackSchema: resolveSchemaName(process.env.SUBTRACK_SUPABASE_SCHEMA, 'subtrack'),
    condoloanSchema: resolveSchemaName(
      process.env.NEXT_PUBLIC_CONDOLOAN_SCHEMA,
      'condoloan'
    ),
    carfleetSchema: resolveSchemaName(process.env.CARFLEET_SUPABASE_SCHEMA, 'carfleet'),
  };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabasePublicConfig();
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

export function isAdminConfigured(): boolean {
  return Boolean(
    isSupabaseConfigured() && (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '')
  );
}
