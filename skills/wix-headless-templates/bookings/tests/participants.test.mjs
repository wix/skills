// Participants and the prices that depend on them: the group appointment (its group size and one
// price per session), the participants cap less the seats the visitor's current cart already holds
// in the session, and a price by number of participants (Wix's Preview Price for the picked count,
// cached, booked with the range Wix chose, the "from" price when refused). The rules in services-core
// and booking-core, both transports over stubs, and the flow store over a stubbed transport. On the
// source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/participants.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

// The flow store's member calls (booking.ts): a visitor with no plans, bookings or reschedule.
const MEMBER_CALLS = { fetchMember: async () => null, fetchOwnedPlans: async () => [], fetchPlansToBuy: async () => [], fetchExistingBooking: async () => null, fetchRescheduledBooking: async () => null, rescheduleBooking: async () => {}, startPlanCheckout: async () => '' };

// The cores import types only, so the stripped source is a module on its own.
const load = async (path) => {
  const source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'));
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
};

// A module with its real siblings, and stubs for the named specifiers (the transports, the SDK, the REST client).
const stub = (exports) => new SyntheticModule(Object.keys(exports), function () {
  for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
});
async function loadWith(path, mocks) {
  const modules = new Map();
  async function loadTs(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const module = new SourceTextModule(stripTypeScriptTypes(await readFile(url, 'utf8')), { identifier: url.href });
    modules.set(url.href, module);
    await module.link((specifier, parent) => {
      const mock = mocks[specifier] ?? (specifier.endsWith('/client.js') ? mocks.client : undefined);
      if (mock) return mock;
      if (specifier === '../phone-core' && parent.identifier.includes('/app/wix/bookings/')) return loadTs(new URL('../../shared/app/wix/phone-core.ts', import.meta.url));
      return loadTs(new URL(`${specifier.replace(/\.js$/, '')}.ts`, parent.identifier));
    });
    return module;
  }
  const module = await loadTs(new URL(path, import.meta.url));
  await module.evaluate();
  return module.namespace;
}

