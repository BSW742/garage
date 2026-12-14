// Serving a tenant site.
//
// This used to hang off a path segment. It now hangs off the Host header, so
// the entry point is middleware rather than a route: on <slug>.garage.co.nz
// every path belongs to the site, including the ones garage uses for itself on
// the apex. raglan.garage.co.nz/api/mcp is a page on Raglan's website if they
// made one, and a 404 if they did not.

import {
  type Site, ORIGIN, findSite, getPage, normalisePath, renderNotFound, renderPage,
  renderSiteIndex, siteOrigin, siteUrl,
} from './sites';
import { serveAsset } from './assets';
import { resolvePreview } from './publish';
import { WIDGET_JS, getCampaign, publicConfig, spin } from './spin';

// Pages are edited in conversation, so a visitor refreshing after "make the
// heading bigger" must see the new heading. no-cache still lets the ETag save
// the bytes on an unchanged page; it just forbids answering without asking.
const LIVE = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

function html(body: string, status: number, extra: Record<string, string> = {}) {
  return new Response(body, { status, headers: { ...LIVE, ...extra } });
}

export function notFound(slug: string | null, pathname: string) {
  return html(renderNotFound(slug, pathname), 404);
}

export async function serveSite(
  db: D1Database,
  media: R2Bucket | undefined,
  slug: string,
  pathname: string,
  request: Request,
): Promise<Response> {
  // Uploaded assets are served from the site's own hostname so that a page can
  // reference them with a relative path and they share the site's origin.
  // Checked before anything else because it is the hottest path on a rebuilt
  // site — every image on every page.
  const asset = pathname.match(/^\/_assets\/([A-Za-z0-9._-]{1,120})$/);
  if (asset) {
    if (!media) return notFound(slug, pathname);
    const found = await serveAsset(db, media, slug, asset[1]);
    return found ?? notFound(slug, pathname);
  }

  // A preview link renders draft content. The token is in the path rather than
  // a header because the whole point is that it survives being pasted into a
  // message and opened on somebody else's phone.
  const preview = pathname.match(/^\/_preview\/([A-Za-z0-9_-]{16,64})(\/.*)?$/);
  if (preview) {
    return servePreview(db, media, slug, preview[1], preview[2] || '/', request);
  }

  // Spin to Win. Served from the site's own hostname so the widget is
  // same-origin with the page that loads it — no CORS, no third-party
  // request, and the draw endpoint cannot be called from anywhere else.
  if (pathname.startsWith('/_spin/')) return serveSpin(db, slug, pathname, request);

  let site: Site | null;
  try {
    site = await findSite(db, slug);
  } catch {
    // normaliseSlug throws on reserved and malformed names. From here that is
    // not an error worth explaining — it is simply a 404.
    return notFound(null, pathname);
  }

  // Offline is indistinguishable from absent on purpose: "take it down for
  // now" should not leave a page announcing that the site is hidden.
  if (!site || site.status !== 'live') return notFound(slug, pathname);

  // Two paths belong to garage on every site's hostname. They are checked
  // against the raw path, before normalisation, because normalisePath
  // slugifies a dot — "/robots.txt" becomes "/robots-txt" — which also means a
  // site cannot publish a page at either of these and there is no collision to
  // resolve.
  const reserved = pathname.toLowerCase().replace(/\/+$/, '');
  if (reserved === '/robots.txt') return siteRobots(slug);
  if (reserved === '/sitemap.xml') return siteSitemap(db, slug);

  // url.pathname arrives percent-encoded. Astro used to decode this for us
  // when the slug was a route parameter; reading the URL directly means we do
  // it ourselves, and skipping it would turn "/About%20Us" into "about-20us"
  // and lose the page. A malformed escape is not worth a 500.
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Leave it encoded and let normalisePath make what it can of it.
  }

  let path: string;
  try {
    path = normalisePath(decoded);
  } catch {
    return notFound(slug, pathname);
  }

  const page = await getPage(db, { slug, path });

  if (!page) {
    // A site with pages but nothing at "/" gets an index of what it does have,
    // rather than a 404 that makes a real site look broken.
    if (path === '/') {
      const { results } = await db
        .prepare('SELECT path, title FROM pages WHERE site_slug = ? ORDER BY path')
        .bind(slug)
        .all<{ path: string; title: string }>();
      return html(renderSiteIndex(site, results ?? []), (results ?? []).length ? 200 : 404);
    }

    return notFound(slug, pathname);
  }

  const etag = `W/"${slug}${path}-${Date.parse(page.updated_at)}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ...LIVE, ETag: etag } });
  }

  return html(renderPage(site, page), 200, { ETag: etag });
}

// Each site is its own hostname, so each site needs its own robots.txt and
// sitemap: a sitemap may only list URLs on the host that serves it, so the
// apex cannot speak for any of them. Everything is allowed — these are
// published websites — and the useful part is the pointer to the sitemap.
function siteRobots(slug: string) {
  return new Response(
    `User-agent: *\nAllow: /\n\nSitemap: ${siteOrigin(slug)}/sitemap.xml\n\n` +
    `# Built on ${ORIGIN} — websites that agents build in conversation.\n`,
    {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}

