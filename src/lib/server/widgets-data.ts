import {
  evaluateCarFleetHubAlerts,
  evaluateCondoLoanHubAlerts,
  evaluateGunkeyHubAlerts,
  evaluateSubtrackHubAlerts,
  sortHubAlerts,
  summarizeHubAlerts,
  type HubAlert,
  type HubAlertsBundle,
  type HubPushLogEntry,
} from '@/lib/hub-alerts';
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
  summarizeCarFleetData,
  summarizeCondoLoanState,
  summarizeGunkeyData,
  summarizeSubtrackData,
  type CarFleetSummary,
  type CondoLoanSummary,
  type GunkeySummary,
  type HubWidgetBundle,
  type NotesSummary,
  type SubtrackSummary,
} from '@/lib/widgets';

export interface ExternalUrlOverrides {
  gunkeyUrl?: string | null;
  subtrackUrl?: string | null;
  carfleetUrl?: string | null;
}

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

function emptyCarFleet(status: CarFleetSummary['status'], message?: string): CarFleetSummary {
  return {
    status,
    message,
    activeVehiclesCount: 0,
    financedVehiclesCount: 0,
    monthlyNetRentalIncome: 0,
    monthlyInstallmentsTotal: 0,
    monthlyExpensesTotal: 0,
    monthlyNetCashFlow: 0,
    rentalDaysThisMonth: 0,
    pendingPayoutAmount: 0,
    pendingPayoutCount: 0,
    unpaidInstallmentsCount: 0,
    overdueInstallmentsCount: 0,
    upcomingDocsCount: 0,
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
    nextDueDaysUntil: null,
    dueTodayCount: 0,
    dueSoonCount: 0,
    refinanceDaysRemaining: null,
    refinanceMilestoneMonths: 36,
    refinanceStatus: 'upcoming',
    paidInstallmentsCount: 0,
    remainingInstallmentsCount: 0,
    overdueCount: 0,
    dailyInterestNow: 0,
  };
}

function resolveUrls(urlOverrides?: ExternalUrlOverrides): {
  gunkeyUrl: string | null;
  subtrackUrl: string | null;
  carfleetUrl: string | null;
} {
  return {
    gunkeyUrl:
      urlOverrides?.gunkeyUrl?.trim() ||
      process.env.NEXT_PUBLIC_GUNKEY_URL?.trim() ||
      null,
    subtrackUrl:
      urlOverrides?.subtrackUrl?.trim() ||
      process.env.NEXT_PUBLIC_SUBTRACK_URL?.trim() ||
      null,
    carfleetUrl:
      urlOverrides?.carfleetUrl?.trim() ||
      process.env.NEXT_PUBLIC_CARFLEET_URL?.trim() ||
      null,
  };
}

