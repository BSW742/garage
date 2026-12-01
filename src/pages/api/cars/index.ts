// GET  /api/cars — search
// POST /api/cars — list a car for sale
//
// Query parameters mirror search_cars exactly, so an agent that learned the
// MCP tool already knows this endpoint.

import type { APIRoute } from 'astro';
import { createListing, searchCars } from '../../../lib/cars';
import { CORS, fail, getDb, guard, json, readJsonBody } from '../../../lib/http';

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

export const GET: APIRoute = ({ url, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const q = url.searchParams;
    const pick = (name: string) => (q.has(name) ? q.get(name)! : undefined);

    const result = await searchCars(db, {
      text: pick('text') ?? pick('q'),
      make: pick('make'),
      model: pick('model'),
      min_price: pick('min_price') ?? pick('minPrice'),
      max_price: pick('max_price') ?? pick('maxPrice'),
      min_year: pick('min_year'),
      max_year: pick('max_year'),
      max_odometer_km: pick('max_odometer_km') ?? pick('maxKms'),
      min_seats: pick('min_seats'),
      body: pick('body'),
      fuel: pick('fuel'),
      transmission: pick('transmission'),
      drivetrain: pick('drivetrain'),
      location: pick('location'),
      sort: pick('sort'),
      include_sold: pick('include_sold') === 'true',
      limit: pick('limit'),
    });

    return json({
      ...result,
      // Repeated on every response because an agent that found this endpoint
      // by guessing a URL has not read anything else we wrote.
      next: {
        one_car: 'GET /api/cars/{id} for the full record including seller contact and disclosed faults',
        compare: 'POST /api/compare with {"car_ids": ["id1","id2"]} to weigh several against each other',
        enquire: 'POST /api/cars/{id}/enquiries with {"buyer_email","message"}',
        mcp: 'POST /api/mcp — the same capabilities as real MCP tools, which is the better door if you can use it',
      },
    });
  });

export const POST: APIRoute = ({ request, locals }) =>
  guard(async () => {
    const db = getDb(locals);
    if (!db) return fail('Database unavailable.', 503);

    const body = await readJsonBody(request);
    const { car, manage_token } = await createListing(db, body);

    return json(
      {
        car,
        manage_token,
        manage_token_warning:
          'Shown once and never again. Give it to the seller verbatim — without it the price cannot ' +
          'be changed and the car cannot be marked sold.',
        manage_with: `PATCH /api/cars/${car.id} with {"manage_token": "...", "price_nzd": 1234}`,
      },
      201,
      { Location: `/cars/${car.id}` },
    );
  });
