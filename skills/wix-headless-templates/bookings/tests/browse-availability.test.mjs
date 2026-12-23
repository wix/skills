// Browsing and availability: the gallery, the group size, the listing's structured data, the location
// order, the deep links (?date= ?time= ?resource= ?location=), next availability (the flow's own
// generation, and the listing cards' opt-in), the staff gender, and the class timetable. The rules in
// services-core, booking-core and timetable-core, the stores over stubbed transports, and both
// transports' gender retry. On the source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/browse-availability.test.mjs   (Node >=22.13)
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
      // phone-core is shared code: beside the solution's folder in a project, in shared/app/wix/ in the source.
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
const pad = (n) => String(n).padStart(2, '0');
const dayKeyIn = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// A browser URL for the stores: window.location and history.replaceState, removed after the test.
function withUrl(href) {
  const location = { href };
  globalThis.window = { location };
  globalThis.history = { state: null, replaceState(_state, _title, url) { location.href = url; } };
  return {
    params: () => new URL(location.href).searchParams,
    restore() { delete globalThis.window; delete globalThis.history; },
  };
}

const img = (id) => ({ id, url: `https://static.wixstatic.com/media/${id}`, width: 100, height: 100 });
const imgSrc = (value) => (typeof value === 'string' ? value : '');
const slot = (over = {}) => ({
  key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true,
  totalCapacity: 10, remainingCapacity: 4, waitlistCapacity: null, serviceId: 'svc-yoga', scheduleId: null, eventId: 'ev-1', eventTitle: 'Yoga',
  location: { id: 'loc-down', name: 'Downtown', type: 'BUSINESS' }, staff: [{ id: 'res-1', name: 'Dana' }], ...over,
});

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: the gallery keeps the owner's order, named by the service; the group size by type`, async () => {
    const sc = await load(`${root}/services-core.ts`);
    const raw = { name: 'Massage', type: 'APPOINTMENT', media: { items: [{ image: img('b') }, {}, { image: img('a') }] } };
    assert.deepEqual(sc.galleryOf(raw, imgSrc).map((i) => [i.url.split('/').pop(), i.alt]), [['b', 'Massage'], ['a', 'Massage']]);
    assert.deepEqual(sc.galleryOf({ name: 'x' }, imgSrc), []);
    assert.equal(sc.groupSizeOf({ type: 'CLASS', defaultCapacity: 12 }), 12);
    assert.equal(sc.groupSizeOf({ type: 'COURSE', defaultCapacity: 8 }), 8);
    assert.equal(sc.groupSizeOf({ type: 'APPOINTMENT', defaultCapacity: 1 }), null); // one-to-one
    assert.equal(sc.groupSizeOf({ type: 'APPOINTMENT', defaultCapacity: 4 }), 4); // a group appointment
    assert.equal(sc.groupSizeOf({ type: 'APPOINTMENT', defaultCapacity: 1, multipleParticipants: { enabled: true, maxGroupSize: 6 } }), 6);
    assert.equal(sc.groupSizeOf({ type: 'APPOINTMENT', multipleParticipants: { enabled: false, maxGroupSize: 6 } }), null);
    const detail = sc.toDetail({ ...raw, id: 's1', defaultCapacity: 1 }, imgSrc);
    assert.deepEqual([detail.images.length, detail.groupSize], [2, null]);
    assert.equal(sc.toSummary({ id: 'c', type: 'CLASS', defaultCapacity: 15 }, imgSrc).groupSize, 15);
  });

  test(`${root}: the service page's locations keep the owner's order on the service, each once`, async () => {
    const sc = await load(`${root}/services-core.ts`);
    const harbor = { id: 'loc-h', name: 'Harbor', type: 'BUSINESS' };
    const downtown = { id: 'loc-d', name: 'Downtown', type: 'BUSINESS' };
    const picked = sc.businessLocationsOf([harbor, { id: null, name: 'Your place', type: 'CUSTOMER' }, downtown, harbor, { id: null, name: '', type: 'BUSINESS' }]);
    assert.deepEqual(picked.map((l) => l.name), ['Harbor', 'Downtown']); // not alphabetical
    assert.deepEqual(sc.businessLocationsOf(undefined), []);
  });

  test(`${root}: the listing's ItemList structured data, with "<" escaped; the services read by id`, async () => {
    const sc = await load(`${root}/services-core.ts`);
    const data = sc.servicesJsonLd([{ slug: 'yoga', name: 'Yoga </script>', imageUrl: 'https://x/y.jpg' }, { slug: '', name: 'No page', imageUrl: '' }, { slug: 'pilates', name: 'Pilates', imageUrl: '' }], (slug) => `https://site.com/services/${slug}`);
    assert.equal(data['@type'], 'ItemList');
    assert.deepEqual(data.itemListElement.map((e) => [e.position, e.url, 'image' in e]), [[1, 'https://site.com/services/yoga', true], [2, 'https://site.com/services/pilates', false]]);
    const text = sc.jsonLdText(data);
    assert.ok(!text.includes('</script>'));
    assert.deepEqual(JSON.parse(text), data);
    assert.deepEqual(sc.servicesFilter({ ids: ['a', 'b'] }).id, { $in: ['a', 'b'] });
    assert.equal('id' in sc.servicesFilter({}), false);
  });

  test(`${root}: a staff gender rides on appointment requests and the booking, never beside a named staff member`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const from = new Date(2027, 0, 4);
    assert.deepEqual(core.appointmentSlotsRequest('svc', { from, choices: { requestedGender: 'ANY_FEMALE' } }).customerChoices, { requestedGender: { gender: 'ANY_FEMALE' } });
    assert.deepEqual(core.appointmentSlotsRequest('svc', { from, choices: { durationMinutes: 60, requestedGender: 'ANY_MALE' } }).customerChoices, { durationInMinutes: 60, requestedGender: { gender: 'ANY_MALE' } });
    assert.equal('customerChoices' in core.appointmentSlotsRequest('svc', { from, staffId: 'res-1', choices: { requestedGender: 'ANY_FEMALE' } }), false);
    assert.deepEqual(core.nextAvailableRequest({ id: 'svc', type: 'APPOINTMENT' }, { requestedGender: 'ANY_FEMALE' }).customerChoices, { requestedGender: { gender: 'ANY_FEMALE' } });
    assert.equal('customerChoices' in core.nextAvailableRequest({ id: 'svc', type: 'APPOINTMENT' }, { requestedGender: 'ANY_FEMALE', staffId: 'res-1' }), false);
    assert.equal('customerChoices' in core.classSlotsRequest('svc', { from, choices: { requestedGender: 'ANY_FEMALE' } }), false);

    const service = { id: 'svc', type: 'APPOINTMENT', paymentOption: 'ONLINE', scheduleId: 'sch', deposit: null };
    const s = { startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', scheduleId: 'sch', eventId: null, location: null, staff: [{ id: 'res-1', name: 'Dana' }] };
    assert.deepEqual(core.bookingRequest(service, s, { requestedGender: 'ANY_FEMALE' }).bookedEntity.slot.resourceSelections, [{ resourceTypeId: core.STAFF_RESOURCE_TYPE_ID, selectionMethod: 'ANY_RESOURCE', requestedGender: { gender: 'ANY_FEMALE' } }]);
    const named = core.bookingRequest(service, s, { staffId: 'res-1', requestedGender: 'ANY_FEMALE' }).bookedEntity.slot;
    assert.deepEqual([named.resource.id, 'resourceSelections' in named], ['res-1', false]);
  });

  test(`${root}: the site allows a gender only when it's on and the customer picks staff; a refusal is recognised on both transports`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    assert.equal(core.genderSelectionAllowed({ timeSlotsConfiguration: { staffSelection: { allowGenderSelection: true, strategy: 'CUSTOMER_MAY_CHOOSE' } } }), true);
    assert.equal(core.genderSelectionAllowed({ staffSelection: { allowGenderSelection: true } }), true); // the SDK unwraps
    assert.equal(core.genderSelectionAllowed({ timeSlotsConfiguration: { staffSelection: { allowGenderSelection: true, strategy: 'CUSTOMER_CANNOT_CHOOSE' } } }), false);
    assert.equal(core.genderSelectionAllowed({ timeSlotsConfiguration: { staffSelection: {} } }), false);
    assert.equal(core.genderSelectionAllowed(null), false);
    assert.match(core.TIME_SLOTS_CONFIGURATION_PATH, /^\/_api\/time-slots-config\/v1\/time-slots-configurations\/app\/13d21c63-/);
    assert.equal(core.isRequestedGenderRejected({ details: { applicationError: { code: 'REQUESTED_GENDER_NOT_ALLOWED' } } }), true);
    assert.equal(core.isRequestedGenderRejected({ code: 'REQUESTED_GENDER_NOT_ALLOWED' }), true);
    assert.equal(core.isRequestedGenderRejected({ code: 'SLOT_NOT_AVAILABLE' }), false);
    assert.deepEqual(core.withoutRequestedGender({ serviceId: 's', customerChoices: { requestedGender: { gender: 'ANY_MALE' } } }), { serviceId: 's' });
    assert.deepEqual(core.withoutRequestedGender({ customerChoices: { addOnIds: ['a'], requestedGender: { gender: 'ANY_MALE' } } }), { customerChoices: { addOnIds: ['a'] } });
  });

  test(`${root}: staff genders — read from Query Staff Members by resource id; a choice per gender the staff have; a staff member of it per slot`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    assert.deepEqual(core.STAFF_MEMBERS_QUERY, { query: { cursorPaging: { limit: 100 } } });
    const genders = core.toStaffGenders({ staffMembers: [
      { id: 'sm-1', resourceId: 'res-1', gender: 'FEMALE' },
      { _id: 'sm-2', resourceId: 'res-2', gender: 'MALE' },
      { id: 'sm-3', resourceId: 'res-3', gender: 'NON_BINARY' }, // not one of the two "any" choices
      { id: 'sm-4', resourceId: 'res-4' }, // kept private
    ] });
    assert.deepEqual(genders, { 'res-1': 'FEMALE', 'sm-1': 'FEMALE', 'res-2': 'MALE', 'sm-2': 'MALE' });
    assert.deepEqual(core.toStaffGenders(null), {});
    assert.deepEqual(core.genderOptionsOf(['res-1', 'res-2'], genders), ['ANY_FEMALE', 'ANY_MALE']);
    assert.deepEqual(core.genderOptionsOf(['res-2', 'res-3'], genders), ['ANY_MALE']);
    assert.deepEqual(core.genderOptionsOf(['res-3', 'res-4'], genders), []);
    const both = slot({ staff: [{ id: 'res-2', name: 'Avi' }, { id: 'res-1', name: 'Dana' }] });
    const avi = slot({ key: 'avi', staff: [{ id: 'res-2', name: 'Avi' }] });
    const nobody = slot({ key: 'none', staff: [] });
    assert.deepEqual([core.staffOfGender(both, 'ANY_FEMALE', genders), core.staffOfGender(avi, 'ANY_FEMALE', genders), core.staffOfGender(nobody, 'ANY_MALE', genders)], ['res-1', null, null]);
    assert.deepEqual(core.slotsWithGender([both, avi, nobody], 'ANY_FEMALE', genders).map((x) => x.key), ['k']);
    assert.deepEqual(core.slotsWithGender([both, avi, nobody], 'ANY_MALE', genders).map((x) => x.key), ['k', 'avi']);
  });

  test(`${root}: deep-link parameters — a real day, a 24-hour time, the slot they name, and the link to a slot`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    assert.equal(core.parseDayParam('2027-01-04'), '2027-01-04');
    assert.equal(core.parseDayParam('2027-02-30'), null);
    assert.equal(core.parseDayParam('tomorrow'), null);
    assert.equal(core.parseTimeParam('9:30'), '09:30');
    assert.equal(core.parseTimeParam('24:00'), null);
    const slots = [slot({ bookable: false, startLocal: '2027-01-04T09:00:00' }), slot(), slot({ dayKey: '2027-01-05', startLocal: '2027-01-05T10:00:00' })];
    assert.equal(core.slotAt(slots, '2027-01-04', '10:00'), slots[1]);
    assert.equal(core.slotAt(slots, '2027-01-04', '09:00'), null); // full
    assert.equal(core.withSlotParams('/services/yoga', slot()), '/services/yoga?date=2027-01-04&time=10%3A00&location=loc-down');
    assert.equal(core.withSlotParams('/service.html?slug=yoga&location=loc-down', slot()), '/service.html?slug=yoga&location=loc-down&date=2027-01-04&time=10%3A00');
    assert.equal(core.withSlotParams('/s', slot({ location: { id: null, name: '', type: 'CUSTOMER' } })), '/s?date=2027-01-04&time=10%3A00');
    assert.equal(core.toSlot({ serviceId: 'svc-1', localStartDate: '2027-01-04T10:00:00' }).serviceId, 'svc-1');
  });

  test(`${root}: runBounded keeps at most N calls in flight, the results in order, a failure as the fallback`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    let inFlight = 0;
    let most = 0;
    const out = await core.runBounded([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5 * (8 - n)));
      inFlight--;
      if (n === 4) throw new Error('nope');
      return n * 10;
    }, -1);
    assert.deepEqual(out, [10, 20, 30, -1, 50, 60, 70]);
    assert.equal(most, 3);
    assert.deepEqual(await core.runBounded([], 3, async () => 1, 0), []);
    const card = { type: 'APPOINTMENT', rateType: 'FIXED', hasAddOns: false };
    assert.equal(core.showsNextAvailabilityOnCard(card), true);
    assert.equal(core.showsNextAvailabilityOnCard({ ...card, onlineBookingEnabled: false }), false);
    assert.equal(core.showsNextAvailabilityOnCard({ ...card, rateType: 'VARIED' }), false);
    assert.equal(core.showsNextAvailabilityOnCard({ ...card, hasAddOns: true }), false);
    assert.equal(core.showsNextAvailabilityOnCard({ ...card, type: 'COURSE' }), false);
  });

  test(`${root}: the timetable asks for every service's sessions, maps them to their services and links each one`, async () => {
    const tc = await load(`${root}/timetable-core.ts`);
    const body = tc.timetableRequest({ from: new Date(2027, 0, 4, 15), days: 7, staffId: 'res-1', locationId: 'loc-down' });
    assert.equal('serviceIds' in body, false);
    assert.deepEqual([body.fromLocalDate, body.toLocalDate, body.includeNonBookable], ['2027-01-04T00:00:00', '2027-01-11T00:00:00', true]);
    assert.deepEqual(body.eventFilter, { 'resources.id': { $hasSome: ['res-1'] }, 'location.id': 'loc-down' });
    assert.equal('eventFilter' in tc.timetableRequest({ from: new Date(2027, 0, 4), days: 1 }), false);
    assert.equal(tc.timetableRequest({ from: new Date(2027, 0, 4), days: 1, cursor: 'c2' }).cursorPaging.cursor, 'c2');

    const services = [{ id: 'svc-yoga', slug: 'yoga', name: 'Yoga' }, { id: 'svc-hiit', slug: 'hiit', name: 'HIIT' }];
    const sessions = tc.toTimetableSessions([
      slot({ serviceId: 'svc-hiit', eventId: 'ev-2', startLocal: '2027-01-04T10:00:00', staff: [{ id: 'res-2', name: 'Avi' }] }),
      slot({ serviceId: 'svc-hidden', eventId: 'ev-3' }),
      slot({ startLocal: '2027-01-04T08:00:00', endLocal: '2027-01-04T09:00:00', eventTitle: '' }),
    ], services, (slug) => `/service.html?slug=${slug}`);
    assert.deepEqual(sessions.map((s) => [s.key, s.serviceName, s.title, s.durationMinutes]), [['ev-1', 'Yoga', 'Yoga', 60], ['ev-2', 'HIIT', 'Yoga', 60]]);
    assert.equal(sessions[0].href, '/service.html?slug=yoga&date=2027-01-04&time=08%3A00&location=loc-down');
    const days = tc.timetableDays(new Date(2027, 0, 4), 3, sessions);
    assert.deepEqual(days.map((d) => [d.dayKey, d.sessions.length]), [['2027-01-04', 2], ['2027-01-05', 0], ['2027-01-06', 0]]);
    assert.deepEqual(tc.staffOptionsOf(sessions, [{ id: 'res-9', name: 'Zoe' }]).map((s) => s.name), ['Avi', 'Dana', 'Zoe']);
  });
}

