// GET   /api/sites/{slug} — the site and the paths on it
// PATCH /api/sites/{slug} — change title, description, status or the edit_key

import type { APIRoute } from 'astro';
import { getSite, updateSite } from '../../../lib/sites';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ locals, params }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const found = await getSite(db, { slug: params.slug });
    if (!found) {
      return fail(
        `No site at ${params.slug}.garage.co.nz.`,
        404,
        'Which means the name is free. POST /api/sites with a title and this slug to claim it.',
      );
    }
    return json(found);
  });

export const PATCH: APIRoute = ({ locals, params, request }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const out = await updateSite(db, { ...body, slug: params.slug });
    return json({
      ...out,
      ...(body.new_edit_key
        ? { edit_key: String(body.new_edit_key), edit_key_warning: 'The old key no longer works and this one cannot be recovered.' }
        : {}),
    });
  });
