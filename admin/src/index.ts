// admin.garage.co.nz — the merchant administration Worker.
//
// Deliberately small and deliberately separate. It shares D1 with the main
// Worker and shares nothing else: no tenant routing, no page rendering, no
// agent-authored HTML. A tenant site cannot be served from this hostname
// because the code to do it does not exist here.
//
// Three things hold the boundary, and they are independent of each other so
// that one mistake is not enough:
//
//   The cookie is __Host- prefixed, which the browser refuses to scope to a
//   parent domain. A tenant page cannot be sent it, whatever it asks for.
//
//   Every mutating request must carry an Origin or Referer of this exact
//   host. A form posted from a tenant page fails before it reaches logic.
//
//   The CSP permits nothing but this origin's own inline styles. There is no
//   path by which a tenant's script runs here.
//
// Everything a signed-in owner can do goes through requireOwner() in
// src/lib/accounts.ts, which is the same gate the MCP server uses. One
// implementation, two front doors — a permission fixed in one place is fixed
// in both.

import {
  AUTH, COOKIE, clearCookie, readCookie, redeemCode, requestCode,
  resolveSession, revokeSession, sessionCookie, sweep,
} from '../../src/lib/auth';
import { InputError } from '../../src/lib/sites';
import { audit, effectiveFeatures, siteOwner } from '../../src/lib/accounts';
import { FEATURES, describeFeature } from '../../src/lib/features';

interface Env {
  DB: D1Database;
  MAIL?: { send(message: unknown): Promise<void> };
}

const ORIGIN = 'https://admin.garage.co.nz';

// No scripts at all. This page needs none, and the surest way to keep a
// tenant's JavaScript off an authenticated origin is for the origin to run no
// JavaScript whatsoever.
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; " +
  "form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

