import { NextResponse } from 'next/server';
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

export async function GET() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  const { hubSchema, gunkeySchema, subtrackSchema, condoloanSchema } =
    getSupabasePublicConfig();
  const envStatus = {
    supabaseConfigured: isSupabaseConfigured(),
    serviceRoleConfigured: isAdminConfigured(),
    ownerEmailConfigured: Boolean(process.env.MYHUB_OWNER_EMAIL?.trim()),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
    vapidConfigured: isVapidConfigured(),
    gunkeyUrlConfigured: Boolean(process.env.NEXT_PUBLIC_GUNKEY_URL?.trim()),
    subtrackUrlConfigured: Boolean(process.env.NEXT_PUBLIC_SUBTRACK_URL?.trim()),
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
            message: 'ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL / ANON_KEY',
          },
          {
            schema: gunkeySchema,
            table: 'property_settings',
            status: 'unconfigured',
            message: 'ยังไม่ได้ตั้งค่า Supabase',
          },
          {
            schema: subtrackSchema,
            table: 'subscriptions',
            status: 'unconfigured',
            message: 'ยังไม่ได้ตั้งค่า Supabase',
          },
          {
            schema: condoloanSchema,
            table: 'loan_workspaces',
            status: 'unconfigured',
            message: 'ยังไม่ได้ตั้งค่า Supabase (ใช้งาน LocalStorage ได้ทันที)',
          },
          {
            schema: hubSchema,
            table: 'push_subscriptions',
            status: 'unconfigured',
            message: 'ยังไม่ได้ตั้งค่า Supabase (รัน 05_push_notifications_schema.sql)',
          },
        ] satisfies SchemaCheckResult[],
      },
      { headers: NO_STORE }
    );
  }

  const [hubResult, gunkeyResult, subtrackResult, condoloanResult, pushResult] =
    await Promise.all([
      checkUserSchema(hubSchema, 'apps'),
      checkAdminSchema(gunkeySchema, 'property_settings'),
      checkUserSchema(subtrackSchema, 'subscriptions'),
      checkUserSchema(condoloanSchema, 'loan_workspaces'),
      checkUserSchema(hubSchema, 'push_subscriptions'),
    ]);

  return NextResponse.json(
    {
      checkedAt: new Date().toISOString(),
      mode: 'supabase',
      env: envStatus,
      schemas: [hubResult, gunkeyResult, subtrackResult, condoloanResult, pushResult],
    },
    { headers: NO_STORE }
  );
}

async function checkUserSchema(schema: string, table: string): Promise<SchemaCheckResult> {
  try {
    const client = await getSupabaseServerClient(schema);
    if (!client) {
      return { schema, table, status: 'unconfigured', message: 'Supabase client ไม่พร้อมใช้งาน' };
    }
    const { error } = await client.from(table).select('id').limit(1);
    if (error) {
      return { schema, table, status: 'error', message: error.message };
    }
    return { schema, table, status: 'ok', message: 'เชื่อมต่อสำเร็จและอ่านข้อมูลได้' };
  } catch (err) {
    return {
      schema,
      table,
      status: 'error',
      message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ',
    };
  }
}

async function checkAdminSchema(schema: string, table: string): Promise<SchemaCheckResult> {
  if (!isAdminConfigured()) {
    return {
      schema,
      table,
      status: 'unconfigured',
      message: 'ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY',
    };
  }
  try {
    const admin = getSupabaseAdminClient(schema);
    if (!admin) {
      return { schema, table, status: 'unconfigured', message: 'Admin client ไม่พร้อมใช้งาน' };
    }
    const { error } = await admin.from(table).select('id').limit(1);
    if (error) {
      return { schema, table, status: 'error', message: error.message };
    }
    return { schema, table, status: 'ok', message: 'เชื่อมต่อสำเร็จผ่าน service_role' };
  } catch (err) {
    return {
      schema,
      table,
      status: 'error',
      message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดไม่ทราบสาเหตุ',
    };
  }
}
