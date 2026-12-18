-- Passwordless sign-in: a six-digit code to an email address, and a session.
--
-- No passwords, no provider, no third party. The whole of authentication is
-- "can you read mail sent to this address", which for a website owner is the
-- right question and the only one we need the answer to.
--
-- Everything here is deliberately short-lived. Codes die in ten minutes,
-- sessions in thirty days, and both are deletable by their owner. There is no
-- long-lived secret anywhere in this schema — the nearest thing is a session
-- id, and it is stored hashed for the same reason the edit keys are.

-- A one-time code in flight. Deleted on use; swept on expiry.
CREATE TABLE IF NOT EXISTS auth_codes (
  id         TEXT PRIMARY KEY,
  -- Lowercased. Not a foreign key to users: somebody can ask for a code
  -- before they have an account, and the account is created on success.
  email      TEXT NOT NULL,

  -- sha256 of the code with the email mixed in, never the digits. A dump of
  -- this table must not let anybody sign in as anybody.
  code_hash  TEXT NOT NULL,

  -- Five wrong guesses and the code is dead, which is what stops a six-digit
  -- space being brute-forced in a few thousand requests.
  attempts   INTEGER NOT NULL DEFAULT 0,

  -- Where the sign-in was started, so a code issued for the admin site cannot
  -- be redeemed somewhere else later.
  purpose    TEXT NOT NULL DEFAULT 'admin',

  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_codes_email ON auth_codes(email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_codes_expiry ON auth_codes(expires_at);

-- A signed-in browser. The cookie carries a random id; this row holds only
-- its hash, so reading the table does not let you become anybody.
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Kept for the "signed in on 3 devices" list and for revocation. A coarse
  -- client description, never a fingerprint.
  user_agent TEXT,

  created_at    TEXT NOT NULL,
  last_used_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  -- Set rather than deleted, so a revoked session is visible in an audit
  -- rather than simply absent.
  revoked_at    TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

-- Rate limiting, by email and by IP. One row per window per key.
--
-- D1 rather than KV because it is already here and the volumes are tiny: a
-- few rows per sign-in attempt, swept on a schedule. Reaching for another
-- store for this would be the kind of dependency this architecture is
-- deliberately avoiding.
CREATE TABLE IF NOT EXISTS auth_throttle (
  bucket     TEXT PRIMARY KEY,
  count      INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_throttle_expiry ON auth_throttle(expires_at);
