import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale } from '@/lib/i18n/types';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import {
  fetchLoanWorkspaceRow,
  saveLoanWorkspaceWithLock,
} from '@/lib/server/condoloan-workspace';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { mode: 'preview', state: null, revision: null, updatedAt: null },
      { headers: NO_STORE }
    );
  }

  const { condoloanSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(condoloanSchema);
  if (!client) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่สามารถเชื่อมต่อ Supabase ได้', 'Unable to connect to Supabase.', '无法连接 Supabase。') },
      { status: 500, headers: NO_STORE }
    );
  }

  const loaded = await fetchLoanWorkspaceRow(client, session.user.id, locale);
  if (!loaded.tableReady && loaded.error) {
    return NextResponse.json(
      { error: loaded.error },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      mode: 'authenticated',
      state: loaded.state,
      revision: loaded.revision,
      updatedAt: loaded.updatedAt,
      schemaMode: loaded.schemaMode,
    },
    { headers: NO_STORE }
  );
}

export async function PUT(request: NextRequest) {
  const locale = readLocaleFromRequest(request);
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: trLocale(locale, 'โหมดพรีวิวไม่รองรับการซิงก์ขึ้นคลาวด์', 'Preview mode does not support cloud sync.', '预览模式不支持云端同步。') },
      { status: 400, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: trLocale(locale, 'รูปแบบข้อมูล JSON ไม่ถูกต้อง', 'Invalid JSON payload.', 'JSON 数据格式无效。') },
      { status: 400, headers: NO_STORE }
    );
  }

  const normalized = validateAndNormalizeState(body.state);
  if (!normalized) {
    return NextResponse.json(
      { error: trLocale(locale, 'ข้อมูลสินเชื่อไม่สมบูรณ์หรือไม่ผ่านการตรวจสอบ', 'Loan data is incomplete or failed validation.', '房贷数据不完整或未通过校验。') },
      { status: 400, headers: NO_STORE }
    );
  }

  const rawExpectedRev = body.expectedRevision;
  const expectedRevision =
    rawExpectedRev === null || rawExpectedRev === undefined || rawExpectedRev === ''
      ? null
      : Number.isFinite(Number(rawExpectedRev)) && Number(rawExpectedRev) >= 1
        ? Math.round(Number(rawExpectedRev))
        : null;
  const forceOverwrite = Boolean(body.forceOverwrite);

  const { condoloanSchema } = getSupabasePublicConfig();
  const client = await getSupabaseServerClient(condoloanSchema);
  if (!client) {
    return NextResponse.json(
      { error: trLocale(locale, 'ไม่สามารถเชื่อมต่อ Supabase ได้', 'Unable to connect to Supabase.', '无法连接 Supabase。') },
      { status: 500, headers: NO_STORE }
    );
  }

  const result = await saveLoanWorkspaceWithLock(client, session.user.id, normalized, {
    expectedRevision,
    forceOverwrite,
    locale,
  });

  if (result.status === 'conflict') {
    return NextResponse.json(
      {
        conflict: true,
        error: trLocale(locale, 'พบการแก้ไขข้อมูลจากอุปกรณ์อื่นที่ใหม่กว่าบนคลาวด์', 'Newer changes from another device were found in the cloud.', '检测到其他设备在云端保存了更新的数据。'),
        remoteState: result.remoteState,
        remoteRevision: result.remoteRevision,
        remoteUpdatedAt: result.remoteUpdatedAt,
      },
      { status: 409, headers: NO_STORE }
    );
  }

  if (result.status === 'error') {
    return NextResponse.json(
      { error: result.error },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      revision: result.revision,
      updatedAt: result.updatedAt,
      schemaMode: result.schemaMode,
    },
    { headers: NO_STORE }
  );
}
