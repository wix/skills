// The request bodies seed-bookings.mjs and the api-run.md script build: a service at the customer's
// place or at several locations, payment options, a monthly course, a pricing plan linked to its services,
// the price option (by choice, length, location, day and time, month, date range, group size) and add-ons,
// the booking policy, the booking form fields and the waiver, and the image; a group appointment, a service
// paid only with a plan, an automatic discount, staff gender, several classes for a timetable, the plan keys
// Wix has no public call for, and the test-only member plan. fetch and wix.request are stubbed: no Wix calls, no token.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/seed-requests.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildBookingFormUpdate, buildBookingPolicy, buildDiscountRule, buildFormField, buildOfflineOrder, buildPlan, buildPlanItems, buildPlanOnlyPayment, buildPoolDefinition,
  buildPriceOption, buildService, ensureBookingForm, buildTestMember, buildWaiverForm, dateTimeRule, formFieldLabel, giveTestMemberPlan, localDateTime, needsOwnPolicy, serviceLocationNames,
  setupBookings, staffEntries, validateFormFields, validatePlanKeys, validatePlans, validateService, validateStaff, weeklyEvents,
} from '../seed/seed-bookings.mjs';

const BOOKINGS_APP_ID = '13d21c63-b5ec-5912-8397-c3a5ddb27a97';
const PRICING_PLANS_APP_ID = '1522827f-c56c-a5c9-2ac9-00f9e6ae12d3';
const appointment = { type: 'APPOINTMENT', name: 'Full Detail', description: 'Interior and exterior', price: 150, duration: 120, categoryId: 'cat', staffMemberIds: ['res-1'] };

test('a service at the customer place is a CUSTOMER location with no options object, beside a named business location', () => {
  assert.deepEqual(buildService({ ...appointment, atCustomer: true }).locations, [{ type: 'CUSTOMER' }]);
  assert.deepEqual(buildService({ ...appointment, atCustomer: true, location: 'Garage', locationId: 'loc-1' }).locations, [
    { type: 'BUSINESS', business: { id: 'loc-1' } },
    { type: 'CUSTOMER' },
  ]);
  assert.deepEqual(buildService({ ...appointment, location: 'Garage', locationId: 'loc-1' }).locations, [{ type: 'BUSINESS', business: { id: 'loc-1' } }]);
  assert.deepEqual(buildService(appointment).locations, [{ type: 'BUSINESS' }]);
  assert.throws(() => buildService({ ...appointment, type: 'CLASS', atCustomer: true }), /APPOINTMENT/);
});

test('a plan renews monthly until cancelled by default; recurring: false is paid once for one period', () => {
  const monthly = buildPlan({ name: 'Yoga Monthly', price: 120 });
  assert.equal(monthly.name, 'Yoga Monthly');
  assert.deepEqual([monthly.visibility, monthly.buyable, monthly.buyerCanCancel], ['PUBLIC', true, true]);
  assert.equal('status' in monthly, false);
  assert.equal('purchaseLimits' in monthly, false);
  const [variant] = monthly.pricingVariants;
  assert.match(variant.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(variant.pricingStrategies, [{ flatRate: { amount: '120' } }]);
  assert.deepEqual(variant.billingTerms, { startType: 'ON_PURCHASE', billingCycle: { period: 'MONTH', count: 1 }, endType: 'UNTIL_CANCELLED' });

  const pack = buildPlan({ name: '10 Classes', price: 90, period: 'year', recurring: false, description: 'Ten classes' });
  assert.equal(pack.description, 'Ten classes');
  assert.deepEqual(pack.pricingVariants[0].billingTerms, { startType: 'ON_PURCHASE', billingCycle: { period: 'YEAR', count: 1 }, endType: 'CYCLES_COMPLETED', cyclesCompletedDetails: { billingCycleCount: 1 } });
  // A free plan is one period, one per buyer: Wix refuses a free recurring plan.
  const trial = buildPlan({ name: 'Trial', price: 0 });
  assert.deepEqual(trial.purchaseLimits, [{ type: 'PER_MEMBER_LIFETIME', maxCount: 1 }]);
  assert.deepEqual(trial.pricingVariants[0].billingTerms, { startType: 'ON_PURCHASE', billingCycle: { period: 'MONTH', count: 1 }, endType: 'CYCLES_COMPLETED', cyclesCompletedDetails: { billingCycleCount: 1 } });
  assert.throws(() => buildPlan({ name: 'Trial', price: 0, recurring: true }), /Trial.*free plan can't be recurring/);
});

test('the pool definition carries session credits, or none for unlimited; one item per service', () => {
  const limited = buildPoolDefinition('prog-1', { sessions: 8 });
  assert.equal(limited.cascade, 'IMMEDIATELY');
  assert.equal(limited.poolDefinition.namespace, '@wix/pricing-plans');
  assert.deepEqual(limited.poolDefinition.programDefinitionIds, ['prog-1']);
  const [benefit] = limited.poolDefinition.details.benefits;
  assert.deepEqual([benefit.providerAppId, benefit.price], [BOOKINGS_APP_ID, '1']);
  assert.ok(benefit.benefitKey);
  assert.deepEqual(limited.poolDefinition.details.creditConfiguration, { amount: '8', unitDisplayName: 'Sessions', unitType: 'SESSION' });
  const unlimited = buildPoolDefinition('prog-1', {});
  // No credits, so no price: a benefit can't have a price without a creditConfiguration.
  assert.equal('price' in unlimited.poolDefinition.details.benefits[0], false);
  assert.equal('creditConfiguration' in unlimited.poolDefinition.details, false);

  assert.deepEqual(buildPlanItems('set-1', [{ id: 'svc-1', name: 'Morning Yoga' }]), {
    items: [{ namespace: '@wix/pricing-plans', category: '', providerAppId: BOOKINGS_APP_ID, itemSetId: 'set-1', externalId: 'svc-1', displayName: 'Morning Yoga' }],
    returnEntity: true,
  });
});

test('plan mistakes are caught before any write', () => {
  const services = [{ name: 'Morning Yoga' }, { name: 'Private Session', requireManualApproval: true }];
  assert.doesNotThrow(() => validatePlans([{ name: 'Monthly', price: 120, services: ['Morning Yoga'] }], services));
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 120, services: ['Evening Yoga'] }], services), /Evening Yoga/);
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 120 }], services), /services/);
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 120, services: ['Private Session'] }], services), /manual approval/);
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 120, period: 'DAY', services: ['Morning Yoga'] }], services), /period/);
  assert.throws(() => validatePlans([{ name: 'Monthly', services: ['Morning Yoga'] }], services), /price/);
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 120, sessions: 0, services: ['Morning Yoga'] }], services), /sessions/);
  assert.throws(() => validatePlans([{ name: 'Trial', price: 0, recurring: true, services: ['Morning Yoga'] }], services), /free plan can't be recurring/);
});

// A stub Wix: answers each path the seed calls and records the requests in order.
// `respond(path, body)` answers a path first when it returns { status, json }.
function stubWix({ failPriceOption = false, servicePayment = () => ({ pricingPlanIds: ['plan-1'], options: { pricingPlan: true } }), respond = () => null, existing = [] } = {}) {
  const calls = [];
  let programReads = 0;
  const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace('https://www.wixapis.com', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path, body });
    const custom = respond(path, body);
    if (custom) return reply(custom.status ?? 200, custom.json);
    if (path === '/apps-installer-service/v1/app-instance/install') return reply(200, {});
    if (path === '/bookings/v1/staff-members/query') return reply(200, { staffMembers: [{ id: 'st-1', name: 'Owner', resourceId: 'res-1' }] });
    if (path === '/bookings/v2/categories/query') return reply(200, { categories: [{ id: 'cat-1', name: 'Detailing' }, { id: 'cat-2', name: 'Classes' }] });
    if (path === '/bookings/v2/services/query') return reply(200, { services: existing });
    if (path === '/bookings/v2/bulk/services/create') {
      return reply(200, { results: body.services.map((s, i) => ({ item: { id: `svc-${i + 1}`, name: s.name, type: s.type, revision: '1', schedule: { id: `sch-${i + 1}` }, payment: { fixed: { price: { currency: 'USD' } } } }, itemMetadata: { success: true } })) });
    }
    if (path === '/calendar/v3/bulk/events/create') return reply(200, { results: body.events.map(() => ({ itemMetadata: { id: 'ev', success: true } })) });
    if (path === '/pricing-plans/v3/plans/query') return reply(200, { plans: [] });
    if (path === '/pricing-plans/v3/plans') return reply(200, { plan: { id: 'plan-1', name: body.plan.name } });
    if (path.startsWith('/benefit-programs/v1/program-definitions/by-namespace-and-external-id')) {
      programReads++;
      return programReads === 1 ? reply(404, { message: 'NOT_FOUND' }) : reply(200, { programDefinition: { id: 'prog-1' } });
    }
    if (path === '/benefit-programs/v1/pool-definitions/query') return reply(200, { poolDefinitions: [] });
    if (path === '/benefit-programs/v1/pool-definitions') return reply(200, { poolDefinition: { id: 'pool-1', details: { benefits: [{ providerAppId: BOOKINGS_APP_ID, itemSetId: 'set-1' }] } } });
    if (path === '/benefit-programs/v1/bulk/items/create') return reply(200, { results: body.items.map(() => ({ itemMetadata: { success: true } })) });
    if (path === '/bookings/v1/serviceOptionsAndVariants') return failPriceOption ? reply(400, { message: 'INVALID_ARGUMENT' }) : reply(200, { serviceOptionsAndVariants: { id: 'sov-1' } });
    if (path === '/addons/v1/add-ons/query') return reply(200, { addOns: [] });
    if (path === '/addons/v1/add-ons') return reply(200, { addOn: { id: `addon-${body.addOn.name}` } });
    if (path === '/bookings/v2/services/add-on-groups/create') return reply(200, { addOnGroup: { id: 'group-1' } });
    if (path.startsWith('/site-media/v1/files/get-file-by-id')) return reply(200, { file: { id: 'media-1', url: 'https://static.wixstatic.com/media/media-1', operationStatus: 'READY' } });
    if (path.startsWith('/bookings/v2/services/')) return reply(200, { service: { revision: '3', payment: servicePayment(path.split('/').pop()) } });
    return reply(500, { message: `unexpected ${path}` });
  };
  return calls;
}

test('setupBookings: the customer-place service and the plan linked to the class, in order', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix();
  const result = await setupBookings(
    { token: 'test', siteId: 'site-1' },
    {
      services: [
        { type: 'APPOINTMENT', name: 'Full Detail', description: '…', price: 150, duration: 120, category: 'Detailing', atCustomer: true },
        { type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12, category: 'Classes', weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' } },
      ],
      plans: [{ name: 'Yoga Monthly', price: 120, sessions: 8, services: ['Morning Yoga'] }],
    },
    { planPoll: { tries: 6, delayMs: 0 } },
  );

  const installs = calls.filter((c) => c.path === '/apps-installer-service/v1/app-instance/install').map((c) => c.body.appInstance.appDefId);
  assert.deepEqual(installs, [BOOKINGS_APP_ID, PRICING_PLANS_APP_ID]);

  const created = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual(created[0].locations, [{ type: 'CUSTOMER' }]);
  assert.deepEqual(created[1].locations, [{ type: 'BUSINESS' }]);
  // At the default location: the schedule's zone, so no timeZone is sent.
  assert.equal('timeZone' in calls.find((c) => c.path === '/calendar/v3/bulk/events/create').body.events[0].event, false);

  const planCalls = calls.filter((c) => /pricing-plans|benefit-programs|^\/bookings\/v2\/services\/svc/.test(c.path)).map((c) => `${c.method ?? 'POST'} ${c.path.split('?')[0]}`);
  assert.deepEqual(planCalls, [
    'POST /pricing-plans/v3/plans/query',
    'POST /pricing-plans/v3/plans',
    'GET /benefit-programs/v1/program-definitions/by-namespace-and-external-id',
    'GET /benefit-programs/v1/program-definitions/by-namespace-and-external-id',
    'POST /benefit-programs/v1/pool-definitions/query',
    'POST /benefit-programs/v1/pool-definitions',
    'POST /benefit-programs/v1/bulk/items/create',
    'GET /bookings/v2/services/svc-2',
  ]);
  const programRead = calls.find((c) => c.path.startsWith('/benefit-programs/v1/program-definitions/'));
  assert.match(programRead.path, /externalId=plan-1&namespace=%40wix%2Fpricing-plans$/);
  const poolBody = calls.find((c) => c.path === '/benefit-programs/v1/pool-definitions').body;
  assert.deepEqual(poolBody.poolDefinition.programDefinitionIds, ['prog-1']);
  assert.equal(poolBody.poolDefinition.details.creditConfiguration.amount, '8');
  const items = calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items;
  assert.deepEqual(items.map((i) => [i.itemSetId, i.externalId, i.displayName]), [['set-1', 'svc-2', 'Morning Yoga']]);

  assert.deepEqual(result.plans, [{ name: 'Yoga Monthly', id: 'plan-1', services: ['Morning Yoga'], linked: ['Morning Yoga'], pending: [], error: null }]);
});

test('setupBookings rejects a bad plan before it calls Wix', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix();
  await assert.rejects(
    setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'CLASS', name: 'Morning Yoga', atCustomer: true }] }),
    /APPOINTMENT/,
  );
  await assert.rejects(
    setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'CLASS', name: 'Morning Yoga' }], plans: [{ name: 'Monthly', price: 50, services: ['Pilates'] }] }),
    /Pilates/,
  );
  assert.equal(calls.length, 0);
});

// Bulk Create Services results in reverse order, matched by originalIndex; `refused` names a service Wix didn't create.
const reversedResults = (refused) => (path, body) => path === '/bookings/v2/bulk/services/create' && {
  json: { results: body.services.map((s, i) => (s.name === refused
    ? { itemMetadata: { originalIndex: i, success: false, error: { code: 'INVALID_ARGUMENT' } } }
    : { item: { id: `svc-${i + 1}`, name: s.name, type: s.type, revision: '1', schedule: { id: `sch-${i + 1}` } }, itemMetadata: { id: `svc-${i + 1}`, originalIndex: i, success: true } })).reverse() },
};

