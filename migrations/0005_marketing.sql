-- The two things the marketing site needs that the product did not.
--
-- Deliberately small. No cookies, no identifiers, no IP addresses, nothing
-- that could follow one person between visits — which means there is nothing
-- here that needs a consent banner, and the counts are still enough to answer
-- the only questions being asked: is anyone copying the request, and does
-- copying it lead to a site.

CREATE TABLE IF NOT EXISTS events (
  id         TEXT PRIMARY KEY,
  -- A short name from a fixed list. See EVENT_NAMES in src/lib/events.ts —
  -- anything not on the list is rejected, so this table cannot quietly become
  -- a place where arbitrary strings about people accumulate.
  name       TEXT NOT NULL,
  -- Which assistant or trade page the event came from, where that is the whole
  -- point of the event. Never a user, never a session.
  detail     TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events ON events(name, created_at DESC);

-- Custom domains are the one thing people ask for that garage cannot do yet,
-- so the FAQ says "coming soon" and this is where the people who want it wait.
CREATE TABLE IF NOT EXISTS domain_waitlist (
  email      TEXT PRIMARY KEY,
  -- The domain they want to point here, if they said. Not validated beyond
  -- looking roughly like a hostname — it is a note to ourselves, not a config.
  domain     TEXT,
  slug       TEXT,
  created_at TEXT NOT NULL
);
