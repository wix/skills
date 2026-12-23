// The booking form's phone field: phone-core (the country list, the typed number → "+<code>
// <digits>", the check before submit, the default country), the field's settings out of Get Form,
// a phone violation from Wix → the field, and the flow store sending and refusing numbers. On the
// source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/phone.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

// The flow store's member calls (booking.ts): a visitor with no plans, bookings or reschedule.
const MEMBER_CALLS = { fetchMember: async () => null, fetchOwnedPlans: async () => [], fetchPlansToBuy: async () => [], fetchExistingBooking: async () => null, fetchRescheduledBooking: async () => null, rescheduleBooking: async () => {}, startPlanCheckout: async () => '' };

const readSource = (url) => readFile(url, 'utf8');
const stub = (exports) => new SyntheticModule(Object.keys(exports), function () {
  for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
});
// phone-core is shared code: wix/phone-core.ts in a project, shared/app/wix/ in the templates' source.
const PHONE_CORE = { '../app/wix/bookings': '../../shared/app/wix/phone-core.ts', '../project/src/wix/bookings': '../project/src/wix/phone-core.ts' };
const sharedPhone = (specifier, parent) => specifier === '../phone-core' && parent.identifier.includes('/app/wix/bookings/')
  ? new URL(PHONE_CORE['../app/wix/bookings'], import.meta.url) : null;
// A module with its real siblings, and stubs for the named specifiers.
async function loadWith(path, mocks = {}) {
  const modules = new Map();
  async function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const module = new SourceTextModule(stripTypeScriptTypes(await readSource(url)), { identifier: url.href });
    modules.set(url.href, module);
    await module.link((specifier, parent) => mocks[specifier] ?? load(sharedPhone(specifier, parent) ?? new URL(`${specifier.replace(/\.js$/, '')}.ts`, parent.identifier)));
    return module;
  }
  const module = await load(new URL(path, import.meta.url));
  await module.evaluate();
  return module.namespace;
}

const ROOTS = ['../app/wix/bookings', '../project/src/wix/bookings'];

