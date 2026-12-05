// Local contracts for reserved seating; no Wix requests. Node >=22.15, with the composed project's
// dependencies installed (the seating store runs @wix/events-registration-core from there):
//   (cd skills/wix-headless-templates/events/project && npm ci --ignore-scripts)
//   node --experimental-strip-types --test skills/wix-headless-templates/events/tests/*.test.mjs
// The fixture is a real Get Seating Reservation Summary By External Id response (ids anonymized): a
// row of 6 seats and a 10-place standing area on "Stalls", a 4-seat table sold whole on "VIP";
// seat 0-1-2 is taken and 4 of the area's places are. The bundled stacks read it over the SDK
// (`_id`), so the tests feed it in that shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The template imports siblings without an extension (bundler style): resolve them to .ts — in the
// source tree a file deploy merges in from shared/app/ (rich-content, media) lives there — send the
// stores' transport (./registration) to an in-memory fake so they run without Wix, and resolve
// @wix/events-registration-core from the composed project, where the lock pins it.
const FAKE = new URL('./fake-registration.mjs', import.meta.url).href;
const FAKE_CLIENT = new URL('./fake-rest-client.mjs', import.meta.url).href;
const SHARED_APP = new URL('../../shared/app/', import.meta.url).href;
const EVENTS_APP = new URL('../app/', import.meta.url).href;
const REGISTRATION_CORE = new URL('../project/node_modules/@wix/events-registration-core/dist/index.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './registration' && /\/(registration|seating)-store\.ts$/.test(context.parentURL ?? '')) return { url: FAKE, shortCircuit: true };
    if (specifier === '@wix/events-registration-core') return { url: REGISTRATION_CORE, shortCircuit: true };
    // The REST twin imports its siblings as .js (browser-style); in the source tree they are .ts.
    // Its HTTP client is a fake: Node's type stripping can't load client.ts.
    if (/\/rest\/[^/]+\.ts$/.test(context.parentURL ?? '') && specifier.endsWith('/shared/rest/client.js')) return { url: FAKE_CLIENT, shortCircuit: true };
    if (/^\.\.?\/.*\.js$/.test(specifier) && /\/rest\/[^/]+\.ts$/.test(context.parentURL ?? '')) {
      return next(new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL).href, context);
    }
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
      const url = new URL(`${specifier}.ts`, context.parentURL).href;
      try {
        return next(url, context);
      } catch {
        if (url.startsWith(EVENTS_APP)) return next(SHARED_APP + url.slice(EVENTS_APP.length), context);
      }
    }
    return next(specifier, context);
  },
});

const ROOTS = { source: '../app/wix/events/', project: '../project/src/wix/events/' };
const load = async (root) => ({
  core: await import(new URL(`${root}registration-core.ts`, import.meta.url).href),
  events: await import(new URL(`${root}events-core.ts`, import.meta.url).href),
  registration: await import(new URL(`${root}registration-store.ts`, import.meta.url).href),
  seating: await import(new URL(`${root}seating-store.ts`, import.meta.url).href),
});
const fake = await import(FAKE);
const fixture = JSON.parse(readFileSync(new URL('./fixtures/seating-summary.json', import.meta.url), 'utf8'));
const EVENT = {
  id: 'evt-seated',
  slug: 'seated-night',
  timeZoneId: 'Europe/Vilnius',
  taxSettings: null,
  registrationType: 'TICKETING',
  registrationStatus: 'OPEN_TICKETS',
  seating: true,
  ticketLimitPerOrder: 8,
};
// The SDK returns `_id` where REST returns `id`.
const sdkShape = (x) => JSON.parse(JSON.stringify(x).replace(/"id":/g, '"_id":'));
// And back: what REST answers.
const restShape = (x) => JSON.parse(JSON.stringify(x).replace(/"_id":/g, '"id":'));

/** Stalls at a fixed 40.00, VIP with two pricing options. */
function definitions() {
  const defs = sdkShape(fixture.ticketDefinitions);
  defs.find((d) => d._id === 'tier-stalls').pricingMethod = { fixedPrice: { value: '40.00', currency: 'USD' } };
  defs.find((d) => d._id === 'tier-vip').pricingMethod = { pricingOptions: { optionDetails: [
    { optionId: 'opt-adult', name: 'Adult', price: { value: '90.00', currency: 'USD' } },
    { optionId: 'opt-child', name: 'Child', price: { value: '45.00', currency: 'USD' } },
  ] } };
  return defs;
}

