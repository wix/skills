// The request bodies seed-bookings.mjs and the api-run.md script build: a service at the customer's
// place, payment options, a monthly course, a pricing plan linked to its services, the price option and
// add-ons, and the image. fetch and wix.request are stubbed: no Wix calls, no token.
// node --experimental-vm-modules --test skills/wix-headless-templates/bookings/tests/seed-requests.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildPlan, buildPlanItems, buildPoolDefinition, buildService, setupBookings, validatePlans } from '../seed/seed-bookings.mjs';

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
});
