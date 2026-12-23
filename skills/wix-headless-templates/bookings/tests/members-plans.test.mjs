// Members and pricing plans, the already-booked notice, and reschedule: booking-member-core (the member,
// the owned plans and their rows, the plans to buy and the "Buy plan & book" route, the cart lines a plan
// pays, an existing booking of the same session, the booking to reschedule and the slot it moves to),
// booking-core's MEMBERSHIP booking and cart lines, both transports over stubs (pay with a plan, buy plan &
// book in one cart, the plan's own checkout, the reschedule), and the flow store over a stubbed transport.
// On the source and on the composed project. No requests, no dependencies.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/members-plans.test.mjs   (Node >=22.13)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { SourceTextModule, SyntheticModule } from 'node:vm';
import test from 'node:test';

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
const PLANS_APP = '1522827f-c56c-a5c9-2ac9-00f9e6ae12d3';
const STAFF_TYPE = '1cd44cf8-756f-41c3-bd90-3e2ffcaf1155';

// An owned plan (OwnedPlan) and a plan to buy (PlanToBuy).
const owned = (over = {}) => ({ id: 'pool-1', appId: PLANS_APP, name: 'Gold', creditsLeft: 7, creditsTotal: 10, creditCost: null, sessionBased: true, expiresAt: '2027-03-01T00:00:00.000Z', ...over });
const toBuy = (over = {}) => ({ planId: 'plan-1', pricingVariantId: 'var-1', name: '10-class pass', description: 'Any class', price: '$120', benefitId: 'ben-1', included: { total: 10, sessionBased: true, creditCost: null }, needsDetails: false, ...over });