const settle = () => new Promise((r) => setTimeout(r, 30));
const BOOKINGS_APP = '13d21c63-b5ec-5912-8397-c3a5ddb27a97';
const OPTION = 'opt-group';
const usd = (value) => ({ value: String(value), currency: 'USD' });
const slot = (over = {}) => ({
  key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true,
  totalCapacity: 10, remainingCapacity: 6, waitlistCapacity: null, serviceId: 'svc', scheduleId: null, eventId: 'ev-1', eventTitle: 'Yoga',
  location: null, staff: [{ id: 'res-1', name: 'Dana' }], ...over,
});
// The participant ranges of a service priced by group size, as Query Service Options And Variants returns them.
const groupVariants = (extraOptions = []) => ({ serviceOptionsAndVariantsList: [{
  options: { values: [{ id: OPTION, type: 'NUMBER_OF_PARTICIPANTS' }, ...extraOptions] },
  variants: { values: [
    { choices: [{ id: 'r-big', optionId: OPTION, participantRange: { minParticipants: 4 } }], price: usd(25) },
    { choices: [{ id: 'r-small', optionId: OPTION, participantRange: { minParticipants: 1, maxParticipants: 3, name: 'Small group' } }], price: usd(30) },
    { choices: [{ id: 'r-none', optionId: OPTION, participantRange: { minParticipants: 9 } }], price: { value: '', currency: 'USD' } },
  ] },
}] });
// What Preview Price answers for a count: the range it matched and the total.
const previewAnswer = (count, { choiceId = count >= 4 ? 'r-big' : 'r-small', per = count >= 4 ? 25 : 30 } = {}) => ({ priceInfo: {
  calculatedPrice: per * count,
  bookingLineItems: [{ serviceId: 'svc', serviceChoices: [{ numberOfParticipants: count, pricePerParticipant: per, choices: [{ optionId: OPTION, choiceId, participantRange: { minParticipants: 1 } }] }] }],
} });

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a group appointment takes a group, from its smallest; the others don't`, async () => {
    const sc = await load(`${root}/services-core.ts`);
    const group = { type: 'APPOINTMENT', defaultCapacity: 1, multipleParticipants: { enabled: true, minGroupSize: 2, maxGroupSize: 6 } };
    assert.deepEqual([sc.isGroupAppointment(group), sc.minParticipantsOf(group), sc.groupSizeOf(group)], [true, 2, 6]);
    // Off on the entity: one-to-one whatever the capacity says.
    const off = { type: 'APPOINTMENT', defaultCapacity: 4, multipleParticipants: { enabled: false } };
    assert.deepEqual([sc.isGroupAppointment(off), sc.minParticipantsOf(off), sc.groupSizeOf(off)], [false, 1, null]);
    // No field: a capacity above 1 is a group, like groupSizeOf reads it.
    assert.deepEqual([sc.isGroupAppointment({ type: 'APPOINTMENT', defaultCapacity: 4 }), sc.isGroupAppointment({ type: 'APPOINTMENT', defaultCapacity: 1 })], [true, false]);
    assert.equal(sc.isGroupAppointment({ type: 'CLASS', defaultCapacity: 12 }), false);
    // A smallest group above the largest is held to the largest; an unset or 1 is 1.
    assert.equal(sc.minParticipantsOf({ ...group, multipleParticipants: { enabled: true, minGroupSize: 9, maxGroupSize: 6 } }), 6);
    assert.equal(sc.minParticipantsOf({ type: 'CLASS', defaultCapacity: 12, multipleParticipants: { minGroupSize: 3 } }), 1);
    const summary = sc.toSummary({ id: 'g', ...group }, () => '');
    assert.deepEqual([summary.groupAppointment, summary.minParticipants, summary.groupSize], [true, 2, 6]);
  });

  test(`${root}: the participants cap — policy, group size, seats left less the cart's; one-to-one is 1`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const cls = { type: 'CLASS', maxParticipantsPerBooking: 5, defaultCapacity: 12 };
    assert.equal(core.maxParticipants(cls, { remainingCapacity: 8 }), 5);
    assert.equal(core.maxParticipants(cls, { remainingCapacity: 8 }, 4), 4); // 8 left, 4 already in the cart
    assert.equal(core.maxParticipants(cls, { remainingCapacity: 3 }, 3), 1); // none left: never below 1
    assert.equal(core.maxParticipants({ ...cls, maxParticipantsPerBooking: null }, null), 12);
    // A course passes its seats left as the slot's.
    assert.equal(core.maxParticipants({ type: 'COURSE', maxParticipantsPerBooking: null, defaultCapacity: 10 }, { remainingCapacity: 2 }), 2);
    const appt = { type: 'APPOINTMENT', maxParticipantsPerBooking: null, defaultCapacity: 1 };
    assert.equal(core.maxParticipants(appt, { remainingCapacity: 1 }), 1);
    const group = { ...appt, groupAppointment: true, groupSize: 6 };
    assert.equal(core.maxParticipants(group, { remainingCapacity: 10 }), 6);
    assert.equal(core.maxParticipants({ ...group, maxParticipantsPerBooking: 4 }, { remainingCapacity: 10 }), 4);
    assert.equal(core.maxParticipants(group, { remainingCapacity: 5 }, 2), 3);
    assert.equal(core.maxParticipants(group, null), 6);
    // Live sites answer an open group-appointment time as 1 of 1: it still takes the whole group.
    assert.equal(core.maxParticipants(group, { remainingCapacity: 1, totalCapacity: 1 }), 6);
    assert.equal(core.maxParticipants(group, { remainingCapacity: 0, totalCapacity: 1 }), 1);
    assert.equal(core.maxParticipants(cls, { remainingCapacity: 1, totalCapacity: 1 }), 1); // a class keeps its seats
  });

  test(`${root}: a group appointment's price covers the session; a CUSTOM choice there and the others are per person`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const group = { type: 'APPOINTMENT', groupAppointment: true };
    assert.equal(core.priceCoversOf(group), 'booking');
    assert.equal(core.priceCoversOf(group, { optionType: 'DURATION' }), 'booking');
    assert.equal(core.priceCoversOf(group, { optionType: 'CUSTOM' }), 'person');
    assert.equal(core.priceCoversOf({ type: 'CLASS' }), 'person');
    assert.equal(core.priceCoversOf({ type: 'APPOINTMENT', groupAppointment: false }), 'person');
    assert.equal(core.priceCoversOf({ type: 'CLASS' }, { previewed: true }), 'booking');
    // Priced by group size, before Wix's preview: a range's price is per participant, a group appointment's too.
    assert.equal(core.priceCoversOf(group, { byGroupSize: true }), 'person');
    assert.equal(core.priceCoversOf(group, { byGroupSize: true, previewed: true }), 'booking');
  });

  test(`${root}: the cart's Bookings lines become seats per session, matched to the session being booked`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const cart = { cart: { lineItems: [
      { source: { catalogReference: { appId: BOOKINGS_APP, catalogItemId: 'b-class' } } },
      { source: { catalogReference: { appId: 'stores-app', catalogItemId: 'product-1' } } },
      { catalogReference: { appId: BOOKINGS_APP, catalogItemId: 'b-appt' } },
      { source: { catalogReference: { appId: BOOKINGS_APP, catalogItemId: 'b-course' } } },
      { source: { catalogReference: { appId: BOOKINGS_APP, catalogItemId: 'b-gone' } } },
    ] } };
    const ids = core.cartBookingIdsOf(cart);
    assert.deepEqual(ids, ['b-class', 'b-appt', 'b-course', 'b-gone']);
    assert.deepEqual(core.cartBookingIdsOf(null), []);
    assert.deepEqual(core.cartBookingsQuery(ids), { query: { filter: { id: { $in: ids } }, cursorPaging: { limit: 4 } } });
    assert.deepEqual(core.cartBookingPages(Array.from({ length: 205 }, (_, i) => `b${i}`)).map((p) => p.length), [100, 100, 5]);

    const items = core.toCartBookings({ extendedBookings: [
      { booking: { id: 'b-course', bookedEntity: { schedule: { scheduleId: 'sch-course', serviceId: 'svc-course' } }, totalParticipants: 2 } },
      { booking: { id: 'b-class', bookedEntity: { slot: { serviceId: 'svc', eventId: 'ev-1', startDate: '2027-01-04T10:00:00Z', endDate: '2027-01-04T11:00:00Z' } },
        participantsChoices: { serviceChoices: [{ numberOfParticipants: 2 }, { numberOfParticipants: 1 }] } } },
      { booking: { _id: 'b-appt', bookedEntity: { slot: { serviceId: 'svc-appt', startDate: '2027-01-04T10:00:00', endDate: '2027-01-04T11:00:00', timezone: 'America/New_York', resource: { id: 'res-1' } } } } },
    ] }, ids);
    assert.deepEqual(items.map((i) => [i.bookingId, i.participants]), [['b-class', 3], ['b-appt', 1], ['b-course', 2]]);
    assert.deepEqual([items[1].start, items[1].staffId], [Date.parse('2027-01-04T15:00:00Z'), 'res-1']);

    const cls = { id: 'svc', type: 'CLASS', scheduleId: 'sch' };
    assert.equal(core.spotsHeldInCart(cls, slot(), items), 3);
    assert.equal(core.spotsHeldInCart(cls, slot({ eventId: 'ev-2' }), items), 0);
    assert.equal(core.spotsHeldInCart(cls, null, items), 0);
    assert.equal(core.spotsHeldInCart({ id: 'svc-course', type: 'COURSE', scheduleId: 'sch-course' }, null, items), 2);
    // An appointment: the same start and end instants, in the zone the times are shown in.
    const appt = { id: 'svc-appt', type: 'APPOINTMENT', scheduleId: null };
    const at = { eventId: null, startLocal: '2027-01-04T15:00:00', endLocal: '2027-01-04T16:00:00' };
    assert.equal(core.spotsHeldInCart(appt, at, items, { timeZone: 'UTC' }), 1);
    assert.equal(core.spotsHeldInCart(appt, at, items, { timeZone: 'UTC', staffId: 'res-1' }), 1);
    assert.equal(core.spotsHeldInCart(appt, at, items, { timeZone: 'UTC', staffId: 'res-2' }), 0);
    assert.equal(core.spotsHeldInCart(appt, { ...at, startLocal: '2027-01-04T14:00:00' }, items, { timeZone: 'UTC' }), 0);
    // Local times in a zone become the instant; one with its own offset is read as it is.
    assert.equal(core.instantOf('2027-07-01T09:00:00', 'Europe/London'), Date.parse('2027-07-01T08:00:00Z'));
    assert.equal(core.instantOf('2027-07-01T09:00:00+03:00', 'UTC'), Date.parse('2027-07-01T06:00:00Z'));
    assert.equal(core.instantOf('2027-07-01T09:00:00', null), null);
  });

  test(`${root}: a price by group size is a rule of ranges, previewed for the count, booked with the range Wix chose`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const rule = core.toPriceRule(groupVariants());
    assert.equal(rule.type, 'NUMBER_OF_PARTICIPANTS');
    assert.equal(rule.withDateTime, false);
    // Ranges in order of size, an unnamed one by its bounds; a variant without a price is no price.
    assert.deepEqual(rule.choices.map((c) => [c.id, c.label, c.price.replace(/\s/g, ''), c.participants]), [
      ['r-small', 'Small group', '$30', { min: 1, max: 3 }],
      ['r-big', '4+ people', '$25', { min: 4, max: null }],
    ]);
    assert.equal(core.toPriceRule(groupVariants([{ id: 'opt-when', type: 'DATE_TIME' }])).withDateTime, true);
    // Wix stores both bounds: an open range comes back as its highest count, 999, and reads as open.
    const stored = groupVariants(); for (const v of stored.serviceOptionsAndVariantsList[0].variants.values) for (const c of v.choices) if (c.participantRange && c.participantRange.maxParticipants == null) c.participantRange.maxParticipants = 999;
    assert.deepEqual(core.toPriceRule(stored).choices.map((c) => [c.label, c.participants]), [['Small group', { min: 1, max: 3 }], ['4+ people', { min: 4, max: null }]]);
    assert.deepEqual([core.participantRangeLabel({ min: 1, max: 1 }), core.participantRangeLabel({ min: 2, max: 2 }), core.participantRangeLabel({ min: 1, max: 3 })], ['1 person', '2 people', '1–3 people']);
    assert.equal(core.rulePriceFor(rule, slot()), null);

    // The input: the named staff member, else one the slot lists; a course needs no slot and no resource.
    const cls = { id: 'svc', type: 'CLASS' };
    assert.equal(core.participantsPreviewInput(cls, null, { participants: 2 }), null);
    const input = core.participantsPreviewInput(cls, slot(), { participants: 2, timeZone: 'UTC' });
    assert.deepEqual(input, { serviceId: 'svc', resourceId: 'res-1', participants: 2, slot: null });
    assert.equal(core.participantsPreviewInput(cls, slot(), { participants: 2, staffId: 'res-9' }).resourceId, 'res-9');
    assert.deepEqual(core.participantsPreviewInput({ id: 'c', type: 'COURSE' }, null, { participants: 0 }), { serviceId: 'c', resourceId: null, participants: 1, slot: null });
    // Priced by date and time too: the slot's local times go with their zone.
    const timed = core.participantsPreviewInput(cls, slot(), { participants: 3, timeZone: 'Europe/Paris', withDateTime: true });
    assert.deepEqual(timed.slot, { localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:00:00', timeZone: 'Europe/Paris' });
    assert.deepEqual(core.previewPriceRequest(input), { bookingLineItems: [{ serviceId: 'svc', resourceId: 'res-1', serviceChoices: [{ numberOfParticipants: 2 }] }] });
    assert.deepEqual(Object.keys(core.previewPriceRequest(timed).bookingLineItems[0]), ['serviceId', 'resourceId', 'localStartDate', 'localEndDate', 'timeZone', 'serviceChoices']);
    assert.notEqual(core.previewKey(input), core.previewKey({ ...input, participants: 3 }));
    assert.notEqual(core.previewKey(input), core.previewKey(timed));

    // The answer: the range to book and the total, in the service's currency.
    const preview = core.toParticipantsPreview(previewAnswer(4));
    assert.deepEqual(preview, { serviceChoices: [{ numberOfParticipants: 4, choices: [{ optionId: OPTION, choiceId: 'r-big' }] }], total: 100, perParticipant: 25 });
    assert.equal(core.previewedPrice(preview, 'USD').replace(/\s/g, ''), '$100');
    assert.equal(core.previewedPrice(preview, ''), '');
    assert.deepEqual(core.toParticipantsPreview({ priceInfo: { calculatedPrice: 0, bookingLineItems: [{ serviceChoices: [{ numberOfParticipants: 2, choices: [{}] }] }] } }), { serviceChoices: null, total: null, perParticipant: null });
    // A matched range priced at 0: a free booking — the total stays 0 and shows as a price, not the "From" price.
    const free = core.toParticipantsPreview({ priceInfo: { calculatedPrice: 0, bookingLineItems: [{ serviceChoices: [{ numberOfParticipants: 2, pricePerParticipant: 0, choices: [{ optionId: OPTION, choiceId: 'r-free', participantRange: { minParticipants: 1 } }] }] }] } });
    assert.deepEqual([free.total, free.serviceChoices], [0, [{ numberOfParticipants: 2, choices: [{ optionId: OPTION, choiceId: 'r-free' }] }]]);
    assert.equal(core.previewedPrice(free, 'USD').replace(/\s/g, ''), '$0');

    // Booked: the range Wix chose replaces totalParticipants; a price choice still wins over it.
    const SERVICE = { id: 'svc', type: 'CLASS', paymentOption: 'ONLINE', paymentOptions: ['ONLINE'], scheduleId: 'sch', deposit: null };
    const body = core.bookingRequest(SERVICE, slot(), { participants: 4, participantsChoices: preview.serviceChoices });
    assert.deepEqual([body.participantsChoices, 'totalParticipants' in body], [{ serviceChoices: preview.serviceChoices }, false]);
    assert.equal(core.bookingRequest(SERVICE, slot(), { participants: 4, participantsChoices: null }).totalParticipants, 4);
    const chosen = core.bookingRequest(SERVICE, slot(), { participants: 2, participantsChoices: preview.serviceChoices, priceChoice: { id: 'c-1', custom: null }, priceOption: { id: 'opt-c', type: 'CUSTOM' } });
    assert.deepEqual(chosen.participantsChoices.serviceChoices, [{ numberOfParticipants: 2, choices: [{ optionId: 'opt-c', choiceId: 'c-1' }] }]);
  });
}

