import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import {
  getSupabasePublicConfig,
  isAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/config';
import { getSupabaseAdminClient, getSupabaseServerClient } from '@/lib/supabase/server';
import {
  getBangkokDateString,
  summarizeCondoLoanState,
  summarizeGunkeyData,
  summarizeSubtrackData,
  type CondoLoanSummary,
  type GunkeySummary,
  type HubWidgetBundle,
  type NotesSummary,
  type SubtrackSummary,
} from '@/lib/widgets';

function emptyGunkey(status: GunkeySummary['status'], message?: string): GunkeySummary {
  return {
    status,
    message,
    condoName: 'GunKey Condo',
    roomNumber: '',
    activeTenantName: null,
    activeMonthlyRent: 0,
    leaseDaysRemaining: null,
    unpaidInvoicesCount: 0,
    unpaidInvoicesAmount: 0,
    overdueInvoicesCount: 0,
    openMaintenanceCount: 0,
    upcomingRemindersCount: 0,
  };
}

function emptySubtrack(status: SubtrackSummary['status'], message?: string): SubtrackSummary {
  return {
    status,
    message,
    activeCount: 0,
    monthlyNetThb: 0,
    monthlyBudgetThb: 0,
    unpaidMembersCount: 0,
    upcomingRenewals: [],
  };
}

function emptyNotes(status: NotesSummary['status'], message?: string): NotesSummary {
  return {
    status,
    message,
    totalCount: 0,
    pinnedCount: 0,
    latestTitle: null,
  };
}

function emptyCondoLoan(
  status: CondoLoanSummary['status'],
  message?: string
): CondoLoanSummary {
  return {
    status,
    message,
    condoName: 'CondoLoan Tracker',
    remainingPrincipal: 0,
    initialLoanAmount: 0,
    payoffProgressPercent: 0,
    estimatedInterestSaved: 0,
    nextDueDate: null,
    refinanceDaysRemaining: null,
    refinanceStatus: 'upcoming',
    paidInstallmentsCount: 0,
    remainingInstallmentsCount: 0,
  };
}

export async function fetchHubWidgetBundle(userId: string | null): Promise<HubWidgetBundle> {
  const generatedAt = new Date().toISOString();

  if (!isSupabaseConfigured() || !userId) {
    return {
      generatedAt,
      gunkey: emptyGunkey('preview', 'โหมดพรีวิว — ตั้งค่า Supabase เพื่อดึงข้อมูลจริงจาก schema gunkey'),
      subtrack: emptySubtrack('preview', 'โหมดพรีวิว — ตั้งค่า Supabase เพื่อดึงข้อมูลจริงจาก schema subtrack'),
      notes: emptyNotes('preview', 'บันทึกถูกเก็บในเบราว์เซอร์ชั่วคราว'),
      condoLoan: emptyCondoLoan('preview', 'เก็บข้อมูลในเบราว์เซอร์อัตโนมัติ (LocalStorage)'),
    };
  }

  const todayStr = getBangkokDateString();
  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema } =
    getSupabasePublicConfig();

  const [gunkey, subtrack, notes, condoLoan] = await Promise.all([
    fetchGunkeySummary(gunkeySchema, todayStr),
    fetchSubtrackSummary(subtrackSchema, userId, todayStr),
    fetchNotesSummary(hubSchema, userId),
    fetchCondoLoanSummary(condoloanSchema, userId, todayStr),
  ]);

  return { generatedAt, gunkey, subtrack, notes, condoLoan };
}

