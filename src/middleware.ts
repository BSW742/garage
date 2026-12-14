// Host routing. This runs before any route matches, which is the point: on a
// site's own hostname there are no garage routes at all, so the homepage, the
// MCP endpoint and /llms.txt must not be reachable there.

import { defineMiddleware } from 'astro:middleware';
import { APEX, ORIGIN, siteSlugFromHost } from './lib/sites';
import { serveSite } from './lib/serve';

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, request } = context;
  const slug = siteSlugFromHost(url.hostname);

  if (slug === null) {
    // One canonical spelling of the platform. www is a habit people still have.
    if (url.hostname.toLowerCase() === `www.${APEX}`) {
      return Response.redirect(`${ORIGIN}${url.pathname}${url.search}`, 301);
    }
    return next();
  }

  const env = (context.locals as any)?.runtime?.env;
  const db = env?.DB as D1Database | undefined;
  const media = env?.MEDIA as R2Bucket | undefined;
  if (!db) {
    return new Response('Database unavailable.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  return serveSite(db, media, slug, url.pathname, request);
});
