// POST /api/waitlist — somebody wants their own domain on garage.
//
// The one thing people ask for that garage cannot do yet, so rather than a
// "coming soon" that goes nowhere, this records who to tell when it works.

import type { APIRoute } from 'astro';
import { joinWaitlist } from '../../lib/events';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const POST: APIRoute = ({ locals, request }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);
    return json(await joinWaitlist(db, await readJsonBody(request)));
  });
