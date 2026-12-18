// Passwordless sign-in: a six-digit code to an email address.
//
// No provider, no password, no third party. The entire question is "can you
// read mail sent to this address", which for a website owner is the right one
// and the only one worth asking.
//
// The things that make a six-digit code safe are all here and none of them
// are optional:
//
//   crypto.getRandomValues, not Math.random — a predictable code is no code.
//   Hashed at rest, so a copy of the table does not let anybody sign in.
//   Single use, deleted the moment it works.
//   Ten minutes, then dead.
//   Five attempts, then dead — this is what stops a million-guess space being
//     walked in a few thousand requests.
//   Rate limited per address and per IP, so neither is a free oracle.
//   Constant-time comparison, because a timing leak on a six-digit code is a
//     much shorter search than it looks.
//
// Remove any one of those and the rest stop mattering.

import { nanoid } from 'nanoid';
import { InputError } from './sites';
import { audit, normaliseEmail } from './accounts';

export const AUTH = {
  codeTtlMinutes: 10,
  maxAttempts: 5,
  sessionDays: 30,
  // Per address, per hour. Enough for a few genuine retries and a long way
  // short of useful to somebody mailbombing a stranger.
  codesPerEmailPerHour: 5,
  // Per IP, per hour, across all addresses.
  codesPerIpPerHour: 20,
};

const now = () => new Date().toISOString();
const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Six digits, uniform. Rejection sampling rather than a modulo so that the
// low codes are not very slightly likelier than the high ones — the same
// reasoning as the prize wheel, and the same reason it is written down.
function sixDigits(): string {
  const limit = Math.floor(0xffffffff / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  let v: number;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= limit);
  return String(v % 1_000_000).padStart(6, '0');
}

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

async function bump(db: D1Database, bucket: string, limit: number, windowMinutes: number) {
  const expires = inMinutes(windowMinutes);
  await db
    .prepare(
      `INSERT INTO auth_throttle (bucket, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET
         count = CASE WHEN auth_throttle.expires_at < ? THEN 1 ELSE auth_throttle.count + 1 END,
         expires_at = CASE WHEN auth_throttle.expires_at < ? THEN ? ELSE auth_throttle.expires_at END`,
    )
    .bind(bucket, expires, now(), now(), expires)
    .run();

  const row = await db.prepare('SELECT count FROM auth_throttle WHERE bucket = ?').bind(bucket).first<any>();
  return Number(row?.count ?? 0) <= limit;
}

// ---------------------------------------------------------------------------
// Requesting a code
// ---------------------------------------------------------------------------

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

export async function requestCode(
  db: D1Database,
  mailer: Mailer | null,
  rawEmail: unknown,
  ip: string | null,
) {
  const email = normaliseEmail(rawEmail);

  const emailOk = await bump(db, `email:${email}`, AUTH.codesPerEmailPerHour, 60);
  const ipOk = ip ? await bump(db, `ip:${ip}`, AUTH.codesPerIpPerHour, 60) : true;

  // The same answer either way. Telling somebody they have been rate limited
  // on a particular address confirms that address is worth trying.
  if (!emailOk || !ipOk) {
    await audit(db, { actorType: 'system', action: 'auth.code.throttled', detail: { email } });
    return { sent: true, throttled: true };
  }

  // One live code per address: asking again replaces the last one rather than
  // leaving a drawer of valid codes behind.
  await db.prepare('DELETE FROM auth_codes WHERE email = ?').bind(email).run();

  const code = sixDigits();
  await db
    .prepare('INSERT INTO auth_codes (id, email, code_hash, attempts, purpose, expires_at, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)')
    .bind(nanoid(16), email, await sha256(`garage.co.nz:otp:${email}:${code}`), 'admin', inMinutes(AUTH.codeTtlMinutes), now())
    .run();

  if (mailer) {
    await mailer.send(
      email,
      `${code} is your Garage sign-in code`,
      `Your Garage sign-in code is ${code}\n\n` +
      `It works once and expires in ${AUTH.codeTtlMinutes} minutes.\n\n` +
      `If you did not ask for this, ignore it — somebody typed your address and nothing has happened to your account.\n\n` +
      `garage.co.nz`,
    );
  }

  await audit(db, { actorType: 'system', action: 'auth.code.sent', detail: { email } });

  // In development there is no mailer, so the code comes back in the response
  // rather than vanishing. Guarded by the caller, never in production.
  return { sent: true, throttled: false, devCode: mailer ? undefined : code };
}

// ---------------------------------------------------------------------------
// Redeeming a code
// ---------------------------------------------------------------------------

export interface SessionResult {
  token: string;
  user_id: string;
  email: string;
  expires_at: string;
}

