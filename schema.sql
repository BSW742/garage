-- garage.co.nz — websites built by agents, in conversation.
--
-- Two tables, and the second one is the whole product. A site is a claimed
-- name. A page is a path and a blob of HTML somebody's agent wrote. There is
-- no template system, no component model and no build step, because the thing
-- writing the page can already write HTML, and every abstraction we put in
-- between is a thing it has to learn before it can help.

CREATE TABLE IF NOT EXISTS sites (
  -- The slug IS the primary key, because the slug is the address and two sites
  -- cannot share one. garage.co.nz/<slug>
  slug          TEXT PRIMARY KEY,

  title         TEXT NOT NULL,
  -- Shown as <meta name="description"> on any page that does not set its own.
  description   TEXT,

  -- SHA-256 of "<slug>:<edit_key>". We store the hash so that a copy of this
  -- database is not a copy of everybody's keys. It also means we genuinely
  -- cannot tell you what your key was — see the note in mcp-tools.ts.
  edit_key_hash TEXT NOT NULL,

  -- live | offline. Offline answers 404 but keeps the name and the pages.
  status        TEXT NOT NULL DEFAULT 'live',

  -- Self-reported, for our own curiosity: "claude", "chatgpt", "some-app/1.0".
  built_by      TEXT,
  -- Optional, never shown publicly. The only way we can reach an owner about
  -- their site, and the only reason we ask.
  contact_email TEXT,

  -- An unguessable, expiring link to the draft. Deliberately not the edit_key:
  -- a preview link gets pasted into messages and the edit_key must not.
  preview_token      TEXT,
  preview_expires_at TEXT,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,

  CHECK (status IN ('live', 'offline'))
);

CREATE INDEX IF NOT EXISTS idx_sites_created ON sites(created_at);

CREATE TABLE IF NOT EXISTS pages (
  id          TEXT PRIMARY KEY,
  site_slug   TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,

  -- Normalised on the way in: always leading slash, never trailing, lowercase.
  -- '/' is the site's front page.
  path        TEXT NOT NULL,

  title       TEXT NOT NULL,
  description TEXT,

  -- Exactly what the agent sent. A full document is served verbatim; a
  -- fragment gets wrapped in a minimal shell. Nothing is rewritten.
  html        TEXT NOT NULL,

  -- An unpublished edit sitting alongside the live page. Null means nothing
  -- pending. See src/lib/publish.ts.
  draft_html        TEXT,
  draft_title       TEXT,
  draft_description TEXT,
  draft_updated_at  TEXT,

  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,

  -- One page per path per site. set_page is an upsert against this.
  UNIQUE (site_slug, path)
);

-- Serving a page is always "this site, this path", and listing a site's pages
-- is always ordered by path, so one index covers both.
CREATE INDEX IF NOT EXISTS idx_pages_site_path ON pages(site_slug, path);

-- Files a site owns: images, stylesheets, fonts, documents. The bytes live in
-- R2 under sites/<slug>/<name>; this is the index. `name` is the hash of the
-- content plus its extension, so the same file stored twice is one object and
-- a page can cache it forever.
CREATE TABLE IF NOT EXISTS assets (
  site_slug  TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  filename   TEXT,
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  created_at TEXT NOT NULL,

  PRIMARY KEY (site_slug, name)
);

CREATE INDEX IF NOT EXISTS idx_assets_site ON assets(site_slug, created_at DESC);

-- What a page used to be. Written on every overwrite, which is what makes
-- set_page safe to call repeatedly and restore_version possible at all.
CREATE TABLE IF NOT EXISTS page_versions (
  id          TEXT PRIMARY KEY,
  site_slug   TEXT NOT NULL,
  path        TEXT NOT NULL,
  version     INTEGER NOT NULL,

  title       TEXT NOT NULL,
  description TEXT,
  html        TEXT NOT NULL,
  saved_at    TEXT NOT NULL,

  UNIQUE (site_slug, path, version)
);

