// The price option, the add-ons, the payment option and monthly pricing: the rules in booking-core
// and services-core, on the source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/booking-options.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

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
const loadStore = async (root, fetchPriceOption) => {
  const { SourceTextModule, SyntheticModule } = await import('node:vm');
  const stub = (exports) => new SyntheticModule(Object.keys(exports), function () { for (const [k, v] of Object.entries(exports)) this.setExport(k, v); });
  const real = async (file) => { const m = await load(`${root}/${file}`); return stub({ ...m }); };
  const booking = stub({
    bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }), fetchAddOnGroups: async () => [], fetchBookingForm: async () => [{ target: 'email', label: 'Email', type: 'EMAIL', required: false }],
    fetchBusinessCountry: async () => null,
    fetchBookingsSettings: async () => ({ displayTimeZone: 'BUSINESS', customerCanChange: false }), fetchCourseAvailability: async () => null, fetchNextAvailableSlots: async () => ({ slots: [], timeZone: null }),
    fetchOfferedDays: async () => ({}), fetchPriceOption, fetchSessions: async () => ({ sessions: [], nextCursor: null }),
    fetchSlots: async () => ({ slots: [{ key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T10:45:00', dayKey: '2027-01-04', label: '10:00', bookable: true, remainingCapacity: 1, staff: [], location: null }], timeZone: 'UTC' }),
    resolveDisplayTimeZone: () => undefined,
  });
  const mocks = { './booking': booking, './services-core': await real('services-core.ts'), './booking-address-core': stub({ addressComplete: () => true, addressPartsForCountry: () => [], formSubmissionOf: (f, v) => v }), './booking-core': await real('booking-core.ts'), '../phone-core': stub({ ...(await phoneCore(root)) }) };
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
    const ok = (await loadStore(root, async () => option)).createBookingFlowStore(VARIED);
    ok.start();
    await settle();
    ok.setSelectedSlot(ok.getState().days[0].slots[0]);
    assert.equal(ok.getState().canBook, false);
    ok.setPriceChoice('c-long');
    assert.deepEqual([ok.getState().canBook, ok.getState().price, ok.getState().priceFrom], [true, '$70', false]);

    // An option with no usable choice keeps the service unbookable (no default-price booking).
    const none = (await loadStore(root, async () => ({ ...option, choices: [] }))).createBookingFlowStore(VARIED);
    none.start();
    await settle();
    none.setSelectedSlot(none.getState().days[0].slots[0]);
    assert.equal(none.getState().canBook, false);
    await assert.rejects(none.book(), /Choose an option/);
  });
}
