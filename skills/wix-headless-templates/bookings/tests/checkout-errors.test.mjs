// What the visitor reads when Book fails: booking-errors-core maps every error envelope (SDK, REST,
// data.details, the SDK's JSON message) to Wix's message for the code; both transports' bookService
// and the flow store's book() go through it. On the source and on the composed project. No requests,
// no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/checkout-errors.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

// The flow store's member calls (booking.ts): a visitor with no plans, bookings or reschedule.
const MEMBER_CALLS = { fetchMember: async () => null, fetchOwnedPlans: async () => [], fetchPlansToBuy: async () => [], fetchExistingBooking: async () => null, fetchRescheduledBooking: async () => null, rescheduleBooking: async () => {}, startPlanCheckout: async () => '' };

// The file has no imports, so the stripped source is a module on its own.
const load = async (path) => {
  const source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'));
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
};

const DEFAULT = "There's a problem booking this right now. Please refresh and try again, or check back later.";
const NOT_ONLINE = 'Sorry, this service is not yet available for online bookings. Please contact us for more information.';
const MESSAGES = {
  SESSION_CAPACITY_EXCEEDED: "There aren't enough spots left to book this session. Try choosing another session.",
  SCHEDULE_CAPACITY_EXCEEDED: "There aren't enough spots left to book this session. Try choosing another session.",
  SLOT_NOT_AVAILABLE: 'The slot you chose is no longer available. Please go back and choose another session.',
  BOOKING_POLICY_VIOLATION: "Booking wasn't created due to the booking policy for this service. Try choosing another time or service.",
  INVALID_CHOICES: "The selected option isn't available for this service. Choose another option.",
  NON_SUFFICIENT_FUNDS: "Your plan doesn't have enough credits to make this booking. Please buy another plan or choose a different payment option.",
  PREMIUM_REQUIRED: NOT_ONLINE,
  SITE_NOT_ACCEPTING_PAYMENTS: NOT_ONLINE,
};

const appError = (code, data = {}) => ({ code, description: 'server text', data });
// The SDK's thrown error: details on the error, the response kept, the message the response as JSON.
const sdkError = (applicationError) => {
  const details = { applicationError, requestId: 'req-1' };
  return Object.assign(new Error(JSON.stringify({ message: 'server text', details }, null, 2)), {
    details,
    status: 428,
    response: { status: 428, data: { message: 'server text', details: { applicationError } } },
  });
};
// The REST layer's WixApiError: message, status, code, and the body's details.
const restError = (applicationError) =>
  Object.assign(new Error('server text'), { status: 428, code: applicationError.code, details: { applicationError } });
// A response body as Wix sends it.
const responseBody = (applicationError) => ({ message: 'server text', details: { applicationError } });
// An error carrying the body under data.
const dataDetails = (applicationError) => Object.assign(new Error('server text'), { data: { details: { applicationError } } });

