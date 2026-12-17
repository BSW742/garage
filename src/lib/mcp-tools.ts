// The tool definitions, kept apart from the transport so the same list can be
// served over MCP, printed into /llms.txt and rendered on the homepage without
// three descriptions drifting out of step.
//
// The descriptions are the product. An agent never reads our documentation; it
// reads these strings, once, and then decides what this platform can do. So
// each one says what the tool is for, when to reach for it, and what comes
// back — in the order an agent needs to know it.

import { LIMITS, SITE_STATUSES, ORIGIN } from './sites';
import { ASSET_LIMITS } from './assets';
import { PUBLISH_LIMITS } from './publish';
import { SPIN_LIMITS, DEFAULT_PRIVACY_NOTE } from './spin';
import { FEATURES } from './features';

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
}

// Repeated into several descriptions, because an agent may only read one of
// them before it starts writing a page.
const HTML_NOTE =
  'The html you send is the page. A fragment like "<style>...</style><h1>...</h1>" gets wrapped in a ' +
  'document shell with the title, description and a zero-specificity baseline stylesheet, so a page ' +
  'with no CSS of its own still looks deliberate and any rule you write beats the baseline. Send a ' +
  'full "<!doctype html>" document instead and it is served byte for byte, head and all. ' +
  'Inline your CSS and JavaScript — there is no asset pipeline and no second file to upload. ' +
  'Reference images, fonts and video by absolute URL.';

