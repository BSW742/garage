// The feature registry: what Garage can do, what it cannot do yet, and which
// of those a given site has switched on.
//
// One rule governs this file. `availability` is the deployment truth, not the
// roadmap. A feature marked `available` has tools that work in production
// right now; anything else is `planned`, and the tools array is empty because
// there is nothing to call. An agent reading this must never be able to
// promise a shop to somebody on the strength of a table entry.
//
// That is easy to write and easy to erode: the temptation when Forms is
// half-built is to flip it to available so the demo reads better. The test
// for flipping one is whether a stranger's agent could complete the setup
// instructions unaided today.

import { ORIGIN } from './sites';

export type Availability = 'available' | 'planned';

export interface Feature {
  key: string;
  name: string;
  description: string;
  availability: Availability;
  // What the tools need in order to be called at all.
  auth: 'edit_key' | 'owner';
  // Other features that must be on first. Empty for everything in V1.
  requires: string[];
  // Live MCP tools. Empty when availability is 'planned' — see the rule above.
  tools: string[];
  // How an agent turns it on, or what to say when it cannot yet.
  setup: string;
  // Which businesses it suits, used by recommend_features. Null means any.
  suits: string[] | null;
  // Businesses it would be wrong to offer this to, whatever they asked for.
  avoid: string[];
}

export const FEATURES: Feature[] = [
  {
    key: 'spin_to_win',
    name: 'Spin to Win',
    description:
      'A prize wheel on the site that collects an email address and hands back a code to claim at ' +
      'the counter. The draw happens on the server against published odds; the wheel prints those ' +
      'odds; every slice is a prize; and Garage never emails the addresses collected.',
    availability: 'available',
    auth: 'edit_key',
    requires: [],
    tools: [
      'create_spin_to_win', 'configure_spin_to_win', 'get_spin_to_win_entries',
      'get_spin_to_win_stats', 'disable_spin_to_win',
    ],
    setup:
      'Call create_spin_to_win with the site slug, the edit_key, a title and between two and eight ' +
      'prizes. The response contains a one-line <script> tag to add to a page with set_page. Ask ' +
      'the business what it is genuinely happy to hand over at the counter rather than inventing ' +
      'prizes for them.',
    suits: ['cafe', 'restaurant', 'bar', 'salon', 'retail', 'takeaway', 'gym'],
    avoid: ['hospital', 'clinic', 'law', 'accountant', 'funeral', 'school', 'government'],
  },
  {
    key: 'forms',
    name: 'Forms',
    description:
      'Enquiry and contact forms with server-side validation, spam protection, stored submissions ' +
      'and notifications to the business.',
    availability: 'planned',
    auth: 'owner',
    requires: [],
    tools: [],
    setup:
      'Not built yet. Today the honest answer is a mailto: link or a phone number in the page — ' +
      'say that rather than promising a form. Do not generate a <form> that posts to Garage; there ' +
      'is nothing listening and the submission would be lost silently.',
    suits: null,
    avoid: [],
  },
  {
    key: 'shopping_cart',
    name: 'Shopping cart',
    description:
      'Products, variants, stock, a persistent cart and orders, with every price and total ' +
      'calculated on the server.',
    availability: 'planned',
    auth: 'owner',
    requires: [],
    tools: [],
    setup:
      'Not built yet. Do not generate cart or checkout markup — a page that looks like a shop and ' +
      'cannot take an order is worse for the business than no shop at all. Say it is coming and ' +
      'offer a page that lists products with a phone number to order.',
    suits: ['retail', 'takeaway', 'maker', 'gallery'],
    avoid: [],
  },
  {
    key: 'stripe_payments',
    name: 'Stripe payments',
    description:
      'Card payments into the business\'s own Stripe account, with Garage never holding the money ' +
      'and never seeing the card details.',
    availability: 'planned',
    auth: 'owner',
    requires: ['shopping_cart'],
    tools: [],
    setup:
      'Not built yet, and it depends on the shopping cart which is also not built. Never generate ' +
      'a payment form, a card field, or anything that asks a visitor for card details on a Garage ' +
      'page — that is the one thing on this platform that could cost somebody real money.',
    suits: [],
    avoid: [],
  },
];

export const FEATURE_BY_KEY = new Map(FEATURES.map((f) => [f.key, f]));

export const availableFeatures = () => FEATURES.filter((f) => f.availability === 'available');

// What an agent is told about one feature, including whether this particular
// site has it switched on.
export function describeFeature(f: Feature, enabled?: { status: string; enabled_at: string } | null) {
  return {
    feature: f.key,
    name: f.name,
    description: f.description,
    availability: f.availability,
    ...(f.availability === 'planned'
      ? { not_yet: 'This is not built. Do not offer it as though it works.' }
      : {}),
    enabled: Boolean(enabled),
    status: enabled?.status ?? null,
    enabled_at: enabled?.enabled_at ?? null,
    authentication:
      f.auth === 'edit_key'
        ? 'The site edit_key is enough.'
        : 'Requires a verified site owner, not just the edit_key. Business data and money are not ' +
          'reachable with a passphrase that may have been shared.',
    requires: f.requires,
    tools: f.tools,
    setup: f.setup,
  };
}

// Suggestions for a site, based on what it appears to be. Deliberately
// conservative: a wrong recommendation on somebody's hospital website costs
// more than a missed one on a cafe.
export function recommendFor(
  text: string,
  enabledKeys: Set<string>,
): { feature: string; reason: string; setup_tool: string | null; availability: Availability }[] {
  const haystack = text.toLowerCase();
  const hits = (words: string[]) => words.some((w) => haystack.includes(w));

  const out = [];
  for (const f of FEATURES) {
    if (enabledKeys.has(f.key)) continue;
    if (f.avoid.length && hits(f.avoid)) continue;
    if (f.suits && !hits(f.suits)) continue;

    out.push({
      feature: f.key,
      reason:
        f.key === 'spin_to_win'
          ? 'Give visitors a reason to leave an email address today rather than next time.'
          : f.key === 'forms'
            ? 'Capture enquiries without publishing an email address for scrapers to find.'
            : f.key === 'shopping_cart'
              ? 'Sell directly from the site instead of over the phone.'
              : 'Take card payments into the business\'s own account.',
      setup_tool: f.availability === 'available' ? f.tools[0] ?? null : null,
      availability: f.availability,
    });
  }
  return out;
}

// Appended to create_site and get_site responses, so an agent finds out what
// else is possible at the moment it is most useful — just after it has built
// something and the user is pleased.
export function nextSteps(enabledKeys: Set<string>, siteText: string) {
  const recs = recommendFor(siteText, enabledKeys).filter((r) => r.availability === 'available');
  if (!recs.length) return {};
  return {
    recommended_features: recs,
    recommendation_note:
      'Offer these once the site is built and your user is pleased with it, not before. Say what ' +
      'each one does in a sentence and let them decide. Everything listed here works today; call ' +
      `list_features for the full picture, including what is still being built. ${ORIGIN}/developers`,
  };
}