test('setupBookings: a plan names the services that did not link — one not created, one that only lists the plan; results in any order', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  // svc-1 shows the plan and takes plan payments; svc-2 lists the plan but options.pricingPlan stays off; Wix refuses Pilates.
  const calls = stubWix({
    servicePayment: (id) => (id === 'svc-1' ? { pricingPlanIds: ['plan-1'], options: { pricingPlan: true } } : { pricingPlanIds: ['plan-1'], options: { pricingPlan: false } }),
    respond: reversedResults('Pilates'),
  });
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12, category: 'Classes' };
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }, { ...yoga, name: 'Pilates' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga', 'Evening Yoga', 'Pilates'] }],
  }, { planPoll: { tries: 2, delayMs: 0 } });
  assert.deepEqual(result.services.map((s) => [s.id, s.success]), [['svc-1', true], ['svc-2', true], [undefined, false]]);
  const [plan] = result.plans;
  assert.deepEqual([plan.services, plan.linked], [['Morning Yoga', 'Evening Yoga'], ['Morning Yoga']]);
  assert.match(plan.error, /not created, so not linked: Pilates/);
  assert.deepEqual(plan.pending, ['Evening Yoga']);
  assert.doesNotMatch(plan.error, /Evening Yoga/);
  assert.deepEqual(calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items.map((i) => [i.externalId, i.displayName]), [['svc-1', 'Morning Yoga'], ['svc-2', 'Evening Yoga']]);
});

// Results in reverse order, where the first request's originalIndex (0, the proto3 default) is left out.
const withoutZeroIndex = (path, body) => path === '/bookings/v2/bulk/services/create' && { results: body.services.map((s, i) => ({
  item: { id: `svc-${i + 1}`, name: s.name, type: s.type, revision: '1', schedule: { id: `sch-${i + 1}` } },
  itemMetadata: { id: `svc-${i + 1}`, ...(i ? { originalIndex: i } : {}), success: true } })).reverse() };

test('setupBookings: a result without originalIndex is the first request once another result has one', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  stubWix({ respond: (path, body) => { const r = withoutZeroIndex(path, body); return r && { json: r }; } });
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12, category: 'Classes' };
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }] });
  assert.deepEqual(result.services.map((s) => s.id), ['svc-1', 'svc-2']);
});

test('setupBookings: a refused Query Plans fails each plan in its error and the seed goes on', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ respond: (path) => path === '/pricing-plans/v3/plans/query' && { status: 403, json: { message: 'PERMISSION_DENIED' } } });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    services: [{ type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12, category: 'Classes' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga'] }],
  }, { planPoll: { tries: 1, delayMs: 0 } });
  assert.match(result.plans[0].error, /plans couldn't be read.*403/);
  assert.equal(calls.some((c) => c.path === '/pricing-plans/v3/plans'), false);
  assert.equal(result.services[0].id, 'svc-1');
});

test('a deposit is paid online only: online on, in person off (Create Service refuses a deposit with in person on)', () => {
  const options = (s) => buildService({ ...appointment, ...s }).payment.options;
  assert.deepEqual(options({ deposit: 20, payment: 'both' }), { online: true, inPerson: false, deposit: true });
  assert.deepEqual(options({ deposit: 20, payment: 'inPerson' }), { online: true, inPerson: false, deposit: true });
  assert.deepEqual(options({ deposit: 20 }), { online: true, inPerson: false, deposit: true });
  assert.deepEqual(options({ payment: 'inPerson' }), { online: false, inPerson: true, deposit: false });
  assert.deepEqual(options({ payment: 'both' }), { online: true, inPerson: true, deposit: false });
  assert.deepEqual(buildService({ ...appointment, deposit: 20, payment: 'both', price: { from: 40 } }).payment.options, { online: true, inPerson: false, deposit: true });
});

const course = { type: 'COURSE', name: 'Six Week Pottery Course', description: '…', categoryId: 'cat', price: { monthly: 120, payments: 3 }, weekly: { days: ['TUESDAY'], time: '18:00', duration: 120, start: '2027-01-05', end: '2027-02-09' } };

test('a monthly course: billing starts on the plan date in any time zone, and a missing date names the service', () => {
  const realTz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const { payment } = buildService(course);
    assert.deepEqual(payment.options, { online: true, inPerson: false });
    assert.equal(payment.subscription.recurringStartDate, '2027-01-05T00:00:00.000Z');
    assert.equal(buildService({ ...course, price: { ...course.price, firstPayment: '2027-02-01' } }).payment.subscription.recurringStartDate, '2027-02-01T00:00:00.000Z');
  } finally {
    if (realTz === undefined) delete process.env.TZ;
    else process.env.TZ = realTz;
  }
  assert.throws(() => buildService({ ...course, weekly: undefined }), /Six Week Pottery Course.*firstPayment or weekly\.start/);
  assert.throws(() => buildService({ ...course, price: { ...course.price, firstPayment: 'next month' } }), /Six Week Pottery Course/);
  // a date that doesn't exist is refused, not rolled over to the next month
  assert.throws(() => buildService({ ...course, price: { ...course.price, firstPayment: '2027-02-30' } }), /Six Week Pottery Course/);
});

test('setupBookings: a failed price option keeps the add-ons, names the service incomplete; the image takes the current revision', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ failPriceOption: true });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    services: [{
      type: 'APPOINTMENT', name: 'Hot Stone Massage', description: '…', category: 'Detailing', imageMediaId: 'media-1',
      price: { option: 'Length', choices: [{ minutes: 60, price: 95 }, { minutes: 90, price: 130 }] },
      addOns: [{ group: 'Extras', items: [{ name: 'Aromatherapy oil', price: 10 }] }],
    }],
  });
  assert.equal(result.priceOptions, 0);
  assert.equal(result.addOnGroups, 1);
  assert.deepEqual(result.incomplete, ['Hot Stone Massage']);
  assert.equal(result.optionErrors.length, 1);
  assert.equal(calls.filter((c) => c.path === '/bookings/v2/services/add-on-groups/create').length, 1);
  const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/bookings/v2/services/svc-1');
  assert.equal(patch.body.service.revision, '3');
  assert.equal(result.imagesAttached, 1);
});

// The step 4 script of api-run.md, run with the given plan against a stub wix.request.
// `respond(path, body)` answers a path first when it returns a value (or throws).
async function runApiScript(plan, { failPriceOption = false, servicePayment = () => ({ pricingPlanIds: ['plan-1'], options: { pricingPlan: true } }), respond = () => null, existing = [] } = {}) {
  const md = readFileSync(new URL('../api-run.md', import.meta.url), 'utf8');
  const code = md.match(/```javascript\n([\s\S]*?)\n```/)[1];
  const start = code.indexOf('  const plan = {');
  const end = code.indexOf('\n  };\n', start) + '\n  };\n'.length;
  assert.ok(start > 0 && end > start, 'api-run.md step 4 opens with the plan');
  const script = `${code.slice(0, start)}  const plan = ${JSON.stringify(plan)};\n${code.slice(end)}`;
  const calls = [];
  let programReads = 0;
  const wix = {
    request: async ({ method, url, body }) => {
      const path = url.replace('https://www.wixapis.com', '');
      calls.push({ method, path, body });
      const data = respond(path, body) || (() => {
        if (path === '/site-properties/v4/properties') return { properties: { paymentCurrency: 'USD' } };
        if (path === '/bookings/v1/staff-members/query') return { staffMembers: [{ name: 'Owner', resourceId: 'res-1' }] };
        if (path === '/bookings/v2/categories/query') return { categories: [] };
        if (path === '/bookings/v2/categories') return { category: { id: `cat-${body.category.name}` } };
        if (path === '/bookings/v2/services/query') return { services: existing };
        if (path === '/bookings/v2/bulk/services/create') {
          return { results: body.services.map((s, i) => ({ item: { id: `svc-${i + 1}`, name: s.name, type: s.type, revision: '1', mainSlug: { name: `s${i + 1}` }, schedule: { id: `sch-${i + 1}` } }, itemMetadata: { success: true } })) };
        }
        if (path === '/bookings/v1/serviceOptionsAndVariants') {
          if (failPriceOption) throw new Error('400 INVALID_ARGUMENT');
          return { serviceOptionsAndVariants: { id: 'sov-1' } };
        }
        if (path === '/addons/v1/add-ons/query') return { addOns: [] };
        if (path === '/addons/v1/add-ons') return { addOn: { id: `addon-${body.addOn.name}` } };
        if (path === '/bookings/v2/services/add-on-groups/create') return { addOnGroup: { id: 'group-1' } };
        if (path === '/calendar/v3/bulk/events/create') return { results: body.events.map(() => ({ itemMetadata: { success: true } })) };
        if (path === '/apps-installer-service/v1/app-instance/install') return {};
        if (path === '/pricing-plans/v3/plans/query') return { plans: [] };
        if (path === '/pricing-plans/v3/plans') return { plan: { id: 'plan-1', name: body.plan.name } };
        if (path.startsWith('/benefit-programs/v1/program-definitions/by-namespace-and-external-id')) {
          programReads++;
          if (programReads === 1) throw new Error('Wix API error (404): {"message":"NOT_FOUND"}');
          return { programDefinition: { id: 'prog-1' } };
        }
        if (path === '/benefit-programs/v1/pool-definitions/query') return { poolDefinitions: [] };
        if (path === '/benefit-programs/v1/pool-definitions') return { poolDefinition: { id: 'pool-1', details: { benefits: [{ providerAppId: BOOKINGS_APP_ID, itemSetId: 'set-1' }] } } };
        if (path === '/benefit-programs/v1/bulk/items/create') return { results: body.items.map(() => ({ itemMetadata: { success: true } })) };
        if (path.startsWith('/bookings/v2/services/') && method === 'GET') return { service: { revision: '3', payment: servicePayment(path.split('/').pop()) } };
        if (path.startsWith('/bookings/v2/services/') && method === 'PATCH') return { service: {} };
        throw new Error(`unexpected ${method} ${path}`);
      })();
      return { data };
    },
  };
  // The plan's polls wait 5 s between reads: no waiting here.
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => realTimeout(fn, 0);
  try {
    const result = await new Function('wix', 'siteId', `${script}\nreturn run();`)(wix, 'site-1');
    return { result, calls };
  } finally {
    globalThis.setTimeout = realTimeout;
  }
}

test('api-run.md: payment options and the monthly course follow the same rules as the seed', async () => {
  const { calls } = await runApiScript({ services: [
    { type: 'APPOINTMENT', name: 'Deep Tissue Massage', description: '…', price: 85, deposit: 20, payment: 'both', duration: 60 },
    { type: 'APPOINTMENT', name: 'Back Massage', description: '…', price: 60, deposit: 15, duration: 30 },
    { ...course, categoryId: undefined },
  ] });
  const services = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual(services.map((s) => s.payment.options), [
    { online: true, inPerson: false, deposit: true },
    { online: true, inPerson: false, deposit: true },
    { online: true, inPerson: false },
  ]);
  assert.equal(services[2].payment.subscription.recurringStartDate, '2027-01-05T00:00:00.000Z');
  await assert.rejects(runApiScript({ services: [{ ...course, price: { ...course.price, firstPayment: '2027-02-30' } }] }), /Six Week Pottery Course.*firstPayment or weekly\.start/);
  await assert.rejects(runApiScript({ services: [{ ...course, weekly: undefined }] }), /Six Week Pottery Course.*firstPayment or weekly\.start/);
  await assert.rejects(runApiScript({ services: [{ ...course, type: 'CLASS' }] }), /Six Week Pottery Course.*COURSE/);
});

test('api-run.md: several locations, prices by location and by time, the policy text, not bookable online; unsupported keys stop the run', async () => {
  const respond = (path, body) => {
    if (path === '/locations/v1/locations' && !body) return { locations: [{ id: 'loc-2', name: 'Harbor' }] };
    if (path === '/locations/v1/locations') return { location: { id: 'loc-1' } };
    if (path === '/bookings/v1/booking-policies') return { bookingPolicy: { id: 'pol-1' } };
    return null;
  };
  const locations = [{ name: 'Downtown', timeZone: 'America/New_York' }, { name: 'Harbor', timeZone: 'America/New_York' }];
  const { calls } = await runApiScript({ locations, services: [
    { type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', duration: 60, policyText: 'Cancel 24 hours ahead.', bookingOpensDaysBefore: 14,
      price: { option: 'Location', choices: [{ location: 'Downtown', price: 90 }, { location: 'Harbor', price: 110 }] } },
    { type: 'APPOINTMENT', name: 'Court', description: '…', duration: 60, locations: ['Downtown', 'Harbor'],
      price: { option: 'When', choices: [{ days: ['monday'], price: 20 }, { name: 'Evenings', days: ['FRIDAY'], from: '18:00', to: '22:00', price: 30 }] } },
    { type: 'APPOINTMENT', name: 'Walk-in Trim', description: '…', price: 30, duration: 30, onlineBooking: false },
  ] }, { respond });
  const [deep, court, trim] = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  for (const s of [deep, court]) assert.deepEqual(s.locations, [{ type: 'BUSINESS', business: { id: 'loc-1' } }, { type: 'BUSINESS', business: { id: 'loc-2' } }]);
  assert.deepEqual([deep.payment.varied.defaultPrice.value, deep.bookingPolicy], ['90', { id: 'pol-1' }]);
  assert.deepEqual([trim.onlineBooking.enabled, trim.payment.options], [false, { online: false, inPerson: true, deposit: false }]);
  const policy = calls.find((c) => c.path === '/bookings/v1/booking-policies').body.bookingPolicy;
  assert.deepEqual([policy.customPolicyDescription, policy.limitEarlyBookingPolicy], [{ enabled: true, description: 'Cancel 24 hours ahead.' }, { enabled: true, earliestBookingInMinutes: 20160 }]);
  const [byPlace, byTime] = calls.filter((c) => c.path === '/bookings/v1/serviceOptionsAndVariants').map((c) => c.body.serviceOptionsAndVariants);
  assert.equal(byPlace.options.values[0].type, 'LOCATION');
  assert.deepEqual(byPlace.variants.values.map((v) => [v.choices[0].businessLocationId, v.price.value]), [['loc-1', '90'], ['loc-2', '110']]);
  assert.equal(byTime.options.values[0].type, 'DATE_TIME');
  assert.deepEqual(byTime.variants.values.map((v) => v.choices[0].dateTime), [
    { ruleType: 'HOURS_AND_DAYS', hoursAndDaysRule: { days: ['MONDAY'] } },
    { ruleType: 'HOURS_AND_DAYS', name: 'Evenings', hoursAndDaysRule: { days: ['FRIDAY'], startTime: '18:00', endTime: '22:00' } },
  ]);

  const one = { type: 'APPOINTMENT', name: 'Massage', description: '…', price: 50, duration: 60 };
  await assert.rejects(runApiScript({ formFields: [{ label: 'Notes', type: 'text' }], services: [one] }), /"formFields" is not supported here; run seed-bookings\.mjs/);
  await assert.rejects(runApiScript({ services: [{ ...one, waiver: { name: 'Health waiver' } }] }), /Massage.*"waiver" is not supported here/);
  await assert.rejects(runApiScript({ services: [{ ...course, categoryId: undefined, weekly: [course.weekly, course.weekly] }] }), /list of "weekly" entries/);
  await assert.rejects(runApiScript({ locations, services: [{ ...one, type: 'COURSE', locations: ['Downtown', 'Harbor'] }] }), /COURSE is held at one location/);
  await assert.rejects(runApiScript({ services: [{ ...one, onlineBooking: false, deposit: 10 }] }), /paid in person/);
  await assert.rejects(runApiScript({ services: [{ ...one, policyText: 'x'.repeat(2501) }] }), /Massage.*policyText.*2500/);
  await assert.rejects(runApiScript({ services: [{ ...one, bookingOpensDaysBefore: -3 }] }), /Massage.*bookingOpensDaysBefore.*positive/);
});

