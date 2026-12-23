// The price option, the add-ons, the payment option and monthly pricing: the rules in booking-core
// and services-core, on the source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/booking-options.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// The flow store's member calls (booking.ts): a visitor with no plans, bookings or reschedule.
const MEMBER_CALLS = { fetchMember: async () => null, fetchOwnedPlans: async () => [], fetchPlansToBuy: async () => [], fetchExistingBooking: async () => null, fetchRescheduledBooking: async () => null, rescheduleBooking: async () => {}, startPlanCheckout: async () => '' };

// Both files import types only, so the stripped source is a module with no imports.
const load = async (path) => {
  const source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'));
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
};

const OPTION = 'opt-1';
const variants = (option, values) => ({ serviceOptionsAndVariantsList: [{ options: { values: [option] }, variants: { values } }] });
const usd = (value) => ({ value: String(value), currency: 'USD' });
const SERVICE = { id: 'svc', type: 'APPOINTMENT', paymentOption: 'ONLINE', paymentOptions: ['ONLINE', 'OFFLINE'], scheduleId: 'sch', deposit: null };
const SLOT = { startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T10:45:00', scheduleId: 'slot-sch', eventId: null, location: null, staff: [] };

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a CUSTOM option keeps the owner's order and each choice's price`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const option = core.toPriceOption(
      variants({ id: OPTION, type: 'CUSTOM', customData: { name: 'Hair length', choices: ['Short', 'Long'] } }, [
        { choices: [{ id: 'c-long', optionId: OPTION, custom: 'Long' }], price: usd(70) },
        { choices: [{ id: 'c-short', optionId: OPTION, custom: 'Short' }], price: usd(40) },
      ]),
      { staff: [] },
    );
    assert.equal(option.name, 'Hair length');
    assert.deepEqual(option.choices.map((c) => [c.id, c.label, c.priceAmount]), [['c-short', 'Short', 40], ['c-long', 'Long', 70]]);
  });

  test(`${root}: staff and duration choices are labelled; an option priced by rule is no choice`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const byStaff = core.toPriceOption(variants({ id: OPTION, type: 'STAFF_MEMBER' }, [{ choices: [{ id: 'c1', optionId: OPTION, staffMemberId: 'res-1' }], price: usd(55) }]), { staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }] });
    assert.deepEqual([byStaff.type, byStaff.choices[0].label, byStaff.choices[0].staffId], ['STAFF_MEMBER', 'Dana', 'res-1']);
    const byLength = core.toPriceOption(variants({ id: OPTION, type: 'DURATION' }, [{ choices: [{ id: 'c2', optionId: OPTION, duration: { minutes: 90 } }], price: usd(130) }]), { staff: [] });
    assert.deepEqual([byLength.choices[0].label, byLength.choices[0].durationMinutes], ['1 hr 30 min', 90]);
    assert.equal(core.toPriceOption(variants({ id: OPTION, type: 'DATE_TIME' }, [{ choices: [{ id: 'c3', optionId: OPTION, dateTime: {} }], price: usd(10) }]), { staff: [] }), null);
    assert.equal(core.toPriceOption({ serviceOptionsAndVariantsList: [] }, { staff: [] }), null);
    const free = core.toPriceOption(variants({ id: OPTION, type: 'CUSTOM', customData: { name: 'Level', choices: ['Trial'] } }, [{ choices: [{ id: 'c4', optionId: OPTION, custom: 'Trial' }], price: usd(0) }]), { staff: [] });
    assert.match(free.choices[0].price, /0/);
  });

  test(`${root}: a chosen price choice replaces totalParticipants; add-ons and the payment option ride on the booking`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const plain = core.bookingRequest(SERVICE, SLOT, { participants: 2 });
    assert.equal(plain.totalParticipants, 2);
    assert.equal('participantsChoices' in plain, false);
    assert.equal('bookedAddOns' in plain, false);
    assert.equal(plain.selectedPaymentOption, 'ONLINE');

    const groups = [{ id: 'g1', name: 'Extras', prompt: '', maxSelectable: null, addOns: [{ id: 'a1', name: 'Oil', price: '', priceAmount: 0, currency: '', durationMinutes: null, maxQuantity: 1 }] }];
    const chosen = core.bookingRequest(SERVICE, SLOT, { participants: 2, priceOption: { id: OPTION, type: 'CUSTOM' }, priceChoice: { id: 'c-long', custom: null }, addOnGroups: groups, addOns: { a1: 1 }, paymentOption: 'OFFLINE' });
    assert.deepEqual(chosen.participantsChoices, { serviceChoices: [{ numberOfParticipants: 2, choices: [{ optionId: OPTION, choiceId: 'c-long' }] }] });
    assert.equal('totalParticipants' in chosen, false);
    assert.deepEqual(chosen.bookedAddOns, [{ id: 'a1', groupId: 'g1', quantity: 1 }]);
    assert.equal(chosen.selectedPaymentOption, 'OFFLINE');

    // A payment option the service does not offer falls back to the service's own.
    assert.equal(core.bookingRequest({ ...SERVICE, paymentOptions: ['ONLINE'] }, SLOT, { paymentOption: 'OFFLINE' }).selectedPaymentOption, 'ONLINE');
  });

  test(`${root}: add-ons book by quantity or by minutes, and the timed ones reach the availability request`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const groups = [{ id: 'g1', name: 'Extras', prompt: '', maxSelectable: 2, addOns: [
      { id: 'oil', name: 'Oil', price: '$10', priceAmount: 10, currency: 'USD', durationMinutes: null, maxQuantity: 3 },
      { id: 'scalp', name: 'Scalp', price: '$15', priceAmount: 15, currency: 'USD', durationMinutes: 15, maxQuantity: null },
    ] }];
    const selection = { oil: 2, scalp: 1 };
    // Quantity for every add-on (1 for a timed one; its minutes are read-only on the booking), the id spelled the transport's way.
    assert.deepEqual(core.bookedAddOnsOf(groups, selection), [{ id: 'oil', groupId: 'g1', quantity: 2 }, { id: 'scalp', groupId: 'g1', quantity: 1 }]);
    assert.deepEqual(core.bookingRequest(SERVICE, SLOT, { idKey: '_id', addOnGroups: groups, addOns: selection }).bookedAddOns, [{ _id: 'oil', groupId: 'g1', quantity: 2 }, { _id: 'scalp', groupId: 'g1', quantity: 1 }]);
    assert.deepEqual(core.bookingRequest(SERVICE, SLOT, { idKey: 'id', addOnGroups: groups, addOns: selection }).bookedAddOns, [{ id: 'oil', groupId: 'g1', quantity: 2 }, { id: 'scalp', groupId: 'g1', quantity: 1 }]);
    assert.deepEqual(core.durationAddOnIds(groups, selection), ['scalp']);
    assert.deepEqual(core.appointmentSlotsRequest('svc', { choices: { addOnIds: ['scalp'], addOnsMinutes: 15 } }).customerChoices, { addOnIds: ['scalp'] });
    assert.deepEqual(core.appointmentSlotsRequest('svc', { choices: { durationMinutes: 60, addOnIds: ['scalp'], addOnsMinutes: 15 } }).customerChoices, { durationInMinutes: 75, addOnIds: ['scalp'] });
    assert.deepEqual(core.appointmentSlotsRequest('svc', { choices: { durationMinutes: 60 } }).customerChoices, { durationInMinutes: 60 });
    assert.equal('customerChoices' in core.appointmentSlotsRequest('svc', { choices: { addOnIds: [] } }), false);
    assert.equal('choices' in core.classSlotsRequest('svc', { choices: { addOnIds: ['scalp'] } }), false);
  });

  test(`${root}: the service says how it can be paid, and a monthly course its price per month`, async () => {
    const services = await load(`${root}/services-core.ts`);
    const img = () => '';
    const raw = (payment, type = 'APPOINTMENT') => ({ id: 's', type, name: 'S', mainSlug: { name: 's' }, payment });
    const both = services.toDetail(raw({ rateType: 'FIXED', fixed: { price: usd(60) }, options: { online: true, inPerson: true } }), img);
    assert.deepEqual([both.paymentOption, both.paymentOptions, both.planOnly], ['ONLINE', ['ONLINE', 'OFFLINE'], false]);
    const inPerson = services.toDetail(raw({ rateType: 'FIXED', fixed: { price: usd(60) }, options: { online: false, inPerson: true } }), img);
    assert.deepEqual([inPerson.paymentOption, inPerson.paymentOptions], ['OFFLINE', ['OFFLINE']]);
    const plan = services.toDetail(raw({ rateType: 'FIXED', fixed: { price: usd(60) }, options: { online: false, inPerson: false, pricingPlan: true }, pricingPlanIds: ['p'] }), img);
    assert.deepEqual([plan.planOnly, plan.hasPricingPlans], [true, true]);
    // Linked plans with both one-off payments off is plan-only too, whatever options.pricingPlan says.
    const linkedOnly = services.toDetail(raw({ rateType: 'NO_FEE', options: { online: false, inPerson: false }, pricingPlanIds: ['p'] }), img);
    assert.equal(linkedOnly.planOnly, true);
    const monthly = services.toDetail(raw({ rateType: 'SUBSCRIPTION', subscription: { amountPerBillingCycle: usd(120), totalPayments: 6 }, options: { online: true } }, 'COURSE'), img);
    assert.deepEqual([monthly.pricePer, monthly.subscription, monthly.priceFrom], ['month', { payments: 6 }, false]);
    assert.match(monthly.price, /120/);
  });

  test(`${root}: a STAFF_MEMBER choice books the staff member as the resource, with totalParticipants`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const req = core.bookingRequest(SERVICE, SLOT, { idKey: '_id', participants: 2, staffId: 'res-9', priceOption: { id: OPTION, type: 'STAFF_MEMBER' }, priceChoice: { id: 'res-9', custom: null } });
    assert.equal(req.totalParticipants, 2);
    assert.equal('participantsChoices' in req, false);
    // The slot doesn't list the staff member: still booked with them, never ANY_RESOURCE.
    assert.deepEqual(req.bookedEntity.slot.resource, { _id: 'res-9' });
    assert.equal('resourceSelections' in req.bookedEntity.slot, false);
    const named = core.bookingRequest(SERVICE, { ...SLOT, staff: [{ id: 'res-9', name: 'Dana' }] }, { staffId: 'res-9' });
    assert.deepEqual(named.bookedEntity.slot.resource, { id: 'res-9', name: 'Dana' });
    // No staff filter passed: the chosen staff choice is still the resource, never ANY_RESOURCE.
    const byChoice = core.bookingRequest(SERVICE, SLOT, { priceOption: { id: OPTION, type: 'STAFF_MEMBER' }, priceChoice: { id: 'res-9', custom: null, staffId: 'res-9' } });
    assert.deepEqual(byChoice.bookedEntity.slot.resource, { id: 'res-9' });
    assert.equal('resourceSelections' in byChoice.bookedEntity.slot, false);
    // A staff choice with no staff member is no choice; an option left with none stays unbookable.
    const noStaff = core.toPriceOption(variants({ id: OPTION, type: 'STAFF_MEMBER' }, [{ choices: [{ id: 'c1', optionId: OPTION }], price: usd(55) }]), { staff: [] });
    assert.deepEqual([noStaff.id, noStaff.choices], [OPTION, []]);
  });

  test(`${root}: choices are keyed like Wix's page; an id-less CUSTOM choice books by its text; nothing usable stays unbookable`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const idless = core.toPriceOption(variants({ id: OPTION, type: 'CUSTOM', customData: { name: 'Level', choices: ['Long'] } }, [{ choices: [{ optionId: OPTION, custom: 'Long' }], price: usd(70) }]), { staff: [] });
    assert.deepEqual(idless.choices.map((c) => [c.id, c.custom, c.label]), [['Long', 'Long', 'Long']]);
    const req = core.bookingRequest(SERVICE, SLOT, { priceOption: idless, priceChoice: idless.choices[0] });
    assert.deepEqual(req.participantsChoices.serviceChoices[0].choices, [{ optionId: OPTION, custom: 'Long' }]);
    // A choice with an id keeps choiceId and no custom.
    const withId = core.toPriceOption(variants({ id: OPTION, type: 'CUSTOM', customData: { name: 'Level', choices: ['Long'] } }, [{ choices: [{ id: 'c-long', optionId: OPTION, custom: 'Long' }], price: usd(70) }]), { staff: [] });
    assert.deepEqual([withId.choices[0].id, withId.choices[0].custom], ['c-long', null]);
    // A staff choice is keyed by the member's id, and kept with a generic label when the service doesn't list them.
    const staff = core.toPriceOption(variants({ id: OPTION, type: 'STAFF_MEMBER' }, [{ choices: [{ id: 'c1', optionId: OPTION, staffMemberId: 'res-2' }], price: usd(55) }]), { staff: [] });
    assert.deepEqual(staff.choices.map((c) => [c.id, c.label, c.staffId]), [['res-2', 'Staff member', 'res-2']]);
    // An option with no usable choice is still an option, so the service can't book at its default price.
    const empty = core.toPriceOption(variants({ id: OPTION, type: 'CUSTOM', customData: { name: 'Level', choices: [] } }, [{ choices: [{ optionId: OPTION }], price: usd(10) }]), { staff: [] });
    assert.deepEqual([empty.id, empty.choices], [OPTION, []]);
  });

  test(`${root}: a DURATION option keeps its name`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const option = core.toPriceOption(variants({ id: OPTION, type: 'DURATION', durationData: { name: 'Session length' } }, [{ choices: [{ id: 'c2', optionId: OPTION, duration: { minutes: 60 } }], price: usd(90) }]), { staff: [] });
    assert.equal(option.name, 'Session length');
  });

  test(`${root}: depositSelected — required true when full payment isn't allowed, the visitor's pick when it is, never offline`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const mandatory = { ...SERVICE, deposit: { amount: '$20', fullUpfrontAllowed: false } };
    assert.equal(core.bookingRequest(mandatory, SLOT, { paymentOption: 'ONLINE' }).depositSelected, true);
    assert.equal('depositSelected' in core.bookingRequest(mandatory, SLOT, { paymentOption: 'OFFLINE' }), false);
    const optional = { ...SERVICE, deposit: { amount: '$20', fullUpfrontAllowed: true } };
    assert.equal(core.bookingRequest(optional, SLOT, { depositSelected: false }).depositSelected, false);
    assert.equal(core.bookingRequest(optional, SLOT, { depositSelected: true }).depositSelected, true);
    assert.equal('depositSelected' in core.bookingRequest(optional, SLOT, {}), false);
    assert.equal('depositSelected' in core.bookingRequest(SERVICE, SLOT, { depositSelected: true }), false);
  });

  test(`${root}: an add-on offered in two groups counts once, in the first group`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const scalp = { id: 'scalp', name: 'Scalp', price: '$15', priceAmount: 15, currency: 'USD', durationMinutes: 15, maxQuantity: null };
    const groups = [{ id: 'g1', name: 'A', prompt: '', maxSelectable: null, addOns: [scalp] }, { id: 'g2', name: 'B', prompt: '', maxSelectable: null, addOns: [scalp] }];
    const selection = { scalp: 1 };
    assert.match(core.addOnsTotal(groups, selection), /15/);
    assert.doesNotMatch(core.addOnsTotal(groups, selection), /30/);
    assert.equal(core.addOnsDuration(groups, selection), 15);
    assert.deepEqual(core.durationAddOnIds(groups, selection), ['scalp']);
    assert.deepEqual(core.bookedAddOnsOf(groups, selection), [{ id: 'scalp', groupId: 'g1', quantity: 1 }]);

    // A pick booked in the first group doesn't use up the second group's limit.
    const oil = { ...scalp, id: 'oil', name: 'Oil', durationMinutes: null };
    const limited = [groups[0], { ...groups[1], maxSelectable: 1, addOns: [scalp, oil] }];
    assert.equal(core.canSelectMore(limited[1], selection, limited), true);
    assert.deepEqual(core.withAddOnQuantity(limited, selection, 'oil', 1), { scalp: 1, oil: 1 });
    assert.equal(core.canSelectMore(limited[1], { scalp: 1, oil: 1 }, limited), false);
  });

  test(`${root}: a slot at the customer's place books as CUSTOM, not the business`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const slot = core.toSlot({ localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:00:00', scheduleId: 'sch', location: { locationType: 'CUSTOMER' } });
    assert.deepEqual(slot.location, { id: null, name: '', type: 'CUSTOMER' });
    assert.deepEqual(core.bookingRequest(SERVICE, slot, {}).bookedEntity.slot.location, { locationType: 'CUSTOM' });
    assert.equal(core.toSlot({ localStartDate: '2027-01-04T10:00:00', location: {} }).location, null);
    // Two id-less locations at one time stay two slots; two staff at the same place stay one.
    const at = (location) => ({ localStartDate: '2027-01-04T10:00:00', localEndDate: '2027-01-04T11:00:00', location });
    assert.equal(core.dedupeSlots([at({ locationType: 'BUSINESS' }), at({ locationType: 'CUSTOMER' })]).length, 2);
    assert.equal(core.dedupeSlots([at({ locationType: 'CUSTOMER' }), at({ locationType: 'CUSTOMER' })]).length, 1);
    assert.notEqual(core.slotKey(at({ locationType: 'BUSINESS' })), core.slotKey(at({ locationType: 'CUSTOMER' })));
  });

  test(`${root}: a SUBSCRIPTION course always goes to hosted checkout`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const zero = { summary: { priceSummary: { total: { amount: '0' } } } };
    assert.equal(core.checkoutRequired({ cancellationFeeEnabled: false, rateType: 'SUBSCRIPTION' }, zero), true);
    assert.equal(core.checkoutRequired({ cancellationFeeEnabled: false, rateType: 'FIXED' }, zero), false);
  });

  test(`${root}: a service paid with a plan is not "Free"`, async () => {
    const services = await load(`${root}/services-core.ts`);
    const byOption = services.resolvePrice({ payment: { rateType: 'NO_FEE', options: { pricingPlan: true } } });
    assert.deepEqual([byOption.free, byOption.price, byOption.hasPricingPlans], [false, '', true]);
    const byIds = services.resolvePrice({ payment: { rateType: 'NO_FEE', pricingPlanIds: ['p'] } });
    assert.deepEqual([byIds.free, byIds.hasPricingPlans], [false, true]);
    const free = services.resolvePrice({ payment: { rateType: 'NO_FEE' } });
    assert.deepEqual([free.free, free.price, free.hasPricingPlans], [true, 'Free', false]);
  });

  test(`${root}: payment options — both with a deposit, one for a free service and for a monthly course; no deposit when it's off`, async () => {
    const services = await load(`${root}/services-core.ts`);
    const img = () => '';
    const raw = (payment, type = 'APPOINTMENT') => ({ id: 's', type, name: 'S', mainSlug: { name: 's' }, payment });
    const both = { online: true, inPerson: true };
    const deposit = services.toDetail(raw({ rateType: 'FIXED', fixed: { price: usd(60), deposit: usd(20) }, options: { ...both, deposit: true } }), img);
    assert.deepEqual([deposit.paymentOptions, !!deposit.deposit], [['ONLINE', 'OFFLINE'], true]);
    const free = services.toDetail(raw({ rateType: 'NO_FEE', options: both }), img);
    assert.deepEqual(free.paymentOptions, [free.paymentOption]);
    const monthly = services.toDetail(raw({ rateType: 'SUBSCRIPTION', subscription: { amountPerBillingCycle: usd(120), totalPayments: 6 }, options: both }, 'COURSE'), img);
    assert.deepEqual([monthly.paymentOption, monthly.paymentOptions], ['ONLINE', ['ONLINE']]);
    assert.equal(services.depositOf({ payment: { rateType: 'FIXED', fixed: { price: usd(60), deposit: usd(20) }, options: { online: true, deposit: false } } }), null);
  });
}