// ---- the flow store over a stubbed transport ------------------------------------------------------------

const APPT = {
  id: 'svc', slug: 'massage', name: 'Massage', type: 'APPOINTMENT', rateType: 'FIXED', price: '$80', priceFrom: false, paymentOption: 'ONLINE', paymentOptions: ['ONLINE'],
  scheduleId: 'sch', deposit: null, planOnly: false, hasAddOns: false, offeredDays: [], formId: null, course: null, bookingClosesAt: null, requiresManualApproval: false,
  onlineBookingEnabled: true, maxParticipantsPerBooking: null, defaultCapacity: 1, locations: [], free: false, pricePer: '',
  staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }, { id: 'res-2', name: 'Avi', imageUrl: '' }],
};
const flowTransport = (overrides = {}) => ({
  bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }),
  fetchAddOnGroups: async () => [],
  fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
  fetchBusinessCountry: async () => null,
  fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }),
  fetchCourseAvailability: async () => null,
  fetchGenderSelection: async () => false, fetchStaffGenders: async () => ({}),
  fetchCurrentCart: async () => ({ cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] }), fetchCartTotals: async () => null, addBookingToCart: async () => ({ bookingIds: ['b'], cartId: 'c' }), checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout' }),
  previewParticipantsPrice: async () => null,
  fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }),
  fetchOfferedDays: async () => ({}),
  fetchServicePricing: async () => ({ option: null, rule: null }),
  fetchSessions: async () => ({ sessions: [], nextCursor: null }),
  fetchSlots: async () => ({ slots: [], timeZone: 'UTC' }),
  ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
  ...overrides,
});
const loadFlow = (root, overrides) => loadWith(`${root}/booking-flow-store.ts`, { './booking': stub(flowTransport(overrides)), '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: paging the week while next availability loads doesn't leave it loading`, async () => {
    let answer;
    const fetchNextAvailableSlots = () => new Promise((resolve) => { answer = resolve; });
    const store = (await loadFlow(root, { fetchNextAvailableSlots })).createBookingFlowStore(APPT, { syncUrl: false });
    store.start();
    await settle();
    assert.equal(store.getState().nextAvailable, null);
    store.nextWeek(); // a new slots generation while next availability is still out
    answer({ slots: [slot()], timeZone: 'UTC' });
    await settle();
    assert.deepEqual(store.getState().nextAvailable.map((s) => s.key), ['k']);

    // A newer next-availability request (a staff pick) still drops the older answer.
    const answers = [];
    const racing = (await loadFlow(root, { fetchNextAvailableSlots: (_s, o) => new Promise((resolve) => answers.push({ o, resolve })) })).createBookingFlowStore(APPT, { syncUrl: false });
    racing.start();
    await settle();
    racing.setStaffId('res-2');
    answers[1].resolve({ slots: [slot({ key: 'avi' })], timeZone: 'UTC' });
    answers[0].resolve({ slots: [slot({ key: 'anyone' })], timeZone: 'UTC' });
    await settle();
    assert.deepEqual(racing.getState().nextAvailable.map((s) => s.key), ['avi']);
  });

  test(`${root}: a link's ?date= and ?time= open that day with that time picked; picks are written back`, async () => {
    const day = dayKeyIn(3);
    const url = withUrl(`https://site.com/services/massage?date=${day}&time=10:00&resource=res-2&location=loc-h`);
    try {
      const windows = [];
      const fetchSlots = async (_s, w) => {
        windows.push(w);
        return { slots: [slot({ key: 'nine', dayKey: day, startLocal: `${day}T09:00:00` }), slot({ key: 'ten', dayKey: day, startLocal: `${day}T10:00:00` })], timeZone: 'UTC' };
      };
      const service = { ...APPT, locations: [{ id: 'loc-d', name: 'Downtown', type: 'BUSINESS' }, { id: 'loc-h', name: 'Harbor', type: 'BUSINESS' }] };
      const store = (await loadFlow(root, { fetchSlots })).createBookingFlowStore(service);
      assert.deepEqual([store.getState().activeDayKey, store.getState().staffId, store.getState().locationId], [day, 'res-2', 'loc-h']);
      store.start();
      await settle();
      const { windowStart } = store.getState();
      assert.equal(`${windowStart.getFullYear()}-${pad(windowStart.getMonth() + 1)}-${pad(windowStart.getDate())}`, day);
      assert.equal(store.getState().selectedSlot.key, 'ten');
      assert.deepEqual([windows[0].staffId, windows[0].locationId], ['res-2', 'loc-h']);

      store.setSelectedSlot(store.getState().days[0].slots[0]);
      assert.deepEqual([url.params().get('date'), url.params().get('time')], [day, '09:00']);
      store.setStaffId(undefined);
      store.setLocationId('loc-d');
      assert.deepEqual([url.params().get('resource'), url.params().get('location')], [null, 'loc-d']);
      await settle();
      // The time is picked once: a reload of the week doesn't pick it again.
      assert.equal(store.getState().selectedSlot, null);
      store.pickDay(dayKeyIn(4));
      assert.deepEqual([store.getState().activeDayKey, url.params().get('date')], [dayKeyIn(4), dayKeyIn(4)]);
      store.nextWeek();
      assert.deepEqual([store.getState().activeDayKey, url.params().get('date'), url.params().get('time')], [null, dayKeyIn(10), null]);
    } finally {
      url.restore();
    }
  });

  test(`${root}: a class's upcoming sessions start on a link's ?date=, like the day picker; without one, today`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const today = dayKeyIn(0);
    assert.equal(core.sessionsRequest('sch').fromLocalDate, `${today}T00:00:00`);
    assert.equal(core.sessionsRequest('sch', { fromDate: dayKeyIn(30) }).fromLocalDate, `${dayKeyIn(30)}T00:00:00`);
    assert.equal(core.sessionsRequest('sch', { fromDate: '2020-01-01' }).fromLocalDate, `${today}T00:00:00`); // past: today
    assert.equal(core.sessionsRequest('sch', { fromDate: 'soon' }).fromLocalDate, `${today}T00:00:00`);
    const day = dayKeyIn(20);
    const url = withUrl(`https://site.com/services/yoga?date=${day}`);
    try {
      const asked = [];
      const fetchSessions = async (_id, o) => { asked.push(o); return { sessions: [], nextCursor: o.cursor ? null : 'c2' }; };
      const store = (await loadFlow(root, { fetchSessions })).createBookingFlowStore({ ...APPT, type: 'CLASS' });
      store.start();
      await settle();
      await store.loadMoreSessions();
      assert.deepEqual(asked.map((o) => [o.fromDate, o.cursor]), [[day, undefined], [day, 'c2']]);
      const plain = (await loadFlow(root, { fetchSessions })).createBookingFlowStore({ ...APPT, type: 'CLASS' }, { syncUrl: false });
      plain.start();
      await settle();
      assert.equal(asked.at(-1).fromDate, undefined);
      // A running course's sessions start there too (it has no week of times to open).
      const course = (await loadFlow(root, { fetchSessions })).createBookingFlowStore({ ...APPT, type: 'COURSE', course: { startDate: `${dayKeyIn(-7)}T09:00:00Z`, endDate: `${dayKeyIn(60)}T09:00:00Z` } });
      assert.equal(course.getState().activeDayKey, null);
      course.start();
      await settle();
      assert.equal(asked.at(-1).fromDate, day);
    } finally {
      url.restore();
    }
  });

  test(`${root}: a past or malformed ?date= opens today; a day off the window moves it; syncUrl false touches no URL`, async () => {
    const url = withUrl('https://site.com/services/massage?date=2020-01-01&time=10:00');
    try {
      const store = (await loadFlow(root, {})).createBookingFlowStore(APPT);
      assert.equal(store.getState().activeDayKey, null);
      store.start();
      await settle();
      assert.equal(store.getState().selectedSlot, null);
      store.pickDay(dayKeyIn(9)); // outside this week
      const { windowStart } = store.getState();
      assert.equal(`${windowStart.getFullYear()}-${pad(windowStart.getMonth() + 1)}-${pad(windowStart.getDate())}`, dayKeyIn(9));
      const quiet = (await loadFlow(root, {})).createBookingFlowStore(APPT, { syncUrl: false });
      quiet.start();
      await settle();
      quiet.pickDay(dayKeyIn(1));
      assert.equal(url.params().get('date'), dayKeyIn(9));
    } finally {
      url.restore();
    }
  });

  test(`${root}: "any female / any male staff" — offered for the genders the staff have (setting or not), sent on the times and the booking, cleared by a named staff member`, async () => {
    const windows = [];
    const booked = [];
    let configAsked = 0;
    const flow = await loadFlow(root, {
      fetchGenderSelection: async () => { configAsked++; return false; }, // the owner's setting is off: it doesn't matter
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async (_s, w) => { windows.push(w); return { slots: [slot({ dayKey: dayKeyIn(1), startLocal: `${dayKeyIn(1)}T10:00:00` })], timeZone: 'UTC' }; },
      bookService: async (_s, _slot, _v, o) => { booked.push(o); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    const store = flow.createBookingFlowStore(APPT, { syncUrl: false });
    store.start();
    await settle();
    assert.deepEqual([store.getState().genderOptions, configAsked], [['ANY_FEMALE', 'ANY_MALE'], 0]);
    store.setStaffId('res-1');
    store.setRequestedGender('ANY_FEMALE'); // clears the named staff member
    await settle();
    assert.deepEqual([store.getState().requestedGender, store.getState().staffId], ['ANY_FEMALE', undefined]);
    assert.equal(windows.at(-1).choices.requestedGender, 'ANY_FEMALE');
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await store.book();
    assert.deepEqual([booked[0].requestedGender, booked[0].staffId], ['ANY_FEMALE', undefined]);
    store.setStaffId('res-2');
    await settle();
    assert.deepEqual([store.getState().requestedGender, windows.at(-1).choices.requestedGender, windows.at(-1).staffId], [null, null, 'res-2']);
    store.setRequestedGender('SOMEONE'); // not an option
    assert.equal(store.getState().requestedGender, null);

    // Only the genders the staff have: two women → only "any female".
    const women = (await loadFlow(root, { fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'FEMALE' }) })).createBookingFlowStore(APPT, { syncUrl: false });
    women.start();
    await settle();
    assert.deepEqual(women.getState().genderOptions, ['ANY_FEMALE']);
    women.setRequestedGender('ANY_MALE');
    assert.equal(women.getState().requestedGender, null);
    // Genders kept private (nothing comes back): nothing offered.
    const hidden = (await loadFlow(root, {})).createBookingFlowStore(APPT, { syncUrl: false });
    hidden.start();
    await settle();
    assert.deepEqual(hidden.getState().genderOptions, []);

    // A class: nothing offered and nothing asked.
    let asked = 0;
    const cls = (await loadFlow(root, { fetchStaffGenders: async () => { asked++; return { 'res-1': 'FEMALE' }; } })).createBookingFlowStore({ ...APPT, type: 'CLASS' }, { syncUrl: false });
    cls.start();
    await settle();
    assert.deepEqual([cls.getState().genderOptions, asked], [[], 0]);
  });

  test(`${root}: Wix refusing the gender keeps the choice: the times narrow to that gender's staff and the booking names one of them, with no gender`, async () => {
    const windows = [];
    const nexts = [];
    const booked = [];
    const day = dayKeyIn(1);
    const both = slot({ key: 'both', dayKey: day, startLocal: `${day}T10:00:00`, staff: [{ id: 'res-2', name: 'Avi' }, { id: 'res-1', name: 'Dana' }] });
    const avi = slot({ key: 'avi', dayKey: day, startLocal: `${day}T11:00:00`, staff: [{ id: 'res-2', name: 'Avi' }] });
    const flow = await loadFlow(root, {
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async (_s, w) => { windows.push(w); return { slots: [both, avi], timeZone: 'UTC', ...(w.choices?.requestedGender ? { genderRejected: true } : {}) }; },
      fetchNextAvailableSlots: async (_s, o) => { nexts.push(o); return { slots: [both, avi], timeZone: 'UTC', ...(o.requestedGender ? { genderRejected: true } : {}) }; },
      bookService: async (_s, _slot, _v, o) => { booked.push(o); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    const store = flow.createBookingFlowStore(APPT, { syncUrl: false });
    store.start();
    await settle();
    store.setRequestedGender('ANY_FEMALE');
    await settle();
    const st = store.getState();
    assert.deepEqual([st.genderOptions, st.requestedGender], [['ANY_FEMALE', 'ANY_MALE'], 'ANY_FEMALE']);
    assert.deepEqual(st.days.flatMap((d) => d.slots.map((x) => x.key)), ['both']); // only Dana is female
    store.setSelectedSlot(st.days[0].slots[0]);
    assert.equal(store.getState().summary.staff, 'Dana');
    await store.book();
    assert.deepEqual([booked[0].staffId, booked[0].requestedGender], ['res-1', null]); // a named staff member, never with a gender
    // From now on the gender isn't sent again this visit; the next pick narrows here too.
    store.setRequestedGender('ANY_MALE');
    await settle();
    assert.equal(windows.at(-1).choices.requestedGender, null);
    assert.equal(nexts.at(-1).requestedGender, null);
    assert.deepEqual(store.getState().days.flatMap((d) => d.slots.map((x) => x.key)), ['both', 'avi']);
    // Another service's surface in the same visit (the same module) still offers it, and doesn't send it.
    const other = flow.createBookingFlowStore({ ...APPT, id: 'svc-2' }, { syncUrl: false });
    other.start();
    await settle();
    assert.deepEqual(other.getState().genderOptions, ['ANY_FEMALE', 'ANY_MALE']);
    other.setRequestedGender('ANY_FEMALE');
    await settle();
    assert.equal(windows.at(-1).choices.requestedGender, null);
  });

  test(`${root}: times that take the gender and a booking that refuses it: the booking goes again naming a staff member of it`, async () => {
    const refused = Object.assign(new Error('refused'), { code: 'REQUESTED_GENDER_NOT_ALLOWED' });
    const booked = [];
    const carted = [];
    const day = dayKeyIn(1);
    const both = slot({ key: 'both', dayKey: day, startLocal: `${day}T10:00:00`, staff: [{ id: 'res-2', name: 'Avi' }, { id: 'res-1', name: 'Dana' }] });
    const avi = slot({ key: 'avi', dayKey: day, startLocal: `${day}T11:00:00`, staff: [{ id: 'res-2', name: 'Avi' }] });
    const flow = await loadFlow(root, {
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async () => ({ slots: [both, avi], timeZone: 'UTC' }), // the times take the gender
      bookService: async (_s, _slot, _v, o) => { booked.push(o); if (o.requestedGender) throw refused; return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
      addBookingToCart: async (_s, _slot, _v, o) => { carted.push(o); if (o.requestedGender) throw refused; return { bookingId: 'c', cartId: 'cart-1' }; },
    });
    const store = flow.createBookingFlowStore(APPT, { syncUrl: false });
    store.start();
    await settle();
    store.setRequestedGender('ANY_FEMALE');
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await store.book();
    assert.deepEqual(booked.map((o) => [o.requestedGender, o.staffId]), [['ANY_FEMALE', undefined], [null, 'res-1']]);
    assert.equal(store.getState().error, null);
    // The rest of the visit narrows here: Avi's 11:00 is gone for "any female", and the gender isn't sent.
    assert.deepEqual(store.getState().days.flatMap((d) => d.slots.map((x) => x.key)), ['both']);
    const cart = flow.createBookingFlowStore({ ...APPT, id: 'svc-2' }, { syncUrl: false });
    cart.start();
    await settle();
    cart.setRequestedGender('ANY_MALE');
    await settle();
    cart.setSelectedSlot(cart.getState().days[0].slots.find((x) => x.key === 'avi'));
    await cart.addToCart();
    assert.deepEqual(carted.map((o) => [o.requestedGender, o.staffId]), [[null, 'res-2']]);
    // No staff member of that gender on the slot: the refusal stands.
    const lone = await loadFlow(root, {
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async () => ({ slots: [avi], timeZone: 'UTC' }),
      bookService: async () => { throw refused; },
    });
    const solo = lone.createBookingFlowStore(APPT, { syncUrl: false });
    solo.start();
    await settle();
    solo.setRequestedGender('ANY_FEMALE');
    await settle();
    solo.setSelectedSlot(avi);
    await assert.rejects(solo.book());
    assert.ok(solo.getState().error);
    // The narrowed times no longer hold that slot: it is unpicked, so Book can't go again with any staff member.
    assert.equal(solo.getState().selectedSlot, null);
    assert.equal(solo.getState().canBook, false);
  });
}

// ---- both transports retry without a refused gender ------------------------------------------------------

const REFUSED = Object.assign(new Error('refused'), { details: { applicationError: { code: 'REQUESTED_GENDER_NOT_ALLOWED' } } });
const REST_REFUSED = Object.assign(new Error('refused'), { code: 'REQUESTED_GENDER_NOT_ALLOWED' });

for (const path of ['../app/wix/bookings/booking.ts', '../project/src/wix/bookings/booking.ts']) {
  test(`${path}: a refused gender is asked again without it, and the page says so`, async () => {
    const bodies = [];
    const listAvailabilityTimeSlots = async (body) => {
      bodies.push(body);
      if (body.customerChoices?.requestedGender) throw REFUSED;
      return { timeSlots: [{ localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:00:00', bookable: true }], timeZone: 'UTC' };
    };
    const getTimeSlotsConfigurationByAppId = async (appId) => ({ timeSlotsConfiguration: { staffSelection: { allowGenderSelection: appId.startsWith('13d21c63'), strategy: 'CUSTOMER_MAY_CHOOSE' } } });
    const booking = await loadWith(path, {
      '@wix/bookings': stub({ availabilityTimeSlots: { listAvailabilityTimeSlots }, eventTimeSlots: {}, bookings: {}, bookingsSettings: {}, services: {}, timeSlotsConfiguration: { getTimeSlotsConfigurationByAppId } }),
      '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart() {}, calculateCart() {}, placeOrder() {} }),
      '@wix/redirects': stub({ redirects: {} }),
      '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch: async () => ({ ok: true, json: async () => ({}) }) }),
      '../media': stub({ imgSrc: () => '' }),
    });
    const page = await booking.fetchSlots({ id: 'svc', type: 'APPOINTMENT' }, { from: new Date(2027, 0, 4), choices: { requestedGender: 'ANY_FEMALE' } });
    assert.deepEqual([page.slots.length, page.genderRejected, bodies.length, 'customerChoices' in bodies[1]], [1, true, 2, false]);
    const plain = await booking.fetchSlots({ id: 'svc', type: 'APPOINTMENT' }, { from: new Date(2027, 0, 4) });
    assert.equal('genderRejected' in plain, false);
    const next = await booking.fetchNextAvailableSlots({ id: 'svc', type: 'APPOINTMENT' }, { requestedGender: 'ANY_MALE' });
    assert.equal(next.genderRejected, true);
    assert.equal(await booking.fetchGenderSelection(), true);
  });

  test(`${path}: fetchStaffGenders reads Query Staff Members; a refused read offers nothing`, async () => {
    const posts = [];
    const loadBooking = (wixFetch) => loadWith(path, {
      '@wix/bookings': stub({ availabilityTimeSlots: {}, eventTimeSlots: {}, bookings: {}, bookingsSettings: {}, services: {}, timeSlotsConfiguration: {} }),
      '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart() {}, calculateCart() {}, placeOrder() {} }),
      '@wix/redirects': stub({ redirects: {} }),
      '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch }),
      '../media': stub({ imgSrc: () => '' }),
    });
    const booking = await loadBooking(async (url, init) => { posts.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ staffMembers: [{ id: 'sm-1', resourceId: 'res-1', gender: 'FEMALE' }] }) }; });
    assert.deepEqual(await booking.fetchStaffGenders(), { 'res-1': 'FEMALE', 'sm-1': 'FEMALE' });
    assert.deepEqual(posts, [{ url: '/bookings/v1/staff-members/query', body: { query: { cursorPaging: { limit: 100 } } } }]);
    const refused = await loadBooking(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    assert.deepEqual(await refused.fetchStaffGenders(), {});
  });
}

test('../rest/booking.ts: a refused gender is asked again without it; the configuration read is the SDK\'s path', async () => {
  const calls = [];
  const wixRequest = async (path, { body, method } = {}) => {
    calls.push({ path, body, method });
    if (path.startsWith('/_api/time-slots-config/')) return { timeSlotsConfiguration: { staffSelection: { allowGenderSelection: true, strategy: 'CUSTOMER_MUST_CHOOSE' } } };
    if (body?.customerChoices?.requestedGender) throw REST_REFUSED;
    return { timeSlots: [], timeZone: 'UTC' };
  };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest }) });
  const page = await booking.fetchSlots({ id: 'svc', type: 'APPOINTMENT' }, { from: new Date(2027, 0, 4), choices: { requestedGender: 'ANY_FEMALE' } });
  assert.deepEqual([page.genderRejected, calls.length, calls[0].path], [true, 2, '/service-availability/v2/time-slots']);
  assert.equal(await booking.fetchGenderSelection(), true);
  assert.deepEqual([calls.at(-1).path.endsWith('/app/13d21c63-b5ec-5912-8397-c3a5ddb27a97'), calls.at(-1).method], [true, 'GET']);
});

test('../rest/booking.ts: fetchStaffGenders reads Query Staff Members; a refused read offers nothing', async () => {
  const calls = [];
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => null, wixRequest: async (path, init) => { calls.push({ path, body: init?.body }); return { staffMembers: [{ id: 'sm-2', resourceId: 'res-2', gender: 'MALE' }] }; } }) });
  assert.deepEqual(await booking.fetchStaffGenders(), { 'res-2': 'MALE', 'sm-2': 'MALE' });
  assert.deepEqual(calls, [{ path: '/bookings/v1/staff-members/query', body: { query: { cursorPaging: { limit: 100 } } } }]);
  const refused = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => null, wixRequest: async () => { throw Object.assign(new Error('forbidden'), { status: 403 }); } }) });
  assert.deepEqual(await refused.fetchStaffGenders(), {});
});

