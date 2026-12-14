-- Everything an agent needed to rebuild a real website and did not have.
--
-- Applied to a database with live sites in it, so every change here is
-- additive: new tables, and ALTER TABLE ADD COLUMN, which SQLite does without
-- rewriting the table. Nothing drops and nothing backfills.

-- 1. Permanent asset hosting. The bytes live in R2 under
--    sites/<slug>/<name>; this is the index that makes them listable and
--    deletable, and that proves which site owns which object.
--
--    `name` is <sha256-prefix>.<ext>, so uploading the same logo twice is one
--    object, and a published page can cache it forever without a version
--    query string.
CREATE TABLE IF NOT EXISTS assets (
  site_slug  TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  -- What the agent called it. Only ever shown back in list_assets, so a human
  -- can tell logo.svg from the hash it turned into.
  filename   TEXT,
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  created_at TEXT NOT NULL,

  PRIMARY KEY (site_slug, name)
);

CREATE INDEX IF NOT EXISTS idx_assets_site ON assets(site_slug, created_at DESC);

-- 2. Version history. Written on every overwrite, which is what makes
--    set_page safe to call repeatedly and restore_version possible at all.
--    The row stores what the page WAS, not what it became.
CREATE TABLE IF NOT EXISTS page_versions (
  id          TEXT PRIMARY KEY,
  site_slug   TEXT NOT NULL,
  path        TEXT NOT NULL,
  -- 1, 2, 3 … per (site, path). The newest row is the most recent thing the
  -- page was replaced from.
  version     INTEGER NOT NULL,

  title       TEXT NOT NULL,
  description TEXT,
  html        TEXT NOT NULL,
  saved_at    TEXT NOT NULL,

  UNIQUE (site_slug, path, version)
);

CREATE INDEX IF NOT EXISTS idx_page_versions ON page_versions(site_slug, path, version DESC);

-- 3. Drafts. A page can hold an unpublished edit alongside the live one, so a
--    rebuild can be assembled across many calls and looked at before anybody
--    else sees it. Null draft columns mean "nothing pending".
ALTER TABLE pages ADD COLUMN draft_html TEXT;
ALTER TABLE pages ADD COLUMN draft_title TEXT;
ALTER TABLE pages ADD COLUMN draft_description TEXT;
ALTER TABLE pages ADD COLUMN draft_updated_at TEXT;

-- 4. The preview token. Unguessable, expires, and scoped to one site. It is
--    deliberately not the edit_key: a preview link gets pasted into a chat, a
--    text message and an email, and the edit_key must never travel that way.
ALTER TABLE sites ADD COLUMN preview_token TEXT;
ALTER TABLE sites ADD COLUMN preview_expires_at TEXT;
