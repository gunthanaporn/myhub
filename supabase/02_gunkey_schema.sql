-- ============================================================================
-- MyHub — Step 02: GunKey Condo Schema (ย้ายจาก public -> schema gunkey)
-- Server-only schema: บล็อก anon/authenticated ทั้งหมด ใช้ผ่าน service_role เท่านั้น
-- รันต่อจาก 00_schemas_and_grants.sql
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS gunkey;

CREATE TABLE IF NOT EXISTS gunkey.property_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  is_demo INTEGER NOT NULL DEFAULT 1,
  condo_name TEXT NOT NULL DEFAULT '',
  building TEXT NOT NULL DEFAULT '',
  room_number TEXT NOT NULL DEFAULT '',
  floor TEXT NOT NULL DEFAULT '',
  area_sqm DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_phone TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  owner_line_id TEXT NOT NULL DEFAULT '',
  promptpay_id TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  bank_account_no TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT '',
  juristic_phone TEXT NOT NULL DEFAULT '',
  juristic_hours TEXT NOT NULL DEFAULT '',
  security_phone TEXT NOT NULL DEFAULT '',
  wifi_info TEXT NOT NULL DEFAULT '',
  parking_info TEXT NOT NULL DEFAULT '',
  trash_info TEXT NOT NULL DEFAULT '',
  door_lock_guide TEXT NOT NULL DEFAULT '',
  appliances_guide TEXT NOT NULL DEFAULT '',
  house_rules TEXT NOT NULL DEFAULT '',
  water_rate_per_unit DOUBLE PRECISION NOT NULL DEFAULT 18,
  electricity_note TEXT NOT NULL DEFAULT 'ผู้เช่าชำระตรงกับการไฟฟ้านครหลวง (MEA) ตามบิลจริงทุกเดือน',
  late_fee_per_day DOUBLE PRECISION NOT NULL DEFAULT 100,
  due_day_of_month INTEGER NOT NULL DEFAULT 5,
  billing_issue_day INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.contracts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_name TEXT NOT NULL,
  tenant_nickname TEXT NOT NULL DEFAULT '',
  tenant_phone TEXT NOT NULL DEFAULT '',
  tenant_line_id TEXT NOT NULL DEFAULT '',
  tenant_email TEXT NOT NULL DEFAULT '',
  tenant_id_card TEXT NOT NULL DEFAULT '',
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  handover_date TEXT NOT NULL DEFAULT '',
  monthly_rent DOUBLE PRECISION NOT NULL DEFAULT 0,
  security_deposit DOUBLE PRECISION NOT NULL DEFAULT 0,
  advance_rent DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_due_day INTEGER NOT NULL DEFAULT 5,
  move_in_water_meter DOUBLE PRECISION NOT NULL DEFAULT 0,
  move_in_elec_meter DOUBLE PRECISION NOT NULL DEFAULT 0,
  key_count INTEGER NOT NULL DEFAULT 2,
  keycard_count INTEGER NOT NULL DEFAULT 2,
  remote_count INTEGER NOT NULL DEFAULT 2,
  parking_sticker_count INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'upcoming',
  notes TEXT NOT NULL DEFAULT '',
  contract_file_path TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.handover_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id BIGINT NOT NULL REFERENCES gunkey.contracts(id) ON DELETE CASCADE,
  zone TEXT NOT NULL,
  item_name TEXT NOT NULL,
  brand_model TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  move_in_condition TEXT NOT NULL DEFAULT 'good',
  move_in_note TEXT NOT NULL DEFAULT '',
  move_in_checked INTEGER NOT NULL DEFAULT 0,
  move_out_condition TEXT NOT NULL DEFAULT 'pending',
  move_out_note TEXT NOT NULL DEFAULT '',
  estimated_damage_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  warranty_expiry TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.handover_photos (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id BIGINT NOT NULL REFERENCES gunkey.contracts(id) ON DELETE CASCADE,
  handover_item_id BIGINT REFERENCES gunkey.handover_items(id) ON DELETE SET NULL,
  phase TEXT NOT NULL DEFAULT 'move_in',
  zone TEXT NOT NULL DEFAULT 'ภาพรวมห้อง',
  caption TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL,
  taken_at TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.invoices (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id BIGINT NOT NULL REFERENCES gunkey.contracts(id) ON DELETE CASCADE,
  invoice_no TEXT NOT NULL,
  receipt_no TEXT NOT NULL DEFAULT '',
  billing_month TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  rent_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  water_prev_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
  water_curr_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
  water_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
  water_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  water_period TEXT NOT NULL DEFAULT '',
  other_label TEXT NOT NULL DEFAULT '',
  other_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  late_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'sent',
  paid_at TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT 'PromptPay',
  slip_file_path TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.maintenance_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'แอร์',
  status TEXT NOT NULL DEFAULT 'reported',
  priority TEXT NOT NULL DEFAULT 'medium',
  reported_date TEXT NOT NULL,
  resolved_date TEXT NOT NULL DEFAULT '',
  cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_by TEXT NOT NULL DEFAULT 'owner',
  technician_name TEXT NOT NULL DEFAULT '',
  technician_phone TEXT NOT NULL DEFAULT '',
  photo_path TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.transactions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  tx_date TEXT NOT NULL,
  tax_deductible INTEGER NOT NULL DEFAULT 1,
  invoice_id BIGINT REFERENCES gunkey.invoices(id) ON DELETE SET NULL,
  maintenance_id BIGINT REFERENCES gunkey.maintenance_logs(id) ON DELETE SET NULL,
  receipt_file_path TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.reminders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'custom',
  due_date TEXT NOT NULL,
  recurrence TEXT NOT NULL DEFAULT 'none',
  notify_days_before INTEGER NOT NULL DEFAULT 7,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.deposit_settlements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contract_id BIGINT NOT NULL REFERENCES gunkey.contracts(id) ON DELETE CASCADE,
  move_out_date TEXT NOT NULL DEFAULT '',
  move_out_water_meter DOUBLE PRECISION NOT NULL DEFAULT 0,
  move_out_elec_meter DOUBLE PRECISION NOT NULL DEFAULT 0,
  deposit_held DOUBLE PRECISION NOT NULL DEFAULT 0,
  items_json TEXT NOT NULL DEFAULT '[]',
  total_deductions DOUBLE PRECISION NOT NULL DEFAULT 0,
  refund_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  refund_status TEXT NOT NULL DEFAULT 'draft',
  refunded_at TEXT NOT NULL DEFAULT '',
  refund_slip_path TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.push_subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'web',
  last_notified_at TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gunkey.push_dispatch_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'reminder',
  sent_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotent column migrations for existing deployments in schema gunkey
ALTER TABLE gunkey.invoices ADD COLUMN IF NOT EXISTS water_period TEXT NOT NULL DEFAULT '';
ALTER TABLE gunkey.property_settings ADD COLUMN IF NOT EXISTS billing_issue_day INTEGER NOT NULL DEFAULT 1;

-- Foreign key indexes for fast queries & cascade operations
CREATE INDEX IF NOT EXISTS handover_items_contract_id_idx ON gunkey.handover_items (contract_id);
CREATE INDEX IF NOT EXISTS handover_photos_contract_id_idx ON gunkey.handover_photos (contract_id);
CREATE INDEX IF NOT EXISTS handover_photos_item_id_idx ON gunkey.handover_photos (handover_item_id);
CREATE INDEX IF NOT EXISTS invoices_contract_id_idx ON gunkey.invoices (contract_id);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_invoice_no_key ON gunkey.invoices (invoice_no);
CREATE INDEX IF NOT EXISTS transactions_invoice_id_idx ON gunkey.transactions (invoice_id);
CREATE INDEX IF NOT EXISTS transactions_maintenance_id_idx ON gunkey.transactions (maintenance_id);
CREATE INDEX IF NOT EXISTS deposit_settlements_contract_id_idx ON gunkey.deposit_settlements (contract_id);
CREATE INDEX IF NOT EXISTS push_dispatch_log_sent_date_idx ON gunkey.push_dispatch_log (sent_date);

-- Server-only least-privilege grants
REVOKE ALL ON SCHEMA gunkey FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA gunkey TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA gunkey TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA gunkey TO service_role;

-- Enable Row Level Security (blocks direct public anon/authenticated access; server uses service_role key)
ALTER TABLE gunkey.property_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.handover_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.handover_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.maintenance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.deposit_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gunkey.push_dispatch_log ENABLE ROW LEVEL SECURITY;

-- Private Storage bucket for room photos, payment slips, receipts & signed contracts
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'gunkey-uploads',
  'gunkey-uploads',
  false,
  26214400,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Atomic backup restore RPC (runs inside a single PostgreSQL transaction in schema gunkey)
CREATE OR REPLACE FUNCTION gunkey.restore_gunkey_backup(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r jsonb;
  new_id bigint;
  contract_map jsonb := '{}'::jsonb;
  item_map jsonb := '{}'::jsonb;
  invoice_map jsonb := '{}'::jsonb;
  maint_map jsonb := '{}'::jsonb;
  c_settings int := 0;
  c_contracts int := 0;
  c_items int := 0;
  c_photos int := 0;
  c_invoices int := 0;
  c_maint int := 0;
  c_tx int := 0;
  c_rem int := 0;
  c_dep int := 0;
  mapped_contract bigint;
  mapped_item bigint;
  mapped_invoice bigint;
  mapped_maint bigint;
BEGIN
  DELETE FROM gunkey.deposit_settlements WHERE true;
  DELETE FROM gunkey.reminders WHERE true;
  DELETE FROM gunkey.transactions WHERE true;
  DELETE FROM gunkey.maintenance_logs WHERE true;
  DELETE FROM gunkey.invoices WHERE true;
  DELETE FROM gunkey.handover_photos WHERE true;
  DELETE FROM gunkey.handover_items WHERE true;
  DELETE FROM gunkey.contracts WHERE true;
  DELETE FROM gunkey.property_settings WHERE true;

  IF jsonb_typeof(payload->'property_settings') = 'array' AND jsonb_array_length(payload->'property_settings') > 0 THEN
    r := payload->'property_settings'->0;
    INSERT INTO gunkey.property_settings (
      id, is_demo, condo_name, building, room_number, floor, area_sqm, purchase_price,
      owner_name, owner_phone, owner_email, owner_line_id, promptpay_id, bank_name,
      bank_account_no, bank_account_name, juristic_phone, juristic_hours, security_phone,
      wifi_info, parking_info, trash_info, door_lock_guide, appliances_guide, house_rules,
      water_rate_per_unit, electricity_note, late_fee_per_day, due_day_of_month, billing_issue_day, updated_at
    ) VALUES (
      1,
      COALESCE((r->>'is_demo')::int, 0),
      COALESCE(r->>'condo_name', ''),
      COALESCE(r->>'building', ''),
      COALESCE(r->>'room_number', ''),
      COALESCE(r->>'floor', ''),
      COALESCE((r->>'area_sqm')::double precision, 0),
      COALESCE((r->>'purchase_price')::double precision, 0),
      COALESCE(r->>'owner_name', ''),
      COALESCE(r->>'owner_phone', ''),
      COALESCE(r->>'owner_email', ''),
      COALESCE(r->>'owner_line_id', ''),
      COALESCE(r->>'promptpay_id', ''),
      COALESCE(r->>'bank_name', ''),
      COALESCE(r->>'bank_account_no', ''),
      COALESCE(r->>'bank_account_name', ''),
      COALESCE(r->>'juristic_phone', ''),
      COALESCE(r->>'juristic_hours', ''),
      COALESCE(r->>'security_phone', ''),
      COALESCE(r->>'wifi_info', ''),
      COALESCE(r->>'parking_info', ''),
      COALESCE(r->>'trash_info', ''),
      COALESCE(r->>'door_lock_guide', ''),
      COALESCE(r->>'appliances_guide', ''),
      COALESCE(r->>'house_rules', ''),
      COALESCE((r->>'water_rate_per_unit')::double precision, 18),
      COALESCE(r->>'electricity_note', ''),
      COALESCE((r->>'late_fee_per_day')::double precision, 0),
      COALESCE((r->>'due_day_of_month')::int, 5),
      COALESCE((r->>'billing_issue_day')::int, 1),
      COALESCE(NULLIF(r->>'updated_at', '')::timestamptz, now())
    );
    c_settings := 1;
  END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'contracts', '[]'::jsonb)) LOOP
    INSERT INTO gunkey.contracts (
      tenant_name, tenant_nickname, tenant_phone, tenant_line_id, tenant_email, tenant_id_card,
      emergency_contact_name, emergency_contact_phone, start_date, end_date, handover_date,
      monthly_rent, security_deposit, advance_rent, payment_due_day, move_in_water_meter,
      move_in_elec_meter, key_count, keycard_count, remote_count, parking_sticker_count,
      status, notes, contract_file_path
    ) VALUES (
      COALESCE(r->>'tenant_name', ''),
      COALESCE(r->>'tenant_nickname', ''),
      COALESCE(r->>'tenant_phone', ''),
      COALESCE(r->>'tenant_line_id', ''),
      COALESCE(r->>'tenant_email', ''),
      COALESCE(r->>'tenant_id_card', ''),
      COALESCE(r->>'emergency_contact_name', ''),
      COALESCE(r->>'emergency_contact_phone', ''),
      COALESCE(r->>'start_date', ''),
      COALESCE(r->>'end_date', ''),
      COALESCE(r->>'handover_date', ''),
      COALESCE((r->>'monthly_rent')::double precision, 0),
      COALESCE((r->>'security_deposit')::double precision, 0),
      COALESCE((r->>'advance_rent')::double precision, 0),
      COALESCE((r->>'payment_due_day')::int, 5),
      COALESCE((r->>'move_in_water_meter')::double precision, 0),
      COALESCE((r->>'move_in_elec_meter')::double precision, 0),
      COALESCE((r->>'key_count')::int, 0),
      COALESCE((r->>'keycard_count')::int, 0),
      COALESCE((r->>'remote_count')::int, 0),
      COALESCE((r->>'parking_sticker_count')::int, 0),
      COALESCE(r->>'status', 'upcoming'),
      COALESCE(r->>'notes', ''),
      COALESCE(r->>'contract_file_path', '')
    ) RETURNING id INTO new_id;
    IF COALESCE(r->>'id', '') <> '' THEN
      contract_map := jsonb_set(contract_map, ARRAY[r->>'id'], to_jsonb(new_id));
    END IF;
    c_contracts := c_contracts + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'handover_items', '[]'::jsonb)) LOOP
    mapped_contract := NULLIF(contract_map->>(r->>'contract_id'), '')::bigint;
    IF mapped_contract IS NULL THEN CONTINUE; END IF;
    INSERT INTO gunkey.handover_items (
      contract_id, zone, item_name, brand_model, quantity, move_in_condition, move_in_note,
      move_in_checked, move_out_condition, move_out_note, estimated_damage_cost, warranty_expiry, sort_order
    ) VALUES (
      mapped_contract,
      COALESCE(r->>'zone', ''),
      COALESCE(r->>'item_name', ''),
      COALESCE(r->>'brand_model', ''),
      COALESCE((r->>'quantity')::int, 1),
      COALESCE(r->>'move_in_condition', 'good'),
      COALESCE(r->>'move_in_note', ''),
      COALESCE((r->>'move_in_checked')::int, 0),
      COALESCE(r->>'move_out_condition', 'pending'),
      COALESCE(r->>'move_out_note', ''),
      COALESCE((r->>'estimated_damage_cost')::double precision, 0),
      COALESCE(r->>'warranty_expiry', ''),
      COALESCE((r->>'sort_order')::int, 0)
    ) RETURNING id INTO new_id;
    IF COALESCE(r->>'id', '') <> '' THEN
      item_map := jsonb_set(item_map, ARRAY[r->>'id'], to_jsonb(new_id));
    END IF;
    c_items := c_items + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'handover_photos', '[]'::jsonb)) LOOP
    mapped_contract := NULLIF(contract_map->>(r->>'contract_id'), '')::bigint;
    IF mapped_contract IS NULL OR COALESCE(r->>'file_path', '') = '' THEN CONTINUE; END IF;
    mapped_item := NULLIF(item_map->>(r->>'handover_item_id'), '')::bigint;
    INSERT INTO gunkey.handover_photos (
      contract_id, handover_item_id, phase, zone, caption, file_path, taken_at
    ) VALUES (
      mapped_contract,
      mapped_item,
      COALESCE(r->>'phase', 'move_in'),
      COALESCE(r->>'zone', 'ภาพรวมห้อง'),
      COALESCE(r->>'caption', ''),
      r->>'file_path',
      COALESCE(r->>'taken_at', '')
    );
    c_photos := c_photos + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'invoices', '[]'::jsonb)) LOOP
    mapped_contract := NULLIF(contract_map->>(r->>'contract_id'), '')::bigint;
    IF mapped_contract IS NULL THEN CONTINUE; END IF;
    INSERT INTO gunkey.invoices (
      contract_id, invoice_no, receipt_no, billing_month, issue_date, due_date,
      rent_amount, water_prev_unit, water_curr_unit, water_rate, water_amount, water_period,
      other_label, other_amount, late_fee, discount, total_amount,
      status, paid_at, payment_method, slip_file_path, notes
    ) VALUES (
      mapped_contract,
      COALESCE(r->>'invoice_no', ''),
      COALESCE(r->>'receipt_no', ''),
      COALESCE(r->>'billing_month', ''),
      COALESCE(r->>'issue_date', ''),
      COALESCE(r->>'due_date', ''),
      COALESCE((r->>'rent_amount')::double precision, 0),
      COALESCE((r->>'water_prev_unit')::double precision, 0),
      COALESCE((r->>'water_curr_unit')::double precision, 0),
      COALESCE((r->>'water_rate')::double precision, 18),
      COALESCE((r->>'water_amount')::double precision, 0),
      COALESCE(r->>'water_period', ''),
      COALESCE(r->>'other_label', ''),
      COALESCE((r->>'other_amount')::double precision, 0),
      COALESCE((r->>'late_fee')::double precision, 0),
      COALESCE((r->>'discount')::double precision, 0),
      COALESCE((r->>'total_amount')::double precision, 0),
      COALESCE(r->>'status', 'sent'),
      COALESCE(r->>'paid_at', ''),
      COALESCE(r->>'payment_method', 'PromptPay'),
      COALESCE(r->>'slip_file_path', ''),
      COALESCE(r->>'notes', '')
    ) RETURNING id INTO new_id;
    IF COALESCE(r->>'id', '') <> '' THEN
      invoice_map := jsonb_set(invoice_map, ARRAY[r->>'id'], to_jsonb(new_id));
    END IF;
    c_invoices := c_invoices + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'maintenance_logs', '[]'::jsonb)) LOOP
    INSERT INTO gunkey.maintenance_logs (
      title, category, status, priority, reported_date, resolved_date,
      cost, paid_by, technician_name, technician_phone, photo_path, notes
    ) VALUES (
      COALESCE(r->>'title', ''),
      COALESCE(r->>'category', 'อื่นๆ'),
      COALESCE(r->>'status', 'reported'),
      COALESCE(r->>'priority', 'medium'),
      COALESCE(r->>'reported_date', ''),
      COALESCE(r->>'resolved_date', ''),
      COALESCE((r->>'cost')::double precision, 0),
      COALESCE(r->>'paid_by', 'owner'),
      COALESCE(r->>'technician_name', ''),
      COALESCE(r->>'technician_phone', ''),
      COALESCE(r->>'photo_path', ''),
      COALESCE(r->>'notes', '')
    ) RETURNING id INTO new_id;
    IF COALESCE(r->>'id', '') <> '' THEN
      maint_map := jsonb_set(maint_map, ARRAY[r->>'id'], to_jsonb(new_id));
    END IF;
    c_maint := c_maint + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'transactions', '[]'::jsonb)) LOOP
    mapped_invoice := NULLIF(invoice_map->>(r->>'invoice_id'), '')::bigint;
    mapped_maint := NULLIF(maint_map->>(r->>'maintenance_id'), '')::bigint;
    INSERT INTO gunkey.transactions (
      type, category, title, amount, tx_date, tax_deductible,
      invoice_id, maintenance_id, receipt_file_path, notes
    ) VALUES (
      COALESCE(r->>'type', 'expense'),
      COALESCE(r->>'category', 'อื่นๆ'),
      COALESCE(r->>'title', ''),
      COALESCE((r->>'amount')::double precision, 0),
      COALESCE(r->>'tx_date', ''),
      COALESCE((r->>'tax_deductible')::int, 1),
      mapped_invoice,
      mapped_maint,
      COALESCE(r->>'receipt_file_path', ''),
      COALESCE(r->>'notes', '')
    );
    c_tx := c_tx + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'reminders', '[]'::jsonb)) LOOP
    INSERT INTO gunkey.reminders (
      title, category, due_date, recurrence, notify_days_before,
      is_completed, completed_at, notes
    ) VALUES (
      COALESCE(r->>'title', ''),
      COALESCE(r->>'category', 'custom'),
      COALESCE(r->>'due_date', ''),
      COALESCE(r->>'recurrence', 'none'),
      COALESCE((r->>'notify_days_before')::int, 7),
      COALESCE((r->>'is_completed')::int, 0),
      COALESCE(r->>'completed_at', ''),
      COALESCE(r->>'notes', '')
    );
    c_rem := c_rem + 1;
  END LOOP;

  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'deposit_settlements', '[]'::jsonb)) LOOP
    mapped_contract := NULLIF(contract_map->>(r->>'contract_id'), '')::bigint;
    IF mapped_contract IS NULL THEN CONTINUE; END IF;
    INSERT INTO gunkey.deposit_settlements (
      contract_id, move_out_date, move_out_water_meter, move_out_elec_meter,
      deposit_held, items_json, total_deductions, refund_amount,
      refund_status, refunded_at, refund_slip_path, notes
    ) VALUES (
      mapped_contract,
      COALESCE(r->>'move_out_date', ''),
      COALESCE((r->>'move_out_water_meter')::double precision, 0),
      COALESCE((r->>'move_out_elec_meter')::double precision, 0),
      COALESCE((r->>'deposit_held')::double precision, 0),
      COALESCE(r->>'items_json', '[]'),
      COALESCE((r->>'total_deductions')::double precision, 0),
      COALESCE((r->>'refund_amount')::double precision, 0),
      COALESCE(r->>'refund_status', 'draft'),
      COALESCE(r->>'refunded_at', ''),
      COALESCE(r->>'refund_slip_path', ''),
      COALESCE(r->>'notes', '')
    );
    c_dep := c_dep + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'property_settings', c_settings,
    'contracts', c_contracts,
    'handover_items', c_items,
    'handover_photos', c_photos,
    'invoices', c_invoices,
    'maintenance_logs', c_maint,
    'transactions', c_tx,
    'reminders', c_rem,
    'deposit_settlements', c_dep
  );
END;
$$;

REVOKE ALL ON FUNCTION gunkey.restore_gunkey_backup(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gunkey.restore_gunkey_backup(jsonb) TO service_role;
