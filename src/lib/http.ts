// Shared plumbing for the plain-JSON API. The MCP endpoint is the front door,
// but an agent that can only fetch a URL — which is most of them, most of the
// time — gets the same capabilities here.

import { InputError } from './cars';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export function json(payload: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Short, because a price drop should show up quickly, but long enough
      // that a popular listing is not re-queried on every agent turn.
      'Cache-Control': status === 200 ? 'public, max-age=30' : 'no-store',
      ...CORS,
      ...extra,
    },
  });
}

// Every error body carries a hint, because an agent that hits a 400 has one
// chance to work out what to send instead and no documentation open.
export function fail(message: string, status: number, hint?: string) {
  return json({ error: message, ...(hint ? { hint } : {}) }, status);
}

export function getDb(locals: unknown) {
  return (locals as any)?.runtime?.env?.DB ?? null;
}

// Turns the domain layer's exceptions into the right status code so each route
// does not repeat the same try/catch.
export async function guard(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof InputError) {
      return fail(err.message, 400, 'Full field reference: https://garage.co.nz/openapi.json');
    }
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: `Server error: ${message}` }, 500);
  }
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    try {
      const body = await request.json();
      if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
      throw new InputError('Body must be a JSON object.');
    } catch (err) {
      if (err instanceof InputError) throw err;
      throw new InputError('Body was not valid JSON.');
    }
  }
  // A form post is what you get from a browser and from a few agent runtimes,
  // so accept it rather than making them learn our preference.
  if (type.includes('form')) {
    const form = await request.formData();
    const out: Record<string, unknown> = {};
    for (const [k, v] of form.entries()) out[k] = v;
    return out;
  }
  throw new InputError('Send Content-Type: application/json.');
}
