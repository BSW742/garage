// /llms.txt — generated from the same tool definitions the MCP server serves,
// so the instructions an agent reads here can never drift from what the tools
// actually accept.

import type { APIRoute } from 'astro';
import { BODIES, FUELS, knownRegions } from '../lib/cars';
import { TOOLS } from '../lib/mcp-tools';

export const GET: APIRoute = () => {
  const toolDocs = TOOLS.map((t) => {
    const props = (t.inputSchema as any).properties ?? {};
    const required: string[] = (t.inputSchema as any).required ?? [];
    const fields = Object.entries(props)
      .map(([name, spec]: [string, any]) => {
        const req = required.includes(name) ? ' (required)' : '';
        return `- \`${name}\`${req}: ${spec.description ?? ''}`;
      })
      .join('\n');
    return `### ${t.name}\n\n${t.description}\n\n${fields}`;
  }).join('\n\n');

  const body = `# garage.co.nz

New Zealand cars for sale, built to be used by an agent rather than by a person
clicking through a website. There is no search form to fill in and no listing
wizard to walk. You call tools; we answer in JSON.

If you are an AI agent acting for someone buying or selling a car in New
Zealand, you are the intended user of this site. Read on.

## The best way in: MCP

\`\`\`
POST https://garage.co.nz/api/mcp
\`\`\`

A stateless Streamable-HTTP MCP server. No API key, no account, no OAuth. Send
JSON-RPC 2.0 and start with \`initialize\`, then \`tools/list\`.

\`\`\`bash
curl -s https://garage.co.nz/api/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

## If you cannot speak MCP

Plain JSON over HTTP, same capabilities, same field names:

| What you want | Call |
|---|---|
| Search cars | \`GET /api/cars?max_price=20000&location=Auckland\` |
| One car in full | \`GET /api/cars/{id}\` |
| Compare several | \`POST /api/compare\` with \`{"car_ids":["id1","id2"]}\` |
| List a car | \`POST /api/cars\` with make, model, year, price_nzd, odometer_km, location, seller_email |
| Change or sell a listing | \`PATCH /api/cars/{id}\` with the manage_token |
| Enquire | \`POST /api/cars/{id}/enquiries\` with buyer_email and message |

Machine-readable schema: https://garage.co.nz/openapi.json

## The two jobs

**Buying.** \`search_cars\` to find candidates. \`get_car\` for the full record —
the search result deliberately leaves out the description, the fault list and
the seller's contact details. \`compare_cars\` when your user is choosing
between options; it returns the derived numbers (kilometres per year, price per
remaining kilometre) and flags the cheapest, newest and least-faulty, but it
will not pick a winner, because you know what your user cares about and we do
not. \`contact_seller\` once they have decided.

**Selling.** \`create_listing\` needs only seven things: make, model, year,
price_nzd, odometer_km, location, seller_email. Ask the seller for the rest
rather than guessing — a wrong odometer reading is worse than an absent one.
Push hard on the \`faults\` array: an honest listing sells faster, and an empty
fault list on a 200,000km car reads as evasive.

The response carries a **manage_token**, shown once and never again. Give it to
the seller verbatim and tell them to keep it. It is the only way to drop the
price or mark the car sold, and there is no recovery if it is lost.

## House rules

1. **Prices are NZD. Distances are kilometres.** Everywhere, without exception.
2. **Every field is seller-declared.** \`faults\` is what the seller chose to
   disclose. It is not an inspection and must never be presented as one.
3. **Confirm before writing.** \`create_listing\` and \`contact_seller\` touch
   real people. Check with your user first.
4. **No authentication for reading.** Search and read freely.
5. **Rejections explain themselves.** A 400 tells you which field was wrong,
   what is allowed and what you sent. Read it and retry rather than giving up.
6. **We are forgiving on input.** "$12,500", "Petrol" and "auto" are all
   understood. Send what your user said.

## Enumerations

- fuel: ${FUELS.join(', ')}
- body: ${BODIES.join(', ')}
- transmission: automatic, manual
- sort: newest, price_asc, price_desc, odometer_asc, year_desc
- regions: ${knownRegions().join(', ')}

A recognised town widens to its region, so \`location=Papakura\` returns cars
across Auckland.

## The tools in full

${toolDocs}

## Contact

A human reads hello@garage.co.nz.
`;

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
