# garage.co.nz

Websites that agents build in conversation.

A person hands over the address of the website they already have. Their
assistant reads it, rebuilds it properly, and it is live at
`<name>.garage.co.nz` seconds later. No account, no API key, no DNS, no
hosting provider, no deploy step.

The homepage asks for one thing, because the hardest sentence in the whole
process is describing your own business to an empty chat box — and almost
every site built here so far was a rebuild of one that already existed.

```
Show us your website.   [ yourbusiness.co.nz ]  [ Rebuild it ]
```

`POST /api/rebuild` records the address and writes back the request to paste
into ChatGPT or Claude, with their domain and target hostname already in it.
Garage never fetches the site itself — the assistant does the reading.

Building from nothing still works exactly as it did; it is simply not what the
front page leads with.

## Connect an agent

```
https://garage.co.nz/api/mcp
```

Stateless Streamable HTTP, JSON-RPC 2.0, no authentication.

For a person: [garage.co.nz](https://garage.co.nz) hands you a request to paste
into ChatGPT or Claude, and that assistant walks you through connecting itself.
It reads [garage.co.nz/connect](https://garage.co.nz/connect) first, which is
the maintained copy of the setup steps.

| Client | How |
|---|---|
| Claude Code | `claude mcp add --transport http garage https://garage.co.nz/api/mcp` |
| Claude desktop / web | Settings → Connectors → Add custom connector → paste the URL |
| ChatGPT | Plugins → + → Add custom MCP server → paste the URL, no authentication |

```bash
curl -s https://garage.co.nz/api/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

| Tool | Does |
|---|---|
| `create_site` | Claims `<name>.garage.co.nz`. Returns the edit key, once. |
| `set_page` | Puts HTML at a path. Live immediately. |
| `get_site` | What pages a site has. |
| `get_page` | The markup back, so you can edit it. |
| `delete_page` | Removes one page. |
| `update_site` | Title, description, offline, new key. |

Rebuilding a real website needs five more:

| Tool | Does |
|---|---|
| `upload_asset` | Stores an image, stylesheet, font or document permanently. Returns its URL. |
| `list_assets` | What a site has stored, with URLs and sizes. |
| `set_pages` | Writes up to 20 pages at once. All of them, or none. |
| `preview_site` | A shareable link to the staged draft, before it goes live. |
| `restore_version` | Undo. Every overwrite keeps what was there. |

And five that run a prize wheel:

| Tool | Does |
|---|---|
| `create_spin_to_win` | A wheel that collects an email and hands back a code. |
| `configure_spin_to_win` | Change the prizes, the wording, or pause it. |
| `get_spin_to_win_entries` | Who entered, what they won, whether it is claimed. |
| `get_spin_to_win_stats` | Spins, addresses, redemption rate, odds against outcomes. |
| `disable_spin_to_win` | Pauses by default; deletes only if asked. |

The draw happens on the server against published odds, the wheel prints those
odds, every slice is a prize, and garage never emails the addresses it
collects. Those four are promises made in writing on somebody's website.

## Or plain JSON

| Want | Call |
|---|---|
| Claim a name | `POST /api/sites` |
| See a site | `GET /api/sites/{slug}` |
| Write a page | `POST /api/sites/{slug}/pages` |
| Read a page | `GET /api/sites/{slug}/pages?path=/about` |
| Delete a page | `DELETE /api/sites/{slug}/pages?path=/old&edit_key=...` |
| Site settings | `PATCH /api/sites/{slug}` |

Schema: [`/openapi.json`](https://garage.co.nz/openapi.json).
Written out for a model: [`/llms.txt`](https://garage.co.nz/llms.txt).

## The edit key

Pick a phrase you will remember. Next month, in a fresh chat with any agent,
*update my site, the key is flat white tuesday* is the whole login.

Keys are stored only as a SHA-256 hash. There is no reset and no recovery, and
nobody here can look yours up. That is the trade for having no account.

## Local

```bash
npm install
npm run db:local && npm run seed:local
npm run dev
```

Then `npm run build && npm run preview` to check it in the Cloudflare runtime,
which is not the same thing as `astro dev`.

Developer notes are in [CLAUDE.md](./CLAUDE.md).
