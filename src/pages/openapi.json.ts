// /openapi.json — built from the MCP tool schemas, so the REST contract and
// the tool contract cannot disagree. Also what a ChatGPT Action is built from,
// which is the only way some agents can reach this site at all.

import type { APIRoute } from 'astro';
import { TOOL_BY_NAME } from '../lib/mcp-tools';
import { LIMITS } from '../lib/sites';

// The REST path already carries the slug, and the body already carries the
// edit_key, so each endpoint drops the fields the URL supplies.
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

const describe = (tool: string) => TOOL_BY_NAME.get(tool)!.description;
const summarise = (tool: string) => TOOL_BY_NAME.get(tool)!.title;

const errorResponse = {
  description: 'Rejected. The body names the field that was wrong, what is allowed, and what you sent.',
  content: {
    'application/json': {
      schema: { type: 'object', properties: { error: { type: 'string' }, hint: { type: 'string' } } },
    },
  },
};

const slugParam = {
  name: 'slug',
  in: 'path',
  required: true,
  description: 'The site name — the hostname label, i.e. the <slug> in <slug>.garage.co.nz.',
  schema: { type: 'string', minLength: LIMITS.slugMin, maxLength: LIMITS.slugMax },
};

const pathParam = (required: boolean) => ({
  name: 'path',
  in: 'query',
  required,
  description: 'The page path. "/" is the front page.',
  schema: { type: 'string', default: '/' },
});

const jsonBody = (schema: unknown) => ({ required: true, content: { 'application/json': { schema } } });

export const GET: APIRoute = () => {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'garage.co.nz',
      version: '3.0.0',
      summary: 'Websites that agents build in conversation.',
      description:
        'Claim a name and publish HTML to it. No account, no API key, no DNS, no deploy step. ' +
        'Writes are authorised by an edit_key chosen when the site is created and sent with every ' +
        'change; there is no session, no cookie and no OAuth. ' +
        'The richer interface is MCP at POST /api/mcp — this schema exists for agents that can only ' +
        'call HTTP endpoints. Narrative instructions: https://garage.co.nz/llms.txt',
      contact: { email: 'hello@garage.co.nz' },
    },
    servers: [{ url: 'https://garage.co.nz' }],
    paths: {
      '/api/sites': {
        get: {
          operationId: 'listSites',
          summary: 'Recently built sites',
          description: 'The live sites most recently changed. Useful for seeing what this place is; not needed to build anything.',
          parameters: [{ name: 'limit', in: 'query', required: false, schema: { type: 'integer', default: 20, maximum: 100 } }],
          responses: { 200: { description: 'A list of sites.' } },
        },
        post: {
          operationId: 'createSite',
          summary: summarise('create_site'),
          description: describe('create_site'),
          requestBody: jsonBody(bodySchema('create_site')),
          responses: {
            201: { description: 'Claimed. The response carries the edit_key, shown once and never again.' },
            400: errorResponse,
          },
        },
      },
      '/api/sites/{slug}': {
        parameters: [slugParam],
        get: {
          operationId: 'getSite',
          summary: summarise('get_site'),
          description: describe('get_site'),
          responses: { 200: { description: 'The site and the paths on it.' }, 404: errorResponse },
        },
        patch: {
          operationId: 'updateSite',
          summary: summarise('update_site'),
          description: describe('update_site'),
          requestBody: jsonBody(bodySchema('update_site', ['slug'])),
          responses: { 200: { description: 'Updated.' }, 400: errorResponse },
        },
      },
      '/api/sites/{slug}/pages': {
        parameters: [slugParam],
        get: {
          operationId: 'getPages',
          summary: 'List pages, or read one',
          description:
            'With no path parameter: every page on the site, without the HTML. With a path: that one ' +
            'page including its HTML. ' + describe('get_page'),
          parameters: [pathParam(false)],
          responses: { 200: { description: 'Pages, or one page.' }, 404: errorResponse },
        },
        post: {
          operationId: 'setPage',
          summary: summarise('set_page'),
          description: describe('set_page'),
          requestBody: jsonBody(bodySchema('set_page', ['slug'])),
          responses: {
            201: { description: 'Created and live.' },
            200: { description: 'Replaced and live.' },
            400: errorResponse,
          },
        },
        delete: {
          operationId: 'deletePage',
          summary: summarise('delete_page'),
          description: describe('delete_page'),
          parameters: [
            pathParam(true),
            { name: 'edit_key', in: 'query', required: true, description: 'The passphrase from create_site.', schema: { type: 'string' } },
          ],
          responses: { 200: { description: 'Deleted.' }, 400: errorResponse },
        },
      },
      '/api/mcp': {
        post: {
          operationId: 'mcp',
          summary: 'MCP endpoint (JSON-RPC 2.0)',
          description:
            'The full interface. Stateless Streamable HTTP, no authentication. Start with initialize, ' +
            'then tools/list. Prefer this over the REST paths above if your runtime can speak it.',
          requestBody: jsonBody({ type: 'object', description: 'A JSON-RPC 2.0 request or batch.' }),
          responses: { 200: { description: 'A JSON-RPC 2.0 response.' }, 202: { description: 'Notification accepted; no body.' } },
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
