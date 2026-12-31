-- ============================================================================
-- CarFleet — Server-only PostgreSQL Schema (shared Supabase project: myhub)
-- Security model: mirrors `gunkey` — zero anon/authenticated access,
-- strictly accessed via `service_role` from server-side route handlers.
--
-- After running this SQL:
--   Settings -> Data API -> Exposed schemas -> append `carfleet`
--   (e.g. graphql_public, hub, gunkey, subtrack, public, condoloan, carfleet)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS carfleet;

-- Lock down schema completely from PUBLIC, anon, and authenticated roles
REVOKE ALL ON SCHEMA carfleet FROM PUBLIC;
REVOKE ALL ON SCHEMA carfleet FROM anon, authenticated;
GRANT USAGE ON SCHEMA carfleet TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA carfleet
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA carfleet
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA carfleet
  GRANT ALL ON FUNCTIONS TO service_role;

-- 1. App settings & independent single-passcode auth state (singleton row id = 1)
CREATE TABLE IF NOT EXISTS carfleet.app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_name TEXT NOT NULL DEFAULT 'CarFleet',
  partner_name TEXT NOT NULL DEFAULT 'เพื่อน (ผู้ดูแลปล่อยเช่า)',
  default_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00 CHECK (default_commission_pct >= 0 AND default_commission_pct <= 100),
  default_commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (default_commission_type IN ('percent', 'fixed')),
  default_commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (default_commission_amount >= 0),
  partner_share_token TEXT NOT NULL DEFAULT '',
  partner_share_enabled BOOLEAN NOT NULL DEFAULT false,
  partner_share_can_book BOOLEAN NOT NULL DEFAULT false,
  tax_marginal_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 15.00 CHECK (tax_marginal_rate_pct >= 0 AND tax_marginal_rate_pct <= 35),
  passcode_hash TEXT NOT NULL DEFAULT '',
  must_change_passcode BOOLEAN NOT NULL DEFAULT true,
  passcode_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Vehicles (3+ rental cars; financed or paid-off)
