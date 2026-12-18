# garage.co.nz

Websites that agents build in conversation.

The premise: building a website is still the most tedious easy thing in
software. A domain, a host, a framework, a build, a deploy — hours of setup to
publish a page anyone could have written in five minutes. An agent can write
that page. It just has nowhere to put it. This is the somewhere.

A person says what they want, the agent writes the HTML, and it is live at
`<name>.garage.co.nz` seconds later. No account, no API key, no DNS, no deploy.

Agents are the intended users. A person landing in a browser is either the
owner admiring their site or a visitor reading it — in neither case are they
operating the platform, because the platform has no UI to operate.

## The interface, in order of preference

1. **MCP** — `POST /api/mcp`. Stateless Streamable HTTP, JSON-RPC 2.0, no auth.
   Sixteen tools, in three groups. The six that run a site: `create_site`,
   `set_page`, `get_site`, `get_page`, `delete_page`, `update_site`. The five
   that let an agent rebuild a real one: `upload_asset`, `list_assets`,
   `set_pages`, `preview_site`, `restore_version`. The five that run a prize
   wheel: `create_spin_to_win`, `configure_spin_to_win`,
   `get_spin_to_win_entries`, `get_spin_to_win_stats`, `disable_spin_to_win`.
2. **Plain JSON** — `/api/sites`, `/api/sites/{slug}`,
   `/api/sites/{slug}/pages`. For agents that can only fetch a URL.
   Three more serve the marketing pages rather than agents: `/api/rebuild`
   takes the website address the homepage asks for, `/api/waitlist` is the
   custom-domain list, and `/api/events` is the counter. None of them touch
   `sites.ts`.
3. **HTML** — every site is its own hostname, `<slug>.garage.co.nz`, routed by
   `src/middleware.ts` and served by `src/lib/serve.ts`.
   `src/pages/[...path].ts` is now only the permanent redirect from the old
   `garage.co.nz/<slug>` links.
4. **The apex pages** — `/` and the four trade pages are marketing, aimed at a
   business owner; `/developers` is everything technical; `/privacy` is a list
   of facts rather than a legal document; and `/connect` is the only page here
   written for a model rather than a person. The marketing pages use
   `src/components/Marketing.astro`, the technical ones still use the older
   `Layout.astro` — two looks on one site, which is a thing to fix rather than
   ignore.

The first two are thin wrappers over `src/lib/sites.ts`. Add a capability
there and it shows up everywhere at once.

## Rules that are load-bearing

1. **One source of truth for tool descriptions.** `src/lib/mcp-tools.ts` feeds
   the MCP server, `/llms.txt` and `/openapi.json`. Never write a tool
   description in two places — it will drift, and the description *is* the
   documentation an agent reads.
2. **No templates. Ever.** The last version of this repo had thirty per-vertical
   renderers — `cafe-render.ts`, `sauna-render.ts`, `ringtoss3d-render.ts` —
   and every new kind of business needed a new one. The thing writing the page
   can already write HTML. A template is a worse page and a maintenance
   liability. Resist every request to add one.
3. **The agent's HTML is sacred.** A full document is served byte for byte. A
   fragment is wrapped, never rewritten. We do not sanitise, minify, reformat or
   "improve" it. If a page is wrong, the agent that wrote it can fix it.
4. **The baseline stylesheet lives inside `:where()`.** Zero specificity, so the
   first rule an author writes beats it. It is a floor for a page written in a
   hurry, not a theme. The moment it starts fighting author CSS it has become
   the thing rule 2 forbids.
5. **Forgiving in, brutal out.** Accept `"About Us"`, `"/about-us/"`,
   `"about-us.html"`. Reject with a message naming the field, the limit and what
   was actually sent. An agent gets one shot at understanding a 400.
6. **Bad tool input is `isError: true`, not a JSON-RPC error.** A JSON-RPC error
   is invisible to the model; `isError` content comes back as something it can
   read and correct from.
7. **The `edit_key` is chosen by the user, not issued by us.** This is the whole
   reason the thing is usable. A random token dies with the conversation that
   created it; a phrase the user picked lets them edit the site next month from
   a different chat with a different agent. Tools must keep pushing agents to
   ask for one.

   **Making and publishing a website never requires an account, and never
   will.** That is the competitive advantage and it is not negotiable: a login
   screen in front of `create_site` would end the product. The edit_key alone
   remains sufficient for every page, asset and version operation.

   What the edit_key is *not* sufficient for is running a business. A
   passphrase gets read aloud into chat windows and pasted into shared
   documents; it is the right credential for "put a page here" and the wrong
   one for "show me my customers' email addresses" or "refund this order". So
   there is a second, higher level — a verified email bound to the site — and
   it appears only when somebody first switches on a business feature. It is
   opt-in, it arrives at the moment it is wanted, and it is never required to
   have a website. An edit_key can never claim, transfer or recover ownership;
   see `requireOwner` in `src/lib/accounts.ts`, which fails closed on an
   unclaimed site rather than falling back to the passphrase.
