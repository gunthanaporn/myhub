import { trLocale, type Locale } from '@/lib/i18n/types';
import { fetchLoanWorkspaceRow } from '@/lib/server/condoloan-workspace';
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
    refinanceMilestoneMonths: 36,
    refinanceStatus: 'upcoming',
    paidInstallmentsCount: 0,
    remainingInstallmentsCount: 0,
    overdueCount: 0,
    dailyInterestNow: 0,
  };
}

export async function fetchHubWidgetBundle(
  userId: string | null,
  locale: Locale = 'th'
): Promise<HubWidgetBundle> {
  const generatedAt = new Date().toISOString();

  if (!isSupabaseConfigured() || !userId) {
    return {
      generatedAt,
      gunkey: emptyGunkey(
        'preview',
        trLocale(
          locale,
          'เชื่อมต่อบัญชีเพื่อดึงสรุปผู้เช่า บิลค่าเช่า และงานแจ้งซ่อมแบบอัตโนมัติ',
          'Connect your account to automatically load tenant, rent invoice, and maintenance summaries.',
          '连接账号以自动汇总租客、租金账单和报修记录。'
        )
      ),
      subtrack: emptySubtrack(
        'preview',
        trLocale(
          locale,
          'เชื่อมต่อบัญชีเพื่อดึงยอดค่าสมาชิกต่อเดือนและรอบตัดบิลถัดไป',
          'Connect your account to load monthly subscription totals and upcoming renewals.',
          '连接账号以自动获取月度订阅支出及下次续费日期。'
        )
      ),
      notes: emptyNotes(
        'preview',
        trLocale(locale, 'เริ่มจดโน้ตด่วนได้ทันที', 'Start capturing quick notes right away.', '立即开始记录快捷笔记。')
      ),
      condoLoan: emptyCondoLoan(
        'preview',
        trLocale(
          locale,
          'เปิดใช้งานเพื่อเริ่มติดตามยอดผ่อนคอนโด',
          'Open to start tracking your condo loan.',
          '打开以开始追踪公寓房贷。'
        )
      ),
    };
  }

  const todayStr = getBangkokDateString();
  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema } =
    getSupabasePublicConfig();

  const [gunkey, subtrack, notes, condoLoan] = await Promise.all([
    fetchGunkeySummary(gunkeySchema, todayStr, locale),
    fetchSubtrackSummary(subtrackSchema, userId, todayStr, locale),
    fetchNotesSummary(hubSchema, userId, locale),
    fetchCondoLoanSummary(condoloanSchema, userId, todayStr, locale),
  ]);

  return { generatedAt, gunkey, subtrack, notes, condoLoan };
}

async function fetchGunkeySummary(
  schema: string,
  todayStr: string,
  locale: Locale
): Promise<GunkeySummary> {
  if (!isAdminConfigured()) {
    return emptyGunkey(
      'unconfigured',
      trLocale(
        locale,
        'ต้องตั้งค่า SUPABASE_SERVICE_ROLE_KEY ฝั่ง Server เพื่ออ่าน schema gunkey',
        'Configure SUPABASE_SERVICE_ROLE_KEY on the server to read the gunkey schema.',
        '请在服务端配置 SUPABASE_SERVICE_ROLE_KEY 以读取 gunkey schema。'
      )
    );
  }

  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return emptyGunkey(
        'unconfigured',
        trLocale(locale, 'ไม่สามารถสร้าง Admin Client ได้', 'Unable to initialize the Admin Client.', '无法初始化 Admin Client。')
      );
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
      todayStr,
      locale
    );
  } catch (err) {
    return emptyGunkey(
      'error',
      err instanceof Error
        ? err.message
        : trLocale(locale, 'เชื่อมต่อ schema gunkey ไม่สำเร็จ', 'Failed to connect to the gunkey schema.', '连接 gunkey schema 失败。')
    );
  }
}

async function fetchSubtrackSummary(
  schema: string,
  userId: string,
  todayStr: string,
  locale: Locale
): Promise<SubtrackSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptySubtrack(
        'unconfigured',
        trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured yet.', '尚未配置 Supabase。')
      );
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
    return emptySubtrack(
      'error',
      err instanceof Error
        ? err.message
        : trLocale(locale, 'เชื่อมต่อ schema subtrack ไม่สำเร็จ', 'Failed to connect to the subtrack schema.', '连接 subtrack schema 失败。')
    );
  }
}

async function fetchNotesSummary(
  schema: string,
  userId: string,
  locale: Locale
): Promise<NotesSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptyNotes(
        'unconfigured',
        trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured yet.', '尚未配置 Supabase。')
      );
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
    return emptyNotes(
      'error',
      err instanceof Error
        ? err.message
        : trLocale(locale, 'เชื่อมต่อ schema hub ไม่สำเร็จ', 'Failed to connect to the hub schema.', '连接 hub schema 失败。')
    );
  }
}

async function fetchCondoLoanSummary(
  schema: string,
  userId: string,
  todayStr: string,
  locale: Locale
): Promise<CondoLoanSummary> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return emptyCondoLoan(
        'unconfigured',
        trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured yet.', '尚未配置 Supabase。')
      );
    }

    const loaded = await fetchLoanWorkspaceRow(client, userId);

    if (!loaded.tableReady) {
      return emptyCondoLoan(
        'preview',
        trLocale(
          locale,
          'รันไฟล์ 04_condoloan_schema.sql เพื่อซิงก์คลาวด์ หรือใช้งาน LocalStorage ได้ทันที',
          'Run 04_condoloan_schema.sql to enable cloud sync, or use LocalStorage right away.',
          '运行 04_condoloan_schema.sql 开启云同步，或立即使用本地存储。'
        )
      );
    }

    if (!loaded.state) {
      if (loaded.error) {
        return emptyCondoLoan('error', loaded.error);
      }
      return emptyCondoLoan(
        'preview',
        trLocale(
          locale,
          'เปิดใช้งานใน /apps/condo-loan เพื่อเริ่มติดตามการผ่อนคอนโด',
          'Open /apps/condo-loan to start tracking your condo loan.',
          '打开 /apps/condo-loan 开始追踪公寓房贷。'
        )
      );
    }

    return summarizeCondoLoanState(loaded.state, todayStr);
  } catch {
    return emptyCondoLoan(
      'preview',
      trLocale(
        locale,
        'ใช้งานผ่าน LocalStorage ได้ทันทีใน /apps/condo-loan',
        'Ready to use with LocalStorage in /apps/condo-loan.',
        '可直接在 /apps/condo-loan 中通过本地存储使用。'
      )
    );
  }
}
