-- Somebody handed us their website address.
--
-- This is the only thing the homepage asks for now. Not a name, not an email,
-- not a description of the business — a URL, which they already know and can
-- type in four seconds. Everything else can be asked later by the assistant
-- that does the work.
CREATE TABLE IF NOT EXISTS rebuild_requests (
  id         TEXT PRIMARY KEY,
  -- The hostname, normalised. Stored without a scheme or a path because what
  -- matters is which business it is, not which page they pasted.
  host       TEXT NOT NULL,
  -- Exactly what they typed, in case the normalisation lost something useful.
  raw        TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rebuild_host ON rebuild_requests(host);
CREATE INDEX IF NOT EXISTS idx_rebuild_created ON rebuild_requests(created_at DESC);
