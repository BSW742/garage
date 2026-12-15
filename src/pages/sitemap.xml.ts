// garage's own pages, and only those.
//
// A sitemap may only list URLs on the host that serves it, and every site now
// lives on its own host — so the sites are not listed here. Each one serves
// its own /sitemap.xml instead, and the gallery on the homepage is what gives
// a crawler a path to them.

import type { APIRoute } from 'astro';
import { ORIGIN } from '../lib/sites';

export const GET: APIRoute = () => {
  const urls = [
    '/', '/plumbers', '/cafes', '/physio', '/builders',
    '/connect', '/developers', '/privacy',
    '/llms.txt', '/openapi.json', '/.well-known/mcp.json',
  ];

  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${ORIGIN}${u === '/' ? '' : u}</loc></url>`).join('\n') +
    `\n</urlset>\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