// ---- both transports ------------------------------------------------------------------------------------

const sdkMocks = (wixFetch) => ({
  '@wix/bookings': stub({ availabilityTimeSlots: {}, eventTimeSlots: {}, bookings: {}, bookingsSettings: {}, services: {}, timeSlotsConfiguration: {} }),
  '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart() {}, calculateCart() {}, placeOrder() {} }),
  '@wix/redirects': stub({ redirects: {} }),
  '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch }),
  '../media': stub({ imgSrc: () => '' }),
});
const CART = { cart: { lineItems: [{ source: { catalogReference: { appId: BOOKINGS_APP, catalogItemId: 'b-1' } } }] } };
const READ = { extendedBookings: [{ booking: { id: 'b-1', bookedEntity: { slot: { serviceId: 'svc', eventId: 'ev-1' } }, totalParticipants: 2 } }] };
const INPUT = { serviceId: 'svc', resourceId: 'res-1', participants: 2, slot: null };

for (const path of ['../app/wix/bookings/booking.ts', '../project/src/wix/bookings/booking.ts']) {
  test(`${path}: the preview and the cart's bookings over wixFetch; a refusal or no cart answers null / []`, async () => {
    const calls = [];
    let refuse = false;
    const wixFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
      if (refuse) return { ok: false, status: url.includes('carts') ? 404 : 403, json: async () => ({}) };
      const json = url === '/bookings/v2/pricing/preview' ? previewAnswer(2) : url === '/ecom/v2/carts/current' ? CART : READ;
      return { ok: true, json: async () => json };
    };
    const booking = await loadWith(path, sdkMocks(wixFetch));
    const preview = await booking.previewParticipantsPrice(INPUT);
    assert.deepEqual([preview.total, calls[0].method, calls[0].body.bookingLineItems[0].serviceChoices], [60, 'POST', [{ numberOfParticipants: 2 }]]);
    const items = await booking.fetchCartBookings();
    assert.deepEqual(items.map((i) => [i.bookingId, i.eventId, i.participants]), [['b-1', 'ev-1', 2]]);
    assert.deepEqual(calls.slice(1).map((c) => [c.url, c.method]), [['/ecom/v2/carts/current', 'GET'], ['/_api/bookings-reader/v2/extended-bookings/query', 'POST']]);
    assert.deepEqual(calls[2].body.query.filter, { id: { $in: ['b-1'] } });
    refuse = true;
    assert.equal(await booking.previewParticipantsPrice(INPUT), null);
    assert.deepEqual(await booking.fetchCartBookings(), []);
  });
}

