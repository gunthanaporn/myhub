-- ============================================================================
-- MyHub — Step 03: SubTrack Schema (ย้ายจาก public -> schema subtrack)
-- ใช้ร่วมกับ Supabase Auth + RLS (TO authenticated + (SELECT auth.uid()))
-- รันต่อจาก 00_schemas_and_grants.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS subtrack;

-- 1. Subscriptions table
CREATE TABLE IF NOT EXISTS subtrack.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  color TEXT NOT NULL DEFAULT '#4f46e5',
  icon_text TEXT NOT NULL DEFAULT 'SB',
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly', 'semiannual', 'quarterly', 'weekly')),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  currency TEXT NOT NULL DEFAULT 'THB' CHECK (currency IN ('THB', 'USD', 'JPY', 'EUR', 'SGD')),
  start_date DATE NOT NULL DEFAULT current_date,
  next_billing_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trial', 'paused', 'cancelled')),
  share_role TEXT NOT NULL DEFAULT 'solo' CHECK (share_role IN ('solo', 'host', 'member')),
  split_mode TEXT NOT NULL DEFAULT 'equal' CHECK (split_mode IN ('equal', 'custom')),
  total_slots INTEGER NOT NULL DEFAULT 1 CHECK (total_slots >= 1),
  my_custom_share NUMERIC(12, 2),
  host_name TEXT,
  payment_method TEXT NOT NULL DEFAULT '',
  remind_days_before INTEGER NOT NULL DEFAULT 7 CHECK (remind_days_before >= 0),
  manage_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  price_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Group sharing members table
CREATE TABLE IF NOT EXISTS subtrack.subscription_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subtrack.subscriptions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  share_amount NUMERIC(12, 2),
  is_paid_current_cycle BOOLEAN NOT NULL DEFAULT false,
  last_paid_at TIMESTAMPTZ,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2b. Per-cycle member payment history table
CREATE TABLE IF NOT EXISTS subtrack.member_payment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subtrack.subscriptions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  member_name TEXT NOT NULL,
  cycle_date DATE NOT NULL,
  amount_thb NUMERIC(12, 2) NOT NULL CHECK (amount_thb >= 0),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, member_id, cycle_date)
);

-- 3. Per-user settings table
CREATE TABLE IF NOT EXISTS subtrack.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  usd_to_thb NUMERIC(8, 2) NOT NULL DEFAULT 35.00 CHECK (usd_to_thb > 0),
  exchange_rates JSONB NOT NULL DEFAULT '{"USD":35,"JPY":0.23,"EUR":38,"SGD":26}'::jsonb,
  exchange_rates_updated_at TIMESTAMPTZ,
  default_yearly_remind_days INTEGER NOT NULL DEFAULT 30 CHECK (default_yearly_remind_days >= 0),
  default_monthly_remind_days INTEGER NOT NULL DEFAULT 3 CHECK (default_monthly_remind_days >= 0),
  monthly_budget_thb NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_budget_thb >= 0),
  browser_notifications BOOLEAN NOT NULL DEFAULT false,
  prompt_pay_id TEXT NOT NULL DEFAULT '',
  prompt_pay_name TEXT NOT NULL DEFAULT '',
  spend_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  webhook_alerts_enabled BOOLEAN NOT NULL DEFAULT false,
  discord_webhook_url TEXT NOT NULL DEFAULT '',
  telegram_bot_token TEXT NOT NULL DEFAULT '',
  telegram_chat_id TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent column/constraint migrations for existing deployments in schema subtrack
ALTER TABLE subtrack.user_settings
  ADD COLUMN IF NOT EXISTS monthly_budget_thb NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_budget_thb >= 0),
  ADD COLUMN IF NOT EXISTS browser_notifications BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS prompt_pay_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS prompt_pay_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS exchange_rates JSONB NOT NULL DEFAULT '{"USD":35,"JPY":0.23,"EUR":38,"SGD":26}'::jsonb,
  ADD COLUMN IF NOT EXISTS exchange_rates_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS spend_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS webhook_alerts_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS discord_webhook_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS telegram_bot_token TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT NOT NULL DEFAULT '';

ALTER TABLE subtrack.subscriptions
  ADD COLUMN IF NOT EXISTS price_history JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE subtrack.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_currency_check,
  ADD CONSTRAINT subscriptions_currency_check
    CHECK (currency IN ('THB', 'USD', 'JPY', 'EUR', 'SGD'));

