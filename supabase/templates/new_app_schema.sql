-- ============================================================================
-- MyHub — Template สำหรับเพิ่ม Schema แอปใหม่ในอนาคต
-- วิธีใช้:
--   1. ค้นหาและแทนที่ REPLACE_SCHEMA_NAME ด้วยชื่อ schema ตัวพิมพ์เล็ก เช่น finance, tasks, habits
--   2. รันไฟล์นี้ใน Supabase SQL Editor ของโปรเจกต์กลาง (myhub-prod)
--   3. เพิ่มชื่อ schema ใหม่ใน Settings -> Data API -> Exposed schemas
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS REPLACE_SCHEMA_NAME;

REVOKE ALL ON SCHEMA REPLACE_SCHEMA_NAME FROM PUBLIC;
GRANT USAGE ON SCHEMA REPLACE_SCHEMA_NAME TO authenticated, service_role;

-- ตารางตัวอย่าง (แก้ชื่อและคอลัมน์ตามต้องการ)
CREATE TABLE IF NOT EXISTS REPLACE_SCHEMA_NAME.items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index สำหรับ RLS filter และการเรียงลำดับ
CREATE INDEX IF NOT EXISTS idx_REPLACE_SCHEMA_NAME_items_user_created
  ON REPLACE_SCHEMA_NAME.items (user_id, created_at DESC);

-- ใช้ trigger helper กลางจาก schema hub (สร้างไว้ใน 00_schemas_and_grants.sql)
DROP TRIGGER IF EXISTS trg_items_updated_at ON REPLACE_SCHEMA_NAME.items;
CREATE TRIGGER trg_items_updated_at
  BEFORE UPDATE ON REPLACE_SCHEMA_NAME.items
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

-- Explicit least-privilege grants
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA REPLACE_SCHEMA_NAME TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA REPLACE_SCHEMA_NAME TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA REPLACE_SCHEMA_NAME TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA REPLACE_SCHEMA_NAME
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA REPLACE_SCHEMA_NAME
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

-- Row Level Security (บังคับใช้ทุกตารางใน exposed schema)
ALTER TABLE REPLACE_SCHEMA_NAME.items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "items_select_own" ON REPLACE_SCHEMA_NAME.items;
CREATE POLICY "items_select_own"
  ON REPLACE_SCHEMA_NAME.items FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "items_insert_own" ON REPLACE_SCHEMA_NAME.items;
CREATE POLICY "items_insert_own"
  ON REPLACE_SCHEMA_NAME.items FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "items_update_own" ON REPLACE_SCHEMA_NAME.items;
CREATE POLICY "items_update_own"
  ON REPLACE_SCHEMA_NAME.items FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "items_delete_own" ON REPLACE_SCHEMA_NAME.items;
CREATE POLICY "items_delete_own"
  ON REPLACE_SCHEMA_NAME.items FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
