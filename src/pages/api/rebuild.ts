// POST /api/rebuild — somebody gave us their website address.
//
// Records it and hands back the request they paste into their assistant, with
// their own address already in it. No email, no account, no name: one field,
// because every extra field is somebody deciding not to bother.

import type { APIRoute } from 'astro';
import { recordRebuild } from '../../lib/rebuild';
import { recordEvent } from '../../lib/events';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const POST: APIRoute = ({ locals, request }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const { host, slug } = await recordRebuild(db, body.url);
    await recordEvent(db, 'rebuild_request', null);

    return json({ host, slug, target: `${slug}.garage.co.nz` });
  });
