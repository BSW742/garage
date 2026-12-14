-- Garage Vision: migrating an existing website into garage.
--
-- A job is one capture of one approved source page. Everything a job produces
-- — screenshots, the draft HTML, every asset it pulled down — lives in R2
-- under vision/<job>/, and only the index of it lives here.
--
-- Nothing in these tables is public. Every read path goes through the site's
-- edit_key, because a capture contains a full copy of somebody's website and
-- the screenshots may contain anything that was on the page.

CREATE TABLE IF NOT EXISTS vision_jobs (
  id            TEXT PRIMARY KEY,
  -- The site this capture belongs to. Authorisation is the site's edit_key,
  -- so a job can only ever be read by whoever can already edit the target.
  site_slug     TEXT NOT NULL REFERENCES sites(slug) ON DELETE CASCADE,

  source_url    TEXT NOT NULL,   -- the exact URL captured
  source_path   TEXT NOT NULL,   -- the approved path from the site's route map
  target_path   TEXT NOT NULL,   -- where it is destined on the garage site

  -- pending | running | done | failed
  status        TEXT NOT NULL DEFAULT 'pending',
  error         TEXT,

  -- Counts, so a listing does not have to read R2 to say anything useful.
  asset_count   INTEGER NOT NULL DEFAULT 0,
  issue_count   INTEGER NOT NULL DEFAULT 0,
  diff_percent  REAL,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  -- Captures are somebody else's website sitting in our bucket. They expire.
  expires_at    TEXT NOT NULL,

  CHECK (status IN ('pending', 'running', 'done', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_vision_jobs_site ON vision_jobs(site_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vision_jobs_expiry ON vision_jobs(expires_at);

-- The evidence index. One row per thing the capture found, grouped into the
-- sections garage_evidence pages through: backgrounds, assets, links,
-- headings, images, variables, fonts, blocked, issues, unresolved.
CREATE TABLE IF NOT EXISTS vision_evidence (
  id         TEXT PRIMARY KEY,
  job_id     TEXT NOT NULL REFERENCES vision_jobs(id) ON DELETE CASCADE,
  section    TEXT NOT NULL,
  view       TEXT NOT NULL DEFAULT 'desktop',   -- desktop | mobile
  position   INTEGER NOT NULL,                  -- stable paging order
  -- The finding itself, shape depending on section. JSON.
  payload    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vision_evidence ON vision_evidence(job_id, section, view, position);

-- Assets are addressed by content hash, which is what lets the draft reference
-- them by a stable path and what stops the same logo being stored five times.
CREATE TABLE IF NOT EXISTS vision_assets (
  job_id      TEXT NOT NULL REFERENCES vision_jobs(id) ON DELETE CASCADE,
  -- sha256 of the bytes, plus the original extension: the name the draft uses.
  name        TEXT NOT NULL,
  source_url  TEXT NOT NULL,
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  -- Whether this asset has been reviewed and promoted to the live site.
  promoted    INTEGER NOT NULL DEFAULT 0,

  PRIMARY KEY (job_id, name)
);

CREATE INDEX IF NOT EXISTS idx_vision_assets_job ON vision_assets(job_id);

-- The approved source for a site: which website this site is allowed to
-- capture, and the proof that whoever asked actually controls it.
--
-- Without this table, six tools that fetch an arbitrary URL and render it
-- would make garage an excellent way to clone somebody else's website onto a
-- lookalike hostname. Rule 7 of CLAUDE.md says we do not do impersonation, and
-- "the user asked us to" is not a defence when the user is anonymous — there
-- are no accounts here, only an edit_key somebody chose a minute ago.
--
-- So a source must be verified before it can be captured: the source site has
-- to serve the token below at /.well-known/garage-migration.txt. Only somebody
-- who can publish on the source can do that.
CREATE TABLE IF NOT EXISTS vision_sources (
  site_slug   TEXT PRIMARY KEY REFERENCES sites(slug) ON DELETE CASCADE,
  origin      TEXT NOT NULL,          -- https://www.example.co.nz
  -- The paths approved for capture and where each lands, as JSON:
  -- {"/": "/", "/about/": "/about"}
  pages       TEXT NOT NULL DEFAULT '{}',
  -- Extra hostnames the source legitimately loads from (its CDNs), as a JSON
  -- array. The origin itself is always allowed; everything else must be here.
  hosts       TEXT NOT NULL DEFAULT '[]',

  -- unverified | verified
  status      TEXT NOT NULL DEFAULT 'unverified',
  -- The token the source must publish to prove control.
  token       TEXT NOT NULL,
  verified_at TEXT,

  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,

  CHECK (status IN ('unverified', 'verified'))
);
