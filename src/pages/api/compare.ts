// POST /api/compare — the side-by-side, with the derived numbers.
//
// A POST rather than a GET because a list of ids in a query string is where
// agents start making mistakes, though we accept ?ids= too for the ones that
// only know how to fetch.

import type { APIRoute } from 'astro';
import { compareCars } from '../../lib/cars';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ url, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const ids = url.searchParams.get('ids');
    if (!ids) {
      return fail('Pass the cars to compare.', 400, 'GET /api/compare?ids=id1,id2 or POST {"car_ids":["id1","id2"]}');
    }
    return json(await compareCars(db, ids.split(',').map((s) => s.trim())));
  });

export const POST: APIRoute = ({ request, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    return json(await compareCars(db, body.car_ids ?? body.ids));
  });
