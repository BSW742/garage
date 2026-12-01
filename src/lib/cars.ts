// The whole domain. Both the MCP tools and the JSON API are thin wrappers over
// these functions, so an agent gets identical behaviour whichever door it came
// through.
//
// Two rules run through all of it:
//
//  1. Be forgiving on input. An agent writes "Petrol", "$12,500" and "120000km"
//     because that is how its user talked. Normalise rather than reject.
//  2. Be brutal in error messages. A rejection must say what was wrong, what is
//     allowed, and what was received — that is the only documentation an agent
//     reads at the moment it needs it.

import { nanoid } from 'nanoid';

export const FUELS = ['petrol', 'diesel', 'hybrid', 'phev', 'ev', 'lpg'] as const;
export const TRANSMISSIONS = ['automatic', 'manual'] as const;
export const DRIVETRAINS = ['fwd', 'rwd', 'awd', '4wd'] as const;
export const BODIES = [
  'hatchback', 'sedan', 'wagon', 'suv', 'ute', 'van', 'coupe', 'convertible', 'people-mover',
] as const;
export const STATUSES = ['live', 'sold', 'withdrawn'] as const;

export interface Car {
  id: string;
  url: string;
  make: string;
  model: string;
  variant: string | null;
  year: number;
  plate: string | null;
  price_nzd: number;
  odometer_km: number;
  body: string | null;
  fuel: string | null;
  transmission: string | null;
  drivetrain: string | null;
  engine_cc: number | null;
  seats: number | null;
  wof_expiry: string | null;
  rego_expiry: string | null;
  owners: number | null;
  imported: boolean;
  description: string | null;
  faults: string[];
  service_history: string | null;
  location: string;
  region: string | null;
  photos: string[];
  seller: { name: string | null; email: string; phone: string | null };
  status: string;
  listed_by: string | null;
  created_at: string;
  updated_at: string;
}

export class InputError extends Error {}

const SITE = 'https://garage.co.nz';

// --- normalising -----------------------------------------------------------

// "$12,500", "12500 NZD", 12500.0 all mean the same integer.
function toInt(value: unknown, field: string, opts: { min?: number; max?: number } = {}): number {
  const raw = typeof value === 'string' ? value.replace(/[^0-9.\-]/g, '') : value;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) {
    throw new InputError(`${field} must be a number. Received: ${JSON.stringify(value)}`);
  }
  if (opts.min !== undefined && n < opts.min) {
    throw new InputError(`${field} must be at least ${opts.min}. Received: ${n}`);
  }
  if (opts.max !== undefined && n > opts.max) {
    throw new InputError(`${field} must be at most ${opts.max}. Received: ${n}`);
  }
  return n;
}

function toEnum(value: unknown, field: string, allowed: readonly string[]): string {
  const v = String(value).trim().toLowerCase().replace(/\s+/g, '-');
  // "auto" and "4x4" are what people say; the database wants our spelling.
  const aliases: Record<string, string> = {
    auto: 'automatic', tiptronic: 'automatic', cvt: 'automatic',
    '4x4': '4wd', 'four-wheel-drive': '4wd', 'all-wheel-drive': 'awd',
    'front-wheel-drive': 'fwd', 'rear-wheel-drive': 'rwd',
    electric: 'ev', bev: 'ev', 'plug-in-hybrid': 'phev',
    'station-wagon': 'wagon', estate: 'wagon', '4wd-wagon': 'suv',
    pickup: 'ute', truck: 'ute', mpv: 'people-mover', minivan: 'people-mover',
  };
  const mapped = aliases[v] ?? v;
  if (!allowed.includes(mapped)) {
    throw new InputError(
      `${field} must be one of: ${allowed.join(', ')}. Received: ${JSON.stringify(value)}`,
    );
  }
  return mapped;
}

function toText(value: unknown, field: string, opts: { max?: number; required?: boolean } = {}): string | null {
  if (value === undefined || value === null || value === '') {
    if (opts.required) throw new InputError(`${field} is required.`);
    return null;
  }
  const s = String(value).trim();
  if (!s) {
    if (opts.required) throw new InputError(`${field} is required.`);
    return null;
  }
  if (opts.max && s.length > opts.max) {
    throw new InputError(`${field} must be ${opts.max} characters or fewer. Received ${s.length}.`);
  }
  return s;
}

