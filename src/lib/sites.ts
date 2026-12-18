// The whole product, minus the transports.
//
// garage.co.nz hands an agent two verbs: claim a name, and put HTML at a path
// under it. Everything below is in service of making those two things hard to
// get wrong from a chat window, where nobody can see a validation error until
// the agent reads it out loud.
//
// Two principles run through all of it:
//
//   Forgiving in. "About Us", "about-us", "/about-us/" and "about-us.html" are
//   the same path. A title with no slug gets a slug derived from the title.
//
//   Brutal out. A rejection names the field, says what is allowed, and quotes
//   what was actually sent. The agent gets one shot at reading it.

import { nanoid } from 'nanoid';

export class InputError extends Error {}

export const SITE_STATUSES = ['live', 'offline'] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

// Limits. Each one is a number somebody will eventually hit, so each one is
// quoted back in the error that enforces it.
export const LIMITS = {
  slugMin: 2,
  slugMax: 40,
  titleMax: 120,
  descriptionMax: 300,
  pathMax: 120,
  pathSegments: 4,
  htmlMax: 400_000,
  pagesPerSite: 100,
  editKeyMin: 8,
  editKeyMax: 200,
};

// A slug is a hostname now, so this list guards two different things at once:
// names garage wants for its own pages, and names that belong to the
// infrastructure of a domain. Handing out mail.garage.co.nz or
// autodiscover.garage.co.nz would let a stranger intercept mail routing; that
// is a different and much worse problem than shadowing a route.
//
// Anything added here after sites exist is only advisory — it cannot reclaim a
// name already taken — so err towards reserving too much.
export const RESERVED_SLUGS = new Set([
  // garage's own surfaces, present and future
  'api', 'mcp', 'assets', 'static', 'public', 'cdn', 'img', 'image', 'images',
  'well-known', 'index', 'new', 'edit', 'admin', 'dashboard', 'login', 'logout',
  'signin', 'signup', 'account', 'settings', 'profile', 'docs', 'doc', 'help',
  'support', 'about', 'contact', 'status', 'health', 'ping', 'terms', 'privacy',
  'legal', 'abuse', 'security', 'pricing', 'garage', 'blog', 'site', 'sites',
  'page', 'pages', 'me', 'my', 'app', 'auth', 'billing', 'gallery',
  'developers', 'developer', 'discover', 'showcase', 'examples', 'start',
  'connect', 'setup', 'install', 'onboarding', 'guide', 'demo', 'classic',
  // The trade landing pages, and the trades they might grow into.
  'plumbers', 'plumber', 'cafes', 'cafe', 'physio', 'physios', 'builders',
  'builder', 'electricians', 'electrician', 'clinics', 'clinic', 'tradies',
  // mail and directory infrastructure — the dangerous ones
  'www', 'mail', 'email', 'smtp', 'imap', 'pop', 'pop3', 'webmail', 'mx',
  'autodiscover', 'autoconfig', 'mta-sts', 'dkim', 'dmarc', 'spf', 'ns', 'ns1',
  'ns2', 'ns3', 'ns4', 'dns', 'mailer', 'bounce', 'postmaster', 'hostmaster',
  // operational names that should never be a stranger's website
  'ftp', 'sftp', 'ssh', 'vpn', 'proxy', 'gateway', 'router', 'localhost',
  'internal', 'intranet', 'private', 'dev', 'test', 'staging', 'preview',
  'beta', 'alpha', 'demo', 'sandbox', 'cpanel', 'whm', 'plesk', 'webdisk',
  // things that break tooling if they are a hostname
  'example', 'null', 'undefined', 'true', 'false',
]);

export interface Site {
  slug: string;
  title: string;
  description: string | null;
  status: SiteStatus;
  built_by: string | null;
  // Whether this site appears in the gallery on garage.co.nz. On by default;
  // update_site with listed false takes one out without taking it offline.
  listed: boolean;
  created_at: string;
  updated_at: string;
  url: string;
}

export interface Page {
  path: string;
  title: string;
  description: string | null;
  html: string;
  created_at: string;
  updated_at: string;
  url: string;
}

export const APEX = 'garage.co.nz';
export const ORIGIN = `https://${APEX}`;

