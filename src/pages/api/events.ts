// POST /api/events — a count, nothing more.
//
// No cookies, no identifiers, no IP addresses. The body carries an event name
// from a fixed list and an optional short token; anything else is dropped. A
// browser calls this with keepalive on the way out of the page, so it answers
// 204 and never makes anybody wait.

import type { APIRoute } from 'astro';
import { recordEvent } from '../../lib/events';
import { CORS, getDb } from '../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const POST: APIRoute = async ({ locals, request }) => {
  const db = getDb(locals);
  if (db) {
    try {
      const body = (await request.json()) as Record<string, unknown>;
      await recordEvent(db, body.name, body.detail);
    } catch {
      // A malformed beacon is not worth an error page nobody will read.
    }
  }
  return new Response(null, { status: 204, headers: CORS });
};
