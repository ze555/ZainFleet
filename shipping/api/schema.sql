CREATE TABLE IF NOT EXISTS installation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  demo boolean NOT NULL,
  schema_version integer NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username text NOT NULL,
  name text NOT NULL,
  role text NOT NULL CHECK(role IN ('admin','manager','warehouse','driver','customer','finance')),
  phone text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  password_hash text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS username_key ON users (lower(username));
CREATE TABLE IF NOT EXISTS sessions (
  digest text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS vehicles (
  id serial PRIMARY KEY,
  plate text UNIQUE NOT NULL,
  model text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS shipments (
  id serial PRIMARY KEY,
  code text UNIQUE NOT NULL,
  pin_hash text NOT NULL,
  pin_attempts integer NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  status text NOT NULL DEFAULT 'created' CHECK(status IN
   ('created','received','assigned','in_transit','arrived','delivered','failed','returned','cancelled')),
  sender text NOT NULL, sender_phone text NOT NULL,
  recipient text NOT NULL, recipient_phone text NOT NULL,
  origin text NOT NULL, destination text NOT NULL, address text NOT NULL,
  description text NOT NULL, notes text NOT NULL DEFAULT '',
  weight numeric(10,3) NOT NULL CHECK(weight > 0),
  pieces integer NOT NULL CHECK(pieces > 0),
  cod numeric(10,3) NOT NULL CHECK(cod >= 0),
  fee numeric(10,3) NOT NULL CHECK(fee >= 0),
  due_date date NOT NULL,
  customer_id integer REFERENCES users(id),
  driver_id integer REFERENCES users(id),
  vehicle_id integer REFERENCES vehicles(id),
  collected_at timestamptz,
  settled_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((driver_id IS NULL) = (vehicle_id IS NULL)),
  CHECK (status NOT IN ('assigned','in_transit','arrived','delivered') OR driver_id IS NOT NULL),
  CHECK ((status='delivered') = (delivered_at IS NOT NULL)),
  CHECK (collected_at IS NULL OR (status IN ('arrived','delivered') AND cod > 0)),
  CHECK (settled_at IS NULL OR (collected_at IS NOT NULL AND status='delivered')),
  CHECK (status <> 'delivered' OR cod=0 OR collected_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS shipments_by_date ON shipments(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS driver_tasks ON shipments(driver_id,status);
CREATE INDEX IF NOT EXISTS vehicle_tasks ON shipments(vehicle_id,status);
CREATE INDEX IF NOT EXISTS customer_tasks ON shipments(customer_id);
CREATE TABLE IF NOT EXISTS shipment_events (
  id serial PRIMARY KEY,
  shipment_id integer NOT NULL REFERENCES shipments(id),
  status text NOT NULL,
  actor text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipment_history ON shipment_events(shipment_id, id);
CREATE TABLE IF NOT EXISTS locations (
  shipment_id integer PRIMARY KEY REFERENCES shipments(id),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy double precision NOT NULL CHECK (accuracy >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
