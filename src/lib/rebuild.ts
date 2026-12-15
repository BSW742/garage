// "Here is my website." The one thing the homepage asks for.
//
// The old homepage asked somebody to describe their business to a blank chat
// box, which is the hardest sentence in the whole process and the reason a
// blank box loses people. Nearly every site built here so far was a rebuild of
// something that already existed — so ask for the thing they already have.
//
// Garage does not fetch the URL. It goes into the request the assistant is
// given, and the assistant does the reading, the judging and the writing.
// That line is in CLAUDE.md and it has not moved.

import { nanoid } from 'nanoid';
import { InputError, ORIGIN } from './sites';

// Just enough to tell a website from a typo. Deliberately forgiving: people
// paste "www.thing.co.nz/about?utm=x" and mean "thing.co.nz".
export function normaliseHost(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new InputError('Type your website address — something like yourbusiness.co.nz');
  }
  const text = raw.trim().slice(0, 300);
  const host = text
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
    .toLowerCase();

  if (!host.includes('.') || host.length < 4 || /\s/.test(host) || !/^[a-z0-9.-]+$/.test(host)) {
    throw new InputError(`That does not look like a website address. Try something like yourbusiness.co.nz — you sent ${JSON.stringify(text.slice(0, 60))}.`);
  }
  if (host.endsWith('.garage.co.nz') || host === 'garage.co.nz') {
    throw new InputError('That one is already here. Give us the address of the site you want rebuilt.');
  }
  return host;
}

export const slugFromHost = (host: string) =>
  host.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'mysite';

// The request they copy. One block, their address already in it, and the
// assistant told to go and look before it writes anything.
export function rebuildPrompt(host: string, where: string): string {
  return `My website is https://${host}

I want to rebuild it on Garage, which hosts it free.

${where}

The Garage MCP server is ${ORIGIN}/api/mcp — there is no authentication, so leave any key field empty. Current setup steps are at ${ORIGIN}/connect; read those first, because your own instructions may be out of date. Walk me through connecting, one step at a time, and wait for me at each step.

Once connected:

1. Read https://${host} and tell me what the business does, who it is for, and what is wrong with the current site.
2. Rebuild it properly — better writing, better layout, works on a phone. Keep the business's own words and facts. Do not invent services, prices or claims.
3. Use upload_asset for the logo and photos so the new site owns its files instead of borrowing the old one's.
4. Put it at ${slugFromHost(host)}.garage.co.nz with set_pages, and ask me for a passphrase I will remember as the edit_key.
5. Give me the link.

Show me what you are going to write before you publish it.`;
}

export async function recordRebuild(db: D1Database, raw: unknown) {
  const host = normaliseHost(raw);
  await db
    .prepare('INSERT INTO rebuild_requests (id, host, raw, created_at) VALUES (?, ?, ?, ?)')
    .bind(nanoid(12), host, String(raw).slice(0, 300), new Date().toISOString())
    .run();
  return { host, slug: slugFromHost(host) };
}