const SHAPES = { sdk: sdkError, rest: restError, body: responseBody, 'data.details': dataDetails };

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  for (const [shape, wrap] of Object.entries(SHAPES)) {
    test(`${root}: ${shape} envelope → the visitor message for each code`, async () => {
      const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
      for (const [code, message] of Object.entries(MESSAGES)) {
        assert.deepEqual(toBookingFailure(wrap(appError(code))), { code, message }, code);
      }
    });
  }

  test(`${root}: the pay-in-person failure on a free site is not raw JSON`, async () => {
    const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
    const body = {
      message: 'The site is not accepting payments',
      details: { applicationError: { code: 'SITE_NOT_ACCEPTING_PAYMENTS', description: 'The site is not accepting payments', data: {} } },
    };
    // Only the JSON text survives (an error without details).
    const failure = toBookingFailure(new Error(JSON.stringify(body)));
    assert.equal(failure.code, 'SITE_NOT_ACCEPTING_PAYMENTS');
    assert.equal(failure.message, NOT_ONLINE);
    assert.doesNotMatch(failure.message, /[{}]/);
  });

  test(`${root}: the participant limit`, async () => {
    const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
    const max = (n) => toBookingFailure(restError(appError('EXCEEDED_ALLOWED_MAX_NUMBER_OF_PARTICIPANTS')), { maxParticipantsPerBooking: n }).message;
    assert.equal(max(1), 'You can only book up to 1 participant at a time. Please refresh and try again.');
    assert.equal(max(4), 'You can only book up to 4 participants at a time. Please refresh and try again.');
    assert.equal(max(null), DEFAULT);
  });

  test(`${root}: a violation's description is the message; without one, the default`, async () => {
    const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
    const withText = toBookingFailure(sdkError(appError('VIOLATIONS_WITH_ERROR_SEVERITY', { violations: [{ description: 'Book at least 2 hours ahead.' }] })));
    assert.deepEqual(withText, { code: 'VIOLATIONS_WITH_ERROR_SEVERITY', message: 'Book at least 2 hours ahead.', violation: 'Book at least 2 hours ahead.' });
    assert.equal(toBookingFailure(dataDetails(appError('VIOLATIONS_WITH_ERROR_SEVERITY'))).message, DEFAULT);
  });

  test(`${root}: anything else gets the default and code UNKNOWN`, async () => {
    const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
    assert.deepEqual(toBookingFailure(new Error("The booking couldn't be reserved — please try again.")), { code: 'UNKNOWN', message: DEFAULT });
    assert.deepEqual(toBookingFailure(new TypeError('Failed to fetch')), { code: 'UNKNOWN', message: DEFAULT });
    assert.deepEqual(toBookingFailure('boom'), { code: 'UNKNOWN', message: DEFAULT });
    assert.deepEqual(toBookingFailure(null), { code: 'UNKNOWN', message: DEFAULT });
    assert.equal(toBookingFailure(sdkError(appError('SOMETHING_NEW'))).message, DEFAULT);
    assert.equal(toBookingFailure(sdkError(appError('SOMETHING_NEW'))).code, 'SOMETHING_NEW');
    // a code named like an Object property is still an unknown code
    for (const code of ['constructor', '__proto__', 'toString']) assert.equal(toBookingFailure(restError(appError(code))).message, DEFAULT, code);
    // an empty data.details on the response doesn't hide the error's own details
    assert.equal(toBookingFailure({ response: { data: { details: {} } }, details: { applicationError: appError('SLOT_NOT_AVAILABLE') } }).code, 'SLOT_NOT_AVAILABLE');
  });

  test(`${root}: form and field violations ride along for the page`, async () => {
    const { toBookingFailure } = await load(`${root}/booking-errors-core.ts`);
    const formViolations = [{ target: 'phone', description: 'invalid phone' }];
    assert.deepEqual(toBookingFailure(restError(appError('SOME_FORM_CODE', { formViolations }))).formViolations, formViolations);
    const fieldViolations = [{ field: 'booking.contactDetails.phone', description: 'must be a phone' }];
    const validation = Object.assign(new Error('INVALID_ARGUMENT'), { details: { validationError: { fieldViolations } } });
    assert.deepEqual(toBookingFailure(validation), { code: 'UNKNOWN', message: DEFAULT, fieldViolations });
  });

  test(`${root}: bookingFailedError logs the raw error once and keeps the mapping`, async () => {
    const { bookingFailedError, toBookingFailure, BookingFailedError } = await load(`${root}/booking-errors-core.ts`);
    const logged = [];
    const original = console.error;
    console.error = (...args) => logged.push(args);
    try {
      const raw = sdkError(appError('SLOT_NOT_AVAILABLE'));
      const err = bookingFailedError(raw, { maxParticipantsPerBooking: 2 });
      assert.ok(err instanceof BookingFailedError);
      assert.ok(err instanceof Error);
      assert.equal(err.message, MESSAGES.SLOT_NOT_AVAILABLE);
      assert.equal(err.code, 'SLOT_NOT_AVAILABLE');
      assert.equal(err.cause, raw);
      assert.equal(bookingFailedError(err, {}), err);
      assert.deepEqual(toBookingFailure(err), { code: 'SLOT_NOT_AVAILABLE', message: MESSAGES.SLOT_NOT_AVAILABLE });
      assert.equal(logged.length, 1);
      assert.equal(logged[0][1], raw);
    } finally {
      console.error = original;
    }
  });
}

// A module with its real siblings, and stubs for the named specifiers (the SDK, the REST client, the transport).
const stub = (exports) => new SyntheticModule(Object.keys(exports), function () {
  for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
});
const readSource = (url) => readFile(url, 'utf8');
async function loadWith(path, mocks) {
  const modules = new Map();
  async function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const module = new SourceTextModule(stripTypeScriptTypes(await readSource(url)), { identifier: url.href });
    modules.set(url.href, module);
    await module.link((specifier, parent) => {
      const mock = mocks[specifier] ?? (specifier.endsWith('/client.js') ? mocks.client : undefined);
      if (mock) return mock;
      const file = specifier.replace(/\.js$/, '');
      // phone-core is shared code: beside the solution's folder in a project, in shared/app/wix/ in the source.
      if (specifier === '../phone-core' && parent.identifier.includes('/app/wix/bookings/')) return load(new URL('../../shared/app/wix/phone-core.ts', import.meta.url));
      return load(new URL(`${file}.ts`, parent.identifier));
    });
    return module;
  }
  const module = await load(new URL(path, import.meta.url));
  await module.evaluate();
  return module.namespace;
}
const quietly = async (fn) => {
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args);
  try {
    return { result: await fn(), logged };
  } finally {
    console.error = original;
  }
};