CREATE TABLE IF NOT EXISTS carfleet.vehicles (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  license_plate TEXT NOT NULL DEFAULT '',
  brand_model TEXT NOT NULL DEFAULT '',
  year INTEGER,
  color_tag TEXT NOT NULL DEFAULT '#0284c7',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'inactive')),
  commission_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  daily_rate_ref NUMERIC(10,2) NOT NULL DEFAULT 800 CHECK (daily_rate_ref >= 0),
  is_financed BOOLEAN NOT NULL DEFAULT false,
  finance_provider TEXT NOT NULL DEFAULT '',
  contract_no TEXT NOT NULL DEFAULT '',
  down_payment NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (down_payment >= 0),
  monthly_installment NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (monthly_installment >= 0),
  installment_due_day INTEGER NOT NULL DEFAULT 5 CHECK (installment_due_day BETWEEN 1 AND 31),
  total_installments INTEGER NOT NULL DEFAULT 0 CHECK (total_installments >= 0),
  paid_installments_initial INTEGER NOT NULL DEFAULT 0 CHECK (paid_installments_initial >= 0),
  finance_start_date DATE,
  current_odometer INTEGER NOT NULL DEFAULT 0 CHECK (current_odometer >= 0),
  next_service_odometer INTEGER CHECK (next_service_odometer IS NULL OR next_service_odometer >= 0),
  insurance_expiry DATE,
  tax_expiry DATE,
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Payout settlement batches (grouped partner transfer reconciliation)
CREATE TABLE IF NOT EXISTS carfleet.payout_batches (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payout_date DATE NOT NULL,
  partner_name TEXT NOT NULL DEFAULT '',
  rentals_count INTEGER NOT NULL DEFAULT 0 CHECK (rentals_count >= 0),
  gross_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  deductions_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  reference_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Partner rental logs & payout reconciliation
CREATE TABLE IF NOT EXISTS carfleet.rental_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id BIGINT NOT NULL REFERENCES carfleet.vehicles(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  rental_days INTEGER NOT NULL CHECK (rental_days >= 1),
  gross_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (gross_amount >= 0),
  commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  commission_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  partner_deductions NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (partner_deductions >= 0),
  net_owner_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  payout_status TEXT NOT NULL DEFAULT 'pending' CHECK (payout_status IN ('pending', 'paid')),
  payout_date DATE,
  payout_batch_id BIGINT REFERENCES carfleet.payout_batches(id) ON DELETE SET NULL,
  booking_status TEXT NOT NULL DEFAULT 'reserved' CHECK (booking_status IN ('reserved', 'active', 'completed', 'cancelled')),
  pickup_time TEXT NOT NULL DEFAULT '',
  return_time TEXT NOT NULL DEFAULT '',
  deposit_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  deposit_status TEXT NOT NULL DEFAULT 'none' CHECK (deposit_status IN ('none', 'held', 'returned', 'forfeited')),
  created_by_partner BOOLEAN NOT NULL DEFAULT false,
  renter_label TEXT NOT NULL DEFAULT '',
  odometer_end INTEGER CHECK (odometer_end IS NULL OR odometer_end >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Monthly installment payments (separate from operating expenses)
CREATE TABLE IF NOT EXISTS carfleet.installment_payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id BIGINT NOT NULL REFERENCES carfleet.vehicles(id) ON DELETE CASCADE,
  billing_month TEXT NOT NULL CHECK (billing_month ~ '^[0-9]{4}-[0-9]{2}$'),
  installment_no INTEGER CHECK (installment_no IS NULL OR installment_no >= 1),
  due_date DATE NOT NULL,
  amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  paid_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (vehicle_id, billing_month)
);

-- 6. Operating & maintenance expenses (strictly separate from installments)
CREATE TABLE IF NOT EXISTS carfleet.expenses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id BIGINT REFERENCES carfleet.vehicles(id) ON DELETE SET NULL,
  expense_date DATE NOT NULL,
  category TEXT NOT NULL DEFAULT 'maintenance' CHECK (category IN ('maintenance', 'insurance', 'tax_act', 'tires', 'gps', 'cleaning', 'repair', 'other')),
  title TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  odometer INTEGER CHECK (odometer IS NULL OR odometer >= 0),
  is_recurring_annual BOOLEAN NOT NULL DEFAULT false,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Odometer snapshots for revenue/km & service reminders
CREATE TABLE IF NOT EXISTS carfleet.odometer_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id BIGINT NOT NULL REFERENCES carfleet.vehicles(id) ON DELETE CASCADE,
  recorded_date DATE NOT NULL,
  odometer INTEGER NOT NULL CHECK (odometer >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Private documents & attachments (Supabase Storage bucket: carfleet-docs)
CREATE TABLE IF NOT EXISTS carfleet.documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('vehicle', 'rental', 'expense', 'payout_batch', 'general')),
  entity_id BIGINT,
  vehicle_id BIGINT REFERENCES carfleet.vehicles(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL DEFAULT 'other' CHECK (doc_type IN ('slip', 'receipt', 'insurance_policy', 'tax_act', 'handover_photo', 'contract', 'other')),
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  storage_path TEXT NOT NULL UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Standalone PWA Web Push subscriptions (Android / iOS / Desktop)
CREATE TABLE IF NOT EXISTS carfleet.push_subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  device_label TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT true,
  notify_installments BOOLEAN NOT NULL DEFAULT true,
  notify_installments_days_before INTEGER NOT NULL DEFAULT 3
    CHECK (notify_installments_days_before BETWEEN 0 AND 14),
  notify_documents BOOLEAN NOT NULL DEFAULT true,
  notify_documents_days_before INTEGER NOT NULL DEFAULT 30
    CHECK (notify_documents_days_before BETWEEN 0 AND 60),
  notify_payouts BOOLEAN NOT NULL DEFAULT true,
  notify_service BOOLEAN NOT NULL DEFAULT true,
  notify_handovers BOOLEAN NOT NULL DEFAULT true,
  last_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Sent Web Push notification logs (idempotent daily cron deduplication)
CREATE TABLE IF NOT EXISTS carfleet.push_notification_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category TEXT NOT NULL,
  dedup_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT '/',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent upgrades for existing installations (fixed/percent commission, partner link, tax, handovers, batches)
ALTER TABLE carfleet.app_settings
  ADD COLUMN IF NOT EXISTS default_commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (default_commission_type IN ('percent', 'fixed')),
  ADD COLUMN IF NOT EXISTS default_commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (default_commission_amount >= 0),
  ADD COLUMN IF NOT EXISTS partner_share_token TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS partner_share_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS partner_share_can_book BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tax_marginal_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 15.00 CHECK (tax_marginal_rate_pct >= 0 AND tax_marginal_rate_pct <= 35);

ALTER TABLE carfleet.vehicles
  ADD COLUMN IF NOT EXISTS commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  ADD COLUMN IF NOT EXISTS commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0);

ALTER TABLE carfleet.rental_logs
  ADD COLUMN IF NOT EXISTS commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  ADD COLUMN IF NOT EXISTS pickup_time TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS return_time TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  ADD COLUMN IF NOT EXISTS deposit_status TEXT NOT NULL DEFAULT 'none' CHECK (deposit_status IN ('none', 'held', 'returned', 'forfeited')),
  ADD COLUMN IF NOT EXISTS payout_batch_id BIGINT REFERENCES carfleet.payout_batches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by_partner BOOLEAN NOT NULL DEFAULT false;

-- Backfill booking_status ONLY when the column is newly added on an existing DB
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'carfleet'
      AND table_name = 'rental_logs'
      AND column_name = 'booking_status'
  ) THEN
    ALTER TABLE carfleet.rental_logs
      ADD COLUMN booking_status TEXT NOT NULL DEFAULT 'reserved'
      CHECK (booking_status IN ('reserved', 'active', 'completed', 'cancelled'));

    UPDATE carfleet.rental_logs
      SET booking_status = 'completed'
      WHERE payout_status = 'paid'
         OR end_date < (now() AT TIME ZONE 'Asia/Bangkok')::date;

    UPDATE carfleet.rental_logs
      SET booking_status = 'active'
      WHERE booking_status = 'reserved'
        AND start_date <= (now() AT TIME ZONE 'Asia/Bangkok')::date
        AND end_date >= (now() AT TIME ZONE 'Asia/Bangkok')::date;
  END IF;
END $$;

ALTER TABLE carfleet.push_subscriptions
  ADD COLUMN IF NOT EXISTS notify_handovers BOOLEAN NOT NULL DEFAULT true;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_vehicle_start
  ON carfleet.rental_logs (vehicle_id, start_date DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_payout_status
  ON carfleet.rental_logs (payout_status);

CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_payout_batch
  ON carfleet.rental_logs (payout_batch_id);

CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_booking_status
  ON carfleet.rental_logs (booking_status);

CREATE INDEX IF NOT EXISTS idx_carfleet_payout_batches_date
  ON carfleet.payout_batches (payout_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_installments_vehicle_month
  ON carfleet.installment_payments (vehicle_id, billing_month DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_expenses_date
  ON carfleet.expenses (expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_odometer_vehicle_date
  ON carfleet.odometer_logs (vehicle_id, recorded_date DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_documents_entity
  ON carfleet.documents (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_carfleet_documents_vehicle
  ON carfleet.documents (vehicle_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_push_subs_enabled
  ON carfleet.push_subscriptions (enabled, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_push_logs_sent
  ON carfleet.push_notification_logs (sent_at DESC);

-- Triggers (reuse hub.set_updated_at helper created in 00_schemas_and_grants.sql)
DROP TRIGGER IF EXISTS trg_carfleet_app_settings_updated_at ON carfleet.app_settings;
CREATE TRIGGER trg_carfleet_app_settings_updated_at
  BEFORE UPDATE ON carfleet.app_settings
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_vehicles_updated_at ON carfleet.vehicles;
CREATE TRIGGER trg_carfleet_vehicles_updated_at
  BEFORE UPDATE ON carfleet.vehicles
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_payout_batches_updated_at ON carfleet.payout_batches;
CREATE TRIGGER trg_carfleet_payout_batches_updated_at
  BEFORE UPDATE ON carfleet.payout_batches
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_rental_logs_updated_at ON carfleet.rental_logs;
CREATE TRIGGER trg_carfleet_rental_logs_updated_at
  BEFORE UPDATE ON carfleet.rental_logs
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_installment_payments_updated_at ON carfleet.installment_payments;
CREATE TRIGGER trg_carfleet_installment_payments_updated_at
  BEFORE UPDATE ON carfleet.installment_payments
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_expenses_updated_at ON carfleet.expenses;
CREATE TRIGGER trg_carfleet_expenses_updated_at
  BEFORE UPDATE ON carfleet.expenses
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_push_subscriptions_updated_at ON carfleet.push_subscriptions;
CREATE TRIGGER trg_carfleet_push_subscriptions_updated_at
  BEFORE UPDATE ON carfleet.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

-- Private Storage Bucket for CarFleet attachments (slips, receipts, policies, handover photos)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'carfleet-docs',
  'carfleet-docs',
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

-- Explicit server-only grants (idempotent)
REVOKE ALL ON ALL TABLES IN SCHEMA carfleet FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA carfleet FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA carfleet TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA carfleet TO service_role;

-- Row Level Security enabled on every table with ZERO anon/authenticated policies
ALTER TABLE carfleet.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.payout_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.rental_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.installment_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.odometer_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.push_notification_logs ENABLE ROW LEVEL SECURITY;

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
