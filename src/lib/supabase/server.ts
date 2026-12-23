import { createServerClient } from '@supabase/ssr';
import { createClient, type User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { isAllowedOwnerEmail, resolveSchemaName } from '../validation.ts';
import type { SchemaSupabaseClient } from './client.ts';
import {
  getSupabasePublicConfig,
  isAdminConfigured,
  isSupabaseConfigured,
} from './config.ts';

export async function getSupabaseServerClient(
  schema?: string
): Promise<SchemaSupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;
  const { url, anonKey, hubSchema } = getSupabasePublicConfig();
  const targetSchema = resolveSchemaName(schema ?? hubSchema, 'hub');
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    db: { schema: targetSchema },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called inside a Server Component where setting cookies is ignored.
        }
      },
    },
  }) as SchemaSupabaseClient;
}

export function getSupabaseAdminClient(schema?: string): SchemaSupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdminClient must never be called in the browser');
  }
  if (!isAdminConfigured()) return null;
  const { url, hubSchema } = getSupabasePublicConfig();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  const targetSchema = resolveSchemaName(schema ?? hubSchema, 'hub');

  return createClient(url, serviceRoleKey, {
    db: { schema: targetSchema },
    auth: { persistSession: false, autoRefreshToken: false },
  }) as SchemaSupabaseClient;
}

export type OwnerSessionResult =
  | { mode: 'preview'; user: null }
  | { mode: 'unauthenticated'; user: null }
  | { mode: 'forbidden'; user: null; email: string }
  | { mode: 'authenticated'; user: User };

export async function requireOwnerSession(): Promise<OwnerSessionResult> {
  if (!isSupabaseConfigured()) {
    return { mode: 'preview', user: null };
  }

  const client = await getSupabaseServerClient();
  if (!client) {
    return { mode: 'preview', user: null };
  }

  const {
    data: { user },
    error,
  } = await client.auth.getUser();

  if (error || !user) {
    return { mode: 'unauthenticated', user: null };
  }

  if (!isAllowedOwnerEmail(user.email, process.env.MYHUB_OWNER_EMAIL)) {
    return {
      mode: 'forbidden',
      user: null,
      email: user.email ?? '',
    };
  }

  return { mode: 'authenticated', user };
}
