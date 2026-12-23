// The phone field outside Bookings: the rental flow store, the reservation store and the form
// store each hold the picked country, check the typed number and send "+<country code><digits>".
// On the source and on the composed projects, over stubbed data layers. No requests, no
// dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/shared/tests/*.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

const stub = (exports) => new SyntheticModule(Object.keys(exports), function () {
  for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
});
const SHARED_PHONE = new URL('../app/wix/phone-core.ts', import.meta.url);
// A module with its real siblings, and stubs for the named specifiers. phone-core is shared code:
// wix/phone-core.ts in a project, shared/app/wix/ in the templates' source.
async function loadWith(path, mocks = {}) {
  const modules = new Map();
  // Creates the module only: link() below links whatever the linker returns, each module once.
  async function create(url) {
    if (!modules.has(url.href)) modules.set(url.href, readFile(url, 'utf8').then((source) => new SourceTextModule(stripTypeScriptTypes(source), { identifier: url.href })));
    return modules.get(url.href);
  }
  const module = await create(new URL(path, import.meta.url));
  await module.link((specifier, parent) => {
    if (mocks[specifier]) return mocks[specifier];
    if (specifier === '../phone-core' && parent.identifier.includes('/app/wix/')) return create(SHARED_PHONE);
    return create(new URL(`${specifier.replace(/\.js$/, '')}.ts`, parent.identifier));
  });
  await module.evaluate();
  return module.namespace;
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const roots = (solution) => [`../../${solution}/app/wix/${solution}`, `../../${solution}/project/src/wix/${solution}`];

// ---- rentals ----------------------------------------------------------------------------------------

const RENTAL = { id: 'r1', unit: 'HOUR', minUnits: 1, maxUnits: 4, formId: null, requiresManualApproval: false, paymentOption: 'OFFLINE' };
const START = { key: 's', startLocal: '2027-01-04T10:00:00', dayKey: '2027-01-04', label: '10:00', bookable: true, resource: { id: 'res' }, scheduleId: null, location: null };
const END = { endLocal: '2027-01-04T11:00:00', units: 1, label: '1 hour' };

async function rentalStore(root, fields) {
  const sent = [];
  const rentals = stub({
    fetchStarts: async () => ({ options: [START], timeZone: 'UTC' }),
    fetchEndOptions: async () => [END],
    fetchQuote: async () => ({ total: '', totalAmount: 0, units: 1, unit: 'HOUR' }),
    fetchRentalForm: async () => fields,
    rentResource: async (_rental, _start, _end, values) => { sent.push(values); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
  });
  const { createRentalFlowStore } = await loadWith(`${root}/rental-flow-store.ts`, { './rentals': rentals, '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });
  const store = createRentalFlowStore(RENTAL);
  store.start();
  await settle();
  store.setSelectedStart(START);
  await settle();
  store.setSelectedEnd(END);
  await settle();
  return { store, sent };
}
const PHONE_FIELD = { target: 'phone', label: 'Phone', type: 'PHONE', required: false };

for (const root of roots('rentals')) {
  test(`${root}: the rental store starts on the field's country and sends +<code><digits>`, async () => {
    const { store, sent } = await rentalStore(root, [{ ...PHONE_FIELD, defaultCountry: 'IL' }]);
    assert.equal(store.getState().phoneCountries.phone, 'IL');
    store.setValue('phone', '054-679-8034');
    await store.rent();
    assert.equal(sent[0].phone, '+972546798034');
    store.stop();
  });

  test(`${root}: a picked country applies; allowed countries bound the setter`, async () => {
    const { store, sent } = await rentalStore(root, [{ ...PHONE_FIELD, allowedCountries: ['GB', 'DE'] }]);
    assert.equal(store.getState().phoneCountries.phone, 'GB');
    store.setPhoneCountry('phone', 'US');
    assert.equal(store.getState().phoneCountries.phone, 'GB');
    store.setPhoneCountry('phone', 'de');
    assert.equal(store.getState().phoneCountries.phone, 'DE');
    store.setValue('phone', '030 123456');
    await store.rent();
    assert.equal(sent[0].phone, '+4930123456');
    store.stop();
  });

  test(`${root}: a number that can't be one is refused before any request, under the phone field`, async () => {
    const { store, sent } = await rentalStore(root, [{ ...PHONE_FIELD, defaultCountry: 'US' }]);
    store.setValue('phone', '12345');
    await assert.rejects(store.rent(), /Enter a valid phone number\./);
    assert.equal(sent.length, 0);
    assert.equal(store.getState().fieldErrors.phone, 'Enter a valid phone number.');
    assert.equal(store.getState().error, null);
    store.setValue('phone', '(415) 555-2671');
    assert.deepEqual(store.getState().fieldErrors, {});
    await store.rent();
    assert.equal(sent[0].phone, '+14155552671');
    store.stop();
  });

  test(`${root}: an optional phone left blank is not sent`, async () => {
    const { store, sent } = await rentalStore(root, [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }, PHONE_FIELD]);
    store.setValue('email', 'a@example.com');
    store.setValue('phone', '  ');
    await store.rent();
    assert.deepEqual(sent[0], { email: 'a@example.com' });
    store.stop();
  });

  test(`${root}: a PHONE field carries the owner's default and allowed countries from the form`, async () => {
    const { toFormFields } = await loadWith(`${root}/rentals-core.ts`);
    const summary = { fields: [{ target: 'phone', label: 'Phone', type: 'PHONE' }, { target: 'email', label: 'Email', type: 'EMAIL' }] };
    const form = { fields: [], formFields: [{ inputOptions: { target: 'phone', stringOptions: { phoneInputOptions: { defaultCountryCode: 'il' }, validation: { phoneOptions: { allowedCountryCodes: ['il', 'us'] } } } } }] };
    const [phone, email] = toFormFields(summary, form);
    assert.equal(phone.defaultCountry, 'IL');
    assert.deepEqual(phone.allowedCountries, ['IL', 'US']);
    assert.equal('defaultCountry' in email, false);
  });
}

// ---- restaurants ------------------------------------------------------------------------------------

const LOCATION = {
  id: 'loc', name: 'Main', address: '', timeZone: 'UTC', country: 'IL', default: true, partySizeMin: 1, partySizeMax: 8,
  approvalMode: 'AUTOMATIC', manualApprovalPartySizeThreshold: null, onlineReservationsEnabled: true,
  form: { lastNameRequired: false, emailRequired: false, marketingCheckbox: null, customFields: [], terms: null, privacy: null, submitMessage: '' },
};
const SLOT = { startIso: '2027-01-04T19:00:00.000Z', label: '7:00 PM', dayKey: '2027-01-04', durationMinutes: 90, manualApproval: false };

async function reservationStore(root, location = LOCATION) {
  const sent = [];
  const reservations = stub({
    fetchReservationLocations: async () => [location],
    fetchReservationSlots: async () => [SLOT],
    holdReservation: async () => ({ reservationId: 'h', revision: '1', startIso: SLOT.startIso, partySize: 2, expiresAtIso: new Date(Date.now() + 600000).toISOString() }),
    completeReservation: async (_hold, reservee) => { sent.push(reservee); return { reservationId: 'h', status: 'RESERVED', outcome: 'confirmed' }; },
    requestReservation: async (_loc, _start, _party, reservee) => { sent.push(reservee); return { reservationId: 'h', status: 'REQUESTED', outcome: 'pending' }; },
  });
  const { createReservationStore } = await loadWith(`${root}/reservation-store.ts`, { './reservations': reservations });
  const store = createReservationStore();
  store.start();
  await settle();
  await store.holdSlot(SLOT);
  store.setReserveeField('firstName', 'Dana');
  return { store, sent };
}

for (const root of roots('restaurants')) {
  test(`${root}: the reservation store starts on the location's country and sends +<code><digits>`, async () => {
    const { store, sent } = await reservationStore(root);
    assert.equal(store.getState().phoneCountry, 'IL');
    store.setReserveeField('phone', '054-679-8034');
    assert.deepEqual(store.getState().fieldErrors, {});
    assert.equal(store.getState().canConfirm, true);
    await store.confirm();
    assert.equal(sent[0].phone, '+972546798034');
    assert.equal(store.getState().confirmed.outcome, 'confirmed');
    store.stop();
  });

  test(`${root}: a picked country applies, and a number typed with + is kept`, async () => {
    const { store, sent } = await reservationStore(root, { ...LOCATION, country: null });
    store.setPhoneCountry('gb');
    assert.equal(store.getState().phoneCountry, 'GB');
    store.setReserveeField('phone', '07400 123456');
    await store.confirm();
    assert.equal(sent[0].phone, '+447400123456');
    const again = await reservationStore(root);
    again.store.setReserveeField('phone', '+1 (415) 555-2671');
    await again.store.confirm();
    assert.equal(again.sent[0].phone, '+14155552671');
    store.stop();
    again.store.stop();
  });

  test(`${root}: a number that can't be one holds the button and names the phone`, async () => {
    const { store, sent } = await reservationStore(root, { ...LOCATION, country: 'US' });
    store.setReserveeField('phone', '12345');
    assert.equal(store.getState().fieldErrors.phone, 'Enter a valid phone number.');
    assert.equal(store.getState().canConfirm, false);
    await store.confirm();
    assert.equal(sent.length, 0);
    store.stop();
  });

  test(`${root}: the reservee check refuses a number without its country code`, async () => {
    const { validateReservee, toLocation } = await loadWith(`${root}/reservations-core.ts`);
    assert.equal(validateReservee({ firstName: 'Dana', phone: '4155552671' }, LOCATION.form).errors.phone, 'Enter a valid phone number.');
    assert.equal(validateReservee({ firstName: 'Dana', phone: '+1 415 555 2671' }, LOCATION.form).ok, true);
    assert.equal(toLocation({ id: 'l', location: { address: { country: 'us' } } }).country, 'US');
    assert.equal(toLocation({ id: 'l', location: {} }).country, null);
  });
}

// ---- forms ------------------------------------------------------------------------------------------

const field = (over) => ({ target: 'phone', label: 'Phone', control: 'phone', inputType: 'STRING', required: false, readOnly: false, hidden: false, choices: [], addressParts: [], validation: { format: 'PHONE' }, stepId: 's1', ...over });
const formOf = (fields) => ({ id: 'f1', name: 'Contact', fields, steps: [{ id: 's1', targets: fields.map((f) => f.target) }], rules: [], disabledMessage: '', success: { action: 'NO_ACTION' } });

async function formStore(root, fields) {
  const sent = [];
  const core = await loadWith(`${root}/submissions-core.ts`);
  const forms = stub({ applyRules: (form) => form.fields, getForm: async () => formOf(fields), isClosed: () => false, otherText: () => '', otherValue: () => '' });
  const submissions = stub({
    checkoutUrl: async () => '', formLevelError: () => null, submissionErrors: () => ({}), uploadFiles: async (_id, _fields, values) => values,
    normalizePhone: core.normalizePhone, normalizeUrl: core.normalizeUrl, toSubmissionValues: core.toSubmissionValues,
    createSubmission: async (_id, values) => { sent.push(values); return { id: 'sub', status: 'CONFIRMED' }; },
  });
  const { createFormStore } = await loadWith(`${root}/form-store.ts`, { './forms': forms, './submissions': submissions });
  const store = createFormStore({ formId: 'f1', initialForm: formOf(fields) });
  store.start();
  return { store, sent };
}

for (const root of roots('forms')) {
  test(`${root}: the form store starts on the field's country and sends +<code><digits>`, async () => {
    const { store, sent } = await formStore(root, [field({ phoneCountry: 'GB' })]);
    assert.equal(store.getState().phoneCountries.phone, 'GB');
    store.setValue('phone', '07400 123456');
    assert.equal(store.validate('phone'), true);
    assert.notEqual(await store.submit(), false);
    assert.equal(sent[0].phone, '+447400123456');
    store.stop();
  });

  test(`${root}: a picked country applies; allowed countries bound the setter`, async () => {
    const { store, sent } = await formStore(root, [field({ validation: { format: 'PHONE', allowedCountryCodes: ['US', 'IL'] } })]);
    store.setPhoneCountry('phone', 'GB');
    assert.notEqual(store.getState().phoneCountries.phone, 'GB');
    store.setPhoneCountry('phone', 'il');
    assert.equal(store.getState().phoneCountries.phone, 'IL');
    store.setValue('phone', '0546798034');
    assert.notEqual(await store.submit(), false);
    assert.equal(sent[0].phone, '+972546798034');
    store.stop();
  });

  test(`${root}: a number that can't be one is refused before any request, under the phone field`, async () => {
    const { store, sent } = await formStore(root, [field({ phoneCountry: 'US' })]);
    store.setValue('phone', '12345');
    assert.equal(await store.submit(), false);
    assert.equal(sent.length, 0);
    assert.equal(store.getState().errors.phone, 'Enter a valid phone number.');
    store.setPhoneCountry('phone', 'CA');
    assert.equal(store.getState().errors.phone, undefined);
    store.stop();
  });

  test(`${root}: an optional phone left blank is not sent, and a required one is asked for`, async () => {
    const optional = await formStore(root, [field({ phoneCountry: 'US' }), field({ target: 'name', label: 'Name', control: 'text', validation: {} })]);
    optional.store.setValue('name', 'Dana');
    assert.notEqual(await optional.store.submit(), false);
    assert.deepEqual(optional.sent[0], { name: 'Dana' });
    const required = await formStore(root, [field({ phoneCountry: 'US', required: true })]);
    assert.equal(await required.store.submit(), false);
    assert.equal(required.sent.length, 0);
    optional.store.stop();
    required.store.stop();
  });

  test(`${root}: Wix's "country not allowed" after a format refusal keeps the format message`, async () => {
    const { submissionErrors } = await loadWith(`${root}/submissions-core.ts`);
    const err = { details: { validationError: { fieldViolations: [{ data: { errors: [
      { errorPath: 'phone', errorType: 'FORMAT_ERROR' }, { errorPath: 'phone', errorType: 'NOT_ALLOWED_VALUE_ERROR' },
    ] } }] } } };
    assert.deepEqual(submissionErrors(err, [field({})]), { phone: 'Enter a valid phone number.' });
    const only = { details: { validationError: { fieldViolations: [{ data: { errors: [{ errorPath: 'phone', errorType: 'NOT_ALLOWED_VALUE_ERROR' }] } }] } } };
    assert.deepEqual(submissionErrors(only, [field({})]), { phone: 'Phone numbers with this country code aren’t accepted.' });
  });
}