test('api-run.md: a failed price option is reported incomplete; the image takes the current revision', async () => {
  const { result, calls } = await runApiScript({ services: [{
    type: 'APPOINTMENT', name: 'Hot Stone Massage', description: '…', imageMediaId: 'media-1',
    price: { option: 'Length', choices: [{ minutes: 60, price: 95 }, { minutes: 90, price: 130 }] },
    addOns: [{ group: 'Extras', items: [{ name: 'Aromatherapy oil', price: 10 }] }],
  }] }, { failPriceOption: true });
  assert.equal(result.priceOptions, 0);
  assert.equal(result.addOnGroups, 1);
  assert.deepEqual(result.incomplete, ['Hot Stone Massage']);
  const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/bookings/v2/services/svc-1');
  assert.equal(patch.body.service.revision, '3');
  assert.equal(result.images, 1);
});

test('api-run.md: the customer-place service and the plan linked to the class, like the seed', async () => {
  const { result, calls } = await runApiScript({
    services: [
      { type: 'APPOINTMENT', name: 'Full Detail', description: '…', price: 150, duration: 120, category: 'Detailing', atCustomer: true },
      { type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12, category: 'Classes', weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' } },
    ],
    plans: [{ name: 'Yoga Monthly', price: 120, sessions: 8, services: ['Morning Yoga'] }],
  });
  const created = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual(created.map((s) => s.locations), [[{ type: 'CUSTOMER' }], [{ type: 'BUSINESS' }]]);
  const { calls: both } = await runApiScript({ locations: [{ name: 'Garage', timeZone: 'UTC' }], services: [{ type: 'APPOINTMENT', name: 'Home Detail', atCustomer: true, location: 'Garage' }] },
    { respond: (path) => (path === '/locations/v1/locations' ? { locations: [{ id: 'loc-1', name: 'Garage' }] } : null) });
  assert.deepEqual(both.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services[0].locations, [{ type: 'BUSINESS', business: { id: 'loc-1' } }, { type: 'CUSTOMER' }]);
  const install = calls.find((c) => c.path === '/apps-installer-service/v1/app-instance/install').body;
  assert.deepEqual([install.tenant.id, install.appInstance.appDefId], ['site-1', PRICING_PLANS_APP_ID]);
  const planBody = calls.find((c) => c.path === '/pricing-plans/v3/plans').body.plan;
  assert.equal('status' in planBody, false);
  assert.deepEqual(planBody.pricingVariants[0].billingTerms, { startType: 'ON_PURCHASE', billingCycle: { period: 'MONTH', count: 1 }, endType: 'UNTIL_CANCELLED' });
  assert.match(calls.find((c) => c.path.startsWith('/benefit-programs/v1/program-definitions/')).path, /externalId=plan-1&namespace=%40wix%2Fpricing-plans$/);
  const pool = calls.find((c) => c.path === '/benefit-programs/v1/pool-definitions').body.poolDefinition;
  assert.deepEqual([pool.programDefinitionIds, pool.details.benefits[0].price, pool.details.creditConfiguration.amount], [['prog-1'], '1', '8']);
  const items = calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items;
  assert.deepEqual(items.map((i) => [i.itemSetId, i.externalId, i.displayName]), [['set-1', 'svc-2', 'Morning Yoga']]);
  assert.deepEqual(result.plans, [{ name: 'Yoga Monthly', id: 'plan-1', services: ['Morning Yoga'], linked: ['Morning Yoga'], pending: [], error: null }]);
});

test('api-run.md: a free plan is one period with no credit price; a link the service only half shows is named', async () => {
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12 };
  const { result, calls } = await runApiScript({
    services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }],
    plans: [{ name: 'Trial', price: 0, services: ['Morning Yoga', 'Evening Yoga'] }],
  }, { servicePayment: (id) => (id === 'svc-1' ? { pricingPlanIds: ['plan-1'], options: { pricingPlan: true } } : { pricingPlanIds: ['plan-1'] }) });
  const plan = calls.find((c) => c.path === '/pricing-plans/v3/plans').body.plan;
  assert.deepEqual(plan.purchaseLimits, [{ type: 'PER_MEMBER_LIFETIME', maxCount: 1 }]);
  assert.equal('maxPurchasesPerBuyer' in plan, false);
  assert.equal(plan.pricingVariants[0].billingTerms.endType, 'CYCLES_COMPLETED');
  const benefit = calls.find((c) => c.path === '/benefit-programs/v1/pool-definitions').body.poolDefinition.details.benefits[0];
  assert.equal('price' in benefit, false);
  assert.deepEqual(result.plans[0].linked, ['Morning Yoga']);
  assert.deepEqual(result.plans[0].pending, ['Evening Yoga']);
  assert.equal(result.plans[0].error, null);
});

test('api-run.md: plan mistakes stop the run before any call', async () => {
  for (const [plan, message] of [
    [{ services: [{ type: 'APPOINTMENT', name: 'Home Detail', atCustomer: true, location: 'Garage' }] }, /Home Detail.*Garage.*locations/],
    [{ services: [{ type: 'CLASS', name: 'Morning Yoga', atCustomer: true }] }, /APPOINTMENT/],
    [{ services: [{ type: 'CLASS', name: 'Morning Yoga' }], plans: [{ name: 'Trial', price: 0, recurring: true, services: ['Morning Yoga'] }] }, /free plan can't be recurring/],
    [{ services: [{ type: 'CLASS', name: 'Morning Yoga' }], plans: [{ name: 'Monthly', price: 50, services: ['Pilates'] }] }, /Pilates/],
  ]) {
    await assert.rejects(runApiScript(plan), message);
  }
});

test('api-run.md: results in reverse order go to their own services; a service with no id is named in the plan, not linked', async () => {
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12 };
  const noId = (path, body) => path === '/bookings/v2/bulk/services/create' && { results: body.services.map((s, i) => (s.name === 'Pilates'
    ? { item: { name: s.name, type: s.type }, itemMetadata: { originalIndex: i, success: true } }
    : { item: { id: `svc-${i + 1}`, name: s.name, type: s.type, mainSlug: { name: `s${i + 1}` }, schedule: { id: `sch-${i + 1}` } }, itemMetadata: { originalIndex: i, success: true } })).reverse() };
  const { result, calls } = await runApiScript({
    services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }, { ...yoga, name: 'Pilates' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga', 'Pilates'] }],
  }, { respond: noId });
  assert.deepEqual(result.services.map((s) => [s.id, s.name]), [['svc-2', 'Evening Yoga'], ['svc-1', 'Morning Yoga']]);
  assert.deepEqual(result.failed.map((f) => f.name), ['Pilates']);
  const items = calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items;
  assert.deepEqual(items.map((i) => [i.externalId, i.displayName]), [['svc-1', 'Morning Yoga']]);
  assert.deepEqual(result.plans[0].linked, ['Morning Yoga']);
  assert.match(result.plans[0].error, /not created, so not linked: Pilates/);
});

test('api-run.md: a refused Query Plans fails each plan in its error; images and the result still come', async () => {
  const { result, calls } = await runApiScript({
    services: [{ type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12, imageMediaId: 'media-1' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga'] }, { name: 'Trial', price: 0, services: ['Morning Yoga'] }],
  }, { respond: (path) => { if (path === '/pricing-plans/v3/plans/query') throw new Error('403 PERMISSION_DENIED'); return null; } });
  assert.deepEqual(result.plans.map((p) => p.error), ["the plans couldn't be read: 403 PERMISSION_DENIED", "the plans couldn't be read: 403 PERMISSION_DENIED"]);
  assert.equal(calls.some((c) => c.path === '/pricing-plans/v3/plans'), false);
  assert.equal(result.images, 1);
});

test('api-run.md: a result without originalIndex is the first request once another result has one', async () => {
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12 };
  const { calls } = await runApiScript({
    services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga'] }],
  }, { respond: withoutZeroIndex });
  const items = calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items;
  assert.deepEqual(items.map((i) => [i.externalId, i.displayName]), [['svc-1', 'Morning Yoga']]);
});

test('api-run.md: a result with only the service id is read back for its schedule and slug; sessions it can\'t schedule are named', async () => {
  const yoga = { type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12,
    weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' } };
  const idOnly = (path, body) => path === '/bookings/v2/bulk/services/create' && { results: body.services.map((s, i) => ({ itemMetadata: { id: `svc-${i + 1}`, originalIndex: i, success: true } })) };
  const service = { id: 'svc-1', name: 'Morning Yoga', type: 'CLASS', mainSlug: { name: 'morning-yoga' }, schedule: { id: 'sch-1' } };
  const { result, calls } = await runApiScript({ services: [yoga] }, { respond: (path, body) => idOnly(path, body) || (path === '/bookings/v2/services/svc-1' ? { service } : null) });
  assert.deepEqual(result.services, [{ id: 'svc-1', name: 'Morning Yoga', slug: 'morning-yoga', type: 'CLASS' }]);
  assert.equal(calls.find((c) => c.path === '/calendar/v3/bulk/events/create').body.events[0].event.scheduleId, 'sch-1');
  assert.deepEqual([result.sessions, result.failed], [1, []]);

  const { result: unread, calls: unreadCalls } = await runApiScript({ services: [yoga] }, { respond: (path, body) => {
    if (path === '/bookings/v2/services/svc-1') throw new Error('500 INTERNAL');
    return idOnly(path, body);
  } });
  assert.equal(unread.services[0].id, 'svc-1');
  assert.equal(unread.sessions, 0);
  assert.equal(unreadCalls.some((c) => c.path === '/calendar/v3/bulk/events/create'), false);
  assert.deepEqual(unread.failed.map((f) => f.name), ['Morning Yoga']);
  assert.match(unread.failed[0].sessions, /sessions were not added/);

  const { result: noId, calls: noIdCalls } = await runApiScript({ services: [yoga] }, { respond: (path, body) => idOnly(path, body)
    || (path === '/bookings/v2/services/svc-1' ? { service: { ...service, schedule: {} } } : null) });
  assert.equal(noIdCalls.some((c) => c.path === '/calendar/v3/bulk/events/create'), false);
  assert.deepEqual([noId.sessions, noId.failed.map((f) => f.name)], [0, ['Morning Yoga']]);
});

test('api-run.md: a plan whose only service was not created names it', async () => {
  const refused = (path, body) => path === '/bookings/v2/bulk/services/create' && { results: body.services.map((s, i) => ({ itemMetadata: { originalIndex: i, success: false, error: { code: 'INVALID_ARGUMENT' } } })) };
  const { result } = await runApiScript({
    services: [{ type: 'CLASS', name: 'Pilates', description: '…', price: 20, capacity: 12 }],
    plans: [{ name: 'Monthly', price: 50, services: ['Pilates'] }],
  }, { respond: refused });
  assert.match(result.plans[0].error, /none of its services was created: Pilates/);
});

test('api-run.md: only a 404 status waits for the program definition; a 403 that quotes "404" stops the plan', async () => {
  const plan = { services: [{ type: 'CLASS', name: 'Morning Yoga', description: '…', price: 20, capacity: 12 }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga'] }] };
  const programPath = (path) => path.startsWith('/benefit-programs/v1/program-definitions/');
  for (const error of [
    Object.assign(new Error('Request failed: no access to 4040a1b2-0404-4404-8404-404040404040 (NOT_FOUND in scope)'), { status: 403 }),
    new Error('Wix API error (403): PERMISSION_DENIED 4040a1b2-0404-4404-8404-404040404040 -> NOT_FOUND 404'),
  ]) {
    const { result, calls } = await runApiScript(plan, { respond: (path) => { if (programPath(path)) throw error; return null; } });
    assert.equal(calls.filter((c) => programPath(c.path)).length, 1);
    assert.equal(result.plans[0].error, error.message);
  }
  let reads = 0;
  const { result } = await runApiScript(plan, { respond: (path) => {
    if (!programPath(path)) return null;
    if (++reads === 1) throw new Error('Wix API error (404): {"message":"Program definition not found"}');
    return { programDefinition: { id: 'prog-1' } };
  } });
  assert.equal(reads, 2);
  assert.equal(result.plans[0].error, null);
});

test('setupBookings: a service the site already has is reused, not created again; its plan is still linked', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const yoga = { type: 'CLASS', description: '…', price: 20, capacity: 12, category: 'Classes', weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' },
    addOns: [{ group: 'Extras', items: [{ name: 'Mat', price: 5 }] }] };
  const calls = stubWix({ existing: [{ id: 'old-1', name: 'Morning Yoga', type: 'CLASS', revision: '4', mainSlug: { name: 'morning-yoga' }, schedule: { id: 'old-sch' } }] });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    services: [{ ...yoga, name: 'Morning Yoga' }, { ...yoga, name: 'Evening Yoga' }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga', 'Evening Yoga'] }],
  }, { planPoll: { tries: 6, delayMs: 0 } });
  // Only the new service is created, and only it gets sessions and add-ons.
  assert.deepEqual(calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services.map((s) => s.name), ['Evening Yoga']);
  assert.deepEqual(result.services.map((s) => [s.id, !!s.existing]), [['old-1', true], ['svc-1', false]]);
  assert.deepEqual(result.preexisting, ['Morning Yoga']);
  assert.deepEqual(calls.filter((c) => c.path === '/calendar/v3/bulk/events/create').flatMap((c) => c.body.events.map((e) => e.event.scheduleId)), ['sch-1']);
  assert.equal(calls.filter((c) => c.path === '/bookings/v2/services/add-on-groups/create').length, 1);
  // Both are items of the plan: a second run links what the first could not.
  assert.deepEqual(calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items.map((i) => i.externalId), ['old-1', 'svc-1']);
});

test('setupBookings: a second run with the same plan creates no service', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ existing: [{ id: 'old-1', name: 'Full Detail', type: 'APPOINTMENT', mainSlug: { name: 'full-detail' } }] });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'APPOINTMENT', name: 'Full Detail', description: '…', price: 150, duration: 120, category: 'Detailing' }] });
  // No create call at all: Wix answers 400 to an empty list.
  assert.equal(calls.some((c) => c.path === '/bookings/v2/bulk/services/create'), false);
  assert.deepEqual([result.services[0].id, result.preexisting], ['old-1', ['Full Detail']]);
});

