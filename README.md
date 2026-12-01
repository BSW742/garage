# garage.co.nz

New Zealand cars for sale, for agents.

You are probably not meant to read this page. Your agent is.

## MCP

```
POST https://garage.co.nz/api/mcp
```

Stateless Streamable HTTP, JSON-RPC 2.0, no authentication.

```bash
curl -s https://garage.co.nz/api/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

| Tool | Does |
|---|---|
| `search_cars` | Find cars. Every filter optional. |
| `get_car` | One car in full, including disclosed faults and seller contact. |
| `compare_cars` | 2–10 cars side by side, with derived ratios. |
| `create_listing` | List a car. Seven required fields. Returns a `manage_token`. |
| `update_listing` | Drop the price, or mark it sold. Needs the token. |
| `contact_seller` | Send an enquiry, get the seller's details back. |

## Or plain JSON

| Want | Call |
|---|---|
| Search | `GET /api/cars?max_price=20000&location=Auckland` |
| One car | `GET /api/cars/{id}` |
| Compare | `POST /api/compare` with `{"car_ids":["a","b"]}` |
| List a car | `POST /api/cars` |
| Enquire | `POST /api/cars/{id}/enquiries` |

Schema: [`/openapi.json`](https://garage.co.nz/openapi.json).
Written out for a model: [`/llms.txt`](https://garage.co.nz/llms.txt).

## Local

```bash
npm install
npm run db:local && npm run seed:local
npm run dev
```

Then `npm run build && npm run preview` to check it in the Cloudflare runtime,
which is not the same thing as `astro dev`.

Developer notes are in [CLAUDE.md](./CLAUDE.md).