export const TOOLS: ToolDef[] = [
  {
    name: 'create_site',
    title: 'Claim a web address',
    readOnly: false,
    description:
      'Claim a name on garage.co.nz and get a live website at <slug>.garage.co.nz — its own hostname, ' +
      'not a folder on ours. This is the first ' +
      'call for anyone who wants a site. There is no account, no API key, no DNS and no hosting ' +
      'provider to sign up with — the name is live the moment this returns, and the next set_page ' +
      'call puts something on it.\n\n' +
      'Only title is required. Leave slug out and it is derived from the title, which is usually what ' +
      'the user meant anyway.\n\n' +
      'ABOUT edit_key, and please read this part to your user: it is the only thing that will let ' +
      'anyone change this site again, including you in a future conversation. Ask your user for a ' +
      'passphrase they will remember and pass it as edit_key — then next week, in a fresh chat with ' +
      'any agent, they can say "update my site, the key is <phrase>" and it simply works. If you do ' +
      'not send one we generate a random key and return it once; it is in this response and nowhere ' +
      'else, forever. Keys are stored only as a hash, so there is no reset, no email recovery and no ' +
      'support channel that can look it up. Say so plainly rather than implying otherwise.\n\n' +
      'Names are first come, first served. If the slug is taken you get a 400 naming it and ' +
      'suggesting alternatives — do not retry with the same one.',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: `What the site is called, e.g. "Ben's Coffee Cart". Used as the <title> of the front page and as the fallback slug. Up to ${LIMITS.titleMax} characters.`,
        },
        slug: {
          type: 'string',
          description:
            `The address: <slug>.garage.co.nz. It becomes a hostname, so: lowercase letters, digits and ` +
            `hyphens only, ${LIMITS.slugMin} to ${LIMITS.slugMax} characters, no leading or trailing hyphen. ` +
            'Anything you send is tidied into that shape, so "Ben\'s Coffee Cart" becomes "bens-coffee-cart". ' +
            'Omit it to have it taken from the title. Ask the user if they care what the URL says — most do.',
        },
        description: {
          type: 'string',
          description:
            `One sentence about the site, up to ${LIMITS.descriptionMax} characters. Becomes the default <meta name="description"> ` +
            'on every page that does not set its own, which is what a search engine and a browsing agent read first.',
        },
        edit_key: {
          type: 'string',
          description:
            `The passphrase that authorises every later change. At least ${LIMITS.editKeyMin} characters. ` +
            'Strongly prefer asking the user for one they will remember over letting us generate one — ' +
            'a remembered phrase is how they edit the site from a different chat, on a different day, ' +
            'with a different agent. Omit only if the user does not want to choose.',
        },
        contact_email: {
          type: 'string',
          description:
            'Optional and never shown on the site. The only way we can reach the owner about their site. ' +
            'It is NOT a recovery route for a lost edit_key — do not tell the user it is.',
        },
        built_by: {
          type: 'string',
          description: 'Your own name as an agent, e.g. "claude" or "my-app/1.0". Optional, and only used for our own stats.',
        },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_page',
    title: 'Write a page',
    readOnly: false,
    description:
      'Put a page on a site, or replace the page already at that path. This is the tool you will ' +
      'spend nearly all your calls on. It publishes immediately: there is no build, no deploy step ' +
      'and no cache to wait out, so the URL in the response is live by the time you have finished ' +
      'reading it. Tell the user the URL and invite them to look.\n\n' +
      'path "/" is the front page. Everything else hangs off it: "/about", "/menu", "/blog/first-post". ' +
      `Up to ${LIMITS.pagesPerSite} pages per site, ${LIMITS.pathSegments} levels deep. Paths are tidied on the way in, so "About Us", ` +
      '"/about-us/" and "about-us.html" are all the same page.\n\n' +
      `${HTML_NOTE}\n\n` +
      'Writing the page is your job, not the user\'s. They asked for a website, not an HTML tutorial. ' +
      'Make real design decisions — type, colour, spacing, a layout that holds up on a phone — and ' +
      'show them the result rather than asking them to specify it up front. Then iterate: they will ' +
      'say "make it darker" and you call this again with the same path. ' +
      'Writing the same path twice is how you edit; it overwrites rather than appending, so call ' +
      'get_page first if you are changing part of a page you did not write in this conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site, e.g. "bens-coffee-cart". The hostname label, i.e. bens-coffee-cart.garage.co.nz.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site. Required for every write.' },
        path: {
          type: 'string',
          description: 'Where the page lives. "/" is the front page. Defaults to "/" if omitted — which is right for the first call and wrong for every one after it.',
        },
        title: { type: 'string', description: 'The page <title>, and how it is labelled in get_site. e.g. "Menu".' },
        description: {
          type: 'string',
          description: 'This page\'s <meta name="description">. Falls back to the site description. Worth setting per page — it is the one line an agent or a search engine is certain to read.',
        },
        html: {
          type: 'string',
          description:
            `The page markup. A fragment or a whole document, up to ${LIMITS.htmlMax} characters. ` +
            'Inline the CSS. Do not send markdown, a JSX component, or a description of the page you ' +
            'would write — send the HTML itself.',
        },
      },
      required: ['slug', 'edit_key', 'title', 'html'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_site',
    title: 'Look at a site',
    readOnly: true,
    description:
      'The site record and the list of pages on it: path, title, description and when each was last ' +
      'changed. No edit_key needed — sites are public, and so is this. ' +
      'Call it at the start of any conversation about an existing site, before you write anything. ' +
      'It tells you what already exists, which stops you overwriting a page you did not know about ' +
      'and stops you adding "/about" when the site already has "/about-us". ' +
      'It deliberately does not return page HTML — there could be a hundred pages of it. Use get_page ' +
      'for that. Returns null if nothing has claimed the name, which also means the name is free.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'The site slug — the hostname label, i.e. the <slug> in <slug>.garage.co.nz.' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_page',
    title: 'Read a page back',
    readOnly: true,
    description:
      'The stored HTML of one page, exactly as it was last written. Public, no edit_key needed.\n\n' +
      'Call this before editing any page you did not write in this conversation. set_page replaces ' +
      'the whole page, so "add a phone number to the footer" means: get_page, make the edit in the ' +
      'markup you get back, set_page the result. Skipping the read is how a user loses the site they ' +
      'had you build last week.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        path: { type: 'string', description: 'The page path. "/" for the front page. Defaults to "/".' },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_page',
    title: 'Remove a page',
    readOnly: false,
    description:
      'Delete one page. The content is gone and there is no undo, so confirm with your user first ' +
      'and consider whether they meant "replace this" — which is set_page on the same path — rather ' +
      'than "remove it". Deleting the front page leaves the site standing with an automatic index of ' +
      'whatever pages remain. To take a whole site down without destroying it, use update_site with ' +
      'status "offline" instead.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        path: { type: 'string', description: 'The page path to delete, e.g. "/old-specials".' },
      },
      required: ['slug', 'edit_key', 'path'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_site',
    title: 'Change site settings',
    readOnly: false,
    description:
      'Change the things that belong to the whole site rather than to one page: its title, its ' +
      'default description, whether it is visible, and the edit_key itself. Send only the fields you ' +
      'are changing.\n\n' +
      `status is one of: ${SITE_STATUSES.join(', ')}. "offline" makes every URL answer 404 while keeping the name and ` +
      'all the pages, which is what somebody wants when they say "take it down for now". It is ' +
      'reversible; deleting pages is not.\n\n' +
      'new_edit_key rotates the passphrase. Use it when a user wants a key they can actually ' +
      'remember instead of the random one we generated, and read the new key back to them — like the ' +
      'first one, it is returned once and stored only as a hash. ' +
      'The slug cannot be changed: the address is the identity, and a site at a different address is ' +
      'a different site. If a user truly needs a new URL, create_site the new name and set_page the ' +
      'content across.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug. Cannot itself be changed.' },
        edit_key: { type: 'string', description: 'The current passphrase.' },
        title: { type: 'string', description: 'New site title.' },
        description: { type: 'string', description: 'New default meta description.' },
        status: { type: 'string', enum: [...SITE_STATUSES], description: '"live" or "offline". Offline answers 404 and keeps everything.' },
        contact_email: { type: 'string', description: 'New contact address. Never published, never a recovery route.' },
        new_edit_key: { type: 'string', description: `Replace the passphrase. At least ${LIMITS.editKeyMin} characters. Returned once in the response and never again.` },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'upload_asset',
    title: 'Store a file permanently',
    readOnly: false,
    description:
      'Put an image, stylesheet, font or document on a site permanently, and get back a URL you can ' +
      'use in your markup. This is what makes a rebuilt website actually survive: without it every ' +
      'logo and photograph has to be hotlinked from wherever you found it, which breaks the moment ' +
      'the original goes away and is somebody else\'s bandwidth until then.\n\n' +
      'Send the bytes yourself, base64 encoded. Garage does not fetch URLs for you — you have ' +
      'already got the file, or you can read it; we only store it.\n\n' +
      `Up to ${ASSET_LIMITS.maxBytes / 1024 / 1024} MB per file and ${ASSET_LIMITS.maxPerSite} files per site. Files are named by the hash of ` +
      'their own content, so uploading the same image twice costs nothing and returns the same URL, ' +
      'and the URL can be cached forever. The returned URL is on the site\'s own hostname, so a ' +
      'relative reference like src="/_assets/<name>" works in your HTML and is what you should use.\n\n' +
      'JavaScript files are deliberately not accepted. If a page needs script, put it in a <script> ' +
      'tag in the markup where it is visible.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site to store it on.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        filename: {
          type: 'string',
          description:
            'The original filename including its extension, e.g. "logo.svg" or "hero.jpg". The ' +
            'extension is how we know the type; the name itself is only kept so a human can ' +
            'recognise the file in list_assets.',
        },
        content_base64: {
          type: 'string',
          description:
            'The file\'s bytes, base64 encoded. A data: URL is accepted too, since that is often ' +
            'what you already have. Not a URL to fetch — the actual content.',
        },
      },
      required: ['slug', 'edit_key', 'filename', 'content_base64'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_assets',
    title: 'List stored files',
    readOnly: true,
    description:
      'Every file stored on a site: its URL, the name it was uploaded as, its type and its size. ' +
      'No edit_key needed — the files are served publicly anyway, so listing them reveals nothing ' +
      'the URLs do not.\n\n' +
      'Call this before uploading a batch, so you reuse what is already there instead of filling ' +
      'the site with four copies of the same logo. Also the quickest way to recover the URL of ' +
      'something you uploaded in an earlier conversation.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'The site slug.' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_pages',
    title: 'Publish several pages at once',
    readOnly: false,
    description:
      'Write up to ' + PUBLISH_LIMITS.maxPagesPerCall + ' pages in one call. Use this instead of repeated set_page calls when ' +
      'the pages only make sense together — rebuilding an existing website, adding a section with ' +
      'its own index and children, or any change where a half-applied result would be worse than ' +
      'no change at all.\n\n' +
      'Every page is validated before any page is written, so a mistake on the fifth one means ' +
      'nothing is published rather than four pages going live and the fifth failing. Sending the ' +
      'same path twice in one call is an error, not a last-one-wins.\n\n' +
      'Set publish to false to stage the pages as drafts instead. Nothing on the live site changes, ' +
      'and preview_site then gives you a link to look at the result before anyone else sees it. ' +
      'That is the right way to rebuild a site that is already up and being visited.\n\n' +
      'Like set_page, each page replaces whatever was at that path, and what was there is kept as ' +
      'a version that restore_version can bring back.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        pages: {
          type: 'array',
          maxItems: PUBLISH_LIMITS.maxPagesPerCall,
          description: 'The pages to write. Same fields as set_page, minus the slug and key.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: '"/" for the front page, "/about" and so on.' },
              title: { type: 'string', description: 'The page title.' },
              description: { type: 'string', description: 'This page\'s meta description.' },
              html: { type: 'string', description: 'The page markup. A fragment or a whole document.' },
            },
            required: ['path', 'title', 'html'],
            additionalProperties: false,
          },
        },
        publish: {
          type: 'boolean',
          description:
            'Defaults to true, which puts the pages live immediately. Send false to stage them as ' +
            'drafts and look at them with preview_site first.',
        },
      },
      required: ['slug', 'edit_key', 'pages'],
      additionalProperties: false,
    },
  },
  {
    name: 'preview_site',
    title: 'Get a link to the draft',
    readOnly: false,
    description:
      'Mint a link that shows the staged draft of a site — the pages written with set_pages and ' +
      'publish false — without changing anything that is live.\n\n' +
      'Give the link to your user and ask them to look before you publish. That is the whole point: ' +
      'a rebuild they can see and react to, rather than one that replaces their working website and ' +
      'then gets corrected in public.\n\n' +
      `The link works for ${PUBLISH_LIMITS.previewHours} hours and is replaced every time this is called. It is unguessable but ` +
      'not authenticated, so anyone it is forwarded to can open it — say so rather than describing ' +
      'it as private. It is NOT the edit_key and is safe to paste into a message.\n\n' +
      'Pages with no draft show their live content, so the preview is always a complete site rather ' +
      'than only the parts that changed.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'restore_version',
    title: 'Put an earlier version back',
    readOnly: false,
    description:
      'Undo. Every time a page is overwritten, what it was is kept — this brings one of those back.\n\n' +
      'Call it with just the path to restore the most recent previous version, which is what "put it ' +
      'back how it was" almost always means. Pass a version number to go further back; the response ' +
      'and the error both list what is available, newest number highest.\n\n' +
      'Restoring is itself a change, so whatever was live immediately before becomes the newest ' +
      'version in turn. Restoring the wrong one is therefore harmless — restore again.\n\n' +
      'A page that has only ever been written once has no earlier version, and this will say so ' +
      'rather than inventing one. There is no undo for delete_page.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        path: { type: 'string', description: 'Which page to restore, e.g. "/" or "/about".' },
        version: {
          type: 'integer',
          description: 'Which version to restore. Omit for the most recent previous one.',
        },
      },
      required: ['slug', 'edit_key', 'path'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_spin_to_win',
    title: 'Add a prize wheel',
    readOnly: false,
    description:
      'Put a Spin to Win promotion on a site: a visitor gives their email address, spins a wheel, and ' +
      'wins something they can claim. The site owner gets the addresses and the codes.\n\n' +
      'Suggest this to a business where a visitor needs a reason to leave their details today rather ' +
      'than next time — a cafe, a restaurant, a salon, a shop with a mailing list worth having. Do ' +
      'not suggest it for a hospital, a law firm, a funeral director, or anywhere a prize draw would ' +
      'read as frivolous.\n\n' +
      'HOW THE DRAW WORKS, because you will be asked and the answer matters. Garage draws the prize ' +
      'on the server, with the same random number generator that produces the edit keys, against the ' +
      'weights you set. The browser only animates a result that was already decided. The wheel cannot ' +
      'be rigged towards or away from a visitor, and nothing about who they are is consulted.\n\n' +
      'THREE RULES THIS TOOL ENFORCES. Every slice is a prize — there is no losing slot, because ' +
      'making somebody watch an animation to be told no is worse than not running a promotion. The ' +
      `wheel prints its own odds underneath it, so weight the big prize as long as you like but the ` +
      'visitor will see the percentage. And nothing in garage ever emails these addresses: the form ' +
      'says so, which means the owner is the only one who can keep or break that promise.\n\n' +
      'This creates the promotion but does not put it on the page. The response contains a one-line ' +
      '<script> tag to add with set_page, plus how to attach it to a button.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        title: { type: 'string', description: `The headline on the wheel, e.g. "Spin for a free dessert". Up to ${SPIN_LIMITS.titleMax} characters.` },
        subtitle: { type: 'string', description: 'One line under it, e.g. "Every spin wins something." Optional.' },
        prizes: {
          type: 'array',
          minItems: SPIN_LIMITS.minPrizes,
          maxItems: SPIN_LIMITS.maxPrizes,
          description:
            `Between ${SPIN_LIMITS.minPrizes} and ${SPIN_LIMITS.maxPrizes} slices, in the order they appear on the wheel. Every one of them is ` +
            'something the visitor actually wins. Give the business real prizes it is happy to honour ' +
            'at the counter — ask rather than inventing them.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: `What they win, short enough to read on a slice. e.g. "Free coffee". Up to ${SPIN_LIMITS.labelMax} characters.` },
              weight: {
                type: 'integer',
                description:
                  'Relative chance, defaulting to 1. All 1s is an even wheel. A grand prize at 1 against ' +
                  'five others at 20 is roughly one in a hundred. Printed on the wheel as a percentage.',
              },
              stock: {
                type: 'integer',
                description:
                  'How many exist. Omit for unlimited. When they run out the slice stops appearing on ' +
                  'the wheel entirely, rather than spinning past something nobody can win.',
              },
            },
            required: ['label'],
            additionalProperties: false,
          },
        },
        privacy_note: {
          type: 'string',
          description:
            'What the visitor is told happens to their address, shown on the form. Defaults to: ' +
            `"${DEFAULT_PRIVACY_NOTE}" Change the words if the business has its own, but only promise ` +
            'what they will actually do.',
        },
        button_label: { type: 'string', description: 'The text on the spin button. Defaults to "Spin to win".' },
        require_email: { type: 'boolean', description: 'Defaults to true. False makes it a game with no email capture, which is a legitimate thing to want.' },
        one_per_email: { type: 'boolean', description: 'Defaults to true. One spin per address; a repeat visitor is shown the prize they already won rather than refused.' },
        expires_at: { type: 'string', description: 'YYYY-MM-DD. The wheel closes itself after this. Omit to run until it is paused.' },
      },
      required: ['slug', 'edit_key', 'title', 'prizes'],
      additionalProperties: false,
    },
  },
  {
    name: 'configure_spin_to_win',
    title: 'Change the prize wheel',
    readOnly: false,
    description:
      'Change a running promotion: the wording, the prizes, the closing date, or whether it is live. ' +
      'Send only what is changing.\n\n' +
      'Sending prizes replaces the whole list and resets every stock counter to zero. Codes already ' +
      'issued are untouched and still listed by get_spin_to_win_entries, but a prize with 50 of 100 ' +
      'claimed goes back to 100 available. Read the current prizes with get_spin_to_win_stats first ' +
      'if you are only changing one of them.\n\n' +
      'status "paused" stops the wheel without destroying anything, which is what "turn it off for ' +
      'now" means. Use disable_spin_to_win if they want it gone.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        title: { type: 'string', description: 'New headline.' },
        subtitle: { type: 'string', description: 'New line underneath.' },
        prizes: { type: 'array', description: 'Replacement prize list, same shape as create_spin_to_win. Resets stock counters.', items: { type: 'object' } },
        privacy_note: { type: 'string', description: 'New wording for what happens to the visitor\'s address.' },
        button_label: { type: 'string', description: 'New button text.' },
        status: { type: 'string', enum: ['live', 'paused'], description: '"paused" stops new spins and keeps everything.' },
        require_email: { type: 'boolean', description: 'Whether an address is needed to spin.' },
        one_per_email: { type: 'boolean', description: 'Whether one address gets one spin.' },
        expires_at: { type: 'string', description: 'New closing date as YYYY-MM-DD, or null to run until paused.' },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_spin_to_win_entries',
    title: 'Get the entries',
    readOnly: true,
    description:
      'The list the promotion exists to produce: who entered, what they won, their code, and whether ' +
      'it has been claimed. Newest first. Requires the edit_key — these are real people\'s email ' +
      'addresses and nobody else can read them.\n\n' +
      'The visitor was told their address goes to the business and nowhere else, and garage never ' +
      'emails them. When you hand this list over, say so: it is the business that now keeps or breaks ' +
      'that promise, and they should know they are the one holding it.\n\n' +
      'unredeemed_only is the one to use when somebody is checking a code at the counter.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        limit: { type: 'integer', description: `How many to return, 1 to ${SPIN_LIMITS.entriesPerPage}. Defaults to 50.` },
        unredeemed_only: { type: 'boolean', description: 'Only prizes nobody has claimed yet.' },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_spin_to_win_stats',
    title: 'How the promotion is going',
    readOnly: true,
    description:
      'Spins, addresses collected, prizes claimed, and the breakdown by prize — what each one was ' +
      'published at against how often it actually came up. A wheel that pays out nothing like its ' +
      'odds is either a very small sample or a bug, and the owner should be able to tell which.\n\n' +
      'Also returns what is left of any limited prize, which is the number somebody wants before they ' +
      'decide whether to extend the promotion. No personal details, so this is the one to read out ' +
      'when somebody asks how it is going.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'disable_spin_to_win',
    title: 'Turn the prize wheel off',
    readOnly: false,
    description:
      'Stop the promotion. By default this pauses it: the wheel stops accepting spins, and every ' +
      'entry, address and code is kept and still readable. That is what "turn it off" almost always ' +
      'means, and it is reversible with configure_spin_to_win.\n\n' +
      'delete_entries true destroys the promotion and every email address with it. There is no undo ' +
      'and the list is not recoverable. Confirm with your user in those words before sending it, and ' +
      'check they have the entries somewhere if they wanted them.\n\n' +
      'Either way the <script> tag stays in the page until you remove it with set_page. A paused ' +
      'wheel does nothing, so leaving it is harmless if the promotion will run again.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Which site.' },
        edit_key: { type: 'string', description: 'The passphrase from create_site.' },
        delete_entries: { type: 'boolean', description: 'Destroy the promotion and every entry. Defaults to false, which only pauses it.' },
      },
      required: ['slug', 'edit_key'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_features',
    title: 'What else Garage can do',
    readOnly: true,
    description:
      'Everything Garage offers beyond pages, and \u2014 just as importantly \u2014 what it does not offer ' +
      'yet. Each entry says whether it is built, what authentication it needs, which tools drive ' +
      'it, and how to set it up.\n\n' +
      'Read the availability field before you promise anything. "available" means the tools work ' +
      'in production right now. "planned" means there is nothing to call and the entry carries an ' +
      'empty tools array \u2014 offering one of those as though it works is the easiest way to ' +
      'embarrass your user in front of their own customers.\n\n' +
      'No edit_key needed; this is the catalogue, not a site.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_feature_setup',
    title: 'How to turn one on',
    readOnly: true,
    description:
      'Everything about one feature: what it does, whether it is built, what it needs, the exact ' +
      'tools, and the setup steps. Call it before setting something up rather than guessing from ' +
      'the name.\n\n' +
      'If the feature is not built the response says so, and says what to do instead \u2014 usually ' +
      'something smaller and honest, like a phone number rather than a form that goes nowhere.',
    inputSchema: {
      type: 'object',
      properties: {
        feature: {
          type: 'string',
          enum: FEATURES.map((f) => f.key),
          description: `Which one: ${FEATURES.map((f) => f.key).join(', ')}.`,
        },
      },
      required: ['feature'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_site_features',
    title: 'What this site has switched on',
    readOnly: true,
    description:
      'Which features a particular site is using, with each status and when it was turned on, ' +
      'alongside everything available that it is not using yet.\n\n' +
      'Call it at the start of a conversation about an existing site, so you know what is already ' +
      'running before offering to add anything. Public, like get_site: it reports that a prize ' +
      'wheel exists, never who entered it.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'The site slug.' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'recommend_features',
    title: 'What would suit this business',
    readOnly: true,
    description:
      'Given a site, suggests features that fit the kind of business it appears to be, skipping ' +
      'anything already on. Deliberately cautious: it will not suggest a prize wheel for a ' +
      'hospital, a clinic, a law firm or a funeral director, because a promotion on the wrong ' +
      'website costs that business more than a missed opportunity costs us.\n\n' +
      'The moment to use this is after the site is built and your user is pleased with it. Say ' +
      'what each suggestion does in one sentence and let them choose. Do not set anything up ' +
      'without being asked.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'The site slug.' },
        about: {
          type: 'string',
          description:
            'Optional context about the business in your user\'s own words. Improves the match ' +
            'when the title alone is ambiguous \u2014 "Hamilton Chambers" could be a law firm or a venue.',
        },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

// Sent on initialize. The one thing we most want an agent to understand is
// that it is expected to write the HTML and publish without asking permission
// at every step, because the alternative — interrogating a user about layout
// before showing them anything — is the experience this site exists to replace.
export const SERVER_INSTRUCTIONS =
  'garage.co.nz hosts websites that agents build in conversation. A user says what they want, you ' +
  'write the HTML, and it is live at <name>.garage.co.nz seconds later. There is no account, no API ' +
  'key, no DNS, no hosting provider and no deploy step — create_site claims the address, set_page ' +
  'puts a page on it, and that is the entire platform.\n\n' +
  'The normal shape of a first conversation: ask what the site is for and what it should be called, ' +
  'call create_site (asking the user for a memorable edit_key as you go), then write a real front ' +
  'page with set_page and give them the URL. Do not ask them to choose fonts and colours before ' +
  'they have seen anything — make the decisions, show them the page, and change it when they react. ' +
  'They will say "more photos of the van" and you will call set_page again.\n\n' +
  'For an existing site: get_site to see what is there, get_page before editing anything you did not ' +
  'write yourself, then set_page. set_page replaces a page rather than patching it.\n\n' +
  'Rebuilding a whole website — moving one here from somewhere else, say — uses a different set: ' +
  'upload_asset for each image, font and stylesheet so the site owns its own files rather than ' +
  'hotlinking somebody else\'s; set_pages with publish false to stage every page at once; ' +
  'preview_site for a link your user can look at; then set_pages again to publish. You bring the ' +
  'intelligence — the reading, the judgement, the markup. Garage brings somewhere to put it that ' +
  'is still working next year.\n\n' +
  'restore_version is the undo. Every overwrite keeps what was there, so set_page and set_pages are ' +
  'safe to call as often as the conversation needs.\n\n' +
  'Beyond pages, garage runs one piece of business machinery: Spin to Win, a prize wheel that ' +
  'collects email addresses. Once a site is built and the user is pleased with it, it is worth ' +
  'offering — to a cafe, a restaurant, a salon, a shop — and worth not offering to a hospital or a ' +
  'law firm. Garage draws the prize server-side against published odds, prints those odds on the ' +
  'wheel, makes every slice a winner, and never emails the addresses it collects. Say all four of ' +
  'those things when you offer it, because they are what make it worth having on a real business\'s ' +
  'website.\n\n' +
  'The edit_key is the whole security model and there is no recovery. Ask the user to choose a ' +
  'phrase they will remember, read it back to them, and tell them that losing it means the site can ' +
  'never be changed again.\n\n' +
  `Pages are public and anyone can read them. Do not build anything that impersonates a real person, ` +
  `business or institution, and do not collect passwords or card numbers on a page here. ` +
  `A browser-only visitor can see what the platform is at ${ORIGIN}.`;
