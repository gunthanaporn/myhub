import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale, type Locale } from '@/lib/i18n/types';
import { isVapidConfigured } from '@/lib/server/web-push';
import {
  getSupabasePublicConfig,
  isAdminConfigured,
  isSupabaseConfigured,
} from '@/lib/supabase/config';
import {
  getSupabaseAdminClient,
  getSupabaseServerClient,
  requireOwnerSession,
} from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

interface SchemaCheckResult {
  schema: string;
  table: string;
  status: 'ok' | 'unconfigured' | 'error';
  message: string;
}

export async function GET(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema, carfleetSchema } =
    getSupabasePublicConfig();
  const envStatus = {
    supabaseConfigured: isSupabaseConfigured(),
    serviceRoleConfigured: isAdminConfigured(),
    ownerEmailConfigured: Boolean(process.env.MYHUB_OWNER_EMAIL?.trim()),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
    vapidConfigured: isVapidConfigured(),
    gunkeyUrlConfigured: Boolean(process.env.NEXT_PUBLIC_GUNKEY_URL?.trim()),
    subtrackUrlConfigured: Boolean(process.env.NEXT_PUBLIC_SUBTRACK_URL?.trim()),
    carfleetUrlConfigured: Boolean(process.env.NEXT_PUBLIC_CARFLEET_URL?.trim()),
  };

  if (!envStatus.supabaseConfigured) {
    return NextResponse.json(
      {
        checkedAt: new Date().toISOString(),
        mode: 'preview',
        env: envStatus,
        schemas: [
          {
            schema: hubSchema,
            table: 'apps',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL / ANON_KEY', 'NEXT_PUBLIC_SUPABASE_URL / ANON_KEY are not configured.', '尚未配置 NEXT_PUBLIC_SUPABASE_URL / ANON_KEY。'),
          },
          {
            schema: gunkeySchema,
            table: 'property_settings',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured.', '尚未配置 Supabase。'),
          },
          {
            schema: carfleetSchema,
            table: 'vehicles',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured.', '尚未配置 Supabase。'),
          },
          {
            schema: subtrackSchema,
            table: 'subscriptions',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase', 'Supabase is not configured.', '尚未配置 Supabase。'),
          },
          {
            schema: condoloanSchema,
            table: 'loan_workspaces',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase (ใช้งาน LocalStorage ได้ทันที)', 'Supabase is not configured (LocalStorage is ready to use).', '尚未配置 Supabase（可立即使用本地存储）。'),
          },
          {
            schema: hubSchema,
            table: 'push_subscriptions',
            status: 'unconfigured',
            message: trLocale(locale, 'ยังไม่ได้ตั้งค่า Supabase (รัน 05_push_notifications_schema.sql)', 'Supabase is not configured (run 05_push_notifications_schema.sql).', '尚未配置 Supabase（请运行 05_push_notifications_schema.sql）。'),
          },
        ] satisfies SchemaCheckResult[],
      },
      { headers: NO_STORE }
    );
  }

  const [hubResult, gunkeyResult, carfleetResult, subtrackResult, condoloanResult, pushResult] =
    await Promise.all([
      checkUserSchema(hubSchema, 'apps', locale),
      checkAdminSchema(gunkeySchema, 'property_settings', locale),
      checkAdminSchema(carfleetSchema, 'vehicles', locale),
      checkUserSchema(subtrackSchema, 'subscriptions', locale),
      checkUserSchema(condoloanSchema, 'loan_workspaces', locale),
      checkUserSchema(hubSchema, 'push_subscriptions', locale),
    ]);

  return NextResponse.json(
    {
      checkedAt: new Date().toISOString(),
      mode: 'supabase',
      env: envStatus,
      schemas: [hubResult, gunkeyResult, carfleetResult, subtrackResult, condoloanResult, pushResult],
    },
    { headers: NO_STORE }
  );
}

async function checkUserSchema(schema: string, table: string, locale: Locale): Promise<SchemaCheckResult> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return { schema, table, status: 'unconfigured', message: trLocale(locale, 'Supabase client ไม่พร้อมใช้งาน', 'Supabase client is unavailable.', 'Supabase 客户端不可用。') };
    }
    const { error } = await client.from(table).select('id').limit(1);
    if (error) {
      return { schema, table, status: 'error', message: error.message };
    }
    return { schema, table, status: 'ok', message: trLocale(locale, 'เชื่อมต่อสำเร็จและอ่านข้อมูลได้', 'Connected and readable.', '连接成功且可读取数据。') };
  } catch (err) {
    return {
      schema,
      table,
      status: 'error',
      message: err instanceof Error ? err.message : trLocale(locale, 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ', 'Unknown error occurred.', '发生未知错误。'),
    };
  }
}

async function checkAdminSchema(schema: string, table: string, locale: Locale): Promise<SchemaCheckResult> {
  if (!isAdminConfigured()) {
    return {
      schema,
      table,
      status: 'unconfigured',
      message: trLocale(locale, 'ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY is not configured.', '尚未配置 SUPABASE_SERVICE_ROLE_KEY。'),
    };
  }
  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return { schema, table, status: 'unconfigured', message: trLocale(locale, 'Admin client ไม่พร้อมใช้งาน', 'Admin client is unavailable.', 'Admin 客户端不可用。') };
    }
    const { error } = await admin.from(table).select('id').limit(1);
    if (error) {
      return { schema, table, status: 'error', message: error.message };
    }
    return { schema, table, status: 'ok', message: trLocale(locale, 'เชื่อมต่อสำเร็จผ่าน service_role', 'Connected via service_role.', '已通过 service_role 连接成功。') };
  } catch (err) {
    return {
      schema,
      table,
      status: 'error',
      message: err instanceof Error ? err.message : trLocale(locale, 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ', 'Unknown error occurred.', '发生未知错误。'),
    };
  }
}