test('api-run.md: a service the site already has is reused, and the function can run twice', async () => {
  const { result, calls } = await runApiScript({
    services: [{ type: 'CLASS', name: 'Morning Yoga', price: 20, capacity: 12 }, { type: 'CLASS', name: 'Evening Yoga', price: 20, capacity: 12 }],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Morning Yoga', 'Evening Yoga'] }],
  }, { existing: [{ id: 'old-1', name: 'Morning Yoga', type: 'CLASS', mainSlug: { name: 'morning-yoga' }, schedule: { id: 'old-sch' } }] });
  assert.deepEqual(calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services.map((s) => s.name), ['Evening Yoga']);
  assert.deepEqual(result.preexisting, ['Morning Yoga']);
  assert.deepEqual(calls.find((c) => c.path === '/benefit-programs/v1/bulk/items/create').body.items.map((i) => i.externalId).sort(), ['old-1', 'svc-1']);

  // A reused service gets no policy: one made for it would be attached to nothing.
  const rerun = await runApiScript({ services: [{ type: 'CLASS', name: 'Morning Yoga', price: 20, capacity: 12, policyText: 'Cancel 24 hours ahead.', waitlist: 2 }] },
    { existing: [{ id: 'old-1', name: 'Morning Yoga', type: 'CLASS', mainSlug: { name: 'morning-yoga' }, schedule: { id: 'old-sch' } }] });
  assert.equal(rerun.calls.some((c) => c.path === '/bookings/v1/booking-policies'), false);
});

// ---- several locations, price by location / day and time, policy, online booking, forms ----------------

const ids = () => { let n = 0; return () => `id-${++n}`; };

test('a service at several locations: one BUSINESS entry each, from locations or from a price by location', () => {
  assert.deepEqual(serviceLocationNames({ locations: ['Downtown', 'Harbor'] }), ['Downtown', 'Harbor']);
  assert.deepEqual(serviceLocationNames({ location: 'Downtown' }), ['Downtown']);
  const byLocation = { price: { option: 'Location', choices: [{ location: 'Downtown', price: 90 }, { location: 'Harbor', price: 110 }] } };
  assert.deepEqual(serviceLocationNames(byLocation), ['Downtown', 'Harbor']);
  assert.deepEqual(serviceLocationNames({ ...byLocation, locations: ['Harbor', 'Uptown'] }), ['Harbor', 'Uptown', 'Downtown']);
  assert.deepEqual(buildService({ ...appointment, locations: ['Downtown', 'Harbor'], locationIds: ['loc-1', 'loc-2'] }).locations, [
    { type: 'BUSINESS', business: { id: 'loc-1' } },
    { type: 'BUSINESS', business: { id: 'loc-2' } },
  ]);
  assert.deepEqual(buildService({ ...appointment, locations: ['Downtown', 'Harbor'], locationIds: ['loc-1', 'loc-2'], atCustomer: true }).locations, [
    { type: 'BUSINESS', business: { id: 'loc-1' } },
    { type: 'BUSINESS', business: { id: 'loc-2' } },
    { type: 'CUSTOMER' },
  ]);
  // A price by location is VARIED, from the lowest choice.
  const { payment } = buildService({ ...appointment, ...byLocation, locationIds: ['loc-1', 'loc-2'] });
  assert.equal(payment.rateType, 'VARIED');
  assert.deepEqual([payment.varied.defaultPrice.value, payment.varied.minPrice.value, payment.varied.maxPrice.value], ['90', '90', '110']);
});

test('a price by location is a LOCATION option, one variant per business location', () => {
  const s = { name: 'Massage', price: { option: 'Location', choices: [{ location: 'Downtown', price: 90 }, { location: 'Harbor', price: 110 }] } };
  const body = buildPriceOption('svc-1', s, 'USD', { locationIdByName: new Map([['Downtown', 'loc-1'], ['Harbor', 'loc-2']]), optionId: 'opt-1' });
  assert.deepEqual(body, { serviceOptionsAndVariants: {
    serviceId: 'svc-1',
    options: { values: [{ id: 'opt-1', type: 'LOCATION' }] },
    variants: { values: [
      { choices: [{ optionId: 'opt-1', businessLocationId: 'loc-1' }], price: { value: '90', currency: 'USD' } },
      { choices: [{ optionId: 'opt-1', businessLocationId: 'loc-2' }], price: { value: '110', currency: 'USD' } },
    ] },
  } });
  assert.throws(() => buildPriceOption('svc-1', s, 'USD', { locationIdByName: new Map([['Downtown', 'loc-1']]) }), /Massage.*Harbor.*locations/);
});

test('a price by day and time is a DATE_TIME option with an HOURS_AND_DAYS rule per choice', () => {
  const s = { name: 'Court rental', price: { option: 'Weekday or weekend', choices: [
    { name: 'Weekdays', days: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'], price: 120 },
    { name: 'Weekend evenings', days: ['saturday', 'SUNDAY'], from: '18:00', to: '22:00', price: 140 },
  ] } };
  const body = buildPriceOption('svc-1', s, 'EUR', { optionId: 'opt-1' }).serviceOptionsAndVariants;
  assert.deepEqual(body.options.values, [{ id: 'opt-1', type: 'DATE_TIME' }]);
  assert.deepEqual(body.variants.values, [
    { choices: [{ optionId: 'opt-1', dateTime: { ruleType: 'HOURS_AND_DAYS', name: 'Weekdays', hoursAndDaysRule: { days: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] } } }], price: { value: '120', currency: 'EUR' } },
    { choices: [{ optionId: 'opt-1', dateTime: { ruleType: 'HOURS_AND_DAYS', name: 'Weekend evenings', hoursAndDaysRule: { days: ['SATURDAY', 'SUNDAY'], startTime: '18:00', endTime: '22:00' } } }], price: { value: '140', currency: 'EUR' } },
  ]);
  // A choice with days and no name is still a choice.
  const unnamed = buildPriceOption('svc-1', { name: 'Court', price: { option: 'When', choices: [{ days: ['MONDAY'], price: 10 }, { days: ['SUNDAY'], price: 15 }] } }, 'EUR', { optionId: 'opt-1' }).serviceOptionsAndVariants;
  assert.deepEqual(unnamed.variants.values.map((v) => [v.choices[0].dateTime.hoursAndDaysRule.days, v.price.value]), [[['MONDAY'], '10'], [['SUNDAY'], '15']]);
  // Choices named by text stay a CUSTOM option.
  assert.equal(buildPriceOption('svc-1', { name: 'Haircut', price: { option: 'Length', choices: [{ name: 'Short', price: 40 }] } }, 'USD').serviceOptionsAndVariants.options.values[0].type, 'CUSTOM');
  assert.throws(() => validateService({ ...s, price: { ...s.price, choices: [{ name: 'Funday', days: ['FUNDAY'], price: 1 }] } }), /unknown day "FUNDAY"/);
  assert.throws(() => validateService({ ...s, price: { ...s.price, choices: [{ name: 'Mornings', days: ['MONDAY'], to: '12:00', price: 1 }] } }), /needs both "from" and "to"/);
  assert.throws(() => validateService({ ...s, price: { ...s.price, choices: [{ name: 'Late', days: ['MONDAY'], from: '6pm', price: 1 }] } }), /HH:mm/);
});

test('a price by group size is a NUMBER_OF_PARTICIPANTS option with a participant range per choice', () => {
  const s = { type: 'CLASS', name: 'Yoga', price: { option: 'Group size', choices: [
    { name: 'Small group', minParticipants: 1, maxParticipants: 3, price: 30 },
    { minParticipants: 4, price: 25 },
  ] } };
  const body = buildPriceOption('svc-1', s, 'USD', { optionId: 'opt-1' }).serviceOptionsAndVariants;
  assert.deepEqual(body.options.values, [{ id: 'opt-1', type: 'NUMBER_OF_PARTICIPANTS' }]);
  assert.deepEqual(body.variants.values, [
    { choices: [{ optionId: 'opt-1', participantRange: { minParticipants: 1, maxParticipants: 3, name: 'Small group' } }], price: { value: '30', currency: 'USD' } },
    { choices: [{ optionId: 'opt-1', participantRange: { minParticipants: 4, maxParticipants: 999 } }], price: { value: '25', currency: 'USD' } },
  ]);
  // The service is VARIED from the lowest range price.
  assert.deepEqual(buildService({ ...s, categoryId: 'cat', capacity: 10 }).payment.varied.defaultPrice, { value: '25', currency: 'USD' });
  assert.doesNotThrow(() => validateService(s));
  assert.throws(() => validateService({ ...s, price: { ...s.price, choices: [{ name: 'Big', minParticipants: 0, price: 1 }] } }), /Big.*whole numbers from 1 to 999/);
  assert.throws(() => validateService({ ...s, price: { ...s.price, choices: [{ name: 'Odd', minParticipants: 5, maxParticipants: 3, price: 1 }] } }), /Odd.*maxParticipants below minParticipants/);
  assert.throws(() => validateService({ ...s, type: 'APPOINTMENT' }), /Yoga.*group size is for a CLASS or a COURSE/);
});

test('api-run.md: a price by group size, like the seed; a bad range or an appointment stops the run', async () => {
  const yoga = { type: 'CLASS', name: 'Yoga', description: '…', capacity: 10, weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' },
    price: { option: 'Group size', choices: [{ name: 'Small group', minParticipants: 1, maxParticipants: 3, price: 30 }, { minParticipants: 4, price: 25 }] } };
  const { calls } = await runApiScript({ services: [yoga] });
  const option = calls.find((c) => c.path === '/bookings/v1/serviceOptionsAndVariants').body.serviceOptionsAndVariants;
  assert.equal(option.options.values[0].type, 'NUMBER_OF_PARTICIPANTS');
  assert.deepEqual(option.variants.values.map((v) => [v.choices[0].participantRange, v.price.value]), [
    [{ minParticipants: 1, maxParticipants: 3, name: 'Small group' }, '30'],
    [{ minParticipants: 4, maxParticipants: 999 }, '25'],
  ]);
  await assert.rejects(runApiScript({ services: [{ ...yoga, price: { option: 'Group size', choices: [{ minParticipants: 4, maxParticipants: 2, price: 1 }] } }] }), /Yoga.*group size needs minParticipants/);
  await assert.rejects(runApiScript({ services: [{ ...yoga, type: 'APPOINTMENT', duration: 60, weekly: undefined }] }), /Yoga.*group size is for a CLASS or a COURSE/);
});

test('the booking policy: policy text, booking opens N days before, the waiver as an intake form', () => {
  const s = { name: 'Deep Tissue', policyText: 'Cancel at least 24 hours ahead.', bookingOpensDaysBefore: 14, waiver: { name: 'Health waiver', required: true } };
  assert.equal(needsOwnPolicy(s), true);
  assert.equal(needsOwnPolicy({ name: 'Plain' }), false);
  assert.deepEqual(buildBookingPolicy(s, { intakeFormId: 'form-9' }), {
    name: 'Deep Tissue policy',
    customPolicyDescription: { enabled: true, description: 'Cancel at least 24 hours ahead.' },
    limitEarlyBookingPolicy: { enabled: true, earliestBookingInMinutes: 20160 },
    intakeFormPolicy: { enabled: true, formId: 'form-9', timing: 'BEFORE_BOOKING', completionRequirement: 'REQUIRED_BEFORE_BOOKING' },
  });
  assert.equal(buildBookingPolicy({ ...s, waiver: { name: 'Health waiver', required: false } }, { intakeFormId: 'form-9' }).intakeFormPolicy.completionRequirement, 'OPTIONAL');
  // No intake form id (the waiver form failed): no intakeFormPolicy.
  assert.equal('intakeFormPolicy' in buildBookingPolicy(s), false);
  assert.deepEqual(buildBookingPolicy({ name: 'Yoga', waitlist: 4, maxParticipants: 3 }), { name: 'Yoga policy', waitlistPolicy: { enabled: true, capacity: 4, reservationTimeInMinutes: 10 }, participantsPolicy: { maxParticipantsPerBooking: 3 } });
  assert.throws(() => validateService({ name: 'X', bookingOpensDaysBefore: 0 }), /bookingOpensDaysBefore/);
  // reschedule: true lets clients move their booking (Wix's default is off); it alone gives a policy.
  assert.equal(needsOwnPolicy({ name: 'Private', reschedule: true }), true);
  assert.equal(needsOwnPolicy({ name: 'Private', reschedule: false }), false);
  assert.deepEqual(buildBookingPolicy({ name: 'Private', reschedule: true }), { name: 'Private policy', reschedulePolicy: { enabled: true, limitLatestReschedule: false, latestRescheduleInMinutes: 1440 } });
  assert.throws(() => validateService({ name: 'X', reschedule: 'yes' }), /reschedule is true/);
  assert.throws(() => validateService({ name: 'X', policyText: 'x'.repeat(2501) }), /policyText/);
  assert.throws(() => validateService({ name: 'X', waiver: { required: true } }), /waiver needs a name/);
});

test('onlineBooking: false is not bookable online and paid in person; a deposit or monthly price is refused', () => {
  const out = buildService({ ...appointment, onlineBooking: false });
  assert.equal(out.onlineBooking.enabled, false);
  assert.deepEqual(out.payment.options, { online: false, inPerson: true, deposit: false });
  assert.equal(buildService(appointment).onlineBooking.enabled, true);
  assert.throws(() => buildService({ ...appointment, onlineBooking: false, deposit: 20 }), /deposit/);
  assert.throws(() => validateService({ ...appointment, onlineBooking: false, deposit: 20 }), /deposit/);
  assert.throws(() => validateService({ ...course, onlineBooking: false }), /monthly/);
  // The booking form id goes on the service.
  assert.deepEqual(buildService({ ...appointment, formId: 'form-1' }).form, { id: 'form-1' });
  assert.equal('form' in buildService(appointment), false);
});

