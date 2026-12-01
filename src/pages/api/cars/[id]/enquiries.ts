// POST /api/cars/{id}/enquiries — tell the seller a buyer is interested.
//
// The seller's contact details come back in the response, because the agent
// making this call is usually about to arrange a viewing.

import type { APIRoute } from 'astro';
import { contactSeller } from '../../../../lib/cars';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ params }) =>
  fail('Enquiries are sent with POST, not read with GET.', 405,
    `POST /api/cars/${params.id}/enquiries with {"buyer_email": "you@example.com", "message": "Is it still available?"}`);

export const POST: APIRoute = ({ params, request, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const result = await contactSeller(db, { ...body, car_id: params.id });
    return json(result, 201);
  });
