// /.well-known/mcp.json — the discovery file an agent looks for before it has
// read anything else. Generated from TOOLS so the tool list here cannot drift
// from the tool list the server actually serves, which is exactly what the
// previous hand-written copy of this file did.

import type { APIRoute } from 'astro';
import { TOOLS } from '../../lib/mcp-tools';
import { ORIGIN } from '../../lib/sites';

export const GET: APIRoute = () => {
  const body = {
    $schema: 'https://modelcontextprotocol.io/schemas/well-known-mcp.json',
    name: 'garage.co.nz',
    title: 'Garage — websites agents build',
    description:
      'Websites that agents build in conversation. Claim a name, publish HTML to it, live immediately. ' +
      'No account, no API key, no DNS, no deploy step. No authentication.',
    servers: [
      {
        url: `${ORIGIN}/api/mcp`,
        transport: 'streamable-http',
        authentication: 'none',
        stateless: true,
        protocolVersions: ['2025-06-18', '2025-03-26', '2024-11-05'],
      },
    ],
    tools: TOOLS.map((t) => t.name),
    documentation: `${ORIGIN}/llms.txt`,
    openapi: `${ORIGIN}/openapi.json`,
    contact: 'hello@garage.co.nz',
  };

  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
