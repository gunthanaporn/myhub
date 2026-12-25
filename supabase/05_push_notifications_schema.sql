-- ============================================================================
-- MyHub — Step 05: Central Web Push Notifications (hub.push_subscriptions & logs)
-- รันต่อจาก 01_hub_schema.sql (อยู่ใน schema `hub` ที่เปิด Exposed อยู่แล้ว)
-- ใช้ระบบแจ้งเตือนกลางร่วมกันได้ทุกแอปใน MyHub (เริ่มที่ CondoLoan Tracker)
-- ============================================================================

-- 1. เก็บ Push Subscription ของแต่ละอุปกรณ์ (iPhone PWA / Android / Desktop)
CREATE TABLE IF NOT EXISTS hub.push_subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  device_label TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT true,
  notify_condoloan_due BOOLEAN NOT NULL DEFAULT true,
  notify_condoloan_due_days_before INTEGER NOT NULL DEFAULT 3
    CHECK (notify_condoloan_due_days_before BETWEEN 0 AND 14),
  notify_condoloan_refinance BOOLEAN NOT NULL DEFAULT true,
  last_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

-- 2. บันทึกการส่งแจ้งเตือนเพื่อกันส่งซ้ำในวัน/งวดเดียวกัน (Idempotent Cron)
CREATE TABLE IF NOT EXISTS hub.push_notification_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app_slug TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT '/',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_hub_push_subs_user_enabled
  ON hub.push_subscriptions (user_id, enabled);

CREATE INDEX IF NOT EXISTS idx_hub_push_logs_user_sent
  ON hub.push_notification_logs (user_id, sent_at DESC);

DROP TRIGGER IF EXISTS trg_hub_push_subscriptions_updated_at ON hub.push_subscriptions;
CREATE TRIGGER trg_hub_push_subscriptions_updated_at
  BEFORE UPDATE ON hub.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

-- Explicit least-privilege grants (idempotent)
GRANT SELECT, INSERT, UPDATE, DELETE ON hub.push_subscriptions TO authenticated;
GRANT SELECT, DELETE ON hub.push_notification_logs TO authenticated;
GRANT ALL ON hub.push_subscriptions, hub.push_notification_logs TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA hub TO authenticated, service_role;

-- Row Level Security (RLS)
ALTER TABLE hub.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hub.push_notification_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_push_subs_select_own" ON hub.push_subscriptions;
CREATE POLICY "hub_push_subs_select_own"
  ON hub.push_subscriptions FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_push_subs_insert_own" ON hub.push_subscriptions;
CREATE POLICY "hub_push_subs_insert_own"
  ON hub.push_subscriptions FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_push_subs_update_own" ON hub.push_subscriptions;
CREATE POLICY "hub_push_subs_update_own"
  ON hub.push_subscriptions FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_push_subs_delete_own" ON hub.push_subscriptions;
CREATE POLICY "hub_push_subs_delete_own"
  ON hub.push_subscriptions FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_push_logs_select_own" ON hub.push_notification_logs;
CREATE POLICY "hub_push_logs_select_own"
  ON hub.push_notification_logs FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "hub_push_logs_delete_own" ON hub.push_notification_logs;
CREATE POLICY "hub_push_logs_delete_own"
  ON hub.push_notification_logs FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
