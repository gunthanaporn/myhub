import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  CondoLoanClient,
  type CondoLoanTab,
} from '@/components/condoloan/CondoLoanClient';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import type { CondoLoanState } from '@/lib/condoloan/types';
import { getCondoLoanMetadata } from '@/lib/i18n/messages/common';
import { getServerLocale } from '@/lib/i18n/server';
import { trLocale } from '@/lib/i18n/types';
import { fetchLoanWorkspaceRow } from '@/lib/server/condoloan-workspace';
import { loadHubAppsForUser } from '@/lib/server/hub-apps';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const meta = getCondoLoanMetadata(locale);
  return {
    title: meta.title,
    description: meta.description,
  };
}

const VALID_TABS = new Set<CondoLoanTab>([
  'dashboard',
  'schedule',
  'simulator',
  'expenses',
  'documents',
  'report',
  'setup',
]);

function parseInitialTab(raw: string | string[] | undefined): CondoLoanTab {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (candidate && VALID_TABS.has(candidate as CondoLoanTab)) {
    return candidate as CondoLoanTab;
  }
  return 'dashboard';
}

function parseInitialAccount(raw: string | string[] | undefined): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = candidate?.trim();
  return trimmed && trimmed.length <= 64 ? trimmed : null;
}

export default async function CondoLoanPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; account?: string | string[] }>;
}) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const [resolvedParams, locale] = await Promise.all([searchParams, getServerLocale()]);
  const initialTab = parseInitialTab(resolvedParams?.tab);
  const initialAccountId = parseInitialAccount(resolvedParams?.account);

  const { condoloanSchema } = getSupabasePublicConfig();
  const switcherApps = await loadHubAppsForUser(session);
  let initialState: CondoLoanState | null = null;
  let initialRevision: number | null = null;
  let supabaseReady = false;
  let cloudLoadError: string | null = null;

  if (session.mode === 'authenticated') {
    try {
      const loanClient = await getSupabaseServerClient(condoloanSchema);
      if (loanClient) {
        const loaded = await fetchLoanWorkspaceRow(loanClient, session.user.id, locale);
        supabaseReady = loaded.tableReady;
        initialState = loaded.state;
        initialRevision = loaded.revision;
        if (loaded.error) {
          cloudLoadError = loaded.error;
        }
      }
    } catch (err) {
      supabaseReady = false;
      cloudLoadError =
        err instanceof Error ? err.message : trLocale(locale, 'ไม่สามารถโหลดข้อมูลจาก Supabase ได้ชั่วคราว', 'Temporarily unable to load data from Supabase.', '暂时无法从 Supabase 加载数据。');
    }
  }

  const initialTodayIso = getBangkokTodayIso();

  return (
    <AppShell
      mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
      userEmail={session.mode === 'authenticated' ? session.user.email ?? null : null}
      switcherApps={switcherApps}
    >
      <CondoLoanClient
        mode={session.mode === 'authenticated' ? 'authenticated' : 'preview'}
        userId={session.mode === 'authenticated' ? session.user.id : null}
        condoloanSchema={condoloanSchema}
        supabaseReady={supabaseReady}
        cloudLoadError={cloudLoadError}
        initialState={initialState}
        initialRevision={initialRevision}
        initialTodayIso={initialTodayIso}
        initialTab={initialTab}
        initialAccountId={initialAccountId}
      />
    </AppShell>
  );
}