test('../rest/booking.ts: the preview and the cart\'s bookings over the visitor token; a refusal or no cart answers null / []', async () => {
  const calls = [];
  let refuse = false;
  const wixRequest = async (path, { body, method = 'POST' } = {}) => {
    calls.push({ path, body, method });
    if (refuse) throw Object.assign(new Error('refused'), { status: 403 });
    if (path === '/bookings/v2/pricing/preview') return previewAnswer(2);
    if (path === '/ecom/v2/carts/current') return CART;
    return READ;
  };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest }) });
  assert.equal((await booking.previewParticipantsPrice(INPUT)).total, 60);
  assert.deepEqual(calls[0].body, { bookingLineItems: [{ serviceId: 'svc', resourceId: 'res-1', serviceChoices: [{ numberOfParticipants: 2 }] }] });
  assert.deepEqual((await booking.fetchCartBookings()).map((i) => i.participants), [2]);
  assert.deepEqual(calls.slice(1).map((c) => [c.path, c.method]), [['/ecom/v2/carts/current', 'GET'], ['/_api/bookings-reader/v2/extended-bookings/query', 'POST']]);
  refuse = true;
  assert.equal(await booking.previewParticipantsPrice(INPUT), null);
  assert.deepEqual(await booking.fetchCartBookings(), []);
});

