// Spin to Win.
//
// The first thing on a garage site that is not a page: a prize wheel that
// collects an email address and hands back a code. The wheel is drawn in the
// browser; the draw happens here, on the server, and that split is the whole
// design. A promotion whose odds live in client-side JavaScript is one the
// visitor can read, and one the owner can be accused of rigging.
//
// Four promises are kept here rather than in the copy:
//
//   The draw is genuinely random — crypto.getRandomValues against published
//   weights, never nudged towards an outcome.
//
//   The wheel shows its own odds. Weights go to the widget and are printed
//   under it as percentages. Weighting is fine; silent weighting is not.
//
//   Every slot is a prize. There is no losing slice. Making somebody watch an
//   animation to be told no is worse than not running a promotion.
//
//   The visitor is never emailed by us. Nothing in garage sends to these
//   addresses. They are collected for the owner and handed to the owner.

import { nanoid } from 'nanoid';
import { InputError, escapeHtml, siteOrigin } from './sites';

export const SPIN_LIMITS = {
  minPrizes: 2,
  maxPrizes: 8,
  labelMax: 40,
  titleMax: 80,
  subtitleMax: 160,
  noteMax: 300,
  maxWeight: 10_000,
  entriesPerPage: 200,
};

export const SPIN_STATUSES = ['live', 'paused'] as const;

// What a visitor is told, unless the owner writes their own. It is a promise
// in writing on somebody else's website, so the default has to be one garage
// can actually keep.
export const DEFAULT_PRIVACY_NOTE =
  'Your email goes to us and nowhere else. We will not pass it on, and the people who host this site never email you.';

const now = () => new Date().toISOString();

// Codes get read aloud at a counter and typed off a phone screen, so the
// alphabet drops the characters people confuse: no O/0, no I/1, no S/5.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRTUVWXY2346789';

function randomCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const body = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `${body.slice(0, 4)}-${body.slice(4)}`;
}