const SERVICE = { id: 'svc', type: 'APPOINTMENT', paymentOption: 'OFFLINE', paymentOptions: ['OFFLINE'], scheduleId: 'sch', deposit: null, cancellationFeeEnabled: false, maxParticipantsPerBooking: 3 };
const SLOT = { startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T10:45:00', scheduleId: 'slot-sch', eventId: null, location: null, staff: [] };
const sdkMocks = (createBooking, placeOrder = async () => ({})) => ({
  '@wix/bookings': stub({ availabilityTimeSlots: {}, eventTimeSlots: {}, bookings: { createBooking }, bookingsSettings: {}, services: {}, timeSlotsConfiguration: {} }),
  '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart: async () => ({ _id: 'cart-1' }), calculateCart: async () => ({}), placeOrder }),
  '@wix/redirects': stub({ redirects: {} }),
  '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch: async () => ({ ok: true, json: async () => ({}) }) }),
});

for (const path of ['../app/wix/bookings/booking.ts', '../project/src/wix/bookings/booking.ts']) {
  test(`${path}: a refused createBooking rejects with the visitor message and the code`, async () => {
    const raw = sdkError(appError('SLOT_NOT_AVAILABLE'));
    const api = await loadWith(path, sdkMocks(async () => { throw raw; }));
    const { result, logged } = await quietly(() => api.bookService(SERVICE, SLOT, {}).then(() => null, (e) => e));
    assert.equal(result.message, MESSAGES.SLOT_NOT_AVAILABLE);
    assert.equal(result.code, 'SLOT_NOT_AVAILABLE');
    assert.equal(logged.length, 1);
  });

  test(`${path}: a refused place order (pay in person, site not taking payments) is the not-online message`, async () => {
    const api = await loadWith(path, sdkMocks(async () => ({ booking: { _id: 'b-1' } }), async () => { throw sdkError(appError('SITE_NOT_ACCEPTING_PAYMENTS')); }));
    const { result } = await quietly(() => api.bookService(SERVICE, SLOT, {}).then(() => null, (e) => e));
    assert.deepEqual([result.code, result.message], ['SITE_NOT_ACCEPTING_PAYMENTS', NOT_ONLINE]);
  });
}

test('../rest/booking.ts: each step\'s refusal rejects with the visitor message', async () => {
  const run = async (failOn, error) => {
    const wixRequest = async (p) => {
      if (p.includes(failOn)) throw error;
      if (p === '/bookings/v2/bookings') return { booking: { id: 'b-1' } };
      if (p === '/ecom/v2/carts') return { cart: { id: 'cart-1' } };
      return {};
    };
    const api = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest }) });
    return (await quietly(() => api.bookService(SERVICE, SLOT, {}, { origin: 'https://site.example' }).then(() => null, (e) => e))).result;
  };
  const cap = await run('/bookings/v2/bookings', restError(appError('EXCEEDED_ALLOWED_MAX_NUMBER_OF_PARTICIPANTS')));
  assert.deepEqual([cap.code, cap.message], ['EXCEEDED_ALLOWED_MAX_NUMBER_OF_PARTICIPANTS', 'You can only book up to 3 participants at a time. Please refresh and try again.']);
  const order = await run('/place-order', restError(appError('SITE_NOT_ACCEPTING_PAYMENTS')));
  assert.deepEqual([order.code, order.message], ['SITE_NOT_ACCEPTING_PAYMENTS', NOT_ONLINE]);
  const cart = await run('/ecom/v2/carts', Object.assign(new Error('POST /ecom/v2/carts failed (500).'), { status: 500 }));
  assert.deepEqual([cart.code, cart.message], ['UNKNOWN', DEFAULT]);
});

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: the flow store's error is the visitor message, with the code beside it`, async () => {
    const booking = stub({
      bookService: async () => { throw responseBody(appError('SITE_NOT_ACCEPTING_PAYMENTS')); },
      fetchAddOnGroups: async () => [], fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
      fetchBusinessCountry: async () => null, fetchGenderSelection: async () => false, fetchStaffGenders: async () => ({}), fetchCurrentCart: async () => ({ cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] }), fetchCartTotals: async () => null, addBookingToCart: async () => ({ bookingIds: ['b'], cartId: 'c' }), checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout' }), previewParticipantsPrice: async () => null,
      fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }), fetchCourseAvailability: async () => null,
      fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }), fetchOfferedDays: async () => ({}), fetchServicePricing: async () => ({ option: null, rule: null }),
      fetchSessions: async () => ({ sessions: [], nextCursor: null }),
      fetchSlots: async () => ({ slots: [{ key: 'k', ...SLOT, dayKey: '2027-01-04', label: '10:00', bookable: true, remainingCapacity: 1 }], timeZone: 'UTC' }),
      ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
    });
    const { createBookingFlowStore } = await loadWith(`${root}/booking-flow-store.ts`, { './booking': booking, '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });
    const store = createBookingFlowStore({ ...SERVICE, rateType: 'FIXED', price: '$40', priceFrom: false, planOnly: false, hasAddOns: false, staff: [], offeredDays: [], formId: null, course: null, bookingClosesAt: null });
    store.start();
    await new Promise((r) => setTimeout(r, 30));
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    const { logged } = await quietly(() => store.book().catch(() => {}));
    const s = store.getState();
    assert.deepEqual([s.error, s.errorCode, s.bookingFailure.code], [NOT_ONLINE, 'SITE_NOT_ACCEPTING_PAYMENTS', 'SITE_NOT_ACCEPTING_PAYMENTS']);
    assert.equal(logged.length, 1);
    store.stop();
  });
}