// ---- the flow store over a stubbed transport ------------------------------------------------------------

const EMPTY_CART = { cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] };
const BASE = {
  id: 'svc', slug: 'yoga', name: 'Yoga', rateType: 'FIXED', price: '$30', priceFrom: false, paymentOption: 'ONLINE', paymentOptions: ['ONLINE'],
  scheduleId: 'sch', deposit: null, planOnly: false, hasAddOns: false, offeredDays: [], formId: null, course: null, bookingClosesAt: null, requiresManualApproval: false,
  onlineBookingEnabled: true, locations: [], free: false, pricePer: '', staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }],
};
const CLASS = { ...BASE, type: 'CLASS', maxParticipantsPerBooking: 5, defaultCapacity: 10, groupSize: 10, groupAppointment: false, minParticipants: 1 };
const GROUP = { ...BASE, type: 'APPOINTMENT', maxParticipantsPerBooking: null, defaultCapacity: 1, groupSize: 6, groupAppointment: true, minParticipants: 2, price: '$120' };
const ONE_TO_ONE = { ...BASE, type: 'APPOINTMENT', maxParticipantsPerBooking: null, defaultCapacity: 1, groupSize: null, groupAppointment: false, minParticipants: 1 };
const transport = (overrides = {}) => stub({
  bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }),
  fetchAddOnGroups: async () => [],
  fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
  fetchBusinessCountry: async () => null,
  fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }),
  fetchCurrentCart: async () => ({ cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] }), fetchCartTotals: async () => null, addBookingToCart: async () => ({ bookingIds: ['b'], cartId: 'c' }), checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout' }),
  fetchCourseAvailability: async () => null,
  fetchGenderSelection: async () => false, fetchStaffGenders: async () => ({}),
  fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }),
  fetchOfferedDays: async () => ({}),
  fetchServicePricing: async () => ({ option: null, rule: null }),
  fetchSessions: async () => ({ sessions: [], nextCursor: null }),
  fetchSlots: async () => ({ slots: [slot()], timeZone: 'UTC' }),
  previewParticipantsPrice: async () => null,
  ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
  ...overrides,
});
const flow = async (root, service, overrides) => {
  const { createBookingFlowStore } = await loadWith(`${root}/booking-flow-store.ts`, { './booking': transport(overrides), '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });
  const store = createBookingFlowStore(service, { syncUrl: false });
  store.start();
  await settle();
  return store;
};

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a group appointment books from its smallest group, up to its seats; one price for the session`, async () => {
    const booked = [];
    let cartAsked = 0;
    const store = await flow(root, GROUP, {
      fetchSlots: async () => ({ slots: [slot({ eventId: null, remainingCapacity: 4 }), slot({ key: 'k2', eventId: null, remainingCapacity: 1, startLocal: '2027-01-04T12:00:00' })], timeZone: 'UTC' }),
      fetchCurrentCart: async () => { cartAsked++; return EMPTY_CART; },
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    assert.deepEqual([store.getState().participants, store.getState().minParticipants, cartAsked], [2, 2, 1]);
    const [roomy, tight] = store.getState().days[0].slots;
    store.setSelectedSlot(roomy);
    assert.deepEqual([store.getState().maxParticipants, store.getState().priceCovers, store.getState().price], [4, 'booking', '$120']);
    store.setParticipants(9);
    assert.equal(store.getState().participants, 4);
    store.setParticipants(1);
    assert.equal(store.getState().participants, 2);
    assert.equal(store.getState().canBook, true);
    await store.book();
    assert.equal(booked[0].participants, 2);
    // A time with fewer seats than the smallest group can't be booked.
    store.setSelectedSlot(tight);
    assert.deepEqual([store.getState().maxParticipants, store.getState().participants, store.getState().canBook], [1, 1, false]);
    store.stop();

    // A one-to-one appointment books one. Its cart is read once all the same: a booking in it can
    // clash with the pick, and it decides the promo-code choice.
    let asked = 0;
    const single = await flow(root, ONE_TO_ONE, { fetchCurrentCart: async () => { asked++; return EMPTY_CART; } });
    single.setSelectedSlot(single.getState().days[0].slots[0]);
    assert.deepEqual([single.getState().maxParticipants, single.getState().priceCovers, asked], [1, 'person', 1]);
    single.stop();
  });

  test(`${root}: the seats the cart holds in the session lower the cap`, async () => {
    const held = [{ bookingId: 'b-1', serviceId: 'svc', eventId: 'ev-1', scheduleId: null, start: null, end: null, staffId: null, participants: 2 }];
    const store = await flow(root, CLASS, { fetchCurrentCart: async () => ({ ...EMPTY_CART, count: 1, bookingIds: ['b-1'], bookings: held }), fetchSlots: async () => ({ slots: [slot({ remainingCapacity: 4 }), slot({ key: 'k2', eventId: 'ev-2', remainingCapacity: 4 })], timeZone: 'UTC' }) });
    const [same, other] = store.getState().days[0].slots;
    store.setSelectedSlot(other);
    store.setParticipants(4);
    assert.deepEqual([store.getState().maxParticipants, store.getState().participants], [4, 4]);
    // The session the cart already holds 2 seats in: 2 left, and the count follows the cap.
    store.setSelectedSlot(same);
    assert.deepEqual([store.getState().maxParticipants, store.getState().participants], [2, 2]);
    store.stop();
  });

  test(`${root}: a price by group size shows Wix's preview for the count and slot, cached, and books its range`, async () => {
    const asked = [];
    const booked = [];
    const rule = (await load(`${root}/booking-core.ts`)).toPriceRule(groupVariants());
    const store = await flow(root, { ...CLASS, rateType: 'VARIED', price: '$25', priceFrom: true }, {
      fetchServicePricing: async () => ({ option: null, rule }),
      previewParticipantsPrice: async (input) => {
        asked.push(input);
        const core = await load(`${root}/booking-core.ts`);
        return core.toParticipantsPreview(previewAnswer(input.participants));
      },
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    // No slot yet: nothing to preview, the "from" price.
    assert.deepEqual([store.getState().price, store.getState().priceFrom, asked.length], ['$25', true, 0]);
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().pricePending, true);
    await settle();
    const s1 = store.getState();
    assert.deepEqual([s1.price.replace(/\s/g, ''), s1.priceFrom, s1.pricePending, s1.priceCovers], ['$30', false, false, 'booking']);
    assert.deepEqual(asked[0], { serviceId: 'svc', resourceId: 'res-1', participants: 1, slot: null });
    store.setParticipants(4);
    await settle();
    assert.equal(store.getState().price.replace(/\s/g, ''), '$100');
    store.setParticipants(1); // asked before: from the cache
    await settle();
    assert.deepEqual([store.getState().price.replace(/\s/g, ''), asked.length], ['$30', 2]);
    store.setParticipants(4);
    await store.book();
    assert.deepEqual([booked[0].participants, booked[0].participantsChoices], [4, [{ numberOfParticipants: 4, choices: [{ optionId: OPTION, choiceId: 'r-big' }] }]]);
    assert.equal(asked.length, 2);
    store.stop();
  });

  test(`${root}: a group appointment priced by group size shows "From" per person until Wix previews the count and time — never the lowest price as the group's`, async () => {
    const rule = (await load(`${root}/booking-core.ts`)).toPriceRule(groupVariants());
    const core = await load(`${root}/booking-core.ts`);
    let answer;
    // The service's own price is the lowest range's; whatever its flag says, it is a minimum here.
    const store = await flow(root, { ...GROUP, rateType: 'VARIED', price: '$25', priceAmount: 25, currency: 'USD', priceFrom: false, minParticipants: 1 }, {
      fetchServicePricing: async () => ({ option: null, rule }),
      fetchSlots: async () => ({ slots: [slot({ eventId: null, remainingCapacity: 6 })], timeZone: 'UTC' }),
      previewParticipantsPrice: (input) => new Promise((resolve) => { answer = () => resolve(core.toParticipantsPreview(previewAnswer(input.participants))); }),
    });
    const before = store.getState();
    assert.deepEqual([before.participants, before.price, before.priceFrom, before.priceCovers, before.pricePending], [1, '$25', true, 'person', false]);
    assert.deepEqual([before.summary.priceFrom, before.summary.priceCovers, before.summary.subtotal], [true, 'person', '']);
    // A time picked, the preview out: still the From price.
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    const pending = store.getState();
    assert.deepEqual([pending.price, pending.priceFrom, pending.priceCovers, pending.pricePending], ['$25', true, 'person', true]);
    answer();
    await settle();
    const after = store.getState();
    assert.deepEqual([after.price.replace(/\s/g, ''), after.priceFrom, after.priceCovers, after.pricePending], ['$30', false, 'booking', false]);
    assert.equal(after.summary.subtotal.replace(/\s/g, ''), '$30');
    store.stop();
  });

  test(`${root}: book() and addToCart() send the selection submitted, never one changed while the preview is pending`, async () => {
    const rule = (await load(`${root}/booking-core.ts`)).toPriceRule(groupVariants());
    const core = await load(`${root}/booking-core.ts`);
    for (const call of ['book', 'addToCart']) {
      const pending = [];
      const sent = [];
      const record = async (_s, slotSent, _v, options) => { sent.push({ slot: slotSent?.key, staffId: options.staffId, participants: options.participants, choices: options.participantsChoices }); return call === 'book' ? { kind: 'confirmed', bookingId: 'b', orderId: null } : { bookingIds: ['b'], cartId: 'c' }; };
      const store = await flow(root, { ...CLASS, rateType: 'VARIED', price: '$25', priceFrom: true, staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }, { id: 'res-2', name: 'Noa', imageUrl: '' }] }, {
        fetchServicePricing: async () => ({ option: null, rule }),
        fetchSlots: async () => ({ slots: [slot(), slot({ key: 'k2', eventId: 'ev-2', startLocal: '2027-01-04T12:00:00', endLocal: '2027-01-04T13:00:00' })], timeZone: 'UTC' }),
        previewParticipantsPrice: (input) => new Promise((resolve) => pending.push(() => resolve(core.toParticipantsPreview(previewAnswer(input.participants))))),
        bookService: record,
        addBookingToCart: record,
      });
      store.setSelectedSlot(store.getState().days[0].slots[0]);
      store.setParticipants(2);
      const submitted = store[call]();
      // While Wix prices the two: four people, another staff member, another time.
      store.setParticipants(4);
      store.setStaffId('res-2');
      await settle();
      store.setSelectedSlot(store.getState().days[0].slots[1]);
      for (const answer of pending.splice(0)) answer();
      await submitted;
      assert.deepEqual(sent, [{ slot: 'k', staffId: undefined, participants: 2, choices: [{ numberOfParticipants: 2, choices: [{ optionId: OPTION, choiceId: 'r-small' }] }] }], call);
      store.stop();
    }
  });

  test(`${root}: a preview Wix refuses leaves the "from" price and books the plain count`, async () => {
    const booked = [];
    const rule = (await load(`${root}/booking-core.ts`)).toPriceRule(groupVariants());
    let asked = 0;
    const store = await flow(root, { ...CLASS, rateType: 'VARIED', price: '$25', priceFrom: true }, {
      fetchServicePricing: async () => ({ option: null, rule }),
      previewParticipantsPrice: async () => { asked++; return null; },
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    store.setParticipants(2);
    await settle();
    const s = store.getState();
    assert.deepEqual([s.price, s.priceFrom, s.pricePending, s.priceCovers, s.error], ['$25', true, false, 'person', null]);
    await store.book();
    assert.deepEqual([booked[0].participants, booked[0].participantsChoices], [2, null]);
    // A refused answer isn't kept: booking asked again.
    assert.ok(asked >= 3);
    store.stop();
  });
}