test('each booking form field type is the identifier / inputType / componentType "About Form Fields" lists', () => {
  const field = (f) => buildFormField(f, { newId: ids() });
  const date = field({ label: 'Date of birth', type: 'date', required: true });
  assert.equal(date.id, 'id-1');
  assert.match(date.inputOptions.target, /^date_of_birth_[0-9a-f]{4}$/);
  assert.deepEqual({ ...date, inputOptions: { ...date.inputOptions, target: 'T' } }, { id: 'id-1', identifier: 'DATE_INPUT', fieldType: 'INPUT', inputOptions: {
    target: 'T', required: true, inputType: 'STRING',
    stringOptions: { validation: { format: 'DATE' }, componentType: 'DATE_INPUT', dateInputOptions: { label: 'Date of birth', showLabel: true } },
  } });
  const checkbox = field({ label: 'First visit?', type: 'checkbox' });
  assert.deepEqual([checkbox.identifier, checkbox.inputOptions.inputType, checkbox.inputOptions.booleanOptions.componentType], ['CHECKBOX', 'BOOLEAN', 'CHECKBOX']);
  assert.equal('required' in checkbox.inputOptions, false);
  assert.equal(checkbox.inputOptions.booleanOptions.checkboxOptions.label.nodes[0].nodes[0].textData.text, 'First visit?');
  assert.deepEqual(checkbox.inputOptions.booleanOptions.validation, {});
  // A required checkbox must be ticked: the boolean enum [true] (required alone accepts false).
  const consent = field({ label: 'I accept the waiver', type: 'checkbox', required: true });
  assert.deepEqual([consent.inputOptions.required, consent.inputOptions.booleanOptions.validation], [true, { enum: [true] }]);
  // A target starts with a letter and never has "__", even when the label starts with a digit or the cut ends on "_".
  assert.match(field({ label: '2nd phone', type: 'text' }).inputOptions.target, /^f_2nd_phone_[0-9a-f]{4}$/);
  const cut = field({ label: `${'a'.repeat(39)} b`, type: 'text' }).inputOptions.target;
  assert.match(cut, /^a{39}_[0-9a-f]{4}$/);
  const dropdown = buildFormField({ label: 'How did you hear about us?', type: 'dropdown', options: ['Instagram', 'A friend'] }, { newId: ids() });
  assert.deepEqual(dropdown.inputOptions.stringOptions, { validation: { enum: ['Instagram', 'A friend'] }, componentType: 'DROPDOWN', dropdownOptions: {
    label: 'How did you hear about us?', showLabel: true, options: [{ id: 'id-1', label: 'Instagram', value: 'Instagram' }, { id: 'id-2', label: 'A friend', value: 'A friend' }],
  } });
  const multi = buildFormField({ label: 'Focus areas', type: 'multiselect', options: ['Back', 'Neck'] }, { newId: ids() });
  assert.deepEqual([multi.identifier, multi.inputOptions.inputType], ['CHECKBOX_GROUP', 'ARRAY']);
  assert.deepEqual(multi.inputOptions.arrayOptions, { validation: { items: { itemType: 'STRING', stringOptions: { enum: ['Back', 'Neck'] } } }, componentType: 'CHECKBOX_GROUP', checkboxGroupOptions: {
    label: 'Focus areas', showLabel: true, numberOfColumns: 'ONE', options: [{ id: 'id-1', label: 'Back', value: 'Back' }, { id: 'id-2', label: 'Neck', value: 'Neck' }],
  } });
  const radio = field({ label: 'Pressure', type: 'radio', options: ['Light', 'Firm'] });
  assert.deepEqual([radio.identifier, radio.inputOptions.stringOptions.componentType, radio.inputOptions.stringOptions.validation], ['RADIO_GROUP', 'RADIO_GROUP', { enum: ['Light', 'Firm'] }]);
  assert.equal(radio.inputOptions.stringOptions.radioGroupOptions.options.length, 2);
  const long = field({ label: 'Anything we should know?', type: 'longtext' });
  assert.deepEqual([long.identifier, long.inputOptions.stringOptions.componentType, long.inputOptions.stringOptions.textInputOptions.label], ['TEXT_AREA', 'TEXT_INPUT', 'Anything we should know?']);
  const text = field({ label: 'Emergency contact', type: 'text' });
  assert.deepEqual([text.identifier, text.inputOptions.stringOptions.componentType, text.inputOptions.stringOptions.validation], ['TEXT_INPUT', 'TEXT_INPUT', {}]);
  const number = field({ label: 'Shoe size', type: 'number' });
  assert.deepEqual([number.identifier, number.inputOptions.inputType, number.inputOptions.numberOptions.componentType, 'numberInputOptions' in number.inputOptions.numberOptions], ['NUMBER_INPUT', 'NUMBER', 'NUMBER_INPUT', true]);
  // The label reads back from every type, the checkbox's rich label included.
  assert.deepEqual([date, checkbox, dropdown, multi, radio, long, text, number].map(formFieldLabel), ['Date of birth', 'First visit?', 'How did you hear about us?', 'Focus areas', 'Pressure', 'Anything we should know?', 'Emergency contact', 'Shoe size']);
  assert.throws(() => validateFormFields([{ label: 'Photo', type: 'file' }]), /type must be one of/);
  assert.throws(() => validateFormFields([{ label: 'Source', type: 'dropdown' }]), /needs "options"/);
  assert.throws(() => validateFormFields([{ label: 'A', type: 'text' }, { label: 'A', type: 'longtext' }]), /listed twice/);
  assert.throws(() => validateFormFields([{ type: 'text' }]), /label/);
});

test('the booking form update appends only missing labels, keeps every field and places each new one above the submit button', () => {
  const existing = buildFormField({ label: 'First visit?', type: 'checkbox' }, { newId: () => 'old-1' });
  const form = {
    id: 'form-1', revision: '3', name: 'Booking Form', namespace: 'wix.bookings.v2.bookings',
    formFields: [existing, { id: 'submit-1', identifier: 'SUBMIT_BUTTON', fieldType: 'DISPLAY' }],
    steps: [{ id: 'step-1', layout: { large: { columns: 12, items: [{ fieldId: 'old-1', row: 0, column: 0, width: 12, height: 1 }, { fieldId: 'submit-1', row: 1, column: 0, width: 12, height: 1 }] }, small: { items: [{ fieldId: 'old-1', row: 0, column: 0, width: 4, height: 1 }, { fieldId: 'submit-1', row: 1, column: 0, width: 4, height: 1 }] } } }],
  };
  const fields = [{ label: 'First visit?', type: 'checkbox' }, { label: 'Date of birth', type: 'date', required: true }, { label: 'Notes', type: 'longtext' }];
  const { form: next, added } = buildBookingFormUpdate(form, fields, { newId: ids() });
  assert.deepEqual(added, ['Date of birth', 'Notes']);
  // Only the writable v4 keys: no namespace, no legacy fields / deletedFields.
  assert.deepEqual(Object.keys(next).sort(), ['formFields', 'id', 'name', 'revision', 'steps']);
  assert.deepEqual([next.id, next.revision, next.name], ['form-1', '3', 'Booking form (custom fields)']);
  assert.deepEqual(next.formFields.map((f) => f.id), ['old-1', 'submit-1', 'id-1', 'id-2']);
  const rows = (bp) => Object.fromEntries(next.steps[0].layout[bp].items.map((it) => [it.fieldId, [it.row, it.width]]));
  assert.deepEqual(rows('large'), { 'old-1': [0, 12], 'submit-1': [3, 12], 'id-1': [1, 12], 'id-2': [2, 12] });
  assert.deepEqual(rows('small'), { 'old-1': [0, 4], 'submit-1': [3, 4], 'id-1': [1, 12], 'id-2': [2, 12] });
  // The input form is not changed, and a form that has every label (and the seed's name) needs no update.
  assert.equal(form.steps[0].layout.large.items.length, 2);
  assert.equal(buildBookingFormUpdate({ ...next }, fields), null);
});

test('the waiver is an intake form: first name, email and signature, each pii and required, all in the layout', () => {
  const { form } = buildWaiverForm({ name: 'Health waiver', required: true }, { newId: ids() });
  assert.deepEqual([form.name, form.namespace], ['Health waiver', 'wix.waivers.forms']);
  assert.deepEqual(form.formFields.map((f) => f.identifier), ['CONTACTS_FIRST_NAME', 'CONTACTS_EMAIL', 'SIGNATURE', 'SUBMIT_BUTTON']);
  for (const f of form.formFields.slice(0, 3)) assert.deepEqual([f.fieldType, f.inputOptions.pii, f.inputOptions.required], ['INPUT', true, true]);
  const [first, email, signature] = form.formFields;
  assert.deepEqual(first.inputOptions.contactMapping, { contactField: 'FIRST_NAME' });
  assert.deepEqual(email.inputOptions.contactMapping, { contactField: 'EMAIL', emailInfo: { tag: 'UNTAGGED' } });
  assert.deepEqual(email.inputOptions.stringOptions.validation, { format: 'EMAIL' });
  assert.deepEqual(signature.inputOptions.inputType, 'WIX_FILE');
  assert.deepEqual(signature.inputOptions.wixFileOptions, { componentType: 'SIGNATURE', validation: { uploadFileFormats: ['IMAGE'], fileLimit: 1 }, signatureOptions: { label: 'Signature', showLabel: true, imageUploadEnabled: false } });
  assert.deepEqual(form.steps[0].layout.large.items.map((it) => [it.fieldId, it.row]), form.formFields.map((f, i) => [f.id, i]));
});

// The form and location paths the stub Wix answers for the setupBookings case below.
const formsWix = ({ waiverExists = false, bookingFormExists = false, failWaiver = false, failIntakePolicy = false } = {}) => (path, body) => {
  if (path === '/locations/v1/locations' && !body) return { json: { locations: [{ id: 'loc-0', name: 'Main', default: true, timeZone: 'America/Chicago' }, { id: 'loc-2', name: 'Harbor', timeZone: 'Europe/London' }] } };
  if (path === '/locations/v1/locations') return { json: { location: { id: 'loc-1', name: body.location.name } } };
  if (path === '/form-schema-service/v4/forms/query') {
    if (body.namespace === 'wix.waivers.forms') return { json: { forms: waiverExists ? [{ id: 'waiver-old', name: 'Health waiver' }] : [] } };
    return { json: { forms: bookingFormExists ? [{ id: 'bform-old', name: 'Booking form (custom fields)' }] : [] } };
  }
  if (path === '/form-schema-service/v4/forms') return failWaiver ? { status: 403, json: { message: 'premium plan required' } } : { json: { form: { id: 'waiver-1' } } };
  if (path === '/form-schema-service/v4/forms/00000000-0000-0000-0000-000000000000/clone') return { json: { form: { id: 'bform-1' } } };
  // Get Form returns the legacy `fields` / `deletedFields` beside formFields; sending them back drops the new fields.
  if (/^\/form-schema-service\/v4\/forms\/bform-/.test(path) && !body) return { json: { form: { id: path.split('/').pop(), revision: '1', name: 'Booking Form', namespace: 'wix.bookings.v2.bookings', formFields: [], steps: [],
    fields: [{ id: 'f-1', target: 'first_name', validation: { string: {}, required: true }, view: { label: 'First Name' } }], deletedFields: [] } } };
  if (/^\/form-schema-service\/v4\/forms\/bform-/.test(path)) return { json: { form: body.form } };
  if (path === '/bookings/v1/booking-policies' && failIntakePolicy === 'server' && body.bookingPolicy.intakeFormPolicy) return { status: 503, json: { message: 'UNAVAILABLE' } };
  // A code past the 400 characters the error message keeps is still read from the body.
  if (path === '/bookings/v1/booking-policies' && failIntakePolicy === 'other' && body.bookingPolicy.intakeFormPolicy) {
    return { status: 400, json: { message: 'Bad name; see INTAKE_FORM_APP_NOT_INSTALLED in the guide.', details: { applicationError: { code: 'INVALID_POLICY_NAME' } } } };
  }
  if (path === '/bookings/v1/booking-policies' && failIntakePolicy && body.bookingPolicy.intakeFormPolicy) {
    return { status: 400, json: { message: `The Intake Forms app must be installed.${' '.repeat(500)}`, details: { applicationError: { code: 'INTAKE_FORM_APP_NOT_INSTALLED', description: 'The Intake Forms app must be installed.' } } } };
  }
  if (path === '/bookings/v1/booking-policies') return { json: { bookingPolicy: { id: `pol-${body.bookingPolicy.name}` } } };
  return null;
};

test('setupBookings: locations, a price by location, the waiver policy and the booking form fields, in order', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ respond: formsWix() });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    locations: [{ name: 'Downtown', timeZone: 'America/New_York' }],
    formFields: [{ label: 'Date of birth', type: 'date', required: true }, { label: 'First visit?', type: 'checkbox' }],
    services: [
      { type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', duration: 60, category: 'Detailing',
        price: { option: 'Location', choices: [{ location: 'Downtown', price: 90 }, { location: 'Harbor', price: 110 }] },
        policyText: 'Cancel 24 hours ahead.', bookingOpensDaysBefore: 14, waiver: { name: 'Health waiver', required: true } },
      { type: 'APPOINTMENT', name: 'Walk-in Trim', description: '…', price: 30, duration: 30, category: 'Detailing', onlineBooking: false, locations: ['Main', 'Harbor'] },
    ],
  });
  const order = calls.map((c) => `${c.method ?? 'POST'} ${c.path}`).filter((p) => /locations|form-schema|booking-policies|bulk\/services|serviceOptions/.test(p));
  assert.deepEqual(order, [
    'GET /locations/v1/locations',
    'POST /locations/v1/locations',
    'POST /form-schema-service/v4/forms/query',
    'POST /form-schema-service/v4/forms',
    'POST /form-schema-service/v4/forms/query',
    'POST /form-schema-service/v4/forms/00000000-0000-0000-0000-000000000000/clone',
    'GET /form-schema-service/v4/forms/bform-1',
    'PATCH /form-schema-service/v4/forms/bform-1',
    'POST /bookings/v1/booking-policies',
    'POST /bookings/v2/bulk/services/create',
    'POST /bookings/v1/serviceOptionsAndVariants',
  ]);
  assert.equal(calls.find((c) => c.path === '/form-schema-service/v4/forms').body.form.namespace, 'wix.waivers.forms');
  const policy = calls.find((c) => c.path === '/bookings/v1/booking-policies').body.bookingPolicy;
  assert.deepEqual(policy.intakeFormPolicy, { enabled: true, formId: 'waiver-1', timing: 'BEFORE_BOOKING', completionRequirement: 'REQUIRED_BEFORE_BOOKING' });
  assert.equal(policy.limitEarlyBookingPolicy.earliestBookingInMinutes, 20160);
  const patch = calls.find((c) => c.method === 'PATCH').body.form;
  assert.deepEqual(Object.keys(patch).sort(), ['formFields', 'id', 'name', 'revision', 'steps']);
  assert.deepEqual(patch.formFields.map(formFieldLabel), ['Date of birth', 'First visit?']);
  assert.equal(patch.steps[0].layout.large.items.length, 2);
  const [deep, trim] = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual(deep.locations, [{ type: 'BUSINESS', business: { id: 'loc-1' } }, { type: 'BUSINESS', business: { id: 'loc-2' } }]);
  assert.deepEqual([deep.form, deep.bookingPolicy, deep.payment.rateType], [{ id: 'bform-1' }, { id: 'pol-Deep Tissue policy' }, 'VARIED']);
  assert.deepEqual(trim.locations, [{ type: 'BUSINESS', business: { id: 'loc-0' } }, { type: 'BUSINESS', business: { id: 'loc-2' } }]);
  assert.deepEqual([trim.onlineBooking.enabled, trim.payment.options.inPerson, 'bookingPolicy' in trim], [false, true, false]);
  const option = calls.find((c) => c.path === '/bookings/v1/serviceOptionsAndVariants').body.serviceOptionsAndVariants;
  assert.deepEqual(option.variants.values.map((v) => v.choices[0].businessLocationId), ['loc-1', 'loc-2']);
  assert.deepEqual(result.bookingForm, { id: 'bform-1', added: ['Date of birth', 'First visit?'] });
  assert.deepEqual([result.waivers, result.formErrors, result.priceOptions], [[{ name: 'Health waiver', id: 'waiver-1' }], [], 1]);
});