ALTER TABLE subtrack.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_billing_cycle_check,
  ADD CONSTRAINT subscriptions_billing_cycle_check
    CHECK (billing_cycle IN ('monthly', 'yearly', 'semiannual', 'quarterly', 'weekly'));

-- Indexes (including user_id indexes for RLS performance)
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_next_date
  ON subtrack.subscriptions (user_id, next_billing_date);

CREATE INDEX IF NOT EXISTS idx_subscription_members_sub_id
  ON subtrack.subscription_members (subscription_id);

CREATE INDEX IF NOT EXISTS idx_subscription_members_user_id
  ON subtrack.subscription_members (user_id);

CREATE INDEX IF NOT EXISTS idx_member_payment_history_sub_cycle
  ON subtrack.member_payment_history (subscription_id, cycle_date DESC);

CREATE INDEX IF NOT EXISTS idx_member_payment_history_user_id
  ON subtrack.member_payment_history (user_id);

-- Updated_at trigger (SECURITY INVOKER)
CREATE OR REPLACE FUNCTION subtrack.set_updated_at()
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

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON subtrack.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON subtrack.subscriptions
  FOR EACH ROW EXECUTE FUNCTION subtrack.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON subtrack.user_settings;
CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON subtrack.user_settings
  FOR EACH ROW EXECUTE FUNCTION subtrack.set_updated_at();

-- Explicit least-privilege grants (idempotent)
GRANT USAGE ON SCHEMA subtrack TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA subtrack TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA subtrack TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA subtrack TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION subtrack.set_updated_at() TO authenticated, service_role;

-- Enable Row Level Security
ALTER TABLE subtrack.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subtrack.subscription_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE subtrack.member_payment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE subtrack.user_settings ENABLE ROW LEVEL SECURITY;

-- Policies for subtrack.subscriptions
DROP POLICY IF EXISTS "subscriptions_select_own" ON subtrack.subscriptions;
CREATE POLICY "subscriptions_select_own"
  ON subtrack.subscriptions FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscriptions_insert_own" ON subtrack.subscriptions;
CREATE POLICY "subscriptions_insert_own"
  ON subtrack.subscriptions FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscriptions_update_own" ON subtrack.subscriptions;
CREATE POLICY "subscriptions_update_own"
  ON subtrack.subscriptions FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscriptions_delete_own" ON subtrack.subscriptions;
CREATE POLICY "subscriptions_delete_own"
  ON subtrack.subscriptions FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for subtrack.subscription_members
DROP POLICY IF EXISTS "subscription_members_select_own" ON subtrack.subscription_members;
CREATE POLICY "subscription_members_select_own"
  ON subtrack.subscription_members FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscription_members_insert_own" ON subtrack.subscription_members;
CREATE POLICY "subscription_members_insert_own"
  ON subtrack.subscription_members FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscription_members_update_own" ON subtrack.subscription_members;
CREATE POLICY "subscription_members_update_own"
  ON subtrack.subscription_members FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "subscription_members_delete_own" ON subtrack.subscription_members;
CREATE POLICY "subscription_members_delete_own"
  ON subtrack.subscription_members FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for subtrack.member_payment_history
DROP POLICY IF EXISTS "member_payment_history_select_own" ON subtrack.member_payment_history;
CREATE POLICY "member_payment_history_select_own"
  ON subtrack.member_payment_history FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "member_payment_history_insert_own" ON subtrack.member_payment_history;
CREATE POLICY "member_payment_history_insert_own"
  ON subtrack.member_payment_history FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "member_payment_history_update_own" ON subtrack.member_payment_history;
CREATE POLICY "member_payment_history_update_own"
  ON subtrack.member_payment_history FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "member_payment_history_delete_own" ON subtrack.member_payment_history;
CREATE POLICY "member_payment_history_delete_own"
  ON subtrack.member_payment_history FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Policies for subtrack.user_settings
DROP POLICY IF EXISTS "user_settings_select_own" ON subtrack.user_settings;
CREATE POLICY "user_settings_select_own"
  ON subtrack.user_settings FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_settings_insert_own" ON subtrack.user_settings;
CREATE POLICY "user_settings_insert_own"
  ON subtrack.user_settings FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_settings_update_own" ON subtrack.user_settings;
CREATE POLICY "user_settings_update_own"
  ON subtrack.user_settings FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_settings_delete_own" ON subtrack.user_settings;
CREATE POLICY "user_settings_delete_own"
  ON subtrack.user_settings FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