function toEmail(value: unknown, field: string): string {
  const s = toText(value, field, { required: true, max: 200 })!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw new InputError(`${field} must be an email address. Received: ${JSON.stringify(value)}`);
  }
  return s.toLowerCase();
}

// An ISO date, which is the only date format we accept or emit.
function toDate(value: unknown, field: string): string | null {
  const s = toText(value, field);
  if (s === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new InputError(`${field} must be an ISO date, YYYY-MM-DD. Received: ${JSON.stringify(value)}`);
  }
  return s;
}

function toStringArray(value: unknown, field: string, max: number): string[] {
  if (value === undefined || value === null) return [];
  const arr = Array.isArray(value) ? value : [value];
  if (arr.length > max) {
    throw new InputError(`${field} accepts at most ${max} items. Received ${arr.length}.`);
  }
  return arr.map((v) => String(v).trim()).filter(Boolean);
}

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// --- the region map --------------------------------------------------------

// Agents are given a town; buyers think in regions. Mapping the common towns
// means "cars in Waikato" finds the one listed in Cambridge.
const REGION_BY_TOWN: Record<string, string> = {
  auckland: 'Auckland', manukau: 'Auckland', albany: 'Auckland', papakura: 'Auckland',
  takapuna: 'Auckland', waitakere: 'Auckland', pukekohe: 'Auckland',
  hamilton: 'Waikato', cambridge: 'Waikato', 'te awamutu': 'Waikato', taupo: 'Waikato',
  matamata: 'Waikato', huntly: 'Waikato', raglan: 'Waikato', thames: 'Waikato',
  tauranga: 'Bay of Plenty', rotorua: 'Bay of Plenty', whakatane: 'Bay of Plenty',
  'mount maunganui': 'Bay of Plenty', papamoa: 'Bay of Plenty',
  wellington: 'Wellington', lowerhutt: 'Wellington', 'lower hutt': 'Wellington',
  'upper hutt': 'Wellington', porirua: 'Wellington', kapiti: 'Wellington',
  christchurch: 'Canterbury', rangiora: 'Canterbury', ashburton: 'Canterbury',
  timaru: 'Canterbury', rolleston: 'Canterbury',
  dunedin: 'Otago', queenstown: 'Otago', wanaka: 'Otago', oamaru: 'Otago',
  invercargill: 'Southland', gore: 'Southland',
  nelson: 'Nelson', blenheim: 'Marlborough', richmond: 'Nelson', motueka: 'Nelson',
  'new plymouth': 'Taranaki', hawera: 'Taranaki', stratford: 'Taranaki',
  napier: 'Hawke’s Bay', hastings: 'Hawke’s Bay',
  whanganui: 'Manawatu-Whanganui', 'palmerston north': 'Manawatu-Whanganui',
  levin: 'Manawatu-Whanganui', feilding: 'Manawatu-Whanganui',
  whangarei: 'Northland', kerikeri: 'Northland', dargaville: 'Northland', paihia: 'Northland',
  gisborne: 'Gisborne', greymouth: 'West Coast', westport: 'West Coast', hokitika: 'West Coast',
};

function regionFor(location: string): string | null {
  const key = location.trim().toLowerCase();
  if (REGION_BY_TOWN[key]) return REGION_BY_TOWN[key];
  // "Papamoa, Tauranga" — try each comma-separated part.
  for (const part of key.split(',').map((p) => p.trim())) {
    if (REGION_BY_TOWN[part]) return REGION_BY_TOWN[part];
  }
  // A region typed directly still counts.
  const regions = new Set(Object.values(REGION_BY_TOWN).map((r) => r.toLowerCase()));
  if (regions.has(key)) {
    return Object.values(REGION_BY_TOWN).find((r) => r.toLowerCase() === key)!;
  }
  return null;
}

export function knownRegions(): string[] {
  return [...new Set(Object.values(REGION_BY_TOWN))].sort();
}

// --- reading ---------------------------------------------------------------