export async function fetchHubWidgetBundle(
  userId: string | null,
  locale: Locale = 'th',
  urlOverrides?: ExternalUrlOverrides
): Promise<HubWidgetBundle> {
  const generatedAt = new Date().toISOString();
  const todayIso = getBangkokDateString();

  if (!isSupabaseConfigured() || !userId) {
    const emptyAlerts: HubAlert[] = [];
    return {
      generatedAt,
      todayIso,
      gunkey: emptyGunkey(
        'preview',
        trLocale(
          locale,
          'เชื่อมต่อบัญชีเพื่อดึงสรุปผู้เช่า บิลค่าเช่า และงานแจ้งซ่อมแบบอัตโนมัติ',
          'Connect your account to automatically load tenant, rent invoice, and maintenance summaries.',
          '连接账号以自动汇总租客、租金账单和报修记录。'
        )
      ),
      carfleet: emptyCarFleet(
        'preview',
        trLocale(
          locale,
          'เชื่อมต่อบัญชีเพื่อดึงสรุปรายได้รถเช่า ค่างวด ยอดรอโอน และแจ้งเตือนประกันภัยแบบอัตโนมัติ',
          'Connect your account to load rental cash flow, installments, pending payouts, and insurance alerts.',
          '连接账号以自动汇总租车现金流、车贷分期、待结算与保险提醒。'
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
      alerts: emptyAlerts,
      alertsSummary: summarizeHubAlerts(emptyAlerts),
    };
  }

  const { gunkeyUrl, subtrackUrl, carfleetUrl } = resolveUrls(urlOverrides);
  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema, carfleetSchema } =
    getSupabasePublicConfig();

  const [gunkeyRes, carfleetRes, subtrackRes, notes, condoLoanRes] = await Promise.all([
    loadGunkeyBundle(gunkeySchema, todayIso, gunkeyUrl, locale),
    loadCarFleetBundle(carfleetSchema, todayIso, carfleetUrl, locale),
    loadSubtrackBundle(subtrackSchema, userId, todayIso, subtrackUrl, locale),
    fetchNotesSummary(hubSchema, userId, locale),
    loadCondoLoanBundle(condoloanSchema, userId, todayIso, locale),
  ]);

  const alerts = sortHubAlerts([
    ...condoLoanRes.alerts,
    ...gunkeyRes.alerts,
    ...carfleetRes.alerts,
    ...subtrackRes.alerts,
  ]);

  return {
    generatedAt,
    todayIso,
    gunkey: gunkeyRes.summary,
    carfleet: carfleetRes.summary,
    subtrack: subtrackRes.summary,
    notes,
    condoLoan: condoLoanRes.summary,
    alerts,
    alertsSummary: summarizeHubAlerts(alerts),
  };
}

export async function fetchHubAlertsBundle(
  userId: string | null,
  locale: Locale = 'th',
  urlOverrides?: ExternalUrlOverrides
): Promise<HubAlertsBundle> {
  const generatedAt = new Date().toISOString();
  const todayIso = getBangkokDateString();

  if (!isSupabaseConfigured() || !userId) {
    const emptyAlerts: HubAlert[] = [];
    return {
      generatedAt,
      todayIso,
      alerts: emptyAlerts,
      summary: summarizeHubAlerts(emptyAlerts),
      pushLogs: [],
      sources: {
        condoLoan: 'preview',
        gunkey: 'preview',
        subtrack: 'preview',
        carfleet: 'preview',
      },
    };
  }

  const { gunkeyUrl, subtrackUrl, carfleetUrl } = resolveUrls(urlOverrides);
  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema, carfleetSchema } =
    getSupabasePublicConfig();

  const [gunkeyRes, carfleetRes, subtrackRes, condoLoanRes, pushLogs] = await Promise.all([
    loadGunkeyBundle(gunkeySchema, todayIso, gunkeyUrl, locale),
    loadCarFleetBundle(carfleetSchema, todayIso, carfleetUrl, locale),
    loadSubtrackBundle(subtrackSchema, userId, todayIso, subtrackUrl, locale),
    loadCondoLoanBundle(condoloanSchema, userId, todayIso, locale),
    fetchPushNotificationLogs(hubSchema, userId),
  ]);

  const alerts = sortHubAlerts([
    ...condoLoanRes.alerts,
    ...gunkeyRes.alerts,
    ...carfleetRes.alerts,
    ...subtrackRes.alerts,
  ]);

  return {
    generatedAt,
    todayIso,
    alerts,
    summary: summarizeHubAlerts(alerts),
    pushLogs,
    sources: {
      condoLoan: condoLoanRes.summary.status,
      gunkey: gunkeyRes.summary.status,
      subtrack: subtrackRes.summary.status,
      carfleet: carfleetRes.summary.status,
    },
  };
}

