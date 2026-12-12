-- ============================================================================
-- ZainFleet Express — database schema (PostgreSQL 14+)
-- Idempotent: safe to run on every boot.
-- ============================================================================

CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS branches (
  id          serial PRIMARY KEY,
  code        text UNIQUE NOT NULL,
  name        text NOT NULL,
  city        text NOT NULL,
  type        text NOT NULL DEFAULT 'branch' CHECK (type IN ('hub','branch')),
  address     text,
  phone       text,
  manager_name text,
  lat         double precision,
  lng         double precision,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS zones (
  id             serial PRIMARY KEY,
  code           text UNIQUE NOT NULL,
  name           text NOT NULL,
  region         text,
  branch_id      int REFERENCES branches(id) ON DELETE SET NULL,
  base_price     numeric(10,2) NOT NULL DEFAULT 25,
  included_kg    numeric(10,2) NOT NULL DEFAULT 3,
  per_kg         numeric(10,2) NOT NULL DEFAULT 3,
  express_extra  numeric(10,2) NOT NULL DEFAULT 15,
  same_day_extra numeric(10,2) NOT NULL DEFAULT 25,
  cod_fee_pct    numeric(5,2)  NOT NULL DEFAULT 1.5,
  cod_fee_min    numeric(10,2) NOT NULL DEFAULT 5,
  sla_days       int NOT NULL DEFAULT 2,
  lat            double precision,
  lng            double precision,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS merchants (
  id               serial PRIMARY KEY,
  code             text UNIQUE NOT NULL,
  name             text NOT NULL,
  contact_name     text,
  phone            text,
  email            text,
  city             text,
  address          text,
  lat              double precision,
  lng              double precision,
  discount_pct     numeric(5,2) NOT NULL DEFAULT 0,
  settlement_cycle text NOT NULL DEFAULT 'weekly',
  bank_name        text,
  iban             text,
  api_key          text UNIQUE,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  email          text UNIQUE NOT NULL,
  phone          text,
  password_hash  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('admin','manager','dispatcher','warehouse','accountant','support','driver','merchant')),
  branch_id      int REFERENCES branches(id) ON DELETE SET NULL,
  merchant_id    int REFERENCES merchants(id) ON DELETE CASCADE,
  active         boolean NOT NULL DEFAULT true,
  token_version  int NOT NULL DEFAULT 1,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id               serial PRIMARY KEY,
  plate            text UNIQUE NOT NULL,
  type             text NOT NULL DEFAULT 'van' CHECK (type IN ('motorcycle','car','van','truck')),
  model            text,
  year             int,
  color            text,
  capacity_kg      numeric(10,2) NOT NULL DEFAULT 500,
  branch_id        int REFERENCES branches(id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
  device_imei      text UNIQUE,
  odometer_km      numeric(12,1) NOT NULL DEFAULT 0,
  insurance_expiry date,
  license_expiry   date,
  last_service_at  date,
  last_lat         double precision,
  last_lng         double precision,
  last_speed       double precision,
  last_seen_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS drivers (
  user_id          int PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  branch_id        int REFERENCES branches(id) ON DELETE SET NULL,
  vehicle_id       int REFERENCES vehicles(id) ON DELETE SET NULL,
  employee_no      text,
  national_id      text,
  license_no       text,
  license_expiry   date,
  status           text NOT NULL DEFAULT 'offline' CHECK (status IN ('available','on_route','on_break','offline')),
  commission_per_delivery numeric(10,2) NOT NULL DEFAULT 0,
  last_lat         double precision,
  last_lng         double precision,
  last_speed       double precision,
  last_heading     double precision,
  last_seen_at     timestamptz,
  location_source  text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  type          text NOT NULL CHECK (type IN ('delivery','pickup','transfer','return')),
  status        text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled')),
  driver_id     int REFERENCES users(id) ON DELETE SET NULL,
  vehicle_id    int REFERENCES vehicles(id) ON DELETE SET NULL,
  branch_id     int REFERENCES branches(id) ON DELETE SET NULL,
  to_branch_id  int REFERENCES branches(id) ON DELETE SET NULL,
  planned_date  date NOT NULL DEFAULT CURRENT_DATE,
  started_at    timestamptz,
  completed_at  timestamptz,
  distance_km   numeric(10,2),
  notes         text,
  created_by    int REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cash_handovers (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  driver_id     int NOT NULL REFERENCES users(id),
  branch_id     int REFERENCES branches(id),
  amount        numeric(12,2) NOT NULL,
  shipments_count int NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  received_by   int REFERENCES users(id),
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  confirmed_at  timestamptz
);

CREATE TABLE IF NOT EXISTS settlements (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  merchant_id   int NOT NULL REFERENCES merchants(id),
  period_from   date,
  period_to     date,
  shipments_count int NOT NULL DEFAULT 0,
  cod_total     numeric(12,2) NOT NULL DEFAULT 0,
  fees_total    numeric(12,2) NOT NULL DEFAULT 0,
  net_amount    numeric(12,2) NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','paid')),
  payment_ref   text,
  paid_at       timestamptz,
  created_by    int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pickup_requests (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  merchant_id   int NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  address       text NOT NULL,
  city          text,
  lat           double precision,
  lng           double precision,
  contact_phone text,
  pickup_date   date NOT NULL,
  time_window   text,
  est_pieces    int NOT NULL DEFAULT 1,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','assigned','completed','cancelled')),
  driver_id     int REFERENCES users(id) ON DELETE SET NULL,
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz
);

CREATE TABLE IF NOT EXISTS shipments (
  id                  serial PRIMARY KEY,
  tracking_no         text UNIQUE NOT NULL,
  reference           text,
  merchant_id         int REFERENCES merchants(id) ON DELETE SET NULL,
  sender_name         text NOT NULL,
  sender_phone        text NOT NULL,
  sender_city         text,
  sender_address      text,
  sender_lat          double precision,
  sender_lng          double precision,
  recipient_name      text NOT NULL,
  recipient_phone     text NOT NULL,
  recipient_phone2    text,
  zone_id             int REFERENCES zones(id) ON DELETE SET NULL,
  recipient_city      text,
  recipient_district  text,
  recipient_address   text NOT NULL,
  recipient_lat       double precision,
  recipient_lng       double precision,
  delivery_instructions text,
  origin_branch_id    int REFERENCES branches(id) ON DELETE SET NULL,
  current_branch_id   int REFERENCES branches(id) ON DELETE SET NULL,
  destination_branch_id int REFERENCES branches(id) ON DELETE SET NULL,
  service_type        text NOT NULL DEFAULT 'standard' CHECK (service_type IN ('standard','express','same_day')),
  payment_type        text NOT NULL DEFAULT 'prepaid' CHECK (payment_type IN ('prepaid','cod','receiver_pays')),
  cod_amount          numeric(12,2) NOT NULL DEFAULT 0,
  shipping_fee        numeric(12,2) NOT NULL DEFAULT 0,
  cod_fee             numeric(12,2) NOT NULL DEFAULT 0,
  vat_amount          numeric(12,2) NOT NULL DEFAULT 0,
  total_fee           numeric(12,2) NOT NULL DEFAULT 0,
  declared_value      numeric(12,2) NOT NULL DEFAULT 0,
  weight_kg           numeric(10,2) NOT NULL DEFAULT 1,
  pieces              int NOT NULL DEFAULT 1,
  dimensions          text,
  content_desc        text,
  fragile             boolean NOT NULL DEFAULT false,
  notes               text,
  status              text NOT NULL DEFAULT 'created',
  priority            text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high','urgent')),
  driver_id           int REFERENCES users(id) ON DELETE SET NULL,
  vehicle_id          int REFERENCES vehicles(id) ON DELETE SET NULL,
  run_id              int REFERENCES runs(id) ON DELETE SET NULL,
  run_seq             int,
  pickup_request_id   int REFERENCES pickup_requests(id) ON DELETE SET NULL,
  attempts            int NOT NULL DEFAULT 0,
  max_attempts        int NOT NULL DEFAULT 3,
  last_failure_reason text,
  otp_code            text,
  expected_delivery   date,
  scheduled_date      date,
  picked_up_at        timestamptz,
  out_for_delivery_at timestamptz,
  delivered_at        timestamptz,
  received_by         text,
  pod_method          text,
  pod_signature       text,
  pod_photo           text,
  delivered_lat       double precision,
  delivered_lng       double precision,
  rating              int CHECK (rating BETWEEN 1 AND 5),
  feedback            text,
  cod_status          text NOT NULL DEFAULT 'none' CHECK (cod_status IN ('none','pending','collected','handed_over','settled')),
  cod_collected_at    timestamptz,
  cash_handover_id    int REFERENCES cash_handovers(id) ON DELETE SET NULL,
  settlement_id       int REFERENCES settlements(id) ON DELETE SET NULL,
  created_by          int REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipments_status_idx ON shipments(status);
CREATE INDEX IF NOT EXISTS shipments_driver_idx ON shipments(driver_id);
CREATE INDEX IF NOT EXISTS shipments_merchant_idx ON shipments(merchant_id);
CREATE INDEX IF NOT EXISTS shipments_created_idx ON shipments(created_at DESC);
CREATE INDEX IF NOT EXISTS shipments_run_idx ON shipments(run_id);
CREATE INDEX IF NOT EXISTS shipments_phone_idx ON shipments(recipient_phone);

CREATE TABLE IF NOT EXISTS shipment_events (
  id           bigserial PRIMARY KEY,
  shipment_id  int NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  status       text NOT NULL,
  title        text NOT NULL,
  description  text,
  branch_id    int REFERENCES branches(id) ON DELETE SET NULL,
  user_id      int REFERENCES users(id) ON DELETE SET NULL,
  actor_name   text,
  lat          double precision,
  lng          double precision,
  is_public    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipment_events_shipment_idx ON shipment_events(shipment_id, created_at);

CREATE TABLE IF NOT EXISTS location_pings (
  id          bigserial PRIMARY KEY,
  driver_id   int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat         double precision NOT NULL,
  lng         double precision NOT NULL,
  speed       double precision,
  heading     double precision,
  accuracy    double precision,
  source      text NOT NULL DEFAULT 'app',
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS location_pings_driver_idx ON location_pings(driver_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS tickets (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  shipment_id   int REFERENCES shipments(id) ON DELETE SET NULL,
  merchant_id   int REFERENCES merchants(id) ON DELETE SET NULL,
  opened_by     int REFERENCES users(id) ON DELETE SET NULL,
  contact_name  text,
  contact_phone text,
  category      text NOT NULL DEFAULT 'other',
  priority      text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  subject       text NOT NULL,
  assigned_to   int REFERENCES users(id) ON DELETE SET NULL,
  source        text NOT NULL DEFAULT 'staff',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz
);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id          bigserial PRIMARY KEY,
  ticket_id   int NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  body        text NOT NULL,
  internal    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id          bigserial PRIMARY KEY,
  user_id     int REFERENCES users(id) ON DELETE CASCADE,
  role        text,
  title       text NOT NULL,
  body        text,
  link        text,
  level       text NOT NULL DEFAULT 'info',
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS message_log (
  id          bigserial PRIMARY KEY,
  shipment_id int REFERENCES shipments(id) ON DELETE CASCADE,
  channel     text NOT NULL DEFAULT 'sms',
  to_phone    text NOT NULL,
  template    text,
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'queued',
  provider_ref text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          bigserial PRIMARY KEY,
  user_id     int REFERENCES users(id) ON DELETE SET NULL,
  user_name   text,
  action      text NOT NULL,
  entity      text,
  entity_id   text,
  details     jsonb,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log(created_at DESC);

CREATE TABLE IF NOT EXISTS counters (
  name   text PRIMARY KEY,
  value  bigint NOT NULL DEFAULT 0
);
