// Counting what happens on the marketing pages, and the custom-domain waitlist.
//
// The whole of the analytics is "how many times did this happen today". No
// cookies, no identifiers, no IP addresses, nothing that could follow one
// person between visits. That is a deliberate limit rather than an oversight:
// the questions worth asking — is anyone copying the request, does copying it
// lead to a site — are answerable by counting, and counting needs no consent
// banner and no privacy policy nobody reads.
//
// Everything else in the brief's tracking list (sites created per day, sites
// edited within seven days) is already in the database and is computed here
// rather than collected.

import { nanoid } from 'nanoid';
import { InputError } from './sites';

// A fixed list. An event name that is not on it is refused, so this table
// cannot drift into being a place where arbitrary strings about people land.
export const EVENT_NAMES = [
  'copy_request',     // somebody copied the connection request
  'open_assistant',   // ...and clicked through to ChatGPT or Claude
  'gallery_click',    // ...or went to look at a demo site
  'waitlist_join',    // ...or asked for a custom domain
  'trade_view',       // a trade landing page was opened
  'rebuild_request',  // somebody handed over their website address
] as const;

const NAMES = new Set<string>(EVENT_NAMES);

// Detail is a short slug-ish token — "chatgpt", "plumbers", "kauri-and-co".
// Anything longer or stranger than that is dropped rather than stored.
const DETAIL = /^[a-z0-9][a-z0-9-]{0,39}$/;

export async function recordEvent(db: D1Database, name: unknown, detail: unknown) {
  if (typeof name !== 'string' || !NAMES.has(name)) return { recorded: false };

  const clean = typeof detail === 'string' && DETAIL.test(detail) ? detail : null;
  await db
    .prepare('INSERT INTO events (id, name, detail, created_at) VALUES (?, ?, ?, ?)')
    .bind(nanoid(12), name, clean, new Date().toISOString())
    .run();

  return { recorded: true };
}

export interface Funnel {
  days: number;
  events: { name: string; detail: string | null; count: number }[];
  sites_created: number;
  sites_edited_again: number;
  edited_within_7_days: string;
}

// The numbers the brief asks to watch, in one call. Read by a human, not a
// dashboard — there is no dashboard, and until the numbers are big enough to
// act on there should not be one.
export async function funnel(db: D1Database, days = 30): Promise<Funnel> {
  const since = new Date(Date.now() - days * 86400_000).toISOString();

  const { results } = await db
    .prepare('SELECT name, detail, COUNT(*) AS n FROM events WHERE created_at >= ? GROUP BY name, detail ORDER BY n DESC')
    .bind(since)
    .all<any>();

  const created = await db
    .prepare("SELECT COUNT(*) AS n FROM sites WHERE created_at >= ?")
    .bind(since)
    .first<any>();

  // "Edited again" is the retention number that matters: a site nobody comes
  // back to is a demo, and a site somebody updates is a customer. A page whose
  // updated_at has moved past its created_at was rewritten at least once.
  const edited = await db
    .prepare(
      `SELECT COUNT(DISTINCT p.site_slug) AS n FROM pages p
       JOIN sites s ON s.slug = p.site_slug
       WHERE s.created_at >= ? AND p.updated_at > p.created_at`,
    )
    .bind(since)
    .first<any>();

  const within7 = await db
    .prepare(
      `SELECT COUNT(DISTINCT p.site_slug) AS n FROM pages p
       JOIN sites s ON s.slug = p.site_slug
       WHERE s.created_at >= ?
         AND p.updated_at > p.created_at
         AND julianday(p.updated_at) - julianday(s.created_at) <= 7`,
    )
    .bind(since)
    .first<any>();

  const total = Number(created?.n ?? 0);
  const w7 = Number(within7?.n ?? 0);

  return {
    days,
    events: (results ?? []).map((r) => ({ name: r.name, detail: r.detail ?? null, count: Number(r.n) })),
    sites_created: total,
    sites_edited_again: Number(edited?.n ?? 0),
    edited_within_7_days: total ? `${((w7 / total) * 100).toFixed(0)}%` : '—',
  };
}

// ---------------------------------------------------------------------------
// Custom domain waitlist
// ---------------------------------------------------------------------------

export async function joinWaitlist(db: D1Database, args: Record<string, unknown>) {
  const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : '';
  if (!email || !/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email) || email.length > 200) {
    throw new InputError('That does not look like an email address.');
  }

  const domain = typeof args.domain === 'string'
    ? args.domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].slice(0, 120) || null
    : null;
  const slug = typeof args.slug === 'string' ? args.slug.trim().toLowerCase().slice(0, 40) || null : null;

  // Asking twice is not an error, and should not look like one.
  await db
    .prepare('INSERT INTO domain_waitlist (email, domain, slug, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET domain = COALESCE(excluded.domain, domain), slug = COALESCE(excluded.slug, slug)')
    .bind(email, domain, slug, new Date().toISOString())
    .run();

  await recordEvent(db, 'waitlist_join', null);

  return {
    joined: true,
    note: 'We will email you once, when custom domains work. Nothing else is ever sent to this address.',
  };
}