// Every site is its own hostname. That is not only prettier than a path — it
// is the only way one tenant's JavaScript cannot reach another's, because the
// browser's same-origin policy does the work for us. While every site shared
// garage.co.nz, every site shared an origin with every other site and with the
// API.
export const siteOrigin = (slug: string) => `https://${slug}.${APEX}`;

export const siteUrl = (slug: string, path = '/') =>
  path === '/' ? siteOrigin(slug) : `${siteOrigin(slug)}${path}`;

// Which site, if any, a request's Host header is asking for.
//
// Returns null for the platform itself — the apex, www, a *.workers.dev
// preview, a bare localhost — and a slug for anything of the shape
// <slug>.garage.co.nz. Multi-level names are deliberately not ours: Cloudflare's
// universal certificate covers one level of wildcard, so a.b.garage.co.nz would
// arrive without working TLS and is better treated as not a site at all.
export function siteSlugFromHost(hostname: unknown): string | null {
  if (typeof hostname !== 'string') return null;
  const host = hostname.toLowerCase().split(':')[0].replace(/\.$/, '');

  // `raglan.localhost:4500` resolves in every current browser without touching
  // /etc/hosts, which is what makes subdomains testable locally at all.
  if (host.endsWith('.localhost')) {
    const label = host.slice(0, -'.localhost'.length);
    return label && !label.includes('.') && label !== 'www' ? label : null;
  }

  if (host === APEX || host === `www.${APEX}`) return null;
  if (!host.endsWith(`.${APEX}`)) return null;

  const label = host.slice(0, -(APEX.length + 1));
  if (!label || label.includes('.')) return null;
  return label;
}

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Coercion
// ---------------------------------------------------------------------------

function str(value: unknown, field: string, { max, required = false }: { max: number; required?: boolean }): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new InputError(`${field} is required and was not sent.`);
    return null;
  }
  if (typeof value !== 'string') {
    throw new InputError(`${field} must be a string. Received ${typeof value}: ${JSON.stringify(value).slice(0, 80)}`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw new InputError(`${field} is required and was sent as whitespace.`);
  if (trimmed.length > max) {
    throw new InputError(`${field} is ${trimmed.length} characters; the maximum is ${max}. Shorten it and send again.`);
  }
  return trimmed || null;
}

// ---------------------------------------------------------------------------
// Slugs — the site's address, so the rules are strict and the errors are long
// ---------------------------------------------------------------------------

// Turns anything a human said into a candidate slug. "Ben's Coffee Cart!" ->
// "bens-coffee-cart". Used both to validate what was sent and to invent one
// from the title when nothing was.
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')  // the accents NFKD just split off
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, LIMITS.slugMax)
    .replace(/-+$/, '');
}