// phone-core (shared code: wix/phone-core.ts in a project, shared/app/wix/ in the source) with its data file.
const phoneCore = async (root) => {
  const { SourceTextModule } = await import('node:vm');
  const dir = new URL(root.includes('/project/') ? `${root}/../` : '../../shared/app/wix/', import.meta.url);
  const modules = new Map();
  const loadTs = async (url) => {
    if (modules.has(url.href)) return modules.get(url.href);
    const m = new SourceTextModule(stripTypeScriptTypes(await readFile(url, 'utf8')), { identifier: url.href });
    modules.set(url.href, m);
    await m.link((specifier, parent) => loadTs(new URL(`${specifier}.ts`, parent.identifier)));
    return m;
  };
  const m = await loadTs(new URL('phone-core.ts', dir));
  await m.evaluate();
  return m.namespace;
};

// The flow store over a stubbed data layer: a VARIED service is not bookable until its option is read.
const loadStore = async (root, fetchServicePricing, overrides = {}) => {
  const { SourceTextModule, SyntheticModule } = await import('node:vm');
  const stub = (exports) => new SyntheticModule(Object.keys(exports), function () { for (const [k, v] of Object.entries(exports)) this.setExport(k, v); });
  const real = async (file) => { const m = await load(`${root}/${file}`); return stub({ ...m }); };
  const booking = stub({
    bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }), fetchAddOnGroups: async () => [], fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
    fetchBusinessCountry: async () => null, fetchGenderSelection: async () => false, fetchStaffGenders: async () => ({}), fetchCurrentCart: async () => ({ cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] }), fetchCartTotals: async () => null, addBookingToCart: async () => ({ bookingIds: ['b'], cartId: 'c' }), checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout' }), previewParticipantsPrice: async () => null,
    fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }), fetchCourseAvailability: async () => null, fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }),
    fetchOfferedDays: async () => ({}), fetchServicePricing, fetchSessions: async () => ({ sessions: [], nextCursor: null }),
    fetchSlots: async () => ({ slots: [{ key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T10:45:00', dayKey: '2027-01-04', label: '10:00', bookable: true, remainingCapacity: 1, staff: [], location: null }], timeZone: 'UTC' }),
    ...MEMBER_CALLS, resolveDisplayTimeZone: () => undefined,
    ...overrides,
  });
  const mocks = { './booking': booking, './services-core': await real('services-core.ts'), './booking-address-core': stub({ fieldComplete: () => true, addressPartsForCountry: () => [], formSubmissionOf: (f, v) => v }), './booking-core': await real('booking-core.ts'), '../phone-core': stub({ ...(await phoneCore(root)) }), '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) };
  const source = stripTypeScriptTypes(await readFile(new URL(`${root}/booking-flow-store.ts`, import.meta.url), 'utf8'));
  const module = new SourceTextModule(source);
  // Any other sibling (booking-errors-core) is the real file.
  await module.link(async (specifier) => { const m = mocks[specifier] ?? await real(`${specifier.slice(2)}.ts`); await m.link?.(() => {}); if (m.status === 'linked') await m.evaluate(); return m; });
  await module.evaluate();
  return module.namespace;
};
const VARIED = { ...SERVICE, rateType: 'VARIED', price: '$40', priceFrom: true, planOnly: false, hasAddOns: false, staff: [], offeredDays: [], formId: null, course: null, bookingClosesAt: null, requiresManualApproval: false };
const settle = () => new Promise((r) => setTimeout(r, 30));

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a failed price-option read leaves the service unbookable; a read with choices needs a pick`, async () => {
    const failing = await loadStore(root, async () => { throw new Error('offline'); });
    const store = failing.createBookingFlowStore(VARIED);
    store.start();
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    assert.equal(store.getState().canBook, false);
    assert.match(store.getState().error, /prices/);
    await assert.rejects(store.book());

    const option = { id: OPTION, name: 'Hair length', type: 'CUSTOM', choices: [{ id: 'c-long', label: 'Long', price: '$70', priceAmount: 70, currency: 'USD', staffId: null, durationMinutes: null }] };
    const ok = (await loadStore(root, async () => ({ option, rule: null }))).createBookingFlowStore(VARIED);
    ok.start();
    await settle();
    ok.setSelectedSlot(ok.getState().days[0].slots[0]);
    assert.equal(ok.getState().canBook, false);
    ok.setPriceChoice('c-long');
    assert.deepEqual([ok.getState().canBook, ok.getState().price, ok.getState().priceFrom], [true, '$70', false]);

    // An option with no usable choice keeps the service unbookable (no default-price booking).
    const none = (await loadStore(root, async () => ({ option: { ...option, choices: [] }, rule: null }))).createBookingFlowStore(VARIED);
    none.start();
    await settle();
    none.setSelectedSlot(none.getState().days[0].slots[0]);
    assert.equal(none.getState().canBook, false);
    await assert.rejects(none.book(), /Choose an option/);
  });
}

// ---- several locations, prices by rule, booking states, policy text and waivers -------------------

const DOWNTOWN = { id: 'loc-down', name: 'Downtown', type: 'BUSINESS' };
const HARBOR = { id: 'loc-harbor', name: 'Harbor', type: 'BUSINESS' };

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a location narrows appointment times, class sessions and next availability`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const appt = core.appointmentSlotsRequest('svc', { from: new Date(2027, 0, 4), locationId: 'loc-down' });
    assert.deepEqual(appt.locations, [{ id: 'loc-down', locationType: 'BUSINESS' }]);
    assert.equal('locations' in core.appointmentSlotsRequest('svc', { from: new Date(2027, 0, 4) }), false);
    const cls = core.classSlotsRequest('svc', { from: new Date(2027, 0, 4), locationId: 'loc-down', staffId: 'res-1' });
    assert.deepEqual(cls.eventFilter, { 'resources.id': { $hasSome: ['res-1'] }, 'location.id': 'loc-down' });
    assert.equal('eventFilter' in core.classSlotsRequest('svc', { from: new Date(2027, 0, 4) }), false);
    assert.deepEqual(core.nextAvailableRequest({ id: 'svc', type: 'APPOINTMENT' }, { locationId: 'loc-harbor' }).locations, [{ id: 'loc-harbor', locationType: 'BUSINESS' }]);
    assert.deepEqual(core.nextAvailableRequest({ id: 'svc', type: 'CLASS' }, { locationId: 'loc-harbor' }).eventFilter, { 'location.id': 'loc-harbor' });
    assert.deepEqual(core.sessionsRequest('sch', { locationId: 'loc-down' }).query.filter, { scheduleId: 'sch', 'location.id': 'loc-down' });
    assert.deepEqual(core.sessionsRequest('sch').query.filter, { scheduleId: 'sch' });
  });

  test(`${root}: a price by location is no choice to pick; the slot's location picks it`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const res = variants({ id: OPTION, type: 'LOCATION' }, [
      { choices: [{ id: 'v-down', optionId: OPTION, businessLocationId: 'loc-down' }], price: usd(90) },
      { choices: [{ id: 'v-harbor', optionId: OPTION, businessLocationId: 'loc-harbor' }], price: usd(110) },
    ]);
    const pricing = core.toServicePricing(res, { staff: [], locations: [DOWNTOWN, HARBOR] });
    assert.equal(pricing.option, null);
    assert.deepEqual(pricing.rule.choices.map((c) => [c.label, c.priceAmount, c.locationId]), [['Downtown', 90, 'loc-down'], ['Harbor', 110, 'loc-harbor']]);
    assert.equal(core.rulePriceFor(pricing.rule, { ...SLOT, location: HARBOR }).priceAmount, 110);
    assert.equal(core.rulePriceFor(pricing.rule, { ...SLOT, location: null }), null);
    // The booking sends no choice: Wix prices it from the booked slot's location.
    const body = core.bookingRequest({ ...SERVICE, paymentOption: 'ONLINE' }, { ...SLOT, location: HARBOR }, {});
    assert.deepEqual([body.totalParticipants, 'participantsChoices' in body, body.bookedEntity.slot.location.id], [1, false, 'loc-harbor']);
  });

  test(`${root}: a price by date and time follows the slot's start; the highest matching price wins`, async () => {
    const core = await load(`${root}/booking-core.ts`);
    const rule = core.toPriceRule(variants({ id: OPTION, type: 'DATE_TIME' }, [
      { choices: [{ id: 'v-week', optionId: OPTION, dateTime: { name: 'Weekdays', hoursAndDaysRule: { days: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] } } }], price: usd(120) },
      { choices: [{ id: 'v-end', optionId: OPTION, dateTime: { name: 'Weekends', hoursAndDaysRule: { days: ['SATURDAY', 'SUNDAY'] } } }], price: usd(140) },
      { choices: [{ id: 'v-late', optionId: OPTION, dateTime: { name: 'Late Friday', hoursAndDaysRule: { days: ['FRIDAY'], startTime: '22:00', endTime: '02:00' } } }], price: usd(150) },
      { choices: [{ id: 'v-dec', optionId: OPTION, dateTime: { name: 'December', monthsRule: { months: [12] } } }], price: usd(160) },
    ]));
    const at = (startLocal) => core.rulePriceFor(rule, { ...SLOT, startLocal })?.label ?? null;
    assert.equal(at('2027-01-04T10:00:00'), 'Weekdays'); // a Monday
    assert.equal(at('2027-01-09T10:00:00'), 'Weekends'); // a Saturday
    assert.equal(at('2027-01-08T23:00:00'), 'Late Friday'); // Friday evening: 150 beats 120
    assert.equal(at('2027-01-09T01:00:00'), 'Late Friday'); // past midnight belongs to Friday: 150 beats 140
    assert.equal(at('2027-12-06T10:00:00'), 'December');
    // A price by group size is a rule too, but no slot prices it: Wix's preview of the count does (participants.test.mjs).
    const byGroup = core.toPriceRule(variants({ id: OPTION, type: 'NUMBER_OF_PARTICIPANTS' }, []));
    assert.deepEqual([byGroup.type, core.rulePriceFor(byGroup, SLOT)], ['NUMBER_OF_PARTICIPANTS', null]);
    // A variant with no numeric price is no price (Wix's own rule resolver skips it).
    const blank = core.toPriceRule(variants({ id: OPTION, type: 'DATE_TIME' }, [
      { choices: [{ id: 'v-none', optionId: OPTION, dateTime: { name: 'Any day', hoursAndDaysRule: { days: ['MONDAY'] } } }], price: { value: '', currency: 'USD' } },
      { choices: [{ id: 'v-week', optionId: OPTION, dateTime: { name: 'Weekdays', hoursAndDaysRule: { days: ['MONDAY'] } } }], price: usd(120) },
    ]));
    assert.deepEqual(blank.choices.map((c) => c.id), ['v-week']);
    // An unnamed rule is labelled by the rule itself.
    const unnamed = core.toPriceRule(variants({ id: OPTION, type: 'DATE_TIME' }, [
      { choices: [{ id: 'u1', optionId: OPTION, dateTime: { hoursAndDaysRule: { days: ['SUNDAY', 'SATURDAY'] } } }], price: usd(20) },
      { choices: [{ id: 'u2', optionId: OPTION, dateTime: { hoursAndDaysRule: { days: ['MONDAY', 'WEDNESDAY'] } } }], price: usd(25) },
      { choices: [{ id: 'u3', optionId: OPTION, dateTime: { hoursAndDaysRule: { days: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'FRIDAY'], startTime: '18:00:00', endTime: '22:00:00' } } }], price: usd(30) },
      { choices: [{ id: 'u4', optionId: OPTION, dateTime: { monthsRule: { months: [6, 7] } } }], price: usd(35) },
      { choices: [{ id: 'u5', optionId: OPTION, dateTime: { dateRangeRule: { localStartDate: '2027-12-20T00:00:00', localEndDate: '2028-01-05T23:59:59' } } }], price: usd(40) },
    ]));
    assert.deepEqual(unnamed.choices.map((c) => c.label), ['Sat–Sun', 'Mon, Wed', 'Mon–Wed, Fri 18:00–22:00', 'Jun, Jul', 'Dec 20–Jan 5']);
  });

  test(`${root}: online booking off, a course not open yet, policy text and a waiver`, async () => {
    const sc = await load(`${root}/services-core.ts`);
    const base = { type: 'APPOINTMENT', requiresManualApproval: false, tooLateToBook: false };
    assert.equal(sc.ctaStateOf({ ...base, onlineBookingEnabled: false }), 'notBookableOnline');
    const raw = { type: 'COURSE', schedule: { firstSessionStart: '2027-02-01T18:00:00Z' }, bookingPolicy: { limitEarlyBookingPolicy: { enabled: true, earliestBookingInMinutes: 14 * 1440 } } };
    assert.equal(sc.bookingOpensAt(raw), '2027-01-18T18:00:00.000Z');
    assert.equal(sc.bookingOpensAt({ ...raw, type: 'CLASS' }), null);
    assert.equal(sc.bookingOpensAt({ ...raw, bookingPolicy: {} }), null);
    const course = { ...base, type: 'COURSE', bookingOpensAt: '2027-01-18T18:00:00.000Z' };
    assert.equal(sc.ctaStateOf(course, false, Date.parse('2027-01-10T00:00:00Z')), 'bookingNotOpenYet');
    assert.equal(sc.ctaStateOf(course, false, Date.parse('2027-01-20T00:00:00Z')), 'book');
    assert.equal(sc.ctaStateOf(course, true, Date.parse('2027-01-10T00:00:00Z')), 'viewCourse');
    assert.equal(sc.policyTextOf({ bookingPolicy: { customPolicyDescription: { enabled: true, description: ' Cancel 24h ahead. ' } } }), 'Cancel 24h ahead.');
    assert.equal(sc.policyTextOf({ bookingPolicy: { customPolicyDescription: { enabled: false, description: 'Hidden' } } }), '');
    assert.equal(sc.policyTextOf({ bookingPolicy: { customPolicyDescription: { description: 'Not enabled' } } }), ''); // enabled defaults to false
    const intake = (p) => sc.waiverOf({ bookingPolicy: { intakeFormPolicy: { enabled: true, formId: 'f1', timing: 'BEFORE_BOOKING', ...p } } });
    assert.deepEqual(intake({ completionRequirement: 'REQUIRED_BEFORE_BOOKING' }), { formId: 'f1', required: true });
    assert.deepEqual(intake({ completionRequirement: 'OPTIONAL' }), { formId: 'f1', required: false });
    assert.equal(intake({ completionRequirement: 'REQUIRED_BEFORE_BOOKING', timing: 'AFTER_BOOKING' }), null);
  });

  test(`${root}: the store picks a location, prices the slot by rule, and books nothing it can't`, async () => {
    const rule = { type: 'LOCATION', choices: [{ id: 'v-down', label: 'Downtown', price: '$90', priceAmount: 90, currency: 'USD', locationId: 'loc-down', dateTime: null }, { id: 'v-harbor', label: 'Harbor', price: '$110', priceAmount: 110, currency: 'USD', locationId: 'loc-harbor', dateTime: null }] };
    const spa = { ...VARIED, locations: [DOWNTOWN, HARBOR], onlineBookingEnabled: true };
    const store = (await loadStore(root, async () => ({ option: null, rule }))).createBookingFlowStore(spa);
    store.start();
    await settle();
    assert.deepEqual([store.getState().locations.length, store.getState().locationId, store.getState().price, store.getState().priceFrom], [2, undefined, '$40', true]);
    store.setLocationId('loc-harbor');
    await settle();
    assert.deepEqual([store.getState().locationId, store.getState().price, store.getState().priceFrom], ['loc-harbor', '$110', false]);
    store.setLocationId('elsewhere'); // not one of the service's locations
    assert.equal(store.getState().locationId, 'loc-harbor');

    const off = (await loadStore(root, async () => ({ option: null, rule: null }))).createBookingFlowStore({ ...VARIED, onlineBookingEnabled: false });
    off.start();
    await settle();
    off.setSelectedSlot(off.getState().days[0].slots[0]);
    assert.deepEqual([off.getState().ctaState, off.getState().canBook], ['notBookableOnline', false]);
    await assert.rejects(off.book(), /can't be booked online/);
    off.setSelectedSlot(null); // the reason comes before "Pick a time first."
    await assert.rejects(off.book(), /can't be booked online/);
  });

  test(`${root}: a class's sessions follow the location; a price by time is not shown in the visitor's zone`, async () => {
    const sessionCalls = [];
    const fetchSessions = async (scheduleId, options) => { sessionCalls.push(options); return { sessions: [], nextCursor: null }; };
    const yoga = { ...VARIED, type: 'CLASS', locations: [DOWNTOWN, HARBOR], onlineBookingEnabled: true };
    const cls = (await loadStore(root, async () => ({ option: null, rule: null }), { fetchSessions })).createBookingFlowStore(yoga);
    cls.start();
    await settle();
    cls.setLocationId('loc-down');
    assert.equal(cls.getState().sessions, null); // the list starts over
    await settle();
    assert.deepEqual(sessionCalls.map((o) => o.locationId), [undefined, 'loc-down']);
    assert.deepEqual(cls.getState().sessions, []);

    const rule = { type: 'DATE_TIME', choices: [{ id: 'v-mon', label: 'Mondays', price: '$120', priceAmount: 120, currency: 'USD', locationId: null, dateTime: { hoursAndDaysRule: { days: ['MONDAY'] } } }] };
    const zones = { fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: true }), ...MEMBER_CALLS, resolveDisplayTimeZone: (s) => (s.displayTimeZone === 'CUSTOMER' ? 'Asia/Tokyo' : undefined) };
    const court = (await loadStore(root, async () => ({ option: null, rule }), zones)).createBookingFlowStore({ ...VARIED, onlineBookingEnabled: true });
    court.start();
    await settle();
    court.setSelectedSlot(court.getState().days[0].slots[0]); // a Monday, in the business zone
    assert.deepEqual([court.getState().price, court.getState().priceFrom], ['$120', false]);
    court.setDisplayTimeZone('CUSTOMER');
    await settle();
    court.setSelectedSlot(court.getState().days[0].slots[0]);
    assert.deepEqual([court.getState().price, court.getState().priceFrom], ['$40', true]);
  });

  test(`${root}: a new week keeps the sessions loading; a new location drops the old location's late page`, async () => {
    // Each fetchSessions call waits until the test resolves it, by its location.
    const pending = [];
    const fetchSessions = (scheduleId, options) => new Promise((resolve) => pending.push({ options, resolve }));
    const answer = (locationId, ids) => {
      const i = pending.findIndex((p) => p.options.locationId === locationId);
      pending.splice(i, 1)[0].resolve({ sessions: ids.map((id) => ({ id })), nextCursor: null });
    };
    const cls = (await loadStore(root, async () => ({ option: null, rule: null }), { fetchSessions })).createBookingFlowStore({ ...VARIED, type: 'CLASS', locations: [DOWNTOWN, HARBOR], onlineBookingEnabled: true });
    cls.start();
    await settle();
    answer(undefined, ['s-any']);
    cls.setLocationId('loc-down');
    cls.nextWeek(); // pages the times while the Downtown sessions load
    answer('loc-down', ['s-down']);
    await settle();
    assert.deepEqual(cls.getState().sessions.map((s) => s.id), ['s-down']);

    // A course loads no slots, so only the session generation tells the pages apart.
    const course = (await loadStore(root, async () => ({ option: null, rule: null }), { fetchSessions })).createBookingFlowStore({ ...VARIED, type: 'COURSE', locations: [DOWNTOWN, HARBOR], onlineBookingEnabled: true });
    course.start();
    await settle();
    course.setLocationId('loc-harbor'); // the first page (every location) is still out
    answer('loc-harbor', ['s-harbor']);
    answer(undefined, ['s-any']);
    await settle();
    assert.deepEqual(course.getState().sessions.map((s) => s.id), ['s-harbor']);
  });

  test(`${root}: a session page from before the startup zone, or from before a stop, is dropped`, async () => {
    const pending = [];
    const fetchSessions = (scheduleId, options) => new Promise((resolve) => pending.push({ options, resolve }));
    const answer = (match, ids, nextCursor = null) => {
      const i = pending.findIndex((p) => match(p.options));
      pending.splice(i, 1)[0].resolve({ sessions: ids.map((id) => ({ id })), nextCursor });
    };
    let settingsArrive;
    const zones = {
      fetchSessions,
      fetchBookingsSettings: () => new Promise((resolve) => { settingsArrive = resolve; }),
      ...MEMBER_CALLS, resolveDisplayTimeZone: (s) => (s.displayTimeZone === 'CUSTOMER' ? 'Asia/Tokyo' : undefined),
    };
    const yoga = { ...VARIED, type: 'CLASS', locations: [DOWNTOWN, HARBOR], onlineBookingEnabled: true };
    const cls = (await loadStore(root, async () => ({ option: null, rule: null }), zones)).createBookingFlowStore(yoga);
    cls.start();
    cls.setLocationId('loc-down'); // the settings are still out: this page is in the business zone
    settingsArrive({ displayTimeZone: 'CUSTOMER', customerCanChange: false });
    await settle();
    answer((o) => o.timeZone === 'Asia/Tokyo', ['s-tokyo']);
    answer((o) => o.timeZone === undefined, ['s-business']);
    await settle();
    assert.deepEqual(cls.getState().sessions.map((s) => s.id), ['s-tokyo']);

    // StrictMode: stop and start while a "load more" page is out; that page isn't appended.
    const course = (await loadStore(root, async () => ({ option: null, rule: null }), { fetchSessions })).createBookingFlowStore({ ...VARIED, type: 'COURSE', onlineBookingEnabled: true });
    course.start();
    await settle();
    answer((o) => !o.cursor, ['s-1'], 'c-2');
    await settle();
    const more = course.loadMoreSessions();
    course.stop();
    course.start();
    await settle();
    answer((o) => o.cursor === 'c-2', ['s-2']);
    answer((o) => !o.cursor, ['s-1']);
    await more;
    await settle();
    assert.deepEqual(course.getState().sessions.map((s) => s.id), ['s-1']);
  });
}
