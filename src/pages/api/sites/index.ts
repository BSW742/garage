// POST /api/sites   — claim a name
// GET  /api/sites   — the sites most recently worked on
//
// The same capabilities as create_site over MCP, for an agent that can fetch a
// URL and nothing more. Field names are identical on purpose: whatever an
// agent learned from /llms.txt works here without translation.

import type { APIRoute } from 'astro';
import { createSite, listSites } from '../../../lib/sites';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ locals, url }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);
    // Listed-only, like the gallery. "Every live site" is not a public
    // directory we should be publishing — several sites here are a redesign
    // somebody has not shown their client yet, and a site's own URL is how it
    // is meant to be found.
    const sites = await listSites(db, { limit: url.searchParams.get('limit'), listed_only: true });
    return json({ count: sites.length, sites });
  });

export const POST: APIRoute = ({ locals, request }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const { site, edit_key, generated } = await createSite(db, body);
    return json(
      {
        site,
        url: site.url,
        edit_key,
        edit_key_warning:
          'Shown once and never again. It is stored only as a hash, so there is no reset and no ' +
          'recovery — save it now.' + (generated ? ' This one was generated because none was sent.' : ''),
        next: `POST /api/sites/${site.slug}/pages with {"edit_key":"...","path":"/","title":"...","html":"..."} to put something on it.`,
      },
      201,
      { Location: `/api/sites/${site.slug}` },
    );
  });
