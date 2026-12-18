// Run the homepage's script for real and assert the one thing it has to do.
//
// This exists because a renamed variable once left a ReferenceError in the
// hero script and it reached production twice. Every other check in this repo
// reads served HTML, which a runtime error in an inline script sails straight
// past — the markup is perfect, the page is simply dead.
//
// The page now has exactly one job: take a website address and hand back a
// request to paste into an assistant. So: pull the script out of the live
// page, stub the DOM and fetch, submit the form, and assert a usable request
// comes out the other side with their address in it.
//
//   npm test
//   BASE=https://garage.co.nz npm test

import vm from 'node:vm';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';
// The demo took the front page; the real homepage lives at /start.
const html = await (await fetch(BASE + '/start', { headers: { Host: 'garage.co.nz' } })).text();

// Astro bundles and minifies component scripts, so variable names are gone.
// String literals survive, so the script is found by what it says.
const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const source = scripts.find((s) => s.includes('/api/rebuild'));
if (!source) {
  console.log('  FAIL could not find the homepage script in the served HTML');
  process.exit(1);
}

function makeEl(id = '') {
  const listeners = {};
  const classes = new Set();
  return {
    id, _text: '', hidden: false, value: '', href: '', dataset: {}, disabled: false,
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
    setAttribute() {}, scrollIntoView() {}, querySelectorAll: () => [],
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    fire(ev, arg) { return Promise.all((listeners[ev] || []).map((f) => f(arg))); },
  };
}

const els = {};
for (const id of ['go', 'url', 'err', 'next', 'prompt', 'headline', 'open', 'copy', 'copied', 'wait', 'waitMsg']) {
  els[id] = makeEl(id);
}
els.url.value = 'https://www.example.co.nz/about';

let asked = null;
const sandbox = {
  console,
  document: {
    getElementById: (id) => els[id] || null,
    querySelectorAll: () => [],
    querySelector: () => null,
  },
  window: { track: () => {} },
  navigator: { clipboard: { writeText: async () => {} } },
  FormData: class { constructor() {} get() { return 'a@b.co.nz'; } },
  setTimeout: (fn) => { fn(); return 1; },
  fetch: async (url, init) => {
    asked = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ host: 'www.example.co.nz', slug: 'example', target: 'example.garage.co.nz' }) };
  },
};
sandbox.globalThis = sandbox;

let threw = null;
process.on('unhandledRejection', (err) => { threw = threw || err; });

try {
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { timeout: 5000 });
  await els.go.fire('submit', { preventDefault() {} });
  await new Promise((r) => setImmediate(r));
} catch (err) {
  threw = err;
}

let ok = 0, bad = 0;
const check = (label, cond, detail = '') => {
  if (cond) { ok += 1; console.log(`  ok   ${label}`); }
  else { bad += 1; console.log(`  FAIL ${label}${detail ? `\n         ${detail}` : ''}`); }
};

check('the homepage script runs without throwing', !threw, threw && String(threw).slice(0, 220));
check('submitting the address calls the server', asked && asked.url === '/api/rebuild', JSON.stringify(asked));
check('it sends what was typed', asked && asked.body.url.includes('example.co.nz'), JSON.stringify(asked && asked.body));
check('the next step is revealed', els.next.hidden === false, 'the panel stayed hidden');
check('a request is written out', (els.prompt.textContent || '').length > 400, `${(els.prompt.textContent || '').length} chars`);
check('it carries their address', (els.prompt.textContent || '').includes('www.example.co.nz'), els.prompt.textContent.slice(0, 80));
check('it names where the site will land', (els.prompt.textContent || '').includes('example.garage.co.nz'), 'no target hostname');
check('it points the assistant at /connect', (els.prompt.textContent || '').includes('/connect'), 'no setup link');
check('it tells the assistant not to invent things', /Do not invent/i.test(els.prompt.textContent || ''), 'no guard against made-up facts');

console.log(`\n${'='.repeat(46)}\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