for (const root of ROOTS) {
  const phoneCore = () => loadWith(PHONE_CORE[root]);

  test(`${root}: the typed number becomes +<country code><digits>`, async () => {
    const { toInternationalPhone } = await phoneCore();
    assert.equal(toInternationalPhone('IL', '0546798034'), '+972546798034');
    assert.equal(toInternationalPhone('il', '054-679-8034'), '+972546798034');
    assert.equal(toInternationalPhone('RU', '8 999 123 45 67'), '+79991234567');
    assert.equal(toInternationalPhone('KZ', '8 701 123 45 67'), '+77011234567');
    assert.equal(toInternationalPhone('RU', '999 123 45 67'), '+79991234567');
    assert.equal(toInternationalPhone('IL', '+1 (415) 555-0100'), '+14155550100');
    assert.equal(toInternationalPhone('US', '(415) 555-0100'), '+14155550100');
    assert.equal(toInternationalPhone('US', '1 415 555 0100'), '+14155550100');
    assert.equal(toInternationalPhone('GB', '07700 900123'), '+447700900123');
    assert.equal(toInternationalPhone('DE', '00972 54 679 8034'), '+972546798034');
    assert.equal(toInternationalPhone('IT', '06 1234 5678'), '+390612345678');
    assert.equal(toInternationalPhone('IL', '   '), '');
    assert.equal(toInternationalPhone('ZZ', '0546798034'), '0546798034');
  });

  test(`${root}: the check before submit — digits only, a known code, 7 to 15 digits`, async () => {
    const { isValidPhone, isValidInternationalPhone, phoneError, PHONE_ERROR_MESSAGE } = await phoneCore();
    assert.equal(PHONE_ERROR_MESSAGE, 'Enter a valid phone number.');
    assert.equal(isValidPhone('IL', '0546798034'), true);
    assert.equal(isValidPhone('US', '+1 (415) 555-0100'), true);
    assert.equal(isValidPhone('IL', '054-679-80x4'), false);
    assert.equal(isValidPhone('IL', '12'), false);
    assert.equal(isValidPhone('US', '+1 4155550100 4155550100'), false);
    assert.equal(isValidPhone('ZZ', '0546798034'), false);
    assert.equal(isValidPhone('IL', '++972546798034'), false);
    assert.equal(isValidInternationalPhone('+0546798034'), false);
    assert.equal(isValidInternationalPhone('+972546798034'), true);
    assert.equal(phoneError('IL', ''), null);
    assert.equal(phoneError('IL', 'call me'), PHONE_ERROR_MESSAGE);
  });

  test(`${root}: the default country — the field's own, the business country, the locale's region, else US`, async () => {
    const { defaultPhoneCountry, regionOfLocale } = await phoneCore();
    assert.equal(defaultPhoneCountry({ fieldDefault: 'il', businessCountry: 'DE', locale: 'fr-FR' }), 'IL');
    assert.equal(defaultPhoneCountry({ businessCountry: 'DE', locale: 'fr-FR' }), 'DE');
    assert.equal(defaultPhoneCountry({ locale: 'he-IL' }), 'IL');
    assert.equal(defaultPhoneCountry({ locale: null }), 'US');
    assert.equal(defaultPhoneCountry({ fieldDefault: 'XX', locale: 'en-GB' }), 'GB');
    // outside the allowed countries a candidate is skipped; the first allowed one is the last resort
    assert.equal(defaultPhoneCountry({ fieldDefault: 'IL', locale: 'en-US', allowed: ['GB', 'DE'] }), 'GB');
    assert.equal(regionOfLocale('he-IL'), 'IL');
    assert.equal(regionOfLocale('ja'), 'JP');
    assert.equal(regionOfLocale(''), undefined);
  });

  test(`${root}: the picker's options and the closed picker's label`, async () => {
    const { phoneCountryOptions, phoneCountryLabel, flagEmoji, PHONE_COUNTRIES } = await phoneCore();
    assert.equal(flagEmoji('IL'), '🇮🇱');
    assert.equal(flagEmoji('x'), '');
    assert.equal(phoneCountryLabel('IL'), '🇮🇱 +972');
    const all = phoneCountryOptions();
    assert.equal(all.length, PHONE_COUNTRIES.length);
    assert.ok(all.length > 200);
    assert.equal(new Set(all.map((c) => c.iso2)).size, all.length);
    assert.ok(all.every((c) => /^[A-Z]{2}$/.test(c.iso2) && /^[1-9]\d{0,3}$/.test(c.dial) && c.name));
    const il = all.find((c) => c.iso2 === 'IL');
    // the name first: a native select jumps to an option by its first letters
    assert.deepEqual([il.label, il.flag, il.dialLabel], ['Israel +972', '🇮🇱', '+972']);
    assert.deepEqual(phoneCountryOptions(['us', 'IL']).map((c) => c.iso2), ['IL', 'US']);
  });

  test(`${root}: the business country is the default business location's, never another location's`, async () => {
    const { businessCountryOf } = await loadWith(`${root}/services-core.ts`);
    const res = (...business) => ({ businessLocations: { locations: business.map((b) => ({ type: 'BUSINESS', business: b })) } });
    assert.equal(businessCountryOf(res({ default: false, address: { country: 'FR' } }, { default: true, address: { country: 'DE' } })), 'DE');
    assert.equal(businessCountryOf(res({ default: true, address: {} }, { default: false, address: { country: 'FR' } })), null);
    assert.equal(businessCountryOf(res({ default: false, address: { country: 'FR' } })), null);
    assert.equal(businessCountryOf(null), null);
  });

  test(`${root}: a PHONE field carries the owner's default and allowed countries from Get Form`, async () => {
    const core = await loadWith(`${root}/booking-core.ts`);
    const summary = { fields: [{ target: 'phone', label: 'Phone', type: 'PHONE' }, { target: 'email', label: 'Email', type: 'EMAIL' }] };
    const form = {
      fields: [{ target: 'phone', validation: { required: true } }, { target: 'email', validation: { required: true } }],
      formFields: [{ inputOptions: { target: 'phone', inputType: 'STRING', stringOptions: {
        componentType: 'PHONE_INPUT', phoneInputOptions: { label: 'Phone', defaultCountryCode: 'il' },
        validation: { format: 'PHONE', phoneOptions: { allowedCountryCodes: ['IL', 'us'] } },
      } } }],
    };
    const [phone, email] = core.toFormFields(summary, form);
    assert.deepEqual([phone.type, phone.defaultCountry, phone.allowedCountries], ['PHONE', 'IL', ['IL', 'US']]);
    assert.equal('defaultCountry' in email, false);
    const bare = core.toFormFields(summary, { fields: form.fields })[0];
    assert.equal('defaultCountry' in bare || 'allowedCountries' in bare, false);
  });

  test(`${root}: Wix refusing the phone names the phone field, whatever the violation's shape`, async () => {
    const { toBookingFailure, phoneViolationTargets } = await loadWith(`${root}/booking-errors-core.ts`);
    const refused = (data, details = {}) => toBookingFailure({ details: { applicationError: { code: 'FORM_VALIDATION_ERROR', data }, ...details } });
    const shapes = [
      refused({ formViolations: [{ errorPath: 'phone', errorType: 'FORMAT_ERROR' }, { errorPath: 'phone', errorType: 'INVALID_PHONE_COUNTRY_CODE_ERROR' }] }),
      refused({ formViolations: [{ fieldPath: 'formSubmission.phone', errorCode: 'FORMAT_ERROR' }] }),
      refused({ formViolations: [{ data: { errors: [{ errorPath: 'submission.submissions.phone', errorType: 'FORMAT_ERROR' }] } }] }),
      refused({ formViolations: [{ errorType: 'INVALID_PHONE_COUNTRY_CODE_ERROR' }] }),
      toBookingFailure({ details: { applicationError: { code: 'INVALID_PHONE_COUNTRY_CODE_ERROR' } } }),
      toBookingFailure({ details: { validationError: { fieldViolations: [{ field: 'formSubmission.phone', description: 'bad' }] } } }),
    ];
    for (const failure of shapes) assert.deepEqual(phoneViolationTargets(failure, ['phone']), ['phone']);
    assert.deepEqual(phoneViolationTargets(refused({ formViolations: [{ errorPath: 'email', errorType: 'FORMAT_ERROR' }] }), ['phone']), []);
    assert.deepEqual(phoneViolationTargets(toBookingFailure(new Error('offline')), ['phone']), []);
    assert.deepEqual(phoneViolationTargets(shapes[0], []), []);
  });

  // The flow store over a stubbed transport, with the real cores.
  const SERVICE = { id: 'svc', type: 'APPOINTMENT', paymentOption: 'OFFLINE', paymentOptions: ['OFFLINE'], scheduleId: 'sch', deposit: null, rateType: 'FIXED', price: '$40', priceFrom: false, planOnly: false, hasAddOns: false, staff: [], offeredDays: [], formId: 'form', course: null, bookingClosesAt: null, maxParticipantsPerBooking: 1 };
  const SLOT = { key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T10:45:00', scheduleId: 'slot-sch', eventId: null, location: null, staff: [], dayKey: '2027-01-04', label: '10:00', bookable: true, remainingCapacity: 1 };
  const flow = async (fields, bookService, { businessCountry = null } = {}) => {
    const sent = [];
    const booking = stub({
      bookService: async (service, slot, formValues) => { sent.push(formValues); return bookService(); },
      fetchAddOnGroups: async () => [], fetchBookingForm: async () => fields, fetchBusinessCountry: async () => businessCountry, fetchGenderSelection: async () => false, fetchStaffGenders: async () => ({}), fetchCurrentCart: async () => ({ cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] }), fetchCartTotals: async () => null, addBookingToCart: async () => ({ bookingIds: ['b'], cartId: 'c' }), checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout' }), previewParticipantsPrice: async () => null,
      fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }), fetchCourseAvailability: async () => null,
      fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }), fetchOfferedDays: async () => ({}), fetchServicePricing: async () => ({ option: null, rule: null }),
      fetchSessions: async () => ({ sessions: [], nextCursor: null }), fetchSlots: async () => ({ slots: [SLOT], timeZone: 'UTC' }),
      ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
    });
    const { createBookingFlowStore } = await loadWith(`${root}/booking-flow-store.ts`, { './booking': booking, '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });
    const store = createBookingFlowStore(SERVICE);
    store.start();
    await new Promise((r) => setTimeout(r, 30));
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    return { store, sent };
  };
  const PHONE = { target: 'phone', label: 'Phone', type: 'PHONE', required: true, defaultCountry: 'IL' };
  const quiet = async (fn) => { const original = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = original; } };

  test(`${root}: the store starts on the field's country and sends +<code><digits>`, async () => {
    const { store, sent } = await flow([PHONE], async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }));
    assert.deepEqual(store.getState().phoneCountries, { phone: 'IL' });
    store.setValue('phone', '054-679-8034');
    await store.book();
    assert.equal(sent[0].phone, '+972546798034');
    assert.equal(store.getState().values.phone, '054-679-8034');

    store.setPhoneCountry('phone', 'us');
    store.setPhoneCountry('phone', 'ZZ');
    assert.equal(store.getState().phoneCountries.phone, 'US');
    store.setValue('phone', '(415) 555-0100');
    await store.book();
    assert.equal(sent[1].phone, '+14155550100');
    store.stop();
  });

  test(`${root}: without the field's own country the store uses the locale's region or US; allowed countries bound the setter`, async () => {
    const { store } = await flow([{ ...PHONE, defaultCountry: undefined, allowedCountries: ['GB', 'DE'] }], async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }));
    assert.ok(['GB', 'DE'].includes(store.getState().phoneCountries.phone));
    store.setPhoneCountry('phone', 'DE');
    store.setPhoneCountry('phone', 'IL');
    assert.equal(store.getState().phoneCountries.phone, 'DE');
    store.stop();
  });

  test(`${root}: the store's default country — the field's own, then the business country`, async () => {
    const ok = async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null });
    const { store } = await flow([{ ...PHONE, defaultCountry: undefined }], ok, { businessCountry: 'DE' });
    assert.equal(store.getState().phoneCountries.phone, 'DE');
    store.stop();
    const { store: own } = await flow([PHONE], ok, { businessCountry: 'DE' });
    assert.equal(own.getState().phoneCountries.phone, 'IL');
    own.stop();
    const { store: outside } = await flow([{ ...PHONE, defaultCountry: undefined, allowedCountries: ['GB'] }], ok, { businessCountry: 'DE' });
    assert.equal(outside.getState().phoneCountries.phone, 'GB');
    outside.stop();
    // The field's own default isn't allowed: the business country comes next, as the shared rule says.
    const { store: refused } = await flow([{ ...PHONE, allowedCountries: ['GB', 'DE'] }], ok, { businessCountry: 'DE' });
    assert.equal(refused.getState().phoneCountries.phone, 'DE');
    refused.stop();
  });

  test(`${root}: the form doesn't wait for the business country, which then moves only an untouched phone field without a default`, async () => {
    let arrive;
    const pending = new Promise((r) => { arrive = r; });
    const fields = [{ ...PHONE, defaultCountry: undefined, allowedCountries: ['GB', 'DE'] }, { ...PHONE, target: 'other', required: false, defaultCountry: undefined, allowedCountries: ['GB', 'DE'] }, { ...PHONE, target: 'own', required: false }];
    const { store, sent } = await flow(fields, async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }), { businessCountry: pending });
    assert.equal(store.getState().formFields.length, 3);
    assert.equal(store.getState().canBook, false);
    store.setPhoneCountry('other', store.getState().phoneCountries.other);
    store.setValue('phone', '020 7946 0958');
    assert.equal(store.getState().canBook, true);
    const before = store.getState().phoneCountries;
    arrive('DE');
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(store.getState().phoneCountries, before);
    store.stop();

    let late;
    const { store: fresh } = await flow(fields, async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }), { businessCountry: new Promise((r) => { late = r; }) });
    assert.equal(fresh.getState().canBook, false);
    late('DE');
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(fresh.getState().phoneCountries, { phone: 'DE', other: 'DE', own: 'IL' });
    fresh.stop();
    assert.equal(sent.length, 0);
  });

  test(`${root}: a short NANP number and a country the field doesn't allow are refused before submit`, async () => {
    const { isValidPhone, phoneError, PHONE_ERROR_MESSAGE } = await phoneCore();
    assert.equal(isValidPhone('US', '555 0100'), false);
    assert.equal(isValidPhone('US', '(115) 555-0100'), false);
    assert.equal(isValidPhone('US', '(415) 555-0100', ['US']), true);
    assert.equal(phoneError('GB', '+1 415 555 0100', ['GB']), PHONE_ERROR_MESSAGE);
    assert.equal(phoneError('GB', '07700 900123', ['GB']), null);
    const ok = async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null });
    const cases = [[{ ...PHONE, defaultCountry: 'US' }, '555010'], [{ ...PHONE, defaultCountry: 'GB', allowedCountries: ['GB'] }, '+1 415 555 0100']];
    for (const [field, typed] of cases) {
      const { store, sent } = await flow([field], ok);
      store.setValue('phone', typed);
      await assert.rejects(store.book(), /Enter a valid phone number\./);
      assert.deepEqual([sent.length, store.getState().fieldErrors.phone], [0, PHONE_ERROR_MESSAGE], typed);
      store.stop();
    }
  });

  test(`${root}: an optional phone left blank is not sent`, async () => {
    const { store, sent } = await flow([{ ...PHONE, required: false }], async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }));
    store.setValue('phone', '0546798034');
    store.setValue('phone', '');
    await store.book();
    store.setValue('phone', '   ');
    await store.book();
    assert.deepEqual([('phone' in sent[0]), ('phone' in sent[1])], [false, false]);
    store.stop();
  });

  test(`${root}: a phone refused before submit clears the last failed booking's message`, async () => {
    const { store } = await flow([PHONE], async () => { throw { details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } }; });
    store.setValue('phone', '0546798034');
    await quiet(() => store.book().catch(() => {}));
    assert.equal(store.getState().errorCode, 'SLOT_NOT_AVAILABLE');
    store.setValue('phone', 'call me');
    await assert.rejects(store.book(), /Enter a valid phone number\./);
    const s = store.getState();
    assert.deepEqual([s.error, s.errorCode, s.bookingFailure, s.fieldErrors.phone], [null, null, null, 'Enter a valid phone number.']);
    store.stop();
  });

  test(`${root}: an invalid number is refused before submit, under the phone field`, async () => {
    const { store, sent } = await flow([PHONE], async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }));
    store.setValue('phone', '054-CALL-ME');
    assert.equal(store.getState().canBook, true);
    await assert.rejects(store.book(), /Enter a valid phone number\./);
    assert.equal(sent.length, 0);
    assert.deepEqual([store.getState().fieldErrors.phone, store.getState().error], ['Enter a valid phone number.', null]);
    store.setValue('phone', '0546798034');
    assert.equal('phone' in store.getState().fieldErrors, false);
    store.stop();
  });

  test(`${root}: Wix refusing the phone shows the same message under the field, not the general error`, async () => {
    const refusal = { details: { applicationError: { code: 'FORM_VALIDATION_ERROR', data: { formViolations: [{ errorPath: 'phone', errorType: 'INVALID_PHONE_COUNTRY_CODE_ERROR' }] } } } };
    const { store } = await flow([PHONE, { target: 'email', label: 'Email', type: 'EMAIL', required: false }], async () => { throw refusal; });
    store.setValue('phone', '0546798034');
    await quiet(() => store.book().catch(() => {}));
    const s = store.getState();
    assert.deepEqual([s.fieldErrors.phone, s.error, s.errorCode], ['Enter a valid phone number.', null, 'FORM_VALIDATION_ERROR']);

    const other = { details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } };
    const { store: second } = await flow([PHONE], async () => { throw other; });
    second.setValue('phone', '0546798034');
    await quiet(() => second.book().catch(() => {}));
    assert.deepEqual([second.getState().fieldErrors, second.getState().errorCode], [{}, 'SLOT_NOT_AVAILABLE']);
    assert.match(second.getState().error, /no longer available/);
    store.stop();
    second.stop();
  });

  test(`${root}: Create Booking's own formViolations ({ fieldName, ruleName }, seen live) land under the phone field`, async () => {
    // 400 INVALID_ARGUMENT on POST /bookings/v2/bookings for a number Wix refused.
    const formViolations = [{ fieldName: 'phone', ruleName: 'FORMAT_ERROR' }, { fieldName: 'phone', ruleName: 'NOT_ALLOWED_VALUE_ERROR' }];
    const refusal = { details: { applicationError: { code: 'INVALID_ARGUMENT', data: { formViolations } } } };
    const { phoneViolationTargets, toBookingFailure } = await loadWith(`${root}/booking-errors-core.ts`);
    assert.deepEqual(phoneViolationTargets(toBookingFailure(refusal), ['phone']), ['phone']);
    const { store } = await flow([PHONE], async () => { throw refusal; });
    store.setValue('phone', '0546798034');
    await quiet(() => store.book().catch(() => {}));
    assert.deepEqual([store.getState().fieldErrors.phone, store.getState().error], ['Enter a valid phone number.', null]);
    store.stop();
  });
}