const SECURITY = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store',
};

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function page(title: string, body: string, status = 200, extra: Record<string, string> = {}) {
  return new Response(
    `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} — Garage</title>
<style>
:root{--ink:#141210;--paper:#faf7f2;--dim:#6c645c;--line:#e2dad0;--acc:#ff5a1f;--card:#fff}
@media(prefers-color-scheme:dark){:root{--ink:#f6f2ec;--paper:#14120f;--dim:#a39a90;--line:#302a24;--card:#1c1813}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 ui-sans-serif,-apple-system,system-ui,sans-serif}
.wrap{max-width:46rem;margin:0 auto;padding:3rem 1.5rem 5rem}
h1{font-size:2rem;letter-spacing:-.03em;margin:0 0 .5rem;font-weight:800}
h2{font-size:.78rem;letter-spacing:.16em;text-transform:uppercase;color:var(--dim);margin:2.5rem 0 .75rem}
p{margin:0 0 1rem}
a{color:var(--acc)}
label{display:block;font-weight:600;margin-bottom:.4rem}
input{font:inherit;width:100%;max-width:22rem;padding:.8rem .9rem;border-radius:9px;border:1px solid var(--line);background:var(--card);color:var(--ink)}
input:focus{outline:none;border-color:var(--acc)}
button{font:inherit;font-weight:700;cursor:pointer;padding:.8rem 1.5rem;border-radius:9px;border:2px solid var(--acc);background:var(--acc);color:#fff;margin-top:.9rem}
.err{color:var(--acc);font-weight:600}
.dim{color:var(--dim);font-size:.92rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:1.2rem;margin-bottom:.8rem}
.card b{display:block}
.row{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap}
code{font-family:ui-monospace,Menlo,monospace;font-size:.86em}
nav{display:flex;gap:1.2rem;margin-bottom:2rem;font-size:.92rem}
.tag{font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
</style>
</head>
<body><div class="wrap">${body}</div></body>
</html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY, ...extra } },
  );
}

// A form posted from anywhere but here is refused before it reaches logic.
// Checked on every mutating request, never skipped for convenience.
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin === ORIGIN;
  const referer = request.headers.get('referer');
  if (referer) return referer.startsWith(`${ORIGIN}/`);
  // No Origin and no Referer on a POST is not a browser doing anything
  // ordinary, so it does not get the benefit of the doubt.
  return false;
}

function signInPage(email = '', error = '', stage: 'email' | 'code' = 'email') {
  const problem = error ? `<p class="err">${esc(error)}</p>` : '';
  if (stage === 'code') {
    return page('Enter your code', `
<h1>Check your email</h1>
<p class="dim">A six-digit code is on its way to <strong>${esc(email)}</strong>. It works once and expires in ${AUTH.codeTtlMinutes} minutes.</p>
${problem}
<form method="post" action="/verify">
  <input type="hidden" name="email" value="${esc(email)}">
  <label for="code">Code</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required autofocus>
  <button type="submit">Sign in</button>
</form>
<p class="dim" style="margin-top:1.5rem"><a href="/">Use a different address</a></p>`);
  }
  return page('Sign in', `
<h1>Garage</h1>
<p class="dim">Sign in to manage the business side of your website. You do not need an account to build or edit a site — that is still just your edit key.</p>
${problem}
<form method="post" action="/signin">
  <label for="email">Your email address</label>
  <input id="email" name="email" type="email" autocomplete="email" required autofocus value="${esc(email)}">
  <button type="submit">Email me a code</button>
</form>`);
}

async function form(request: Request): Promise<Record<string, string>> {
  const data = await request.formData();
  const out: Record<string, string> = {};
  for (const [k, v] of data.entries()) out[k] = typeof v === 'string' ? v.slice(0, 400) : '';
  return out;
}

// Cloudflare's own email binding. Not configured until the sending domain is
// onboarded, so this returns null and requestCode hands the code back in the
// response for development instead of pretending to have sent one.
function mailerFor(env: Env) {
  if (!env.MAIL) return null;
  return {
    async send(to: string, subject: string, text: string) {
      const { EmailMessage } = await import('cloudflare:email');
      const raw =
        `From: Garage <no-reply@garage.co.nz>\r\n` +
        `To: ${to}\r\n` +
        `Subject: ${subject}\r\n` +
        `Content-Type: text/plain; charset=utf-8\r\n\r\n${text}`;
      await env.MAIL!.send(new EmailMessage('no-reply@garage.co.nz', to, raw));
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (!env.DB) return page('Unavailable', '<h1>Unavailable</h1><p>The database is not reachable.</p>', 503);

    // Opportunistic housekeeping, cheap enough to do on a sign-in page view.
    if (path === '/' && Math.random() < 0.05) await sweep(env.DB).catch(() => {});

    const token = readCookie(request.headers.get('cookie'));
    const session = token ? await resolveSession(env.DB, token) : null;

    // --- unauthenticated -------------------------------------------------
    if (path === '/signin' && request.method === 'POST') {
      if (!sameOrigin(request)) return page('Blocked', '<h1>Blocked</h1><p>That form did not come from here.</p>', 403);
      const body = await form(request);
      try {
        const out = await requestCode(env.DB, mailerFor(env), body.email, request.headers.get('cf-connecting-ip'));
        const hint = out.devCode
          ? `<p class="dim">Email is not configured on this deployment yet, so the code is here instead: <code>${esc(out.devCode)}</code></p>`
          : '';
        const body2 = signInPage(String(body.email ?? ''), '', 'code');
        const text = await body2.text();
        return page('Enter your code', text.slice(text.indexOf('<h1>'), text.indexOf('</div></body>')) + hint);
      } catch (err) {
        console.error('signin failed:', err instanceof Error ? err.stack || err.message : String(err));
        return signInPage(String(body.email ?? ''), err instanceof InputError ? err.message : 'Something went wrong.');
      }
    }

    if (path === '/verify' && request.method === 'POST') {
      if (!sameOrigin(request)) return page('Blocked', '<h1>Blocked</h1><p>That form did not come from here.</p>', 403);
      const body = await form(request);
      try {
        const result = await redeemCode(env.DB, body.email, body.code, request.headers.get('user-agent'));
        return new Response(null, {
          status: 303,
          headers: {
            Location: '/',
            'Set-Cookie': sessionCookie(result.token, AUTH.sessionDays * 86400),
            ...SECURITY,
          },
        });
      } catch (err) {
        return signInPage(String(body.email ?? ''), err instanceof InputError ? err.message : 'Something went wrong.', 'code');
      }
    }

    if (path === '/signout' && request.method === 'POST') {
      if (!sameOrigin(request)) return page('Blocked', '<h1>Blocked</h1><p>That form did not come from here.</p>', 403);
      if (token) await revokeSession(env.DB, token);
      return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': clearCookie(), ...SECURITY } });
    }

    if (!session) return signInPage();

    // --- signed in -------------------------------------------------------
    const { results } = await env.DB
      .prepare(
        `SELECT s.slug, s.title, s.status, m.role FROM site_memberships m
         JOIN sites s ON s.slug = m.site_slug
         WHERE m.user_id = ? ORDER BY s.title`,
      )
      .bind(session.user_id)
      .all<any>();
    const sites = results ?? [];

    if (path === '/') {
      const list = sites.length
        ? (await Promise.all(sites.map(async (s: any) => {
            const on = await effectiveFeatures(env.DB, s.slug);
            const names = on.map((f) => f.feature).join(', ') || 'none yet';
            return `<div class="card"><div class="row"><div>
              <b>${esc(s.title)}</b>
              <span class="dim"><code>${esc(s.slug)}.garage.co.nz</code></span>
            </div><div class="tag">${esc(s.role)}</div></div>
            <p class="dim" style="margin:.6rem 0 0">Features on: ${esc(names)}</p></div>`;
          }))).join('')
        : `<div class="card"><p>No websites are linked to this address yet.</p>
           <p class="dim">A website is claimed by its owner, not by whoever holds the edit key. Claiming is the next thing being built — until then, building and editing sites works exactly as it always has.</p></div>`;

      return page('Garage admin', `
<nav><strong>Garage</strong><span class="dim">${esc(session.email)}</span></nav>
<h1>Your websites</h1>
${list}
<h2>What is available</h2>
${FEATURES.map((f) => {
  const d = describeFeature(f);
  return `<div class="card"><div class="row"><b>${esc(d.name)}</b><span class="tag">${esc(d.availability)}</span></div>
  <p class="dim" style="margin:.5rem 0 0">${esc(d.description)}</p></div>`;
}).join('')}
<form method="post" action="/signout"><button type="submit">Sign out</button></form>`);
    }

    return page('Not found', '<h1>Not found</h1><p><a href="/">Back</a></p>', 404);
  },
};