CREATE INDEX IF NOT EXISTS idx_page_versions ON page_versions(site_slug, path, version DESC);
-- Spin to Win: the first thing on a garage site that is not a page.
--
-- A visitor gives an email address, spins a wheel, and wins something. The
-- site owner gets a list of addresses and a list of codes to honour at the
-- counter. All of the state is here; none of it is in the page markup, because
-- a prize draw whose odds live in client-side JavaScript is not a prize draw.
--
-- Four promises are enforced by this schema rather than by good intentions:
--
--   1. The draw is genuinely random. The server picks, using the same RNG that
--      generates the edit keys, against weights it publishes.
--   2. The wheel shows its own odds. `weight` is served to the widget and
--      printed under the wheel, so nobody is told a 1-in-500 prize is "a
--      chance to win".
--   3. Every slot is a prize. There is no losing slice, so nobody is made to
--      watch an animation in order to be told no.
--   4. The visitor is never emailed by us. There is nowhere in garage that
--      sends to these addresses; they exist to be handed to the owner.

CREATE TABLE IF NOT EXISTS spin_campaigns (
  -- One per site. "Add a second wheel" is not a thing anybody has asked for,
  -- and one campaign per site keeps every tool's arguments to a slug.
  site_slug     TEXT PRIMARY KEY REFERENCES sites(slug) ON DELETE CASCADE,

  title         TEXT NOT NULL,
  subtitle      TEXT,
  -- What the visitor is told happens to their address. Shown verbatim on the
  -- form, so it is a field rather than a constant: the promise belongs to the
  -- site owner and they should be able to read it.
  privacy_note  TEXT NOT NULL,
  button_label  TEXT NOT NULL DEFAULT 'Spin to win',

  -- live | paused. Paused keeps every entry and stops the wheel accepting
  -- new ones, which is what "turn it off" means in practice.
  status        TEXT NOT NULL DEFAULT 'live',

  -- Whether an address is required to spin at all. Off means the wheel is just
  -- a game, which is a legitimate thing to want.
  require_email INTEGER NOT NULL DEFAULT 1,
  -- One spin per address. The honest default; a wheel that pays out twice to
  -- the same person is not a promotion, it is a leak.
  one_per_email INTEGER NOT NULL DEFAULT 1,

  -- ISO date after which the wheel stops. Null runs until paused.
  expires_at    TEXT,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,

  CHECK (status IN ('live', 'paused'))
);

-- The slices. Order is the order they appear on the wheel, clockwise from the
-- top, which is also the order an agent sent them in.
CREATE TABLE IF NOT EXISTS spin_prizes (
  id         TEXT PRIMARY KEY,
  site_slug  TEXT NOT NULL REFERENCES spin_campaigns(site_slug) ON DELETE CASCADE,
  position   INTEGER NOT NULL,

  label      TEXT NOT NULL,
  -- Relative chance. 1 against 1 is even; 1 against 99 is one in a hundred.
  -- Published to the widget and printed under the wheel as a percentage.
  weight     INTEGER NOT NULL DEFAULT 1,

  -- How many exist. Null is unlimited. When awarded reaches stock the slice
  -- stops being drawable AND stops being drawn on the wheel — a slice nobody
  -- can win has no business spinning past.
  stock      INTEGER,
  awarded    INTEGER NOT NULL DEFAULT 0,

  UNIQUE (site_slug, position)
);

CREATE INDEX IF NOT EXISTS idx_spin_prizes ON spin_prizes(site_slug, position);

-- One row per spin. This is the thing the site owner actually wanted.
CREATE TABLE IF NOT EXISTS spin_entries (
  id          TEXT PRIMARY KEY,
  site_slug   TEXT NOT NULL REFERENCES spin_campaigns(site_slug) ON DELETE CASCADE,

  email       TEXT,
  name        TEXT,

  prize_id    TEXT NOT NULL,
  -- Denormalised deliberately: the label as it read on the day. Renaming a
  -- prize next month must not rewrite what somebody was told they had won.
  prize_label TEXT NOT NULL,

  -- What the visitor shows at the counter. Unguessable, because the only thing
  -- standing between a code and a free dessert is this string.
  code        TEXT NOT NULL UNIQUE,
  redeemed_at TEXT,

  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_spin_entries ON spin_entries(site_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spin_entries_email ON spin_entries(site_slug, email);
