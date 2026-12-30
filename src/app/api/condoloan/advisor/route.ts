import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale } from '@/lib/i18n/types';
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

  const cookieLocale = readLocaleFromRequest(request);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json<PayoffAdvisorApiResponse>(
      {
        ok: false,
        aiConfigured: isGeminiAdvisorConfigured(),
        error: trLocale(cookieLocale, 'รูปแบบข้อมูล JSON ไม่ถูกต้อง', 'Invalid JSON payload.', 'JSON 数据格式无效。'),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const locale = readLocaleFromRequest(request, body.locale);
  const normalizedState = validateAndNormalizeState(body.state);
  if (!normalizedState) {
    return NextResponse.json<PayoffAdvisorApiResponse>(
      {
        ok: false,
        aiConfigured: isGeminiAdvisorConfigured(),
        error: trLocale(locale, 'ข้อมูลสินเชื่อไม่สมบูรณ์หรือไม่ผ่านการตรวจสอบ', 'Loan data is incomplete or failed validation.', '房贷数据不完整或未通过校验。'),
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
        error: trLocale(locale, 'กรุณาระบุข้อมูลโปรไฟล์รายได้และค่าใช้จ่ายให้ถูกต้อง', 'Please enter a valid income and expense profile.', '请填写有效的收入与支出资料。'),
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
    safeTodayIso,
    locale
  );

  const aiResult = await generatePayoffAdviceWithGemini(analysis, {
    customQuestion,
    locale,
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
