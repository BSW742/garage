// Run the homepage's hero script for real and assert it does something.
//
// This exists because a renamed variable left a ReferenceError in that script
// and it reached production twice. Every other check in this repo reads served
// HTML, which a runtime error in an inline script sails straight past — the
// markup is perfect, the page is simply dead. So: pull the script out of the
// live HTML, execute it against a DOM stub with fake timers, and assert that
// the typing, the reply and the roller door all actually happen.

import vm from 'node:vm';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';

const html = await (await fetch(BASE + '/', { headers: { Host: 'garage.co.nz' } })).text();

// The hero script is the inline one carrying the LOOP data.
const scripts = [...html.matchAll(/<script(?![^>]*\btype=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const source = scripts.find((s) => s.includes('const LOOP') && s.includes('door'));
if (!source) {
  console.log('  FAIL could not find the hero script in the served HTML');
  process.exit(1);
}

// --- the smallest DOM that script can tell apart from a real one ------------
function makeEl(id) {
  const el = {
    id,
    _text: '',
    hidden: false,
    src: '',
    alt: '',
    classes: new Set(['door']),
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    append(...bits) {
      for (const b of bits) this._text += typeof b === 'string' ? b : b.textContent;
    },
    appendChild(c) { this._text += c.textContent; return c; },
    remove() { this.removed = true; },
    addEventListener() {},
    classList: {
      add: (c) => el.classes.add(c),
      remove: (c) => el.classes.delete(c),
      contains: (c) => el.classes.has(c),
      toggle: (c, on) => (on ? el.classes.add(c) : el.classes.delete(c)),
    },
    dataset: {},
  };
  return el;
}

const els = {
  typed: makeEl('typed'),
  reply: makeEl('reply'),
  replyText: makeEl('replyText'),
  shot: makeEl('shot'),
  door: makeEl('door'),
  added: makeEl('added'),
};

let pending = [];
let fired = 0;
const MAX = 20000;   // a stuck loop must fail rather than hang the suite

const sandbox = {
  console,
  document: {
    getElementById: (id) => els[id] || null,
    querySelector: () => makeEl('caret'),
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t),
  },
  window: { matchMedia: () => ({ matches: false }), track: () => {} },
  performance: { now: () => fired },
  requestAnimationFrame: (fn) => pending.push(fn),
  setTimeout: (fn) => { pending.push(fn); return pending.length; },
  clearTimeout: () => {},
  IntersectionObserver: undefined,
  fetch: async () => ({ ok: true, json: async () => ({}) }),
};
sandbox.globalThis = sandbox;

// The loop is async, so a ReferenceError inside it surfaces as an unhandled
// rejection rather than a throw at the call site. Catch it and report it,
// instead of letting node die with a stack trace.
let threw = null;
process.on('unhandledRejection', (err) => { threw = threw || err; });

try {
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { timeout: 5000 });
  // Drain the fake timer queue until the door opens or we give up.
  while (pending.length && fired < MAX && !els.door.classList.contains('open')) {
    const batch = pending;
    pending = [];
    for (const fn of batch) { fired += 1; fn(); }
    await new Promise((r) => setImmediate(r));   // let the awaits settle
  }
} catch (err) {
  threw = err;
}

let ok = 0, bad = 0;
const check = (label, cond, detail = '') => {
  if (cond) { ok += 1; console.log(`  ok   ${label}`); }
  else { bad += 1; console.log(`  FAIL ${label}${detail ? `\n         ${detail}` : ''}`); }
};

// Give any pending rejection a tick to surface before judging.
await new Promise((r) => setImmediate(r));

check('the hero script runs without throwing', !threw, threw && String(threw).slice(0, 220));
check('it types the request out', els.typed.textContent.length > 20, JSON.stringify(els.typed.textContent).slice(0, 80));
check('it writes the reply', els.replyText.textContent.includes('garage.co.nz'),
      JSON.stringify(els.replyText.textContent).slice(0, 80));
check('the reply names a real demo site', /flowfix-plumbing|kauri-and-co|riverbend-physio/.test(els.replyText.textContent),
      els.replyText.textContent.slice(0, 80));
check('the roller door opens', els.door.classList.contains('open'),
      'the door never got the open class — this is the black box');
check('a screenshot is loaded behind it', els.shot.src.includes('/gallery/'), els.shot.src);

console.log(`\n${'='.repeat(46)}\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
