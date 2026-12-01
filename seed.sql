-- Sample listings, for local development only.
--
--   npm run db:local && npm run seed:local
--
-- Invented cars with example.com sellers. Never load this into production:
-- contact_seller would record enquiries against addresses that bounce, and
-- the manage_tokens below are printed here in the open.

INSERT OR IGNORE INTO cars (
  id, make, model, variant, year, price_nzd, odometer_km, body, fuel, transmission,
  drivetrain, engine_cc, seats, wof_expiry, rego_expiry, owners, imported,
  description, faults, service_history, location, region,
  seller_name, seller_email, seller_phone, status, manage_token, listed_by,
  created_at, updated_at
) VALUES
(
  'seed-corolla', 'Toyota', 'Corolla', 'GX Hatch', 2016, 12500, 118000, 'hatchback',
  'petrol', 'automatic', 'fwd', 1800, 5, '2027-04-18', '2027-01-31', 2, 0,
  'Bought it new, served us well, selling because we have outgrown it.',
  '["aircon needs regassing","small dent in rear passenger door","one key only"]',
  'Full Toyota dealer history, last serviced at 112,000km',
  'Papakura', 'Auckland', 'Dana', 'dana@example.com', '021 555 0142',
  'live', 'seed-token-corolla-not-a-real-secret', 'seed',
  datetime('now'), datetime('now')
),
(
  'seed-demio', 'Mazda', 'Demio', NULL, 2014, 9950, 146000, 'hatchback',
  'petrol', 'automatic', 'fwd', 1300, 5, '2027-02-02', NULL, 3, 1,
  'Cheap to run, great little commuter. Japanese import, mileage verified.',
  '["cam belt due","rear tyres near legal limit","minor rust on tailgate"]',
  NULL,
  'Hamilton', 'Waikato', 'Sam', 'sam@example.com', NULL,
  'live', 'seed-token-demio-not-a-real-secret', 'seed',
  datetime('now'), datetime('now')
),
(
  'seed-leaf', 'Nissan', 'Leaf', 'G 30kWh', 2017, 14900, 62000, 'hatchback',
  'ev', 'automatic', 'fwd', NULL, 5, '2027-06-10', '2027-03-15', 1, 0,
  'Battery at 10 of 12 bars. Charges overnight on a normal plug.',
  '["battery health down to 10/12 bars","no fast-charge cable included"]',
  'Serviced annually at an EV specialist',
  'Wellington', 'Wellington', 'Ana', 'ana@example.com', NULL,
  'live', 'seed-token-leaf-not-a-real-secret', 'seed',
  datetime('now'), datetime('now')
),
(
  'seed-aqua', 'Toyota', 'Aqua', NULL, 2015, 11200, 98500, 'hatchback',
  'hybrid', 'automatic', 'fwd', 1500, 5, '2027-03-20', NULL, 2, 1,
  'Hybrid, sips fuel on the open road. Tidy for the age.',
  '["hybrid battery warning light comes on intermittently"]',
  NULL,
  'Tauranga', 'Bay of Plenty', 'Mere', 'mere@example.com', NULL,
  'live', 'seed-token-aqua-not-a-real-secret', 'seed',
  datetime('now'), datetime('now')
),
(
  'seed-hilux', 'Toyota', 'Hilux', 'SR5 Double Cab', 2019, 38900, 142000, 'ute',
  'diesel', 'automatic', '4wd', 2800, 5, '2027-05-02', '2027-04-01', 1, 0,
  'Farm ute, honest truck. Towbar and canopy included.',
  '["canopy seal leaks in heavy rain","tray liner scratched up","needs new front tyres"]',
  'Serviced every 10,000km at the local Toyota dealer',
  'Rangiora', 'Canterbury', 'Pete', 'pete@example.com', '027 555 0199',
  'live', 'seed-token-hilux-not-a-real-secret', 'seed',
  datetime('now'), datetime('now')
);
