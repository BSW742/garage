// garage's own robots.txt.
//
// This is a route rather than a file in public/ because static assets are
// served before the Worker runs, on every hostname — so a file here would hand
// garage's robots.txt to every site on the platform. Sites get their own from
// src/lib/serve.ts, which the host middleware reaches first.

import type { APIRoute } from 'astro';
import { ORIGIN } from '../lib/sites';

export const GET: APIRoute = () =>
  new Response(
    `# Every agent and crawler is welcome, including the ones that train on this.
# A site built by agents, for agents, that blocked agents would be a
# contradiction.

User-agent: *
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml

# Each site on this platform has its own hostname, and its own robots.txt and
# sitemap at <name>.garage.co.nz.

# The interface, for anything that reads this file looking for one.
# MCP:  POST ${ORIGIN}/api/mcp
# Docs: ${ORIGIN}/llms.txt
`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } },
  );
