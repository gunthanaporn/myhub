import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { CondoLoanClient } from '@/components/condoloan/CondoLoanClient';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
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

export default async function CondoLoanPage() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    redirect('/login');
  }
  if (session.mode === 'forbidden') {
    redirect('/login?error=forbidden');
  }

  const { condoloanSchema } = getSupabasePublicConfig();
  const switcherApps = await loadHubAppsForUser(session);
  let initialState: CondoLoanState | null = null;
  let supabaseReady = false;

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