test('ensureBookingForm: a form cloned a moment ago that answers 404 is read again, and a 404 that stays is the error', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const base = formsWix();
  let misses = 2;
  const calls = stubWix({ respond: (path, body, method) => (path === '/form-schema-service/v4/forms/bform-1' && !body && misses-- > 0
    ? { status: 404, json: { message: 'Form bform-1 not found', details: { applicationError: { code: 'FORM_NOT_FOUND' } } } } : base(path, body, method)) });
  const form = await ensureBookingForm({ token: 'test', siteId: 'site-1' }, [{ label: 'Notes', type: 'longtext' }], { retryMs: 1 });
  assert.deepEqual(form, { id: 'bform-1', added: ['Notes'] });
  assert.equal(calls.filter((c) => c.method === 'GET' && c.path === '/form-schema-service/v4/forms/bform-1').length, 3);
  assert.equal(calls.filter((c) => c.path.endsWith('/clone')).length, 1);
  misses = Infinity;
  await assert.rejects(ensureBookingForm({ token: 'test', siteId: 'site-1' }, [{ label: 'Notes', type: 'longtext' }], { tries: 3, retryMs: 1 }), /404/);
});

test('setupBookings: a second run reuses the waiver and the booking form; a refused waiver is reported and the service is still created', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const plan = { formFields: [{ label: 'Notes', type: 'longtext' }], services: [{ type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', price: 90, duration: 60, category: 'Detailing', waiver: { name: 'Health waiver' } }] };
  const again = stubWix({ respond: formsWix({ waiverExists: true, bookingFormExists: true }) });
  const reused = await setupBookings({ token: 'test', siteId: 'site-1' }, plan);
  assert.equal(again.some((c) => c.path === '/form-schema-service/v4/forms' || c.path.endsWith('/clone')), false);
  assert.equal(again.find((c) => c.path === '/bookings/v1/booking-policies').body.bookingPolicy.intakeFormPolicy.formId, 'waiver-old');
  assert.deepEqual(reused.bookingForm, { id: 'bform-old', added: ['Notes'] });

  const refused = stubWix({ respond: formsWix({ failWaiver: true }) });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, plan);
  assert.match(result.formErrors[0], /waiver "Health waiver".*403/);
  assert.equal('intakeFormPolicy' in refused.find((c) => c.path === '/bookings/v1/booking-policies').body.bookingPolicy, false);
  assert.equal(result.services[0].id, 'svc-1');

  // The waiver form exists but Wix refuses it on the policy: the policy is made again without it.
  const noIntake = stubWix({ respond: formsWix({ failIntakePolicy: true }) });
  const withPolicy = await setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ ...plan.services[0], policyText: 'Cancel 24 hours ahead.' }] });
  const policies = noIntake.filter((c) => c.path === '/bookings/v1/booking-policies').map((c) => c.body.bookingPolicy);
  assert.deepEqual(policies.map((p) => 'intakeFormPolicy' in p), [true, false]);
  assert.equal(policies[1].customPolicyDescription.description, 'Cancel 24 hours ahead.');
  assert.match(withPolicy.formErrors[0], /waiver "Health waiver" on "Deep Tissue".*-> 400/);
  assert.deepEqual(noIntake.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services[0].bookingPolicy, { id: 'pol-Deep Tissue policy' });

  // Any other failure may have created the policy: it is not made again, and the seed stops. A 400
  // that only mentions an INTAKE_FORM_ code in its text is another failure.
  const down = stubWix({ respond: formsWix({ failIntakePolicy: 'server' }) });
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, plan), /booking-policies -> 503/);
  assert.equal(down.filter((c) => c.path === '/bookings/v1/booking-policies').length, 1);
  const other = stubWix({ respond: formsWix({ failIntakePolicy: 'other' }) });
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, plan), /booking-policies -> 400.*INVALID_POLICY_NAME/);
  assert.equal(other.filter((c) => c.path === '/bookings/v1/booking-policies').length, 1);
});

test('a class at several locations: each weekly entry and session is held at its location, in its zone; a course takes one location', async (t) => {
  const byName = new Map([['Downtown', 'loc-1'], ['Harbor', 'loc-2']]);
  const yoga = { type: 'CLASS', name: 'Yoga', capacity: 10, weekly: [
    { days: ['MONDAY', 'WEDNESDAY'], time: '18:00', duration: 60, start: '2027-01-04', end: '2027-03-29', location: 'Downtown' },
    { days: ['TUESDAY'], time: '18:00', duration: 60, start: '2027-01-04', end: '2027-03-29', location: 'Harbor' },
  ], sessions: [{ start: '2027-01-09T10:00:00', end: '2027-01-09T11:00:00', location: 'Harbor' }] };
  assert.deepEqual(weeklyEvents(yoga, { scheduleId: 'sch-1', resourceId: 'res-1', type: 'CLASS', locationIdByName: byName }).map((e) => [e.day, e.start, e.locationId]),
    [['MONDAY', '2027-01-04T18:00:00', 'loc-1'], ['WEDNESDAY', '2027-01-06T18:00:00', 'loc-1'], ['TUESDAY', '2027-01-05T18:00:00', 'loc-2']]);
  assert.deepEqual(serviceLocationNames(yoga), ['Downtown', 'Harbor']);
  assert.throws(() => validateService({ type: 'COURSE', name: 'Pottery', locations: ['Downtown', 'Harbor'] }), /Pottery.*COURSE.*one location/);
  assert.throws(() => validateService({ type: 'COURSE', name: 'Pottery', weekly: [{ ...yoga.weekly[0] }, { ...yoga.weekly[1] }] }), /one location/);
  validateService({ type: 'COURSE', name: 'Pottery', location: 'Downtown', weekly: { ...yoga.weekly[0] } });

  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ respond: formsWix() });
  await setupBookings({ token: 'test', siteId: 'site-1' }, { locations: [{ name: 'Downtown', timeZone: 'America/New_York' }], services: [{ ...yoga, description: '…', price: 20, category: 'Classes' }] });
  const service = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services[0];
  assert.deepEqual(service.locations, [{ type: 'BUSINESS', business: { id: 'loc-1' } }, { type: 'BUSINESS', business: { id: 'loc-2' } }]);
  const events = calls.find((c) => c.path === '/calendar/v3/bulk/events/create').body.events.map((e) => e.event);
  // Each event's local times are in its location's zone: the plan's for a created one, the site's for a listed one.
  assert.deepEqual(events.map((e) => [e.start.localDate, e.location, e.recurrenceRule?.days, e.timeZone]), [
    ['2027-01-09T10:00:00', { id: 'loc-2', type: 'BUSINESS' }, undefined, 'Europe/London'],
    ['2027-01-04T18:00:00', { id: 'loc-1', type: 'BUSINESS' }, ['MONDAY'], 'America/New_York'],
    ['2027-01-06T18:00:00', { id: 'loc-1', type: 'BUSINESS' }, ['WEDNESDAY'], 'America/New_York'],
    ['2027-01-05T18:00:00', { id: 'loc-2', type: 'BUSINESS' }, ['TUESDAY'], 'Europe/London'],
  ]);

  // A service at one location: an entry that names none is held there, in its zone.
  const harbor = stubWix({ respond: formsWix() });
  const { location: _, ...weekly } = yoga.weekly[0];
  await setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'CLASS', name: 'Harbor Yoga', description: '…', price: 20, category: 'Classes', capacity: 10, location: 'Harbor',
    weekly, sessions: [{ start: '2027-01-09T10:00:00', end: '2027-01-09T11:00:00' }] }] });
  const atHarbor = harbor.find((c) => c.path === '/calendar/v3/bulk/events/create').body.events.map((e) => [e.event.location, e.event.timeZone]);
  assert.deepEqual(atHarbor, Array(3).fill([{ id: 'loc-2', type: 'BUSINESS' }, 'Europe/London']));
});

test('setupBookings: a location no plan entry or site has, or a bad form field, stops the seed before services', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ respond: formsWix() });
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'APPOINTMENT', name: 'Massage', duration: 60, locations: ['Uptown'] }] }), /Massage.*Uptown.*locations/);
  assert.equal(calls.some((c) => c.path === '/bookings/v2/bulk/services/create'), false);
  const before = calls.length;
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, { formFields: [{ label: 'Photo', type: 'file' }], services: [] }), /type must be one of/);
  assert.equal(calls.length, before);
});

// ---- group appointments, prices by month and date range, plan-only payment, discounts, staff gender ----

const tour = { type: 'APPOINTMENT', name: 'Private Boat Tour', description: '…', price: 300, duration: 120, categoryId: 'cat', staffMemberIds: ['res-1'], groupSize: { min: 2, max: 8 } };

test('a group appointment is multipleParticipants with its group size; its capacity stays 1', () => {
  const body = buildService(tour);
  assert.deepEqual(body.multipleParticipants, { enabled: true, minGroupSize: 2, maxGroupSize: 8 });
  assert.equal(body.defaultCapacity, 1);
  assert.deepEqual(buildService({ ...tour, groupSize: { max: 4 } }).multipleParticipants, { enabled: true, minGroupSize: 1, maxGroupSize: 4 });
  // Its policy lets one booking hold the whole group (the site default is 1 per booking).
  assert.equal(needsOwnPolicy(tour), true);
  assert.deepEqual(buildBookingPolicy(tour).participantsPolicy, { maxParticipantsPerBooking: 8 });
  assert.deepEqual(buildBookingPolicy({ ...tour, maxParticipants: 5 }).participantsPolicy, { maxParticipantsPerBooking: 5 });
  assert.equal('multipleParticipants' in buildService(appointment), false);
  assert.doesNotThrow(() => validateService(tour));
  assert.throws(() => validateService({ ...tour, type: 'CLASS' }), /Private Boat Tour.*groupSize is for an APPOINTMENT/);
  assert.throws(() => validateService({ ...tour, groupSize: { max: 1 } }), /groupSize needs "max".*2 to 1000/);
  assert.throws(() => validateService({ ...tour, groupSize: { min: 5, max: 3 } }), /groupSize/);
  assert.throws(() => validateService({ ...tour, groupSize: { max: 1001 } }), /groupSize/);
  // A per-booking limit below the smallest group would book no one.
  assert.throws(() => validateService({ ...tour, groupSize: { min: 4, max: 6 }, maxParticipants: 3 }), /Private Boat Tour.*maxParticipants \(3\) is below groupSize\.min \(4\)/);
  assert.doesNotThrow(() => validateService({ ...tour, groupSize: { min: 4, max: 6 }, maxParticipants: 4 }));
  assert.throws(() => validateService({ ...appointment, capacity: 6 }), /Full Detail.*capacity 1.*groupSize/);
});

test('a price by group size goes on a group appointment too, never on a one-to-one appointment', () => {
  const ranges = { option: 'Group size', choices: [{ minParticipants: 2, maxParticipants: 4, price: 300 }, { minParticipants: 5, price: 450 }] };
  assert.doesNotThrow(() => validateService({ ...tour, price: ranges }));
  const option = buildPriceOption('svc-1', { ...tour, price: ranges }, 'USD', { optionId: 'opt-1' }).serviceOptionsAndVariants;
  assert.equal(option.options.values[0].type, 'NUMBER_OF_PARTICIPANTS');
  assert.throws(() => validateService({ ...appointment, price: ranges }), /Full Detail.*group size is for a CLASS or a COURSE, or an APPOINTMENT with "groupSize"/);
  assert.throws(() => validateService({ ...tour, price: { option: 'Group size', choices: [{ minParticipants: 9, price: 500 }] } }), /starts above groupSize\.max/);
  assert.throws(() => validateService({ ...tour, groupSize: { max: 1000 }, price: ranges }), /groupSize\.max can be 999 at most/);
});

