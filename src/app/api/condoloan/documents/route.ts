import { NextRequest, NextResponse } from 'next/server';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  CONDOLOAN_DOCS_BUCKET,
  MAX_DOCUMENT_BYTES,
} from '@/lib/condoloan/storage';
import {
  getSupabaseAdminClient,
  getSupabaseServerClient,
  requireOwnerSession,
} from '@/lib/supabase/server';

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

function isOwnedStoragePath(userId: string, storagePath: string): boolean {
  if (!storagePath || storagePath.includes('..') || storagePath.startsWith('/')) {
    return false;
  }
  return storagePath.startsWith(`${userId}/`);
}

function sanitizeBaseName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const ascii = withoutExt
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || 'doc';
}

async function getStorageClient() {
  // Prefer authenticated user client so Storage RLS applies; fall back to admin client if needed
  const userClient = await getSupabaseServerClient();
  if (userClient) return userClient;
  return getSupabaseAdminClient();
}

export async function GET(request: NextRequest) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: 'โหมดพรีวิวไม่รองรับการเปิดไฟล์จาก Supabase Storage' },
      { status: 400, headers: NO_STORE }
    );
  }

  const storagePath = request.nextUrl.searchParams.get('path')?.trim() ?? '';
  if (!isOwnedStoragePath(session.user.id, storagePath)) {
    return NextResponse.json(
      { error: 'ไม่มีสิทธิ์เข้าถึงไฟล์นี้หรือพาธไฟล์ไม่ถูกต้อง' },
      { status: 403, headers: NO_STORE }
    );
  }

  const client = await getStorageClient();
  if (!client) {
    return NextResponse.json(
      { error: 'ไม่สามารถเชื่อมต่อ Supabase Storage ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  let { data, error } = await client.storage
    .from(CONDOLOAN_DOCS_BUCKET)
    .createSignedUrl(storagePath, 300);

  if (error) {
    const admin = getSupabaseAdminClient();
    if (admin) {
      const retry = await admin.storage
        .from(CONDOLOAN_DOCS_BUCKET)
        .createSignedUrl(storagePath, 300);
      data = retry.data;
      error = retry.error;
    }
  }

  if (error || !data?.signedUrl) {
    return NextResponse.json(
      {
        error: `ไม่สามารถสร้างลิงก์เปิดไฟล์ได้ (${error?.message ?? 'ไม่พบไฟล์ใน Storage'})`,
      },
      { status: 404, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    { ok: true, signedUrl: data.signedUrl },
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
  if (session.mode === 'preview') {
    return NextResponse.json(
      { error: 'โหมดพรีวิวไม่สามารถอัปโหลดขึ้น Supabase Storage ได้' },
      { status: 400, headers: NO_STORE }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'รูปแบบข้อมูลอัปโหลดไม่ถูกต้อง (ต้องเป็น multipart/form-data)' },
      { status: 400, headers: NO_STORE }
    );
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'ไม่พบไฟล์ที่ต้องการอัปโหลด' },
      { status: 400, headers: NO_STORE }
    );
  }

  const mimeType = (file.type || '').trim().toLowerCase();
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      { error: 'รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น' },
      { status: 400, headers: NO_STORE }
    );
  }

  if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
    return NextResponse.json(
      { error: 'ขนาดไฟล์ต้องไม่เกิน 15 MB' },
      { status: 400, headers: NO_STORE }
    );
  }

  const ext = MIME_TO_EXT[mimeType] ?? 'bin';
  const year = new Date().getUTCFullYear();
  const baseName = sanitizeBaseName(file.name || 'document');
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${session.user.id}/${year}/${baseName}-${uniqueSuffix}.${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const client = await getStorageClient();
  if (!client) {
    return NextResponse.json(
      { error: 'ไม่สามารถเชื่อมต่อ Supabase Storage ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  let { error } = await client.storage
    .from(CONDOLOAN_DOCS_BUCKET)
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (error) {
    const admin = getSupabaseAdminClient();
    if (admin) {
      const retry = await admin.storage
        .from(CONDOLOAN_DOCS_BUCKET)
        .upload(storagePath, buffer, {
          contentType: mimeType,
          upsert: false,
        });
      error = retry.error;
    }
  }

  if (error) {
    const hint = /bucket|not found/i.test(error.message)
      ? ' (กรุณารันไฟล์ supabase/06_condoloan_metadata_and_docs.sql เพื่อสร้าง bucket condoloan-docs)'
      : '';
    return NextResponse.json(
      { error: `อัปโหลดไฟล์ไม่สำเร็จ: ${error.message}${hint}` },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      storagePath,
      fileName: file.name || `${baseName}.${ext}`,
      mimeType,
      fileSize: file.size,
    },
    { headers: NO_STORE }
  );
}

export async function DELETE(request: NextRequest) {
  const session = await requireOwnerSession();
  if (session.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  if (session.mode === 'forbidden') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: NO_STORE });
  }
  if (session.mode === 'preview') {
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  let storagePath = '';
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.storagePath === 'string') {
      storagePath = body.storagePath.trim();
    }
  } catch {
    storagePath = request.nextUrl.searchParams.get('path')?.trim() ?? '';
  }

  if (!isOwnedStoragePath(session.user.id, storagePath)) {
    return NextResponse.json(
      { error: 'ไม่มีสิทธิ์ลบไฟล์นี้หรือพาธไฟล์ไม่ถูกต้อง' },
      { status: 403, headers: NO_STORE }
    );
  }

  const client = await getStorageClient();
  if (!client) {
    return NextResponse.json(
      { error: 'ไม่สามารถเชื่อมต่อ Supabase Storage ได้' },
      { status: 500, headers: NO_STORE }
    );
  }

  let { error } = await client.storage.from(CONDOLOAN_DOCS_BUCKET).remove([storagePath]);
  if (error) {
    const admin = getSupabaseAdminClient();
    if (admin) {
      const retry = await admin.storage.from(CONDOLOAN_DOCS_BUCKET).remove([storagePath]);
      error = retry.error;
    }
  }

  if (error) {
    return NextResponse.json(
      { error: `ลบไฟล์ออกจาก Storage ไม่สำเร็จ: ${error.message}` },
      { status: 500, headers: NO_STORE }
    );
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
