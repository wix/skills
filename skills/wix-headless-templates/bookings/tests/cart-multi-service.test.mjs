// The cart, several bookings, multi-service appointments, the booking summary and the promo code:
// booking-cart-core (the current cart, the one-location rule, the update after the first add, the
// calculated totals, the clash with the cart, the promo-code choice, the summary), multi-service-core
// (shared locations, who may join, the availability body, the sequences, the booking ids, checkout),
// both transports over stubs (add to cart, checkout of the current cart, the promo code's checkout,
// the multi-service reads and booking), the flow store and the multi-service store over stubbed
// transports. On the source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/cart-multi-service.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

// The flow store's member calls (booking.ts): a visitor with no plans, bookings or reschedule.
const MEMBER_CALLS = { fetchMember: async () => null, fetchOwnedPlans: async () => [], fetchPlansToBuy: async () => [], fetchExistingBooking: async () => null, fetchRescheduledBooking: async () => null, rescheduleBooking: async () => {}, startPlanCheckout: async () => '' };

// A module with its real siblings, and stubs for the named specifiers (the transports, the SDK, the REST client).
const stub = (exports) => new SyntheticModule(Object.keys(exports), function () {
  for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
});
async function loadWith(path, mocks = {}) {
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
const STAFF_TYPE = '1cd44cf8-756f-41c3-bd90-3e2ffcaf1155';
const line = (bookingId, appId = BOOKINGS_APP) => ({ source: { catalogReference: { appId, catalogItemId: bookingId } } });
const at = (iso) => Date.parse(iso);
// A booking the cart holds (booking-core's CartBooking).
const held = (over = {}) => ({ bookingId: 'b-1', serviceId: 'svc', eventId: null, scheduleId: null, start: at('2027-01-04T10:00:00Z'), end: at('2027-01-04T11:00:00Z'), staffId: 'res-1', participants: 1, ...over });

// The browser the stores and transports navigate in.
const withWindow = async (fn) => {
  const before = globalThis.window;
  globalThis.window = { location: { href: '', origin: 'https://site.test' } };
  try {
    return await fn(globalThis.window);
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
};

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: the current cart, the one-location rule, and the update after the first add`, async () => {
    const core = await loadWith(`${root}/booking-cart-core.ts`);
    const cart = core.toCurrentCart({ cart: { id: 'cart-1', businessInfo: { locationId: 'loc-a' }, lineItems: [line('b-1'), line('p-1', 'stores-app')] } });
    assert.deepEqual(cart, { cartId: 'cart-1', count: 2, bookingIds: ['b-1'], locationId: 'loc-a' });
    assert.deepEqual(core.toCurrentCart(null), core.EMPTY_CART);
    // The SDK unwraps the cart.
    assert.equal(core.toCurrentCart({ _id: 'cart-2', lineItems: [] }).cartId, 'cart-2');

    assert.deepEqual(core.addToCurrentCartRequest(['b-9']), { catalogItems: [{ quantity: 1, catalogReference: { catalogItemId: 'b-9', appId: BOOKINGS_APP } }] });

    // One business location per cart; no location on either side never clashes.
    assert.equal(core.cartAtOtherLocation(cart, 'loc-b'), true);
    assert.equal(core.cartAtOtherLocation(cart, 'loc-a'), false);
    assert.equal(core.cartAtOtherLocation({ locationId: null }, 'loc-b'), false);
    assert.equal(core.cartAtOtherLocation(cart, null), false);
    assert.equal(core.differentLocationError().details.applicationError.code, 'CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION');

    // The first add: every line in the cart is one just added.
    assert.equal(core.isFirstAdd({ count: 1, bookingIds: ['b-9'] }, ['b-9']), true);
    assert.equal(core.isFirstAdd({ count: 2, bookingIds: ['b-1', 'b-9'] }, ['b-9']), false);
    assert.equal(core.isFirstAdd({ count: 2, bookingIds: ['b-9'] }, ['b-9']), false); // another app's line too

    const contact = { firstName: 'Dana', lastName: 'Levi', email: 'dana@example.com', phone: '+972501234567', contactId: 'c-1' };
    assert.deepEqual(core.currentCartUpdateRequest({ locationId: 'loc-a', contact }), {
      cart: {
        businessInfo: { locationId: 'loc-a' },
        customerInfo: { firstName: 'Dana', lastName: 'Levi', phone: '+972501234567', email: 'dana@example.com' },
        paymentInfo: { billingContact: { firstName: 'Dana', lastName: 'Levi', phone: '+972501234567' } },
      },
    });
    assert.deepEqual(core.currentCartUpdateRequest({ locationId: 'loc-a' }), { cart: { businessInfo: { locationId: 'loc-a' } } });
    assert.equal(core.currentCartUpdateRequest({}), null);
  });

  test(`${root}: the calculated totals of the current cart`, async () => {
    const core = await loadWith(`${root}/booking-cart-core.ts`);
    const totals = core.toCartTotals({
      cart: { businessInfo: { currencyCode: 'USD' } },
      summary: {
        priceSummary: { subtotal: { amount: '120' }, discount: { amount: '20' }, tax: { amount: '8.5' }, total: { amount: '108.5' } },
        paymentSummary: { payNow: { amount: '60' }, payLater: { amount: '48.5' } },
        discounts: [{ name: { original: 'Winter sale' } }],
      },
    });
    const plain = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/\s/g, '') : v]));
    assert.deepEqual(plain, { subtotal: '$120', discount: '$20', discountNames: ['Winter sale'], tax: '$8.50', total: '$108.50', payNow: '$60', payLater: '$48.50' });
    // Nothing off, nothing later: those stay empty; no summary: null.
    const none = core.toCartTotals({ cart: { businessInfo: { currencyCode: 'USD' } }, summary: { priceSummary: { subtotal: { amount: '50' }, discount: { amount: '0' }, total: { amount: '50' } } } });
    assert.deepEqual([none.discount, none.payLater, none.payNow.replace(/\s/g, '')], ['', '', '$50']);
    assert.equal(core.toCartTotals({ cart: {} }), null);
  });

  test(`${root}: a clash with the cart — the same named staff member at an overlapping time, or a session the cart fills`, async () => {
    const core = await loadWith(`${root}/booking-cart-core.ts`);
    const appt = (over) => ({ type: 'APPOINTMENT', staffId: 'res-1', slotStart: at('2027-01-04T10:30:00Z'), slotEnd: at('2027-01-04T11:30:00Z'), ...over });
    assert.equal(core.cartConflict(appt(), [held()]), true);
    // Back to back touches, doesn't overlap; another staff member, "any staff", or a class in the cart don't clash.
    assert.equal(core.cartConflict(appt({ slotStart: at('2027-01-04T11:00:00Z'), slotEnd: at('2027-01-04T12:00:00Z') }), [held()]), false);
    assert.equal(core.cartConflict(appt({ staffId: 'res-2' }), [held()]), false);
    assert.equal(core.cartConflict(appt({ staffId: null }), [held()]), false);
    assert.equal(core.cartConflict(appt(), [held({ eventId: 'ev-1' })]), false);
    // A class: only when the cart's own seats fill the session; a full session is already unbookable.
    assert.equal(core.cartConflict({ type: 'CLASS', seatsLeft: 2, heldInCart: 2 }, []), true);
    assert.equal(core.cartConflict({ type: 'CLASS', seatsLeft: 3, heldInCart: 2 }, []), false);
    assert.equal(core.cartConflict({ type: 'CLASS', seatsLeft: 0, heldInCart: 0 }, []), false);
    assert.equal(core.cartConflict({ type: 'COURSE', seatsLeft: 1, heldInCart: 1 }, []), true);
  });

  test(`${root}: the promo code is offered for a priced service paid in person with no bookings in the cart`, async () => {
    const core = await loadWith(`${root}/booking-cart-core.ts`);
    const base = { service: { free: false, cancellationFeeEnabled: false }, priceAmount: 60, paymentOption: 'OFFLINE', cartBookings: 0, cartLoaded: true };
    assert.equal(core.promoCodeOffered(base), true);
    assert.equal(core.promoCodeOffered({ ...base, paymentOption: 'ONLINE' }), false);
    assert.equal(core.promoCodeOffered({ ...base, cartBookings: 1 }), false);
    assert.equal(core.promoCodeOffered({ ...base, cartLoaded: false }), false);
    assert.equal(core.promoCodeOffered({ ...base, priceAmount: 0 }), false);
    assert.equal(core.promoCodeOffered({ ...base, priceAmount: null }), false);
    assert.equal(core.promoCodeOffered({ ...base, service: { free: false, cancellationFeeEnabled: true } }), false);
    // A save-card policy goes through the checkout page anyway (the card goes on file there).
    assert.equal(core.promoCodeOffered({ ...base, service: { free: false, cancellationFeeEnabled: false, saveCreditCardEnabled: true } }), false);

    // Ticked, checkout is required whatever is due (the code is entered there).
    const booking = await loadWith(`${root}/booking-core.ts`);
    const offline = { cart: { lineItems: [{ paymentConfig: { paymentOption: 'FULL_PAYMENT_OFFLINE' } }] }, summary: { priceSummary: { total: { amount: '60' } } } };
    assert.equal(booking.checkoutRequired({ cancellationFeeEnabled: false }, offline), false);
    assert.equal(booking.checkoutRequired({ cancellationFeeEnabled: false }, offline, { promoCode: true }), true);
    assert.equal(booking.checkoutRequired({ cancellationFeeEnabled: false, saveCreditCardEnabled: true }, offline), true);
  });

  test(`${root}: the booking summary sums the selection when every amount is known`, async () => {
    const core = await loadWith(`${root}/booking-cart-core.ts`);
    const input = {
      serviceName: 'Massage', dateTime: 'Mon, Jan 4 · 10:00 AM', location: 'Downtown', staff: 'Dana', duration: '1 hr', participants: 2,
      price: '$50', priceFrom: false, priceCovers: 'person', priceAmount: 50, currency: 'USD', basePrice: '$60', discountName: 'Winter', discountAtCheckout: false, free: false,
      addOns: [{ name: 'Oil', priceAmount: 10, currency: 'USD', quantity: 2 }, { name: 'Towel', priceAmount: 0, currency: '', quantity: 1 }],
      paymentOption: 'ONLINE', deposit: null, cartTotals: null,
    };
    const s = core.bookingSummaryOf(input);
    const money = (v) => v.replace(/\s/g, '');
    assert.deepEqual(s.addOns.map((a) => [a.label, money(a.price)]), [['+ Oil × 2', '$20'], ['+ Towel', '']]);
    assert.deepEqual([money(s.subtotal), money(s.payNow), s.payLater, s.taxAtCheckout, s.basePrice, s.discountName], ['$120', '$120', '', true, '$60', 'Winter']);
    // In person: all of it later. A deposit online: the deposit now.
    const later = core.bookingSummaryOf({ ...input, paymentOption: 'OFFLINE' });
    assert.deepEqual([later.payNow, money(later.payLater)], ['', '$120']);
    assert.equal(core.bookingSummaryOf({ ...input, deposit: '$20' }).payNow, '$20');
    // The whole booking's price counts once; a "from" price or an unknown amount isn't summed.
    assert.equal(money(core.bookingSummaryOf({ ...input, priceCovers: 'booking' }).subtotal), '$70');
    assert.equal(core.bookingSummaryOf({ ...input, priceFrom: true }).subtotal, '');
    assert.equal(core.bookingSummaryOf({ ...input, priceAmount: null }).subtotal, '');
    // Free: nothing to pay, no tax line.
    const free = core.bookingSummaryOf({ ...input, priceAmount: 0, free: true, addOns: [], price: 'Free' });
    assert.deepEqual([free.subtotal, free.payNow, free.payLater, free.taxAtCheckout], ['', '', '', false]);
  });

  test(`${root}: price amounts, the multi-service setting, and the different-location message`, async () => {
    const services = await loadWith(`${root}/services-core.ts`);
    const usd = (value) => ({ value: String(value), currency: 'USD' });
    assert.deepEqual([services.resolvePrice({ payment: { rateType: 'FIXED', fixed: { price: usd(80) } } }).priceAmount, services.resolvePrice({ payment: { rateType: 'FIXED', fixed: { price: usd(80) } } }).currency], [80, 'USD']);
    const discounted = services.resolvePrice({ payment: { rateType: 'FIXED', fixed: { price: usd(80) }, discountInfo: { discountName: 'Sale', priceAfterDiscount: usd(64) } } });
    assert.deepEqual([discounted.priceAmount, discounted.basePrice.replace(/\s/g, '')], [64, '$80']);
    assert.equal(services.resolvePrice({ payment: { rateType: 'VARIED', varied: { minPrice: usd(30), defaultPrice: usd(40) } } }).priceAmount, 30);
    assert.equal(services.resolvePrice({ payment: { rateType: 'NO_FEE' } }).priceAmount, 0);
    assert.deepEqual([services.resolvePrice({ payment: { rateType: 'CUSTOM', custom: { description: 'Ask' } } }).priceAmount, services.resolvePrice({ payment: { rateType: 'CUSTOM' } }).currency], [null, '']);

    assert.equal(services.toBookingsSettings({ bookingsSettings: { multiServiceAppointments: { enabled: true } } }).multiServiceAppointments, true);
    assert.equal(services.toBookingsSettings({}).multiServiceAppointments, false);

    const errors = await loadWith(`${root}/booking-errors-core.ts`);
    const failure = errors.toBookingFailure({ details: { applicationError: { code: 'CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION' } } });
    assert.match(failure.message, /different location from other services in your cart/);
  });

  test(`${root}: multi-service — shared locations, who may join, the availability body`, async () => {
    const core = await loadWith(`${root}/multi-service-core.ts`);
    const loc = (id) => ({ id, name: id, type: 'BUSINESS' });
    const appt = (id, locations, over = {}) => ({ id, type: 'APPOINTMENT', rateType: 'FIXED', groupAppointment: false, planOnly: false, onlineBookingEnabled: true, locations, ...over });
    assert.deepEqual(core.sharedLocationsOf([appt('a', [loc('x'), loc('y')]), appt('b', [loc('y'), loc('x')])]).map((l) => l.id), ['x', 'y']);
    assert.equal(core.sharedLocationsOf([appt('a', [loc('x')]), appt('b', [loc('y')])]), null);
    assert.deepEqual(core.sharedLocationsOf([appt('a', []), appt('b', [])]), []);
    assert.equal(core.sharedLocationsOf([appt('a', [loc('x')]), appt('b', [{ id: null, name: 'Home', type: 'CUSTOMER' }])]), null);
    // Two appointments at the customer's place: held there, no location id; a business location shared wins.
    const home = { id: null, name: 'Your location', type: 'CUSTOMER' };
    assert.deepEqual(core.sharedLocationOf([appt('a', [home]), appt('b', [home])]), { type: 'CUSTOMER', locations: [] });
    assert.deepEqual(core.sharedLocationOf([appt('a', [loc('x'), home]), appt('b', [home])]), { type: 'CUSTOMER', locations: [] });
    assert.deepEqual(core.sharedLocationOf([appt('a', [loc('x'), home]), appt('b', [loc('x'), home])]), { type: 'BUSINESS', locations: [loc('x')] });
    assert.deepEqual(core.sharedLocationOf([appt('a', []), appt('b', [])]), { type: 'BUSINESS', locations: [] });
    assert.equal(core.sharedLocationOf([appt('a', [home]), appt('b', [{ id: null, name: '1 Main St', type: 'CUSTOM' }])]), null);
    assert.equal(core.multiServiceRefusal([appt('a', [home])], appt('b', [home])), null);

    const picked = [appt('a', [loc('x')])];
    assert.equal(core.multiServiceRefusal(picked, appt('b', [loc('x')])), null);
    assert.match(core.multiServiceRefusal(picked, { ...appt('c', [loc('x')]), type: 'CLASS' }), /Only appointments/);
    assert.match(core.multiServiceRefusal(picked, appt('c', [loc('x')], { groupAppointment: true })), /group appointment/);
    assert.match(core.multiServiceRefusal(picked, appt('c', [loc('x')], { rateType: 'VARIED' })), /depends on a choice/);
    // One that needs the owner's approval is a request: it isn't confirmed with the others as booked.
    assert.equal(core.multiServiceRefusal(picked, appt('c', [loc('x')], { requiresManualApproval: true })), "This service needs the business's approval, so it's booked on its own.");
    assert.match(core.multiServiceRefusal(picked, appt('c', [loc('y')])), /same location/);
    const five = Array.from({ length: 5 }, (_, i) => appt(`s${i}`, [loc('x')]));
    assert.match(core.multiServiceRefusal(five, appt('s5', [loc('x')])), /up to 5/);

    const body = core.multiServiceSlotsRequest([{ serviceId: 'a' }, { serviceId: 'b', staffId: 'res-2' }], { from: new Date(2027, 0, 4, 15), days: 7, locationId: 'x', timeZone: 'Asia/Jerusalem' });
    assert.deepEqual(body, {
      services: [
        { serviceId: 'a', includeResourceTypeIds: [STAFF_TYPE] },
        { serviceId: 'b', includeResourceTypeIds: [STAFF_TYPE], resourceTypes: [{ resourceTypeId: STAFF_TYPE, resourceIds: ['res-2'] }] },
      ],
      location: { id: 'x', locationType: 'BUSINESS' },
      fromLocalDate: '2027-01-04T00:00:00',
      toLocalDate: '2027-01-11T00:00:00',
      timeZone: 'Asia/Jerusalem',
      cursorPaging: { limit: 1000 },
    });
    // The SDK spells the location id `_id`; no location id on a site without one; a later page sends only the cursor.
    assert.deepEqual(core.multiServiceSlotsRequest([{ serviceId: 'a' }], { locationId: 'x', idKey: '_id' }).location, { _id: 'x', locationType: 'BUSINESS' });
    assert.deepEqual(core.multiServiceSlotsRequest([{ serviceId: 'a' }], {}).location, { locationType: 'BUSINESS' });
    // Another shared type rides as itself, never with a business id.
    assert.deepEqual(core.multiServiceSlotsRequest([{ serviceId: 'a' }], { locationType: 'CUSTOMER', locationId: 'x' }).location, { locationType: 'CUSTOMER' });
    assert.deepEqual(core.multiServiceSlotsRequest([{ serviceId: 'a' }], { cursor: 'c2' }), { cursorPaging: { cursor: 'c2', limit: 1000 } });
  });

  test(`${root}: multi-service — the sequences, each part as a slot, the booking ids and checkout`, async () => {
    const core = await loadWith(`${root}/multi-service-core.ts`);
    const raw = (start, parts, over = {}) => ({
      localStartDate: start, localEndDate: parts.at(-1)[2], bookable: true, location: { id: 'x', name: 'Downtown', locationType: 'BUSINESS' },
      nestedTimeSlots: parts.map(([serviceId, s, e]) => ({ serviceId, localStartDate: s, localEndDate: e, scheduleId: `sch-${serviceId}`, availableResources: [{ resourceTypeId: STAFF_TYPE, resources: [{ id: `res-${serviceId}`, name: `Staff ${serviceId}` }] }] })),
      ...over,
    });
    const good = raw('2027-01-04T10:00:00', [['a', '2027-01-04T10:00:00', '2027-01-04T11:00:00'], ['b', '2027-01-04T11:00:00', '2027-01-04T11:30:00']]);
    const early = raw('2027-01-04T09:00:00', [['a', '2027-01-04T09:00:00', '2027-01-04T10:00:00'], ['b', '2027-01-04T10:00:00', '2027-01-04T10:30:00']]);
    const wrongOrder = raw('2027-01-04T12:00:00', [['b', '2027-01-04T12:00:00', '2027-01-04T12:30:00'], ['a', '2027-01-04T12:30:00', '2027-01-04T13:30:00']]);
    const slots = core.toMultiServiceSlots([good, wrongOrder, early, good], ['a', 'b']);
    assert.deepEqual(slots.map((s) => s.startLocal), ['2027-01-04T09:00:00', '2027-01-04T10:00:00']);
    const slot = slots[1];
    assert.deepEqual(slot.parts[1], { serviceId: 'b', scheduleId: 'sch-b', startLocal: '2027-01-04T11:00:00', endLocal: '2027-01-04T11:30:00', staff: [{ id: 'res-b', name: 'Staff b' }] });
    assert.deepEqual(core.groupByDay(slots).map((d) => [d.dayKey, d.slots.length]), [['2027-01-04', 2]]);

    // Part 1 books like a one-service appointment at its own time, with its schedule and the sequence's location.
    const part = core.partAsSlot(slot, 1);
    assert.deepEqual([part.startLocal, part.endLocal, part.scheduleId, part.location.id, part.eventId], ['2027-01-04T11:00:00', '2027-01-04T11:30:00', 'sch-b', 'x', null]);
    const booking = await loadWith(`${root}/booking-core.ts`);
    const entity = booking.bookingRequest({ id: 'b', type: 'APPOINTMENT', paymentOption: 'ONLINE', paymentOptions: ['ONLINE', 'OFFLINE'], scheduleId: 'svc-sch', deposit: null }, part, { paymentOption: 'OFFLINE', timeZone: 'UTC' });
    assert.deepEqual([entity.bookedEntity.slot.scheduleId, entity.bookedEntity.slot.startDate, entity.selectedPaymentOption], ['sch-b', '2027-01-04T11:00:00', 'OFFLINE']);

    assert.deepEqual(core.multiServiceBookingIdsOf({ multiServiceBooking: { bookings: [{ bookingId: 'b-1' }, { booking: { id: 'b-2' } }] } }), ['b-1', 'b-2']);
    assert.throws(() => core.multiServiceBookingIdsOf({ multiServiceBooking: { bookings: [{ bookingId: 'b-1' }, {}] } }), /couldn't be created/);
    assert.deepEqual(Object.keys(core.multiServiceBookingOptions({ email: 'x' })), ['multiServiceBookingType', 'participantNotification', 'sendSmsReminder', 'formSubmission', 'returnFullEntity']);

    const calc = (total, options) => ({ summary: { priceSummary: { total: { amount: String(total) } } }, cart: { lineItems: options.map((paymentOption) => ({ paymentConfig: { paymentOption } })) } });
    const plain = [{ cancellationFeeEnabled: false }, { cancellationFeeEnabled: false }];
    assert.equal(core.multiServiceCheckoutRequired(plain, calc(90, ['FULL_PAYMENT_OFFLINE', 'FULL_PAYMENT_OFFLINE'])), false);
    assert.equal(core.multiServiceCheckoutRequired(plain, calc(90, ['FULL_PAYMENT_OFFLINE', 'FULL_PAYMENT_ONLINE'])), true);
    assert.equal(core.multiServiceCheckoutRequired(plain, calc(0, ['FULL_PAYMENT_ONLINE'])), false);
    assert.equal(core.multiServiceCheckoutRequired([{ cancellationFeeEnabled: true }], calc(0, [])), true);
    assert.equal(core.multiServiceCheckoutRequired([{ cancellationFeeEnabled: false }, { cancellationFeeEnabled: false, saveCreditCardEnabled: true }], calc(90, ['FULL_PAYMENT_OFFLINE', 'FULL_PAYMENT_OFFLINE'])), true);
  });
}

// ---- both transports ------------------------------------------------------------------------------------

const SERVICE = {
  id: 'svc', type: 'APPOINTMENT', paymentOption: 'OFFLINE', paymentOptions: ['OFFLINE'], scheduleId: 'sch', deposit: null, cancellationFeeEnabled: false, rateType: 'FIXED',
  maxParticipantsPerBooking: null, staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }],
};
const SLOT = {
  key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, totalCapacity: null, remainingCapacity: null,
  waitlistCapacity: null, serviceId: 'svc', scheduleId: 'sch-slot', eventId: null, eventTitle: '', location: { id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, staff: [{ id: 'res-1', name: 'Dana' }],
};
const CREATED = { booking: { id: 'b-new', contactDetails: { firstName: 'Dana', email: 'dana@example.com' } } };
const OFFLINE_CALC = { cart: { lineItems: [{ paymentConfig: { paymentOption: 'FULL_PAYMENT_OFFLINE' } }] }, summary: { priceSummary: { total: { amount: '60' } } } };

// The REST client: answers by path; `carts/current` from `currentCart` (null = no cart, 404).
const restClient = (state) => async (path, { body, method = 'POST' } = {}) => {
  state.calls.push({ path, method, body });
  if (path === '/ecom/v2/carts/current' && method === 'GET') {
    if (state.cartFails) throw Object.assign(new Error('unavailable'), { status: 503 });
    if (!state.currentCart) throw Object.assign(new Error('not found'), { status: 404 });
    return { cart: state.currentCart };
  }
  if (path === '/bookings/v2/bookings') return CREATED;
  if (path === '/ecom/v2/carts/current/add-line-items') return { cart: state.afterAdd };
  if (path === '/ecom/v2/carts/current' && method === 'PATCH') return { cart: state.afterAdd };
  if (path === '/ecom/v2/carts/current/calculate') return { cart: { businessInfo: { currencyCode: 'USD' } }, summary: { priceSummary: { subtotal: { amount: '60' }, total: { amount: '60' } } } };
  if (path === '/ecom/v2/carts') return { cart: { id: 'cart-new' } };
  if (path.endsWith('/calculate')) return OFFLINE_CALC;
  if (path === '/headless/v1/redirect-session') return { redirectSession: { fullUrl: 'https://checkout.test' } };
  if (path.endsWith('/place-order')) return { orderId: 'o-1' };
  if (path === '/_api/service-availability/v2/multi-service-time-slots') return state.multiSlots;
  if (path === '/_api/bookings-service/v2/multi_service_bookings') return { multiServiceBooking: { bookings: [{ bookingId: 'm-1', booking: { id: 'm-1', contactDetails: { email: 'dana@example.com' } } }, { bookingId: 'm-2' }] } };
  return {};
};

test('../rest/booking.ts: add to cart — the location check first, then the booking, the line, and the update on the first add', async () => {
  const state = { calls: [], currentCart: null, afterAdd: { id: 'cart-1', lineItems: [line('b-new')] } };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: restClient(state) }) });
  const added = await booking.addBookingToCart(SERVICE, SLOT, { email: 'dana@example.com' }, { timeZone: 'UTC' });
  assert.deepEqual(added, { bookingIds: ['b-new'], cartId: 'cart-1' });
  assert.deepEqual(state.calls.map((c) => `${c.method} ${c.path}`), ['GET /ecom/v2/carts/current', 'POST /bookings/v2/bookings', 'POST /ecom/v2/carts/current/add-line-items', 'PATCH /ecom/v2/carts/current']);
  assert.deepEqual(state.calls[2].body, { catalogItems: [{ quantity: 1, catalogReference: { catalogItemId: 'b-new', appId: BOOKINGS_APP } }] });
  assert.deepEqual(state.calls[3].body, { cart: { businessInfo: { locationId: 'loc-a' }, customerInfo: { firstName: 'Dana', email: 'dana@example.com' }, paymentInfo: { billingContact: { firstName: 'Dana' } } } });

  // The cart already has this location and other lines: nothing to update.
  state.calls = [];
  state.currentCart = { id: 'cart-1', businessInfo: { locationId: 'loc-a' }, lineItems: [line('b-old')] };
  state.afterAdd = { id: 'cart-1', businessInfo: { locationId: 'loc-a' }, lineItems: [line('b-old'), line('b-new')] };
  await booking.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' });
  assert.equal(state.calls.some((c) => c.method === 'PATCH'), false);

  // Another location: refused before any booking is made, with Wix's sentence.
  state.calls = [];
  state.currentCart = { id: 'cart-1', businessInfo: { locationId: 'loc-b' }, lineItems: [line('b-old')] };
  await assert.rejects(booking.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }), (e) => e.code === 'CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION' && /different location/.test(e.message));
  assert.deepEqual(state.calls.map((c) => c.path), ['/ecom/v2/carts/current']);

  // The cart can't be read (not a 404): an error before any booking is made, not an empty cart.
  state.calls = [];
  state.cartFails = true;
  await assert.rejects(booking.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }));
  assert.deepEqual(state.calls.map((c) => c.path), ['/ecom/v2/carts/current']);
});

test('../rest/booking.ts: the current cart, its totals, its checkout, and the promo code\'s checkout', async () => {
  const state = { calls: [], currentCart: { id: 'cart-1', businessInfo: { locationId: 'loc-a' }, lineItems: [line('b-1')] } };
  const client = restClient(state);
  const booking = await loadWith('../rest/booking.ts', {
    client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: async (path, init = {}) => (path.includes('extended-bookings') ? { extendedBookings: [{ booking: { id: 'b-1', bookedEntity: { slot: { serviceId: 'svc', eventId: 'ev-1' } }, totalParticipants: 2 } }] } : client(path, init)) }),
  });
  const current = await booking.fetchCurrentCart();
  assert.deepEqual([current.cartId, current.count, current.locationId, current.bookings.map((b) => b.participants)], ['cart-1', 1, 'loc-a', [2]]);
  assert.equal((await booking.fetchCartTotals()).total.replace(/\s/g, ''), '$60');
  assert.deepEqual(await booking.checkoutCurrentCart({ origin: 'https://site.test' }), { kind: 'redirect', url: 'https://checkout.test', checkoutId: 'cart-1' });
  assert.deepEqual(state.calls.at(-1).body, { ecomCheckout: { checkoutId: 'cart-1' }, callbacks: { postFlowUrl: 'https://site.test/' } });
  // No cart: the empty one, and nothing to check out.
  state.currentCart = null;
  assert.deepEqual([(await booking.fetchCurrentCart()).count, (await booking.fetchCurrentCart()).bookings], [0, []]);
  await assert.rejects(booking.checkoutCurrentCart({ origin: 'https://site.test' }), /empty/);

  // Paid in person: the order is placed; with a promo code to enter, the checkout page instead.
  assert.equal((await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', origin: 'https://site.test' })).kind, 'confirmed');
  assert.deepEqual(await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', origin: 'https://site.test', enterPromoCode: true }), { kind: 'redirect', url: 'https://checkout.test', checkoutId: 'cart-new' });
});

const sdkMocks = (wixFetch, sdk = {}) => ({
  '@wix/bookings': stub({ availabilityTimeSlots: {}, eventTimeSlots: {}, bookings: { createBooking: async () => ({ booking: { _id: 'b-new', contactDetails: { firstName: 'Dana' } } }), ...sdk.bookings }, bookingsSettings: {}, services: {}, timeSlotsConfiguration: {}, multiServiceAvailabilityTimeSlots: sdk.slots ?? {} }),
  '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart: async () => ({ _id: 'cart-new' }), calculateCart: async () => OFFLINE_CALC, placeOrder: async () => ({ orderId: 'o-1' }) }),
  '@wix/redirects': stub({ redirects: { createRedirectSession: async () => ({ redirectSession: { fullUrl: 'https://checkout.test' } }) } }),
  '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch }),
  '../media': stub({ imgSrc: () => '' }),
});
const response = (status, json) => ({ ok: status < 400, status, json: async () => json });

for (const path of ['../app/wix/bookings/booking.ts', '../project/src/wix/bookings/booking.ts']) {
  test(`${path}: add to cart over wixFetch — refused at another location; a refusal keeps Wix's code`, async () => {
    const calls = [];
    let cart = null;
    const wixFetch = async (url, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${url}`);
      if (url === '/ecom/v2/carts/current' && !init.method) return cart ? response(200, { cart }) : response(404, {});
      if (url === '/ecom/v2/carts/current/add-line-items') return response(200, { cart: { id: 'cart-1', lineItems: [line('b-new')] } });
      if (url === '/ecom/v2/carts/current' && init.method === 'PATCH') return response(200, {});
      return response(500, { message: 'boom', details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } });
    };
    const booking = await loadWith(path, sdkMocks(wixFetch));
    assert.deepEqual(await booking.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }), { bookingIds: ['b-new'], cartId: 'cart-1' });
    assert.deepEqual(calls, ['GET /ecom/v2/carts/current', 'POST /ecom/v2/carts/current/add-line-items', 'PATCH /ecom/v2/carts/current']);
    cart = { id: 'cart-1', businessInfo: { locationId: 'loc-b' }, lineItems: [line('b-old')] };
    await assert.rejects(booking.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }), (e) => e.code === 'CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION');
    // The cart can't be read (not a 404): an error before any booking is made, not an empty cart.
    let created = 0;
    const unreadable = await loadWith(path, sdkMocks(async (url, init = {}) => (url === '/ecom/v2/carts/current' && !init.method ? response(503, {}) : response(200, { cart: { id: 'cart-1', lineItems: [line('b-new')] } })), { bookings: { createBooking: async () => { created += 1; return { booking: { _id: 'b-new' } }; } } }));
    await assert.rejects(unreadable.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }));
    assert.equal(created, 0);
    // The cart refusing the line: Wix's code, mapped to its sentence.
    cart = null;
    const refusing = await loadWith(path, sdkMocks(async (url, init = {}) => (url === '/ecom/v2/carts/current' && !init.method ? response(404, {}) : response(400, { details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } }))));
    await assert.rejects(refusing.addBookingToCart(SERVICE, SLOT, {}, { timeZone: 'UTC' }), (e) => e.code === 'SLOT_NOT_AVAILABLE');
    // The promo code sends a pay-in-person booking to the checkout page.
    await withWindow(async () => {
      assert.equal((await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC' })).kind, 'confirmed');
      assert.equal((await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', enterPromoCode: true })).kind, 'redirect');
    });
  });
}

const MULTI_RAW = {
  timeSlots: [{
    localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:30:00', bookable: true, location: { id: 'x', name: 'Downtown', locationType: 'BUSINESS' },
    nestedTimeSlots: [
      { serviceId: 'a', localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:00:00', scheduleId: 'sch-a', availableResources: [] },
      { serviceId: 'b', localStartDate: '2027-01-04T11:00:00', localEndDate: '2027-01-04T11:30:00', scheduleId: 'sch-b', availableResources: [] },
    ],
  }],
  timeZone: 'UTC',
};
const multiService = (id, paymentOption = 'OFFLINE') => ({ ...SERVICE, id, paymentOption, paymentOptions: [paymentOption] });

test('../rest/multi-service.ts: the times that fit back to back, and every booking at once into one cart', async () => {
  const state = { calls: [], multiSlots: MULTI_RAW };
  const ms = await loadWith('../rest/multi-service.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: restClient(state) }) });
  const page = await ms.fetchMultiServiceSlots([{ serviceId: 'a' }, { serviceId: 'b' }], { locationId: 'x' });
  assert.deepEqual([page.slots.length, page.timeZone, state.calls[0].body.location], [1, 'UTC', { id: 'x', locationType: 'BUSINESS' }]);
  state.calls = [];
  const result = await ms.bookMultiService([multiService('a'), multiService('b', 'ONLINE')], page.slots[0], { email: 'dana@example.com' }, { timeZone: 'UTC', picks: [{ paymentOption: 'OFFLINE' }, { staffId: 'res-1', paymentOption: 'ONLINE' }], origin: 'https://site.test' });
  assert.deepEqual(result, { kind: 'confirmed', bookingId: 'm-1', orderId: 'o-1' });
  const [create, cart] = state.calls;
  assert.equal(create.path, '/_api/bookings-service/v2/multi_service_bookings');
  assert.deepEqual(create.body.bookings.map((b) => [b.bookedEntity.slot.serviceId, b.bookedEntity.slot.scheduleId, b.selectedPaymentOption]), [['a', 'sch-a', 'OFFLINE'], ['b', 'sch-b', 'ONLINE']]);
  assert.deepEqual(create.body.bookings[1].bookedEntity.slot.resource, { id: 'res-1' });
  assert.deepEqual([create.body.multiServiceBookingType, create.body.formSubmission], ['SEQUENTIAL_BOOKINGS', { email: 'dana@example.com' }]);
  assert.deepEqual(cart.body.catalogItems.map((i) => i.catalogReference.catalogItemId), ['m-1', 'm-2']);
  assert.deepEqual([cart.body.cart.businessInfo, cart.body.cart.customerInfo], [{ locationId: 'x' }, { email: 'dana@example.com' }]);
});

for (const path of ['../app/wix/bookings/multi-service.ts', '../project/src/wix/bookings/multi-service.ts']) {
  test(`${path}: the same over the SDK; a refused booking keeps Wix's code`, async () => {
    const asked = [];
    let created;
    const ms = await loadWith(path, sdkMocks(async () => response(500, {}), {
      slots: { listMultiServiceAvailabilityTimeSlots: async (body) => { asked.push(body); return MULTI_RAW; } },
      bookings: {
        createMultiServiceBooking: async (bookings, options) => {
          created = { bookings, options };
          if (options.formSubmission.refuse) throw { details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } };
          return { multiServiceBooking: { bookings: [{ bookingId: 'm-1' }, { bookingId: 'm-2' }] } };
        },
      },
    }));
    const page = await ms.fetchMultiServiceSlots([{ serviceId: 'a' }, { serviceId: 'b' }], { locationId: 'x' });
    assert.deepEqual([page.slots[0].parts.length, asked[0].location], [2, { _id: 'x', locationType: 'BUSINESS' }]);
    await withWindow(async () => {
      const result = await ms.bookMultiService([multiService('a'), multiService('b')], page.slots[0], { email: 'x' }, { timeZone: 'UTC' });
      assert.equal(result.kind, 'confirmed');
      assert.deepEqual([created.bookings[0].bookedEntity.slot.location, created.options.returnFullEntity], [{ _id: 'x', name: 'Downtown', locationType: 'OWNER_BUSINESS' }, true]);
      await assert.rejects(ms.bookMultiService([multiService('a'), multiService('b')], page.slots[0], { refuse: true }, { timeZone: 'UTC' }), (e) => e.code === 'SLOT_NOT_AVAILABLE');
    });
  });
}