test('a price by month or by date range is a DATE_TIME option with MONTHS and DATE_RANGE rules, mixed with days', () => {
  assert.deepEqual(dateTimeRule({ name: 'Summer', months: [6, '7', 8] }), { ruleType: 'MONTHS', name: 'Summer', monthsRule: { months: [6, 7, 8] } });
  assert.deepEqual(dateTimeRule({ name: 'Holidays', dates: { start: '2026-12-20', end: '2027-01-05', everyYear: true } }), {
    ruleType: 'DATE_RANGE', name: 'Holidays', dateRangeRule: { localStartDate: '2026-12-20T00:00:00', localEndDate: '2027-01-05T23:59:59', repeatsAnnually: true },
  });
  assert.deepEqual(dateTimeRule({ dates: { start: '2027-03-01T08:30', end: '2027-03-02T12:00:00' } }).dateRangeRule, { localStartDate: '2027-03-01T08:30:00', localEndDate: '2027-03-02T12:00:00' });
  assert.equal(localDateTime('2027-02-30', '00:00:00'), null);
  assert.equal(localDateTime('2027-13-01', '00:00:00'), null);

  const s = { name: 'Lake Cabin', price: { option: 'Season', choices: [
    { name: 'Summer', months: [6, 7, 8], price: 140 },
    { name: 'Holidays', dates: { start: '2026-12-20', end: '2027-01-05' }, price: 160 },
    { name: 'Weekends', days: ['saturday', 'SUNDAY'], price: 130 },
  ] } };
  assert.doesNotThrow(() => validateService(s));
  const body = buildPriceOption('svc-1', s, 'USD', { optionId: 'opt-1' }).serviceOptionsAndVariants;
  assert.deepEqual(body.options.values, [{ id: 'opt-1', type: 'DATE_TIME' }]);
  assert.deepEqual(body.variants.values.map((v) => [v.choices[0].dateTime.ruleType, v.price.value]), [['MONTHS', '140'], ['DATE_RANGE', '160'], ['HOURS_AND_DAYS', '130']]);
  assert.deepEqual(body.variants.values[2].choices[0].dateTime.hoursAndDaysRule, { days: ['SATURDAY', 'SUNDAY'] });
  // The service is VARIED from the lowest choice.
  assert.equal(buildService({ ...s, type: 'APPOINTMENT', categoryId: 'cat', staffMemberIds: ['res-1'] }).payment.varied.defaultPrice.value, '130');

  const one = (c) => ({ ...s, price: { option: 'Season', choices: [{ name: 'X', price: 1, ...c }] } });
  assert.throws(() => validateService(one({ months: [13] })), /Lake Cabin.*"X".*months.*1 \(January\) to 12/);
  assert.throws(() => validateService(one({ months: [6, 6] })), /months/);
  assert.throws(() => validateService(one({ dates: { start: '2027-02-30', end: '2027-03-01' } })), /"X".*real dates/);
  assert.throws(() => validateService(one({ dates: { start: '2027-03-02', end: '2027-03-01' } })), /end before its start/);
  assert.throws(() => validateService(one({ months: [6], days: ['MONDAY'] })), /one of "days", "months" or "dates"/);
  assert.throws(() => validateService(one({ months: [6], from: '18:00', to: '22:00' })), /"from"\/"to".*"days" only/);
});

test('payment "plan" is checked before any write: a plan must name the service, and Wix\'s limits hold', () => {
  const yoga = { type: 'CLASS', name: 'Members Yoga', price: 20, payment: 'plan' };
  const monthly = { name: 'Monthly', price: 100, services: ['Members Yoga'] };
  assert.doesNotThrow(() => validateService(yoga));
  assert.doesNotThrow(() => validatePlans([monthly], [yoga]));
  assert.throws(() => validatePlans([], [yoga]), /Members Yoga.*payment "plan" needs a plan/);
  assert.throws(() => validateService({ ...yoga, payment: 'card' }), /payment must be one of "online", "inPerson", "both", "plan"/);
  assert.throws(() => validateService({ ...yoga, requireManualApproval: true }), /payment "plan" can't go with requireManualApproval/);
  assert.throws(() => validateService({ ...tour, payment: 'plan' }), /payment "plan" can't go with groupSize/);
  assert.throws(() => validateService({ ...yoga, deposit: 5 }), /payment "plan" can't take a deposit/);
  assert.throws(() => validateService({ ...yoga, onlineBooking: false }), /payment "plan" needs online booking/);
  // An appointment and a class can both be covered; a group appointment can't.
  assert.doesNotThrow(() => validatePlans([{ name: 'Monthly', price: 100, services: ['Full Detail', 'Members Yoga'] }], [appointment, yoga]));
  assert.throws(() => validatePlans([{ name: 'Monthly', price: 100, services: ['Private Boat Tour'] }], [tour]), /Private Boat Tour.*group appointment/);
  // The switch: online and in person off, plans on, the rate kept, the read-only plan ids left out.
  assert.deepEqual(buildPlanOnlyPayment({ rateType: 'FIXED', fixed: { price: { value: '20', currency: 'USD' } }, pricingPlanIds: ['plan-1'], options: { online: true, inPerson: false, deposit: false, pricingPlan: true } }), {
    rateType: 'FIXED', fixed: { price: { value: '20', currency: 'USD' } }, options: { online: false, inPerson: false, deposit: false, pricingPlan: true },
  });
});

test('an automatic discount is a discount rule on that one service; its mistakes are caught before any write', () => {
  const s = { type: 'APPOINTMENT', name: 'Deep Tissue', price: 100, discount: { name: 'Spring offer', percent: 15, start: '2027-03-01', end: '2027-03-31' } };
  assert.deepEqual(buildDiscountRule('svc-1', s), { discountRule: {
    name: 'Spring offer', active: true, activeTimeInfo: { start: '2027-03-01T00:00:00.000Z', end: '2027-03-31T23:59:59.000Z' },
    discounts: { values: [{ targetType: 'SPECIFIC_ITEMS',
      specificItemsInfo: { scopes: [{ id: `specific_${BOOKINGS_APP_ID}`, type: 'CATALOG_ITEM', catalogItemFilter: { catalogAppId: BOOKINGS_APP_ID, catalogItemIds: ['svc-1'] } }] },
      discountType: 'PERCENTAGE', percentage: 15 }] },
  } });
  const amount = buildDiscountRule('svc-2', { name: 'Haircut', price: 40, discount: { amount: 5 } }).discountRule;
  assert.deepEqual([amount.name, 'activeTimeInfo' in amount, amount.discounts.values[0].discountType, amount.discounts.values[0].fixedAmount], ['Haircut offer', false, 'FIXED_AMOUNT', '5']);
  assert.doesNotThrow(() => validateService(s));
  assert.doesNotThrow(() => validateService({ ...s, price: { option: 'Length', choices: [{ minutes: 60, price: 90 }] }, discount: { percent: 10 } }));
  const bad = (discount, extra = {}) => () => validateService({ ...s, ...extra, discount });
  assert.throws(bad({ percent: 10, amount: 5 }), /Deep Tissue.*one of "percent" or "amount"/);
  assert.throws(bad({}), /one of "percent" or "amount"/);
  assert.throws(bad({ percent: 120 }), /percent must be from 0\.1 to 100/);
  assert.throws(bad({ amount: 100 }), /amount must be below the price \(100\)/);
  assert.throws(bad({ percent: 10, name: 'x'.repeat(51) }), /name must be text of at most 50/);
  assert.throws(bad({ percent: 10, start: '2027-04-01', end: '2027-03-01' }), /ends before it starts/);
  assert.throws(bad({ percent: 10, end: 'soon' }), /end must be "YYYY-MM-DD"/);
  assert.throws(bad({ percent: 10 }, { price: undefined, free: true }), /needs a fixed or varied price/);
  assert.throws(bad({ percent: 10 }, { price: undefined, priceText: 'Ask us' }), /needs a fixed or varied price/);
  assert.throws(bad({ percent: 10 }, { payment: 'inPerson' }), /taken off at the Wix checkout/);
});

test('staff entries take a gender Wix knows; a waitlist is for a class or a course; dashboard-only keys stop the seed', () => {
  assert.deepEqual(staffEntries(['Maya Lin', { name: 'Sam Lee', gender: 'male' }]), [{ name: 'Maya Lin' }, { name: 'Sam Lee', gender: 'MALE' }]);
  assert.doesNotThrow(() => validateStaff(['Maya Lin', { name: 'Ana', gender: 'NON_BINARY' }]));
  assert.throws(() => validateStaff([{ name: 'Sam', gender: 'other' }]), /Sam.*FEMALE, MALE, NON_BINARY/);
  assert.throws(() => validateStaff([{ gender: 'FEMALE' }]), /needs a name/);
  assert.doesNotThrow(() => validateService({ type: 'CLASS', name: 'Spin', waitlist: 5 }));
  assert.throws(() => validateService({ ...appointment, waitlist: 5 }), /Full Detail.*waitlist is for a CLASS or a COURSE/);
  assert.throws(() => validateService({ type: 'CLASS', name: 'Spin', waitlist: 0 }), /waitlist must be a positive whole number/);
  assert.throws(() => validatePlanKeys({ multiServiceAppointments: true }), /multiServiceAppointments.*dashboard.*no public call/);
  assert.throws(() => validatePlanKeys({ genderSelection: true }), /genderSelection.*dashboard.*"gender" in "staff"/);
  // Neither setting is needed by the pages: the messages say so, and leave turning them on as optional advice.
  assert.throws(() => validatePlanKeys({ multiServiceAppointments: true }), /doesn't need the setting.*optional advice/);
  assert.throws(() => validatePlanKeys({ allowGenderSelection: true }), /doesn't need it.*optional advice/);
  assert.throws(() => validatePlanKeys({ testMemberPlan: {} }), /--test-member-plan/);
});

// The extra paths these keys call: staff create / update, discount rules, the discount read, the plan-only switch.
const parityWix = ({ refuseDiscount = false, refusePlanOnly = false, discountShown = true, existingRules = [] } = {}) => (path, body) => {
  if (path === '/bookings/v1/staff-members/query') return { json: { staffMembers: [{ id: 'st-1', name: 'Owner', resourceId: 'res-1' }, { id: 'st-2', name: 'Maya Lin', resourceId: 'res-2', revision: '4', gender: 'UNKNOWN_GENDER' }] } };
  if (path === '/bookings/v1/staff-members' && body?.staffMember) return { json: { staffMember: { id: 'st-3', name: body.staffMember.name, resourceId: 'res-3' } } };
  if (path === '/bookings/v1/staff-members/st-2') return { json: { staffMember: { id: 'st-2', revision: '5' } } };
  if (path === '/bookings/v1/booking-policies') return { json: { bookingPolicy: { id: 'pol-1' } } };
  if (path === '/ecom/v1/discount-rules/query') return { json: { discountRules: existingRules } };
  if (path === '/ecom/v1/discount-rules') return refuseDiscount ? { status: 403, json: { message: 'PERMISSION_DENIED' } } : { json: { discountRule: { id: 'rule-1', name: body.discountRule.name } } };
  if (path === '/bookings/v2/services/query' && body?.conditionalFields) {
    return { json: { services: body.query.filter.id.$in.map((id) => ({ id, payment: discountShown ? { discountInfo: { discountName: 'Spring offer' } } : {} })) } };
  }
  if (refusePlanOnly && path.startsWith('/bookings/v2/services/svc') && body?.service?.payment) return { status: 400, json: { message: 'INVALID_PAYMENT_OPTIONS' } };
  return null;
};

test('setupBookings: staff gender, a group appointment, a plan-only class switched after its link, a discount read back', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix({ respond: parityWix() });
  const result = await setupBookings({ token: 'test', siteId: 'site-1' }, {
    staff: [{ name: 'Maya Lin', gender: 'FEMALE' }, { name: 'Sam Lee', gender: 'MALE' }],
    services: [
      { ...tour, categoryId: undefined, staffMemberIds: undefined, category: 'Detailing', staff: 'Sam Lee' },
      { type: 'CLASS', name: 'Members Yoga', description: '…', price: 20, capacity: 12, category: 'Classes', payment: 'plan', waitlist: 5,
        weekly: { days: ['MONDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-29' } },
      { type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', price: 100, duration: 60, category: 'Detailing', discount: { name: 'Spring offer', percent: 15 } },
    ],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Members Yoga', 'Deep Tissue'] }],
  }, { planPoll: { tries: 6, delayMs: 0 } });

  // Sam is new: created with the gender. Maya exists with no gender: she gets it, at her revision.
  assert.deepEqual(calls.find((c) => c.path === '/bookings/v1/staff-members' && c.body?.staffMember).body.staffMember, { name: 'Sam Lee', gender: 'MALE' });
  assert.deepEqual(calls.find((c) => c.path === '/bookings/v1/staff-members/st-2').body, { staffMember: { id: 'st-2', revision: '4', gender: 'FEMALE' } });
  assert.deepEqual(result.staff.find((m) => m.name === 'Sam Lee'), { id: 'st-3', name: 'Sam Lee', resourceId: 'res-3', gender: 'MALE' });

  const [group, yoga, deep] = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual([group.multipleParticipants, group.defaultCapacity, group.staffMemberIds], [{ enabled: true, minGroupSize: 2, maxGroupSize: 8 }, 1, ['res-3']]);
  // Created payable online (Create Service needs it), switched after the link.
  assert.deepEqual(yoga.payment.options, { online: true, inPerson: false, deposit: false });
  const policies = calls.filter((c) => c.path === '/bookings/v1/booking-policies').map((c) => c.body.bookingPolicy);
  assert.deepEqual(policies.find((p) => p.waitlistPolicy)?.waitlistPolicy, { enabled: true, capacity: 5, reservationTimeInMinutes: 10 });
  // The group appointment gets a policy that lets one booking hold its whole group.
  assert.ok(policies.some((p) => p.participantsPolicy?.maxParticipantsPerBooking > 1));
  assert.equal(deep.payment.rateType, 'FIXED');

  // The switch comes after the plan's link check, then the discount: its rule, then the read that says it shows.
  const order = calls.map((c) => `${c.method ?? 'POST'} ${c.path}`).filter((p) => /^PATCH \/bookings\/v2\/services|discount-rules|benefit-programs\/v1\/bulk|services\/query/.test(p));
  assert.deepEqual(order.slice(-5), [
    'POST /benefit-programs/v1/bulk/items/create',
    'PATCH /bookings/v2/services/svc-2',
    'POST /ecom/v1/discount-rules/query',
    'POST /ecom/v1/discount-rules',
    'POST /bookings/v2/services/query',
  ]);
  const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/bookings/v2/services/svc-2').body.service;
  assert.deepEqual([patch.id, patch.revision, patch.payment.options, 'pricingPlanIds' in patch.payment], ['svc-2', '3', { pricingPlan: true, online: false, inPerson: false, deposit: false }, false]);
  assert.deepEqual(result.planOnly, [{ name: 'Members Yoga', done: true, error: null }]);

  const rule = calls.find((c) => c.path === '/ecom/v1/discount-rules').body.discountRule;
  assert.deepEqual([rule.name, rule.discounts.values[0].specificItemsInfo.scopes[0].catalogItemFilter.catalogItemIds], ['Spring offer', ['svc-3']]);
  const read = calls.find((c) => c.path === '/bookings/v2/services/query' && c.body.conditionalFields).body;
  assert.deepEqual([read.query.filter, read.conditionalFields], [{ id: { $in: ['svc-3'] } }, ['DISCOUNT_INFO_DETAILS']]);
  assert.deepEqual(result.discounts, [{ service: 'Deep Tissue', name: 'Spring offer', id: 'rule-1', existing: false, shown: true, error: null }]);
});

test('setupBookings: a refused plan-only switch or discount is reported, never thrown; a rule with the same name is reused', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const plan = {
    services: [
      { type: 'CLASS', name: 'Members Yoga', description: '…', price: 20, capacity: 12, category: 'Classes', payment: 'plan' },
      { type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', price: 100, duration: 60, category: 'Detailing', discount: { name: 'Spring offer', percent: 15 } },
    ],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Members Yoga'] }],
  };
  stubWix({ respond: parityWix({ refuseDiscount: true, refusePlanOnly: true }) });
  const refused = await setupBookings({ token: 'test', siteId: 'site-1' }, plan, { planPoll: { tries: 6, delayMs: 0 } });
  assert.equal(refused.planOnly[0].done, false);
  assert.match(refused.planOnly[0].error, /INVALID_PAYMENT_OPTIONS/);
  assert.deepEqual([refused.discounts[0].id, refused.discounts[0].shown], [null, false]);
  assert.match(refused.discounts[0].error, /403/);

  const calls = stubWix({ respond: parityWix({ discountShown: false, existingRules: [{ id: 'rule-9', name: 'Spring offer' }] }) });
  const reused = await setupBookings({ token: 'test', siteId: 'site-1' }, plan, { planPoll: { tries: 6, delayMs: 0 } });
  assert.equal(calls.some((c) => c.path === '/ecom/v1/discount-rules'), false);
  assert.deepEqual(reused.discounts, [{ service: 'Deep Tissue', name: 'Spring offer', id: 'rule-9', existing: true, shown: false, error: null }]);
});

test('setupBookings: several classes for a timetable each get their weekly sessions on their own schedule', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix();
  const klass = (name, days, time) => ({ type: 'CLASS', name, description: '…', price: 20, capacity: 10, category: 'Classes', weekly: { days, time, duration: 60, start: '2027-01-04', end: '2027-03-29' } });
  await setupBookings({ token: 'test', siteId: 'site-1' }, { services: [klass('Morning Yoga', ['MONDAY', 'WEDNESDAY'], '07:00'), klass('Spin', ['TUESDAY'], '18:00'), klass('Pilates', ['SATURDAY'], '10:00')] });
  const events = calls.find((c) => c.path === '/calendar/v3/bulk/events/create').body.events.map((e) => [e.event.scheduleId, e.event.recurrenceRule.days[0], e.event.start.localDate]);
  assert.deepEqual(events, [
    ['sch-1', 'MONDAY', '2027-01-04T07:00:00'], ['sch-1', 'WEDNESDAY', '2027-01-06T07:00:00'],
    ['sch-2', 'TUESDAY', '2027-01-05T18:00:00'], ['sch-3', 'SATURDAY', '2027-01-09T10:00:00'],
  ]);
});

test('setupBookings: a dashboard-only key, a bad staff gender or an uncovered plan-only service stops the seed before any call', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const calls = stubWix();
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, { multiServiceAppointments: true, services: [] }), /multiServiceAppointments/);
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, { staff: [{ name: 'Sam', gender: 'X' }], services: [] }), /Sam.*gender/);
  await assert.rejects(setupBookings({ token: 'test', siteId: 'site-1' }, { services: [{ type: 'CLASS', name: 'Members Yoga', price: 20, payment: 'plan' }] }), /payment "plan" needs a plan/);
  assert.equal(calls.length, 0);
});

