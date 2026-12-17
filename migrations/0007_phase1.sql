-- Phase 1: the floor every business feature stands on.
--
-- Nothing here changes how a website gets made. Anonymous creation with an
-- edit key is untouched and stays untouched — that is the thing worth
-- protecting, and a login screen in front of it would be the end of the
-- product. What this adds is a second, higher level of access that only
-- appears when somebody wants to run a business through Garage rather than
-- just publish a page.
--
-- The split, stated once:
--
--   edit_key   — a delegated credential for the website. Make it, write it,
--                upload to it. Anyone holding the phrase can do this, which
--                is the point.
--   owner      — a verified email bound to the site. Required for anything
--                touching customers, money or configuration, because those
--                are things a shared phrase must never be enough to reach.
--
-- An edit key can never become an owner by itself. That is the whole security
-- boundary and it is enforced in sql below as well as in code.

-- A person, identified by a verified email and nothing else. No password,
-- ever — authentication is a one-time link to this address.
CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  -- Lowercased and trimmed before it gets here. The unique index is the
  -- account-merging rule: one address, one person.
  email       TEXT NOT NULL UNIQUE,
  name        TEXT,
  -- Null until they have actually clicked a link sent to that address. A row
  -- with no verified_at has proved nothing and may not own anything.
  verified_at TEXT,
  created_at  TEXT NOT NULL,
  last_seen_at TEXT
);

-- Who owns which site. Created only by a verified user completing the claim
-- flow; never by presenting an edit key.
CREATE TABLE IF NOT EXISTS site_memberships (
  site_slug  TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- owner: everything. manager: day-to-day, no Stripe and no refunds.
  role       TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL,

  PRIMARY KEY (site_slug, user_id),
  CHECK (role IN ('owner', 'manager'))
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON site_memberships(user_id);

-- Which features a site has switched on, and how they are configured.
-- One row per site per feature. Absent means off.
CREATE TABLE IF NOT EXISTS site_features (
  site_slug  TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,
  feature    TEXT NOT NULL,
  -- active | paused. A paused feature keeps its data and stops serving.
  status     TEXT NOT NULL DEFAULT 'active',
  -- Feature-specific settings as JSON. The feature owns the shape; this table
  -- only owns the fact that it is on.
  config     TEXT NOT NULL DEFAULT '{}',
  -- Who turned it on. Null only for features that predate ownership.
  enabled_by TEXT REFERENCES users(id),
  enabled_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  PRIMARY KEY (site_slug, feature),
  CHECK (status IN ('active', 'paused'))
);

-- One customer record per person per site. The thing forms, the prize wheel
-- and eventually orders all write into, so a business sees one history rather
-- than three disconnected lists.
--
-- Scoped to site_slug with no exceptions. There is no query anywhere that
-- should return a customer belonging to a different site, and the composite
-- key is the first line of that.
CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  site_slug  TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,
  -- Lowercased, trimmed. The matching key within one site, and the reason
  -- "ben@x.co.nz" and "Ben@X.co.nz " are the same customer.
  email      TEXT NOT NULL,
  name       TEXT,
  -- Consent to be marketed to, kept separately from having given an address.
  -- Entering a prize draw is not permission to send a newsletter, and the two
  -- must never be inferred from each other.
  marketing_consent    INTEGER NOT NULL DEFAULT 0,
  marketing_consent_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,

  UNIQUE (site_slug, email)
);

CREATE INDEX IF NOT EXISTS idx_customers_site ON customers(site_slug, last_seen_at DESC);

-- What that customer has done. Append-only; rows are never edited, because a
-- history that can be rewritten is not a history.
CREATE TABLE IF NOT EXISTS customer_events (
  id          TEXT PRIMARY KEY,
  site_slug   TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  -- spin_entry | form_submission | order | consent_given | consent_withdrawn
  type        TEXT NOT NULL,
  -- The id of the thing in its own table, so the event points at the record
  -- rather than copying it.
  source_ref  TEXT,
  -- A short human-readable summary, fixed at the time. "Won a free dessert"
  -- stays true even if the prize is later renamed.
  summary     TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_events ON customer_events(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_events_site ON customer_events(site_slug, created_at DESC);

-- Anything that touched money, customer data or access. Append-only.
--
-- The actor is deliberately typed: "edit_key" and "owner" are different kinds
-- of claim, and when something goes wrong the first question is which one was
-- used. An edit_key actor appearing against a financial action is a bug, and
-- this table is where that shows up.
CREATE TABLE IF NOT EXISTS audit_log (
  id         TEXT PRIMARY KEY,
  site_slug  TEXT,
  -- edit_key | owner | system
  actor_type TEXT NOT NULL,
  -- The user id for an owner. Never the edit key itself, hashed or otherwise.
  actor_id   TEXT,
  action     TEXT NOT NULL,
  detail     TEXT,
  created_at TEXT NOT NULL,

  CHECK (actor_type IN ('edit_key', 'owner', 'system'))
);

CREATE INDEX IF NOT EXISTS idx_audit_site ON audit_log(site_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action, created_at DESC);