// Pull the name out of whatever an agent actually sent. People paste URLs, and
// since the slug moved into the hostname there are now two URL shapes that
// both mean the same site — plus the plain name, which is what we mostly get.
//
// Anything that is not recognisably a URL is left whole and slugified, so a
// name with a full stop in it ("St. John Hall") becomes "st-john-hall" rather
// than being mistaken for a hostname and truncated to "st".
function slugCandidate(raw: string): string {
  const text = raw.trim();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const bare = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const [hostPart = '', ...pathParts] = bare.split('/');
  const host = hostPart.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const firstPathSegment = pathParts.join('/').split(/[?#]/)[0].split('/')[0];

  // <slug>.garage.co.nz, with or without a scheme or a path after it.
  if (host.endsWith(`.${APEX}`) || host.endsWith('.localhost')) {
    const label = host.replace(/\.(localhost|garage\.co\.nz)$/, '');
    if (label && !label.includes('.')) return label;
  }

  // garage.co.nz/<slug> — the shape every link used before this moved, and
  // the shape an agent working from an old example will still send.
  if (host === APEX || host === `www.${APEX}`) return firstPathSegment;

  // Some other URL entirely. Its first label is the best guess available.
  if (hasScheme) return host.split('.')[0] || firstPathSegment;

  return text;
}

export function normaliseSlug(value: unknown, field = 'slug'): string {
  const raw = str(value, field, { max: 200, required: true })!;
  const slug = slugify(slugCandidate(raw));

  if (slug.length < LIMITS.slugMin) {
    throw new InputError(
      `${field} must be at least ${LIMITS.slugMin} characters of letters, digits or hyphens. ` +
      `Received ${JSON.stringify(raw)}, which reduces to ${JSON.stringify(slug)}.`,
    );
  }
  if (slug.length > 63) {
    // A hostname label cannot exceed 63 octets. LIMITS.slugMax is well under
    // that, so this only fires if someone raises it carelessly.
    throw new InputError(`${field} is ${slug.length} characters; a hostname label cannot exceed 63.`);
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new InputError(
      `${JSON.stringify(slug)} is reserved by garage.co.nz and cannot be claimed. ` +
      `Pick another name — adding a word usually does it, e.g. ${JSON.stringify(`${slug}-nz`)}.`,
    );
  }
  return slug;
}

// ---------------------------------------------------------------------------
// Paths — '/' is the front page, everything else hangs off it
// ---------------------------------------------------------------------------

export function normalisePath(value: unknown, field = 'path'): string {
  const raw = value === undefined || value === null || value === '' ? '/' : value;
  const text = str(raw, field, { max: 300, required: true })!;

  // Accept a full URL, a bare word, or anything in between.
  let work = text.replace(/^https?:\/\/[^/]+/i, '');
  work = work.split(/[?#]/)[0];
  // "about.html" and "about/index.html" both mean "/about".
  work = work.replace(/\/?index\.html?$/i, '/').replace(/\.html?$/i, '');

  const segments = work
    .split('/')
    .map((s) => slugify(s))
    .filter(Boolean);

  if (!segments.length) return '/';

  if (segments.length > LIMITS.pathSegments) {
    throw new InputError(
      `${field} is ${segments.length} levels deep; the maximum is ${LIMITS.pathSegments}. ` +
      `Received ${JSON.stringify(text)}. Flatten it, e.g. ${JSON.stringify(`/${segments.slice(0, LIMITS.pathSegments).join('/')}`)}.`,
    );
  }

  const path = `/${segments.join('/')}`;
  if (path.length > LIMITS.pathMax) {
    throw new InputError(`${field} is ${path.length} characters; the maximum is ${LIMITS.pathMax}. Received ${JSON.stringify(text)}.`);
  }
  return path;
}

// ---------------------------------------------------------------------------
// Edit keys
// ---------------------------------------------------------------------------

// Hashed with the slug mixed in, so two sites that chose the same passphrase
// do not share a hash, and so this table is not a password list.
async function hashKey(slug: string, key: string): Promise<string> {
  const data = new TextEncoder().encode(`garage.co.nz:${slug}:${key}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function checkEditKey(value: unknown): string {
  const key = str(value, 'edit_key', { max: LIMITS.editKeyMax, required: true })!;
  if (key.length < LIMITS.editKeyMin) {
    throw new InputError(
      `edit_key must be at least ${LIMITS.editKeyMin} characters; ${key.length} was sent. ` +
      'It is the only thing protecting the site, so pick a phrase rather than a word.',
    );
  }
  return key;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function toSite(row: any): Site {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    status: row.status,
    built_by: row.built_by ?? null,
    listed: Boolean(row.listed),
    created_at: row.created_at,
    updated_at: row.updated_at,
    url: siteOrigin(row.slug),
  };
}

function toPage(row: any, includeHtml: boolean): Page | Omit<Page, 'html'> {
  const base = {
    path: row.path,
    title: row.title,
    description: row.description ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    url: siteUrl(row.site_slug, row.path),
  };
  return includeHtml ? { ...base, html: row.html } : base;
}

// Never selects edit_key_hash. The only code that reads it is authorise().
const SITE_COLUMNS = 'slug, title, description, status, built_by, listed, created_at, updated_at';

export async function findSite(db: D1Database, slug: unknown): Promise<Site | null> {
  const clean = normaliseSlug(slug);
  const row = await db.prepare(`SELECT ${SITE_COLUMNS} FROM sites WHERE slug = ?`).bind(clean).first();
  return row ? toSite(row) : null;
}

export async function getSite(db: D1Database, args: Record<string, unknown>) {
  const slug = normaliseSlug(args.slug);
  const site = await findSite(db, slug);
  if (!site) return null;

  const { results } = await db
    .prepare('SELECT site_slug, path, title, description, created_at, updated_at FROM pages WHERE site_slug = ? ORDER BY path')
    .bind(slug)
    .all();

  return { site, pages: (results ?? []).map((r) => toPage(r, false)) };
}

export async function getPage(db: D1Database, args: Record<string, unknown>) {
  const slug = normaliseSlug(args.slug);
  const path = normalisePath(args.path);
  const row = await db
    .prepare('SELECT site_slug, path, title, description, html, created_at, updated_at FROM pages WHERE site_slug = ? AND path = ?')
    .bind(slug, path)
    .first();
  return row ? (toPage(row, true) as Page) : null;
}

export async function listSites(db: D1Database, args: Record<string, unknown> = {}) {
  const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100);
  // listed_only is what the gallery uses, so that one site can be pulled out
  // of it without being taken offline.
  const listedOnly = args.listed_only === true;
  const { results } = await db
    .prepare(
      `SELECT s.${SITE_COLUMNS.split(', ').join(', s.')}, COUNT(p.id) AS page_count
       FROM sites s LEFT JOIN pages p ON p.site_slug = s.slug
       WHERE s.status = 'live'${listedOnly ? ' AND s.listed = 1' : ''}
       GROUP BY s.slug ORDER BY s.updated_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all();
  return (results ?? []).map((r: any) => ({ ...toSite(r), page_count: Number(r.page_count) }));
}

// Totals for the homepage. Counting is anonymous — it says how much has been
// built here without naming anybody's unreleased redesign.
export async function platformStats(db: D1Database) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM sites WHERE status = 'live') AS sites,
              (SELECT COUNT(*) FROM pages) AS pages,
              (SELECT COUNT(*) FROM assets) AS assets,
              (SELECT COALESCE(SUM(bytes), 0) FROM assets) AS bytes`,
    )
    .first<any>();
  return {
    sites: Number(row?.sites ?? 0),
    pages: Number(row?.pages ?? 0),
    assets: Number(row?.assets ?? 0),
    bytes: Number(row?.bytes ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function authorise(db: D1Database, slugInput: unknown, keyInput: unknown) {
  const slug = normaliseSlug(slugInput);
  const key = str(keyInput, 'edit_key', { max: LIMITS.editKeyMax, required: true })!;

  const row = await db.prepare(`SELECT ${SITE_COLUMNS}, edit_key_hash FROM sites WHERE slug = ?`).bind(slug).first<any>();
  if (!row) {
    throw new InputError(
      `No site at ${slug}.garage.co.nz. The name is free — call create_site to claim it. ` +
      'Check the spelling first in case the site is real and the slug is not what you thought.',
    );
  }
  if (!constantTimeEqual(await hashKey(slug, key), row.edit_key_hash)) {
    throw new InputError(
      `That edit_key does not match ${slug}.garage.co.nz. Keys are stored hashed, so there is no ` +
      'lookup and no reset — if your user has genuinely lost it, tell them plainly that the site ' +
      'cannot be edited again and offer to build a new one under a different name.',
    );
  }
  return toSite(row);
}

export async function createSite(db: D1Database, args: Record<string, unknown>) {
  const title = str(args.title, 'title', { max: LIMITS.titleMax, required: true })!;
  // No slug sent is the common case from a chat: take it from the title.
  const slug = args.slug === undefined || args.slug === null || args.slug === ''
    ? normaliseSlug(slugify(title) || 'site')
    : normaliseSlug(args.slug);

  const description = str(args.description, 'description', { max: LIMITS.descriptionMax });
  const built_by = str(args.built_by, 'built_by', { max: 80 });
  const contact_email = str(args.contact_email, 'contact_email', { max: 200 });
  if (contact_email && !/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(contact_email)) {
    throw new InputError(`contact_email does not look like an email address: ${JSON.stringify(contact_email)}.`);
  }

  // A key the user chose is one they can repeat to a different agent next
  // week, which is the entire point. One we invented is better than nothing.
  const listed = args.listed === false ? 0 : 1;
  const chosen = args.edit_key === undefined || args.edit_key === null || args.edit_key === '';
  const edit_key = chosen ? nanoid(24) : checkEditKey(args.edit_key);

  const taken = await db.prepare('SELECT slug FROM sites WHERE slug = ?').bind(slug).first();
  if (taken) {
    const suggestions = [`${slug}-nz`, `${slug}-co`, `the-${slug}`].filter((s) => s.length <= LIMITS.slugMax);
    throw new InputError(
      `${slug}.garage.co.nz is already taken. Names are first come, first served and are never ` +
      `reassigned. Ask your user to pick another, or offer one of these: ${suggestions.join(', ')}. ` +
      'If your user believes this is their own site, they need the edit_key, not a new one.',
    );
  }

  const stamp = now();
  await db
    .prepare(
      `INSERT INTO sites (slug, title, description, edit_key_hash, status, built_by, contact_email, listed, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)`,
    )
    .bind(slug, title, description, await hashKey(slug, edit_key), built_by, contact_email, listed, stamp, stamp)
    .run();

  return { site: toSite({ slug, title, description, status: 'live', built_by, listed, created_at: stamp, updated_at: stamp }), edit_key, generated: chosen };
}

// The authorisation gate is shared with publish.ts, which owns bulk writes,
// drafts and version restore.
export { authorise };

export interface PageInput {
  path: string;
  title: string;
  description: string | null;
  html: string;
}

// Validation for one page, split out because set_page validates one and
// set_pages validates twenty before writing any of them.
export function validatePageInput(args: Record<string, unknown>, label = ''): PageInput {
  const where = label ? ` (${label})` : '';
  const path = normalisePath(args.path);
  const title = str(args.title, `title${where}`, { max: LIMITS.titleMax, required: true })!;
  const description = str(args.description, `description${where}`, { max: LIMITS.descriptionMax });

  if (typeof args.html !== 'string' || !args.html.trim()) {
    throw new InputError(
      `html is required and must be a non-empty string${where}. Send the page markup itself — a ` +
      'fragment like "<h1>Hello</h1><p>...</p>" is wrapped in a document shell for you, and a full ' +
      '"<!doctype html>" document is served exactly as sent.',
    );
  }
  if (args.html.length > LIMITS.htmlMax) {
    throw new InputError(
      `html is ${args.html.length} characters${where}; the maximum is ${LIMITS.htmlMax}. Split the ` +
      'content across several pages, or upload large images with upload_asset and reference them by ' +
      'URL instead of inlining them as data: URIs.',
    );
  }
  return { path, title, description, html: args.html };
}

// Keep what the page was, before replacing it. Called on every overwrite, which
// is what makes restore_version possible and what makes set_page safe to call
// as often as an agent likes.
export async function snapshotVersion(db: D1Database, slug: string, row: any) {
  const { next } = (await db
    .prepare('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM page_versions WHERE site_slug = ? AND path = ?')
    .bind(slug, row.path)
    .first<any>()) ?? { next: 1 };

  await db
    .prepare(
      `INSERT INTO page_versions (id, site_slug, path, version, title, description, html, saved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(nanoid(12), slug, row.path, Number(next), row.title, row.description ?? null, row.html, now())
    .run();

  return Number(next);
}

// Writes one page's live content, versioning whatever was there. Assumes the
// caller has already authorised and validated.
export async function writeLivePage(db: D1Database, slug: string, input: PageInput) {
  const existing = await db
    .prepare('SELECT id, path, title, description, html FROM pages WHERE site_slug = ? AND path = ?')
    .bind(slug, input.path)
    .first<any>();

  if (!existing) {
    const { count } = (await db.prepare('SELECT COUNT(*) AS count FROM pages WHERE site_slug = ?').bind(slug).first<any>()) ?? { count: 0 };
    if (Number(count) >= LIMITS.pagesPerSite) {
      throw new InputError(`${slug}.garage.co.nz already has ${count} pages and the limit is ${LIMITS.pagesPerSite}. Replace a page instead of adding one, or delete one first.`);
    }
  }

  const stamp = now();
  let version: number | null = null;

  if (existing) {
    version = await snapshotVersion(db, slug, existing);
    await db
      .prepare('UPDATE pages SET title = ?, description = ?, html = ?, updated_at = ?, draft_html = NULL, draft_title = NULL, draft_description = NULL, draft_updated_at = NULL WHERE id = ?')
      .bind(input.title, input.description, input.html, stamp, existing.id)
      .run();
  } else {
    await db
      .prepare('INSERT INTO pages (id, site_slug, path, title, description, html, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nanoid(12), slug, input.path, input.title, input.description, input.html, stamp, stamp)
      .run();
  }

  return { created: !existing, stamp, replaced_version: version };
}

export async function setPage(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);
  const input = validatePageInput(args);
  const { created, stamp, replaced_version } = await writeLivePage(db, site.slug, input);

  await db.prepare('UPDATE sites SET updated_at = ? WHERE slug = ?').bind(stamp, site.slug).run();

  const url = siteUrl(site.slug, input.path);
  return {
    page: { path: input.path, title: input.title, description: input.description, url, created_at: created ? stamp : undefined, updated_at: stamp },
    created,
    live: site.status === 'live',
    url,
    // Non-null means the previous content is recoverable with restore_version.
    replaced_version,
  };
}

export async function deletePage(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);
  const path = normalisePath(args.path);
  const result = await db.prepare('DELETE FROM pages WHERE site_slug = ? AND path = ?').bind(site.slug, path).run();
  const deleted = (result.meta?.changes ?? 0) > 0;
  if (!deleted) throw new InputError(`${site.slug}.garage.co.nz has no page at ${path}. Call get_site to see which paths exist.`);
  await db.prepare('UPDATE sites SET updated_at = ? WHERE slug = ?').bind(now(), site.slug).run();
  return { deleted: true, slug: site.slug, path };
}

export async function updateSite(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);

  const sets: string[] = [];
  const binds: unknown[] = [];

  if (args.title !== undefined) {
    sets.push('title = ?');
    binds.push(str(args.title, 'title', { max: LIMITS.titleMax, required: true }));
  }
  if (args.description !== undefined) {
    sets.push('description = ?');
    binds.push(str(args.description, 'description', { max: LIMITS.descriptionMax }));
  }
  if (args.contact_email !== undefined) {
    sets.push('contact_email = ?');
    binds.push(str(args.contact_email, 'contact_email', { max: 200 }));
  }
  if (args.status !== undefined) {
    const status = String(args.status).trim().toLowerCase();
    if (!SITE_STATUSES.includes(status as SiteStatus)) {
      throw new InputError(`status must be one of: ${SITE_STATUSES.join(', ')}. Received ${JSON.stringify(args.status)}. "offline" hides the site and keeps the name and the pages.`);
    }
    sets.push('status = ?');
    binds.push(status);
  }
  if (args.listed !== undefined) {
    if (typeof args.listed !== 'boolean') {
      throw new InputError(`listed must be true or false. Received ${JSON.stringify(args.listed)}.`);
    }
    sets.push('listed = ?');
    binds.push(args.listed ? 1 : 0);
  }
  if (args.new_edit_key !== undefined) {
    sets.push('edit_key_hash = ?');
    binds.push(await hashKey(site.slug, checkEditKey(args.new_edit_key)));
  }

  if (!sets.length) {
    throw new InputError('Nothing to update. Send at least one of: title, description, status, listed, contact_email, new_edit_key.');
  }

  const stamp = now();
  sets.push('updated_at = ?');
  binds.push(stamp, site.slug);
  await db.prepare(`UPDATE sites SET ${sets.join(', ')} WHERE slug = ?`).bind(...binds).run();

  return { site: (await findSite(db, site.slug))!, updated: true };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

const isFullDocument = (html: string) => /^\s*(<!doctype\s+html|<html[\s>])/i.test(html) || /<html[\s>]/i.test(html.slice(0, 2000));

// A page written with no CSS at all should still look like somebody meant it.
// Every selector is wrapped in :where(), which has zero specificity, so the
// instant an author writes any rule of their own theirs wins. This is a floor,
// not a theme.
//
// The two rules here that are not about taste are the ones that stop a page
// scrolling sideways on a phone: images capped at the column width, and long
// unbroken strings — a pasted URL, an email address — allowed to break. Most
// of these pages are opened on a phone, from a link somebody was sent.
//
// A very wide table can still push the body out. Giving it its own scroller
// needs display:block, which costs an ordinary table its full-width fill, and
// ordinary tables are the common case by a distance. An agent that builds
// something genuinely table-heavy writes its own CSS anyway.
const BASELINE = `:where(html){-webkit-text-size-adjust:100%}
:where(body){margin:0 auto;padding:3rem 1.25rem 5rem;max-width:42rem;font:16px/1.65 ui-sans-serif,-apple-system,system-ui,sans-serif;color:#15171a;background:#fff;overflow-wrap:break-word}
:where(h1,h2,h3){line-height:1.2;margin:2rem 0 .5rem}
:where(h1){font-size:2rem;margin-top:0}
:where(p,ul,ol,pre,blockquote,table){margin:0 0 1rem}
:where(a){color:#1f6f3f}
:where(img,video){max-width:100%;height:auto}
:where(pre){overflow-x:auto;background:#f2f2ef;padding:1rem;border-radius:6px}
:where(blockquote){border-left:3px solid #ddd;margin-left:0;padding-left:1rem;color:#555}
:where(table){border-collapse:collapse;width:100%}
:where(th,td){text-align:left;padding:.5rem .75rem .5rem 0;border-bottom:1px solid #e5e5e0}
@media(prefers-color-scheme:dark){:where(body){color:#e8e8e3;background:#15171a}:where(a){color:#7fc99a}:where(pre){background:#1f2225}:where(th,td){border-bottom-color:#2b2e31}}`;

// A fragment becomes a document. A document is left alone — if an agent went to
// the trouble of writing <head>, it had a reason.
export function renderPage(site: Site, page: Page): string {
  if (isFullDocument(page.html)) return page.html;

  const description = page.description ?? site.description ?? '';
  const canonical = siteUrl(site.slug, page.path);
  const heading = page.path === '/' ? site.title : `${page.title} — ${site.title}`;

  return `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(heading)}</title>
${description ? `<meta name="description" content="${escapeHtml(description)}">\n` : ''}<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:title" content="${escapeHtml(page.title)}">
${description ? `<meta property="og:description" content="${escapeHtml(description)}">\n` : ''}<meta name="generator" content="garage.co.nz">
<style>${BASELINE}</style>
</head>
<body>
${page.html}
</body>
</html>`;
}

// What a site with pages but no front page looks like. Rather than 404 at the
// root, show the agent and the visitor what is actually there.
export function renderSiteIndex(site: Site, pages: { path: string; title: string }[]): string {
  // Relative hrefs, because this page is served from the site's own hostname —
  // the slug is in the Host header, not the path.
  const links = pages
    .map((p) => `<li><a href="${escapeHtml(p.path)}">${escapeHtml(p.title)}</a> <code>${escapeHtml(p.path)}</code></li>`)
    .join('\n');

  return `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(site.title)}</title>
<meta name="description" content="${escapeHtml(site.description ?? `${site.title} on garage.co.nz. This site has no front page yet — set one with set_page at path "/" via the MCP server at ${ORIGIN}/api/mcp.`)}">
<meta name="generator" content="garage.co.nz">
<style>${BASELINE}
:where(code){font-family:ui-monospace,Menlo,monospace;font-size:.85em;opacity:.6}
:where(li){margin-bottom:.4rem}</style>
</head>
<body>
<h1>${escapeHtml(site.title)}</h1>
${site.description ? `<p>${escapeHtml(site.description)}</p>` : ''}
${pages.length ? `<ul>\n${links}\n</ul>` : '<p>No pages yet.</p>'}
<p><small>No front page is set. Whoever holds the edit key can add one with
<code>set_page</code> at path <code>/</code> — the MCP server is at
<a href="${ORIGIN}/api/mcp">${ORIGIN}/api/mcp</a>.</small></p>
</body>
</html>`;
}

// The 404 is a sales pitch, because a free address is the one thing we have to
// offer somebody who arrived at an empty one.
export function renderNotFound(slug: string | null, path: string): string {
  const free = slug && !RESERVED_SLUGS.has(slug);
  const headline = free ? `${escapeHtml(slug!)}.${APEX} is free` : 'Nothing here';
  const instruction = free
    ? `No site at ${slug}.${APEX} yet. This address is unclaimed. To build a site here, point an agent at the MCP server at ${ORIGIN}/api/mcp and ask it to call create_site with slug "${slug}" — no account, no API key, no DNS, no hosting setup.`
    : `No page at ${path} on this site. Sites on ${APEX} are built by agents over MCP at ${ORIGIN}/api/mcp.`;

  return `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${headline}</title>
<meta name="description" content="${escapeHtml(instruction)}">
<style>${BASELINE}</style>
</head>
<body>
<h1>${headline}</h1>
<p>${escapeHtml(instruction)}</p>
<p><a href="/">What garage.co.nz is</a></p>
</body>
</html>`;
}
