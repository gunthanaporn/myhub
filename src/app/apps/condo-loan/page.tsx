import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import {
  CondoLoanClient,
  type CondoLoanTab,
} from '@/components/condoloan/CondoLoanClient';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import { deserializeLoanWorkspaceRow } from '@/lib/condoloan/storage';
import type { CondoLoanState } from '@/lib/condoloan/types';
import { loadHubAppsForUser } from '@/lib/server/hub-apps';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'CondoLoan Tracker — ระบบจัดการและติดตามการผ่อนคอนโด | MyHub',
  description:
    'ติดตามการผ่อนคอนโดแบบลดต้นลดดอกรายวัน รองรับดอกเบี้ยขั้นบันได โปะกลางเดือน เครื่องคำนวณจำลองการโปะ และบันทึกค่าใช้จ่ายคอนโด',
};

const VALID_TABS = new Set<CondoLoanTab>([
  'dashboard',
  'schedule',
  'simulator',
  'expenses',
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

  const resolvedParams = await searchParams;
  const initialTab = parseInitialTab(resolvedParams?.tab);
  const initialAccountId = parseInitialAccount(resolvedParams?.account);

  const { condoloanSchema } = getSupabasePublicConfig();
  const switcherApps = await loadHubAppsForUser(session);
  let initialState: CondoLoanState | null = null;
  let supabaseReady = false;
  let cloudLoadError: string | null = null;

  if (session.mode === 'authenticated') {
    // Attempt loading CondoLoan workspace from condoloan schema (graceful fallback if not yet migrated)
    try {
      const loanClient = await getSupabaseServerClient(condoloanSchema);
      if (loanClient) {
        const { data, error } = await loanClient
          .from('loan_workspaces')
          .select(
            'condo_name, initial_loan_amount, start_date, term_months, scheduled_payment, due_day, refinance_milestone_months, rate_schedule, scheduled_payments, ad_hoc_payments, expenses, updated_at'
          )
          .eq('user_id', session.user.id)
          .maybeSingle();

        if (!error) {
          supabaseReady = true;
          if (data) {
            initialState = deserializeLoanWorkspaceRow(data);
            if (!initialState) {
              cloudLoadError =
                'ข้อมูลสินเชื่อที่บันทึกไว้ใน Supabase ไม่สมบูรณ์ กำลังแสดงข้อมูลสำรองแทน';
            }
          }
        } else {
          cloudLoadError = error.message;
        }
      }
    } catch (err) {
      supabaseReady = false;
      cloudLoadError =
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลจาก Supabase ได้ชั่วคราว';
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
        initialTodayIso={initialTodayIso}
        initialTab={initialTab}
        initialAccountId={initialAccountId}
      />
    </AppShell>
  );
}