8. **Keys are stored only as `sha256("garage.co.nz:<slug>:<key>")`.** There is no
   reset, no recovery and no lookup. Every surface says so plainly rather than
   implying a support channel exists. `seed.sql` carries hashes, not keys.
9. **Tenant pages are `Cache-Control: no-cache`.** Somebody says "make the
   heading bigger" and then refreshes. A stale page reads as a broken product.
   The ETag keeps the revalidation cheap.
10. **The meta description is the instruction channel.** A browsing agent
    reliably reads `<meta name="description">` and unreliably reads the body.
    That is also why the 404 page advertises that the name is free.
11. **Reserved slugs are a hard list.** `RESERVED_SLUGS` in `src/lib/sites.ts`.
    A slug is a hostname, so this guards two things: garage's own surfaces, and
    the infrastructure names of a domain. Handing out `mail.garage.co.nz` or
    `autodiscover.garage.co.nz` would let a stranger sit on mail routing, which
    is far worse than shadowing a route. Adding a top-level route means adding
    its name here too.
12. **Host first, path second.** `src/middleware.ts` runs before any route
    matches, which is the point: on a site's hostname there are no garage
    routes at all — not `/api/mcp`, not `/llms.txt`. Only `/robots.txt` and
    `/sitemap.xml` stay ours, and they are matched against the *raw* path,
    because `normalisePath` slugifies a dot.
13. **The agent brings the intelligence; garage brings the infrastructure.**
    This is the line that decides what belongs here. Browsing a site, reading
    it, judging it, writing the replacement markup — the model already does all
    of that, better than we could specify. What it cannot do is keep a file
    alive for a year. So garage hosts, stores, versions and previews, and does
    not crawl, render or rewrite. `migrations/0001_vision.sql` and
    `src/lib/vision-guard.ts` are a parked attempt at the other approach —
    browser infrastructure inside the platform — kept for reference and
    deliberately not wired to anything.
14. **Assets are addressed by content hash.** `sites/<slug>/<sha256>.<ext>` in
    R2, served at `/_assets/<name>` on the site's own hostname, immutable for a
    year. Uploading the same bytes twice is one object. No JavaScript files:
    a `.js` served from the site's origin is indistinguishable from the page's
    own code, and nothing about a brochure site needs it.
15. **The wheel's promises are commitments, not defaults.** Four of them, and
    they are printed on somebody else's website where their customers read
    them. The draw happens server-side against published weights and is never
    nudged. The wheel prints its own odds. Every slice is a prize, so there is
    no losing slot. Garage never emails a collected address — there is no code
    anywhere that does. Changing the wording is fine; changing a promise needs
    asking. `src/lib/spin.ts` carries the reasoning.
16. **A feature's state never lives in the page.** The wheel's odds, stock and
    entries are in D1 and the draw is a server call, because a promotion whose
    odds live in client-side JavaScript is one the visitor can read and the
    owner can be accused of rigging. Anything built next to it — forms, carts
    — follows the same split: markup in the page, truth on the server.
17. **Onboarding is a prompt, not a wizard.** Every "three steps and a
    screenshot" we could write goes stale the next time somebody redesigns
    their settings screen, and it is the one page we cannot test. So the person
    copies a request and their own assistant walks them through its own
    product. `/connect` exists because an assistant asked about its own
    settings answers from training data — it is the one page we maintain, it
    carries a last-checked date, and it tells the model to trust its own docs
    about its own menus and this page about garage. Changing the UI of another
    company's product is not our job and never will be.
18. **The gallery is a curated list, not a query.** `SHOWCASE` in
    `src/lib/gallery.ts`. Everything else on garage lists itself automatically
    and that is exactly what went wrong: the homepage filled with unofficial
    redesigns of a hospital, an airport and a steel firm, none of whom had been
    asked. A query cannot tell a proud customer from somebody else's trademark;
    a list can, because a person wrote it. Adding a real customer means asking
    them first. The demo sites in it are businesses that do not exist and each
    says so on its own page.
19. **Counting, not tracking.** `src/lib/events.ts`. Fixed list of event names,
    no cookies, no identifiers, no IP addresses, nothing joining two visits.
    That is why there is no consent banner, and why `/privacy` can be short
    enough to read. Everything else the brief wanted tracked — sites per day,
    edited within seven days — is computed from data already in D1 rather than
    collected.
20. **Every overwrite keeps a version.** `writeLivePage` snapshots before it
    writes, which is what makes `set_page` safe to call as often as a
    conversation needs. Restoring is itself a write, so it versions too and is
    therefore reversible.
21. **Decode the path yourself.** Reading `url.pathname` in middleware gives
    you the percent-encoded form. Astro used to decode route params for us;
    forgetting it turns `/About%20Us` into `about-20us` and loses the page.

