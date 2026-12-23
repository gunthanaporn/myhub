import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveSchemaName } from '../validation.ts';
import { getSupabasePublicConfig, isSupabaseConfigured } from './config.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SchemaSupabaseClient = SupabaseClient<any, string>;

const cachedClients = new Map<string, SchemaSupabaseClient>();

export function getSupabaseBrowserClient(schema?: string): SchemaSupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  const { url, anonKey, hubSchema } = getSupabasePublicConfig();
  const targetSchema = resolveSchemaName(schema ?? hubSchema, 'hub');
  const cacheKey = `${url}:${targetSchema}`;

  const existing = cachedClients.get(cacheKey);
  if (existing) return existing;

  const client = createBrowserClient(url, anonKey, {
    db: { schema: targetSchema },
  }) as SchemaSupabaseClient;
  cachedClients.set(cacheKey, client);
  return client;
}