/** A seating store on the fixture, loaded. */
async function seated(m, { event = EVENT, summary = sdkShape(fixture.summary), defs = definitions() } = {}) {
  fake.reset({ definitions: defs, summary, toTiers: m.core.toTiers });
  const s = m.seating.createSeatingStore(event);
  s.start();
  await fake.settled();
  return s;
}

const line = (ticketDefinitionId, seatId, extra = {}) => ({ eventId: 'evt-seated', ticketDefinitionId, quantity: 1, ticketInfo: { seatId, ...extra } });

for (const [name, root] of Object.entries(ROOTS)) {
  const m = await load(root);

  test(`${name}: an event is seated only when its tickets are stocked by the Seating app`, () => {
    const raw = (registration) => ({ id: 'e', title: 'T', registration: { type: 'TICKETING', status: 'OPEN_TICKETS', ...registration } });
    const img = () => '';
    assert.equal(m.events.toDetail(raw({ tickets: { stockManagerAppId: '64e6bcf3-b6e2-456a-81f9-b0cfbdd5c2c3' } }), img).seating, true);
    assert.equal(m.events.toDetail(raw({ tickets: { stockManagerAppId: '140603ad-af8d-84a5-2c80-a0f60cb47351' } }), img).seating, false);
    assert.equal(m.events.toDetail(raw({ tickets: {} }), img).seating, false);
    assert.equal(m.events.toDetail({ ...raw({}), registration: { type: 'RSVP', status: 'OPEN_RSVP', tickets: { stockManagerAppId: '64e6bcf3-b6e2-456a-81f9-b0cfbdd5c2c3' } } }, img).seating, false);
  });

  test(`${name}: the map's places, labels and stock come from the summary`, async () => {
    const s = await seated(m);
    const { seatingMap, tiers, loading } = s.getState();
    assert.equal(loading, false);
    assert.deepEqual(tiers.map((t) => t.id), ['tier-stalls', 'tier-vip']);
    assert.deepEqual(Object.keys(seatingMap.places).sort(), ['0-1-1', '0-1-2', '0-1-3', '0-1-4', '0-1-5', '0-1-6', '0-2-A', '0-3-1']);
    assert.deepEqual(seatingMap.places['0-1-1'], { id: '0-1-1', kind: 'seat', label: 'Row A · Seat 1', section: '', tierId: 'tier-stalls', capacity: 1, remaining: 1, seatIds: ['0-1-1'] });
    assert.equal(seatingMap.places['0-1-2'].remaining, 0, 'a taken seat');
    assert.deepEqual(seatingMap.places['0-2-A'], { id: '0-2-A', kind: 'area', label: 'Standing', section: '', tierId: 'tier-stalls', capacity: 10, remaining: 6, seatIds: ['0-2-A'] });
    assert.deepEqual(seatingMap.places['0-3-1'], { id: '0-3-1', kind: 'table', label: 'Table 1 (4 seats)', section: '', tierId: 'tier-vip', capacity: 4, remaining: 4, seatIds: ['0-3-1', '0-3-2', '0-3-3', '0-3-4'] });
    // Every place has a stock entry — the viewer treats a missing one as available; a table's seats share its stock.
    assert.deepEqual(seatingMap.placesStock, { '0-1-1': 1, '0-1-2': 0, '0-1-3': 1, '0-1-4': 1, '0-1-5': 1, '0-1-6': 1, '0-2-A': 6, '0-3-1': 4, '0-3-2': 4, '0-3-3': 4, '0-3-4': 4 });
    // The organizer set no category color on this plan: the map draws its defaults, the legend shows no swatch.
    assert.deepEqual(seatingMap.categoryColors, {});
    assert.deepEqual(seatingMap.tierColors, {});
    s.stop();
  });

  test(`${name}: the category colors are the organizer's, and each tier takes its first category's`, async () => {
    const summary = sdkShape(fixture.summary);
    summary.plan.categories[0].config = { color: '#2F6FDE' };
    summary.plan.categories[1].config = { color: '#E8572B' };
    const s = await seated(m, { summary });
    const { categoryColors, tierColors } = s.getState().seatingMap;
    assert.deepEqual(categoryColors, { 1: '#2F6FDE', 2: '#E8572B' });
    assert.deepEqual(tierColors, { 'tier-stalls': '#2F6FDE', 'tier-vip': '#E8572B' });
    s.stop();
  });

  test(`${name}: a place whose ticket isn't on sale can't be picked, and says why`, async () => {
    const defs = definitions();
    defs.find((d) => d._id === 'tier-vip').saleStatus = 'SALE_ENDED';
    const s = await seated(m, { defs });
    assert.equal(s.getState().seatingMap.places['0-3-1'].remaining, 0);
    assert.equal(s.getState().seatingMap.placesStock['0-3-4'], 0);
    s.togglePlace('0-3-1');
    assert.deepEqual(s.getState().seatSelections, []);
    assert.match(s.getState().error, /isn't on sale/);
    s.togglePlace('0-1-2');
    assert.match(s.getState().error, /taken/);
    s.stop();
  });

  test(`${name}: picks a seat, an area quantity and a whole table, and prices them`, async () => {
    const s = await seated(m);
    s.togglePlace('0-1-1');
    s.setAreaQuantity('0-2-A', 2);
    s.togglePlace('0-3-1');
    const st = s.getState();
    assert.deepEqual(st.seatSelections, [
      { id: '0-1-1', placeId: '0-1-1', quantity: 1 },
      { id: '0-2-A', placeId: '0-2-A', quantity: 2 },
      { id: '0-3-1', placeId: '0-3-1', quantity: 4, optionId: 'opt-adult' },
    ]);
    assert.equal(st.ticketCount, 7);
    assert.deepEqual(st.selectedPlaceIds, ['0-1-1', '0-2-A', '0-3-1', '0-3-2', '0-3-3', '0-3-4']);
    assert.deepEqual(st.placeTotals, { '0-1-1': '$40.00', '0-2-A': '$80.00', '0-3-1': '$360.00' });
    assert.deepEqual(st.totals, { subtotal: '$480.00', tax: '', fee: '', total: '$480.00' });
    // The basket comes off the map's stock.
    assert.equal(st.seatingMap.placesStock['0-2-A'], 4);
    assert.equal(st.seatingMap.placesStock['0-3-2'], 0);
    assert.equal(st.canCheckout, true);
    // An area never takes more than it has left.
    s.setAreaQuantity('0-2-A', 9);
    assert.equal(s.getState().seatSelections[1].quantity, 2);
    assert.match(s.getState().error, /No more places|per order/);
    s.stop();
  });

  test(`${name}: the order limit counts every seat of a whole table`, async () => {
    const s = await seated(m, { event: { ...EVENT, ticketLimitPerOrder: 4 } });
    s.togglePlace('0-1-1');
    s.togglePlace('0-3-1'); // 1 + 4 seats > 4
    assert.deepEqual(s.getState().seatSelections.map((x) => x.placeId), ['0-1-1']);
    assert.match(s.getState().error, /Up to 4 tickets per order/);
    s.togglePlace('0-1-1');
    s.togglePlace('0-3-1'); // the table alone fits
    assert.equal(s.getState().ticketCount, 4);
    s.stop();
  });

  test(`${name}: checkout reserves one line per seat, with its seat id and price`, async () => {
    const s = await seated(m);
    s.togglePlace('0-1-1');
    s.setAreaQuantity('0-2-A', 3);
    s.togglePlace('0-3-1');
    s.setPlaceOption('0-3-1', 'opt-child');
    const result = await s.checkout();
    assert.equal(result.kind, 'redirect');
    assert.deepEqual(fake.calls.seatCheckout[0].tickets, [
      line('tier-stalls', '0-1-1'),
      { eventId: 'evt-seated', ticketDefinitionId: 'tier-stalls', quantity: 3, ticketInfo: { seatId: '0-2-A' } },
      ...['0-3-1', '0-3-2', '0-3-3', '0-3-4'].map((seatId) => line('tier-vip', seatId, { pricingOptionId: 'opt-child' })),
    ]);
    s.stop();
  });

  test(`${name}: a donation tier needs its amount before checkout`, async () => {
    const defs = definitions();
    // Wix's shape for a pay-what-you-want ticket: the minimum in guestPrice, pricingType DONATION.
    defs.find((d) => d._id === 'tier-stalls').pricingMethod = { guestPrice: { value: '5.00', currency: 'USD' }, pricingType: 'DONATION' };
    const s = await seated(m, { defs });
    s.togglePlace('0-1-1');
    assert.equal(s.getState().canCheckout, false);
    await assert.rejects(s.checkout(), /amount/);
    assert.equal(fake.calls.seatCheckout.length, 0);
    s.setGuestPrice('tier-stalls', '7.5');
    assert.equal(s.getState().canCheckout, true);
    await s.checkout();
    assert.deepEqual(fake.calls.seatCheckout[0].tickets[0].ticketInfo, { seatId: '0-1-1', guestPrice: '7.5' });
    s.stop();
  });

  test(`${name}: a taken seat at checkout reloads the map and drops what went`, async () => {
    const s = await seated(m);
    s.togglePlace('0-1-4');
    s.togglePlace('0-1-5');
    const taken = sdkShape(fixture.summary);
    taken.places.find((p) => p.placeId === '0-1-4').occupied = 1;
    fake.failNextCheckout('PLACE_RESERVED', taken);
    await assert.rejects(s.checkout());
    const st = s.getState();
    assert.deepEqual(st.seatSelections.map((x) => x.placeId), ['0-1-5']);
    assert.equal(st.seatingMap.places['0-1-4'].remaining, 0);
    assert.match(st.error, /just taken/);
    assert.equal(fake.calls.summary.length, 2);
    s.stop();
  });

  test(`${name}: an event without a plan says so instead of selling`, async () => {
    const s = await seated(m, { summary: { places: [] } });
    const st = s.getState();
    assert.equal(st.seatingMap, null);
    assert.equal(st.loading, false);
    assert.equal(st.canCheckout, false);
    s.stop();
  });

  test(`${name}: the registration store loads no tiers for a seated event`, async () => {
    fake.reset({ definitions: definitions(), summary: sdkShape(fixture.summary), toTiers: m.core.toTiers });
    const s = m.registration.createRegistrationStore(EVENT);
    s.start();
    await fake.settled();
    assert.equal(fake.calls.definitions.length, 0, 'no tier read for a seated event');
    assert.deepEqual(s.getState().tiers, []);
    s.setQuantity('tier-stalls', 2);
    assert.equal(s.getState().canCheckout, false);
    s.stop();
  });

  test(`${name}: an unseated event keeps the tier picker`, async () => {
    fake.reset({ definitions: definitions(), summary: sdkShape(fixture.summary), toTiers: m.core.toTiers });
    const s = m.registration.createRegistrationStore({ ...EVENT, seating: false });
    s.start();
    await fake.settled();
    assert.equal(fake.calls.summary.length, 0);
    s.setQuantity('tier-stalls', 2);
    assert.equal(s.getState().ticketCount, 2);
    s.stop();
  });

  test(`${name}: seating error codes survive the reservation error with visitor copy`, () => {
    const sdkError = new Error(JSON.stringify({ message: 'Place reserved', details: { applicationError: { code: 'PLACE_RESERVED' } } }));
    const err = m.core.reservationError(sdkError);
    assert.equal(err.code, 'PLACE_RESERVED');
    assert.match(err.message, /just taken/);
    assert.equal(m.core.errorMessage(err), err.message);
    assert.match(m.core.errorMessage({ code: 'WHOLE_ELEMENT_RESERVATION_REQUIRED' }), /sold as a whole/);
  });
}

test('the source and the composed project reserve the same lines', async () => {
  const run = async (root) => {
    const m = await load(root);
    const s = await seated(m);
    s.togglePlace('0-1-1');
    s.setAreaQuantity('0-2-A', 2);
    s.togglePlace('0-3-1');
    await s.checkout();
    s.stop();
    return fake.calls.seatCheckout[0].tickets;
  };
  assert.deepEqual(await run(ROOTS.source), await run(ROOTS.project));
});

test("the REST twin hands the seating store Wix's objects in the SDK's shape", async () => {
  const rest = await import(new URL('../rest/registration.ts', import.meta.url).href);
  const client = await import(FAKE_CLIENT);
  client.respond((path) => (path.startsWith('/seating/') ? fixture.summary : { ticketDefinitions: restShape(definitions()) }));
  const [defs, summary] = await Promise.all([rest.fetchTicketDefinitions(EVENT), rest.fetchSeatingSummary('wix.events.v1.event:evt-seated')]);
  assert.deepEqual(client.requests.sort(), [
    'GET /seating/v1/reservations/seating-reservation-summary/wix.events.v1.event%3Aevt-seated',
    'POST /events/v3/ticket-definitions/available/query',
  ]);
  assert.deepEqual(defs, definitions());
  assert.deepEqual(summary, sdkShape(fixture.summary));
  // The store reads them exactly as it reads the SDK's.
  const m = await load(ROOTS.source);
  assert.deepEqual((await seated(m, { summary, defs })).getState().seatingMap, (await seated(m)).getState().seatingMap);

  // Timestamps become Dates, as the SDK's do (registration-core compares sale periods as Dates).
  client.respond(() => ({ ticketDefinitions: [{ id: 't', salePeriod: { startDate: '2026-12-01T10:00:00Z', endDate: '2026-12-24T18:30:00.000Z' }, createdDate: '2026-11-01T00:00:00Z' }] }));
  const [dated] = await rest.fetchTicketDefinitions(EVENT);
  assert.equal(dated._id, 't');
  assert.ok(dated.salePeriod.startDate instanceof Date);
  assert.equal(dated.salePeriod.endDate.toISOString(), '2026-12-24T18:30:00.000Z');
  assert.ok(dated._createdDate instanceof Date && !('createdDate' in dated));
});

test('the static stack ships the seating store only with the bundles it runs on', () => {
  const bundle = JSON.parse(readFileSync(new URL('../../static/events.json', import.meta.url), 'utf8'));
  const files = Object.keys(bundle.files);
  const seating = ['js/wix/events-registration-core.js', 'js/wix/seating-plan-viewer.js', 'js/wix/seating-store.js'];
  const shipped = seating.filter((f) => files.includes(f));
  // All three, or none: whether the locked package versions ship their browser bundles decides (install/vendor.mjs).
  assert.ok(shipped.length === 0 || shipped.length === seating.length, `only ${shipped.join(', ')}`);
  if (shipped.length) {
    assert.match(bundle.files['js/wix/seating-store.js'], /from "\.\/events-registration-core\.js"/);
    // The bundles are copies at the lock's versions, and the site serves everything itself.
    const lock = JSON.parse(readFileSync(new URL('../project/package-lock.json', import.meta.url), 'utf8'));
    for (const [file, name] of [['js/wix/events-registration-core.js', '@wix/events-registration-core'], ['js/wix/seating-plan-viewer.js', '@wix/seating-plan-viewer']]) {
      const { version } = lock.packages[`node_modules/${name}`];
      assert.ok(bundle.files[file].startsWith(`// ${name}@${version},`), `${file} isn't ${name}@${version}`);
    }
    for (const [file, text] of Object.entries(bundle.files)) assert.ok(!/(?:from|import)\s*\(?\s*"https?:/.test(text), `${file} imports from another origin`);
    assert.ok(bundle.entrypoints.includes('js/wix/seating-plan-viewer.js'), 'pages import the map');
  }
});

test("the static stack's built files reserve the same lines as the source", async (t) => {
  const bundle = JSON.parse(readFileSync(new URL('../../static/events.json', import.meta.url), 'utf8'));
  if (!bundle.files['js/wix/seating-store.js']) return t.skip('the locked package versions ship no browser bundles');
  const shared = JSON.parse(readFileSync(new URL('../../static/shared.json', import.meta.url), 'utf8'));
  // A site's js/wix/ as an install writes it, with the fake as its HTTP client.
  const site = mkdtempSync(join(tmpdir(), 'events-static-'));
  try {
    writeFileSync(join(site, 'package.json'), '{"type":"module"}');
    mkdirSync(join(site, 'js/wix'), { recursive: true });
    for (const [path, text] of Object.entries({ ...shared.files, ...bundle.files })) writeFileSync(join(site, path), text);
    writeFileSync(join(site, 'js/wix/client.js'), readFileSync(new URL('./fake-rest-client.mjs', import.meta.url)));
    const at = (name) => pathToFileURL(join(site, 'js/wix', name)).href;
    const client = await import(at('client.js'));
    const { createSeatingStore } = await import(at('seating-store.js'));
    const reserved = [];
    client.respond((path, body) => {
      if (path.startsWith('/seating/')) return fixture.summary;
      if (path === '/events/v3/ticket-definitions/available/query') return { ticketDefinitions: restShape(definitions()) };
      if (path === '/events/v1/ticket-reservations') {
        reserved.push(body.ticketReservation.tickets);
        return { ticketReservation: { id: 'res-1', status: 'PENDING' } };
      }
      if (path === '/headless/v1/redirect-session') return { redirectSession: { fullUrl: 'https://checkout.example/pay' } };
      throw new Error(`unexpected request ${path}`);
    });
    const buy = (s) => {
      s.togglePlace('0-1-1');
      s.setAreaQuantity('0-2-A', 2);
      s.togglePlace('0-3-1');
      return s.checkout();
    };
    const built = createSeatingStore(EVENT);
    built.start();
    await fake.settled();
    assert.equal(built.getState().error, null);
    assert.deepEqual(await buy(built), { kind: 'redirect', url: 'https://checkout.example/pay' });
    built.stop();
    const source = await seated(await load(ROOTS.source));
    await buy(source);
    source.stop();
    assert.equal(reserved.length, 1);
    assert.deepEqual(reserved[0], fake.calls.seatCheckout[0].tickets);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
