// What the browser is allowed to touch.
//
// Garage Vision drives a real Chromium at a URL somebody handed us. Two things
// go wrong if that is unguarded, and they are different problems:
//
//   1. Someone points it inward — at a private address, at a cloud metadata
//      endpoint, at a hostname that resolves somewhere it should not. That is
//      server-side request forgery, and the return channel is a screenshot,
//      which is about as good as a return channel gets.
//
//   2. Someone points it at a website they do not own, and publishes the copy
//      on a hostname of their choosing. That is the impersonation CLAUDE.md
//      rule 7 forbids, and it is the likelier of the two to actually happen,
//      because it looks like the product working.
//
// This module handles the first. vision-sources.ts handles the second, by
// refusing to capture an origin nobody has proved they control.

import { InputError } from './sites';

// Hostnames that are never a customer's website.
const BLOCKED_EXACT = new Set([
  'localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback',
  'metadata', 'metadata.google.internal', 'metadata.goog',
  'instance-data', 'kubernetes.default',
]);

const BLOCKED_SUFFIX = [
  '.localhost', '.local', '.internal', '.intranet', '.lan', '.home',
  '.corp', '.private', '.test', '.example', '.invalid', '.onion',
];

// Address literals that point back inside. Workers run at the edge and have no
// route to anybody's LAN, but a hostname is not an address and these are cheap
// to refuse outright rather than reason about.
function isPrivateAddress(host: string): boolean {
  // IPv6, including the mapped-IPv4 forms people reach for specifically to
  // slip past a v4-shaped check.
  if (host.includes(':')) {
    const h = host.replace(/^\[|\]$/g, '').toLowerCase();
    if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
    const mapped = h.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }

  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return false;
  const [a, b] = parts.map(Number);
  if (parts.some((p) => Number(p) > 255)) return true;   // not an address at all

  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||          // link-local, which is where metadata lives
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // carrier NAT
    a >= 224                              // multicast and reserved
  );
}

export interface GuardedUrl {
  url: URL;
  host: string;
}

// Throws InputError with a message an agent can act on, rather than returning
// a boolean that a caller can forget to check.
export function guardUrl(raw: unknown, allowedHosts: Set<string>, field = 'url'): GuardedUrl {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new InputError(`${field} is required and must be a string.`);
  }

  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new InputError(`${field} is not a URL: ${JSON.stringify(raw)}. Send the full address including https://.`);
  }

  if (url.protocol !== 'https:') {
    throw new InputError(
      `${field} must be https. Received ${url.protocol.replace(':', '')}. ` +
      'A site served over plain http cannot be captured — fix the source site first.',
    );
  }
  // Credentials in a URL are only ever an attempt to reach something private.
  if (url.username || url.password) {
    throw new InputError(`${field} must not contain credentials.`);
  }
  if (url.port && url.port !== '443') {
    throw new InputError(`${field} must use the default https port. Received port ${url.port}.`);
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');

  if (!host || BLOCKED_EXACT.has(host) || BLOCKED_SUFFIX.some((s) => host.endsWith(s))) {
    throw new InputError(`${field} points at ${JSON.stringify(host)}, which is not a public website.`);
  }
  if (isPrivateAddress(host)) {
    throw new InputError(`${field} points at a private or reserved address (${host}). Only public websites can be captured.`);
  }
  // A bare address is never a website somebody is migrating, and allowing one
  // removes the whole point of an allowlist built from hostnames.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    throw new InputError(`${field} must be a hostname, not an IP address. Received ${host}.`);
  }
  if (!host.includes('.')) {
    throw new InputError(`${field} must be a fully qualified hostname. Received ${host}.`);
  }

  if (!allowedHosts.has(host)) {
    throw new InputError(
      `${host} is not an approved host for this migration. Approved: ${[...allowedHosts].sort().join(', ') || 'none'}. ` +
      'Add it to the source\'s hosts list if the site genuinely loads assets from there.',
    );
  }

  return { url, host };
}

// The set a capture may load from: the source origin, its www/apex twin, and
// whatever CDNs the operator approved. Deliberately not "any subdomain of the
// source" — a wildcard there is how a takeover of some forgotten subdomain
// becomes our problem.
export function allowedHostsFor(origin: string, extra: unknown): Set<string> {
  const out = new Set<string>();
  const add = (h: unknown) => {
    if (typeof h !== 'string') return;
    const clean = h.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/\.$/, '');
    if (clean) out.add(clean);
  };

  const host = new URL(origin).hostname.toLowerCase();
  add(host);
  add(host.startsWith('www.') ? host.slice(4) : `www.${host}`);

  const list = typeof extra === 'string' ? JSON.parse(extra || '[]') : extra;
  if (Array.isArray(list)) list.forEach(add);

  return out;
}
