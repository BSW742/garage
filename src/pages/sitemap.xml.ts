import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ locals }) => {
  const urls = ['/', '/llms.txt', '/openapi.json'];
  try {
    const db = (locals as any)?.runtime?.env?.DB;
    if (db) {
      const { results } = await db
        .prepare("SELECT id, updated_at FROM cars WHERE status = 'live' ORDER BY created_at DESC LIMIT 5000")
        .all();
      for (const row of results ?? []) urls.push(`/cars/${(row as any).id}`);
    }
  } catch {
    // A sitemap of the static pages beats a 500.
  }

  const body =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>https://garage.co.nz${u}</loc></url>`).join('\n') +
    `\n</urlset>\n`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
