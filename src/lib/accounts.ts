// Ownership, features, customers and the audit trail.
//
// The one thing to understand before changing anything here: there are two
// kinds of claim on a site and they are not interchangeable.
//
//   An edit_key is a passphrase somebody chose and may well have read aloud
//   to an assistant in a chat window. It is the right credential for "put a
//   page here". It is the wrong credential for "show me my customers' email
//   addresses" or "refund this order", and no amount of convenience makes it
//   the right one.
//
//   An owner is an email address that has been sent a link and clicked it.
//   That is a weaker proof than a password in some ways and a much stronger
//   one here, because it cannot be shared by accident in a conversation.
//
// requireOwner() is the boundary. Anything reading customer data or touching
// money goes through it, and an edit_key can never satisfy it — including by
// way of a site that has no owner yet, which fails closed rather than open.

import { nanoid } from 'nanoid';
import { InputError } from './sites';

const now = () => new Date().toISOString();

export const normaliseEmail = (raw: unknown): string => {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || !/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email) || email.length > 200) {
    throw new InputError(`That does not look like an email address: ${JSON.stringify(String(raw).slice(0, 60))}.`);
  }
  return email;
};

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export async function audit(
  db: D1Database,
  entry: { site?: string | null; actorType: 'edit_key' | 'owner' | 'system'; actorId?: string | null; action: string; detail?: unknown },
) {
  await db
    .prepare('INSERT INTO audit_log (id, site_slug, actor_type, actor_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(
      nanoid(12),
      entry.site ?? null,
      entry.actorType,
      entry.actorId ?? null,
      entry.action,
      entry.detail === undefined ? null : JSON.stringify(entry.detail).slice(0, 2000),
      now(),
    )
    .run();
}

// ---------------------------------------------------------------------------
// Ownership
// ---------------------------------------------------------------------------

export interface Owner {
  user_id: string;
  email: string;
  role: 'owner' | 'manager';
}

export async function siteOwner(db: D1Database, slug: string): Promise<Owner | null> {
  const row = await db
    .prepare(
      `SELECT m.user_id, m.role, u.email FROM site_memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.site_slug = ? AND u.verified_at IS NOT NULL
       ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.created_at LIMIT 1`,
    )
    .bind(slug)
    .first<any>();
  return row ? { user_id: row.user_id, email: row.email, role: row.role } : null;
}

// The gate. Everything touching customers, configuration or money calls this,
// and it fails closed: a site nobody has claimed has no owner, so the answer
// is no — not "well, they had the edit key".
export async function requireOwner(db: D1Database, slug: string, userId: unknown): Promise<Owner> {
  if (typeof userId !== 'string' || !userId) {
    const owner = await siteOwner(db, slug);
    throw new InputError(
      `This needs a verified site owner, and an edit_key is not one. ` +
      (owner
        ? `${slug}.garage.co.nz is owned by ${owner.email.replace(/^(.).*(@.*)$/, '$1•••$2')} — sign in at https://admin.garage.co.nz to do this.`
        : `Nobody has claimed ${slug}.garage.co.nz yet. The owner claims it at https://admin.garage.co.nz by proving they can read an email address, which is the one thing a shared passphrase cannot do.`),
    );
  }

  const row = await db
    .prepare(
      `SELECT m.user_id, m.role, u.email FROM site_memberships m
       JOIN users u ON u.id = m.user_id
       WHERE m.site_slug = ? AND m.user_id = ? AND u.verified_at IS NOT NULL`,
    )
    .bind(slug, userId)
    .first<any>();

  if (!row) throw new InputError(`You are not an owner of ${slug}.garage.co.nz.`);
  return { user_id: row.user_id, email: row.email, role: row.role };
}

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

export interface EnabledFeature {
  feature: string;
  status: 'active' | 'paused';
  config: Record<string, unknown>;
  enabled_at: string;
}

export async function enabledFeatures(db: D1Database, slug: string): Promise<EnabledFeature[]> {
  const { results } = await db
    .prepare('SELECT feature, status, config, enabled_at FROM site_features WHERE site_slug = ? ORDER BY enabled_at')
    .bind(slug)
    .all<any>();

  return (results ?? []).map((r) => ({
    feature: r.feature,
    status: r.status,
    config: safeJson(r.config),
    enabled_at: r.enabled_at,
  }));
}

function safeJson(text: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(text ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// Spin to Win predates this table, so a site with a campaign has the feature
// whether or not anybody wrote a row. Reporting it as off because of a
// bookkeeping gap would be a lie about the live site.
export async function effectiveFeatures(db: D1Database, slug: string): Promise<EnabledFeature[]> {
  const rows = await enabledFeatures(db, slug);
  if (rows.some((r) => r.feature === 'spin_to_win')) return rows;

  const wheel = await db
    .prepare('SELECT status, created_at FROM spin_campaigns WHERE site_slug = ?')
    .bind(slug)
    .first<any>();

  if (!wheel) return rows;
  return [
    ...rows,
    {
      feature: 'spin_to_win',
      status: wheel.status === 'paused' ? 'paused' : 'active',
      config: {},
      enabled_at: wheel.created_at,
    },
  ];
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

// One customer per address per site. Scoped by site_slug on every path — a
// query here that forgets it would merge two businesses' customer lists,
// which is the worst bug this file could contain.
export async function recordCustomerEvent(
  db: D1Database,
  slug: string,
  args: { email: unknown; name?: string | null; type: string; source_ref?: string | null; summary?: string | null; consent?: boolean },
) {
  const email = normaliseEmail(args.email);
  const stamp = now();

  const existing = await db
    .prepare('SELECT id, marketing_consent FROM customers WHERE site_slug = ? AND email = ?')
    .bind(slug, email)
    .first<any>();

  let customerId: string;
  if (existing) {
    customerId = existing.id;
    await db
      .prepare('UPDATE customers SET last_seen_at = ?, name = COALESCE(?, name) WHERE id = ?')
      .bind(stamp, args.name ?? null, customerId)
      .run();
  } else {
    customerId = nanoid(14);
    await db
      .prepare('INSERT INTO customers (id, site_slug, email, name, marketing_consent, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
      .bind(customerId, slug, email, args.name ?? null, stamp, stamp)
      .run();
  }

  // Consent is only ever granted explicitly and is recorded as its own event.
  // Giving an address to enter a prize draw is not permission to market to
  // somebody, and nothing here may infer one from the other.
  if (args.consent === true && !existing?.marketing_consent) {
    await db
      .prepare('UPDATE customers SET marketing_consent = 1, marketing_consent_at = ? WHERE id = ?')
      .bind(stamp, customerId)
      .run();
    await db
      .prepare('INSERT INTO customer_events (id, site_slug, customer_id, type, source_ref, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(nanoid(12), slug, customerId, 'consent_given', args.source_ref ?? null, 'Agreed to be contacted', stamp)
      .run();
  }

  await db
    .prepare('INSERT INTO customer_events (id, site_slug, customer_id, type, source_ref, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(nanoid(12), slug, customerId, args.type, args.source_ref ?? null, args.summary ?? null, stamp)
    .run();

  return { customer_id: customerId, email };
}
