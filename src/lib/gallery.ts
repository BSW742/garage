// What appears in the gallery, and on which trade page.
//
// A curated list in the repo rather than a query, for one reason: everything
// else on garage lists itself automatically, and that is exactly what went
// wrong. The gallery filled up with unofficial redesigns of real companies —
// a hospital, an airport, a steel firm — none of whom had been asked. A query
// cannot tell the difference between a site somebody is proud of and a site
// that is somebody else's trademark; a list can, because a person wrote it.
//
// Adding a customer's site here means asking them first. That is the point.

export interface Showcase {
  slug: string;
  name: string;
  trade: string;
  line: string;
  // A real screenshot, in public/gallery/<slug>.jpg.
  shot: string;
}

// Every one of these is a business that does not exist, and says so on its own
// page. They are here so the gallery shows what garage builds without putting
// a real trader's brand in our shop window.
export const SHOWCASE: Showcase[] = [
  { slug: 'flowfix-plumbing',    name: 'Flowfix Plumbing',    trade: 'plumbers',     line: 'Emergency callouts, Hamilton',     shot: '/gallery/flowfix-plumbing.jpg' },
  { slug: 'kauri-and-co',        name: 'Kauri & Co',          trade: 'cafes',        line: 'A corner cafe and its price list', shot: '/gallery/kauri-and-co.jpg' },
  { slug: 'riverbend-physio',    name: 'Riverbend Physio',    trade: 'physio',       line: 'Physio and rehab, Cambridge',      shot: '/gallery/riverbend-physio.jpg' },
  { slug: 'tahi-builders',       name: 'Tahi Builders',       trade: 'builders',     line: 'New builds on the Waikato coast',  shot: '/gallery/tahi-builders.jpg' },
  { slug: 'voltline-electrical', name: 'Voltline Electrical', trade: 'electricians', line: 'Registered sparkies, Te Awamutu',  shot: '/gallery/voltline-electrical.jpg' },
  { slug: 'te-awa-dental',       name: 'Te Awa Dental',       trade: 'clinics',      line: 'A clinic that prices up front',    shot: '/gallery/te-awa-dental.jpg' },
];

export const TRADES = [...new Set(SHOWCASE.map((s) => s.trade))];

export const showcaseUrl = (s: Showcase) => `https://${s.slug}.garage.co.nz`;

// The four trade landing pages. Each one is the homepage argument told to one
// person, with the request pre-written for their job — the thing they would
// otherwise have to think of themselves.
export interface Trade {
  slug: string;
  label: string;
  heading: string;
  lede: string;
  prompt: string;
  featured: string[];
}

export const TRADE_PAGES: Trade[] = [
  {
    slug: 'plumbers',
    label: 'plumbers',
    heading: 'A website for your plumbing business. Just ask.',
    lede: 'Emergency callouts, your service area, your number at the top of the page. Live this afternoon, and you change it by asking.',
    prompt: 'Build a website for my plumbing business in Hamilton. Emergency callouts 24/7, blocked drains, bathrooms and gas fitting. Put my phone number at the top of every page. Call it rapidplumbing.garage.co.nz and use "winter pipes 2026" as the edit key.',
    featured: ['flowfix-plumbing', 'voltline-electrical'],
  },
  {
    slug: 'cafes',
    label: 'cafes',
    heading: 'A website for your cafe. Just ask.',
    lede: 'Your hours, your menu, where you are. The two things people actually search for, and you can change the hours from your phone by asking.',
    prompt: 'Build a website for my cafe in Hamilton. Show our hours, a short menu with prices, and the address. Warm and simple, nothing fancy. Call it cornerstorecafe.garage.co.nz and use "flat white tuesday" as the edit key.',
    featured: ['kauri-and-co', 'te-awa-dental'],
  },
  {
    slug: 'physio',
    label: 'physios',
    heading: 'A website for your clinic. Just ask.',
    lede: 'What you treat, whether you take ACC, and how to book. Live in minutes, updated whenever your hours change.',
    prompt: 'Build a website for my physiotherapy clinic in Cambridge. What we treat, that we are ACC registered and no referral is needed, our hours, and a phone number to book. Calm and professional. Call it riverphysio.garage.co.nz and use "back on your feet" as the edit key.',
    featured: ['riverbend-physio', 'te-awa-dental'],
  },
  {
    slug: 'builders',
    label: 'builders',
    heading: 'A website for your building company. Just ask.',
    lede: 'The work you take on, how you quote, and a number that rings. No photographer, no six-week build, no invoice.',
    prompt: 'Build a website for my building company in Raglan. New builds, renovations and coastal repairs. Say that we give a written fixed price with a start date on it. Solid and plain, no fluff. Call it coastbuild.garage.co.nz and use "fixed price friday" as the edit key.',
    featured: ['tahi-builders', 'flowfix-plumbing'],
  },
];