// ---- the listing's next availability (opt-in) -------------------------------------------------------------

const card = (id, over = {}) => ({ id, slug: id, name: id, type: 'APPOINTMENT', rateType: 'FIXED', hasAddOns: false, onlineBookingEnabled: true, scheduleId: null, offeredDays: [], ...over });

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  const loadListing = (bookingStub, servicesStub) => loadWith(`${root}/services-store.ts`, {
    './booking': stub({ fetchOfferedDays: async () => ({}), fetchBookingsSettings: async () => ({ displayTimeZone: 'CUSTOMER', customerCanChange: false }), ...MEMBER_CALLS, resolveDisplayTimeZone: () => 'Asia/Tokyo', ...bookingStub }),
    './services': stub({ OTHER_LOCATIONS_ID: 'OTHER_LOCATIONS', SERVICES_PAGE_SIZE: 20, fetchBookingCategories: async () => [], fetchLocations: async () => ({ locations: [], hasOtherLocations: false }), fetchServices: async () => ({ items: [], hasMore: false }), ...servicesStub }),
  });

  test(`${root}: listing cards get their next time only when asked, a few calls at a time, eligible services only`, async () => {
    let inFlight = 0;
    let most = 0;
    const asked = [];
    const fetchNextAvailableSlots = async (service, options) => {
      asked.push([service.id, options.limit, options.timeZone]);
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      if (service.id === 'b') throw new Error('offline');
      return { slots: service.id === 'c' ? [] : [slot({ key: `${service.id}-next` })], timeZone: 'Asia/Tokyo' };
    };
    const items = [card('a'), card('b'), card('c'), card('d'), card('e'), card('course', { type: 'COURSE' }), card('varied', { rateType: 'VARIED' }), card('extras', { hasAddOns: true }), card('off', { onlineBookingEnabled: false })];
    const { createServicesStore } = await loadListing({ fetchNextAvailableSlots }, {});
    const store = createServicesStore({ initialServices: items, syncUrl: false, nextAvailable: true, nextAvailableConcurrency: 2 });
    store.start();
    await new Promise((r) => setTimeout(r, 80));
    const next = store.getState().nextAvailable;
    assert.deepEqual(Object.keys(next).sort(), ['a', 'b', 'c', 'd', 'e']);
    assert.deepEqual([next.a.key, next.b, next.c], ['a-next', null, null]);
    assert.equal(most, 2);
    assert.deepEqual(asked[0], ['a', 1, 'Asia/Tokyo']);

    const quiet = (await loadListing({ fetchNextAvailableSlots: async () => { throw new Error('not asked'); } }, {})).createServicesStore({ initialServices: items, syncUrl: false });
    quiet.start();
    await settle();
    assert.deepEqual(quiet.getState().nextAvailable, {});
  });

  test(`${root}: a filter change asks only for services not asked yet; a stop drops what was in flight`, async () => {
    const asked = [];
    const fetchNextAvailableSlots = async (service) => { asked.push(service.id); return { slots: [slot({ key: service.id })], timeZone: null }; };
    const fetchServices = async ({ categoryId }) => ({ items: categoryId ? [card('a'), card('z')] : [card('a')], hasMore: false });
    const { createServicesStore } = await loadListing({ fetchNextAvailableSlots }, { fetchServices });
    const store = createServicesStore({ syncUrl: false, nextAvailable: true });
    store.start();
    await settle();
    store.setActiveCategoryId('cat-1');
    await settle();
    assert.deepEqual(asked, ['a', 'z']);
    assert.deepEqual(Object.keys(store.getState().nextAvailable).sort(), ['a', 'z']);

    // StrictMode: stop and start while a call is out; it is asked again and the answer lands once.
    const pending = [];
    const slow = (await loadListing({ fetchNextAvailableSlots: (service) => new Promise((resolve) => pending.push({ service, resolve })) }, {}))
      .createServicesStore({ initialServices: [card('a')], syncUrl: false, nextAvailable: true });
    slow.start();
    await settle();
    slow.stop();
    slow.start();
    await settle();
    assert.equal(pending.length, 2);
    pending[0].resolve({ slots: [slot({ key: 'stale' })], timeZone: null });
    pending[1].resolve({ slots: [slot({ key: 'fresh' })], timeZone: null });
    await settle();
    assert.equal(slow.getState().nextAvailable.a.key, 'fresh');
  });

  test(`${root}: a card's next time follows the location filter — asked at that location, again when it changes`, async () => {
    const asked = [];
    const pending = [];
    const fetchNextAvailableSlots = (service, options) => new Promise((resolve) => {
      asked.push([service.id, options.locationId]);
      pending.push(() => resolve({ slots: [slot({ key: `${service.id}@${options.locationId ?? 'any'}` })], timeZone: null }));
    });
    const fetchServices = async () => ({ items: [card('a')], hasMore: false });
    const { createServicesStore } = await loadListing({ fetchNextAvailableSlots }, { fetchServices });
    const store = createServicesStore({ syncUrl: false, nextAvailable: true });
    store.start();
    await settle();
    // The filter moves before the first answer: that answer (every location) is dropped.
    store.setActiveLocationId('loc-b');
    await settle();
    pending.splice(0).forEach((answer) => answer());
    await settle();
    assert.deepEqual(asked, [['a', undefined], ['a', 'loc-b']]);
    assert.equal(store.getState().nextAvailable.a.key, 'a@loc-b');
    // A category change keeps the location's answers; "other locations" asks without a location.
    store.setActiveCategoryId('cat-1');
    await settle();
    assert.equal(asked.length, 2);
    store.setActiveLocationId('OTHER_LOCATIONS');
    await settle();
    assert.deepEqual(store.getState().nextAvailable, {});
    pending.splice(0).forEach((answer) => answer());
    await settle();
    assert.deepEqual(asked.at(-1), ['a', undefined]);
    assert.equal(store.getState().nextAvailable.a.key, 'a@any');
  });
}

