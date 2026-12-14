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