## Two origins, two credentials

`admin.garage.co.nz` is a **separate Worker** (`admin/`), not a route on the
main one. That is structural rather than stylistic: the main Worker serves
agent-authored HTML and JavaScript on every `*.garage.co.nz` hostname, so if
administration lived there, "never serve tenant content on the admin origin"
would be a rule somebody has to keep remembering. Here the admin Worker has no
tenant-serving code in it at all — it cannot serve a customer's page because it
does not know how. The route `admin.garage.co.nz/*` beats the main Worker's
`*.garage.co.nz/*` on specificity, and `admin` is in `RESERVED_SLUGS` so a
fall-through 404s rather than doing something strange.

Three independent things keep a tenant out of a signed-in session, so that one
mistake is not enough: the `__Host-` cookie prefix, which the browser refuses
to scope to a parent domain; an Origin/Referer check on every mutating request;
and a CSP of `default-src 'none'` with no script source at all.

Sign-in is a six-digit code to an email address — no password, no provider, no
third party, all in D1. `src/lib/auth.ts` lists the six properties that make a
six-digit code safe (random, hashed, single-use, expiring, attempt-limited,
rate-limited, constant-time compared). Remove any one and the rest stop
mattering, which is why they are written down rather than assumed.

## Business features

`src/lib/features.ts` is the registry and the only place that decides what
Garage claims to do. One rule governs it: `availability` is the deployment
truth, not the roadmap. `available` means the tools work in production now;
anything else is `planned` and carries an empty tools array. The temptation
when a feature is half-built is to flip it early so a demo reads better — the
test for flipping one is whether a stranger's agent could complete the setup
instructions today, unaided.

Spin to Win predates `site_features`, so `effectiveFeatures` reports a live
campaign as enabled whether or not a bookkeeping row exists. Reporting it off
because of a missing row would be a lie about a running site.

## Stack

- Astro 5, SSR, `output: 'server'`
- Cloudflare **Workers** + D1 (`garage-db`, binding `DB`) + R2 (`garage-images`,
  binding `MEDIA`). Not Pages: Pages cannot serve a wildcard custom domain, and
  every site here is a hostname. `wrangler.pages.toml` is the old config, kept
  for rollback — and because `wrangler pages dev` is the only local runtime
  that honours the Host header.
- `imageService: 'passthrough'` — sharp does not build for workerd, and
  nothing here uses `<Image>`
- `security.checkOrigin: false` — there are no cookies and no sessions, so the
  check guards nothing and 403s a plain `fetch(url, {method:'DELETE'})`

## Commands

```bash
npm run dev                      # astro dev on :4500, D1 via platformProxy
npm run preview                  # build + the real workerd runtime
npm run db:local                 # apply schema.sql locally
npm run seed:local               # two invented sites, so the gallery is not empty
npx wrangler d1 execute garage-db --local --file=./migrations/000N_x.sql
npm run deploy                   # build + wrangler deploy
npm test                         # runs the homepage's own JavaScript
npx wrangler deploy -c wrangler.staging.toml   # a separate worker, own URL
```

**`npm test` is the one that matters and it is not optional.** Everything else
here reads served HTML, which a runtime error in a page script sails straight
past: the markup is perfect and the page is simply dead. A renamed variable
left a ReferenceError in the hero and shipped twice before anybody noticed a
black rectangle. `test/home.test.mjs` pulls the script out of the live page,
runs it against a stubbed DOM and fetch, and asserts a usable request comes
out. It takes a `BASE`, so point it at production after deploying.

**Staging.** `wrangler.staging.toml` is a second Worker with no routes, sharing
production's D1 and R2. It would answer on `garage-staging.ben-6a6.workers.dev`
except that workers.dev is disabled on the account — Cloudflare returns 1042 —
so the current way to show somebody a change is to render the pages locally and
publish them to a garage site. `launch.garage.co.nz` is that, noindexed, and is
itself a reasonable demonstration that the product works.

**Verify in the workerd runtime, not just `astro dev`.** The sharp/`detect-libc`
bundle failure and the cross-origin 403 on `DELETE` both only appeared there.

**`wrangler dev` ignores the Host header.** It serves every request as
`localhost`, so every site looks like the apex and host routing appears broken
when it is not. Pin it with `wrangler dev --host <slug>.garage.co.nz` to test a
site, and read `siteSlugFromHost` for what production actually sees.

Local subdomains work without touching `/etc/hosts`: `raglan.localhost:4500`
resolves in every current browser, and `siteSlugFromHost` understands it.

## History

Two products preceded this one in this repo. The agent-first car marketplace is
tagged `v2-car-marketplace` and on `car-marketplace-v2-archive`; an earlier
marketplace is on `car-marketplace-archive`. The site-builder — the one with the
thirty renderers, plus the `garage-sites`, `garage-email` and `garage-robots`
workers — is tagged `v1-site-builder` and on `site-builder-archive`.
