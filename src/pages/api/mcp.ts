// The MCP endpoint. Streamable HTTP: one URL, JSON-RPC 2.0 over POST.
//
// Deliberately stateless. Every call carries everything it needs, so there is
// no session to resume, nothing to expire, and the endpoint survives being
// served from whichever Cloudflare edge the agent happened to land on. That
// also means we never open an SSE stream, so GET answers 405 as the spec
// requires rather than hanging.

import type { APIRoute } from 'astro';
import {
  InputError, compareCars, contactSeller, createListing, getCar, searchCars, updateListing,
} from '../../lib/cars';
import { TOOLS, TOOL_BY_NAME } from '../../lib/mcp-tools';

// The revisions we can speak. We answer with the client's if we know it, and
// with our newest if we do not — which is what the spec asks for.
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
const NEWEST = SUPPORTED[0];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Accept',
  'Access-Control-Max-Age': '86400',
};

const JSON_HEADERS = { 'Content-Type': 'application/json', ...CORS };

// JSON-RPC error codes. -32603 is the catch-all for our own failures; a tool
// that rejects its input is NOT one of these — see runTool.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: unknown, code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

// A tool whose input was wrong is a successful call with isError set, not a
// protocol error. The difference matters: a protocol error is invisible to the
// model, while isError comes back as content it can read and correct from.
function toolText(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : { structuredContent: payload as Record<string, unknown> }),
  };
}

async function runTool(db: any, name: string, args: Record<string, unknown>) {
  switch (name) {
    case 'search_cars':
      return toolText(await searchCars(db, args));

    case 'get_car': {
      const car = await getCar(db, args.id);
      if (!car) {
        return toolText(
          { error: `No car with id ${String(args.id)}.`, hint: 'Ids come from search_cars. They are 10 characters.' },
          true,
        );
      }
      return toolText(car);
    }

    case 'compare_cars':
      return toolText(await compareCars(db, args.car_ids));

    case 'create_listing': {
      const { car, manage_token } = await createListing(db, args);
      return toolText({
        car,
        manage_token,
        manage_token_warning:
          'Shown once and never again. Give it to the seller verbatim and tell them to keep it — ' +
          'without it the price cannot be changed and the car cannot be marked sold.',
      });
    }

    case 'update_listing':
      return toolText({ car: await updateListing(db, args), updated: true });

    case 'contact_seller':
      return toolText(await contactSeller(db, args));

    default:
      return null;
  }
}

async function handleMessage(db: any, msg: any): Promise<object | null> {
  if (msg === null || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg?.id ?? null, INVALID_REQUEST, 'Not a JSON-RPC 2.0 request. Expected {"jsonrpc":"2.0","id":1,"method":"...","params":{}}.');
  }

  const { id, method, params } = msg;
  // A notification has no id and must get no response body back.
  const isNotification = id === undefined;

  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return rpcResult(id, {
        protocolVersion: SUPPORTED.includes(asked) ? asked : NEWEST,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'garage.co.nz', title: 'Garage — New Zealand cars', version: '2.0.0' },
        instructions:
          'Garage is a New Zealand car marketplace built to be used by agents rather than by people ' +
          'clicking through a website. Buyers: search_cars to find candidates, get_car for the full ' +
          'record including disclosed faults, compare_cars when weighing options, contact_seller to ' +
          'enquire. Sellers: create_listing needs only make, model, year, price, odometer, location ' +
          'and an email, and returns a manage_token the seller must keep. All prices are NZD and all ' +
          'distances are kilometres. Every field is seller-declared: report the faults list as the ' +
          'seller\'s own disclosure, and never present it as an inspection.',
      });
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'ping':
      return isNotification ? null : rpcResult(id, {});

    case 'tools/list':
      return rpcResult(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            title: t.title,
            readOnlyHint: t.readOnly,
            destructiveHint: false,
            idempotentHint: t.name === 'update_listing',
            openWorldHint: true,
          },
        })),
      });

    case 'tools/call': {
      const name = params?.name;
      const tool = typeof name === 'string' ? TOOL_BY_NAME.get(name) : undefined;
      if (!tool) {
        return rpcError(id, METHOD_NOT_FOUND, `Unknown tool: ${String(name)}. Available: ${TOOLS.map((t) => t.name).join(', ')}.`);
      }
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const out = await runTool(db, tool.name, args);
        return rpcResult(id, out);
      } catch (err) {
        // Bad input comes back as readable content so the model can fix it and
        // try again, which it cannot do with a JSON-RPC error.
        if (err instanceof InputError) {
          return rpcResult(id, toolText({ error: err.message, tool: tool.name }, true));
        }
        throw err;
      }
    }

    default:
      return isNotification
        ? null
        : rpcError(id, METHOD_NOT_FOUND, `Unsupported method: ${method}. This server implements initialize, tools/list, tools/call and ping.`);
  }
}

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

// No SSE stream here, so say so rather than leaving a client waiting.
export const GET: APIRoute = () =>
  new Response(
    JSON.stringify({
      error: 'This MCP endpoint is POST only.',
      transport: 'streamable-http, stateless',
      hint: 'POST a JSON-RPC 2.0 message here. Start with {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"you","version":"1"}}}. Plain JSON over HTTP is at /api/cars if you would rather not speak MCP.',
    }, null, 2),
    { status: 405, headers: { ...JSON_HEADERS, Allow: 'POST, OPTIONS' } },
  );

export const POST: APIRoute = async ({ request, locals }) => {
  const db = (locals as any)?.runtime?.env?.DB;
  if (!db) {
    return new Response(JSON.stringify(rpcError(null, INTERNAL_ERROR, 'Database unavailable.')), {
      status: 503, headers: JSON_HEADERS,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(rpcError(null, PARSE_ERROR, 'Body was not valid JSON.')), {
      status: 400, headers: JSON_HEADERS,
    });
  }

  try {
    // A batch is an array. Notifications drop out of the response, and a batch
    // of nothing but notifications gets 202 with no body.
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handleMessage(db, m)))).filter(Boolean);
      return out.length
        ? new Response(JSON.stringify(out), { status: 200, headers: JSON_HEADERS })
        : new Response(null, { status: 202, headers: CORS });
    }

    const out = await handleMessage(db, body);
    return out
      ? new Response(JSON.stringify(out), { status: 200, headers: JSON_HEADERS })
      : new Response(null, { status: 202, headers: CORS });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(
      JSON.stringify(rpcError((body as any)?.id ?? null, INTERNAL_ERROR, `Server error: ${message}`)),
      { status: 500, headers: JSON_HEADERS },
    );
  }
};