const withWindow = async (fn) => {
  const before = globalThis.window;
  globalThis.window = { location: { href: 'https://site.test/services/yoga?date=2027-01-04&time=10:00', origin: 'https://site.test' } };
  try {
    return await fn(globalThis.window);
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
};

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: the member, and the plans they own that cover the service`, async () => {
    const core = await loadWith(`${root}/booking-member-core.ts`);
    assert.deepEqual(core.toBookingMember({ member: { id: 'm-1', contactId: 'c-1' } }), { memberId: 'm-1', contactId: 'c-1' });
    assert.deepEqual(core.toBookingMember({ member: { _id: 'm-1', contactId: 'c-1' } }), { memberId: 'm-1', contactId: 'c-1' });
    assert.equal(core.toBookingMember({ member: { id: 'm-1' } }), null);
    assert.equal(core.toBookingMember(null), null);

    // List Existing Memberships: one line for the service; a slot's start and the count narrow it.
    assert.deepEqual(core.existingMembershipsRequest('svc'), {
      lineItems: [{ id: '0', rootCatalogItemId: 'svc', catalogReference: { catalogItemId: 'svc', appId: BOOKINGS_APP }, serviceProperties: { numberOfParticipants: 1 } }],
    });
    assert.deepEqual(core.existingMembershipsRequest('svc', { start: '2027-01-04T10:00:00Z', participants: 2 }).lineItems[0].serviceProperties, { numberOfParticipants: 2, scheduledDate: '2027-01-04T10:00:00.000Z' });

    // The membership's own (opaque) id is what the cart line pays with.
    const plans = core.toOwnedPlans({
      memberships: [
        { membership: { id: 'E7gold', appId: PLANS_APP, name: { original: 'Gold' }, credits: { total: 10, remaining: 7, redemptionCost: 1, balanceType: 'PUNCH_CARD' }, expirationDate: '2027-03-01T00:00:00Z' }, coveredLineItems: [{ lineItemId: '0', redemptionCost: 1 }] },
        { membership: { id: 'E7gold', appId: PLANS_APP, name: { original: 'Gold again' } } }, // one row per membership
        { membership: { id: 'E7unl', appId: PLANS_APP, name: { original: 'Unlimited' } }, coveredLineItems: [{ lineItemId: '0' }] },
        { membership: { id: 'E7cred', appId: PLANS_APP, name: { original: 'Credits' }, credits: { total: 20, remaining: 3, balanceType: 'CREDITS' } }, coveredLineItems: [{ lineItemId: '0', redemptionCost: 2 }] },
        { membership: { id: 'E7noapp', name: { original: 'No app' } } }, // can't pay without its app
      ],
    });
    assert.deepEqual(plans, [
      { id: 'E7gold', appId: PLANS_APP, name: 'Gold', creditsLeft: 7, creditsTotal: 10, creditCost: 1, sessionBased: true, expiresAt: '2027-03-01T00:00:00.000Z' },
      { id: 'E7unl', appId: PLANS_APP, name: 'Unlimited', creditsLeft: null, creditsTotal: null, creditCost: null, sessionBased: false, expiresAt: null },
      { id: 'E7cred', appId: PLANS_APP, name: 'Credits', creditsLeft: 3, creditsTotal: 20, creditCost: 2, sessionBased: false, expiresAt: null },
    ]);
    assert.deepEqual(core.toOwnedPlans(null), []);
  });

  test(`${root}: owned plan rows — sorted, disabled with Wix's reasons, and a usable one hides the plans to buy`, async () => {
    const core = await loadWith(`${root}/booking-member-core.ts`);
    // An unlimited plan covers one participant; a limited one needs participants × its cost (at least 1).
    assert.equal(core.planDisabledReason(owned({ creditsLeft: null }), 1), '');
    assert.match(core.planDisabledReason(owned({ creditsLeft: null }), 2), /can only be used for one participant per booking/);
    assert.equal(core.planDisabledReason(owned({ creditsLeft: 2 }), 2), '');
    assert.match(core.planDisabledReason(owned({ creditsLeft: 1 }), 2), /does not have enough sessions left/);
    assert.match(core.planDisabledReason(owned({ creditsLeft: 3, creditCost: 2, sessionBased: false }), 2), /does not have enough credits left/);
    assert.equal(core.planDisabledReason(owned({ creditsLeft: 4, creditCost: 2, sessionBased: false }), 2), '');

    // Unlimited first, then the soonest to end; never-ending sorts earliest.
    const sorted = core.sortOwnedPlans([
      owned({ id: 'late', expiresAt: '2027-06-01T00:00:00Z' }),
      owned({ id: 'soon', expiresAt: '2027-02-01T00:00:00Z' }),
      owned({ id: 'unlimited', creditsLeft: null, expiresAt: '2027-12-01T00:00:00Z' }),
      owned({ id: 'never', expiresAt: null }),
    ]);
    assert.deepEqual(sorted.map((p) => p.id), ['unlimited', 'never', 'soon', 'late']);

    assert.match(core.ownedPlanDetail(owned()), /^7\/10 sessions left - Exp\. /);
    assert.equal(core.ownedPlanDetail(owned({ creditsLeft: 1, creditsTotal: 5, sessionBased: false, expiresAt: null })), 'One credit left');
    assert.equal(core.ownedPlanDetail(owned({ creditsLeft: null, creditsTotal: null, expiresAt: null })), '');
    assert.equal(core.planToBuyDetail(toBuy()), '10 sessions included, Any class');
    assert.equal(core.planToBuyDetail(toBuy({ description: '', included: { total: 20, sessionBased: false, creditCost: 2 } })), '20 credits included, 2 credits per session');

    const usable = core.planPaymentRows([owned()], [toBuy()], 1);
    assert.deepEqual(usable.map((r) => [r.id, r.kind, r.disabled]), [['plan:pool-1', 'owned', false]]);
    // None usable: the owned rows stay, disabled, and the plans to buy follow.
    const spent = core.planPaymentRows([owned({ creditsLeft: 0 })], [toBuy()], 1);
    assert.deepEqual(spent.map((r) => [r.id, r.kind, r.disabled]), [['plan:pool-1', 'owned', true], ['buy:plan-1', 'buy', false]]);
    assert.match(spent[0].disabledReason, /Gold/);
    assert.deepEqual([spent[1].label, spent[1].cost, spent[1].planToBuy.benefitId], ['10-class pass', '$120', 'ben-1']);
    assert.equal(core.planPaymentRows([owned({ creditsLeft: 5, creditCost: 2, sessionBased: false })], [], 1)[0].cost, '2 credits');

    // Only the plans still running when the booking starts; a plan that never ends, or an unknown start, keeps them all.
    const start = Date.parse('2027-02-15T10:00:00Z');
    const plansByEnd = [owned({ id: 'ended', expiresAt: '2027-01-31T00:00:00Z' }), owned({ id: 'running', expiresAt: '2027-03-01T00:00:00Z' }), owned({ id: 'never', expiresAt: null })];
    assert.deepEqual(core.plansCoveringStart(plansByEnd, start).map((p) => p.id), ['running', 'never']);
    assert.deepEqual(core.plansCoveringStart(plansByEnd, null).map((p) => p.id), ['ended', 'running', 'never']);
    // The participants a plan pays for: its credits over the cost of one booking (at least 1 each); one for an unlimited plan.
    assert.equal(core.planParticipantsCap(owned({ creditsLeft: 2 })), 2);
    assert.equal(core.planParticipantsCap(owned({ creditsLeft: 5, creditCost: 2, sessionBased: false })), 2);
    assert.equal(core.planParticipantsCap(owned({ creditsLeft: null })), 1);
  });

  test(`${root}: the plans to buy, and how "Buy plan & book" goes`, async () => {
    const core = await loadWith(`${root}/booking-member-core.ts`);
    assert.deepEqual(core.plansToBuyRequest('svc', { targetDate: '2027-01-04T10:00:00.000Z', participants: 2 }), {
      itemIdentifier: { externalId: 'svc', providerAppId: BOOKINGS_APP }, count: 2, targetDate: '2027-01-04T10:00:00.000Z',
    });
    assert.deepEqual(core.plansToBuyRequest('svc'), { itemIdentifier: { externalId: 'svc', providerAppId: BOOKINGS_APP }, count: 1 });
    const plans = core.toPlansToBuy({
      planBenefits: [
        { planInfo: { plan: { id: 'plan-1', name: 'Pass', description: 'Any class', currency: 'USD', pricingVariants: [{ id: 'var-1', pricingStrategies: [{ flatRate: { amount: '120' } }], billingTerms: { startType: 'ON_PURCHASE' } }] } },
          benefitInfo: { benefitKey: 'ben-1', price: '1', creditConfiguration: { amount: '10', unitType: 'PUNCH_CARD' } } },
        { planInfo: { plan: { id: 'plan-1', name: 'Pass' } }, benefitInfo: { benefitKey: 'ben-2' } }, // once per plan
        { planInfo: { plan: { id: 'plan-2', name: 'Monthly', currency: 'USD', pricingVariants: [{ id: 'var-2', pricingStrategies: [{ flatRate: { amount: '0' } }], billingTerms: { startType: 'CUSTOM' } }] } }, benefitInfo: { benefitKey: 'ben-3' } },
        { planInfo: { plan: { id: 'plan-3', name: 'Form plan', formId: 'f-1', pricingVariants: [] } }, benefitInfo: { benefitKey: 'ben-4' } },
      ],
    }, new Map([['plan-1', 'E7ben-1'], ['plan-2', 'E7ben-3']]));
    // The benefit id is eCommerce's (List Purchasable Plans), never the Pricing Plans benefit key; none: "".
    assert.deepEqual(plans.map((p) => [p.planId, p.pricingVariantId, p.benefitId, p.needsDetails]), [['plan-1', 'var-1', 'E7ben-1', false], ['plan-2', 'var-2', 'E7ben-3', true], ['plan-3', null, '', true]]);
    assert.deepEqual(core.purchasablePlansRequest('svc'), core.existingMembershipsRequest('svc'));
    const ids = core.toPurchasableBenefits({
      purchasablePlans: [
        { catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' }, benefits: [{ benefitId: 'E7other' }, { benefitId: 'E7ben-1' }] },
        { catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-2' }, benefits: [{ benefitId: 'E7ben-3' }] },
        { catalogReference: { appId: 'another-app', catalogItemId: 'x' }, benefits: [{ benefitId: 'E7x' }] },
      ],
      coverages: [{ benefitId: 'E7ben-1', lineItemId: '0' }],
    });
    assert.deepEqual([...ids], [['plan-1', 'E7ben-1'], ['plan-2', 'E7ben-3']]);
    assert.equal(core.toPurchasableBenefits(null).size, 0);
    assert.equal(plans[0].price.replace(/\s/g, ''), '$120');
    assert.deepEqual(plans[0].included, { total: 10, sessionBased: true, creditCost: null });
    assert.deepEqual([plans[1].price, plans[1].included], ['Free', null]);

    // One checkout with the plan and the booking — unless a card must be kept, several people come, or the plan asks for details.
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false }, { needsDetails: false }, 1), 'inline');
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: true }, { needsDetails: false }, 1), 'link');
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false }, { needsDetails: false }, 2), 'link');
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false }, { needsDetails: true }, 1), 'link');
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false, saveCreditCardEnabled: true }, { needsDetails: false }, 1), 'link');
    // No eCommerce benefit id: the cart line couldn't name what pays it, so the plan's own checkout sells it.
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false }, { needsDetails: false, benefitId: '' }, 1), 'link');
    assert.equal(core.buyPlanRoute({ cancellationFeeEnabled: false }, { needsDetails: false, benefitId: 'E7ben-1' }, 1), 'inline');

    assert.deepEqual(core.planCatalogItem(toBuy()), { quantity: 1, catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1', options: { type: 'PLAN', planOptions: { pricingVariantId: 'var-1' } } } });
    assert.deepEqual(core.planCatalogItem(toBuy({ pricingVariantId: null })), { quantity: 1, catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } });
    const cart = { cart: { id: 'cart-1', lineItems: [{ id: 'line-plan', source: { catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } } }] } };
    assert.equal(core.planLineIdOf(cart, 'plan-1'), 'line-plan');
    assert.equal(core.planLineIdOf({ _id: 'cart-1', lineItems: [{ _id: 'line-sdk', catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } }] }, 'plan-1'), 'line-sdk');
    assert.equal(core.planLineIdOf(cart, 'plan-9'), '');
    assert.deepEqual(core.futureMembershipLinesRequest(['b-1'], 'line-plan', 'ben-1'), {
      catalogItems: [{ quantity: 1, catalogReference: { catalogItemId: 'b-1', appId: BOOKINGS_APP }, membershipPayment: { futureMembership: { lineItemId: 'line-plan', benefitId: 'ben-1' } } }],
    });
    assert.deepEqual(core.existingMembershipPayment(owned()), { existingMembership: { appId: PLANS_APP, membershipId: 'pool-1' } });
    assert.deepEqual(core.planCheckoutRedirectRequest('plan-1', 'https://site.test/services/yoga?date=2027-01-04'), { paidPlansCheckout: { planId: 'plan-1' }, callbacks: { postFlowUrl: 'https://site.test/services/yoga?date=2027-01-04' } });
  });

  test(`${root}: a plan pays — the MEMBERSHIP booking, the cart lines, and a calculation Wix refuses goes to checkout`, async () => {
    const core = await loadWith(`${root}/booking-core.ts`);
    const cartCore = await loadWith(`${root}/booking-cart-core.ts`);
    const service = { id: 'svc', type: 'CLASS', paymentOption: 'ONLINE', paymentOptions: ['ONLINE'], scheduleId: 'sch', deposit: { amount: '$10', fullUpfrontAllowed: false } };
    const slot = { startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', scheduleId: null, eventId: 'ev-1', location: null, staff: [] };
    const groups = [{ id: 'g', addOns: [{ id: 'towel' }] }];
    const req = core.bookingRequest(service, slot, { timeZone: 'UTC', membership: { id: 'pool-1', appId: PLANS_APP }, addOnGroups: groups, addOns: { towel: 1 } });
    // MEMBERSHIP, no deposit, the add-ons still booked.
    assert.equal(req.selectedPaymentOption, 'MEMBERSHIP');
    assert.equal('depositSelected' in req, false);
    assert.equal(req.bookedAddOns.length, 1);
    assert.equal(core.bookingRequest(service, slot, { timeZone: 'UTC', planToBuy: { planId: 'plan-1', pricingVariantId: null, benefitId: 'ben-1' } }).selectedPaymentOption, 'MEMBERSHIP');
    assert.equal(core.bookingRequest(service, slot, { timeZone: 'UTC' }).selectedPaymentOption, 'ONLINE');

    const membership = { id: 'pool-1', appId: PLANS_APP };
    assert.deepEqual(core.bookingCartRequest(['b-1'], null, null, membership).catalogItems, [
      { quantity: 1, catalogReference: { catalogItemId: 'b-1', appId: BOOKINGS_APP }, membershipPayment: { existingMembership: { appId: PLANS_APP, membershipId: 'pool-1' } } },
    ]);
    assert.equal('membershipPayment' in core.bookingCartRequest(['b-1']).catalogItems[0], false);
    assert.deepEqual(cartCore.addToCurrentCartRequest(['b-1'], membership).catalogItems[0].membershipPayment, { existingMembership: { appId: PLANS_APP, membershipId: 'pool-1' } });

    // Paid in full by the plan: nothing due, the order is placed; a violation Wix reports: the checkout page shows it.
    const paid = { cart: { lineItems: [{ paymentConfig: { paymentOption: 'MEMBERSHIP' } }] }, summary: { priceSummary: { total: { amount: '0' } } } };
    assert.equal(core.checkoutRequired({ cancellationFeeEnabled: false }, paid), false);
    assert.equal(core.checkoutRequired({ cancellationFeeEnabled: false }, { ...paid, summary: { ...paid.summary, violations: [{ severity: 'ERROR', target: { other: { name: 'MEMBERSHIP' } } }] } }), true);
    assert.equal(core.checkoutRequired({ cancellationFeeEnabled: false }, { ...paid, summary: { ...paid.summary, violations: [{ severity: 'WARNING' }] } }), false);
  });

  test(`${root}: already booked — the query for a class session or a course, and what a member and a visitor see`, async () => {
    const core = await loadWith(`${root}/booking-member-core.ts`);
    const now = new Date('2027-01-01T00:00:00Z');
    assert.deepEqual(core.existingBookingQuery({ serviceType: 'CLASS', serviceId: 'svc', eventId: 'ev-1', contactId: 'c-1' }, now), {
      query: { filter: { 'bookedEntity.item.slot.eventId': 'ev-1', 'contactDetails.contactId': 'c-1', status: 'CONFIRMED', startDate: { $gte: '2027-01-01T00:00:00.000Z' } }, cursorPaging: { limit: 1 } },
    });
    assert.deepEqual(core.existingBookingQuery({ serviceType: 'COURSE', serviceId: 'svc', eventId: null, contactId: null }, now).query.filter, {
      'bookedEntity.item.schedule.serviceId': 'svc', status: 'CONFIRMED', startDate: { $gte: '2027-01-01T00:00:00.000Z' },
    });
    assert.equal(core.existingBookingQuery({ serviceType: 'APPOINTMENT', serviceId: 'svc', eventId: null, contactId: 'c-1' }, now), null);
    assert.equal(core.existingBookingQuery({ serviceType: 'CLASS', serviceId: 'svc', eventId: null, contactId: 'c-1' }, now), null);

    assert.deepEqual(core.toExistingBooking({ extendedBookings: [{ booking: { id: 'b-1', bookedEntity: { slot: { startDate: '2027-01-04T10:00:00Z' } } } }] }), { bookingId: 'b-1', startDate: '2027-01-04T10:00:00Z' });
    assert.deepEqual(core.toExistingBooking({ extendedBookings: [{ booking: { _id: 'b-2', bookedEntity: { schedule: { firstSessionStart: '2027-02-01T09:00:00' } } } }] }), { bookingId: 'b-2', startDate: '2027-02-01T09:00:00' });
    assert.equal(core.toExistingBooking({ extendedBookings: [] }), null);

    assert.equal(core.existingBookingTime('2027-01-04T10:00:00Z', 'UTC', 'en-US'), '10:00 am');
    assert.equal(core.existingBookingTime('2027-02-01T09:30:00', null, 'en-US'), '9:30 am');
    assert.equal(core.existingBookingTime(null), '');

    const found = { bookingId: 'b-1', startDate: '2027-01-04T10:00:00Z' };
    const member = core.alreadyBookedOf(found, { serviceName: 'Yoga', member: true, timeZone: 'UTC' });
    assert.equal(member.confirm, true);
    assert.equal(member.title, 'Book this again?');
    assert.match(member.message, /^You’re already booked for Yoga at \d{1,2}:00 [ap]m\.$/);
    const visitor = core.alreadyBookedOf(found, { serviceName: 'Yoga', member: false, timeZone: 'UTC' });
    assert.equal(visitor.confirm, false);
    assert.match(visitor.message, /^Yoga at \d{1,2}:00 [ap]m was already booked on this browser\.$/);
  });

  test(`${root}: reschedule — the booking, whether it can move here, and the slot it moves to`, async () => {
    const core = await loadWith(`${root}/booking-member-core.ts`);
    assert.deepEqual(core.rescheduleBookingQuery('b-1'), { query: { filter: { id: { $eq: 'b-1' } }, cursorPaging: { limit: 1 } }, withBookingAllowedActions: true });
    const appt = core.toRescheduledBooking({ extendedBookings: [{ booking: {
      id: 'b-1', revision: '3', startDate: '2027-01-04T10:00:00Z', endDate: '2027-01-04T11:00:00Z', totalParticipants: 1, bookedAddOns: [{ id: 'towel' }],
      bookedEntity: { tags: ['INDIVIDUAL'], slot: { serviceId: 'svc', location: { locationType: 'CUSTOM', formattedAddress: '1 Main St' } } },
    } }] });
    assert.deepEqual(appt, { bookingId: 'b-1', revision: '3', serviceId: 'svc', kind: 'appointment', startDate: '2027-01-04T10:00:00Z', durationMinutes: 60, participants: 1, addOnIds: ['towel'], locationId: null, customAddress: '1 Main St', validUntil: null, allowed: null });
    // The plan that paid for it, in its own read with the transactions: when it ends.
    assert.deepEqual(core.reschedulePlanQuery('b-1'), { query: { filter: { id: { $eq: 'b-1' } }, cursorPaging: { limit: 1 } }, withEcomTransactions: true });
    const paid = { extendedBookings: [{ booking: { id: 'b-1' }, transactions: { chargedMembershipPaymentDetails: { name: { original: 'Gold' }, expirationDate: '2027-01-31T21:59:00Z' } } }] };
    assert.equal(core.reschedulePlanExpiry(paid), '2027-01-31T21:59:00.000Z');
    assert.equal(core.reschedulePlanExpiry({ extendedBookings: [{ transactions: { chargedMembershipPaymentDetails: { expirationDate: null } } }] }), null);
    assert.equal(core.reschedulePlanExpiry({ extendedBookings: [{ booking: {} }] }), null);
    const cls = core.toRescheduledBooking({ extendedBookings: [{ booking: { _id: 'b-2', revision: 1, participantsChoices: { serviceChoices: [{ numberOfParticipants: 2 }, {}] }, bookedEntity: { tags: ['GROUP'], slot: { serviceId: 'svc', location: { _id: 'loc-a', locationType: 'OWNER_BUSINESS' } } } } }] });
    assert.deepEqual([cls.kind, cls.participants, cls.locationId, cls.customAddress, cls.revision, cls.durationMinutes], ['class', 3, 'loc-a', null, '1', null]);
    assert.equal(core.toRescheduledBooking({ extendedBookings: [] }), null);

    assert.equal(core.rescheduleStatusOf(appt, { id: 'svc' }), 'ready');
    assert.equal(core.rescheduleStatusOf(appt, { id: 'other' }), 'wrongService');
    assert.equal(core.rescheduleStatusOf({ ...appt, kind: 'other' }, { id: 'svc' }), 'notReschedulable');
    assert.equal(core.rescheduleStatusOf(null, { id: 'svc' }), 'notFound');
    // Wix says no (a price by group size, say): refused before a time is picked, with the same sentence.
    const refused = core.toRescheduledBooking({ extendedBookings: [{ booking: { id: 'b-3', bookedEntity: { tags: ['INDIVIDUAL'], slot: { serviceId: 'svc' } } }, allowedActions: { cancel: false, reschedule: false } }] });
    assert.equal(refused.allowed, false);
    assert.equal(core.rescheduleStatusOf(refused, { id: 'svc' }), 'notReschedulable');
    assert.equal(core.rescheduleStatusOf({ ...refused, allowed: true }, { id: 'svc' }), 'ready');
    assert.equal(core.RESCHEDULE_MESSAGES.loginRequired, 'Log in to reschedule your booking.');
    assert.equal(core.RESCHEDULE_MESSAGES.notReschedulable, "This booking can't be rescheduled online. Please contact us.");
    assert.equal(core.RESCHEDULE_MESSAGES.done, 'Your booking has been rescheduled');

    // A class session needs seats for everyone in the booking.
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: 2 }, cls), false);
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: 3 }, cls), true);
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: 0 }, appt), true);
    assert.equal(core.slotFitsReschedule({ bookable: false, remainingCapacity: null }, appt), false);
    // A plan-paid booking never moves past the plan's end; an unknown start is allowed.
    const planPaid = { ...appt, validUntil: '2027-01-31T21:59:00.000Z' };
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: null }, planPaid, Date.parse('2027-01-31T10:00:00Z')), true);
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: null }, planPaid, Date.parse('2027-02-01T10:00:00Z')), false);
    assert.equal(core.slotFitsReschedule({ bookable: true, remainingCapacity: null }, planPaid, null), true);

    const slot = { startLocal: '2027-01-05T10:00:00', endLocal: '2027-01-05T11:00:00', scheduleId: 'sch-slot', eventId: 'ev-9', location: { id: null, name: '', type: 'CUSTOMER' }, staff: [{ id: 'res-2', name: 'Noa' }] };
    assert.deepEqual(core.rescheduleSlotOf(slot, cls, { serviceId: 'svc' }), { eventId: 'ev-9' });
    // An appointment: the slot's times, the customer's own address carried over, the first staff member when none was named.
    assert.deepEqual(core.rescheduleSlotOf(slot, appt, { serviceId: 'svc', timeZone: 'UTC' }), {
      serviceId: 'svc', scheduleId: 'sch-slot', startDate: '2027-01-05T10:00:00', endDate: '2027-01-05T11:00:00', timezone: 'UTC',
      location: { locationType: 'CUSTOM', formattedAddress: '1 Main St' }, resource: { id: 'res-2' },
    });
    const business = { ...slot, location: { id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, staff: [] };
    assert.deepEqual(core.rescheduleSlotOf(business, appt, { serviceId: 'svc', staffId: 'res-1', idKey: '_id' }).location, { _id: 'loc-a', locationType: 'OWNER_BUSINESS' });
    assert.deepEqual(core.rescheduleSlotOf(business, appt, { serviceId: 'svc', staffId: 'res-1', idKey: '_id' }).resource, { _id: 'res-1' });
    assert.deepEqual(core.rescheduleSlotOf(business, appt, { serviceId: 'svc' }).resourceSelections, [{ resourceTypeId: STAFF_TYPE, selectionMethod: 'ANY_RESOURCE' }]);
    assert.deepEqual(core.rescheduleRequest({ eventId: 'ev-9' }, '3'), { slot: { eventId: 'ev-9' }, revision: '3', participantNotification: { notifyParticipants: true } });
    assert.equal(core.rescheduleRequest({}, null).revision, '1');
    assert.deepEqual([404, 403, 401, 500, undefined].map((status) => core.rescheduleLoadFailure({ status })), ['notFound', 'accessDenied', 'accessDenied', 'failed', 'failed']);
  });
}

