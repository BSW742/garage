// Anything on the apex that no other route claimed.
//
// Sites used to live here, at garage.co.nz/<slug>. They now live on their own
// hostname, so this route's whole job is to send the old URLs to the new ones
// and to keep selling the free name to whoever lands on an empty one.

import type { APIRoute } from 'astro';
import { findSite, siteUrl, slugify } from '../lib/sites';
import { notFound } from '../lib/serve';

export const GET: APIRoute = async ({ params, locals, url }) => {
  const raw = (params.path ?? '').replace(/^\/+|\/+$/g, '');
  if (!raw) return notFound(null, url.pathname);

  const [first, ...rest] = raw.split('/');
  const slug = slugify(first);
  if (!slug) return notFound(null, url.pathname);

  const db = (locals as any)?.runtime?.env?.DB as D1Database | undefined;
  if (!db) return notFound(slug, url.pathname);

  let site = null;
  try {
    site = await findSite(db, slug);
  } catch {
    return notFound(null, url.pathname);
  }

  // Every link ever handed out in the path era still works, permanently, on
  // the hostname the site now lives at.
  if (site && site.status === 'live') {
    const path = rest.length ? `/${rest.join('/')}` : '/';
    return Response.redirect(`${siteUrl(slug, path)}${url.search}`, 301);
  }

  return notFound(slug, url.pathname);
};