async function siteSitemap(db: D1Database, slug: string) {
  const { results } = await db
    .prepare('SELECT path, updated_at FROM pages WHERE site_slug = ? ORDER BY path')
    .bind(slug)
    .all<{ path: string; updated_at: string }>();

  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    (results ?? [])
      .map((r) => `  <url><loc>${siteUrl(slug, r.path)}</loc><lastmod>${String(r.updated_at).slice(0, 10)}</lastmod></url>`)
      .join('\n') +
    `\n</urlset>\n`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

// Rendering a draft. Identical to the live path except that it reads the draft
// columns, falls back to the live ones for pages with nothing pending, and is
// never cached or indexed.
async function servePreview(
  db: D1Database,
  media: R2Bucket | undefined,
  slug: string,
  token: string,
  rest: string,
  request: Request,
): Promise<Response> {
  const site = await resolvePreview(db, slug, token);
  if (!site) {
    return new Response(
      renderNotFound(null, rest),
      { status: 404, headers: { ...LIVE, 'X-Robots-Tag': 'noindex' } },
    );
  }

  // Assets resolve inside a preview too, otherwise every image is broken in
  // exactly the view that exists to check the images.
  const asset = rest.match(/^\/_assets\/([A-Za-z0-9._-]{1,120})$/);
  if (asset && media) {
    const found = await serveAsset(db, media, slug, asset[1]);
    if (found) return found;
  }

  let path: string;
  try {
    path = normalisePath(decodeURIComponent(rest));
  } catch {
    path = '/';
  }

  const row = await db
    .prepare(
      `SELECT path, title, description, html, draft_title, draft_description, draft_html, updated_at, draft_updated_at
       FROM pages WHERE site_slug = ? AND path = ?`,
    )
    .bind(slug, path)
    .first<any>();

  if (!row) {
    const { results } = await db
      .prepare('SELECT path, COALESCE(draft_title, title) AS title FROM pages WHERE site_slug = ? ORDER BY path')
      .bind(slug)
      .all<{ path: string; title: string }>();
    return new Response(renderSiteIndex(site, results ?? []), {
      status: (results ?? []).length ? 200 : 404,
      headers: { ...LIVE, 'X-Robots-Tag': 'noindex' },
    });
  }

  const draft = row.draft_html !== null && row.draft_html !== undefined;
  const page = {
    path: row.path,
    title: draft ? row.draft_title : row.title,
    description: (draft ? row.draft_description : row.description) ?? null,
    html: draft ? row.draft_html : row.html,
    created_at: row.updated_at,
    updated_at: (draft ? row.draft_updated_at : row.updated_at) ?? row.updated_at,
    url: siteUrl(slug, row.path),
  };

  // A page staged but never published has empty live html; show the draft.
  if (!page.html) {
    return new Response(renderSiteIndex(site, []), { status: 404, headers: { ...LIVE, 'X-Robots-Tag': 'noindex' } });
  }

  // Links inside the page are written for the live site, so a preview has to
  // rewrite same-site hrefs to stay inside the preview prefix. Only root
  // relative ones: anything absolute is either external or already correct.
  const prefix = `/_preview/${token}`;
  const body = renderPage(site, page).replace(
    /\s(href|src)=("|')\/(?!\/|_preview\/)/g,
    ` $1=$2${prefix}/`,
  );

  return new Response(body, {
    status: 200,
    headers: {
      ...LIVE,
      // A draft must never end up in an index or a cache.
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store',
    },
  });
}

// The three endpoints the prize wheel needs. All on the site's own hostname,
// so the widget is same-origin with the page and the draw cannot be called
// from somebody else's site.
async function serveSpin(db: D1Database, slug: string, pathname: string, request: Request): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });

  if (pathname === '/_spin/widget.js') {
    // The widget is garage's code, not the agent's, so it is served rather
    // than uploaded — rule 14 keeps .js out of the asset store, and this is
    // the reason that rule can stay absolute.
    return new Response(WIDGET_JS, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (pathname === '/_spin/config') {
    const campaign = await getCampaign(db, slug);
    if (!campaign) return json({ error: 'No promotion here.' }, 404);
    return json(publicConfig(campaign));
  }

  if (pathname === '/_spin/enter') {
    if (request.method !== 'POST') return json({ error: 'POST only.' }, 405);

    // Same-origin only. The draw writes a row and claims stock, so a form on
    // a stranger's page must not be able to reach it.
    const origin = request.headers.get('origin');
    if (origin && origin !== siteOrigin(slug)) return json({ error: 'Wrong origin.' }, 403);

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: 'Send JSON.' }, 400);
    }

    const result = await spin(db, slug, body);
    return json(result, result.status);
  }

  return notFound(slug, pathname);
}
