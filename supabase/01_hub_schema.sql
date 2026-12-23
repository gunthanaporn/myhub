-- ============================================================================
-- MyHub — Step 01: Central Hub Schema (hub.apps & hub.quick_notes)
-- รันต่อจาก 00_schemas_and_grants.sql
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS hub;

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

-- 1. ทะเบียนเว็บแอปทั้งหมดใน MyHub (ทั้งแอปภายใน /apps/* และเว็บภายนอก .vercel.app)
CREATE TABLE IF NOT EXISTS hub.apps (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'external' CHECK (kind IN ('external', 'internal')),
  url TEXT NOT NULL DEFAULT '',
  schema_name TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'LayoutGrid',
  accent_color TEXT NOT NULL DEFAULT '#4f46e5',
  category TEXT NOT NULL DEFAULT 'personal',
  is_pinned BOOLEAN NOT NULL DEFAULT true,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, slug)
);

-- 2. แอปภายในตัวอย่าง: Quick Notes (สร้างไว้ใน /apps/notes)
CREATE TABLE IF NOT EXISTS hub.quick_notes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT 'general',
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes สำหรับเร่งความเร็ว query และ RLS filter
CREATE INDEX IF NOT EXISTS idx_hub_apps_user_sort
  ON hub.apps (user_id, sort_order, id);

CREATE INDEX IF NOT EXISTS idx_hub_quick_notes_user_pin
  ON hub.quick_notes (user_id, is_pinned DESC, updated_at DESC);

-- Triggers สำหรับ updated_at
DROP TRIGGER IF EXISTS trg_hub_apps_updated_at ON hub.apps;
CREATE TRIGGER trg_hub_apps_updated_at
  BEFORE UPDATE ON hub.apps
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_hub_quick_notes_updated_at ON hub.quick_notes;
CREATE TRIGGER trg_hub_quick_notes_updated_at
  BEFORE UPDATE ON hub.quick_notes
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

-- Explicit least-privilege grants (idempotent)
GRANT USAGE ON SCHEMA hub TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON hub.apps, hub.quick_notes TO authenticated;
GRANT ALL ON hub.apps, hub.quick_notes TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA hub TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION hub.set_updated_at() TO authenticated, service_role;

-- Row Level Security (RLS)
ALTER TABLE hub.apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE hub.quick_notes ENABLE ROW LEVEL SECURITY;

-- Policies: hub.apps
DROP POLICY IF EXISTS "hub_apps_select_own" ON hub.apps;
CREATE POLICY "hub_apps_select_own"
  ON hub.apps FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_apps_insert_own" ON hub.apps;
CREATE POLICY "hub_apps_insert_own"
  ON hub.apps FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_apps_update_own" ON hub.apps;
CREATE POLICY "hub_apps_update_own"
  ON hub.apps FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_apps_delete_own" ON hub.apps;
CREATE POLICY "hub_apps_delete_own"
  ON hub.apps FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies: hub.quick_notes
DROP POLICY IF EXISTS "hub_quick_notes_select_own" ON hub.quick_notes;
CREATE POLICY "hub_quick_notes_select_own"
  ON hub.quick_notes FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_quick_notes_insert_own" ON hub.quick_notes;
CREATE POLICY "hub_quick_notes_insert_own"
  ON hub.quick_notes FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_quick_notes_update_own" ON hub.quick_notes;
CREATE POLICY "hub_quick_notes_update_own"
  ON hub.quick_notes FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_quick_notes_delete_own" ON hub.quick_notes;
CREATE POLICY "hub_quick_notes_delete_own"
  ON hub.quick_notes FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
