// GET    /api/sites/{slug}/pages          — list the paths
// GET    /api/sites/{slug}/pages?path=/   — one page, HTML included
// POST   /api/sites/{slug}/pages          — write or replace a page
// DELETE /api/sites/{slug}/pages?path=/x  — remove one
//
// One file, four verbs, because "the pages of a site" is one resource and
// splitting it across routes would mean an agent guessing which URL it wants.

import type { APIRoute } from 'astro';
import { deletePage, getPage, getSite, setPage } from '../../../../lib/sites';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ locals, params, url }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const asked = url.searchParams.get('path');
    if (asked !== null) {
      const page = await getPage(db, { slug: params.slug, path: asked });
      if (!page) return fail(`No page at ${asked} on ${params.slug}.garage.co.nz.`, 404, `GET /api/sites/${params.slug}/pages lists the paths that do exist.`);
      return json(page);
    }

    const found = await getSite(db, { slug: params.slug });
    if (!found) return fail(`No site at ${params.slug}.garage.co.nz.`, 404, 'POST /api/sites to claim the name.');
    return json({ site: found.site, count: found.pages.length, pages: found.pages });
  });

export const POST: APIRoute = ({ locals, params, request }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const out = await setPage(db, { ...body, slug: params.slug });
    return json(out, out.created ? 201 : 200, { Location: out.url });
  });

export const DELETE: APIRoute = ({ locals, params, request, url }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    // The key can come from the query string or a body, because a DELETE with
    // a body is awkward in several HTTP clients an agent might be holding.
    const body = request.headers.get('content-type') ? await readJsonBody(request).catch(() => ({})) : {};
    return json(
      await deletePage(db, {
        slug: params.slug,
        path: url.searchParams.get('path') ?? (body as any).path,
        edit_key: url.searchParams.get('edit_key') ?? (body as any).edit_key,
      }),
    );
  });
