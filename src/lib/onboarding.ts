// The request a person copies, and where they paste it.
//
// Shared between the homepage and every trade page so there is one wording to
// maintain. The trade pages pass their own closing line — "build me a website
// for my plumbing business" — which is the whole reason they convert better
// than a blank page: the hardest part of talking to an assistant is knowing
// what to say first.

import { ORIGIN } from './sites';

export const MCP_URL = `${ORIGIN}/api/mcp`;
export const CONNECT_URL = `${ORIGIN}/connect`;

export interface Assistant {
  id: string;
  label: string;
  open: string;
  openLabel: string;
  where: string;
}

export const ASSISTANTS: Assistant[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    open: 'https://chatgpt.com/plugins',
    openLabel: 'Open ChatGPT',
    where: 'In ChatGPT this is added from the Plugins page as a custom MCP server. If you cannot find that option, tell me so plainly rather than guessing — it depends on my plan, and on a work account it depends on my administrator.',
  },
  {
    id: 'claude',
    label: 'Claude',
    open: 'https://claude.ai/settings/connectors',
    openLabel: 'Open Claude',
    where: 'In Claude this is added under Settings, Connectors, as a custom connector.',
  },
  {
    id: 'other',
    label: 'Something else',
    open: '',
    openLabel: '',
    where: `If you support MCP, connect to it as a Streamable HTTP server. If you do not, say so, and use the plain JSON API described at ${ORIGIN}/llms.txt instead — you can build and publish a whole website with nothing but HTTP requests.`,
  },
];

// `ask` is what the person wants built. Left empty on the homepage, because
// somebody who has not decided yet should not be made to pick from a list;
// filled in on a trade page, where we already know.
export function request(a: Assistant, ask?: string): string {
  return `I want to connect you to Garage so we can build, publish and manage websites together.

The MCP server address is ${MCP_URL}

Before you answer, read ${CONNECT_URL} — it has the current setup steps, and your own instructions for this may be out of date.

${a.where}

Please guide me through connecting it, one step at a time. There is no authentication — leave any token or key field empty. Wait for me to finish each step before moving on to the next.

Once we are connected, check it worked by retrieving the existing site "raglan" with get_site. Do not modify it.

${ask ? `Then build this:\n\n${ask}` : 'Then tell me which Garage tools you can see, and ask me what website I would like to build.'}`;
}
