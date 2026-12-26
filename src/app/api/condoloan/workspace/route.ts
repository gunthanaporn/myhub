import { NextRequest, NextResponse } from 'next/server';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import {
  fetchLoanWorkspaceRow,
  saveLoanWorkspaceWithLock,
} from '@/lib/server/condoloan-workspace';
import { getSupabasePublicConfig } from '@/lib/supabase/config';
import { getSupabaseServerClient, requireOwnerSession } from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET() {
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
      { error: 'ไม่สามารถเชื่อมต่อ Supabase ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  const loaded = await fetchLoanWorkspaceRow(client, session.user.id);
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
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: 'โหมดพรีวิวไม่รองรับการซิงก์ขึ้นคลาวด์' },
      { status: 400, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' },
      { status: 400, headers: NO_STORE }
    );
  }

  const normalized = validateAndNormalizeState(body.state);
  if (!normalized) {
    return NextResponse.json(
      { error: 'ข้อมูลสินเชื่อไม่สมบูรณ์หรือไม่ผ่านการตรวจสอบ' },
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
      { error: 'ไม่สามารถเชื่อมต่อ Supabase ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  const result = await saveLoanWorkspaceWithLock(client, session.user.id, normalized, {
    expectedRevision,
    forceOverwrite,
  });

  if (result.status === 'conflict') {
    return NextResponse.json(
      {
        conflict: true,
        error: 'พบการแก้ไขข้อมูลจากอุปกรณ์อื่นที่ใหม่กว่าบนคลาวด์',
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
