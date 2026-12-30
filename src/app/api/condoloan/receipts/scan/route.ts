import { NextRequest, NextResponse } from 'next/server';
import { readLocaleFromRequest } from '@/lib/i18n/server';
import { trLocale } from '@/lib/i18n/types';
import {
  ALLOWED_SCAN_MIME_TYPES,
  inferReceiptMimeType,
  isGeminiVisionConfigured,
  MAX_RECEIPT_SCAN_BYTES,
  scanReceiptFile,
} from '@/lib/server/receipt-scanner';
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
      aiVisionConfigured: isGeminiVisionConfigured(),
      maxBytes: MAX_RECEIPT_SCAN_BYTES,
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
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        aiVisionConfigured: isGeminiVisionConfigured(),
        error: trLocale(cookieLocale, 'รูปแบบข้อมูลไม่ถูกต้อง (ต้องส่งเป็น multipart/form-data)', 'Invalid request format (expected multipart/form-data).', '请求格式无效（需为 multipart/form-data）。'),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const locale = readLocaleFromRequest(request, formData.get('locale'));
  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      {
        ok: false,
        aiVisionConfigured: isGeminiVisionConfigured(),
        error: trLocale(locale, 'ไม่พบไฟล์ใบเสร็จที่ต้องการสแกน', 'No receipt file found to scan.', '未找到需要扫描的收据文件。'),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const mimeType = inferReceiptMimeType(file.type, file.name);
  if (!ALLOWED_SCAN_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      {
        ok: false,
        aiVisionConfigured: isGeminiVisionConfigured(),
        error: trLocale(locale, 'รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น', 'Only image files (JPG, PNG, WebP, HEIC) and PDF files are supported.', '仅支持图片文件（JPG、PNG、WebP、HEIC）和 PDF 文件。'),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  if (file.size <= 0 || file.size > MAX_RECEIPT_SCAN_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        aiVisionConfigured: isGeminiVisionConfigured(),
        error: trLocale(locale, 'ขนาดไฟล์สำหรับสแกนต้องไม่เกิน 4.2 MB', 'File size for scanning must not exceed 4.2 MB.', '扫描文件大小不得超过 4.2 MB。'),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const preferAi = formData.get('preferAi') === 'true';
  const rawPassword = formData.get('pdfPassword');
  const pdfPassword =
    typeof rawPassword === 'string' && rawPassword.length > 0 && rawPassword.length <= 128
      ? rawPassword
      : undefined;
  const buffer = new Uint8Array(await file.arrayBuffer());

  const result = await scanReceiptFile({
    buffer,
    mimeType,
    fileName: file.name,
    preferAi,
    pdfPassword,
    locale,
  });

  if (!result.ok) {
    return NextResponse.json(result, {
      status: result.needsPassword || result.aiVisionConfigured ? 422 : 503,
      headers: NO_STORE,
    });
  }

  return NextResponse.json(result, { headers: NO_STORE });
}