// A uniform integer in [0, max). Rejection sampling rather than a modulo, so
// the low end of the range is not very slightly likelier than the high end.
// At these stakes nobody would notice — which is exactly why it would be easy
// to let slide, and why it is written down instead.
function randomBelow(max: number): number {
  if (max <= 0) return 0;
  const limit = Math.floor(0xffffffff / max) * max;
  const buf = new Uint32Array(1);
  let value: number;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % max;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function text(value: unknown, field: string, max: number, required = false): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new InputError(`${field} is required and was not sent.`);
    return null;
  }
  if (typeof value !== 'string') {
    throw new InputError(`${field} must be a string. Received ${typeof value}.`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw new InputError(`${field} is required and was sent as whitespace.`);
  if (trimmed.length > max) {
    throw new InputError(`${field} is ${trimmed.length} characters; the maximum is ${max}.`);
  }
  return trimmed || null;
}

export interface PrizeInput {
  label: string;
  weight: number;
  stock: number | null;
}

function validatePrizes(value: unknown): PrizeInput[] {
  if (!Array.isArray(value) || !value.length) {
    throw new InputError(
      'prizes is required and must be an array of {label, weight, stock}. ' +
      `Between ${SPIN_LIMITS.minPrizes} and ${SPIN_LIMITS.maxPrizes} of them. ` +
      'Every slice is something somebody wins — there is no "better luck next time" slot, ' +
      'because making a visitor watch an animation in order to be told no is worse than not ' +
      'running the promotion. If you want long odds on the big prize, use weight.',
    );
  }
  if (value.length < SPIN_LIMITS.minPrizes || value.length > SPIN_LIMITS.maxPrizes) {
    throw new InputError(
      `prizes has ${value.length} entries; it must have between ${SPIN_LIMITS.minPrizes} and ` +
      `${SPIN_LIMITS.maxPrizes}. More than ${SPIN_LIMITS.maxPrizes} slices is unreadable on a phone.`,
    );
  }

  return value.map((raw, i) => {
    if (!raw || typeof raw !== 'object') {
      throw new InputError(`prizes[${i}] must be an object with a label.`);
    }
    const p = raw as Record<string, unknown>;
    const label = text(p.label, `prizes[${i}].label`, SPIN_LIMITS.labelMax, true)!;

    const weight = p.weight === undefined || p.weight === null ? 1 : Number(p.weight);
    if (!Number.isInteger(weight) || weight < 1 || weight > SPIN_LIMITS.maxWeight) {
      throw new InputError(
        `prizes[${i}].weight must be a whole number between 1 and ${SPIN_LIMITS.maxWeight}. ` +
        'Received ' + JSON.stringify(p.weight) + '. Weights are relative: 1 against 9 is a one in ten ' +
        'chance. They are published on the wheel as percentages, so weight the big prize as long as ' +
        'you like — just know the visitor can see it.',
      );
    }

    let stock: number | null = null;
    if (p.stock !== undefined && p.stock !== null) {
      stock = Number(p.stock);
      if (!Number.isInteger(stock) || stock < 1) {
        throw new InputError(`prizes[${i}].stock must be a whole number of 1 or more, or omitted for unlimited. Received ${JSON.stringify(p.stock)}.`);
      }
    }

    return { label, weight, stock };
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface Prize {
  id: string;
  position: number;
  label: string;
  weight: number;
  stock: number | null;
  awarded: number;
  remaining: number | null;
  odds: string;
}

async function loadPrizes(db: D1Database, slug: string): Promise<Prize[]> {
  const { results } = await db
    .prepare('SELECT id, position, label, weight, stock, awarded FROM spin_prizes WHERE site_slug = ? ORDER BY position')
    .bind(slug)
    .all<any>();

  const rows = results ?? [];
  // Odds are quoted against what is still winnable, because that is what the
  // next person to spin is actually facing.
  const live = rows.filter((r) => r.stock === null || Number(r.awarded) < Number(r.stock));
  const total = live.reduce((n, r) => n + Number(r.weight), 0) || 1;

  return rows.map((r) => {
    const stock = r.stock === null || r.stock === undefined ? null : Number(r.stock);
    const awarded = Number(r.awarded);
    const exhausted = stock !== null && awarded >= stock;
    return {
      id: r.id,
      position: Number(r.position),
      label: r.label,
      weight: Number(r.weight),
      stock,
      awarded,
      remaining: stock === null ? null : Math.max(0, stock - awarded),
      odds: exhausted ? 'gone' : `${((Number(r.weight) / total) * 100).toFixed(1)}%`,
    };
  });
}

export async function getCampaign(db: D1Database, slug: string) {
  const row = await db.prepare('SELECT * FROM spin_campaigns WHERE site_slug = ?').bind(slug).first<any>();
  if (!row) return null;

  const prizes = await loadPrizes(db, slug);
  const expired = Boolean(row.expires_at) && Date.parse(row.expires_at) < Date.now();

  return {
    slug,
    title: row.title,
    subtitle: row.subtitle ?? null,
    privacy_note: row.privacy_note,
    button_label: row.button_label,
    status: row.status as 'live' | 'paused',
    require_email: Boolean(row.require_email),
    one_per_email: Boolean(row.one_per_email),
    expires_at: row.expires_at ?? null,
    expired,
    // Accepting spins needs all three: switched on, in date, something to win.
    accepting: row.status === 'live' && !expired && prizes.some((p) => p.remaining === null || p.remaining > 0),
    prizes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export type Campaign = NonNullable<Awaited<ReturnType<typeof getCampaign>>>;

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function writePrizes(db: D1Database, slug: string, prizes: PrizeInput[]) {
  // Replacing the prize list resets the counters, so this is deliberately not
  // how you adjust a running promotion — configure_spin_to_win warns about it.
  await db.prepare('DELETE FROM spin_prizes WHERE site_slug = ?').bind(slug).run();
  for (const [i, p] of prizes.entries()) {
    await db
      .prepare('INSERT INTO spin_prizes (id, site_slug, position, label, weight, stock, awarded) VALUES (?, ?, ?, ?, ?, ?, 0)')
      .bind(nanoid(12), slug, i, p.label, p.weight, p.stock)
      .run();
  }
}

export async function createCampaign(db: D1Database, slug: string, args: Record<string, unknown>) {
  const existing = await db.prepare('SELECT site_slug FROM spin_campaigns WHERE site_slug = ?').bind(slug).first();
  if (existing) {
    throw new InputError(
      `${slug}.garage.co.nz already has a Spin to Win. There is one per site. ` +
      'Use configure_spin_to_win to change it, or disable_spin_to_win to turn it off.',
    );
  }

  const title = text(args.title, 'title', SPIN_LIMITS.titleMax, true)!;
  const subtitle = text(args.subtitle, 'subtitle', SPIN_LIMITS.subtitleMax);
  const privacy_note = text(args.privacy_note, 'privacy_note', SPIN_LIMITS.noteMax) ?? DEFAULT_PRIVACY_NOTE;
  const button_label = text(args.button_label, 'button_label', 30) ?? 'Spin to win';
  const prizes = validatePrizes(args.prizes);

  let expires_at: string | null = null;
  if (args.expires_at) {
    const parsed = Date.parse(String(args.expires_at));
    if (Number.isNaN(parsed)) {
      throw new InputError(`expires_at is not a date: ${JSON.stringify(args.expires_at)}. Send YYYY-MM-DD.`);
    }
    expires_at = new Date(parsed).toISOString();
  }

  const stamp = now();
  await db
    .prepare(
      `INSERT INTO spin_campaigns
         (site_slug, title, subtitle, privacy_note, button_label, status, require_email, one_per_email, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)`,
    )
    .bind(
      slug, title, subtitle, privacy_note, button_label,
      args.require_email === false ? 0 : 1,
      args.one_per_email === false ? 0 : 1,
      expires_at, stamp, stamp,
    )
    .run();

  await writePrizes(db, slug, prizes);
  return (await getCampaign(db, slug))!;
}

export async function configureCampaign(db: D1Database, slug: string, args: Record<string, unknown>) {
  const current = await getCampaign(db, slug);
  if (!current) {
    throw new InputError(`${slug}.garage.co.nz has no Spin to Win yet. Call create_spin_to_win first.`);
  }

  const sets: string[] = [];
  const binds: unknown[] = [];
  const push = (sql: string, value: unknown) => { sets.push(sql); binds.push(value); };

  if (args.title !== undefined) push('title = ?', text(args.title, 'title', SPIN_LIMITS.titleMax, true));
  if (args.subtitle !== undefined) push('subtitle = ?', text(args.subtitle, 'subtitle', SPIN_LIMITS.subtitleMax));
  if (args.privacy_note !== undefined) {
    push('privacy_note = ?', text(args.privacy_note, 'privacy_note', SPIN_LIMITS.noteMax, true));
  }
  if (args.button_label !== undefined) push('button_label = ?', text(args.button_label, 'button_label', 30, true));
  if (args.require_email !== undefined) push('require_email = ?', args.require_email === false ? 0 : 1);
  if (args.one_per_email !== undefined) push('one_per_email = ?', args.one_per_email === false ? 0 : 1);

  if (args.status !== undefined) {
    const status = String(args.status).trim().toLowerCase();
    if (!SPIN_STATUSES.includes(status as any)) {
      throw new InputError(`status must be one of: ${SPIN_STATUSES.join(', ')}. Received ${JSON.stringify(args.status)}.`);
    }
    push('status = ?', status);
  }

  if (args.expires_at !== undefined) {
    if (args.expires_at === null || args.expires_at === '') {
      push('expires_at = ?', null);
    } else {
      const parsed = Date.parse(String(args.expires_at));
      if (Number.isNaN(parsed)) throw new InputError(`expires_at is not a date: ${JSON.stringify(args.expires_at)}. Send YYYY-MM-DD, or null to run until paused.`);
      push('expires_at = ?', new Date(parsed).toISOString());
    }
  }

  const replacingPrizes = args.prizes !== undefined;
  const prizes = replacingPrizes ? validatePrizes(args.prizes) : null;

  if (!sets.length && !replacingPrizes) {
    throw new InputError('Nothing to change. Send at least one of: title, subtitle, privacy_note, button_label, status, prizes, require_email, one_per_email, expires_at.');
  }

  if (sets.length) {
    push('updated_at = ?', now());
    binds.push(slug);
    await db.prepare(`UPDATE spin_campaigns SET ${sets.join(', ')} WHERE site_slug = ?`).bind(...binds).run();
  }
  if (prizes) await writePrizes(db, slug, prizes);

  return {
    campaign: (await getCampaign(db, slug))!,
    prizes_replaced: replacingPrizes,
    ...(replacingPrizes
      ? { warning: 'Replacing the prizes resets every stock counter to zero. Codes already handed out are untouched and still listed in get_spin_to_win_entries.' }
      : {}),
  };
}

export async function disableCampaign(db: D1Database, slug: string, args: Record<string, unknown>) {
  const current = await getCampaign(db, slug);
  if (!current) throw new InputError(`${slug}.garage.co.nz has no Spin to Win to turn off.`);

  // Deleting is opt-in, because the entry list is the thing of value here and
  // "turn it off" nearly always means "stop it running".
  if (args.delete_entries === true) {
    await db.prepare('DELETE FROM spin_campaigns WHERE site_slug = ?').bind(slug).run();
    return {
      deleted: true,
      slug,
      entries_destroyed: true,
      note: 'The campaign, its prizes and every entry are gone. Remove the widget <script> tag from the page too, with set_page.',
    };
  }

  await db.prepare('UPDATE spin_campaigns SET status = ?, updated_at = ? WHERE site_slug = ?').bind('paused', now(), slug).run();
  return {
    paused: true,
    slug,
    note:
      'The wheel now tells visitors the promotion has finished, and stops accepting spins. Every entry ' +
      'is kept and still readable with get_spin_to_win_entries. Call configure_spin_to_win with status ' +
      '"live" to start it again, or disable_spin_to_win with delete_entries true to destroy it for good.',
  };
}

export async function listEntries(db: D1Database, slug: string, args: Record<string, unknown>) {
  const campaign = await getCampaign(db, slug);
  if (!campaign) throw new InputError(`${slug}.garage.co.nz has no Spin to Win.`);

  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), SPIN_LIMITS.entriesPerPage);
  const unredeemed = args.unredeemed_only === true;

  const { results } = await db
    .prepare(
      `SELECT id, email, name, prize_label, code, redeemed_at, created_at
       FROM spin_entries WHERE site_slug = ?${unredeemed ? ' AND redeemed_at IS NULL' : ''}
       ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(slug, limit)
    .all<any>();

  const { total } = (await db.prepare('SELECT COUNT(*) AS total FROM spin_entries WHERE site_slug = ?').bind(slug).first<any>()) ?? { total: 0 };

  return {
    slug,
    total: Number(total),
    returned: (results ?? []).length,
    entries: (results ?? []).map((r) => ({
      email: r.email ?? null,
      name: r.name ?? null,
      prize: r.prize_label,
      code: r.code,
      redeemed: Boolean(r.redeemed_at),
      won_at: r.created_at,
    })),
    note:
      'These addresses were given to the site owner, not to garage — nothing here emails them, and ' +
      'the form told the visitor so. If you pass this list on, that promise is the one being kept or broken.',
  };
}

export async function campaignStats(db: D1Database, slug: string) {
  const campaign = await getCampaign(db, slug);
  if (!campaign) throw new InputError(`${slug}.garage.co.nz has no Spin to Win.`);

  const { results } = await db
    .prepare('SELECT prize_label, COUNT(*) AS n, SUM(CASE WHEN redeemed_at IS NULL THEN 0 ELSE 1 END) AS redeemed FROM spin_entries WHERE site_slug = ? GROUP BY prize_label ORDER BY n DESC')
    .bind(slug)
    .all<any>();

  const row = await db
    .prepare('SELECT COUNT(*) AS total, COUNT(DISTINCT email) AS people, SUM(CASE WHEN redeemed_at IS NULL THEN 0 ELSE 1 END) AS redeemed FROM spin_entries WHERE site_slug = ?')
    .bind(slug)
    .first<any>();

  const total = Number(row?.total ?? 0);
  const redeemed = Number(row?.redeemed ?? 0);

  return {
    slug,
    status: campaign.status,
    accepting: campaign.accepting,
    expires_at: campaign.expires_at,
    spins: total,
    email_addresses: Number(row?.people ?? 0),
    redeemed,
    redemption_rate: total ? `${((redeemed / total) * 100).toFixed(1)}%` : '—',
    by_prize: (results ?? []).map((r) => ({
      prize: r.prize_label,
      won: Number(r.n),
      redeemed: Number(r.redeemed ?? 0),
      // What the odds said it should be, next to what actually happened. A
      // promotion that pays out nothing like its published odds is a bug or a
      // very small sample, and the owner should be able to tell which.
      published_odds: campaign.prizes.find((p) => p.label === r.prize_label)?.odds ?? '—',
    })),
    prizes: campaign.prizes.map((p) => ({ label: p.label, odds: p.odds, remaining: p.remaining })),
  };
}

// ---------------------------------------------------------------------------
// The draw
// ---------------------------------------------------------------------------

export async function spin(db: D1Database, slug: string, body: Record<string, unknown>) {
  const campaign = await getCampaign(db, slug);
  if (!campaign) return { ok: false as const, status: 404, error: 'No promotion here.' };

  if (campaign.status !== 'live') {
    return { ok: false as const, status: 403, error: 'This promotion has finished.' };
  }
  if (campaign.expired) {
    return { ok: false as const, status: 403, error: 'This promotion has closed.' };
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : null;

  if (campaign.require_email) {
    if (!email || !/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email) || email.length > 200) {
      return { ok: false as const, status: 400, error: 'That does not look like an email address.' };
    }
    if (campaign.one_per_email) {
      const already = await db
        .prepare('SELECT code, prize_label FROM spin_entries WHERE site_slug = ? AND email = ?')
        .bind(slug, email)
        .first<any>();
      if (already) {
        // Hand back what they already won rather than refusing. They are not
        // cheating; they lost the tab.
        return {
          ok: false as const,
          status: 409,
          error: 'You have already had a spin.',
          prize: already.prize_label,
          code: already.code,
        };
      }
    }
  }

  const pool = campaign.prizes.filter((p) => p.remaining === null || p.remaining > 0);
  if (!pool.length) return { ok: false as const, status: 403, error: 'Every prize has been claimed.' };

  // The draw. Weighted, uniform within the weighting, and never consulted
  // about who is spinning or what they are worth.
  const total = pool.reduce((n, p) => n + p.weight, 0);
  let roll = randomBelow(total);
  let won = pool[pool.length - 1];
  for (const p of pool) {
    if (roll < p.weight) { won = p; break; }
    roll -= p.weight;
  }

  // Claim the stock before writing the entry. The conditional UPDATE is the
  // lock: two people spinning for the last dessert at the same moment cannot
  // both have it, because only one of these statements changes a row.
  if (won.stock !== null) {
    const claim = await db
      .prepare('UPDATE spin_prizes SET awarded = awarded + 1 WHERE id = ? AND awarded < stock')
      .bind(won.id)
      .run();
    if (!(claim.meta?.changes ?? 0)) {
      return { ok: false as const, status: 409, error: 'That prize went moments ago. Try again.' };
    }
  } else {
    await db.prepare('UPDATE spin_prizes SET awarded = awarded + 1 WHERE id = ?').bind(won.id).run();
  }

  const code = randomCode();
  await db
    .prepare('INSERT INTO spin_entries (id, site_slug, email, name, prize_id, prize_label, code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(nanoid(12), slug, email || null, name, won.id, won.label, code, now())
    .run();

  return { ok: true as const, status: 200, position: won.position, prize: won.label, code };
}

// ---------------------------------------------------------------------------
// What the browser gets
// ---------------------------------------------------------------------------

// Everything the widget needs to draw the wheel, and nothing it could use to
// predict a result. The weights are here on purpose — they are printed under
// the wheel.
export function publicConfig(campaign: Campaign) {
  const live = campaign.prizes.filter((p) => p.remaining === null || p.remaining > 0);
  const total = live.reduce((n, p) => n + p.weight, 0) || 1;
  return {
    title: campaign.title,
    subtitle: campaign.subtitle,
    privacy_note: campaign.privacy_note,
    button_label: campaign.button_label,
    require_email: campaign.require_email,
    accepting: campaign.accepting,
    // Only winnable slices are drawn. A slice nobody can win has no business
    // spinning past the pointer.
    prizes: live.map((p) => ({
      position: p.position,
      label: p.label,
      odds: `${((p.weight / total) * 100).toFixed(1)}%`,
    })),
  };
}

export const WIDGET_JS = `(function(){
  var ORIGIN = location.origin, D = document;
  function el(t, c, x){ var e = D.createElement(t); if(c) e.className = c; if(x!=null) e.textContent = x; return e; }

  fetch(ORIGIN + '/_spin/config').then(function(r){ return r.ok ? r.json() : null; }).then(function(cfg){
    if (!cfg) return;
    var host = D.getElementById('garage-spin') || D.body.appendChild(el('div'));
    host.id = 'garage-spin';

    var s = D.createElement('style');
    s.textContent = [
      '#garage-spin{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);z-index:2147483000;padding:1rem;font:16px/1.5 ui-sans-serif,system-ui,sans-serif}',
      '#garage-spin.on{display:flex}',
      '#garage-spin .gs-box{background:#fff;color:#15171a;border-radius:14px;padding:1.5rem;max-width:23rem;width:100%;text-align:center;position:relative;max-height:94vh;overflow:auto}',
      '#garage-spin h2{margin:.2rem 0 .4rem;font-size:1.35rem;line-height:1.2}',
      '#garage-spin p{margin:0 0 .75rem}',
      '#garage-spin .gs-sub{color:#555;font-size:.95rem}',
      '#garage-spin .gs-wrap{position:relative;width:15rem;height:15rem;margin:.75rem auto}',
      '#garage-spin canvas{width:100%;height:100%;display:block}',
      '#garage-spin .gs-pin{position:absolute;top:-2px;left:50%;transform:translateX(-50%);border-left:9px solid transparent;border-right:9px solid transparent;border-top:16px solid #15171a}',
      '#garage-spin input{width:100%;padding:.7rem .8rem;font:inherit;border:1px solid #c9c9c4;border-radius:8px;margin-bottom:.5rem;box-sizing:border-box}',
      '#garage-spin button.gs-go{width:100%;padding:.8rem;font:inherit;font-weight:700;border:0;border-radius:8px;background:#15171a;color:#fff;cursor:pointer}',
      '#garage-spin button.gs-go[disabled]{opacity:.55;cursor:default}',
      '#garage-spin .gs-odds{font-size:.72rem;color:#767676;margin-top:.6rem;line-height:1.45}',
      '#garage-spin .gs-note{font-size:.72rem;color:#767676;margin-top:.5rem}',
      '#garage-spin .gs-x{position:absolute;top:.4rem;right:.6rem;border:0;background:none;font-size:1.5rem;line-height:1;cursor:pointer;color:#767676}',
      '#garage-spin .gs-code{font:700 1.5rem ui-monospace,Menlo,monospace;letter-spacing:.06em;background:#f2f2ef;padding:.6rem;border-radius:8px;margin:.5rem 0}',
      '#garage-spin .gs-err{color:#a21b1b;font-size:.9rem}',
      '@media(prefers-color-scheme:dark){#garage-spin .gs-box{background:#1b1e21;color:#e8e8e3}#garage-spin .gs-sub,#garage-spin .gs-odds,#garage-spin .gs-note{color:#a3a39d}#garage-spin input{background:#24282b;color:inherit;border-color:#3a3f43}#garage-spin button.gs-go{background:#e8e8e3;color:#15171a}#garage-spin .gs-code{background:#24282b}}'
    ].join('');
    D.head.appendChild(s);

    var box = el('div','gs-box'); host.appendChild(box);
    var close = el('button','gs-x','\\u00d7'); close.setAttribute('aria-label','Close'); box.appendChild(close);
    close.onclick = function(){ host.classList.remove('on'); };
    host.onclick = function(e){ if (e.target === host) host.classList.remove('on'); };

    box.appendChild(el('h2', null, cfg.title));
    if (cfg.subtitle) box.appendChild(el('p','gs-sub', cfg.subtitle));

    var wrap = el('div','gs-wrap'); box.appendChild(wrap);
    var cv = D.createElement('canvas'); cv.width = 480; cv.height = 480; wrap.appendChild(cv);
    wrap.appendChild(el('div','gs-pin'));

    var P = cfg.prizes, N = P.length, turn = 0;
    var COLOURS = ['#1f6f3f','#2a2d31','#b5812a','#3d6b8e','#7a3b6b','#38706b','#8e4a2f','#4a4f8e'];

    function draw(rot){
      var g = cv.getContext('2d'), R = 240, slice = (Math.PI*2)/N;
      g.clearRect(0,0,480,480);
      for (var i=0;i<N;i++){
        var a0 = rot + i*slice - Math.PI/2 - slice/2;
        g.beginPath(); g.moveTo(R,R); g.arc(R,R,R-6,a0,a0+slice); g.closePath();
        g.fillStyle = COLOURS[i % COLOURS.length]; g.fill();
        var mid = a0 + slice/2, norm = ((mid % (Math.PI*2)) + Math.PI*2) % (Math.PI*2);
        g.save(); g.translate(R,R); g.rotate(mid); g.fillStyle='#fff';
        g.font = (N>6?'600 20px':'600 23px')+' ui-sans-serif,system-ui,sans-serif';
        var t = P[i].label; if (t.length>18) t = t.slice(0,17)+'\\u2026';
        // On the left half of the wheel the text would come out upside down,
        // so it is turned over and anchored from the other end. It flips mid
        // spin, which nobody can see at that speed, and it is the right way up
        // when the wheel is standing still — which is when anyone reads it.
        if (norm > Math.PI/2 && norm < Math.PI*1.5) {
          g.rotate(Math.PI); g.textAlign='left'; g.fillText(t, -(R-26), 8);
        } else {
          g.textAlign='right'; g.fillText(t, R-26, 8);
        }
        g.restore();
      }
      g.beginPath(); g.arc(R,R,30,0,Math.PI*2); g.fillStyle='#fff'; g.fill();
    }
    draw(0);

    var form = el('div'); box.appendChild(form);
    var input = null;
    if (cfg.require_email){
      input = D.createElement('input');
      input.type='email'; input.placeholder='you@example.com'; input.autocomplete='email';
      input.setAttribute('aria-label','Email address');
      form.appendChild(input);
    }
    var go = el('button','gs-go', cfg.button_label); form.appendChild(go);
    var err = el('p','gs-err',''); form.appendChild(err);

    if (P.length){
      var odds = el('p','gs-odds','Chances: ' + P.map(function(p){ return p.label+' '+p.odds; }).join(' \\u00b7 '));
      box.appendChild(odds);
    }
    if (cfg.privacy_note) box.appendChild(el('p','gs-note', cfg.privacy_note));

    function land(pos, then){
      // Spin to the winning slice. The server already decided; this only shows
      // the answer, so the easing is cosmetic and the result is not.
      var slice = (Math.PI*2)/N, target = (Math.PI*2)*6 - pos*slice;
      var from = turn, delta = target - (from % (Math.PI*2)) + (Math.PI*2), t0 = performance.now(), ms = 4200;
      (function frame(t){
        var k = Math.min(1,(t-t0)/ms), e = 1-Math.pow(1-k,4);
        turn = from + delta*e; draw(turn);
        if (k<1) requestAnimationFrame(frame); else then();
      })(performance.now());
    }

    go.onclick = function(){
      err.textContent='';
      var body = {};
      if (input){
        if (!input.value || input.value.indexOf('@')<0){ err.textContent='Please enter your email address.'; return; }
        body.email = input.value;
      }
      go.disabled = true; if (input) input.disabled = true;
      fetch(ORIGIN + '/_spin/enter', {
        method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)
      }).then(function(r){ return r.json().then(function(j){ return {s:r.status, j:j}; }); })
        .then(function(res){
          if (res.s === 409 && res.j.code){
            form.innerHTML=''; form.appendChild(el('p',null,'You have already had a spin \\u2014 you won:'));
            form.appendChild(el('p',null, res.j.prize)); form.appendChild(el('div','gs-code', res.j.code));
            return;
          }
          if (!res.j || res.j.ok !== true){
            err.textContent = (res.j && res.j.error) || 'Something went wrong. Please try again.';
            go.disabled=false; if (input) input.disabled=false; return;
          }
          land(res.j.position, function(){
            form.innerHTML='';
            form.appendChild(el('p',null,'You won'));
            var h = el('h2',null,res.j.prize); form.appendChild(h);
            form.appendChild(el('div','gs-code', res.j.code));
            form.appendChild(el('p','gs-note','Show this code to claim it.'));
          });
        })
        .catch(function(){ err.textContent='Could not reach the draw. Please try again.'; go.disabled=false; if(input) input.disabled=false; });
    };

    // Opened by anything the page author marks, so the agent decides where the
    // wheel lives rather than garage deciding for them.
    function open(){ host.classList.add('on'); }
    Array.prototype.forEach.call(D.querySelectorAll('[data-garage-spin]'), function(b){ b.addEventListener('click', function(e){ e.preventDefault(); open(); }); });
    window.garageSpin = open;
    if (!D.querySelector('[data-garage-spin]') && cfg.accepting) setTimeout(open, 2500);
  }).catch(function(){});
})();`;

// Shown when a page asks for a wheel that is paused or finished.
export function renderClosed(campaign: Campaign | null): string {
  return JSON.stringify({ accepting: false, title: campaign?.title ?? null });
}

export function spinSnippet(slug: string): string {
  return `<script src="${siteOrigin(slug)}/_spin/widget.js" defer></script>`;
}

export { escapeHtml };
