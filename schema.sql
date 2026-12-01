-- garage.co.nz — the agent-first car marketplace.
--
-- Two tables. A car for sale, and somebody asking about one. Everything an
-- agent needs to answer "which of these is the better buy" lives on the car
-- row, because a comparison that needs a second round-trip per car is a
-- comparison the agent will skip.

CREATE TABLE IF NOT EXISTS cars (
  id            TEXT PRIMARY KEY,

  -- What it is
  make          TEXT NOT NULL,
  model         TEXT NOT NULL,
  variant       TEXT,
  year          INTEGER NOT NULL,
  plate         TEXT,

  -- The two numbers every buyer compares on, named so there is no unit doubt
  price_nzd     INTEGER NOT NULL,
  odometer_km   INTEGER NOT NULL,

  -- Specs. Lowercase single words, so an agent can filter on them without
  -- guessing at our capitalisation: see the CHECK constraints below.
  body          TEXT,
  fuel          TEXT,
  transmission  TEXT,
  drivetrain    TEXT,
  engine_cc     INTEGER,
  seats         INTEGER,

  -- New Zealand compliance, which is most of what a local buyer actually asks
  wof_expiry    TEXT,
  rego_expiry   TEXT,
  owners        INTEGER,
  imported      INTEGER NOT NULL DEFAULT 0,

  -- The honest bits. faults is a JSON array of strings and is the field that
  -- makes an agent's recommendation worth anything.
  description   TEXT,
  faults        TEXT NOT NULL DEFAULT '[]',
  service_history TEXT,

  location      TEXT NOT NULL,
  region        TEXT,

  photos        TEXT NOT NULL DEFAULT '[]',

  seller_name   TEXT,
  seller_email  TEXT NOT NULL,
  seller_phone  TEXT,

  status        TEXT NOT NULL DEFAULT 'live',
  -- The secret handed back once, at creation. Whoever holds it can edit or
  -- mark the car sold. Never returned by a read.
  manage_token  TEXT NOT NULL,
  -- Which agent listed it, self-reported, for our own curiosity only.
  listed_by     TEXT,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,

  CHECK (status IN ('live', 'sold', 'withdrawn')),
  CHECK (fuel IS NULL OR fuel IN ('petrol', 'diesel', 'hybrid', 'phev', 'ev', 'lpg')),
  CHECK (transmission IS NULL OR transmission IN ('automatic', 'manual')),
  CHECK (drivetrain IS NULL OR drivetrain IN ('fwd', 'rwd', 'awd', '4wd')),
  CHECK (body IS NULL OR body IN ('hatchback', 'sedan', 'wagon', 'suv', 'ute', 'van', 'coupe', 'convertible', 'people-mover'))
);

-- Search is nearly always a price band, sometimes narrowed by make or region,
-- and always filtered to live.
CREATE INDEX IF NOT EXISTS idx_cars_live_price ON cars(status, price_nzd);
CREATE INDEX IF NOT EXISTS idx_cars_make_model ON cars(make, model);
CREATE INDEX IF NOT EXISTS idx_cars_region ON cars(region);
CREATE INDEX IF NOT EXISTS idx_cars_created ON cars(created_at);

CREATE TABLE IF NOT EXISTS enquiries (
  id          TEXT PRIMARY KEY,
  car_id      TEXT NOT NULL REFERENCES cars(id),
  buyer_name  TEXT,
  buyer_email TEXT NOT NULL,
  buyer_phone TEXT,
  message     TEXT NOT NULL,
  sent_by     TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_enquiries_car ON enquiries(car_id, created_at);
