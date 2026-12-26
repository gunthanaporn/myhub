-- ============================================================================
-- MyHub — Step 04: CondoLoan Tracker Schema (condoloan.loan_workspaces)
-- รันต่อจาก 00_schemas_and_grants.sql และเพิ่ม `condoloan` ใน
-- Supabase Dashboard → Settings → Data API → Exposed schemas
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS condoloan;

-- ปิดสิทธิ์ PUBLIC เริ่มต้นเพื่อใช้หลัก Least Privilege
REVOKE ALL ON SCHEMA condoloan FROM PUBLIC;
GRANT USAGE ON SCHEMA condoloan TO authenticated, service_role;

-- Helper trigger สำหรับอัปเดตคอลัมน์ updated_at อัตโนมัติ (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION condoloan.set_updated_at()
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

-- ตารางหลักเก็บข้อมูลสินเชื่อคอนโด การชำระรายงวด การโปะกลางเดือน และค่าใช้จ่ายคอนโด (1 workspace ต่อผู้ใช้)
CREATE TABLE IF NOT EXISTS condoloan.loan_workspaces (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  condo_name TEXT NOT NULL DEFAULT 'คอนโดของฉัน',
  initial_loan_amount NUMERIC(14, 2) NOT NULL CHECK (initial_loan_amount > 0),
  start_date DATE NOT NULL,
  term_months INTEGER NOT NULL CHECK (term_months BETWEEN 12 AND 600),
  scheduled_payment NUMERIC(12, 2) NOT NULL CHECK (scheduled_payment > 0),
  due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  refinance_milestone_months INTEGER NOT NULL DEFAULT 36 CHECK (refinance_milestone_months BETWEEN 1 AND 600),
  rate_schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_payments JSONB NOT NULL DEFAULT '{}'::jsonb,
  ad_hoc_payments JSONB NOT NULL DEFAULT '[]'::jsonb,
  expenses JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_condoloan_workspaces_user
  ON condoloan.loan_workspaces (user_id);

DROP TRIGGER IF EXISTS trg_condoloan_workspaces_updated_at ON condoloan.loan_workspaces;
CREATE TRIGGER trg_condoloan_workspaces_updated_at
  BEFORE UPDATE ON condoloan.loan_workspaces
  FOR EACH ROW EXECUTE FUNCTION condoloan.set_updated_at();

-- Explicit least-privilege grants (idempotent)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA condoloan TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA condoloan TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA condoloan TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION condoloan.set_updated_at() TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA condoloan
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA condoloan
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA condoloan
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA condoloan
  GRANT ALL ON SEQUENCES TO service_role;

-- Row Level Security (บังคับใช้ทุกตารางใน exposed schema)
ALTER TABLE condoloan.loan_workspaces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "condoloan_workspaces_select_own" ON condoloan.loan_workspaces;
CREATE POLICY "condoloan_workspaces_select_own"
  ON condoloan.loan_workspaces FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "condoloan_workspaces_insert_own" ON condoloan.loan_workspaces;
CREATE POLICY "condoloan_workspaces_insert_own"
  ON condoloan.loan_workspaces FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "condoloan_workspaces_update_own" ON condoloan.loan_workspaces;
CREATE POLICY "condoloan_workspaces_update_own"
  ON condoloan.loan_workspaces FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "condoloan_workspaces_delete_own" ON condoloan.loan_workspaces;
CREATE POLICY "condoloan_workspaces_delete_own"
  ON condoloan.loan_workspaces FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