// ---- both transports ------------------------------------------------------------------------------------

const SERVICE = {
  id: 'svc', name: 'Yoga', type: 'APPOINTMENT', paymentOption: 'ONLINE', paymentOptions: ['ONLINE'], scheduleId: 'sch', deposit: null, cancellationFeeEnabled: false, rateType: 'FIXED',
  maxParticipantsPerBooking: null, staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }],
};
const SLOT = {
  key: 'k', startLocal: '2027-01-04T10:00:00', endLocal: '2027-01-04T11:00:00', dayKey: '2027-01-04', label: '10:00 AM', bookable: true, totalCapacity: null, remainingCapacity: null,
  waitlistCapacity: null, serviceId: 'svc', scheduleId: 'sch-slot', eventId: null, eventTitle: '', location: { id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, staff: [{ id: 'res-1', name: 'Dana' }],
};
const CREATED = { booking: { id: 'b-new', contactDetails: { firstName: 'Dana', email: 'dana@example.com' } } };
const PLAN_LINE = { id: 'line-plan', source: { catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } } };
const PAID_CALC = { cart: { lineItems: [{ paymentConfig: { paymentOption: 'MEMBERSHIP' } }] }, summary: { priceSummary: { total: { amount: '0' } } } };
const DUE_CALC = { cart: { lineItems: [{}] }, summary: { priceSummary: { total: { amount: '120' } } } };

