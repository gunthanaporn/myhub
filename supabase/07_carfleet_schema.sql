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

-- 3. Partner rental logs & payout reconciliation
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
  renter_label TEXT NOT NULL DEFAULT '',
  odometer_end INTEGER CHECK (odometer_end IS NULL OR odometer_end >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Monthly installment payments (separate from operating expenses)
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

-- 5. Operating & maintenance expenses (strictly separate from installments)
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

-- 6. Odometer snapshots for revenue/km & service reminders
CREATE TABLE IF NOT EXISTS carfleet.odometer_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_id BIGINT NOT NULL REFERENCES carfleet.vehicles(id) ON DELETE CASCADE,
  recorded_date DATE NOT NULL,
  odometer INTEGER NOT NULL CHECK (odometer >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent upgrades for existing installations (fixed/percent commission mode)
ALTER TABLE carfleet.app_settings
  ADD COLUMN IF NOT EXISTS default_commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (default_commission_type IN ('percent', 'fixed')),
  ADD COLUMN IF NOT EXISTS default_commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (default_commission_amount >= 0);

ALTER TABLE carfleet.vehicles
  ADD COLUMN IF NOT EXISTS commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed')),
  ADD COLUMN IF NOT EXISTS commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0);

ALTER TABLE carfleet.rental_logs
  ADD COLUMN IF NOT EXISTS commission_type TEXT NOT NULL DEFAULT 'percent' CHECK (commission_type IN ('percent', 'fixed'));

-- Indexes
CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_vehicle_start
  ON carfleet.rental_logs (vehicle_id, start_date DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_rentals_payout_status
  ON carfleet.rental_logs (payout_status);

CREATE INDEX IF NOT EXISTS idx_carfleet_installments_vehicle_month
  ON carfleet.installment_payments (vehicle_id, billing_month DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_expenses_date
  ON carfleet.expenses (expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_carfleet_odometer_vehicle_date
  ON carfleet.odometer_logs (vehicle_id, recorded_date DESC);

-- Triggers (reuse hub.set_updated_at helper created in 00_schemas_and_grants.sql)
DROP TRIGGER IF EXISTS trg_carfleet_app_settings_updated_at ON carfleet.app_settings;
CREATE TRIGGER trg_carfleet_app_settings_updated_at
  BEFORE UPDATE ON carfleet.app_settings
  FOR EACH ROW EXECUTE FUNCTION hub.set_updated_at();

DROP TRIGGER IF EXISTS trg_carfleet_vehicles_updated_at ON carfleet.vehicles;
CREATE TRIGGER trg_carfleet_vehicles_updated_at
  BEFORE UPDATE ON carfleet.vehicles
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

-- Explicit server-only grants (idempotent)
REVOKE ALL ON ALL TABLES IN SCHEMA carfleet FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA carfleet FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA carfleet TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA carfleet TO service_role;

-- Row Level Security enabled on every table with ZERO anon/authenticated policies
ALTER TABLE carfleet.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.rental_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.installment_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE carfleet.odometer_logs ENABLE ROW LEVEL SECURITY;
