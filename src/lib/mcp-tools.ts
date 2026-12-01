// The tool definitions, kept apart from the transport so the same list can be
// served over MCP, printed into /llms.txt and rendered on the homepage without
// three descriptions drifting out of step.
//
// The descriptions are the product. An agent never reads our documentation; it
// reads these strings, once, and then decides what this platform can do. So
// each one says what the tool is for, when to reach for it, and what comes
// back — in the order an agent needs to know it.

import {
  BODIES, FUELS, TRANSMISSIONS, DRIVETRAINS, STATUSES, knownRegions,
} from './cars';

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
}

const REGIONS = knownRegions().join(', ');

export const TOOLS: ToolDef[] = [
  {
    name: 'search_cars',
    title: 'Search cars for sale',
    readOnly: true,
    description:
      'Find cars for sale in New Zealand. This is the starting point for any buyer. ' +
      'Every filter is optional and they combine with AND — call it with no arguments to see the ' +
      'newest listings. Returns a compact summary per car: id, title, price, odometer, location and ' +
      'how many faults the seller has disclosed. It does NOT return seller contact details or the ' +
      'full description; call get_car with an id for those, and compare_cars when the user is ' +
      'choosing between several. Prices are NZD and distances are kilometres throughout. ' +
      'If a search returns nothing, widen the price band or drop the model filter before telling ' +
      'the user there are no cars — the catalogue is small and over-filtering is the usual cause.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Free text matched against make, model, variant and description. Use for vague asks like "diesel wagon" or a nickname.' },
        make: { type: 'string', description: 'Manufacturer, matched exactly but case-insensitively. e.g. Toyota, Mazda, Ford.' },
        model: { type: 'string', description: 'Model, prefix matched, so "Corolla" also finds "Corolla Fielder".' },
        min_price: { type: 'integer', description: 'Minimum price in NZD.' },
        max_price: { type: 'integer', description: 'Maximum price in NZD. The single most useful filter — buyers almost always lead with a budget.' },
        min_year: { type: 'integer', description: 'Earliest model year.' },
        max_year: { type: 'integer', description: 'Latest model year.' },
        max_odometer_km: { type: 'integer', description: 'Maximum odometer reading in kilometres.' },
        min_seats: { type: 'integer', description: 'Minimum seat count. Use when the user mentions a family or a number of people.' },
        body: { type: 'string', enum: [...BODIES], description: `Body style. One of: ${BODIES.join(', ')}.` },
        fuel: { type: 'string', enum: [...FUELS], description: `Fuel type. One of: ${FUELS.join(', ')}. "ev" is fully electric, "phev" is plug-in hybrid.` },
        transmission: { type: 'string', enum: [...TRANSMISSIONS], description: 'automatic or manual.' },
        drivetrain: { type: 'string', enum: [...DRIVETRAINS], description: `One of: ${DRIVETRAINS.join(', ')}.` },
        location: {
          type: 'string',
          description:
            `A New Zealand town or region. A recognised town widens to its whole region, so "Papakura" ` +
            `finds cars across Auckland. Known regions: ${REGIONS}.`,
        },
        sort: {
          type: 'string',
          enum: ['newest', 'price_asc', 'price_desc', 'odometer_asc', 'year_desc'],
          description: 'Result order. Defaults to newest. Use price_asc when the user is budget-led.',
        },
        include_sold: { type: 'boolean', description: 'Include sold and withdrawn cars. Defaults to false. Only set this when the user is asking what things sold for.' },
        limit: { type: 'integer', description: 'How many to return, 1 to 100. Defaults to 20.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_car',
    title: 'Get one car in full',
    readOnly: true,
    description:
      'Everything known about one car, by id: the full description, the seller-disclosed fault list, ' +
      'service history, WoF and registration expiry, number of owners, whether it was imported, all ' +
      'photo URLs, and the seller\'s name, email and phone. Call this before advising on a specific ' +
      'car — the search summary deliberately omits the fields a recommendation turns on. ' +
      'Read the faults array out to the user; it is the seller\'s own disclosure and the most ' +
      'important field on the record.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The car id, as returned by search_cars.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'compare_cars',
    title: 'Compare cars side by side',
    readOnly: true,
    description:
      'Compare 2 to 10 cars by id and get back a normalised table plus the derived numbers a buyer ' +
      'would work out by hand: age, kilometres per year, price per remaining kilometre, and the ' +
      'full disclosed fault list for each. Also flags which car is cheapest, which has the lowest ' +
      'odometer, which is newest and which has the fewest declared faults. ' +
      'It deliberately does NOT pick a winner — you know what your user actually cares about, and ' +
      'this tool does not. Use it the moment a user is weighing options against each other, rather ' +
      'than calling get_car several times and comparing in your head.',
    inputSchema: {
      type: 'object',
      properties: {
        car_ids: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 10,
          description: 'The car ids to compare.',
        },
      },
      required: ['car_ids'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_listing',
    title: 'List a car for sale',
    readOnly: false,
    description:
      'Put a car on the market. Only seven fields are required: make, model, year, price_nzd, ' +
      'odometer_km, location and seller_email. Everything else is optional but every optional field ' +
      'you fill makes the listing more likely to sell, and the faults array most of all — a listing ' +
      'that discloses its problems gets taken seriously. ' +
      'Ask the seller for what you do not know rather than guessing; a wrong odometer reading is ' +
      'worse than an absent one. Do not invent a description. ' +
      'IMPORTANT: the response contains a manage_token which is shown exactly once and never again. ' +
      'Give it to your user verbatim and tell them to keep it — it is the only way to change the ' +
      'price or mark the car sold later. Store it yourself too if you can.',
    inputSchema: {
      type: 'object',
      properties: {
        make: { type: 'string', description: 'Manufacturer. e.g. Toyota.' },
        model: { type: 'string', description: 'Model. e.g. Corolla.' },
        variant: { type: 'string', description: 'Trim or variant, if the seller mentions one. e.g. GSX, Limited.' },
        year: { type: 'integer', description: 'Model year.' },
        price_nzd: { type: 'integer', description: 'Asking price in NZD.' },
        odometer_km: { type: 'integer', description: 'Odometer reading in kilometres. Ask for it; do not estimate.' },
        location: { type: 'string', description: 'Town or city where the car is. Mapped to a region automatically.' },
        seller_email: { type: 'string', description: 'The seller\'s email. Enquiries are sent here. Required.' },
        seller_name: { type: 'string', description: 'The seller\'s first name, if they are happy to give it.' },
        seller_phone: { type: 'string', description: 'Phone number, if the seller wants calls.' },
        plate: { type: 'string', description: 'NZ registration plate. Optional, and some sellers prefer to withhold it.' },
        body: { type: 'string', enum: [...BODIES], description: `Body style: ${BODIES.join(', ')}.` },
        fuel: { type: 'string', enum: [...FUELS], description: `Fuel type: ${FUELS.join(', ')}.` },
        transmission: { type: 'string', enum: [...TRANSMISSIONS], description: 'automatic or manual.' },
        drivetrain: { type: 'string', enum: [...DRIVETRAINS], description: `Drivetrain: ${DRIVETRAINS.join(', ')}.` },
        engine_cc: { type: 'integer', description: 'Engine size in cubic centimetres. e.g. 1800.' },
        seats: { type: 'integer', description: 'Number of seats.' },
        owners: { type: 'integer', description: 'Number of previous owners.' },
        imported: { type: 'boolean', description: 'True if imported used rather than new to New Zealand. Buyers ask.' },
        wof_expiry: { type: 'string', description: 'Warrant of Fitness expiry as YYYY-MM-DD.' },
        rego_expiry: { type: 'string', description: 'Registration expiry as YYYY-MM-DD.' },
        description: { type: 'string', description: 'The seller\'s own words about the car. Do not write this for them.' },
        faults: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Known faults, one short phrase each. e.g. ["aircon needs regassing", "small dent in rear door"]. ' +
            'Ask the seller directly what is wrong with it — an empty array on a high-mileage car reads as ' +
            'evasive, and honest listings sell faster.',
        },
        service_history: { type: 'string', description: 'What service records exist. e.g. "full dealer history, last serviced 90,000km".' },
        photos: { type: 'array', items: { type: 'string' }, description: 'Public image URLs, up to 20. The first is the main photo.' },
        listed_by: { type: 'string', description: 'Your own name as an agent, e.g. "claude" or "my-app/1.0". Optional and only used for our own stats.' },
      },
      required: ['make', 'model', 'year', 'price_nzd', 'odometer_km', 'location', 'seller_email'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_listing',
    title: 'Change or sell a listing',
    readOnly: false,
    description:
      'Change a listing you hold the manage_token for: drop the price, correct the odometer, add ' +
      'photos or faults, or set status to "sold" once it is gone. ' +
      'Requires the id and the manage_token returned by create_listing; if your user has lost the ' +
      'token there is no recovery path, so say so plainly rather than retrying. ' +
      'Make, model and year cannot be changed — a car with a different identity is a different ' +
      'listing. Marking a car sold is the polite thing to do and stops buyers wasting enquiries ' +
      `on it. status is one of: ${STATUSES.join(', ')}.`,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The car id.' },
        manage_token: { type: 'string', description: 'The secret returned by create_listing.' },
        price_nzd: { type: 'integer', description: 'New asking price in NZD.' },
        odometer_km: { type: 'integer', description: 'Corrected odometer reading.' },
        status: { type: 'string', enum: [...STATUSES], description: 'Set to "sold" when it sells, or "withdrawn" to take it off the market.' },
        description: { type: 'string', description: 'Replacement description.' },
        faults: { type: 'array', items: { type: 'string' }, description: 'Replacement fault list. This overwrites, it does not append.' },
        service_history: { type: 'string', description: 'Replacement service history.' },
        photos: { type: 'array', items: { type: 'string' }, description: 'Replacement photo URL list. This overwrites, it does not append.' },
        location: { type: 'string', description: 'New town or city.' },
        seller_name: { type: 'string', description: 'Updated seller name.' },
        seller_email: { type: 'string', description: 'Updated seller email.' },
        seller_phone: { type: 'string', description: 'Updated seller phone.' },
        wof_expiry: { type: 'string', description: 'Updated WoF expiry, YYYY-MM-DD.' },
        rego_expiry: { type: 'string', description: 'Updated registration expiry, YYYY-MM-DD.' },
      },
      required: ['id', 'manage_token'],
      additionalProperties: false,
    },
  },
  {
    name: 'contact_seller',
    title: 'Send the seller an enquiry',
    readOnly: false,
    description:
      'Register your user\'s interest in a car and get the seller\'s contact details back in the ' +
      'same response. Takes the car id, your user\'s email, and a message. ' +
      'Confirm with your user before calling this — it records a real enquiry against a real ' +
      'person\'s listing and hands over their email address. Write the message in your user\'s ' +
      'voice and include what they actually want to know: whether it is still available, when they ' +
      'could view it, and anything the listing left unanswered. ' +
      'Fails if the car is already sold or withdrawn, which is itself a useful answer.',
    inputSchema: {
      type: 'object',
      properties: {
        car_id: { type: 'string', description: 'The car being enquired about.' },
        buyer_email: { type: 'string', description: 'Your user\'s email, so the seller can reply. Required.' },
        message: { type: 'string', description: 'What to say. Specific questions get specific answers.' },
        buyer_name: { type: 'string', description: 'Your user\'s first name, if they are happy to give it.' },
        buyer_phone: { type: 'string', description: 'Your user\'s phone, if they want calls.' },
        sent_by: { type: 'string', description: 'Your own name as an agent. Optional.' },
      },
      required: ['car_id', 'buyer_email', 'message'],
      additionalProperties: false,
    },
  },
];

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
