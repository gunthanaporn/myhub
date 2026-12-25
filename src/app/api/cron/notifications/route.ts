import { NextRequest, NextResponse } from 'next/server';
import { getBangkokTodayIso } from '@/lib/condoloan/dates';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import {
  clampDueDaysBefore,
  evaluateCondoLoanReminders,
  type PushNotificationPreferences,
} from '@/lib/notifications';
import { isVapidConfigured, sendWebPushNotification } from '@/lib/server/web-push';
import { getSupabasePublicConfig, isAdminConfigured } from '@/lib/supabase/config';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { verifyCronBearerToken } from '@/lib/validation';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

interface PushSubRow {
  id: number;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notify_condoloan_due: boolean;
  notify_condoloan_due_days_before: number;
  notify_condoloan_refinance: boolean;
}

async function handleNotificationsCron(request: NextRequest): Promise<NextResponse> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: 'CRON_SECRET is not configured' },
      { status: 503, headers: NO_STORE }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!verifyCronBearerToken(authHeader, cronSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401, headers: NO_STORE }
    );
  }

  if (!isAdminConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        skipped: true,
        reason: 'SUPABASE_SERVICE_ROLE_KEY is not configured yet',
      },
      { headers: NO_STORE }
    );
  }

  if (!isVapidConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        skipped: true,
        reason: 'VAPID keys are not configured yet',
      },
      { headers: NO_STORE }
    );
  }

  const { hubSchema, condoloanSchema } = getSupabasePublicConfig();
  const hubAdmin = getSupabaseAdminClient(hubSchema);
  const loanAdmin = getSupabaseAdminClient(condoloanSchema);
  if (!hubAdmin || !loanAdmin) {
    return NextResponse.json(
      { ok: false, error: 'Admin client unavailable' },
      { status: 500, headers: NO_STORE }
    );
  }

  const { data: subRows, error: subErr } = await hubAdmin
    .from('push_subscriptions')
    .select(
      'id, user_id, endpoint, p256dh, auth, notify_condoloan_due, notify_condoloan_due_days_before, notify_condoloan_refinance'
    )
    .eq('enabled', true);

  if (subErr) {
    return NextResponse.json(
      {
        ok: true,
        skipped: true,
        reason: `push_subscriptions unavailable (${subErr.message})`,
      },
      { headers: NO_STORE }
    );
  }

  const subscriptions = (subRows ?? []) as unknown as PushSubRow[];
  const todayIso = getBangkokTodayIso();

  if (subscriptions.length === 0) {
    return NextResponse.json(
      {
        ok: true,
        date: todayIso,
        usersChecked: 0,
        remindersEvaluated: 0,
        sent: 0,
        skippedDuplicate: 0,
        failed: 0,
        pruned: 0,
      },
      { headers: NO_STORE }
    );
  }

  // Group enabled subscriptions by user_id
  const subsByUser = new Map<string, PushSubRow[]>();
  for (const sub of subscriptions) {
    const list = subsByUser.get(sub.user_id) ?? [];
    list.push(sub);
    subsByUser.set(sub.user_id, list);
  }

  let remindersEvaluated = 0;
  let sent = 0;
  let skippedDuplicate = 0;
  let failed = 0;
  let pruned = 0;

  for (const [userId, userSubs] of subsByUser.entries()) {
    const { data: workspace, error: loanErr } = await loanAdmin
      .from('loan_workspaces')
      .select(
        'condo_name, initial_loan_amount, start_date, term_months, scheduled_payment, due_day, refinance_milestone_months, rate_schedule, scheduled_payments, ad_hoc_payments, expenses, updated_at'
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (loanErr || !workspace) {
      continue;
    }

    const normalized = validateAndNormalizeState({
      version: 1,
      config: {
        condoName: workspace.condo_name,
        initialLoanAmount: Number(workspace.initial_loan_amount),
        startDate: String(workspace.start_date),
        termMonths: Number(workspace.term_months),
        scheduledPayment: Number(workspace.scheduled_payment),
        dueDay: Number(workspace.due_day),
        refinanceMilestoneMonths: Number(workspace.refinance_milestone_months ?? 36),
        rateSchedule: workspace.rate_schedule,
      },
      scheduledPayments: workspace.scheduled_payments,
      adHocPayments: workspace.ad_hoc_payments,
      expenses: workspace.expenses,
      updatedAt: String(workspace.updated_at ?? new Date().toISOString()),
    });

    if (!normalized) continue;

    const primary = userSubs[0];
    const prefs: PushNotificationPreferences = {
      notifyCondoLoanDue: Boolean(primary.notify_condoloan_due),
      notifyCondoLoanDueDaysBefore: clampDueDaysBefore(
        primary.notify_condoloan_due_days_before
      ),
      notifyCondoLoanRefinance: Boolean(primary.notify_condoloan_refinance),
    };

    const reminders = evaluateCondoLoanReminders(normalized, todayIso, prefs);
    remindersEvaluated += reminders.length;
    if (reminders.length === 0) continue;

    const dedupKeys = reminders.map((r) => r.dedupKey);
    const { data: existingLogs } = await hubAdmin
      .from('push_notification_logs')
      .select('dedup_key')
      .eq('user_id', userId)
      .in('dedup_key', dedupKeys);

    const alreadySent = new Set(
      (existingLogs ?? []).map((row) => String(row.dedup_key))
    );

    const activeSubs = [...userSubs];
    for (const reminder of reminders) {
      if (alreadySent.has(reminder.dedupKey)) {
        skippedDuplicate += 1;
        continue;
      }

      let deliveredAny = false;
      const deliveredSubIds: number[] = [];
      const goneSubIds = new Set<number>();

      for (const sub of activeSubs) {
        const res = await sendWebPushNotification(
          {
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
          {
            title: reminder.title,
            body: reminder.body,
            url: reminder.url,
            tag: reminder.tag,
            icon: reminder.icon,
          }
        );

        if (res.ok) {
          sent += 1;
          deliveredAny = true;
          deliveredSubIds.push(sub.id);
        } else {
          failed += 1;
          if (res.gone) {
            goneSubIds.add(sub.id);
          }
        }
      }

      if (goneSubIds.size > 0) {
        await hubAdmin
          .from('push_subscriptions')
          .delete()
          .in('id', Array.from(goneSubIds));
        pruned += goneSubIds.size;
        for (let i = activeSubs.length - 1; i >= 0; i -= 1) {
          if (goneSubIds.has(activeSubs[i].id)) {
            activeSubs.splice(i, 1);
          }
        }
      }

      if (deliveredAny) {
        await hubAdmin.from('push_notification_logs').upsert(
          {
            user_id: userId,
            app_slug: reminder.appSlug,
            dedup_key: reminder.dedupKey,
            title: reminder.title,
            body: reminder.body,
            target_url: reminder.url,
          },
          { onConflict: 'user_id,dedup_key', ignoreDuplicates: true }
        );
        if (deliveredSubIds.length > 0) {
          await hubAdmin
            .from('push_subscriptions')
            .update({ last_notified_at: new Date().toISOString() })
            .in('id', deliveredSubIds);
        }
        alreadySent.add(reminder.dedupKey);
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      date: todayIso,
      usersChecked: subsByUser.size,
      remindersEvaluated,
      sent,
      skippedDuplicate,
      failed,
      pruned,
    },
    { headers: NO_STORE }
  );
}

export async function GET(request: NextRequest) {
  return handleNotificationsCron(request);
}

export async function POST(request: NextRequest) {
  return handleNotificationsCron(request);
}
