-- ============================================================================
-- MyHub — Step 00: Shared Extensions, PostgreSQL Schemas & Least-Privilege Grants
-- รันไฟล์นี้เป็นลำดับแรกสุดใน Supabase SQL Editor ของโปรเจกต์กลาง (myhub-prod)
--
-- หลังรันไฟล์นี้เสร็จ อย่าลืมไปเปิด Exposed Schemas ใน Supabase Dashboard:
--   Settings -> Data API -> Exposed schemas -> เพิ่ม: hub, gunkey, subtrack
--   (ให้เหลือเป็น: public, hub, gunkey, subtrack)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. แยก Schema ชัดเจนต่อแอป (กันชื่อตารางชนกัน & แยกสิทธิ์ความปลอดภัย)
CREATE SCHEMA IF NOT EXISTS hub;
CREATE SCHEMA IF NOT EXISTS gunkey;
CREATE SCHEMA IF NOT EXISTS subtrack;

-- 2. ปิดสิทธิ์ PUBLIC เริ่มต้นเพื่อใช้หลัก Least Privilege
REVOKE ALL ON SCHEMA hub FROM PUBLIC;
REVOKE ALL ON SCHEMA gunkey FROM PUBLIC;
REVOKE ALL ON SCHEMA subtrack FROM PUBLIC;

-- 3. Schema: hub (ใช้โดย MyHub ผ่าน Supabase Auth + RLS)
GRANT USAGE ON SCHEMA hub TO authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA hub TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA hub TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA hub
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA hub
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA hub
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA hub
  GRANT ALL ON SEQUENCES TO service_role;

-- 4. Schema: subtrack (ใช้โดย SubTrack ผ่าน Supabase Auth + RLS)
GRANT USAGE ON SCHEMA subtrack TO authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA subtrack TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA subtrack TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA subtrack
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA subtrack
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA subtrack
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA subtrack
  GRANT ALL ON SEQUENCES TO service_role;

-- 5. Schema: gunkey (Server-only: เข้าถึงได้เฉพาะ service_role เท่านั้น!)
--    ห้ามให้ anon หรือ authenticated เข้าถึงตารางใน schema gunkey โดยตรง
REVOKE ALL ON SCHEMA gunkey FROM anon, authenticated;
GRANT USAGE ON SCHEMA gunkey TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA gunkey TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA gunkey TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA gunkey TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA gunkey
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA gunkey
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA gunkey
  GRANT ALL ON FUNCTIONS TO service_role;

-- 6. Helper trigger สำหรับอัปเดตคอลัมน์ updated_at อัตโนมัติ (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION hub.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION hub.set_updated_at() TO authenticated, service_role;