const restClient = (state) => async (path, { body, method = 'POST', query } = {}) => {
  state.calls.push({ path, method, body, query });
  if (state.fail?.[path]) throw state.fail[path];
  if (path === '/members/v1/members/my') return { member: { id: 'm-1', contactId: 'c-1' } };
  if (path === '/ecom/memberships-spi-host/v1/list-existing-memberships') return { memberships: [{ membership: { id: 'E7pass', appId: PLANS_APP, name: { original: 'Unlimited' }, expirationDate: '2027-03-01T00:00:00Z' }, coveredLineItems: [{ lineItemId: '0' }] }] };
  if (path === '/pricing-plan-benefits/v3/plan-benefits/list-plans-by-item-identifier') return { planBenefits: [{ planInfo: { plan: { id: 'plan-1', name: 'Pass' } }, benefitInfo: { benefitKey: 'ben-1' } }] };
  if (path === '/ecom/memberships-spi-host/v1/list-purchasable-plans') return { purchasablePlans: [{ catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' }, benefits: [{ benefitId: 'E7ben-1' }] }], coverages: [{ benefitId: 'E7ben-1', lineItemId: '0' }] };
  if (path === '/_api/bookings-reader/v2/extended-bookings/query') return state.extended ?? { extendedBookings: [] };
  if (path === '/bookings/v2/bookings') return CREATED;
  if (path === '/ecom/v2/carts') return { cart: { id: 'cart-new', lineItems: body.catalogItems.some((i) => i.catalogReference.appId === PLANS_APP) ? [PLAN_LINE] : [] } };
  if (path.endsWith('/add-line-items')) return { cart: { id: 'cart-new' } };
  if (path.endsWith('/calculate')) return state.calc ?? PAID_CALC;
  if (path === '/headless/v1/redirect-session') return { redirectSession: { fullUrl: 'https://checkout.test' } };
  if (path.endsWith('/place-order')) return { orderId: 'o-1' };
  if (path.endsWith('/reschedule')) return { booking: { id: 'b-1' } };
  return {};
};

test('../rest/booking.ts: the member, their plans, the plans to buy, and an existing booking', async () => {
  const state = { calls: [] };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: restClient(state) }) });
  assert.deepEqual(await booking.fetchMember(), { memberId: 'm-1', contactId: 'c-1' });
  const plans = await booking.fetchOwnedPlans('svc');
  assert.deepEqual(plans.map((p) => [p.id, p.creditsLeft, p.expiresAt]), [['E7pass', null, '2027-03-01T00:00:00.000Z']]);
  assert.deepEqual(state.calls.find((c) => c.path === '/ecom/memberships-spi-host/v1/list-existing-memberships').body.lineItems[0].catalogReference, { catalogItemId: 'svc', appId: BOOKINGS_APP });
  assert.deepEqual((await booking.fetchPlansToBuy('svc', { targetDate: '2027-01-04T10:00:00Z', participants: 1 })).map((p) => [p.planId, p.benefitId]), [['plan-1', 'E7ben-1']]);
  const purchasableLine = state.calls.find((c) => c.path === '/ecom/memberships-spi-host/v1/list-purchasable-plans').body.lineItems[0];
  assert.deepEqual(purchasableLine.catalogReference, { catalogItemId: 'svc', appId: BOOKINGS_APP });
  assert.deepEqual(purchasableLine.serviceProperties, { numberOfParticipants: 1, scheduledDate: '2027-01-04T10:00:00.000Z' }); // the same day the plans were asked for
  assert.equal(await booking.fetchExistingBooking({ serviceType: 'APPOINTMENT', serviceId: 'svc', eventId: null, contactId: null }), null);
  state.extended = { extendedBookings: [{ booking: { id: 'b-1', bookedEntity: { slot: { startDate: '2027-01-04T10:00:00Z' } } } }] };
  assert.deepEqual(await booking.fetchExistingBooking({ serviceType: 'CLASS', serviceId: 'svc', eventId: 'ev-1', contactId: 'c-1' }), { bookingId: 'b-1', startDate: '2027-01-04T10:00:00Z' });

  // A visitor's token is refused: no member, no plans.
  const visitor = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: async (path) => { if (path === '/pricing-plan-benefits/v3/plan-benefits/list-plans-by-item-identifier') throw new Error('x'); throw Object.assign(new Error('forbidden'), { status: 403 }); } }) });
  assert.equal(await visitor.fetchMember(), null);
  assert.deepEqual(await visitor.fetchOwnedPlans('svc'), []);
  assert.deepEqual(await visitor.fetchPlansToBuy('svc'), []);
  assert.equal(await visitor.fetchExistingBooking({ serviceType: 'CLASS', serviceId: 'svc', eventId: 'ev-1', contactId: null }), null);
});

test('../rest/booking.ts: a visitor\'s tokens never ask Get My Member (no 403 in the console); member tokens do, after a login too', async () => {
  const state = { calls: [] };
  let tokens = null;
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => tokens, wixRequest: restClient(state) }) });
  assert.equal(await booking.fetchMember(), null); // no tokens yet
  tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 0, role: 'visitor' };
  assert.equal(await booking.fetchMember(), null);
  tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 0 }; // an older store without a role is a visitor's
  assert.equal(await booking.fetchMember(), null);
  assert.equal(state.calls.filter((c) => c.path === '/members/v1/members/my').length, 0);
  tokens = { ...tokens, role: 'member' }; // the members solution's login
  assert.deepEqual(await booking.fetchMember(), { memberId: 'm-1', contactId: 'c-1' });
  assert.equal(state.calls.filter((c) => c.path === '/members/v1/members/my').length, 1);
});

test('../rest/booking.ts: paid with an owned plan, buy plan & book in one cart, the plan\'s own checkout', async () => {
  const state = { calls: [] };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: restClient(state) }) });
  // An owned plan: the booking is MEMBERSHIP, its line carries the membership, nothing due → the order is placed.
  const result = await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', origin: 'https://site.test', membership: { id: 'pool-1', appId: PLANS_APP } });
  assert.equal(result.kind, 'confirmed');
  assert.equal(state.calls.find((c) => c.path === '/bookings/v2/bookings').body.booking.selectedPaymentOption, 'MEMBERSHIP');
  assert.deepEqual(state.calls.find((c) => c.path === '/ecom/v2/carts').body.catalogItems[0].membershipPayment, { existingMembership: { appId: PLANS_APP, membershipId: 'pool-1' } });

  // Buy plan & book: the plan's line with the cart, then the booking paid by the plan's future membership; then checkout.
  state.calls = [];
  state.calc = DUE_CALC;
  const bought = await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', origin: 'https://site.test', planToBuy: { planId: 'plan-1', pricingVariantId: null, benefitId: 'ben-1' } });
  assert.deepEqual(bought, { kind: 'redirect', url: 'https://checkout.test', checkoutId: 'cart-new' });
  assert.deepEqual(state.calls.map((c) => c.path), ['/bookings/v2/bookings', '/ecom/v2/carts', '/ecom/v2/carts/cart-new/add-line-items', '/ecom/v2/carts/cart-new/calculate', '/headless/v1/redirect-session']);
  assert.deepEqual(state.calls[1].body.catalogItems, [{ quantity: 1, catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } }]);
  assert.deepEqual(state.calls[2].body.catalogItems[0].membershipPayment, { futureMembership: { lineItemId: 'line-plan', benefitId: 'ben-1' } });

  // Add to cart with an owned plan: the line carries it.
  state.calls = [];
  await booking.addBookingToCart(SERVICE, { ...SLOT, location: null }, {}, { timeZone: 'UTC', membership: { id: 'pool-1', appId: PLANS_APP } });
  assert.deepEqual(state.calls.find((c) => c.path === '/ecom/v2/carts/current/add-line-items').body.catalogItems[0].membershipPayment, { existingMembership: { appId: PLANS_APP, membershipId: 'pool-1' } });

  state.calls = [];
  assert.equal(await booking.startPlanCheckout('plan-1', 'https://site.test/services/yoga?date=2027-01-04'), 'https://checkout.test');
  assert.deepEqual(state.calls[0].body, { paidPlansCheckout: { planId: 'plan-1' }, callbacks: { postFlowUrl: 'https://site.test/services/yoga?date=2027-01-04' } });
});

test('../rest/booking.ts: reschedule — read the booking, move it with its revision; refusals keep Wix\'s code', async () => {
  const state = { calls: [], extended: { extendedBookings: [{ booking: { id: 'b-1', revision: '4', bookedEntity: { tags: ['INDIVIDUAL'], slot: { serviceId: 'svc' } } } }] } };
  const booking = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: restClient(state) }) });
  const found = await booking.fetchRescheduledBooking('b-1');
  assert.deepEqual([found.bookingId, found.kind, found.revision], ['b-1', 'appointment', '4']);
  assert.deepEqual(state.calls[0].body, { query: { filter: { id: { $eq: 'b-1' } }, cursorPaging: { limit: 1 } }, withBookingAllowedActions: true });
  await booking.rescheduleBooking(SERVICE, found, SLOT, { timeZone: 'UTC' });
  const move = state.calls.at(-1);
  assert.equal(move.path, '/_api/bookings-service/v2/bookings/b-1/reschedule');
  assert.deepEqual(move.body, {
    slot: { serviceId: 'svc', scheduleId: 'sch-slot', startDate: '2027-01-04T10:00:00', endDate: '2027-01-04T11:00:00', timezone: 'UTC', location: { id: 'loc-a', locationType: 'OWNER_BUSINESS' }, resource: { id: 'res-1' } },
    revision: '4',
    participantNotification: { notifyParticipants: true },
  });
  // Then its own read with the transactions: when the paying plan ends. A refused read leaves no cap.
  assert.deepEqual(state.calls[1].body, { query: { filter: { id: { $eq: 'b-1' } }, cursorPaging: { limit: 1 } }, withEcomTransactions: true });
  assert.equal(found.validUntil, null);
  const planReads = [];
  const withPlan = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: async (_path, { body }) => {
    planReads.push(body);
    if (body.withEcomTransactions) return { extendedBookings: [{ transactions: { chargedMembershipPaymentDetails: { expirationDate: '2027-01-31T21:59:00Z' } } }] };
    return state.extended;
  } }) });
  assert.equal((await withPlan.fetchRescheduledBooking('b-1')).validUntil, '2027-01-31T21:59:00.000Z');
  const noPlanRead = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: async (_path, { body }) => { if (body.withEcomTransactions) throw Object.assign(new Error('forbidden'), { status: 403 }); return state.extended; } }) });
  assert.deepEqual([(await noPlanRead.fetchRescheduledBooking('b-1')).bookingId, (await noPlanRead.fetchRescheduledBooking('b-1')).validUntil], ['b-1', null]);
  const refused = await loadWith('../rest/booking.ts', { client: stub({ loadTokens: () => ({ role: 'member' }), wixRequest: async () => { throw Object.assign(new Error('nope'), { status: 404, details: { applicationError: { code: 'SLOT_NOT_AVAILABLE' } } }); } }) });
  await assert.rejects(refused.fetchRescheduledBooking('b-1'), (e) => e.reason === 'notFound');
  await assert.rejects(refused.rescheduleBooking(SERVICE, found, SLOT), (e) => e.code === 'SLOT_NOT_AVAILABLE');
});

