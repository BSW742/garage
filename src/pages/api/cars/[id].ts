// GET   /api/cars/{id} — the full record
// PATCH /api/cars/{id} — change it, with the manage_token

import type { APIRoute } from 'astro';
import { getCar, updateListing } from '../../../lib/cars';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ params, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const car = await getCar(db, params.id);
    if (!car) {
      return fail(`No car with id ${params.id}.`, 404, 'Ids are 10 characters and come from GET /api/cars.');
    }
    return json({
      car,
      note: 'Every field is seller-declared. faults is the seller\'s own disclosure, not an inspection.',
      next: { enquire: `POST /api/cars/${car.id}/enquiries with {"buyer_email","message"}` },
    });
  });

export const PATCH: APIRoute = ({ params, request, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const car = await updateListing(db, { ...body, id: params.id });
    return json({ car, updated: true });
  });