async function fetchGunkeySummary(schema: string, todayStr: string): Promise<GunkeySummary> {
  if (!isAdminConfigured()) {
    return emptyGunkey(
      'unconfigured',
      'ต้องตั้งค่า SUPABASE_SERVICE_ROLE_KEY ฝั่ง Server เพื่ออ่าน schema gunkey'
    );
  }

  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return emptyGunkey('unconfigured', 'ไม่สามารถสร้าง Admin Client ได้');
    }

    const [settingsRes, contractsRes, invoicesRes, maintRes, remindersRes] = await Promise.all([
      admin.from('property_settings').select('condo_name, room_number').limit(1),
      admin.from('contracts').select('status, tenant_name, end_date, monthly_rent'),
      admin.from('invoices').select('status, due_date, total_amount'),
      admin.from('maintenance_logs').select('status'),
      admin.from('reminders').select('is_completed, due_date'),
    ]);

    const firstError =
      settingsRes.error ??
      contractsRes.error ??
      invoicesRes.error ??
      maintRes.error ??
      remindersRes.error;

    if (firstError) {
      return emptyGunkey('error', firstError.message);
    }

    return summarizeGunkeyData(
      {
        propertySettings: settingsRes.data ?? [],
        contracts: contractsRes.data ?? [],
        invoices: invoicesRes.data ?? [],
        maintenanceLogs: maintRes.data ?? [],
        reminders: remindersRes.data ?? [],
      },
      todayStr
    );
  } catch (err) {
    return emptyGunkey('error', err instanceof Error ? err.message : 'เชื่อมต่อ schema gunkey ไม่สำเร็จ');
  }
}

async function fetchSubtrackSummary(
  schema: string,
  userId: string,
  todayStr: string
): Promise<SubtrackSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptySubtrack('unconfigured', 'ยังไม่ได้ตั้งค่า Supabase');
    }

    const [subsRes, settingsRes] = await Promise.all([
      client
        .from('subscriptions')
        .select(
          'name, billing_cycle, price, currency, next_billing_date, status, share_role, split_mode, total_slots, my_custom_share, subscription_members(is_paid_current_cycle)'
        )
        .eq('user_id', userId),
      client
        .from('user_settings')
        .select('usd_to_thb, exchange_rates, monthly_budget_thb')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const firstError = subsRes.error ?? settingsRes.error;
    if (firstError) {
      return emptySubtrack('error', firstError.message);
    }

    return summarizeSubtrackData(
      {
        subscriptions: subsRes.data ?? [],
        userSettings: settingsRes.data ?? null,
      },
      todayStr
    );
  } catch (err) {
    return emptySubtrack('error', err instanceof Error ? err.message : 'เชื่อมต่อ schema subtrack ไม่สำเร็จ');
  }
}

async function fetchNotesSummary(schema: string, userId: string): Promise<NotesSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptyNotes('unconfigured', 'ยังไม่ได้ตั้งค่า Supabase');
    }

    const { data, error } = await client
      .from('quick_notes')
      .select('title, is_pinned, updated_at')
      .eq('user_id', userId)
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false });

    if (error) {
      return emptyNotes('error', error.message);
    }

    const rows = data ?? [];
    return {
      status: 'ready',
      totalCount: rows.length,
      pinnedCount: rows.filter((row) => Boolean(row.is_pinned)).length,
      latestTitle: rows[0]?.title ? String(rows[0].title) : null,
    };
  } catch (err) {
    return emptyNotes('error', err instanceof Error ? err.message : 'เชื่อมต่อ schema hub ไม่สำเร็จ');
  }
}

async function fetchCondoLoanSummary(
  schema: string,
  userId: string,
  todayStr: string
): Promise<CondoLoanSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptyCondoLoan('unconfigured', 'ยังไม่ได้ตั้งค่า Supabase');
    }

    const { data, error } = await client
      .from('loan_workspaces')
      .select(
        'condo_name, initial_loan_amount, start_date, term_months, scheduled_payment, due_day, refinance_milestone_months, rate_schedule, scheduled_payments, ad_hoc_payments, expenses, updated_at'
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      return emptyCondoLoan(
        'preview',
        'รันไฟล์ 04_condoloan_schema.sql เพื่อซิงก์คลาวด์ หรือใช้งาน LocalStorage ได้ทันที'
      );
    }

    if (!data) {
      return emptyCondoLoan(
        'preview',
        'เปิดใช้งานใน /apps/condo-loan เพื่อเริ่มติดตามการผ่อนคอนโด'
      );
    }

    const normalized = validateAndNormalizeState({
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

    if (!normalized) {
      return emptyCondoLoan('error', 'ข้อมูลสินเชื่อในฐานข้อมูลไม่สมบูรณ์');
    }

    return summarizeCondoLoanState(normalized, todayStr);
  } catch {
    return emptyCondoLoan(
      'preview',
      'ใช้งานผ่าน LocalStorage ได้ทันทีใน /apps/condo-loan'
    );
  }
}
