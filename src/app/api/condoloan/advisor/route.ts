import { NextRequest, NextResponse } from 'next/server';
import {
  evaluatePayoffAdvisor,
  normalizeFinancialProfile,
} from '@/lib/condoloan/advisor';
import { getBangkokTodayIso, isValidIsoDate } from '@/lib/condoloan/dates';
import { validateAndNormalizeState } from '@/lib/condoloan/storage';
import type { PayoffAdvisorApiResponse } from '@/lib/condoloan/types';
import {
  generatePayoffAdviceWithGemini,
  isGeminiAdvisorConfigured,
} from '@/lib/server/payoff-advisor-ai';
import { requireOwnerSession } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET() {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  return NextResponse.json(
    {
      ok: true,
      aiConfigured: isGeminiAdvisorConfigured(),
    },
    { headers: NO_STORE }
  );
}

export async function POST(request: NextRequest) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json<PayoffAdvisorApiResponse>(
      {
        ok: false,
        aiConfigured: isGeminiAdvisorConfigured(),
        error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const normalizedState = validateAndNormalizeState(body.state);
  if (!normalizedState) {
    return NextResponse.json<PayoffAdvisorApiResponse>(
      {
        ok: false,
        aiConfigured: isGeminiAdvisorConfigured(),
        error: 'ข้อมูลสินเชื่อไม่สมบูรณ์หรือไม่ผ่านการตรวจสอบ',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const normalizedProfile = normalizeFinancialProfile(
    body.financialProfile ?? normalizedState.financialProfile
  );
  if (!normalizedProfile) {
    return NextResponse.json<PayoffAdvisorApiResponse>(
      {
        ok: false,
        aiConfigured: isGeminiAdvisorConfigured(),
        error: 'กรุณาระบุข้อมูลโปรไฟล์รายได้และค่าใช้จ่ายให้ถูกต้อง',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const rawToday = typeof body.todayIso === 'string' ? body.todayIso.trim() : '';
  const safeTodayIso = isValidIsoDate(rawToday) ? rawToday : getBangkokTodayIso();

  const rawQuestion =
    typeof body.customQuestion === 'string'
      ? body.customQuestion.replace(/\s+/g, ' ').trim().slice(0, 300)
      : '';
  const customQuestion = rawQuestion || undefined;

  const analysis = evaluatePayoffAdvisor(
    normalizedState,
    normalizedProfile,
    safeTodayIso
  );

  const aiResult = await generatePayoffAdviceWithGemini(analysis, {
    customQuestion,
  });

  return NextResponse.json<PayoffAdvisorApiResponse>(
    {
      ok: true,
      source: aiResult.source,
      ...(aiResult.model ? { model: aiResult.model } : {}),
      aiConfigured: aiResult.aiConfigured,
      ...(aiResult.fallbackReason ? { fallbackReason: aiResult.fallbackReason } : {}),
      generatedAt: new Date().toISOString(),
      analysis,
      narrative: aiResult.narrative,
    },
    { headers: NO_STORE }
  );
}