test('giveTestMemberPlan (test sites only): finds the plan by name, reuses or creates the member, and makes a paid offline order', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  assert.deepEqual(buildTestMember({ email: 'tester@example.com' }), { member: { loginEmail: 'tester@example.com', contact: { firstName: 'Test', lastName: 'Member' } } });
  assert.deepEqual(buildOfflineOrder('plan-1', 'mem-1'), { planId: 'plan-1', memberId: 'mem-1', paid: true });
  const testWix = (members) => (path, body) => {
    if (path === '/pricing-plans/v3/plans/query') return { json: { plans: body.query.filter.name.$eq === 'Yoga Monthly' ? [{ id: 'plan-1', name: 'Yoga Monthly' }] : [] } };
    // The default field set has no loginEmail: without FULL an existing member is never matched.
    if (path === '/members/v1/members/query') return { json: { members: (body.fieldsets ?? []).includes('FULL') ? members : members.map(({ loginEmail, ...m }) => m) } };
    if (path === '/members/v1/members') return { json: { member: { id: 'mem-new', loginEmail: body.member.loginEmail } } };
    if (path === '/pricing-plans/v2/checkout/orders/offline') return { json: { order: { id: 'order-1', status: 'ACTIVE' } } };
    return null;
  };
  let calls = stubWix({ respond: testWix([]) });
  const created = await giveTestMemberPlan({ token: 'test', siteId: 'site-1' }, { email: 'tester@example.com', plan: 'Yoga Monthly' });
  assert.deepEqual(calls.map((c) => c.path), ['/pricing-plans/v3/plans/query', '/members/v1/members/query', '/members/v1/members', '/pricing-plans/v2/checkout/orders/offline']);
  assert.deepEqual(calls[1].body.query.filter, { loginEmail: 'tester@example.com' });
  assert.deepEqual(calls[3].body, { planId: 'plan-1', memberId: 'mem-new', paid: true });
  assert.deepEqual(created, { testOnly: true, memberId: 'mem-new', email: 'tester@example.com', memberCreated: true, planId: 'plan-1', plan: 'Yoga Monthly', orderId: 'order-1', status: 'ACTIVE' });

  calls = stubWix({ respond: testWix([{ id: 'mem-1', loginEmail: 'Tester@Example.com' }]) });
  const reused = await giveTestMemberPlan({ token: 'test', siteId: 'site-1' }, { email: 'tester@example.com', plan: 'Yoga Monthly' });
  assert.deepEqual([reused.memberId, reused.memberCreated, calls.some((c) => c.path === '/members/v1/members')], ['mem-1', false, false]);

  calls = stubWix({ respond: testWix([]) });
  await assert.rejects(giveTestMemberPlan({ token: 'test', siteId: 'site-1' }, { email: 'tester@example.com', plan: 'Gold' }), /no plan named "Gold"/);
  await assert.rejects(giveTestMemberPlan({ token: 'test', siteId: 'site-1' }, { email: 'not-an-email', plan: 'Gold' }), /email/);
  assert.equal(calls.some((c) => c.path.includes('orders')), false);
});

test('api-run.md: staff gender, a group appointment, prices by month and date range, a plan-only class and a discount, like the seed', async () => {
  const respond = (path, body) => {
    if (path === '/bookings/v1/staff-members/query') return { staffMembers: [{ id: 'st-1', name: 'Owner', resourceId: 'res-1' }, { id: 'st-2', name: 'Maya Lin', resourceId: 'res-2', revision: '4' }, { id: 'st-3', name: 'Sam Lee', resourceId: 'res-3' }] };
    if (path.startsWith('/bookings/v1/staff-members/st-')) return { staffMember: { id: path.split('/').pop() } };
    if (path === '/bookings/v1/booking-policies') return { bookingPolicy: { id: 'pol-1' } };
    if (path === '/ecom/v1/discount-rules/query') return { discountRules: [] };
    if (path === '/ecom/v1/discount-rules') return { discountRule: { id: 'rule-1' } };
    if (path === '/bookings/v2/services/query' && body.conditionalFields) return { services: [{ id: 'svc-4', payment: { discountInfo: { discountName: 'Spring offer' } } }] };
    return null;
  };
  const { result, calls } = await runApiScript({
    staff: ['Owner', { name: 'Maya Lin', gender: 'female' }, { name: 'Sam Lee', gender: 'MALE' }],
    services: [
      { type: 'APPOINTMENT', name: 'Private Boat Tour', description: '…', duration: 120, groupSize: { min: 2, max: 8 }, staff: 'Sam Lee',
        price: { option: 'Group size', choices: [{ minParticipants: 2, maxParticipants: 4, price: 300 }, { minParticipants: 5, price: 450 }] } },
      { type: 'APPOINTMENT', name: 'Lake Cabin', description: '…', duration: 60, price: { option: 'Season', choices: [
        { name: 'Summer', months: [6, 7, 8], price: 140 }, { name: 'Holidays', dates: { start: '2026-12-20', end: '2027-01-05', everyYear: true }, price: 160 }] } },
      { type: 'CLASS', name: 'Members Yoga', description: '…', price: 20, capacity: 12, payment: 'plan', waitlist: 5 },
      { type: 'APPOINTMENT', name: 'Deep Tissue', description: '…', price: 100, duration: 60, discount: { name: 'Spring offer', percent: 15, end: '2027-03-31' } },
    ],
    plans: [{ name: 'Yoga Monthly', price: 120, services: ['Members Yoga'] }],
  }, { respond });

  // Maya and Sam are on the site with no gender: each gets the plan's, at its revision. Owner, with none in the plan, is left alone.
  const updates = calls.filter((c) => c.method === 'PATCH' && c.path.startsWith('/bookings/v1/staff-members/')).map((c) => c.body.staffMember);
  assert.deepEqual(updates, [{ id: 'st-2', revision: '4', gender: 'FEMALE' }, { id: 'st-3', revision: undefined, gender: 'MALE' }]);
  const [boat, cabin, yoga] = calls.find((c) => c.path === '/bookings/v2/bulk/services/create').body.services;
  assert.deepEqual([boat.multipleParticipants, boat.defaultCapacity, boat.staffMemberIds], [{ enabled: true, minGroupSize: 2, maxGroupSize: 8 }, 1, ['res-3']]);
  assert.equal(cabin.payment.varied.defaultPrice.value, '140');
  assert.deepEqual(yoga.payment.options, { online: true, inPerson: false, deposit: false });
  const [byGroup, bySeason] = calls.filter((c) => c.path === '/bookings/v1/serviceOptionsAndVariants').map((c) => c.body.serviceOptionsAndVariants);
  assert.equal(byGroup.options.values[0].type, 'NUMBER_OF_PARTICIPANTS');
  assert.equal(bySeason.options.values[0].type, 'DATE_TIME');
  assert.deepEqual(bySeason.variants.values.map((v) => v.choices[0].dateTime), [
    { name: 'Summer', ruleType: 'MONTHS', monthsRule: { months: [6, 7, 8] } },
    { name: 'Holidays', ruleType: 'DATE_RANGE', dateRangeRule: { localStartDate: '2026-12-20T00:00:00', localEndDate: '2027-01-05T23:59:59', repeatsAnnually: true } },
  ]);
  const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/bookings/v2/services/svc-3').body.service;
  assert.deepEqual([patch.revision, patch.payment.options, 'pricingPlanIds' in patch.payment], ['3', { pricingPlan: true, online: false, inPerson: false, deposit: false }, false]);
  const rule = calls.find((c) => c.path === '/ecom/v1/discount-rules').body.discountRule;
  assert.deepEqual([rule.name, rule.activeTimeInfo, rule.discounts.values[0].percentage, rule.discounts.values[0].specificItemsInfo.scopes[0].catalogItemFilter],
    ['Spring offer', { end: '2027-03-31T23:59:59.000Z' }, 15, { catalogAppId: BOOKINGS_APP_ID, catalogItemIds: ['svc-4'] }]);
  assert.deepEqual(result.planOnly, [{ name: 'Members Yoga', done: true, error: null }]);
  assert.deepEqual(result.discounts, [{ service: 'Deep Tissue', name: 'Spring offer', id: 'rule-1', existing: false, shown: true, error: null }]);
});

test('api-run.md: the new keys\' mistakes and the dashboard-only keys stop the run', async () => {
  const one = { type: 'APPOINTMENT', name: 'Massage', description: '…', price: 50, duration: 60 };
  await assert.rejects(runApiScript({ multiServiceAppointments: true, services: [one] }), /multiServiceAppointments.*dashboard/);
  await assert.rejects(runApiScript({ genderSelection: true, services: [one] }), /genderSelection.*dashboard/);
  await assert.rejects(runApiScript({ staff: [{ name: 'Sam', gender: 'X' }], services: [one] }), /Sam.*gender must be one of/);
  await assert.rejects(runApiScript({ services: [{ ...one, groupSize: { max: 1 } }] }), /Massage.*groupSize needs "max"/);
  await assert.rejects(runApiScript({ services: [{ ...one, groupSize: { min: 4, max: 6 }, maxParticipants: 3 }] }), /Massage.*maxParticipants \(3\) is below groupSize\.min \(4\)/);
  await assert.rejects(runApiScript({ services: [{ ...one, type: 'CLASS', groupSize: { max: 4 } }] }), /groupSize is for an APPOINTMENT/);
  await assert.rejects(runApiScript({ services: [{ ...one, capacity: 4 }] }), /capacity 1.*groupSize/);
  await assert.rejects(runApiScript({ services: [{ ...one, waitlist: 3 }] }), /waitlist is a positive whole number of spots on a CLASS or a COURSE/);
  await assert.rejects(runApiScript({ services: [{ ...one, payment: 'plan' }] }), /payment "plan" needs a plan/);
  await assert.rejects(runApiScript({ services: [{ ...one, payment: 'plan', deposit: 10 }], plans: [{ name: 'P', price: 10, services: ['Massage'] }] }), /payment "plan" can't go with/);
  await assert.rejects(runApiScript({ services: [{ ...one, groupSize: { max: 4 } }], plans: [{ name: 'P', price: 10, services: ['Massage'] }] }), /group appointment/);
  await assert.rejects(runApiScript({ services: [{ ...one, discount: { percent: 10, amount: 5 } }] }), /one of "percent" or "amount"/);
  await assert.rejects(runApiScript({ services: [{ ...one, discount: { amount: 60 } }] }), /amount must be above 0 and below the price/);
  await assert.rejects(runApiScript({ services: [{ ...one, free: true, price: undefined, discount: { percent: 10 } }] }), /fixed or varied price/);
  await assert.rejects(runApiScript({ services: [{ ...one, price: { option: 'Season', choices: [{ name: 'X', months: [13], price: 1 }] } }] }), /price by month/);
  await assert.rejects(runApiScript({ services: [{ ...one, price: { option: 'Season', choices: [{ name: 'X', dates: { start: '2027-03-02', end: '2027-03-01' }, price: 1 }] } }] }), /price by date range/);
  await assert.rejects(runApiScript({ services: [{ ...one, price: { option: 'Season', choices: [{ name: 'X', months: [6], days: ['MONDAY'], price: 1 }] } }] }), /one of "days".*"months" or "dates"/);
});
