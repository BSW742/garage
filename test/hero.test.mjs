// Run the hero demo's script for real and assert it does something.
//
// This exists because a renamed variable left a ReferenceError in the previous
// hero and it reached production twice. Every other check in this repo reads
// served HTML, which a runtime error in an inline script sails straight past —
// the markup is perfect, the page is simply dead.
//
// So: pull the script out of the live page, build a DOM stub from that same
// page's markup (rather than a hand-written guess that can drift from it), run
// it with fake timers, and assert the conversation types, the site fills in,
// and the restyle actually happens.
//
// The hero loops, which means there is no single instant when everything is
// true at once — it builds the site up and then wipes it to start again. So
// this records the high-water mark of each thing it is waiting for rather than
// sampling the DOM and hoping it looked at the right moment. Sampling is what
// made the first draft of this test call a working animation broken.
//
//   npm run test:hero
//   BASE=https://garage.co.nz npm run test:hero

import vm from 'node:vm';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';
const html = await (await fetch(BASE + '/', { headers: { Host: 'garage.co.nz' } })).text();

// Astro bundles and minifies component scripts, so variable names are gone by
// the time this runs. String literals survive, so the hero is found by what it
// says rather than by what it calls things.
const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const source = scripts.find((s) => s.includes('plumbing business') && s.includes('getElementById("view")'));
if (!source) {
  console.log('  FAIL could not find the hero script in the served HTML');
  process.exit(1);
}

// --- a DOM stub shaped by the page's own markup ----------------------------
function makeEl({ cls = '', data = {} } = {}) {
  const classes = new Set(cls.split(/\s+/).filter(Boolean));
  return {
    _text: '',
    hidden: false,
    dataset: data,
    children: [],
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      replace: (a, b) => { if (classes.delete(a)) { classes.add(b); return true; } return false; },
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
}

// Read the conversation lines and the page parts straight out of the markup,
// so the stub cannot quietly disagree with what is actually served. Astro adds
// a scoped-style attribute to every element, so nothing here may assume a tag
// ends right after its class.
const from = html.indexOf('<div class="talk"');
const demo = html.slice(from, html.indexOf('</section>', from));

const lines = [...demo.matchAll(/<div class="line (you|ai)"[^>]*data-line="(\d+)"/g)]
  .map((m) => makeEl({ cls: `line ${m[1]}`, data: { line: m[2] } }));
const typers = [...demo.matchAll(/<span class="t"[^>]*>/g)].map(() => makeEl({ cls: 't' }));
const parts = [...demo.matchAll(/data-at="(\d+)"/g)].map((m) => makeEl({ data: { at: m[1] } }));

if (!lines.length || !typers.length || !parts.length) {
  console.log(`  FAIL markup not as expected (lines=${lines.length} typers=${typers.length} parts=${parts.length})`);
  process.exit(1);
}

const view = makeEl({ cls: 'view' });
view.children = parts;
const talk = makeEl({ cls: 'talk' });
talk.querySelectorAll = (sel) => (sel === '.line' ? lines : sel === '.t' ? typers : []);

let pending = [];
let fired = 0;
const MAX = 200000;

const sandbox = {
  console,
  document: {
    getElementById: (id) => (id === 'view' ? view : id === 'talk' ? talk : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => makeEl(),
  },
  window: { matchMedia: () => ({ matches: false }), track: () => {} },
  requestAnimationFrame: (fn) => pending.push(fn),
  setTimeout: (fn) => { pending.push(fn); return pending.length; },
  clearTimeout: () => {},
  performance: { now: () => fired },
};
sandbox.globalThis = sandbox;

// The loop is async, so a ReferenceError inside it surfaces as an unhandled
// rejection rather than a throw at the call site.
let threw = null;
process.on('unhandledRejection', (err) => { threw = threw || err; });

// The high-water mark of everything worth asserting.
const seen = {
  typed: typers.map(() => 0),
  shown: lines.map(() => false),
  revealed: parts.map(() => false),
  dark: false,
  firstAsk: '',
  // Set once the demo has wiped itself to start again. A hero that plays once
  // and stops is a regression somebody would only notice by staring at it.
  restarted: false,
};
let everComplete = false;
function observe() {
  typers.forEach((t, i) => {
    if (t.textContent.length > seen.typed[i]) {
      seen.typed[i] = t.textContent.length;
      if (i === 0) seen.firstAsk = t.textContent;
    }
  });
  lines.forEach((l, i) => { seen.shown[i] = seen.shown[i] || l.hidden === false; });
  parts.forEach((p, i) => { seen.revealed[i] = seen.revealed[i] || p.classList.contains('in'); });
  seen.dark = seen.dark || view.classList.contains('dark');
  if (everComplete && typers[0].textContent === '') seen.restarted = true;
}
const complete = () =>
  seen.dark && seen.shown.every(Boolean) && seen.revealed.every(Boolean) && seen.typed.every((n) => n > 15);

try {
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { timeout: 5000 });

  // Drain the fake timer queue. It goes briefly empty between awaits while a
  // continuation is still being scheduled, so an empty queue is not the end —
  // only a queue that stays empty across many turns is.
  // Two phases: run until one full pass has happened, then keep going until
  // it starts over.
  let idle = 0;
  while (fired < MAX && idle < 200 && !(everComplete && seen.restarted)) {
    if (!everComplete && complete()) everComplete = true;
    if (!pending.length) {
      idle += 1;
      await new Promise((r) => setImmediate(r));
      continue;
    }
    idle = 0;
    const batch = pending;
    pending = [];
    for (const fn of batch) {
      fired += 1;
      try { fn(); } catch (err) { threw = threw || err; }
      observe();
    }
    await new Promise((r) => setImmediate(r));
  }
} catch (err) {
  threw = err;
}

await new Promise((r) => setImmediate(r));

let ok = 0, bad = 0;
const check = (label, cond, detail = '') => {
  if (cond) { ok += 1; console.log(`  ok   ${label}`); }
  else { bad += 1; console.log(`  FAIL ${label}${detail ? `\n         ${detail}` : ''}`); }
};

check('the hero script runs without throwing', !threw, threw && String(threw).slice(0, 220));
check('every request gets typed out', seen.typed.every((n) => n > 15), `longest reached: ${seen.typed.join(', ')}`);
check('the first request is a real sentence', /plumbing/i.test(seen.firstAsk), seen.firstAsk.slice(0, 70));
check('both sides of the conversation appear', seen.shown.every(Boolean),
      `${seen.shown.filter((x) => !x).length} of ${lines.length} lines never shown`);
check('the site fills in as it goes', seen.revealed.every(Boolean),
      `${seen.revealed.filter((x) => !x).length} of ${parts.length} parts never revealed`);
check('"make it darker" actually restyles it', seen.dark, 'the view never got the dark class');
check('it loops back round to the start', seen.restarted, 'the demo played once and stopped');

console.log(`\n${'='.repeat(46)}\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
