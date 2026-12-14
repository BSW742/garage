// Permanent asset hosting.
//
// The one thing an agent could not do before: rebuild a real website and have
// the logo still be there tomorrow. It could write the markup, but every
// image, font and stylesheet had to be hotlinked from wherever it came from —
// which breaks the moment the old site goes away, and is somebody else's
// bandwidth in the meantime.
//
// Bytes go to R2 under sites/<slug>/<name>. The index lives in D1. An asset is
// named by the hash of its own content, so the same file uploaded twice is one
// object, and a page can cache it forever without a version string.

import { InputError, siteOrigin } from './sites';

export const ASSET_LIMITS = {
  // Assets arrive base64 inside a JSON-RPC message. Much past this and the
  // model's own output limit becomes the real constraint, not ours — so the
  // number is chosen to fail with an explanation rather than a timeout.
  maxBytes: 5 * 1024 * 1024,
  maxPerSite: 500,
  maxNameLength: 120,
};

// What a website is made of. Deliberately no JavaScript: a .js file served
// from the site's own origin is indistinguishable from the page's own code,
// and nothing about rebuilding a brochure site needs it. Inline a <script> in
// the page if you must — at least it is visible in the markup.
const ALLOWED: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  css: 'text/css; charset=utf-8',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
};

const EXTENSIONS = Object.keys(ALLOWED).sort();

export const assetUrl = (slug: string, name: string) => `${siteOrigin(slug)}/_assets/${name}`;
export const assetKey = (slug: string, name: string) => `sites/${slug}/${name}`;

function extensionOf(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (!ALLOWED[ext]) {
    throw new InputError(
      `Cannot store ${JSON.stringify(filename)}: the extension ${JSON.stringify(ext)} is not allowed. ` +
      `Allowed: ${EXTENSIONS.join(', ')}. ` +
      'JavaScript files are deliberately excluded — put a <script> in the page markup instead.',
    );
  }
  return ext;
}

// Base64 in, bytes out, with an error that says which it was when it is not.
function decodeBase64(value: unknown): Uint8Array {
  if (typeof value !== 'string' || !value.trim()) {
    throw new InputError(
      'content_base64 is required: the file\'s bytes, base64 encoded. ' +
      'Garage does not fetch the file for you — read it, encode it, and send it.',
    );
  }
  // Agents routinely send a data: URL because that is what they had to hand.
  const cleaned = value.replace(/^data:[^;,]*;base64,/i, '').replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new InputError('content_base64 is not valid base64. Send the raw base64 of the file, or a data: URL.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface StoredAsset {
  name: string;
  filename: string | null;
  mime: string;
  bytes: number;
  url: string;
  created_at: string;
}

function toAsset(row: any, slug: string): StoredAsset {
  return {
    name: row.name,
    filename: row.filename ?? null,
    mime: row.mime,
    bytes: Number(row.bytes),
    url: assetUrl(slug, row.name),
    created_at: row.created_at,
  };
}

export async function uploadAsset(
  db: D1Database,
  bucket: R2Bucket,
  slug: string,
  args: Record<string, unknown>,
): Promise<{ asset: StoredAsset; deduplicated: boolean }> {
  const filename = typeof args.filename === 'string' ? args.filename.trim() : '';
  if (!filename) {
    throw new InputError('filename is required, including the extension — it is how we know what the file is. e.g. "logo.svg".');
  }
  if (filename.length > ASSET_LIMITS.maxNameLength) {
    throw new InputError(`filename is ${filename.length} characters; the maximum is ${ASSET_LIMITS.maxNameLength}.`);
  }

  const ext = extensionOf(filename);
  const bytes = decodeBase64(args.content_base64);

  if (!bytes.length) throw new InputError('content_base64 decoded to zero bytes.');
  if (bytes.length > ASSET_LIMITS.maxBytes) {
    throw new InputError(
      `${filename} is ${(bytes.length / 1024 / 1024).toFixed(1)} MB; the limit is ` +
      `${ASSET_LIMITS.maxBytes / 1024 / 1024} MB. Resize or recompress it before uploading — ` +
      'a photograph on a web page rarely needs to be larger than that anyway.',
    );
  }

  // Content addressing: same bytes, same name, stored once.
  const name = `${(await sha256Hex(bytes)).slice(0, 32)}.${ext}`;
  const mime = ALLOWED[ext];

  const existing = await db
    .prepare('SELECT name, filename, mime, bytes, created_at FROM assets WHERE site_slug = ? AND name = ?')
    .bind(slug, name)
    .first<any>();

  if (existing) return { asset: toAsset(existing, slug), deduplicated: true };

  const { count } = (await db.prepare('SELECT COUNT(*) AS count FROM assets WHERE site_slug = ?').bind(slug).first<any>()) ?? { count: 0 };
  if (Number(count) >= ASSET_LIMITS.maxPerSite) {
    throw new InputError(`This site already has ${count} assets and the limit is ${ASSET_LIMITS.maxPerSite}. Delete some before adding more.`);
  }

  await bucket.put(assetKey(slug, name), bytes, {
    httpMetadata: {
      contentType: mime,
      // The name is the hash of the content, so the content can never change.
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  const created_at = new Date().toISOString();
  await db
    .prepare('INSERT INTO assets (site_slug, name, filename, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(slug, name, filename, mime, bytes.length, created_at)
    .run();

  return {
    asset: { name, filename, mime, bytes: bytes.length, url: assetUrl(slug, name), created_at },
    deduplicated: false,
  };
}

export async function listAssets(db: D1Database, slug: string): Promise<StoredAsset[]> {
  const { results } = await db
    .prepare('SELECT name, filename, mime, bytes, created_at FROM assets WHERE site_slug = ? ORDER BY created_at DESC')
    .bind(slug)
    .all();
  return (results ?? []).map((r) => toAsset(r, slug));
}

export async function deleteAsset(db: D1Database, bucket: R2Bucket, slug: string, name: unknown) {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean) throw new InputError('name is required — the stored asset name, as returned by list_assets.');

  const row = await db.prepare('SELECT name FROM assets WHERE site_slug = ? AND name = ?').bind(slug, clean).first();
  if (!row) {
    throw new InputError(`No asset named ${JSON.stringify(clean)} on this site. Call list_assets to see what is stored.`);
  }

  await bucket.delete(assetKey(slug, clean));
  await db.prepare('DELETE FROM assets WHERE site_slug = ? AND name = ?').bind(slug, clean).run();
  return { deleted: true, name: clean };
}

// Serving. The object is addressed by content hash, so it can be cached for a
// year; nosniff because some of these are user-supplied SVG.
export async function serveAsset(db: D1Database, bucket: R2Bucket, slug: string, name: string): Promise<Response | null> {
  const object = await bucket.get(assetKey(slug, name));
  if (!object) return null;

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('ETag', object.httpEtag);

  return new Response(object.body, { headers });
}