async function loadCarFleetBundle(
  schema: string,
  todayStr: string,
  carfleetUrl: string | null,
  locale: Locale
): Promise<{ summary: CarFleetSummary; alerts: HubAlert[] }> {
  if (!isAdminConfigured()) {
    return {
      summary: emptyCarFleet(
        'unconfigured',
        trLocale(
          locale,
          'ต้องตั้งค่า SUPABASE_SERVICE_ROLE_KEY ฝั่ง Server เพื่ออ่าน schema carfleet',
          'Configure SUPABASE_SERVICE_ROLE_KEY on the server to read the carfleet schema.',
          '请在服务端配置 SUPABASE_SERVICE_ROLE_KEY 以读取 carfleet schema。'
        )
      ),
      alerts: [],
    };
  }

  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return {
        summary: emptyCarFleet(
          'unconfigured',
          trLocale(locale, 'ไม่สามารถสร้าง Admin Client ได้', 'Unable to initialize the Admin Client.', '无法初始化 Admin Client。')
        ),
        alerts: [],
      };
    }

    const [vehiclesRes, rentalsRes, instRes, expensesRes] = await Promise.all([
      admin
        .from('vehicles')
        .select(
          'id, name, license_plate, status, is_financed, monthly_installment, installment_due_day, current_odometer, next_service_odometer, insurance_expiry, tax_expiry'
        ),
      admin
        .from('rental_logs')
        .select('id, vehicle_id, start_date, end_date, rental_days, net_owner_amount, payout_status, booking_status'),
      admin
        .from('installment_payments')
        .select('id, vehicle_id, billing_month, installment_no, due_date, amount, status'),
      admin.from('expenses').select('id, vehicle_id, expense_date, amount'),
    ]);

    const firstError =
      vehiclesRes.error ?? rentalsRes.error ?? instRes.error ?? expensesRes.error;
    if (firstError) {
      return { summary: emptyCarFleet('error', firstError.message), alerts: [] };
    }

    const input = {
      vehicles: vehiclesRes.data ?? [],
      rentals: rentalsRes.data ?? [],
      installments: instRes.data ?? [],
      expenses: expensesRes.data ?? [],
    };

    return {
      summary: summarizeCarFleetData(input, todayStr),
      alerts: evaluateCarFleetHubAlerts(input, todayStr, carfleetUrl, locale),
    };
  } catch (err) {
    return {
      summary: emptyCarFleet(
        'error',
        err instanceof Error
          ? err.message
          : trLocale(locale, 'เชื่อมต่อ schema carfleet ไม่สำเร็จ', 'Failed to connect to the carfleet schema.', '连接 carfleet schema 失败。')
      ),
      alerts: [],
    };
  }
}

async function fetchPushNotificationLogs(
  schema: string,
  userId: string
): Promise<HubPushLogEntry[]> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) return [];

    const { data, error } = await client
      .from('push_notification_logs')
      .select('id, app_slug, dedup_key, title, body, target_url, sent_at')
      .eq('user_id', userId)
      .order('sent_at', { ascending: false })
      .limit(50);

    if (error || !Array.isArray(data)) return [];

    return data.map((row) => ({
      id: String(row.id),
      appSlug: String(row.app_slug ?? 'hub'),
      dedupKey: String(row.dedup_key ?? ''),
      title: String(row.title ?? ''),
      body: String(row.body ?? ''),
      targetUrl: String(row.target_url ?? '/'),
      sentAt: String(row.sent_at ?? ''),
    }));
  } catch {
    return [];
  }
}

async function loadGunkeyBundle(
  schema: string,
  todayStr: string,
  gunkeyUrl: string | null,
  locale: Locale
): Promise<{ summary: GunkeySummary; alerts: HubAlert[] }> {
  if (!isAdminConfigured()) {
    return {
      summary: emptyGunkey(
        'unconfigured',
        trLocale(
          locale,
          'ต้องตั้งค่า SUPABASE_SERVICE_ROLE_KEY ฝั่ง Server เพื่ออ่าน schema gunkey',
          'Configure SUPABASE_SERVICE_ROLE_KEY on the server to read the gunkey schema.',
          '请在服务端配置 SUPABASE_SERVICE_ROLE_KEY 以读取 gunkey schema。'
        )
      ),
      alerts: [],
    };
  }

  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return {
        summary: emptyGunkey(
          'unconfigured',
          trLocale(locale, 'ไม่สามารถสร้าง Admin Client ได้', 'Unable to initialize the Admin Client.', '无法初始化 Admin Client。')
        ),
        alerts: [],
      };
    }

    const [settingsRes, contractsRes, invoicesRes, maintRes, remindersRes] = await Promise.all([
      admin.from('property_settings').select('condo_name, room_number').limit(1),
      admin.from('contracts').select('status, tenant_name, end_date, monthly_rent'),
      admin.from('invoices').select('id, invoice_no, billing_month, status, due_date, total_amount'),
      admin.from('maintenance_logs').select('id, title, category, status, priority, reported_date'),
      admin.from('reminders').select('id, title, category, is_completed, due_date, notify_days_before, notes'),
    ]);

    const firstError =
      settingsRes.error ??
      contractsRes.error ??
      invoicesRes.error ??
      maintRes.error ??
      remindersRes.error;

    if (firstError) {
      return { summary: emptyGunkey('error', firstError.message), alerts: [] };
    }

    const input = {
      propertySettings: settingsRes.data ?? [],
      contracts: contractsRes.data ?? [],
      invoices: invoicesRes.data ?? [],
      maintenanceLogs: maintRes.data ?? [],
      reminders: remindersRes.data ?? [],
    };

    return {
      summary: summarizeGunkeyData(input, todayStr, locale),
      alerts: evaluateGunkeyHubAlerts(input, todayStr, gunkeyUrl, locale),
    };
  } catch (err) {
    return {
      summary: emptyGunkey(
        'error',
        err instanceof Error
          ? err.message
          : trLocale(locale, 'เชื่อมต่อ schema gunkey ไม่สำเร็จ', 'Failed to connect to the gunkey schema.', '连接 gunkey schema 失败。')
      ),
      alerts: [],
    };
  }
}

