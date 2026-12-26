-- ============================================================================
-- MyHub — Step 06: CondoLoan Dedicated Metadata, Sync Revision & Document Vault
-- รันต่อจาก 04_condoloan_schema.sql (Idempotent: รันซ้ำได้อย่างปลอดภัย)
-- 1. แยกคอลัมน์ metadata JSONB ออกจาก scheduled_payments.__configMeta
-- 2. เพิ่มคอลัมน์ revision สำหรับป้องกันการเขียนทับข้อมูลข้ามอุปกรณ์ (Optimistic Lock)
-- 3. ย้ายข้อมูล __configMeta เดิม (ถ้ามี) ไปยัง metadata และลบคีย์เก่าออกจาก scheduled_payments
-- 4. สร้าง Private Storage Bucket `condoloan-docs` พร้อม RLS policies ต่อผู้ใช้
-- ============================================================================

-- 1. เพิ่มคอลัมน์ metadata และ revision ใน condoloan.loan_workspaces
ALTER TABLE condoloan.loan_workspaces
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE condoloan.loan_workspaces
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1
    CHECK (revision >= 1);

-- 2. Backfill ข้อมูลจาก scheduled_payments.__configMeta -> metadata แบบปลอดภัย (ไม่ทับค่าที่มีอยู่แล้วใน metadata)
UPDATE condoloan.loan_workspaces
SET
  metadata = (scheduled_payments -> '__configMeta') || COALESCE(metadata, '{}'::jsonb),
  scheduled_payments = scheduled_payments - '__configMeta'
WHERE
  jsonb_typeof(scheduled_payments) = 'object'
  AND scheduled_payments ? '__configMeta'
  AND jsonb_typeof(scheduled_payments -> '__configMeta') = 'object';

-- 3. สร้าง Private Storage Bucket สำหรับเก็บใบเสร็จค่างวด สัญญาเงินกู้ อช.2 และเอกสารคอนโด
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'condoloan-docs',
  'condoloan-docs',
  false,
  15728640,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 4. Storage RLS Policies: อนุญาตให้เจ้าของบัญชีเข้าถึงเฉพาะโฟลเดอร์ <auth.uid()>/... ของตนเองเท่านั้น
DROP POLICY IF EXISTS "condoloan_docs_select_own" ON storage.objects;
CREATE POLICY "condoloan_docs_select_own"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'condoloan-docs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS "condoloan_docs_insert_own" ON storage.objects;
CREATE POLICY "condoloan_docs_insert_own"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'condoloan-docs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS "condoloan_docs_update_own" ON storage.objects;
CREATE POLICY "condoloan_docs_update_own"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'condoloan-docs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'condoloan-docs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS "condoloan_docs_delete_own" ON storage.objects;
CREATE POLICY "condoloan_docs_delete_own"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'condoloan-docs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- 5. แจ้ง PostgREST ให้รีโหลด Schema Cache ทันทีหลังเพิ่มคอลัมน์ metadata และ revision
NOTIFY pgrst, 'reload schema';