const response = (status, json) => ({ ok: status < 400, status, json: async () => json });
const sdkMocks = (wixFetch, sdk = {}) => ({
  '@wix/bookings': stub({ availabilityTimeSlots: {}, eventTimeSlots: {}, bookings: { createBooking: async (b) => { sdk.created?.push(b); return { booking: { _id: 'b-new', contactDetails: { firstName: 'Dana' } } }; }, rescheduleBooking: async (...args) => { sdk.moved?.push(args); return { booking: {} }; } }, bookingsSettings: {}, services: {}, timeSlotsConfiguration: {} }),
  '@wix/auto_sdk_ecom_cart-v-2': stub({ createCart: async (body) => { sdk.carts?.push(body); return { _id: 'cart-new', lineItems: body.catalogItems.some((i) => i.catalogReference.appId === PLANS_APP) ? [{ _id: 'line-plan', catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1' } }] : [] }; }, calculateCart: async () => DUE_CALC, placeOrder: async () => ({ orderId: 'o-1' }) }),
  '@wix/redirects': stub({ redirects: { createRedirectSession: async (body) => { sdk.redirects?.push(body); return { redirectSession: { fullUrl: 'https://checkout.test' } }; } } }),
  '../sdk': stub({ wixAuth: () => null, wixModule: (m) => m, wixFetch }),
  '../media': stub({ imgSrc: () => '' }),
});

for (const path of ['../app/wix/bookings/booking.ts', '../project/src/wix/bookings/booking.ts']) {
  test(`${path}: Get My Member only for a member session — the shared client's loggedIn(), else the managed site's wixSession cookie`, async () => {
    const asked = [];
    const wixFetch = async (url) => { asked.push(url); return response(200, { member: { id: 'm-1', contactId: 'c-1' } }); };
    // Manual mode: the shared client's OAuthStrategy says.
    let loggedIn = false;
    const manual = await loadWith(path, { ...sdkMocks(wixFetch), '../sdk': stub({ wixAuth: () => ({ loggedIn: () => loggedIn }), wixModule: (m) => m, wixFetch }) });
    assert.equal(await manual.fetchMember(), null);
    assert.equal(asked.length, 0);
    loggedIn = true; // after a login, refreshMember() reads the member
    assert.deepEqual(await manual.fetchMember(), { memberId: 'm-1', contactId: 'c-1' });
    assert.equal(asked.length, 1);
    // Ambient (a Wix-managed Astro site): the integration's wixSession cookie carries the tokens.
    const ambient = await loadWith(path, sdkMocks(wixFetch));
    const session = (role) => `theme=dark; wixSession=${encodeURIComponent(JSON.stringify({ clientId: 'c', tokens: { accessToken: { value: 'a' }, refreshToken: { value: 'r', role } } }))}`;
    globalThis.document = { cookie: session('visitor') };
    try {
      assert.equal(await ambient.fetchMember(), null);
      globalThis.document.cookie = 'theme=dark';
      assert.equal(await ambient.fetchMember(), null);
      assert.equal(asked.length, 1);
      globalThis.document.cookie = session('member');
      assert.deepEqual(await ambient.fetchMember(), { memberId: 'm-1', contactId: 'c-1' });
      assert.equal(asked.length, 2);
    } finally {
      delete globalThis.document;
    }
  });

  test(`${path}: the member over wixFetch, buy plan & book in one cart, the reschedule over the SDK`, async () => {
    const calls = [];
    let signedIn = true;
    const wixFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
      if (url === '/members/v1/members/my') return signedIn ? response(200, { member: { id: 'm-1', contactId: 'c-1' } }) : response(403, {});
      if (url === '/ecom/memberships-spi-host/v1/list-existing-memberships') return response(200, { memberships: [{ membership: { id: 'E7pass', appId: PLANS_APP, name: { original: 'Unlimited' } } }] });
      if (url.endsWith('/add-line-items')) return response(200, { cart: { id: 'cart-new' } });
      if (url === '/_api/bookings-reader/v2/extended-bookings/query') return response(404, { message: 'not found' });
      return response(500, {});
    };
    const sdk = { created: [], carts: [], moved: [], redirects: [] };
    const booking = await loadWith(path, sdkMocks(wixFetch, sdk));
    assert.deepEqual(await booking.fetchMember(), { memberId: 'm-1', contactId: 'c-1' });
    assert.deepEqual((await booking.fetchOwnedPlans('svc')).map((p) => p.id), ['E7pass']);
    signedIn = false;
    assert.equal(await booking.fetchMember(), null);

    await withWindow(async () => {
      const result = await booking.bookService(SERVICE, SLOT, {}, { timeZone: 'UTC', planToBuy: { planId: 'plan-1', pricingVariantId: 'var-1', benefitId: 'ben-1' } });
      assert.equal(result.kind, 'redirect');
    });
    assert.equal(sdk.created[0].selectedPaymentOption, 'MEMBERSHIP');
    assert.deepEqual(sdk.carts[0].catalogItems, [{ quantity: 1, catalogReference: { appId: PLANS_APP, catalogItemId: 'plan-1', options: { type: 'PLAN', planOptions: { pricingVariantId: 'var-1' } } } }]);
    const add = calls.find((c) => c.url === '/ecom/v2/carts/cart-new/add-line-items');
    assert.deepEqual(add.body.catalogItems[0].membershipPayment, { futureMembership: { lineItemId: 'line-plan', benefitId: 'ben-1' } });

    await assert.rejects(booking.fetchRescheduledBooking('b-1'), (e) => e.reason === 'notFound');
    // A booking read, then its plan in its own read (with the transactions); that one refused → no cap.
    const reads = [];
    const readsBooking = await loadWith(path, sdkMocks(async (url, init = {}) => {
      const body = JSON.parse(init.body);
      reads.push(body);
      if (body.withEcomTransactions) return reads.length > 2 ? response(403, {}) : response(200, { extendedBookings: [{ transactions: { chargedMembershipPaymentDetails: { expirationDate: '2027-01-31T21:59:00Z' } } }] });
      return response(200, { extendedBookings: [{ booking: { id: 'b-1', revision: '2', bookedEntity: { tags: ['INDIVIDUAL'], slot: { serviceId: 'svc' } } } }] });
    }));
    assert.deepEqual([(await readsBooking.fetchRescheduledBooking('b-1')).validUntil, reads[1].withEcomTransactions], ['2027-01-31T21:59:00.000Z', true]);
    const refusedPlan = await readsBooking.fetchRescheduledBooking('b-1');
    assert.deepEqual([refusedPlan.kind, refusedPlan.validUntil, reads.length], ['appointment', null, 4]);
    await booking.rescheduleBooking(SERVICE, { bookingId: 'b-1', revision: '2', kind: 'class', customAddress: null }, { ...SLOT, eventId: 'ev-9' });
    assert.deepEqual(sdk.moved[0], ['b-1', { eventId: 'ev-9' }, { revision: '2', participantNotification: { notifyParticipants: true } }]);
    assert.equal(await booking.startPlanCheckout('plan-1', 'https://site.test/x'), 'https://checkout.test');
    assert.deepEqual(sdk.redirects.at(-1), { paidPlansCheckout: { planId: 'plan-1' }, callbacks: { postFlowUrl: 'https://site.test/x' } });
  });
}

// ---- the flow store over a stubbed transport ------------------------------------------------------------

const EMPTY_CART = { cartId: null, count: 0, bookingIds: [], locationId: null, bookings: [] };
const BASE = {
  id: 'svc', slug: 'yoga', name: 'Yoga', type: 'APPOINTMENT', rateType: 'FIXED', price: '$60', priceFrom: false, priceAmount: 60, currency: 'USD', basePrice: '', discountName: '', calculatedAtCheckout: false,
  paymentOption: 'ONLINE', paymentOptions: ['ONLINE'], scheduleId: 'sch', deposit: null, planOnly: false, hasPricingPlans: true, hasAddOns: false, offeredDays: [], formId: null, course: null, bookingClosesAt: null,
  requiresManualApproval: false, onlineBookingEnabled: true, locations: [{ id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }, { id: 'loc-b', name: 'Uptown', type: 'BUSINESS' }], free: false, pricePer: '', cancellationFeeEnabled: false,
  staff: [{ id: 'res-1', name: 'Dana', imageUrl: '' }], durationMinutes: 60, maxParticipantsPerBooking: null, defaultCapacity: 1, groupSize: null, groupAppointment: false, minParticipants: 1,
};
const CLASS = { ...BASE, type: 'CLASS', defaultCapacity: 10, maxParticipantsPerBooking: 5, hasAddOns: true };
const slot = (over = {}) => ({ ...SLOT, ...over });
const transport = (overrides = {}) => stub({
  addBookingToCart: async () => ({ bookingIds: ['b-new'], cartId: 'cart-1' }),
  bookService: async () => ({ kind: 'confirmed', bookingId: 'b', orderId: null }),
  checkoutCurrentCart: async () => ({ kind: 'redirect', url: 'https://checkout.test' }),
  fetchAddOnGroups: async () => [{ id: 'g', name: 'Extras', prompt: '', maxSelectable: null, addOns: [{ id: 'towel', name: 'Towel', price: '$5', priceAmount: 5, currency: 'USD', durationMinutes: null, maxQuantity: null }] }],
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
  resolveDisplayTimeZone: () => undefined,
  fetchMember: async () => null,
  fetchOwnedPlans: async () => [],
  fetchPlansToBuy: async () => [],
  fetchExistingBooking: async () => null,
  fetchRescheduledBooking: async () => null,
  rescheduleBooking: async () => {},
  startPlanCheckout: async () => 'https://plans.test',
  ...overrides,
});
const flow = async (root, service, overrides, options = {}) => {
  const { createBookingFlowStore } = await loadWith(`${root}/booking-flow-store.ts`, { './booking': transport(overrides), '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }) });
  const store = createBookingFlowStore(service, { syncUrl: false, ...options });
  store.start();
  await settle();
  return store;
};
const MEMBER = { memberId: 'm-1', contactId: 'c-1' };

for (const root of ['../app/wix/bookings', '../project/src/wix/bookings']) {
  test(`${root}: a member's owned plan is picked once a time is, and the booking is paid with it`, async () => {
    const booked = [];
    const store = await flow(root, BASE, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned({ id: 'pool-1', creditsLeft: null, name: 'Unlimited' }), owned({ id: 'pool-2', creditsLeft: 0, name: 'Spent' })],
      fetchPlansToBuy: async () => [toBuy()],
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    assert.deepEqual([store.getState().member, store.getState().memberChecked, store.getState().planRows], [MEMBER, true, []]);
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    const s = store.getState();
    // A usable owned plan: no plans to buy; it is picked for the visitor; the summary names it.
    assert.deepEqual(s.planRows.map((r) => [r.id, r.disabled]), [['plan:pool-1', false], ['plan:pool-2', true]]);
    assert.deepEqual([s.planChoice, s.planCta, s.canAddToCart, s.summary.plan.name, s.summary.payNow], ['plan:pool-1', 'book', true, 'Unlimited', '']);
    // A disabled row can't be picked.
    store.setPlanChoice('plan:pool-2');
    assert.equal(store.getState().planChoice, 'plan:pool-1');
    await store.book();
    assert.deepEqual([booked[0].membership, booked[0].planToBuy], [{ id: 'pool-1', appId: PLANS_APP }, null]);
    // Back to the service's own payment.
    store.setPlanChoice(null);
    assert.deepEqual([store.getState().planChoice, store.getState().summary.plan], [null, null]);
    await store.book();
    assert.equal(booked[1].membership, null);
    store.stop();
  });

  test(`${root}: a plan-only service books through "Buy plan & book" — one checkout, or the plan's own checkout first`, async () => {
    const booked = [];
    const planOnly = { ...BASE, planOnly: true, paymentOptions: ['ONLINE'] };
    const store = await flow(root, planOnly, {
      fetchPlansToBuy: async (_id, options) => { booked.push(['plans', options]); return [toBuy()]; },
      bookService: async (_s, _slot, _v, options) => { booked.push(['book', options]); return { kind: 'redirect', url: 'https://checkout.test' }; },
    });
    // A visitor (no member): nothing to book until a time gives the plan rows.
    assert.equal(store.getState().canBook, false);
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    let s = store.getState();
    assert.deepEqual([s.planRows.map((r) => r.id), s.planChoice, s.planCta, s.canBook, s.canAddToCart], [['buy:plan-1'], 'buy:plan-1', 'buyPlanAndBook', true, false]);
    assert.equal(booked[0][1].participants, 1);
    assert.match(booked[0][1].targetDate, /^2027-01-04T10:00:00/);
    await withWindow(async (w) => {
      await store.book();
      assert.equal(w.location.href, 'https://checkout.test');
    });
    assert.deepEqual(booked.find((b) => b[0] === 'book')[1].planToBuy, { planId: 'plan-1', pricingVariantId: 'var-1', benefitId: 'ben-1' });
    await assert.rejects(store.addToCart(), /checkout/);
    store.stop();

    // A plan that asks for details at purchase: the plan's own checkout, back to this page; nothing is booked.
    // A visitor logs in first: Wix's checkout signs the buyer in on its own pages only.
    const guest = await flow(root, planOnly, {
      fetchPlansToBuy: async () => [toBuy({ needsDetails: true })],
      bookService: async () => { throw new Error('must not book'); },
      startPlanCheckout: async () => { throw new Error('must not open the plan checkout'); },
    });
    await withWindow(async () => {
      guest.setSelectedSlot(guest.getState().days[0].slots[0]);
      await settle();
      s = guest.getState();
      assert.deepEqual([s.planCta, s.canBook, s.planLoginReturnTo], ['logInToBuyPlan', false, '/services/yoga?date=2027-01-04&time=10%3A00&plan=plan-1']);
      await assert.rejects(guest.book(), /log in/i);
    });
    guest.stop();
    const checkouts = [];
    const linked = await flow(root, planOnly, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [],
      fetchPlansToBuy: async () => [toBuy({ needsDetails: true })],
      bookService: async () => { throw new Error('must not book'); },
      startPlanCheckout: async (planId, returnUrl) => { checkouts.push([planId, returnUrl]); return 'https://plans.test'; },
    });
    linked.setSelectedSlot(linked.getState().days[0].slots[0]);
    await settle();
    assert.equal(linked.getState().planCta, 'buyPlan');
    await withWindow(async (w) => {
      const result = await linked.book();
      assert.deepEqual(result, { kind: 'redirect', url: 'https://plans.test' });
      assert.equal(w.location.href, 'https://plans.test');
    });
    assert.deepEqual(checkouts, [['plan-1', 'https://site.test/services/yoga?date=2027-01-04&time=10:00']]);
    linked.stop();
  });

  test(`${root}: a visitor who picks a plan to buy on a service with its own price logs in and comes back to that plan, not the service's price`, async () => {
    const overrides = { fetchPlansToBuy: async () => [toBuy({ needsDetails: true })], bookService: async () => { throw new Error('must not book'); } };
    let returnTo = '';
    await withWindow(async () => {
      const guest = await flow(root, BASE, overrides);
      guest.setSelectedSlot(guest.getState().days[0].slots[0]);
      await settle();
      assert.equal(guest.getState().planChoice, null); // the service has its own price: nothing is picked for the visitor
      guest.setPlanChoice('buy:plan-1');
      returnTo = guest.getState().planLoginReturnTo;
      assert.equal(new URL(returnTo, 'https://site.test').searchParams.get('plan'), 'plan-1');
      guest.stop();
    });
    // Signed in, back on that link: the plan row is picked again once it shows, and the CTA buys it.
    await withWindow(async (w) => {
      w.location.href = `https://site.test${returnTo}`;
      const back = await flow(root, BASE, { ...overrides, fetchMember: async () => MEMBER }, { syncUrl: true });
      await settle();
      const s = back.getState();
      assert.deepEqual([s.selectedSlot?.key, s.planChoice, s.planCta], [SLOT.key, 'buy:plan-1', 'buyPlan']);
      back.stop();
    });
  });

  test(`${root}: a picked plan to buy, asked for again for another time: nothing books until its row is back`, async () => {
    const asks = [];
    const booked = [];
    const later = slot({ key: 'later', startLocal: SLOT.startLocal.replace('10:00', '12:00'), endLocal: SLOT.endLocal.replace('11:00', '13:00') });
    const store = await flow(root, BASE, {
      fetchSlots: async () => ({ slots: [slot(), later], timeZone: 'UTC' }),
      fetchPlansToBuy: () => (asks.length === 0 ? (asks.push(null), Promise.resolve([toBuy()])) : new Promise((resolve) => { asks.push(resolve); })),
      bookService: async (_s, _slot, _v, o) => { booked.push(o); return { kind: 'redirect', url: 'https://checkout.test' }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    store.setPlanChoice('buy:plan-1');
    assert.equal(store.getState().planCta, 'buyPlanAndBook');
    // Another time: the plans are asked for again; the service's own price must not book meanwhile.
    store.setSelectedSlot(store.getState().days[0].slots.find((x) => x.key === 'later'));
    assert.equal(store.getState().canBook, false);
    await assert.rejects(store.book(), /plan/);
    asks[1]([toBuy()]);
    await settle();
    assert.deepEqual([store.getState().planChoice, store.getState().canBook], ['buy:plan-1', true]);
    await withWindow(() => store.book());
    assert.equal(booked[0].planToBuy.planId, 'plan-1');
    store.stop();
  });

  test(`${root}: the plan's own checkout (more than one person) comes back with the count and the slot in the link, and the store reopens on them`, async () => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const fetchSlots = async () => ({ slots: [slot({ key: 'nine', dayKey: day, startLocal: `${day}T09:00:00`, endLocal: `${day}T10:00:00`, eventId: 'ev-9', scheduleId: null, remainingCapacity: 5, totalCapacity: 10 }), slot({ key: 'ten', dayKey: day, startLocal: `${day}T10:00:00`, endLocal: `${day}T11:00:00`, eventId: 'ev-10', scheduleId: null, remainingCapacity: 5, totalCapacity: 10 })], timeZone: 'UTC' });
    const checkouts = [];
    const overrides = {
      fetchSlots,
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [],
      fetchPlansToBuy: async () => [toBuy()],
      bookService: async () => { throw new Error('must not book'); },
      startPlanCheckout: async (planId, returnUrl) => { checkouts.push([planId, returnUrl]); return 'https://plans.test'; },
    };
    const service = { ...CLASS, hasAddOns: false, locations: [{ id: 'loc-a', name: 'Downtown', type: 'BUSINESS' }] };
    const store = await flow(root, service, overrides);
    store.setSelectedSlot(store.getState().days[0].slots[1]);
    store.setParticipants(3);
    await settle();
    store.setPlanChoice('buy:plan-1');
    assert.equal(store.getState().planCta, 'buyPlan');
    await withWindow(async (w) => {
      w.location.href = 'https://site.test/services/yoga';
      await store.book();
    });
    store.stop();
    const back = new URL(checkouts[0][1]);
    assert.deepEqual([back.pathname, back.searchParams.get('date'), back.searchParams.get('time'), back.searchParams.get('participants')], ['/services/yoga', day, '10:00', '3']);
    // Back from the plan's checkout: the same time and the same number of people.
    await withWindow(async (w) => {
      w.location.href = checkouts[0][1];
      const reopened = await flow(root, service, overrides, { syncUrl: true });
      const s = reopened.getState();
      assert.deepEqual([s.selectedSlot?.key, s.participants], ['ten', 3]);
      reopened.stop();
    });
  });

  test(`${root}: on a class, a new payment row drops the add-ons; a group appointment gets no plan rows`, async () => {
    const store = await flow(root, CLASS, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned({ creditsLeft: null, name: 'Unlimited' })],
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5, totalCapacity: 10 })], timeZone: 'UTC' }),
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.equal(store.getState().planChoice, 'plan:pool-1');
    store.toggleAddOn('towel');
    assert.deepEqual(store.getState().addOns, { towel: 1 });
    store.setPaymentOption('ONLINE');
    assert.deepEqual([store.getState().planChoice, store.getState().addOns], [null, {}]);
    // An unlimited plan covers one participant: two people disable it, and the plans to buy would follow.
    store.setParticipants(2);
    assert.match(store.getState().planRows[0].disabledReason, /one participant per booking/);
    store.stop();

    const group = await flow(root, { ...BASE, groupAppointment: true, groupSize: 4, defaultCapacity: 4 }, { fetchMember: async () => MEMBER, fetchOwnedPlans: async () => [owned()] });
    group.setSelectedSlot(group.getState().days[0].slots[0]);
    await settle();
    assert.deepEqual(group.getState().planRows, []);
    group.stop();
  });

  test(`${root}: already booked — a member confirms before booking again; a visitor is told; a login asks again`, async () => {
    const asked = [];
    let signedIn = true;
    const store = await flow(root, { ...CLASS, hasPricingPlans: false, hasAddOns: false }, {
      fetchMember: async () => (signedIn ? MEMBER : null),
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5 })], timeZone: 'UTC' }),
      fetchExistingBooking: async (args) => { asked.push(args); return { bookingId: 'b-old', startDate: '2027-01-04T10:00:00Z' }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    let s = store.getState();
    assert.deepEqual(asked[0], { serviceType: 'CLASS', serviceId: 'svc', eventId: 'ev-1', contactId: 'c-1' });
    assert.deepEqual([s.alreadyBooked.confirm, s.alreadyBooked.title, s.canBook], [true, 'Book this again?', false]);
    assert.match(s.alreadyBooked.message, /^You’re already booked for Yoga at /);
    await assert.rejects(store.book(), /already booked/);
    store.dismissAlreadyBooked();
    assert.deepEqual([store.getState().alreadyBooked, store.getState().canBook], [null, true]);

    // "Go Back" drops the time.
    store.setSelectedSlot(null);
    store.refreshMember();
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    // Same member, same session: the answer was dismissed already.
    assert.equal(store.getState().alreadyBooked, null);

    // A logout: asked again without a contact; a visitor sees a notice and can book.
    signedIn = false;
    store.refreshMember();
    await settle();
    s = store.getState();
    assert.deepEqual([asked.at(-1).contactId, s.member, s.alreadyBooked.confirm, s.canBook], [null, null, false, true]);
    assert.match(s.alreadyBooked.message, /was already booked on this browser\.$/);
    store.stop();

    const back = await flow(root, { ...CLASS, hasPricingPlans: false, hasAddOns: false }, {
      fetchMember: async () => MEMBER,
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5 })], timeZone: 'UTC' }),
      fetchExistingBooking: async () => ({ bookingId: 'b-old', startDate: null }),
    });
    back.setSelectedSlot(back.getState().days[0].slots[0]);
    await settle();
    back.goBackFromAlreadyBooked();
    assert.deepEqual([back.getState().selectedSlot, back.getState().alreadyBooked], [null, null]);
    back.stop();
    // An appointment is never asked.
    const appt = await flow(root, { ...BASE, hasPricingPlans: false }, { fetchExistingBooking: async () => { throw new Error('must not ask'); } });
    appt.setSelectedSlot(appt.getState().days[0].slots[0]);
    await settle();
    assert.equal(appt.getState().alreadyBooked, null);
    appt.stop();
  });

  test(`${root}: reschedule — a visitor logs in first; a member's booking opens at its location and moves to the picked time`, async () => {
    const visitor = await flow(root, BASE, {}, { rescheduleBookingId: 'b-1' });
    assert.deepEqual([visitor.getState().reschedule.status, visitor.getState().reschedule.message, visitor.getState().canBook], ['loginRequired', 'Log in to reschedule your booking.', false]);
    visitor.stop();

    const moved = [];
    const reads = [];
    const store = await flow(root, CLASS, {
      fetchMember: async () => MEMBER,
      fetchRescheduledBooking: async (id) => { reads.push(id); return { bookingId: 'b-1', revision: '3', serviceId: 'svc', kind: 'class', startDate: '2027-01-02T10:00:00Z', participants: 3, addOnIds: ['towel'], locationId: 'loc-b', customAddress: null }; },
      fetchSlots: async (_s, window) => ({ slots: [slot({ key: 'a', eventId: 'ev-1', remainingCapacity: 2, location: { id: window.locationId ?? null, name: '', type: 'BUSINESS' } }), slot({ key: 'b', startLocal: '2027-01-04T12:00:00', endLocal: '2027-01-04T13:00:00', label: '12:00 PM', eventId: 'ev-2', remainingCapacity: 5 })], timeZone: 'UTC' }),
      rescheduleBooking: async (...args) => { moved.push(args); },
    }, { rescheduleBookingId: 'b-1' });
    await settle();
    let s = store.getState();
    assert.deepEqual([reads, s.reschedule.status, s.locationId, s.participants, s.addOns, s.canBook, s.planRows], [['b-1'], 'ready', 'loc-b', 3, { towel: 1 }, false, []]);
    // A session without seats for all three can't be picked.
    store.setSelectedSlot(s.days[0].slots[0]);
    assert.equal(store.getState().selectedSlot, null);
    store.setSelectedSlot(s.days[0].slots[1]);
    s = store.getState();
    assert.equal(s.canReschedule, true);
    await assert.rejects(store.book(), /reschedule/);
    await store.confirmReschedule();
    s = store.getState();
    assert.equal(moved[0][1].bookingId, 'b-1');
    assert.equal(moved[0][2].eventId, 'ev-2');
    assert.deepEqual([s.reschedule.done, s.reschedule.message, s.canReschedule], [true, 'Your booking has been rescheduled', false]);
    store.stop();

    // Another service's booking, a refused read, and a refused move.
    const other = await flow(root, BASE, { fetchMember: async () => MEMBER, fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc-2', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null }) }, { rescheduleBookingId: 'b-1' });
    assert.deepEqual([other.getState().reschedule.status, other.getState().reschedule.message], ['wrongService', "This booking can't be rescheduled online. Please contact us."]);
    other.stop();
    const denied = await flow(root, BASE, { fetchMember: async () => MEMBER, fetchRescheduledBooking: async () => { throw Object.assign(new Error('x'), { reason: 'accessDenied' }); } }, { rescheduleBookingId: 'b-1' });
    assert.equal(denied.getState().reschedule.status, 'accessDenied');
    denied.stop();
    const refusing = await flow(root, BASE, {
      fetchMember: async () => MEMBER,
      fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null }),
      rescheduleBooking: async () => { throw new Error('boom'); },
    }, { rescheduleBookingId: 'b-1' });
    refusing.setSelectedSlot(refusing.getState().days[0].slots[0]);
    await assert.rejects(refusing.confirmReschedule());
    assert.deepEqual([refusing.getState().error, refusing.getState().reschedule.done], ["We weren't able to reschedule your booking. Please try again or contact us.", false]);
    refusing.stop();
    // The service's policy doesn't let clients move it: the reschedule's sentence, not the booking one.
    const policy = await flow(root, BASE, {
      fetchMember: async () => MEMBER,
      fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null }),
      rescheduleBooking: async () => { throw Object.assign(new Error('policy'), { details: { applicationError: { code: 'BOOKING_POLICY_VIOLATION' } } }); },
    }, { rescheduleBookingId: 'b-1' });
    policy.setSelectedSlot(policy.getState().days[0].slots[0]);
    await assert.rejects(policy.confirmReschedule());
    assert.equal(policy.getState().error, "This booking can't be rescheduled online. Please contact us.");
    policy.stop();

    // Logging in after "log in to reschedule": the booking loads.
    let signedIn = false;
    const later = await flow(root, BASE, {
      fetchMember: async () => (signedIn ? MEMBER : null),
      fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null }),
    }, { rescheduleBookingId: 'b-1' });
    assert.equal(later.getState().reschedule.status, 'loginRequired');
    signedIn = true;
    later.refreshMember();
    await settle();
    assert.equal(later.getState().reschedule.status, 'ready');
    later.stop();
  });

  test(`${root}: asking about the same member again keeps the plans and the reschedule reads in flight`, async () => {
    const planAnswers = [];
    const bookingAnswers = [];
    const { createBookingFlowStore } = await loadWith(`${root}/booking-flow-store.ts`, { '../embedded-checkout/embedded-checkout': stub({ openCheckout: () => false, warmCheckout: () => {} }), './booking': transport({
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: () => new Promise((resolve) => planAnswers.push(resolve)),
      fetchRescheduledBooking: () => new Promise((resolve) => bookingAnswers.push(resolve)),
    }) });
    // refreshMember() right after start() (the session hook): the same member, nothing asked twice, nothing dropped.
    const store = createBookingFlowStore(BASE, { syncUrl: false });
    store.start();
    await settle();
    store.refreshMember();
    await settle();
    assert.equal(planAnswers.length, 1);
    planAnswers[0]([owned({ creditsLeft: null, name: 'Unlimited' })]);
    await settle();
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.deepEqual([store.getState().planRows.map((r) => r.id), store.getState().planChoice], [['plan:pool-1'], 'plan:pool-1']);
    store.stop();

    const moving = createBookingFlowStore(BASE, { syncUrl: false, rescheduleBookingId: 'b-1' });
    moving.start();
    await settle();
    moving.refreshMember();
    await settle();
    assert.equal(bookingAnswers.length, 1);
    bookingAnswers[0]({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null, validUntil: null });
    await settle();
    assert.equal(moving.getState().reschedule.status, 'ready');
    moving.stop();
  });

  test(`${root}: an owned plan that ends before the picked time isn't offered; it comes back for a time it covers`, async () => {
    const late = slot({ key: 'late', startLocal: '2027-04-05T10:00:00', endLocal: '2027-04-05T11:00:00', dayKey: '2027-04-05' });
    const store = await flow(root, BASE, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned({ expiresAt: '2027-03-01T00:00:00.000Z' })],
      fetchPlansToBuy: async () => [toBuy()],
      fetchSlots: async () => ({ slots: [slot(), late], timeZone: 'UTC' }),
    });
    const [early, after] = store.getState().days.map((d) => d.slots[0]);
    store.setSelectedSlot(early);
    await settle();
    assert.deepEqual([store.getState().planRows.map((r) => r.id), store.getState().planChoice], [['plan:pool-1'], 'plan:pool-1']);
    // After the plan ends: no owned row, the plans to buy instead, and nothing paid with the ended plan.
    store.setSelectedSlot(after);
    await settle();
    assert.deepEqual([store.getState().planRows.map((r) => r.id), store.getState().planChoice, store.getState().summary.plan], [['buy:plan-1'], null, null]);
    store.setSelectedSlot(early);
    await settle();
    assert.equal(store.getState().planChoice, 'plan:pool-1');
    store.stop();
  });

  test(`${root}: a picked owned plan caps the participants at what it pays for`, async () => {
    const booked = [];
    const store = await flow(root, { ...CLASS, hasAddOns: false }, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned({ creditsLeft: 2, name: 'Punch card' })],
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5, totalCapacity: 10 })], timeZone: 'UTC' }),
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.deepEqual([store.getState().planChoice, store.getState().maxParticipants], ['plan:pool-1', 2]);
    // Three people would disable the plan and book with the service's payment: the count stops at two.
    store.setParticipants(3);
    let s = store.getState();
    assert.deepEqual([s.participants, s.planChoice, s.planRows[0].disabled], [2, 'plan:pool-1', false]);
    await store.book();
    assert.deepEqual([booked[0].participants, booked[0].membership], [2, { id: 'pool-1', appId: PLANS_APP }]);
    // The service's own payment: the session's cap again.
    store.setPaymentOption('ONLINE');
    store.setParticipants(3);
    s = store.getState();
    assert.deepEqual([s.maxParticipants, s.participants, s.planChoice], [5, 3, null]);
    store.stop();

    const unlimited = await flow(root, { ...CLASS, hasAddOns: false }, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned({ creditsLeft: null, name: 'Unlimited' })],
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5, totalCapacity: 10 })], timeZone: 'UTC' }),
    });
    unlimited.setSelectedSlot(unlimited.getState().days[0].slots[0]);
    await settle();
    unlimited.setParticipants(2);
    assert.deepEqual([unlimited.getState().maxParticipants, unlimited.getState().participants, unlimited.getState().planChoice], [1, 1, 'plan:pool-1']);
    unlimited.stop();
  });

  test(`${root}: no promo code while a plan pays, even for a priced service paid in person`, async () => {
    const booked = [];
    const store = await flow(root, { ...BASE, paymentOption: 'OFFLINE', paymentOptions: ['OFFLINE'] }, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: async () => [owned()],
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.deepEqual([store.getState().planChoice, store.getState().promoCodeOffered], ['plan:pool-1', false]);
    store.setWantsPromoCode(true);
    assert.equal(store.getState().wantsPromoCode, false);
    // Paying in person: the box is offered; picking the plan again drops the tick.
    store.setPaymentOption('OFFLINE');
    store.setWantsPromoCode(true);
    assert.deepEqual([store.getState().promoCodeOffered, store.getState().wantsPromoCode], [true, true]);
    store.setPlanChoice('plan:pool-1');
    assert.deepEqual([store.getState().promoCodeOffered, store.getState().wantsPromoCode], [false, false]);
    await store.book();
    assert.deepEqual([booked[0].enterPromoCode, booked[0].membership], [false, { id: 'pool-1', appId: PLANS_APP }]);
    store.stop();
  });

  test(`${root}: a plan-only service offers no plan to buy until the member's own plans are known`, async () => {
    const answers = [];
    const store = await flow(root, { ...BASE, planOnly: true }, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: () => new Promise((resolve) => answers.push(resolve)),
      fetchPlansToBuy: async () => [toBuy()],
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    // The plans to buy arrived, the member's own haven't: nothing to buy, nothing picked, nothing to book.
    let s = store.getState();
    assert.deepEqual([s.planRows, s.planChoice, s.canBook], [[], null, false]);
    await assert.rejects(store.book(), /Choose a plan/);
    answers[0]([owned({ creditsLeft: null, name: 'Unlimited' })]);
    await settle();
    s = store.getState();
    assert.deepEqual([s.planRows.map((r) => r.id), s.planChoice, s.canBook], [['plan:pool-1'], 'plan:pool-1', true]);
    store.stop();

    // A member who owns none: the plans to buy follow once that is known.
    const none = [];
    const buyer = await flow(root, { ...BASE, planOnly: true }, {
      fetchMember: async () => MEMBER,
      fetchOwnedPlans: () => new Promise((resolve) => none.push(resolve)),
      fetchPlansToBuy: async () => [toBuy()],
    });
    buyer.setSelectedSlot(buyer.getState().days[0].slots[0]);
    await settle();
    assert.deepEqual(buyer.getState().planRows, []);
    none[0]([]);
    await settle();
    assert.deepEqual([buyer.getState().planRows.map((r) => r.id), buyer.getState().planChoice], [['buy:plan-1'], 'buy:plan-1']);
    buyer.stop();
  });

  test(`${root}: already booked — nothing books while the check is in flight, and a cleared time drops its answer`, async () => {
    const answers = [];
    const booked = [];
    const store = await flow(root, { ...CLASS, hasPricingPlans: false, hasAddOns: false }, {
      fetchMember: async () => MEMBER,
      fetchSlots: async () => ({ slots: [slot({ eventId: 'ev-1', scheduleId: null, remainingCapacity: 5 })], timeZone: 'UTC' }),
      fetchExistingBooking: () => new Promise((resolve) => answers.push(resolve)),
      bookService: async (_s, _slot, _v, options) => { booked.push(options); return { kind: 'confirmed', bookingId: 'b', orderId: null }; },
    });
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.equal(store.getState().canBook, false);
    await assert.rejects(store.book(), /Checking your existing bookings/);
    assert.equal(booked.length, 0);
    // The visitor clears the time while Wix answers: the answer is for a session no longer picked.
    store.setSelectedSlot(null);
    answers[0]({ bookingId: 'b-old', startDate: '2027-01-04T10:00:00Z' });
    await settle();
    assert.equal(store.getState().alreadyBooked, null);
    // Picking it again asks again; nothing held: it books.
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    await settle();
    assert.equal(answers.length, 2);
    answers[1](null);
    await settle();
    assert.deepEqual([store.getState().alreadyBooked, store.getState().canBook], [null, true]);
    await store.book();
    assert.equal(booked.length, 1);
    store.stop();
  });

  test(`${root}: reschedule — an appointment keeps its booked length: the times and the move are at its duration`, async () => {
    const DURATION = { id: 'opt-d', name: 'Length', type: 'DURATION', choices: [
      { id: 'd30', custom: null, label: '30 min', price: '$40', priceAmount: 40, currency: 'USD', staffId: null, durationMinutes: 30 },
      { id: 'd60', custom: null, label: '1 hr', price: '$70', priceAmount: 70, currency: 'USD', staffId: null, durationMinutes: 60 },
    ] };
    const asked = [];
    const store = await flow(root, { ...BASE, rateType: 'VARIED' }, {
      fetchMember: async () => MEMBER,
      fetchServicePricing: async () => ({ option: DURATION, rule: null }),
      fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: '2027-01-02T10:00:00Z', durationMinutes: 60, participants: 1, addOnIds: [], locationId: null, customAddress: null, validUntil: null }),
      fetchSlots: async (_s, window) => { asked.push(window.choices?.durationMinutes ?? null); return { slots: [slot({ endLocal: window.choices?.durationMinutes === 60 ? '2027-01-04T11:00:00' : '2027-01-04T10:30:00' })], timeZone: 'UTC' }; },
    }, { rescheduleBookingId: 'b-1' });
    await settle();
    let s = store.getState();
    assert.deepEqual([s.reschedule.status, s.priceChoiceId, asked.at(-1)], ['ready', 'd60', 60]);
    // The length can't be changed while moving the booking.
    store.setPriceChoice('d30');
    assert.equal(store.getState().priceChoiceId, 'd60');
    store.setSelectedSlot(store.getState().days[0].slots[0]);
    s = store.getState();
    assert.deepEqual([s.selectedSlot.endLocal, s.canReschedule], ['2027-01-04T11:00:00', true]);
    store.stop();
  });

  test(`${root}: reschedule — a booking paid with a plan can't move past the plan's end`, async () => {
    const store = await flow(root, BASE, {
      fetchMember: async () => MEMBER,
      fetchRescheduledBooking: async () => ({ bookingId: 'b-1', revision: '1', serviceId: 'svc', kind: 'appointment', startDate: null, participants: 1, addOnIds: [], locationId: null, customAddress: null, validUntil: '2027-01-04T11:00:00.000Z' }),
      fetchSlots: async () => ({ slots: [slot(), slot({ key: 'noon', startLocal: '2027-01-04T12:00:00', endLocal: '2027-01-04T13:00:00', label: '12:00 PM' })], timeZone: 'UTC' }),
    }, { rescheduleBookingId: 'b-1' });
    const [before, after] = store.getState().days[0].slots;
    store.setSelectedSlot(after);
    assert.deepEqual([store.getState().selectedSlot, store.getState().canReschedule], [null, false]);
    store.setSelectedSlot(before);
    assert.deepEqual([store.getState().selectedSlot?.key, store.getState().canReschedule], ['k', true]);
    store.stop();
  });
}