async function loadSubtrackBundle(
  schema: string,
  userId: string,
  todayStr: string,
  subtrackUrl: string | null,
  locale: Locale
): Promise<{ summary: SubtrackSummary; alerts: HubAlert[] }> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return {
        summary: emptySubtrack(
          'unconfigured',
          trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured yet.', '尚未配置 Supabase。')
        ),
        alerts: [],
      };
    }

    const [subsRes, settingsRes] = await Promise.all([
      client
        .from('subscriptions')
        .select(
          'id, name, billing_cycle, price, currency, next_billing_date, status, share_role, split_mode, total_slots, my_custom_share, remind_days_before, manage_url, subscription_members(id, name, share_amount, is_paid_current_cycle)'
        )
        .eq('user_id', userId),
      client
        .from('user_settings')
        .select(
          'usd_to_thb, exchange_rates, monthly_budget_thb, default_yearly_remind_days, default_monthly_remind_days'
        )
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const firstError = subsRes.error ?? settingsRes.error;
    if (firstError) {
      return { summary: emptySubtrack('error', firstError.message), alerts: [] };
    }

    const input = {
      subscriptions: subsRes.data ?? [],
      userSettings: settingsRes.data ?? null,
    };

    return {
      summary: summarizeSubtrackData(input, todayStr),
      alerts: evaluateSubtrackHubAlerts(input, todayStr, subtrackUrl, locale),
    };
  } catch (err) {
    return {
      summary: emptySubtrack(
        'error',
        err instanceof Error
          ? err.message
          : trLocale(locale, 'เชื่อมต่อ schema subtrack ไม่สำเร็จ', 'Failed to connect to the subtrack schema.', '连接 subtrack schema 失败。')
      ),
      alerts: [],
    };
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

async function loadCondoLoanBundle(
  schema: string,
  userId: string,
  todayStr: string,
  locale: Locale
): Promise<{ summary: CondoLoanSummary; alerts: HubAlert[] }> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return {
        summary: emptyCondoLoan(
          'unconfigured',
          trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured yet.', '尚未配置 Supabase。')
        ),
        alerts: [],
      };
    }

    const loaded = await fetchLoanWorkspaceRow(client, userId);

    if (!loaded.tableReady) {
      return {
        summary: emptyCondoLoan(
          'preview',
          trLocale(
            locale,
            'รันไฟล์ 04_condoloan_schema.sql เพื่อซิงก์คลาวด์ หรือใช้งาน LocalStorage ได้ทันที',
            'Run 04_condoloan_schema.sql to enable cloud sync, or use LocalStorage right away.',
            '运行 04_condoloan_schema.sql 开启云同步，或立即使用本地存储。'
          )
        ),
        alerts: [],
      };
    }

    if (!loaded.state) {
      if (loaded.error) {
        return { summary: emptyCondoLoan('error', loaded.error), alerts: [] };
      }
      return {
        summary: emptyCondoLoan(
          'preview',
          trLocale(
            locale,
            'เปิดใช้งานใน /apps/condo-loan เพื่อเริ่มติดตามการผ่อนคอนโด',
            'Open /apps/condo-loan to start tracking your condo loan.',
            '打开 /apps/condo-loan 开始追踪公寓房贷。'
          )
        ),
        alerts: [],
      };
    }

    return {
      summary: summarizeCondoLoanState(loaded.state, todayStr),
      alerts: evaluateCondoLoanHubAlerts(loaded.state, todayStr, locale),
    };
  } catch {
    return {
      summary: emptyCondoLoan(
        'preview',
        trLocale(
          locale,
          'ใช้งานผ่าน LocalStorage ได้ทันทีใน /apps/condo-loan',
          'Ready to use with LocalStorage in /apps/condo-loan.',
          '可直接在 /apps/condo-loan 中通过本地存储使用。'
        )
      ),
      alerts: [],
    };
  }
}
