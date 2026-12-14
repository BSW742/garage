// Publishing a whole website rather than a page at a time.
//
// set_page was built for a conversation: one page, written, looked at,
// rewritten. Rebuilding an existing site is a different shape of work — five
// pages that only make sense together, assembled over several turns, and
// nobody wants the half-finished version to be the live one while that
// happens. Hence drafts, a preview link, and a bulk write that either takes
// all the pages or none of them.

import { nanoid } from 'nanoid';
import {
  type Site, InputError, LIMITS, authorise, normalisePath, siteUrl, snapshotVersion,
  validatePageInput, writeLivePage,
} from './sites';

export const PUBLISH_LIMITS = {
  maxPagesPerCall: 20,
  previewHours: 48,
};

const now = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Bulk publish
// ---------------------------------------------------------------------------

export async function setPages(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);

  const list = args.pages;
  if (!Array.isArray(list) || !list.length) {
    throw new InputError(
      'pages is required and must be a non-empty array of {path, title, html, description}. ' +
      'For a single page, set_page is the simpler call.',
    );
  }
  if (list.length > PUBLISH_LIMITS.maxPagesPerCall) {
    throw new InputError(
      `pages has ${list.length} entries; the maximum per call is ${PUBLISH_LIMITS.maxPagesPerCall}. ` +
      'Send them in batches — each call is still all-or-nothing.',
    );
  }

  // Validate every page before writing any of them. A rebuild that fails on
  // page four having already published pages one to three is worse than a
  // rebuild that fails cleanly.
  const inputs = list.map((p, i) => {
    if (!p || typeof p !== 'object') {
      throw new InputError(`pages[${i}] must be an object with path, title and html.`);
    }
    return validatePageInput(p as Record<string, unknown>, `pages[${i}]`);
  });

  const seen = new Set<string>();
  for (const input of inputs) {
    if (seen.has(input.path)) {
      throw new InputError(
        `pages contains ${input.path} twice. Paths are tidied before comparison, so "/About Us" and ` +
        '"/about-us" are the same page. Send one entry per path.',
      );
    }
    seen.add(input.path);
  }

  const publish = args.publish === undefined ? true : args.publish === true;
  const stamp = now();

  if (publish) {
    const written = [];
    for (const input of inputs) {
      const { created, replaced_version } = await writeLivePage(db, site.slug, input);
      written.push({ path: input.path, title: input.title, url: siteUrl(site.slug, input.path), created, replaced_version });
    }
    await db.prepare('UPDATE sites SET updated_at = ? WHERE slug = ?').bind(stamp, site.slug).run();

    return {
      published: true,
      count: written.length,
      pages: written,
      live: site.status === 'live',
      url: siteUrl(site.slug, '/'),
    };
  }

  // Draft mode: the live site does not change at all.
  for (const input of inputs) {
    const existing = await db.prepare('SELECT id FROM pages WHERE site_slug = ? AND path = ?').bind(site.slug, input.path).first<any>();
    if (existing) {
      await db
        .prepare('UPDATE pages SET draft_title = ?, draft_description = ?, draft_html = ?, draft_updated_at = ? WHERE id = ?')
        .bind(input.title, input.description, input.html, stamp, existing.id)
        .run();
    } else {
      // A page that exists only as a draft: live columns hold the same content
      // but the row is not reachable until it is published, because a site
      // only serves a path once it has been published at least once.
      await db
        .prepare(
          `INSERT INTO pages (id, site_slug, path, title, description, html, created_at, updated_at,
                              draft_title, draft_description, draft_html, draft_updated_at)
           VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)`,
        )
        .bind(nanoid(12), site.slug, input.path, input.title, input.description, stamp, stamp,
              input.title, input.description, input.html, stamp)
        .run();
    }
  }

  return {
    published: false,
    count: inputs.length,
    pages: inputs.map((i) => ({ path: i.path, title: i.title })),
    next: 'Nothing is live yet. Call preview_site for a link to look at, then set_pages again with publish true — or publish_drafts — when it is right.',
  };
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export async function previewSite(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);

  const { drafts } = (await db
    .prepare('SELECT COUNT(*) AS drafts FROM pages WHERE site_slug = ? AND draft_html IS NOT NULL')
    .bind(site.slug)
    .first<any>()) ?? { drafts: 0 };

  // A fresh token each time, so a link shared last week stops working.
  const token = nanoid(32);
  const expires = new Date(Date.now() + PUBLISH_LIMITS.previewHours * 3600_000).toISOString();

  await db
    .prepare('UPDATE sites SET preview_token = ?, preview_expires_at = ?, updated_at = ? WHERE slug = ?')
    .bind(token, expires, now(), site.slug)
    .run();

  const url = `${siteUrl(site.slug, '/')}/_preview/${token}/`.replace(/([^:])\/\//g, '$1/');

  return {
    preview_url: url,
    expires_at: expires,
    draft_pages: Number(drafts),
    // Said plainly because an agent will otherwise promise a private link.
    note:
      'Anyone with this link can see the draft — it is unguessable, not authenticated. It is not the ' +
      'edit_key and is safe to paste into a chat or an email. It stops working in ' +
      `${PUBLISH_LIMITS.previewHours} hours, or as soon as preview_site is called again.`,
    ...(Number(drafts) === 0
      ? { warning: 'There are no draft pages, so the preview shows exactly what is already live. Call set_pages with publish false to stage changes first.' }
      : {}),
  };
}

