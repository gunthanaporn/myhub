import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { CondoLoanClient } from '@/components/condoloan/CondoLoanClient';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import type { CondoLoanState } from '@/lib/condoloan/types';
import {
  getDefaultHubApps,
  isValidIconKey,
  type HubApp,
} from '@/lib/registry';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'CondoLoan Tracker — ระบบจัดการและติดตามการผ่อนคอนโด | MyHub',
  description:
    'ติดตามการผ่อนคอนโดแบบลดต้นลดดอกรายวัน รองรับดอกเบี้ยขั้นบันได โปะกลางเดือน เครื่องคำนวณจำลองการโปะ และบันทึกค่าใช้จ่ายคอนโด',
};

export default async function CondoLoanPage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const { hubSchema, condoloanSchema } = getSupabasePublicConfig();
  const fallbackApps = getDefaultHubApps({
    gunkeyUrl: process.env.NEXT_PUBLIC_GUNKEY_URL,
    subtrackUrl: process.env.NEXT_PUBLIC_SUBTRACK_URL,
  });

  let switcherApps: HubApp[] = fallbackApps;
  let initialState: CondoLoanState | null = null;
  let supabaseReady = false;

  if (session.mode === 'authenticated') {
    // Load registered apps for switcher
    try {
      const hubClient = await getSupabaseServerClient(hubSchema);
      if (hubClient) {
        const { data, error } = await hubClient
          .from('apps')
          .select('*')
          .eq('user_id', session.user.id)
          .order('sort_order', { ascending: true })
          .order('id', { ascending: true });

        if (!error && Array.isArray(data) && data.length > 0) {
          switcherApps = data.map((row) => ({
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
    } catch {
      // Fall back to default hub apps cleanly
    }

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
            initialState = validateAndNormalizeState({
              version: 1,
              config: {
                condoName: data.condo_name,
                initialLoanAmount: Number(data.initial_loan_amount),
                startDate: String(data.start_date),
                termMonths: Number(data.term_months),
                scheduledPayment: Number(data.scheduled_payment),
                dueDay: Number(data.due_day),
                refinanceMilestoneMonths: Number(data.refinance_milestone_months ?? 36),
                rateSchedule: data.rate_schedule,
              },
              scheduledPayments: data.scheduled_payments,
              adHocPayments: data.ad_hoc_payments,
              expenses: data.expenses,
              updatedAt: String(data.updated_at ?? new Date().toISOString()),
            });
          }
        }
      }
    } catch {
      supabaseReady = false;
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
        initialState={initialState}
        initialTodayIso={initialTodayIso}
      />
    </AppShell>
  );
}