export async function redeemCode(
  db: D1Database,
  rawEmail: unknown,
  rawCode: unknown,
  userAgent: string | null,
): Promise<SessionResult> {
  const email = normaliseEmail(rawEmail);
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';

  if (code.length !== 6) throw new InputError('That code should be six digits.');

  const row = await db
    .prepare('SELECT id, code_hash, attempts, expires_at FROM auth_codes WHERE email = ?')
    .bind(email)
    .first<any>();

  // Same message for "no code", "expired" and "wrong", so this endpoint does
  // not tell an attacker which addresses have a sign-in in flight.
  const wrong = () => new InputError('That code is wrong or has expired. Ask for a new one.');

  if (!row) throw wrong();
  if (Date.parse(row.expires_at) < Date.now()) {
    await db.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();
    throw wrong();
  }
  if (Number(row.attempts) >= AUTH.maxAttempts) {
    await db.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();
    await audit(db, { actorType: 'system', action: 'auth.code.burned', detail: { email } });
    throw wrong();
  }

  const given = await sha256(`garage.co.nz:otp:${email}:${code}`);
  if (!constantTimeEqual(given, row.code_hash)) {
    const used = Number(row.attempts) + 1;
    if (used >= AUTH.maxAttempts) {
      // Burn it on the last allowed guess, not on the one after. Leaving a
      // spent code in the table until somebody knocks again means the limit
      // is really maxAttempts + 1, and a window where a code that should be
      // dead is still redeemable.
      await db.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();
      await audit(db, { actorType: 'system', action: 'auth.code.burned', detail: { email } });
    } else {
      await db.prepare('UPDATE auth_codes SET attempts = ? WHERE id = ?').bind(used, row.id).run();
    }
    throw wrong();
  }

  // Correct. Burn it before anything else can go wrong.
  await db.prepare('DELETE FROM auth_codes WHERE id = ?').bind(row.id).run();

  let user = await db.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first<any>();
  if (!user) {
    const id = nanoid(16);
    await db
      .prepare('INSERT INTO users (id, email, verified_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, email, now(), now(), now())
      .run();
    user = { id, email };
    await audit(db, { actorType: 'owner', actorId: id, action: 'auth.user.created', detail: { email } });
  } else {
    await db.prepare('UPDATE users SET verified_at = COALESCE(verified_at, ?), last_seen_at = ? WHERE id = ?')
      .bind(now(), now(), user.id).run();
  }

  const token = nanoid(40);
  const expires = inDays(AUTH.sessionDays);
  await db
    .prepare('INSERT INTO sessions (id, token_hash, user_id, user_agent, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(nanoid(16), await sha256(`garage.co.nz:session:${token}`), user.id, (userAgent ?? '').slice(0, 160), now(), now(), expires)
    .run();

  await audit(db, { actorType: 'owner', actorId: user.id, action: 'auth.signed_in', detail: { email } });
  return { token, user_id: user.id, email: user.email, expires_at: expires };
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function resolveSession(db: D1Database, token: unknown) {
  if (typeof token !== 'string' || token.length < 20) return null;

  const row = await db
    .prepare(
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.email
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .bind(await sha256(`garage.co.nz:session:${token}`))
    .first<any>();

  if (!row || row.revoked_at || Date.parse(row.expires_at) < Date.now()) return null;

  await db.prepare('UPDATE sessions SET last_used_at = ? WHERE id = ?').bind(now(), row.id).run();
  return { session_id: row.id, user_id: row.user_id, email: row.email };
}

export async function revokeSession(db: D1Database, token: unknown) {
  if (typeof token !== 'string') return;
  await db
    .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
    .bind(now(), await sha256(`garage.co.nz:session:${token}`))
    .run();
}

export async function revokeAllSessions(db: D1Database, userId: string) {
  await db
    .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
    .bind(now(), userId)
    .run();
  await audit(db, { actorType: 'owner', actorId: userId, action: 'auth.sessions.revoked' });
}

// Housekeeping. Cheap, and keeps three tables from growing without bound.
export async function sweep(db: D1Database) {
  const stamp = now();
  await db.batch([
    db.prepare('DELETE FROM auth_codes WHERE expires_at < ?').bind(stamp),
    db.prepare('DELETE FROM auth_throttle WHERE expires_at < ?').bind(stamp),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(stamp),
  ]);
}

// ---------------------------------------------------------------------------
// The cookie
// ---------------------------------------------------------------------------

// __Host- is the strict prefix: host-only, Secure, path=/, and no Domain
// attribute permitted. That last part is the one that matters here — it makes
// the cookie impossible to scope to .garage.co.nz, so a tenant site cannot
// receive it no matter what its JavaScript does. The isolation is enforced by
// the browser rather than by us remembering.
export const COOKIE = '__Host-garage_session';

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;

export function readCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === COOKIE) return rest.join('=') || null;
  }
  return null;
}