function rowToCar(row: any): Car {
  return {
    id: row.id,
    url: `${SITE}/cars/${row.id}`,
    make: row.make,
    model: row.model,
    variant: row.variant ?? null,
    year: row.year,
    plate: row.plate ?? null,
    price_nzd: row.price_nzd,
    odometer_km: row.odometer_km,
    body: row.body ?? null,
    fuel: row.fuel ?? null,
    transmission: row.transmission ?? null,
    drivetrain: row.drivetrain ?? null,
    engine_cc: row.engine_cc ?? null,
    seats: row.seats ?? null,
    wof_expiry: row.wof_expiry ?? null,
    rego_expiry: row.rego_expiry ?? null,
    owners: row.owners ?? null,
    imported: !!row.imported,
    description: row.description ?? null,
    faults: parseJsonArray(row.faults),
    service_history: row.service_history ?? null,
    location: row.location,
    region: row.region ?? null,
    photos: parseJsonArray(row.photos),
    seller: {
      name: row.seller_name ?? null,
      email: row.seller_email,
      phone: row.seller_phone ?? null,
    },
    status: row.status,
    listed_by: row.listed_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export interface SearchParams {
  make?: unknown;
  model?: unknown;
  min_price?: unknown;
  max_price?: unknown;
  min_year?: unknown;
  max_year?: unknown;
  max_odometer_km?: unknown;
  body?: unknown;
  fuel?: unknown;
  transmission?: unknown;
  drivetrain?: unknown;
  min_seats?: unknown;
  location?: unknown;
  text?: unknown;
  include_sold?: unknown;
  sort?: unknown;
  limit?: unknown;
}

const SORTS: Record<string, string> = {
  newest: 'created_at DESC',
  price_asc: 'price_nzd ASC',
  price_desc: 'price_nzd DESC',
  odometer_asc: 'odometer_km ASC',
  year_desc: 'year DESC',
};

export async function searchCars(db: any, p: SearchParams) {
  const where: string[] = [];
  const binds: unknown[] = [];

  if (!p.include_sold) {
    where.push('status = ?');
    binds.push('live');
  }
  if (p.make !== undefined && p.make !== null && p.make !== '') {
    where.push('LOWER(make) = ?');
    binds.push(String(p.make).trim().toLowerCase());
  }
  if (p.model !== undefined && p.model !== null && p.model !== '') {
    // A prefix match, so "Corolla" finds "Corolla Fielder".
    where.push('LOWER(model) LIKE ?');
    binds.push(`${String(p.model).trim().toLowerCase()}%`);
  }
  if (p.min_price !== undefined) { where.push('price_nzd >= ?'); binds.push(toInt(p.min_price, 'min_price', { min: 0 })); }
  if (p.max_price !== undefined) { where.push('price_nzd <= ?'); binds.push(toInt(p.max_price, 'max_price', { min: 0 })); }
  if (p.min_year !== undefined) { where.push('year >= ?'); binds.push(toInt(p.min_year, 'min_year', { min: 1900, max: 2100 })); }
  if (p.max_year !== undefined) { where.push('year <= ?'); binds.push(toInt(p.max_year, 'max_year', { min: 1900, max: 2100 })); }
  if (p.max_odometer_km !== undefined) { where.push('odometer_km <= ?'); binds.push(toInt(p.max_odometer_km, 'max_odometer_km', { min: 0 })); }
  if (p.min_seats !== undefined) { where.push('seats >= ?'); binds.push(toInt(p.min_seats, 'min_seats', { min: 1, max: 20 })); }
  if (p.body !== undefined && p.body !== null && p.body !== '') { where.push('body = ?'); binds.push(toEnum(p.body, 'body', BODIES)); }
  if (p.fuel !== undefined && p.fuel !== null && p.fuel !== '') { where.push('fuel = ?'); binds.push(toEnum(p.fuel, 'fuel', FUELS)); }
  if (p.transmission !== undefined && p.transmission !== null && p.transmission !== '') { where.push('transmission = ?'); binds.push(toEnum(p.transmission, 'transmission', TRANSMISSIONS)); }
  if (p.drivetrain !== undefined && p.drivetrain !== null && p.drivetrain !== '') { where.push('drivetrain = ?'); binds.push(toEnum(p.drivetrain, 'drivetrain', DRIVETRAINS)); }

  if (p.location !== undefined && p.location !== null && p.location !== '') {
    const loc = String(p.location).trim();
    const region = regionFor(loc);
    // Match the region when we recognise the town, so "Auckland" finds Papakura,
    // and fall back to the free-text town when we do not.
    if (region) {
      where.push('(region = ? OR LOWER(location) LIKE ?)');
      binds.push(region, `%${loc.toLowerCase()}%`);
    } else {
      where.push('LOWER(location) LIKE ?');
      binds.push(`%${loc.toLowerCase()}%`);
    }
  }

  if (p.text !== undefined && p.text !== null && p.text !== '') {
    const t = `%${String(p.text).trim().toLowerCase()}%`;
    where.push('(LOWER(make) LIKE ? OR LOWER(model) LIKE ? OR LOWER(variant) LIKE ? OR LOWER(description) LIKE ?)');
    binds.push(t, t, t, t);
  }

  const sortKey = p.sort === undefined || p.sort === null || p.sort === ''
    ? 'newest'
    : String(p.sort).trim().toLowerCase();
  if (!SORTS[sortKey]) {
    throw new InputError(`sort must be one of: ${Object.keys(SORTS).join(', ')}. Received: ${JSON.stringify(p.sort)}`);
  }
  const limit = p.limit === undefined ? 20 : toInt(p.limit, 'limit', { min: 1, max: 100 });

  const sql = `SELECT * FROM cars ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORTS[sortKey]} LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...binds, limit).all();
  const cars = (results ?? []).map(rowToCar);

  return {
    count: cars.length,
    limit,
    sort: sortKey,
    cars: cars.map(summarise),
  };
}

// A search hit carries only what is needed to decide whether to open it. The
// seller's contact details are deliberately absent: an agent that wants to
// enquire calls contact_seller, it does not scrape an inbox out of a list.
export function summarise(car: Car) {
  return {
    id: car.id,
    url: car.url,
    title: [car.year, car.make, car.model, car.variant].filter(Boolean).join(' '),
    price_nzd: car.price_nzd,
    odometer_km: car.odometer_km,
    year: car.year,
    make: car.make,
    model: car.model,
    body: car.body,
    fuel: car.fuel,
    transmission: car.transmission,
    location: car.location,
    region: car.region,
    known_faults: car.faults.length,
    photo: car.photos[0] ?? null,
    status: car.status,
  };
}

export async function getCar(db: any, id: unknown): Promise<Car | null> {
  const key = toText(id, 'id', { required: true, max: 40 })!;
  const row = await db.prepare('SELECT * FROM cars WHERE id = ?').bind(key).first();
  return row ? rowToCar(row) : null;
}

// --- writing ---------------------------------------------------------------

export interface CreateResult {
  car: Car;
  manage_token: string;
}

export async function createListing(db: any, input: Record<string, unknown>): Promise<CreateResult> {
  const now = new Date().toISOString();
  const id = nanoid(10);
  const manage_token = nanoid(32);

  const location = toText(input.location, 'location', { required: true, max: 120 })!;
  const thisYear = new Date().getUTCFullYear();

  const car = {
    id,
    make: toText(input.make, 'make', { required: true, max: 40 })!,
    model: toText(input.model, 'model', { required: true, max: 60 })!,
    variant: toText(input.variant, 'variant', { max: 60 }),
    year: toInt(input.year, 'year', { min: 1900, max: thisYear + 1 }),
    plate: toText(input.plate, 'plate', { max: 10 })?.toUpperCase() ?? null,
    price_nzd: toInt(input.price_nzd ?? input.price, 'price_nzd', { min: 1, max: 10_000_000 }),
    odometer_km: toInt(input.odometer_km ?? input.kms, 'odometer_km', { min: 0, max: 2_000_000 }),
    body: input.body ? toEnum(input.body, 'body', BODIES) : null,
    fuel: input.fuel ? toEnum(input.fuel, 'fuel', FUELS) : null,
    transmission: input.transmission ? toEnum(input.transmission, 'transmission', TRANSMISSIONS) : null,
    drivetrain: input.drivetrain ? toEnum(input.drivetrain, 'drivetrain', DRIVETRAINS) : null,
    engine_cc: input.engine_cc !== undefined && input.engine_cc !== null ? toInt(input.engine_cc, 'engine_cc', { min: 0, max: 10_000 }) : null,
    seats: input.seats !== undefined && input.seats !== null ? toInt(input.seats, 'seats', { min: 1, max: 20 }) : null,
    wof_expiry: toDate(input.wof_expiry, 'wof_expiry'),
    rego_expiry: toDate(input.rego_expiry, 'rego_expiry'),
    owners: input.owners !== undefined && input.owners !== null ? toInt(input.owners, 'owners', { min: 1, max: 50 }) : null,
    imported: input.imported ? 1 : 0,
    description: toText(input.description, 'description', { max: 4000 }),
    faults: JSON.stringify(toStringArray(input.faults, 'faults', 30)),
    service_history: toText(input.service_history, 'service_history', { max: 2000 }),
    location,
    region: regionFor(location),
    photos: JSON.stringify(toStringArray(input.photos, 'photos', 20)),
    seller_name: toText(input.seller_name, 'seller_name', { max: 80 }),
    seller_email: toEmail(input.seller_email, 'seller_email'),
    seller_phone: toText(input.seller_phone, 'seller_phone', { max: 30 }),
    status: 'live',
    manage_token,
    listed_by: toText(input.listed_by, 'listed_by', { max: 80 }),
    created_at: now,
    updated_at: now,
  };

  const cols = Object.keys(car);
  await db
    .prepare(`INSERT INTO cars (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(...cols.map((c) => (car as any)[c]))
    .run();

  return { car: rowToCar(car), manage_token };
}

// Fields an agent may change after the fact. Make, model and year are not on
// the list: a car whose identity changes is a different car, and should be a
// different listing.
const UPDATABLE = new Set([
  'price_nzd', 'odometer_km', 'description', 'faults', 'service_history',
  'photos', 'location', 'status', 'seller_name', 'seller_email', 'seller_phone',
  'wof_expiry', 'rego_expiry',
]);

export async function updateListing(db: any, input: Record<string, unknown>): Promise<Car> {
  const id = toText(input.id, 'id', { required: true, max: 40 })!;
  const token = toText(input.manage_token, 'manage_token', { required: true, max: 64 })!;

  const row = await db.prepare('SELECT * FROM cars WHERE id = ?').bind(id).first();
  if (!row) throw new InputError(`No car with id ${id}.`);
  if (row.manage_token !== token) {
    throw new InputError('manage_token does not match this listing. It is returned once, by create_listing.');
  }

  const sets: string[] = [];
  const binds: unknown[] = [];
  const seen: string[] = [];

  for (const [key, value] of Object.entries(input)) {
    if (key === 'id' || key === 'manage_token') continue;
    if (!UPDATABLE.has(key)) {
      throw new InputError(`${key} cannot be changed. Updatable fields: ${[...UPDATABLE].join(', ')}.`);
    }
    seen.push(key);
    switch (key) {
      case 'price_nzd': sets.push('price_nzd = ?'); binds.push(toInt(value, 'price_nzd', { min: 1, max: 10_000_000 })); break;
      case 'odometer_km': sets.push('odometer_km = ?'); binds.push(toInt(value, 'odometer_km', { min: 0, max: 2_000_000 })); break;
      case 'description': sets.push('description = ?'); binds.push(toText(value, 'description', { max: 4000 })); break;
      case 'service_history': sets.push('service_history = ?'); binds.push(toText(value, 'service_history', { max: 2000 })); break;
      case 'faults': sets.push('faults = ?'); binds.push(JSON.stringify(toStringArray(value, 'faults', 30))); break;
      case 'photos': sets.push('photos = ?'); binds.push(JSON.stringify(toStringArray(value, 'photos', 20))); break;
      case 'location': {
        const loc = toText(value, 'location', { required: true, max: 120 })!;
        sets.push('location = ?', 'region = ?'); binds.push(loc, regionFor(loc)); break;
      }
      case 'status': sets.push('status = ?'); binds.push(toEnum(value, 'status', STATUSES)); break;
      case 'seller_name': sets.push('seller_name = ?'); binds.push(toText(value, 'seller_name', { max: 80 })); break;
      case 'seller_email': sets.push('seller_email = ?'); binds.push(toEmail(value, 'seller_email')); break;
      case 'seller_phone': sets.push('seller_phone = ?'); binds.push(toText(value, 'seller_phone', { max: 30 })); break;
      case 'wof_expiry': sets.push('wof_expiry = ?'); binds.push(toDate(value, 'wof_expiry')); break;
      case 'rego_expiry': sets.push('rego_expiry = ?'); binds.push(toDate(value, 'rego_expiry')); break;
    }
  }

  if (!sets.length) {
    throw new InputError(`Nothing to update. Pass at least one of: ${[...UPDATABLE].join(', ')}.`);
  }

  sets.push('updated_at = ?');
  binds.push(new Date().toISOString());
  await db.prepare(`UPDATE cars SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();

  const updated = await db.prepare('SELECT * FROM cars WHERE id = ?').bind(id).first();
  return rowToCar(updated);
}

export async function contactSeller(db: any, input: Record<string, unknown>) {
  const carId = toText(input.car_id, 'car_id', { required: true, max: 40 })!;
  const car = await db.prepare('SELECT * FROM cars WHERE id = ?').bind(carId).first();
  if (!car) throw new InputError(`No car with id ${carId}.`);
  if (car.status !== 'live') {
    throw new InputError(`That car is marked ${car.status} and is no longer for sale.`);
  }

  const id = nanoid(12);
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO enquiries (id, car_id, buyer_name, buyer_email, buyer_phone, message, sent_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      carId,
      toText(input.buyer_name, 'buyer_name', { max: 80 }),
      toEmail(input.buyer_email, 'buyer_email'),
      toText(input.buyer_phone, 'buyer_phone', { max: 30 }),
      toText(input.message, 'message', { required: true, max: 2000 })!,
      toText(input.sent_by, 'sent_by', { max: 80 }),
      now,
    )
    .run();

  // The seller's own details come back with the receipt, because the buyer's
  // agent is usually about to arrange a viewing and would otherwise have to
  // make a second call for a phone number.
  return {
    enquiry_id: id,
    sent_at: now,
    car: {
      id: car.id,
      title: [car.year, car.make, car.model, car.variant].filter(Boolean).join(' '),
      url: `${SITE}/cars/${car.id}`,
    },
    seller: { name: car.seller_name ?? null, email: car.seller_email, phone: car.seller_phone ?? null },
  };
}

// --- comparing -------------------------------------------------------------

// The reason this platform exists. An agent asked "which of these is best"
// needs the derived numbers, not just the raw columns, and it needs them for
// every car in one call so it can reason across them in a single turn.
export async function compareCars(db: any, ids: unknown) {
  const list = toStringArray(ids, 'car_ids', 10);
  if (list.length < 2) {
    throw new InputError(`car_ids needs at least 2 ids. Received ${list.length}.`);
  }

  const placeholders = list.map(() => '?').join(', ');
  const { results } = await db
    .prepare(`SELECT * FROM cars WHERE id IN (${placeholders})`)
    .bind(...list)
    .all();

  const found: Car[] = (results ?? []).map(rowToCar);
  const missing = list.filter((id) => !found.some((c) => c.id === id));
  if (found.length < 2) {
    throw new InputError(`Found only ${found.length} of those cars. Unknown ids: ${missing.join(', ') || 'none'}.`);
  }

  const thisYear = new Date().getUTCFullYear();
  const rows = found.map((car) => {
    const age = Math.max(1, thisYear - car.year);
    return {
      id: car.id,
      url: car.url,
      title: [car.year, car.make, car.model, car.variant].filter(Boolean).join(' '),
      price_nzd: car.price_nzd,
      odometer_km: car.odometer_km,
      year: car.year,
      age_years: age,
      // The two ratios a buyer works out on the back of an envelope.
      km_per_year: Math.round(car.odometer_km / age),
      price_per_remaining_km: Math.round((car.price_nzd / Math.max(1, 250_000 - car.odometer_km)) * 100) / 100,
      fuel: car.fuel,
      transmission: car.transmission,
      body: car.body,
      seats: car.seats,
      drivetrain: car.drivetrain,
      owners: car.owners,
      imported: car.imported,
      wof_expiry: car.wof_expiry,
      rego_expiry: car.rego_expiry,
      known_faults: car.faults,
      has_service_history: !!car.service_history,
      location: car.location,
      photos: car.photos.length,
      status: car.status,
    };
  });

  const prices = rows.map((r) => r.price_nzd);
  const odos = rows.map((r) => r.odometer_km);

  return {
    compared: rows.length,
    unknown_ids: missing,
    // Flagged rather than ranked. Picking a winner is the agent's job — it is
    // the only party that knows what its user actually cares about.
    cheapest: rows.find((r) => r.price_nzd === Math.min(...prices))!.id,
    lowest_odometer: rows.find((r) => r.odometer_km === Math.min(...odos))!.id,
    newest: rows.find((r) => r.year === Math.max(...rows.map((x) => x.year)))!.id,
    fewest_known_faults: rows.find((r) => r.known_faults.length === Math.min(...rows.map((x) => x.known_faults.length)))!.id,
    price_spread_nzd: Math.max(...prices) - Math.min(...prices),
    cars: rows,
    note: 'Every field is seller-declared except the derived ratios. known_faults is what the seller chose to disclose, not an inspection.',
  };
}