// ---- the flow store over a stubbed transport ------------------------------------------------------------

const EMPTY_CART = { cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] };
const BASE = {
  id: 'svc', slug: 'massage', name: 'Massage', type: 'APPOINTMENT', rateType: 'FIXED', price: '$60', priceFrom: false, priceAmount: 60, currency: 'USD', basePrice: '', discountName: '', calculatedAtCheckout: false,
  paymentOption: 'OFFLINE', paymentOptions: ['ONLINE', 'OFFLINE'], scheduleId: 'sch', deposit: null, planOnly: false, hasAddOns: false, offeredDays: [], formId: null, course: null, bookingClosesAt: null,
  requiresManualApproval: false, onlineBookingEnabled: true, locations: [{ id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }], free: false, pricePer: '', cancellationFeeEnabled: false,
  staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }, { id: 'res-2', name: 'Noa', imageUrl: '' }], durationMinutes: 60, maxParticipantsPerBooking: null, defaultCapacity: 1, groupSize: null, groupAppointment: false, minParticipants: 1,
};
const slot = (over = {}) => ({ ...SLOT, staff: [{ id: 'res-1', name: 'Dana' }], ...over });
const transport = (overrides = {}) => stub({
  addBookingToCart: async () => ({ bookingIds: ['b-new'], cartId: 'cart-1' }),
  bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }),
  checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout.test' }),
  fetchAddOnGroups: async () => [],
  fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
  fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }),
  fetchBusinessCountry: async () => null,
  fetchCartTotals: async () => null,
  fetchCourseAvailability: async () => null,
  fetchCurrentCart: async () => EMPTY_CART,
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
  test(`${root}: add to cart books into the current cart, re-reads it, and lets the visitor check out the whole cart`, async () => {
    let reads = 0;
    const added = [];
    const totals = { subtotal: '$60', discount: '', discountNames: [], tax: '$0', total: '$60', payNow: '$0', payLater: '$60' };
    const store = await flow(root, BASE, {
      fetchCurrentCart: async () => (reads++ === 0 ? EMPTY_CART : { cartId: 'cart-1', count: 1, bookingIds: ['b-new'], locationId: 'loc-a', bookings: [] }),
      fetchCartTotals: async () => totals,
      addBookingToCart: async (_s, _slot, _v, options) => { added.push(options); return { bookingIds: ['b-new'], cartId: 'cart-1' }; },
    });
    assert.deepEqual([store.getState().cart, store.getState().cartNotice, store.getState().canAddToCart], [{ count: 0, bookings: 0, totals: null, loaded: true }, '', false]);
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().canAddToCart, true);
    const result = await store.addToCart();
    assert.deepEqual([result, store.getState().addedToCart, added[0].paymentOption], [{ bookingIds: ['b-new'], cartId: 'cart-1' }, { bookingIds: ['b-new'], cartId: 'cart-1' }, 'OFFLINE']);
    await settle();
    const s = store.getState();
    assert.deepEqual([s.cart.count, s.cart.bookings, s.cart.totals, s.summary.cartTotals, s.canAddToCart, s.addingToCart], [1, 1, totals, totals, false, false]);
    assert.match(s.cartNotice, /existing bookings in your cart/);
    // Another time clears it.
    store.setSelectedSlot(null);
    store.setSelectedSlot(s.days[0].slots[0]);
    assert.equal(store.getState().addedToCart, null);
    await withWindow(async (w) => {
      await store.checkoutCart();
      assert.equal(w.location.href, 'https://checkout.test');
    });
    store.stop();
  });

  test(`${root}: an older cart read answering late never overwrites the one addToCart() asked for`, async () => {
    let firstRead;
    let firstTotals;
    let reads = 0;
    let totalsAsked = 0;
    const inCart = { cartId: 'cart-1', count: 1, bookingIds: ['b-new'], locationId: 'loc-a', bookings: [] };
    const totals = { subtotal: '$60', discount: '', discountNames: [], tax: '$0', total: '$60', payNow: '$0', payLater: '$60' };
    let held;
    const store = await flow(root, BASE, {
      fetchSlots: async () => ({ slots: [slot(), slot({ key: 'later', startLocal: SLOT.startLocal.replace('10:00', '12:00'), endLocal: SLOT.endLocal.replace('11:00', '13:00') })], timeZone: 'UTC' }),
      fetchCurrentCart: () => (reads++ === 0 ? new Promise((resolve) => { firstRead = resolve; }) : reads === 2 ? new Promise((resolve) => { held = resolve; }) : Promise.resolve(inCart)),
      fetchCartTotals: () => (totalsAsked++ === 0 ? new Promise((resolve) => { firstTotals = resolve; }) : Promise.resolve(totals)),
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    // Until the start's read answers, the clash with the cart can't be checked: nothing is added.
    assert.equal(store.getState().canAddToCart, false);
    await assert.rejects(store.addToCart(), /cart/);
    firstRead(EMPTY_CART);
    await settle();
    await store.addToCart(); // its read (the 2nd) is held
    store.setSelectedSlot(store.getState().days[0].slots.find((x) => x.key === 'later'));
    await store.addToCart(); // its read (the 3rd) answers at once
    await settle();
    // The 2nd read (an empty cart) answers last: dropped.
    held(EMPTY_CART);
    await settle();
    let s = store.getState();
    assert.deepEqual([s.cart.count, s.cart.bookings], [1, 1]);
    // And a newer read drops an older read's totals.
    store.stop();
    reads = 0;
    totalsAsked = 0;
    const again = await flow(root, BASE, {
      fetchCurrentCart: async () => inCart,
      fetchCartTotals: () => (totalsAsked++ === 0 ? new Promise((resolve) => { firstTotals = resolve; }) : Promise.resolve(totals)),
    });
    again.setSelectedSlot(again.getState().days[0].slots[0]);
    await again.addToCart();
    await settle();
    firstTotals({ ...totals, total: '$999' });
    await settle();
    s = again.getState();
    assert.equal(s.cart.totals.total, '$60');
    again.stop();
  });

  test(`${root}: a clash with the cart blocks both CTAs; another location's cart is refused with Wix's sentence`, async () => {
    const inCart = { cartId: 'cart-1', count: 1, bookingIds: ['b-1'], locationId: 'loc-b', bookings: [held({ start: Date.parse('2027-01-04T10:00:00Z'), end: Date.parse('2027-01-04T11:00:00Z') })] };
    const store = await flow(root, BASE, {
      fetchCurrentCart: async () => inCart,
      addBookingToCart: async () => { throw { details: { applicationError: { code: 'CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION' } } }; },
    });
    store.setStaffId('res-1');
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    let s = store.getState();
    assert.deepEqual([s.cartConflict, s.canBook, s.canAddToCart], ['You already have this session in your cart. Please go back and make another selection.', false, false]);
    await assert.rejects(store.addToCart(), /already have this session/);
    await assert.rejects(store.book(), /already have this session/);
    // Anyone else: no clash; the cart's other location refuses the add.
    store.setStaffId('res-2');
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    s = store.getState();
    assert.deepEqual([s.cartConflict, s.canBook], [null, true]);
    await assert.rejects(store.addToCart());
    assert.deepEqual([store.getState().errorCode, /different location/.test(store.getState().error)], ['CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION', true]);
    store.stop();
  });

  test(`${root}: Wix refused the gender: the clash with the cart is checked for the staff member the booking names`, async () => {
    const inCart = { cartId: 'cart-1', count: 1, bookingIds: ['b-1'], locationId: 'loc-a', bookings: [held({ start: Date.parse('2027-01-04T10:00:00Z'), end: Date.parse('2027-01-04T11:00:00Z') })] };
    const store = await flow(root, BASE, {
      fetchCurrentCart: async () => inCart,
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async (_s, w) => ({ slots: [slot({ staff: [{ id: 'res-2', name: 'Noa' }, { id: 'res-1', name: 'Dana' }] })], timeZone: 'UTC', ...(w.choices?.requestedGender ? { genderRejected: true } : {}) }),
    });
    store.setRequestedGender('ANY_FEMALE');
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    const s = store.getState();
    assert.equal(s.summary.staff, 'Dana'); // the booking names Dana, who already has this time in the cart
    assert.deepEqual([s.cartConflict, s.canBook, s.canAddToCart], ['You already have this session in your cart. Please go back and make another selection.', false, false]);
    store.stop();
  });

  test(`${root}: nothing books before the booking form is read: its required fields aren't known yet`, async () => {
    let formRead;
    const booked = [];
    const store = await flow(root, BASE, {
      fetchBookingForm: () => new Promise((resolve) => { formRead = resolve; }),
      bookService: async (_s, _slot, form) => { booked.push(form); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.deepEqual([store.getState().canBook, store.getState().canAddToCart], [false, false]);
    await assert.rejects(store.book(), /form/);
    await assert.rejects(store.addToCart(), /form/);
    formRead([]);
    await settle();
    assert.equal(store.getState().canBook, true);
    await store.book();
    assert.equal(booked.length, 1);
    store.stop();
  });

  test(`${root}: the booking refuses the gender: the staff member it names now is checked against the cart before it goes again`, async () => {
    const refused = Object.assign(new Error('refused'), { code: 'REQUESTED_GENDER_NOT_ALLOWED' });
    const inCart = { cartId: 'cart-1', count: 1, bookingIds: ['b-1'], locationId: 'loc-a', bookings: [held({ start: Date.parse('2027-01-04T10:00:00Z'), end: Date.parse('2027-01-04T11:00:00Z') })] };
    const booked = [];
    const store = await flow(root, BASE, {
      fetchCurrentCart: async () => inCart,
      fetchStaffGenders: async () => ({ 'res-1': 'FEMALE', 'res-2': 'MALE' }),
      fetchSlots: async () => ({ slots: [slot({ staff: [{ id: 'res-2', name: 'Noa' }, { id: 'res-1', name: 'Dana' }] })], timeZone: 'UTC' }), // the times take the gender
      bookService: async (_s, _slot, _v, o) => { booked.push(o); if (o.requestedGender) throw refused; return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setRequestedGender('ANY_FEMALE');
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().cartConflict, null); // no staff member named yet: nothing to clash with
    await assert.rejects(store.book());
    // Dana already has this time in the cart: the booking doesn't go again naming her.
    assert.deepEqual(booked.map((o) => [o.requestedGender, o.staffId]), [['ANY_FEMALE', undefined]]);
    assert.deepEqual([store.getState().error, store.getState().canBook], ['You already have this session in your cart. Please go back and make another selection.', false]);
    store.stop();
  });

  test(`${root}: the promo code — offered for a priced service paid in person with an empty cart; ticked, book() takes the checkout page`, async () => {
    const booked = [];
    const store = await flow(root, BASE, { bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; } });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.deepEqual([store.getState().promoCodeOffered, store.getState().wantsPromoCode], [true, false]);
    store.setWantsPromoCode(true);
    assert.equal(store.getState().wantsPromoCode, true);
    await store.book();
    assert.equal(booked[0].enterPromoCode, true);
    // Paying online: not offered, and the tick no longer applies.
    store.setPaymentOption('ONLINE');
    assert.deepEqual([store.getState().promoCodeOffered, store.getState().wantsPromoCode], [false, false]);
    await store.book();
    assert.equal(booked[1].enterPromoCode, false);
    store.setWantsPromoCode(true);
    store.setPaymentOption('OFFLINE');
    assert.equal(store.getState().wantsPromoCode, true); // the tick was kept while hidden
    store.stop();
    // Bookings in the cart: not offered.
    const withCart = await flow(root, BASE, { fetchCurrentCart: async () => ({ cartId: 'c', count: 1, bookingIds: ['b-1'], locationId: null, bookings: [] }) });
    assert.equal(withCart.getState().promoCodeOffered, false);
    withCart.stop();
  });

  test(`${root}: the booking summary follows the picks`, async () => {
    const groups = [{ id: 'g', name: 'Extras', prompt: '', maxSelectable: null, addOns: [{ id: 'oil', name: 'Oil', price: '$10', priceAmount: 10, currency: 'USD', durationMinutes: null, maxQuantity: 3 }] }];
    const store = await flow(root, { ...BASE, hasAddOns: true, basePrice: '$75', discountName: 'Winter' }, { fetchAddOnGroups: async () => groups });
    assert.deepEqual([store.getState().summary.dateTime, store.getState().summary.staff, store.getState().summary.location], ['', '', 'Downtown']);
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    store.setAddOnQuantity('oil', 2);
    const s = store.getState().summary;
    assert.match(s.dateTime, /10:00/);
    assert.deepEqual([s.serviceName, s.staff, s.location, s.basePrice, s.discountName, s.addOns.map((a) => a.label)], ['Massage', 'Dana', 'Downtown', '$75', 'Winter', ['+ Oil × 2']]);
    assert.deepEqual([s.subtotal.replace(/\s/g, ''), s.payNow, s.payLater.replace(/\s/g, ''), s.duration.length > 0], ['$80', '', '$80', true]);
    store.setPaymentOption('ONLINE');
    assert.deepEqual([store.getState().summary.payNow.replace(/\s/g, ''), store.getState().summary.payLater], ['$80', '']);
    store.stop();
  });
}

// ---- the multi-service store over stubbed transports ----------------------------------------------------

const MS_SERVICE = (id, over = {}) => ({ ...BASE, id, name: `Service ${id}`, formId: 'form-1', ...over });
const multiStore = async (root, { settings = { displayTimeZone: 'BUSINESS', customerCanChange: false, multiServiceAppointments: true }, options, ms = {}, booking = {} } = {}) => {
  const { createMultiServiceStore } = await loadWith(`${root}/multi-service-store.ts`, {
    './booking': stub({
      fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: true }],
      fetchBookingsSettings: async () => settings,
      fetchBusinessCountry: async () => null,
      ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
      ...booking,
    }),
    './multi-service': stub({
      fetchMultiServiceSlots: async () => ({ slots: [], timeZone: 'UTC' }),
      bookMultiService: async () => ({ kind: 'confirmed', bookingId: 'm-1', orderId: 'o-1' }),
      ...ms,
    }),
  });
  const store = createMultiServiceStore(options);
  store.start();
  await settle();
  return store;
};

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: the multi-service store — the owner's setting is information, not a gate: it books with the setting off`, async () => {
    const msSlot = { key: 'm', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:30:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, location: null, parts: [] };
    const asked = [];
    const booked = [];
    const off = await multiStore(root, {
      settings: { displayTimeZone: 'BUSINESS', customerCanChange: false },
      ms: {
        fetchMultiServiceSlots: async (entries) => { asked.push(entries); return { slots: [msSlot], timeZone: 'UTC' }; },
        bookMultiService: async (services) => { booked.push(services.map((x) => x.id)); return { kind: 'confirmed', bookingId: 'm-1', orderId: null }; },
      },
    });
    const state = off.getState();
    assert.equal(state.ownerSettingOn, false);
    assert.equal('enabled' in state, false);
    assert.equal(off.addService(MS_SERVICE('a')), true);
    assert.equal(off.addService(MS_SERVICE('b')), true);
    await settle();
    assert.equal(asked.length, 1);
    off.setSelectedSlot(off.getState().days[0].slots[0]);
    off.setValue('email', 'dana@example.com');
    assert.equal(off.getState().canBook, true);
    await off.book();
    assert.deepEqual([booked, off.getState().confirmed.bookingId], [[['a', 'b']], 'm-1']);
    // The other rules stay: appointments only, at most five.
    assert.equal(off.addService({ ...MS_SERVICE('c'), type: 'CLASS' }), false);
    off.stop();
    const on = await multiStore(root);
    assert.equal(on.getState().ownerSettingOn, true);
    on.stop();
    // While the settings load the setting is unknown (null), and services can be added already.
    const loading = await multiStore(root, { booking: { fetchBookingsSettings: () => new Promise(() => {}) } });
    assert.equal(loading.getState().ownerSettingOn, null);
    assert.equal(loading.addService(MS_SERVICE('a')), true);
    loading.stop();
  });

  test(`${root}: the multi-service store — two services load the times at their shared location; book() sends each part's picks`, async () => {
    const asked = [];
    const booked = [];
    const msSlot = { key: 'm', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:30:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, location: { id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, parts: [] };
    const store = await multiStore(root, {
      ms: {
        fetchMultiServiceSlots: async (entries, window) => { asked.push({ entries, window }); return { slots: [msSlot], timeZone: 'UTC' }; },
        bookMultiService: async (services, s, values, options) => { booked.push({ services, s, values, options }); return { kind: 'confirmed', bookingId: 'm-1', orderId: null }; },
      },
    });
    assert.equal(store.addService(MS_SERVICE('a')), true);
    assert.deepEqual([store.getState().days, asked.length], [[], 0]); // one service: no times yet
    assert.equal(store.addService({ ...MS_SERVICE('c'), type: 'CLASS' }), false);
    assert.match(store.getState().error, /Only appointments/);
    assert.equal(store.addService(MS_SERVICE('b', { paymentOptions: ['ONLINE', 'OFFLINE'] })), true);
    assert.equal(store.getState().error, null);
    await settle();
    let s = store.getState();
    assert.deepEqual([s.locationId, s.locations.length, asked[0].entries, asked[0].window.locationId, s.days[0].slots.length], ['loc-a', 1, [{ serviceId: 'a', staffId: null }, { serviceId: 'b', staffId: null }], 'loc-a', 1]); // the shared location's id goes out
    store.setStaffId(1, 'res-2');
    store.setPaymentOption(1, 'ONLINE');
    await settle();
    assert.deepEqual(asked.at(-1).entries[1], { serviceId: 'b', staffId: 'res-2' });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().canBook, false); // the email is required
    store.setValue('email', 'dana@example.com');
    assert.equal(store.getState().canBook, true);
    await store.book();
    assert.deepEqual(booked[0].options.picks, [{ staffId: null, paymentOption: 'OFFLINE' }, { staffId: 'res-2', paymentOption: 'ONLINE' }]);
    assert.deepEqual([booked[0].services.map((x) => x.id), booked[0].values, store.getState().confirmed.bookingId], [['a', 'b'], { email: 'dana@example.com' }, 'm-1']);
    // Removing one leaves one: no times.
    store.removeService(0);
    s = store.getState();
    assert.deepEqual([s.services.map((x) => x.id), s.days, s.selectedSlot, s.canBook], [['b'], [], null, false]);
    store.stop();
  });

  test(`${root}: the multi-service store — a new first service's form must arrive before booking; the old form's answers don't go out`, async () => {
    const forms = {};
    const booked = [];
    const msSlot = { key: 'm', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:30:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, location: null, parts: [] };
    const store = await multiStore(root, {
      booking: { fetchBookingForm: (formId) => new Promise((resolve) => { forms[formId] = resolve; }) },
      ms: {
        fetchMultiServiceSlots: async () => ({ slots: [msSlot], timeZone: 'UTC' }),
        bookMultiService: async (_services, _slot, values) => { booked.push(values); return { kind: 'confirmed', bookingId: 'm-1', orderId: null }; },
      },
    });
    store.addService(MS_SERVICE('a', { formId: 'form-a' }));
    store.addService(MS_SERVICE('b', { formId: 'form-b' }));
    store.addService(MS_SERVICE('c', { formId: 'form-c' }));
    forms['form-a']([{ target: 'email', label: 'Email', type: 'EMAIL', required: true }, { target: 'allergies', label: 'Allergies', type: 'TEXT', required: true }]);
    await settle();
    store.setValue('email', 'dana@example.com');
    store.setValue('allergies', 'nuts');
    // A goes: B's form is asked for; B and C's times arrive first.
    store.removeService(0);
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().canBook, false);
    await assert.rejects(store.book(), /form is still loading/);
    assert.equal(booked.length, 0);
    forms['form-b']([{ target: 'email', label: 'Email', type: 'EMAIL', required: true }, { target: 'notes', label: 'Notes', type: 'TEXT', required: false }]);
    await settle();
    const s = store.getState();
    assert.deepEqual([s.formFields.map((f) => f.target), s.values, s.canBook], [['email', 'notes'], { email: 'dana@example.com' }, true]);
    await store.book();
    assert.deepEqual(booked, [{ email: 'dana@example.com' }]);
    store.stop();
  });

  test(`${root}: the multi-service store — the visitor's pick between shared locations goes out as the location id`, async () => {
    const asked = [];
    const two = [{ id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, { id: 'loc-b', name: 'Harbor', type: 'BUSINESS' }];
    const store = await multiStore(root, { ms: { fetchMultiServiceSlots: async (_entries, window) => { asked.push(window); return { slots: [], timeZone: 'UTC' }; } } });
    assert.equal(store.addService(MS_SERVICE('a', { locations: two })), true);
    assert.equal(store.addService(MS_SERVICE('b', { locations: two })), true);
    await settle();
    assert.deepEqual([asked.at(-1).locationType, asked.at(-1).locationId], ['BUSINESS', 'loc-a']);
    store.setLocationId('loc-b');
    await settle();
    assert.equal(asked.at(-1).locationId, 'loc-b');
    store.stop();
  });

  test(`${root}: the multi-service store — an empty week at the one shared location is asked again without its id`, async () => {
    const asked = [];
    const msSlot = { key: 'm', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:30:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, location: null, parts: [] };
    // A placeholder location id answers nothing; the same request without it has the times.
    const store = await multiStore(root, { ms: { fetchMultiServiceSlots: async (_entries, window) => { asked.push(window.locationId); return { slots: window.locationId ? [] : [msSlot], timeZone: 'UTC' }; } } });
    store.addService(MS_SERVICE('a'));
    store.addService(MS_SERVICE('b'));
    await settle();
    assert.deepEqual([asked, store.getState().days[0]?.slots.length], [['loc-a', undefined], 1]);
    store.stop();
    // With several shared locations an empty week stands: the visitor picked that location.
    const picked = [];
    const two = [{ id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, { id: 'loc-b', name: 'Harbor', type: 'BUSINESS' }];
    const several = await multiStore(root, { ms: { fetchMultiServiceSlots: async (_entries, window) => { picked.push(window.locationId); return { slots: [], timeZone: 'UTC' }; } } });
    several.addService(MS_SERVICE('a', { locations: two }));
    several.addService(MS_SERVICE('b', { locations: two }));
    await settle();
    assert.deepEqual([picked.filter((x) => x === undefined).length, several.getState().days], [0, []]);
    several.stop();
  });

  test(`${root}: the multi-service store — appointments at the customer's place ask for that location type`, async () => {
    const asked = [];
    const home = [{ id: null, name: 'Your location', type: 'CUSTOMER' }];
    const store = await multiStore(root, { ms: { fetchMultiServiceSlots: async (_entries, window) => { asked.push(window); return { slots: [], timeZone: 'UTC' }; } } });
    assert.equal(store.addService(MS_SERVICE('a', { locations: home })), true);
    assert.equal(store.addService(MS_SERVICE('b', { locations: home })), true);
    await settle();
    assert.deepEqual([asked.at(-1).locationType, asked.at(-1).locationId, store.getState().locations], ['CUSTOMER', undefined, []]);
    store.stop();
  });

  test(`${root}: the multi-service store — a refused booking is the visitor's sentence`, async () => {
    const store = await multiStore(root, {
      ms: {
        fetchMultiServiceSlots: async () => ({ slots: [{ key: 'm', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', dayKey: '2027-01-04', label: '10', bookable: true, location: null, parts: [] }], timeZone: 'UTC' }),
        bookMultiService: async () => { throw { details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } }; },
      },
    });
    store.addService(MS_SERVICE('a'));
    store.addService(MS_SERVICE('b'));
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    store.setValue('email', 'x@example.com');
    await assert.rejects(store.book());
    assert.deepEqual([store.getState().errorCode, /no longer available/.test(store.getState().error)], ['SLOT_NOT_AVAILABLE', true]);
    store.stop();
  });
}
