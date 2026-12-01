# garage.co.nz

New Zealand cars for sale, built for agents.

The premise: nobody goes to a marketplace site to browse cars any more. They
ask their agent, and the agent needs somewhere to go. This is that somewhere.
Agents are the intended users — a person landing in a browser is the edge case,
and the HTML is a courtesy, not the product.

## The interface, in order of preference

1. **MCP** — `POST /api/mcp`. Stateless Streamable HTTP, JSON-RPC 2.0, no auth.
   Six tools: `search_cars`, `get_car`, `compare_cars`, `create_listing`,
   `update_listing`, `contact_seller`.
2. **Plain JSON** — `/api/cars`, `/api/cars/{id}`, `/api/compare`,
   `/api/cars/{id}/enquiries`. For agents that can only fetch a URL.
3. **HTML** — `/` and `/cars/{id}`. Where an agent sends a human to look at
   photographs.

All three are thin wrappers over `src/lib/cars.ts`. Add a capability there and
it shows up everywhere at once.

## Rules that are load-bearing

1. **One source of truth for tool descriptions.** `src/lib/mcp-tools.ts` feeds
   the MCP server, `/llms.txt` and `/openapi.json`. Never write a tool
   description in two places — it will drift, and the description *is* the
   documentation an agent reads.
2. **Forgiving in, brutal out.** Accept `"$12,500"`, `"Petrol"`, `"auto"`.
   Reject with a message naming the field, the allowed values and what was
   actually sent. An agent gets one shot at understanding a 400.
3. **Bad tool input is `isError: true`, not a JSON-RPC error.** A JSON-RPC
   error is invisible to the model; `isError` content comes back as something
   it can read and correct from.
4. **The meta description is the instruction channel.** A browsing agent
   reliably reads `<meta name="description">` and unreliably reads the body.
   The important instruction goes there.
5. **`manage_token` is returned once and never again.** It is excluded from
   every read path. There is no recovery if it is lost — say so rather than
   inventing one.
6. **NZD and kilometres, everywhere.** No exceptions, no unit fields.
7. **`faults` is seller disclosure, not an inspection.** Every surface that
   shows it says so. Do not let that framing slip.

## Stack

- Astro 5, SSR, `output: 'server'`
- Cloudflare Pages + D1 (`garage-db`, binding `DB`)
- `imageService: 'passthrough'` — sharp does not build for workerd, and
  nothing here uses `<Image>`

## Commands

```bash
npm run dev                      # astro dev on :4500, D1 via platformProxy
npm run build && npm run preview # the real workerd runtime on :8788
npm run db:local                 # apply schema.sql locally
npm run seed:local               # five invented cars to search against
npm run deploy                   # build + wrangler pages deploy
```

**Verify in the workerd runtime, not just `astro dev`.** The two differ: the
sharp/`detect-libc` bundle failure only appeared under `wrangler pages dev`.

## History

The car marketplace before this one is on the `car-marketplace-archive`
branch. The site-builder product that occupied this repo in between is tagged
`v1-site-builder` and on the `site-builder-archive` branch — including the
`garage-sites`, `garage-email` and `garage-robots` workers, which were torn
down when this version shipped.
