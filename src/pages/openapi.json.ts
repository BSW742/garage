// /openapi.json — built from the MCP tool schemas, so the REST contract and
// the tool contract cannot disagree.

import type { APIRoute } from 'astro';
import { TOOL_BY_NAME } from '../lib/mcp-tools';

// The search tool's schema is already a list of query parameters; reuse it
// rather than writing them out a second time.
function searchParams() {
  const schema = TOOL_BY_NAME.get('search_cars')!.inputSchema as any;
  return Object.entries(schema.properties).map(([name, spec]: [string, any]) => ({
    name,
    in: 'query',
    required: false,
    description: spec.description,
    schema: { type: spec.type, ...(spec.enum ? { enum: spec.enum } : {}) },
  }));
}

function bodySchema(tool: string, omit: string[] = []) {
  const schema = TOOL_BY_NAME.get(tool)!.inputSchema as any;
  const properties = { ...schema.properties };
  for (const key of omit) delete properties[key];
  return {
    type: 'object',
    properties,
    required: (schema.required ?? []).filter((r: string) => !omit.includes(r)),
  };
}

const errorResponse = {
  description: 'Rejected. The body names the field that was wrong, what is allowed, and what you sent.',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: { error: { type: 'string' }, hint: { type: 'string' } },
      },
    },
  },
};

export const GET: APIRoute = () => {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'garage.co.nz',
      version: '2.0.0',
      summary: 'New Zealand cars for sale, for agents.',
      description:
        'An agent-first car marketplace. No authentication for reading. Prices are NZD and distances ' +
        'are kilometres throughout. Every field is seller-declared — the faults array is the seller\'s ' +
        'own disclosure and is not an inspection.\n\n' +
        'This REST surface mirrors an MCP server at POST /api/mcp, which is the better door if your ' +
        'runtime can speak it: the tools carry their own descriptions and schemas. Field names are ' +
        'identical between the two.',
      contact: { email: 'hello@garage.co.nz' },
    },
    servers: [{ url: 'https://garage.co.nz' }],
    paths: {
      '/api/cars': {
        get: {
          operationId: 'searchCars',
          summary: 'Search cars for sale',
          description: TOOL_BY_NAME.get('search_cars')!.description,
          parameters: searchParams(),
          responses: {
            200: {
              description: 'Matching cars, summarised. Call /api/cars/{id} for the full record.',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
            400: errorResponse,
          },
        },
        post: {
          operationId: 'createListing',
          summary: 'List a car for sale',
          description: TOOL_BY_NAME.get('create_listing')!.description,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: bodySchema('create_listing') } },
          },
          responses: {
            201: {
              description: 'Created. The body carries a manage_token shown only once — give it to the seller.',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
            400: errorResponse,
          },
        },
      },
      '/api/cars/{id}': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'The car id.' }],
        get: {
          operationId: 'getCar',
          summary: 'Get one car in full',
          description: TOOL_BY_NAME.get('get_car')!.description,
          responses: {
            200: { description: 'The full record, including seller contact and disclosed faults.', content: { 'application/json': { schema: { type: 'object' } } } },
            404: errorResponse,
          },
        },
        patch: {
          operationId: 'updateListing',
          summary: 'Change or sell a listing',
          description: TOOL_BY_NAME.get('update_listing')!.description,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: bodySchema('update_listing', ['id']) } },
          },
          responses: { 200: { description: 'Updated.', content: { 'application/json': { schema: { type: 'object' } } } }, 400: errorResponse },
        },
      },
      '/api/cars/{id}/enquiries': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'The car being enquired about.' }],
        post: {
          operationId: 'contactSeller',
          summary: 'Send the seller an enquiry',
          description: TOOL_BY_NAME.get('contact_seller')!.description,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: bodySchema('contact_seller', ['car_id']) } },
          },
          responses: {
            201: { description: 'Enquiry recorded. The seller\'s contact details come back in the body.', content: { 'application/json': { schema: { type: 'object' } } } },
            400: errorResponse,
          },
        },
      },
      '/api/compare': {
        post: {
          operationId: 'compareCars',
          summary: 'Compare cars side by side',
          description: TOOL_BY_NAME.get('compare_cars')!.description,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: bodySchema('compare_cars') } },
          },
          responses: { 200: { description: 'A normalised table plus derived ratios.', content: { 'application/json': { schema: { type: 'object' } } } }, 400: errorResponse },
        },
      },
      '/api/mcp': {
        post: {
          operationId: 'mcp',
          summary: 'MCP endpoint (JSON-RPC 2.0, Streamable HTTP)',
          description:
            'The primary interface. Stateless, unauthenticated. Send initialize, then tools/list, then ' +
            'tools/call. Prefer this over the REST paths above when your runtime supports MCP.',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
          responses: { 200: { description: 'A JSON-RPC response.', content: { 'application/json': { schema: { type: 'object' } } } } },
        },
      },
    },
  };

  return new Response(JSON.stringify(spec, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