export async function resolvePreview(db: D1Database, slug: string, token: string): Promise<Site | null> {
  const row = await db
    .prepare('SELECT slug, title, description, status, built_by, created_at, updated_at, preview_token, preview_expires_at FROM sites WHERE slug = ?')
    .bind(slug)
    .first<any>();

  if (!row || !row.preview_token || row.preview_token !== token) return null;
  if (!row.preview_expires_at || Date.parse(row.preview_expires_at) < Date.now()) return null;

  return {
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    status: row.status,
    built_by: row.built_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    url: siteUrl(row.slug, '/'),
  };
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export async function listVersions(db: D1Database, slug: string, path: string) {
  const { results } = await db
    .prepare('SELECT version, title, saved_at, LENGTH(html) AS size FROM page_versions WHERE site_slug = ? AND path = ? ORDER BY version DESC')
    .bind(slug, path)
    .all();
  return (results ?? []).map((r: any) => ({
    version: Number(r.version),
    title: r.title,
    saved_at: r.saved_at,
    size: Number(r.size),
  }));
}

export async function restoreVersion(db: D1Database, args: Record<string, unknown>) {
  const site = await authorise(db, args.slug, args.edit_key);
  const path = normalisePath(args.path);

  const versions = await listVersions(db, site.slug, path);
  if (!versions.length) {
    throw new InputError(
      `No earlier versions of ${path} on ${site.slug}.garage.co.nz. A version is kept every time a ` +
      'page is overwritten, so a page written once has none to go back to.',
    );
  }

  // No version given means "undo the last change", which is what somebody
  // saying "put it back" almost always means.
  const wanted = args.version === undefined || args.version === null
    ? versions[0].version
    : Number(args.version);

  if (!Number.isInteger(wanted)) {
    throw new InputError(`version must be a whole number. Received ${JSON.stringify(args.version)}.`);
  }

  const row = await db
    .prepare('SELECT title, description, html FROM page_versions WHERE site_slug = ? AND path = ? AND version = ?')
    .bind(site.slug, path, wanted)
    .first<any>();

  if (!row) {
    throw new InputError(
      `${path} has no version ${wanted}. Available: ${versions.map((v) => v.version).join(', ')}. ` +
      'The highest number is the most recent.',
    );
  }

  // Restoring is itself a change, so the current content is versioned too —
  // otherwise restoring the wrong version would destroy the right one.
  const { created } = await writeLivePage(db, site.slug, {
    path,
    title: row.title,
    description: row.description ?? null,
    html: row.html,
  });

  await db.prepare('UPDATE sites SET updated_at = ? WHERE slug = ?').bind(now(), site.slug).run();

  return {
    restored: true,
    path,
    version: wanted,
    url: siteUrl(site.slug, path),
    created,
    available_versions: await listVersions(db, site.slug, path),
    note: 'What was live before this restore is itself now the newest version, so this is reversible.',
  };
}