// ---- the timetable store ---------------------------------------------------------------------------------

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  const loadTimetable = (timetableStub, bookingStub = {}) => loadWith(`${root}/timetable-store.ts`, {
    './booking': stub({ fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }), ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined, ...bookingStub }),
    './services': stub({ fetchLocations: async () => ({ locations: [{ id: 'loc-down', name: 'Downtown' }, { id: 'loc-h', name: 'Harbor' }], hasOtherLocations: false }) }),
    './timetable': stub(timetableStub),
  });
  const SERVICES = [{ id: 'svc-yoga', slug: 'yoga', name: 'Yoga' }];

  test(`${root}: the timetable lists a week of every service's sessions, each linked, and pages by its window`, async () => {
    const windows = [];
    const fetchTimetable = async (w) => {
      windows.push(w);
      const d = new Date(w.from);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return { slots: [slot({ dayKey: key, startLocal: `${key}T18:00:00`, endLocal: `${key}T19:00:00` }), slot({ serviceId: 'svc-gone', eventId: 'ev-x', dayKey: key, startLocal: `${key}T19:00:00` })], services: SERVICES, timeZone: 'Europe/London' };
    };
    const { createTimetableStore } = await loadTimetable({ fetchTimetable });
    const store = createTimetableStore({ serviceHref: (slug) => `/service.html?slug=${slug}` });
    assert.equal(store.getState().days, null);
    store.start();
    await settle();
    const s = store.getState();
    assert.deepEqual([s.days.length, s.days[0].dayKey, s.days[0].sessions.length, s.days[1].sessions.length], [7, dayKeyIn(0), 1, 0]);
    assert.equal(s.days[0].sessions[0].href, `/service.html?slug=yoga&date=${dayKeyIn(0)}&time=18%3A00&location=loc-down`);
    assert.deepEqual([s.locations.length, s.staff.map((m) => m.name), s.timeZone], [2, ['Dana'], 'Europe/London']);
    assert.deepEqual([windows[0].days, windows[0].staffId, windows[0].locationId], [7, null, null]);

    store.next();
    await settle();
    assert.equal(store.getState().days[0].dayKey, dayKeyIn(7));
    store.prev();
    store.prev(); // clamped to today
    await settle();
    assert.equal(store.getState().days[0].dayKey, dayKeyIn(0));
    store.setView('day');
    await settle();
    assert.deepEqual([store.getState().days.length, windows.at(-1).days], [1, 1]);
    store.next();
    await settle();
    assert.equal(store.getState().days[0].dayKey, dayKeyIn(1));
    store.setLocationId('loc-h');
    store.setStaffId('res-1');
    await settle();
    assert.deepEqual([windows.at(-1).locationId, windows.at(-1).staffId], ['loc-h', 'res-1']);
  });

  test(`${root}: a late window is dropped; a failed read is the error, not an endless load`, async () => {
    const pending = [];
    const { createTimetableStore } = await loadTimetable({ fetchTimetable: (w) => new Promise((resolve) => pending.push({ w, resolve })) });
    const store = createTimetableStore();
    store.start();
    await settle();
    store.setStaffId('res-1');
    pending[1].resolve({ slots: [slot({ dayKey: dayKeyIn(0), startLocal: `${dayKeyIn(0)}T08:00:00`, eventId: 'mine' })], services: SERVICES, timeZone: null });
    pending[0].resolve({ slots: [], services: [], timeZone: null });
    await settle();
    assert.deepEqual(store.getState().days[0].sessions.map((x) => x.key), ['mine']);

    const failing = (await loadTimetable({ fetchTimetable: async () => { throw new Error('offline'); } })).createTimetableStore();
    failing.start();
    await settle();
    assert.deepEqual([failing.getState().days, failing.getState().error], [[], 'offline']);
  });
}
