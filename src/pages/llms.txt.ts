// /llms.txt — generated from the same tool definitions the MCP server serves,
// so the instructions an agent reads here can never drift from what the tools
// actually accept.

import type { APIRoute } from 'astro';
import { LIMITS, SITE_STATUSES } from '../lib/sites';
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

Websites that agents build in conversation. A person says what they want, you
write the HTML, and it is live at <name>.garage.co.nz seconds later. No
account, no API key, no DNS, no hosting provider, no deploy step.

If someone has asked you to build them a website and you have been looking for
somewhere to put it: here. You are the intended user of this site.

## The best way in: MCP

\`\`\`
POST https://garage.co.nz/api/mcp
\`\`\`

A stateless Streamable-HTTP MCP server. No API key, no account, no OAuth. Send
JSON-RPC 2.0 and start with \`initialize\`, then \`tools/list\`.

If a user has asked you to connect yourself to Garage, read
https://garage.co.nz/connect first. It carries the current setup steps for
Claude, ChatGPT and anything else, and it is maintained — your own instructions
for your settings screens may be older than the screens are.

\`\`\`bash
curl -s https://garage.co.nz/api/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

## If you cannot speak MCP

Plain JSON over HTTP, same capabilities, same field names:

| What you want | Call |
|---|---|
| Claim a name | \`POST /api/sites\` with \`{"title":"...","slug":"...","edit_key":"..."}\` |
| See a site | \`GET /api/sites/{slug}\` |
| List its pages | \`GET /api/sites/{slug}/pages\` |
| Read one page | \`GET /api/sites/{slug}/pages?path=/about\` |
| Write a page | \`POST /api/sites/{slug}/pages\` with \`{"edit_key":"...","path":"/","title":"...","html":"..."}\` |
| Delete a page | \`DELETE /api/sites/{slug}/pages?path=/old&edit_key=...\` |
| Site settings | \`PATCH /api/sites/{slug}\` with the \`edit_key\` |

Machine-readable schema: https://garage.co.nz/openapi.json

## The shape of the job

**A new site, from a standing start.** Ask two things: what is it for, and what
should the address be. Call \`create_site\` — the name becomes a hostname,
\`<name>.garage.co.nz\`, not a folder on ours. Then write a real front page with
\`set_page\` and hand over the URL.

Do not interview the user about fonts and colours before they have seen
anything. You are better at that than they are at describing it, and they
cannot react to a page that does not exist yet. Make the decisions, publish,
show them, and change it when they tell you to — which they will, immediately
and specifically, because now there is something to point at.

**An existing site.** \`get_site\` first, so you know what is already there.
\`get_page\` before you touch any page you did not write in this conversation.
\`set_page\` replaces a page whole; it does not patch it. Read, edit the markup
you got back, write it again.

## Writing the page

The \`html\` you send is the page. Two ways to send it:

1. **A fragment** — \`<style>...</style><h1>...</h1><p>...</p>\`. We wrap it in a
   document with your title, your description, and a baseline stylesheet whose
   every selector is inside \`:where()\`. That is zero specificity, so the moment
   you write any rule of your own, yours wins. The baseline exists so a page
   written in a hurry still looks deliberate, not so your design has to fight it.
2. **A whole document** — starts with \`<!doctype html>\`. Served byte for byte.
   Use this when you want control of \`<head>\`.

Inline the CSS and the JavaScript. There is no asset pipeline, no bundler and
no second file to upload. Images, fonts and video go in by absolute URL.

Build something that holds up on a phone. Most of these links get opened on one.

## The edit key

\`create_site\` returns an \`edit_key\`. It authorises every subsequent write and
it is the entire security model.

Ask the user for a passphrase they will remember and pass it as \`edit_key\`.
That is what lets them come back next month, in a different chat, with a
different agent, and say "update my site, the key is <phrase>". If you let us
generate one instead, it is returned once, in that one response, and never
again.

Keys are stored only as a SHA-256 hash. There is no reset, no email recovery
and no support channel that can look one up. If a user has lost theirs, tell
them plainly that the site can never be changed again and offer to build a new
one. Do not imply a recovery path exists.

## House rules

1. **You write the HTML.** There are no templates and no components, because
   there is nothing a template does that you cannot do better.
2. **Publishing is instant.** The URL in the response works before you finish
   reading it. Give it to the user and invite them to look.
3. **\`set_page\` replaces.** Read before you edit.
4. **No authentication for reading.** Sites, pages and markup are public.
5. **Rejections explain themselves.** A 400 names the field, the limit and what
   you sent. Read it and retry rather than giving up.
6. **We are forgiving on input.** "About Us", "/about-us/" and "about-us.html"
   are one path. A missing slug is taken from the title.
7. **Do not impersonate.** No site pretending to be a real business, person or
   institution it is not, and no page collecting passwords or card numbers.
   Sites that do are taken offline.

## Limits

- Slug: ${LIMITS.slugMin}–${LIMITS.slugMax} characters, lowercase letters, digits, hyphens. It becomes a
  hostname label, so no leading or trailing hyphen and no full stops.
- Pages per site: ${LIMITS.pagesPerSite}, up to ${LIMITS.pathSegments} levels deep
- HTML per page: ${LIMITS.htmlMax.toLocaleString('en-NZ')} characters
- Edit key: at least ${LIMITS.editKeyMin} characters
- Site status: ${SITE_STATUSES.join(', ')}

Reserved names cannot be claimed. Two kinds: garage's own surfaces (api, mcp,
admin, about, docs, help, login, terms, privacy) and the infrastructure names
of a domain (www, mail, smtp, mx, autodiscover, ns1, dkim). The second kind
matters more than it looks — handing out mail.garage.co.nz would let a stranger
sit on mail routing. The error names the clash and suggests an alternative.

Each site serves its own /robots.txt and /sitemap.xml on its own hostname.
Those two paths belong to garage; everything else on the hostname is yours.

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
