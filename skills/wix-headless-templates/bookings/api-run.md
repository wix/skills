# Bookings: the calls of a build through the Wix tools

For steps 4 and 5 of the cold start (`wix-headless-cold-start/headless-kit.md`): the call that
creates the services, what the pages import, and the visitor read for the check.

## Step 4: create the services

One `ExecuteWixAPI` function with `siteId` and `scope: 'site'`. Change only the plan at the top.

```javascript
async function run() {
  const plan = {
    staff: ['Maya Lin'],
    locations: [{ name: 'Downtown studio', timeZone: 'America/New_York',
      address: { formattedAddress: '12 5th Street, New York', city: 'New York', country: 'US' } }],
    services: [
      { type: 'APPOINTMENT', name: 'Deep Tissue Massage', tagLine: 'An hour of relief',
        description: 'Slow, firm work on the back and shoulders.', price: 85, deposit: 20, payInFull: true,
        duration: 60, category: 'Massage', staff: 'Maya Lin',
        imageUrl: 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=1200' },
      { type: 'APPOINTMENT', name: 'Intro Consultation', description: 'A first talk about what you need.',
        free: true, duration: 30, category: 'Massage', requireManualApproval: true },
      { type: 'APPOINTMENT', name: 'Custom Treatment', description: 'Planned with you.',
        priceText: 'Ask for a quote', duration: 90, category: 'Massage', location: 'Downtown studio' },
      { type: 'APPOINTMENT', name: 'Hot Stone Massage', description: 'Warm stones, slow pressure.', category: 'Massage',
        price: { option: 'Length', choices: [{ minutes: 60, price: 95 }, { minutes: 90, price: 130 }] }, payment: 'both',
        addOns: [{ group: 'Extras', prompt: 'Add to your session', max: 2,
          items: [{ name: 'Aromatherapy oil', price: 10 }, { name: 'Scalp massage', price: 15, minutes: 15 }] }] },
      { type: 'CLASS', name: 'Morning Yoga', description: 'A gentle start to the day.', price: { from: 20 },
        capacity: 12, waitlist: 4, maxParticipants: 3, category: 'Classes',
        weekly: { days: ['MONDAY', 'WEDNESDAY'], time: '09:00', duration: 60, start: '2027-01-04', end: '2027-03-28' },
        sessions: [{ start: '2027-01-02T09:00:00', end: '2027-01-02T10:00:00' }] },
      { type: 'APPOINTMENT', name: 'Home Visit Massage', description: 'We bring the table to you.', price: 120,
        duration: 60, category: 'Massage', atCustomer: true },
      { type: 'COURSE', name: 'Six Week Pottery Course', description: 'From the first pinch pot to a glazed bowl.',
        price: 240, capacity: 8, category: 'Courses',
        weekly: { days: ['TUESDAY'], time: '18:00', duration: 120, start: '2027-01-05', end: '2027-02-09' } }
    ],
    plans: [{ name: 'Yoga Monthly', price: 120, sessions: 8, services: ['Morning Yoga'] }]
  };

  const api = async (method, path, body) =>
    (await wix.request({ scope: 'site', method, url: `https://www.wixapis.com${path}`, body })).data;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const failed = [];
  const BOOKINGS_APP = '13d21c63-b5ec-5912-8397-c3a5ddb27a97';
  const PLANS_APP = '1522827f-c56c-a5c9-2ac9-00f9e6ae12d3';
  const NS = '@wix/pricing-plans';
  const plans = plan.plans || [];

  // A price by option: `choices` with a `name`, `minutes` (by length), `location` (by business location)
  // or `days` (by day and time, with both `from` and `to` "HH:mm" or neither) each.
  const choicesOf = (s) => ((s.price && s.price.choices) || []).filter((c) => c.price != null && (c.name || c.minutes || c.location || (c.days || []).length));
  const every = (s, ok) => choicesOf(s).length > 0 && choicesOf(s).every(ok);
  const byLength = (s) => every(s, (c) => c.minutes != null);
  const byLocation = (s) => every(s, (c) => c.location);
  const byTime = (s) => every(s, (c) => (c.days || []).length);
  // The business locations a service is offered at: `location`, `locations` and a price by location's.
  const placesOf = (s) => [...new Set([...list(s.locations), ...list(s.location), ...(byLocation(s) ? choicesOf(s).map((c) => c.location) : [])])];

  // Plan mistakes stop the run before any write. The seed script (seed-bookings.mjs) has the keys this
  // function leaves out: run it instead for those.
  for (const key of ['formFields']) if (plan[key]) throw new Error(`plan key "${key}" is not supported here; run seed-bookings.mjs instead`);
  for (const s of plan.services) {
    for (const key of ['waiver']) if (s[key] != null) throw new Error(`service "${s.name}": "${key}" is not supported here; run seed-bookings.mjs instead`);
    if (Array.isArray(s.weekly) || [...list(s.sessions), ...list(s.weekly)].some((e) => e.location)) throw new Error(`service "${s.name}": a list of "weekly" entries or a session "location" is not supported here; run seed-bookings.mjs instead`);
    if (s.atCustomer && s.type !== 'APPOINTMENT') throw new Error(`service "${s.name}": atCustomer is for an APPOINTMENT (Wix supports the customer's place for appointments only)`);
    for (const n of placesOf(s)) if (!(plan.locations || []).some((l) => l.name === n)) throw new Error(`service "${s.name}" names location "${n}" — add it to the plan's "locations"`);
    if (s.type === 'COURSE' && placesOf(s).length > 1) throw new Error(`service "${s.name}": a COURSE is held at one location; give it one "location"`);
    if (s.policyText != null && !(typeof s.policyText === 'string' && s.policyText.trim() && s.policyText.length <= 2500)) throw new Error(`service "${s.name}": policyText must be text of at most 2500 characters`);
    if (s.bookingOpensDaysBefore != null && !(Number.isInteger(Number(s.bookingOpensDaysBefore)) && Number(s.bookingOpensDaysBefore) > 0)) throw new Error(`service "${s.name}": bookingOpensDaysBefore must be a positive whole number of days`);
    if (byTime(s) && choicesOf(s).some((c) => (c.from == null) !== (c.to == null))) throw new Error(`service "${s.name}": a price by day and time needs both "from" and "to" on a choice, or neither for the whole day`);
    if (s.onlineBooking === false && (s.deposit || (s.price && s.price.monthly != null))) throw new Error(`service "${s.name}": a service not booked online is paid in person, so it can't take a deposit or a monthly price`);
  }
  for (const p of plans) {
    const names = list(p.services);
    if (!p.name || p.price == null || !(Number(p.price) >= 0)) throw new Error(`plan "${p.name}": needs a name and a price (0 for a free plan)`);
    if (Number(p.price) === 0 && p.recurring === true) throw new Error(`plan "${p.name}": a free plan can't be recurring (Wix refuses it); drop "recurring" for one free period`);
    if (!['WEEK', 'MONTH', 'YEAR'].includes(String(p.period || 'MONTH').toUpperCase())) throw new Error(`plan "${p.name}": period must be one of WEEK, MONTH, YEAR`);
    if (p.sessions != null && !(Number.isInteger(Number(p.sessions)) && Number(p.sessions) > 0)) throw new Error(`plan "${p.name}": sessions must be a positive whole number (omit it for unlimited)`);
    if (!names.length) throw new Error(`plan "${p.name}": list the services it covers in "services"`);
    for (const n of names) {
      const s = plan.services.find((x) => x.name === n);
      if (!s) throw new Error(`plan "${p.name}" names service "${n}", which is not in the plan's "services"`);
      if (s.requireManualApproval) throw new Error(`plan "${p.name}": service "${n}" requires manual approval, and Wix can't take a plan for such a service`);
    }
  }

  // The currency is set first: a price is stored in the currency the site has when the service is created.
  if (plan.currency) {
    await api('PATCH', '/site-properties/v4/properties',
      { properties: { paymentCurrency: plan.currency }, fields: { paths: ['paymentCurrency'] } });
  }
  const currency = plan.currency || (await api('GET', '/site-properties/v4/properties')).properties.paymentCurrency;
  const money = (n) => ({ value: String(n), currency });

  // Staff: a new install makes the first staff member in the background. The plan's names are added.
  const readStaff = async () => (await api('POST', '/bookings/v1/staff-members/query',
    { query: {}, fields: ['RESOURCE_DETAILS'] })).staffMembers || [];
  let staff = [];
  for (let i = 0; i < 15 && !staff.length; i++) {
    staff = await readStaff();
    if (!staff.length) await wait(2000);
  }
  const firstStaff = staff[0].resourceId;
  const wantedStaff = [...new Set([...(plan.staff || []), ...plan.services.flatMap((s) => list(s.staff))])];
  for (const name of wantedStaff) {
    if (!staff.some((m) => m.name === name)) {
      await api('POST', '/bookings/v1/staff-members', { staffMember: { name }, fields: ['RESOURCE_DETAILS'] });
    }
  }
  for (let i = 0; i < 10 && wantedStaff.some((n) => !staff.find((m) => m.name === n)?.resourceId); i++) {
    await wait(2000);
    staff = await readStaff();
  }
  const staffIds = (s) => {
    const ids = list(s.staff).map((n) => staff.find((m) => m.name === n)?.resourceId).filter(Boolean);
    return ids.length ? ids : [firstStaff];
  };

  // Locations and categories: one with the same name is reused.
  const locationId = {};
  if ((plan.locations || []).length) {
    const have = (await api('GET', '/locations/v1/locations')).locations || [];
    for (const l of plan.locations) {
      locationId[l.name] = have.find((x) => x.name === l.name)?.id || (await api('POST', '/locations/v1/locations',
        { location: { name: l.name, timeZone: l.timeZone, address: l.address || { formattedAddress: l.name } } })).location.id;
    }
  }
  const categoryId = {};
  const haveCats = (await api('POST', '/bookings/v2/categories/query', { query: {} })).categories || [];
  for (const name of new Set(plan.services.map((s) => s.category || 'Services'))) {
    categoryId[name] = haveCats.find((c) => c.name === name)?.id ||
      (await api('POST', '/bookings/v2/categories', { category: { name } })).category.id;
  }

  const payment = (s) => {
    const deposit = s.deposit ? { deposit: money(s.deposit), fullUpfrontPaymentAllowed: s.payInFull === true } : {};
    const monthly = s.price != null && typeof s.price === 'object' && s.price.monthly != null;
    // `payment` says how: online, inPerson or both. A deposit and a monthly price are paid online only
    // (Wix: a deposit needs online on and in person off).
    // Not booked online: paid in person.
    const paid = s.onlineBooking === false ? { online: false, inPerson: true } : monthly || s.deposit ? { online: true, inPerson: false }
      : { online: s.payment !== 'inPerson', inPerson: s.payment === 'inPerson' || s.payment === 'both' };
    if (monthly) {
      if (s.type !== 'COURSE') throw new Error(`service "${s.name}": a monthly price is for a COURSE`);
      const day = s.price.firstPayment ?? (s.weekly && s.weekly.start);
      const start = new Date(`${day}T00:00:00Z`);
      if (isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== day) throw new Error(`service "${s.name}": a monthly price needs price.firstPayment or weekly.start as "YYYY-MM-DD"`);
      return { rateType: 'SUBSCRIPTION', subscription: { amountPerBillingCycle: money(s.price.monthly), frequency: 'MONTHLY',
        totalPayments: Math.max(2, s.price.payments || 2), firstChargeDate: 'CHECKOUT',
        recurringStartDate: start.toISOString() }, options: paid };
    }
    if (s.price != null && typeof s.price === 'object') {
      const amounts = choicesOf(s).map((c) => Number(c.price));
      const range = amounts.length ? { minPrice: money(Math.min(...amounts)), maxPrice: money(Math.max(...amounts)) } : {};
      return { rateType: 'VARIED', varied: { defaultPrice: money(amounts.length ? Math.min(...amounts) : s.price.from), ...range, ...deposit },
        options: { ...paid, deposit: !!s.deposit } };
    }
    if (s.priceText) return { rateType: 'CUSTOM', custom: { description: s.priceText }, options: { online: false, inPerson: true } };
    if (s.free || s.price == null) return { rateType: 'NO_FEE', options: { online: false, inPerson: true } };
    return { rateType: 'FIXED', fixed: { price: money(s.price), ...deposit }, options: { ...paid, deposit: !!s.deposit } };
  };
  // A service the site already has under the same name is reused as it is: no second copy, and none
  // of its sessions, price option, add-ons or image is written again. Only its plan link is.
  const haveServices = {};
  for (let offset = 0; ; offset += 100) {
    const page = (await api('POST', '/bookings/v2/services/query', { query: { paging: { limit: 100, offset } } })).services || [];
    for (const s of page) if (s.name && !haveServices[s.name]) haveServices[s.name] = s;
    if (page.length < 100) break;
  }
  const reused = plan.services.filter((s) => haveServices[s.name]).map((s) => ({ plan: s, item: haveServices[s.name] }));
  const wanted = plan.services.filter((s) => !haveServices[s.name]);
  // A waitlist, a limit of seats in one booking, policy text or how far ahead booking opens is a booking
  // policy of the service, made only for a service being created.
  const policyId = {};
  for (const s of wanted.filter((x) => x.waitlist != null || x.maxParticipants != null || x.policyText || x.bookingOpensDaysBefore)) {
    policyId[s.name] = (await api('POST', '/bookings/v1/booking-policies', { bookingPolicy: { name: `${s.name} policy`,
      ...(s.waitlist != null ? { waitlistPolicy: { enabled: true, capacity: s.waitlist, reservationTimeInMinutes: 10 } } : {}),
      ...(s.maxParticipants != null ? { participantsPolicy: { enabled: true, maxParticipantsPerBooking: s.maxParticipants } } : {}),
      ...(s.policyText ? { customPolicyDescription: { enabled: true, description: s.policyText } } : {}),
      ...(s.bookingOpensDaysBefore ? { limitEarlyBookingPolicy: { enabled: true, earliestBookingInMinutes: s.bookingOpensDaysBefore * 1440 } } : {}) } })).bookingPolicy.id;
  }
  const services = wanted.map((s) => ({
    type: s.type, name: s.name, description: s.description, tagLine: s.tagLine,
    defaultCapacity: s.capacity || (s.type === 'APPOINTMENT' ? 1 : undefined),
    onlineBooking: { enabled: s.onlineBooking !== false, requireManualApproval: s.requireManualApproval === true, allowMultipleRequests: false },
    payment: payment(s),
    category: { id: categoryId[s.category || 'Services'] },
    // Each named business location, else the default one; at the customer's place: alone, or beside them.
    locations: [...(s.atCustomer && !placesOf(s).length ? [] : placesOf(s).length ? placesOf(s).map((n) => ({ type: 'BUSINESS', business: { id: locationId[n] } })) : [{ type: 'BUSINESS' }]),
      ...(s.atCustomer ? [{ type: 'CUSTOMER' }] : [])],
    ...(policyId[s.name] ? { bookingPolicy: { id: policyId[s.name] } } : {}),
    ...(s.type === 'APPOINTMENT'
      ? { schedule: { availabilityConstraints: { sessionDurations: byLength(s) ? choicesOf(s).map((c) => c.minutes) : [s.duration || 60] } },
          staffMemberIds: staffIds(s) }
      : {})
  }));
  const created = services.length ? await api('POST', '/bookings/v2/bulk/services/create', { services, returnEntity: true }) : { results: [] };
  // Each result is matched to its request by itemMetadata.originalIndex (the results' order isn't the
  // request's; an index of 0 can be left out once any result has one); a service without an id is not
  // created. A result with the id only is read back for its schedule and slug.
  const made = [];
  const indexed = (created.results || []).some((r) => r.itemMetadata.originalIndex != null);
  for (const [k, r] of (created.results || []).entries()) {
    const s = wanted[indexed ? r.itemMetadata.originalIndex || 0 : k];
    const id = (r.item && r.item.id) || r.itemMetadata.id;
    if (!r.itemMetadata.success || !id) {
      failed.push({ name: s.name, error: r.itemMetadata.error || 'no service id returned' });
      continue;
    }
    const item = r.item || (await api('GET', `/bookings/v2/services/${id}`).then((x) => x.service, () => null)) || {};
    made.push({ plan: s, item: { ...item, id } });
  }

  // A price by option: one option, and one variant for each choice with its price. Wix does not
  // derive the variants. A choice by length needs a name; by location or by time, the option has no data.
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  const lengthName = (m) => [Math.floor(m / 60) ? `${Math.floor(m / 60)} hr` : '', m % 60 ? `${m % 60} min` : ''].filter(Boolean).join(' ');
  let priceOptions = 0;
  for (const m of made.filter((x) => choicesOf(x.plan).length)) {
    const s = m.plan;
    const optionId = uuid();
    const option = byLocation(s) ? { id: optionId, type: 'LOCATION' }
      : byTime(s) ? { id: optionId, type: 'DATE_TIME' }
      : byLength(s) ? { id: optionId, type: 'DURATION', durationData: { name: s.price.option || 'Duration' } }
      : { id: optionId, type: 'CUSTOM', customData: { name: s.price.option || 'Option', choices: choicesOf(s).map((c) => c.name) } };
    const choice = (c) => byLocation(s) ? { optionId, businessLocationId: locationId[c.location] }
      : byTime(s) ? { optionId, dateTime: { ruleType: 'HOURS_AND_DAYS', ...(c.name ? { name: c.name } : {}),
          hoursAndDaysRule: { days: c.days.map((d) => d.toUpperCase()), ...(c.from ? { startTime: c.from } : {}), ...(c.to ? { endTime: c.to } : {}) } } }
      : byLength(s) ? { optionId, duration: { minutes: c.minutes, name: c.name || lengthName(c.minutes) } } : { optionId, custom: c.name };
    try {
      await api('POST', '/bookings/v1/serviceOptionsAndVariants', { serviceOptionsAndVariants: { serviceId: m.item.id,
        options: { values: [option] },
        variants: { values: choicesOf(s).map((c) => ({ price: money(c.price), choices: [choice(c)] })) } } });
      priceOptions++;
    } catch (e) {
      failed.push({ name: s.name, priceOption: String(e.message).slice(0, 200) });
    }
  }

  // Add-ons: an add-on with the same name is reused. A group puts add-ons on one service.
  const addOnId = {};
  let addOnGroups = 0;
  if (made.some((x) => (x.plan.addOns || []).length)) {
    for (const a of (await api('POST', '/addons/v1/add-ons/query', { query: { cursorPaging: { limit: 100 } } })).addOns || []) addOnId[a.name] = a.id;
  }
  for (const m of made) {
    for (const g of m.plan.addOns || []) {
      try {
        for (const item of g.items) {
          addOnId[item.name] = addOnId[item.name] || (await api('POST', '/addons/v1/add-ons', { addOn: { name: item.name, price: money(item.price || 0),
            ...(item.minutes ? { durationInMinutes: item.minutes } : { maxQuantity: item.maxQuantity || 1 }) } })).addOn.id;
        }
        const ids = g.items.map((item) => addOnId[item.name]);
        await api('POST', '/bookings/v2/services/add-on-groups/create', { serviceId: m.item.id,
          addOnGroup: { name: g.group || 'Add-ons', maxNumberOfAddOns: g.max || ids.length, addOnIds: ids, ...(g.prompt ? { prompt: g.prompt } : {}) } });
        addOnGroups++;
      } catch (e) {
        failed.push({ name: m.plan.name, addOns: String(e.message).slice(0, 200) });
      }
    }
  }

  // Sessions of classes and courses: `weekly` repeats on each day until `end`, `sessions` are single ones.
  const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const stamp = (d) => d.toISOString().slice(0, 19);
  const events = [];
  for (const m of made.filter((x) => x.plan.type !== 'APPOINTMENT')) {
    const s = m.plan;
    if (!(m.item.schedule && m.item.schedule.id)) {
      if (((s.type === 'CLASS' && s.sessions) || []).length || ((s.weekly && s.weekly.days) || []).length) {
        failed.push({ name: s.name, sessions: 'no schedule id came back, so its sessions were not added' });
      }
      continue;
    }
    const base = { scheduleId: m.item.schedule.id, type: s.type,
      resources: [{ id: staffIds(s)[0], permissionRole: 'WRITER' }],
      ...(s.capacity ? { totalCapacity: s.capacity } : {}) };
    for (const one of (s.type === 'CLASS' && s.sessions) || []) {
      events.push({ event: { ...base, start: { localDate: one.start }, end: { localDate: one.end } } });
    }
    for (const day of (s.weekly && s.weekly.days) || []) {
      const start = new Date(`${s.weekly.start}T${s.weekly.time || '09:00'}:00Z`);
      while (start.getUTCDay() !== DAYS.indexOf(day)) start.setUTCDate(start.getUTCDate() + 1);
      const end = new Date(start.getTime() + (s.weekly.duration || 60) * 60000);
      events.push({ event: { ...base, start: { localDate: stamp(start) }, end: { localDate: stamp(end) },
        recurrenceRule: { frequency: 'WEEKLY', interval: 1, days: [day], until: { localDate: `${s.weekly.end}T23:59:59` } } } });
    }
  }
  let sessions = 0;
  if (events.length) {
    const scheduled = await api('POST', '/calendar/v3/bulk/events/create', { events });
    for (const r of scheduled.results) {
      if (r.itemMetadata.success) sessions++;
      else failed.push({ session: r.itemMetadata.originalIndex, error: r.itemMetadata.error });
    }
  }

  // Pricing plans: the plan (one with the same name is reused), its program definition (it lands a few
  // seconds after the plan), its Bookings pool, one item per covered service. A service is linked once it
  // lists the plan in payment.pricingPlanIds and has payment.options.pricingPlan on.
  if (plans.length) {
    try {
      await api('POST', '/apps-installer-service/v1/app-instance/install',
        { tenant: { tenantType: 'SITE', id: siteId }, appInstance: { appDefId: PLANS_APP, enabled: true } });
    } catch (e) { /* already installed */ }
  }
  const planResults = [];
  // A refused read (a 403, say) fails every plan, reported in each plan's error; the run goes on.
  let plansReadError = null;
  const havePlans = plans.length ? await api('POST', '/pricing-plans/v3/plans/query',
    { query: { filter: { name: { $in: plans.map((p) => p.name) } }, cursorPaging: { limit: 100 } } })
    .then((r) => r.plans || [], (e) => { plansReadError = e; return []; }) : [];
  for (const p of plans) {
    const onSite = [...made, ...reused];
    const covered = list(p.services).map((n) => onSite.find((m) => m.plan.name === n)).filter(Boolean);
    const notCreated = list(p.services).filter((n) => !onSite.some((m) => m.plan.name === n));
    const result = { name: p.name, id: null, services: covered.map((m) => m.plan.name), linked: [], pending: [], error: null };
    planResults.push(result);
    try {
      if (plansReadError) throw new Error(`the plans couldn't be read: ${plansReadError.message}`);
      const free = Number(p.price) === 0;
      const billingCycle = { period: String(p.period || 'MONTH').toUpperCase(), count: 1 };
      result.id = (havePlans.find((x) => x.name === p.name) || (await api('POST', '/pricing-plans/v3/plans', { plan: {
        name: p.name, ...(p.description ? { description: p.description } : {}), visibility: 'PUBLIC', buyable: true, buyerCanCancel: true,
        ...(free ? { purchaseLimits: [{ type: 'PER_MEMBER_LIFETIME', maxCount: 1 }] } : {}),
        pricingVariants: [{ id: uuid(), name: p.name, pricingStrategies: [{ flatRate: { amount: String(p.price) } }],
          billingTerms: p.recurring === false || free
            ? { startType: 'ON_PURCHASE', billingCycle, endType: 'CYCLES_COMPLETED', cyclesCompletedDetails: { billingCycleCount: 1 } }
            : { startType: 'ON_PURCHASE', billingCycle, endType: 'UNTIL_CANCELLED' } }] } })).plan || {}).id;
      if (!result.id) throw new Error('Create Plan returned no plan id');
      // Only a 404 means "not there yet"; any other error stops this plan. The status comes from the
      // error's fields, else from the message's prefix ("Wix API error (404): …").
      let programId;
      for (let i = 0; i < 6 && !programId; i++) {
        if (i) await wait(5000);
        programId = await api('GET', `/benefit-programs/v1/program-definitions/by-namespace-and-external-id?externalId=${result.id}&namespace=${encodeURIComponent(NS)}`)
          .then((r) => r.programDefinition && r.programDefinition.id, (e) => {
            const status = e.status || (e.response && e.response.status) || e.code
              || Number((String(e.message).match(/^Wix API error \((\d{3})\)/) || [])[1]);
            if (status !== 404 && status !== 'NOT_FOUND') throw e;
          });
      }
      if (!programId) throw new Error('its program definition did not appear');
      const pools = (await api('POST', '/benefit-programs/v1/pool-definitions/query',
        { query: { filter: { programDefinitionIds: { $hasSome: [programId] } }, cursorPaging: { limit: 10 } } })).poolDefinitions || [];
      const hasBookings = (d) => ((d && d.details && d.details.benefits) || []).find((b) => b.providerAppId === BOOKINGS_APP);
      const limited = p.sessions != null;
      const pool = pools.find(hasBookings) || (await api('POST', '/benefit-programs/v1/pool-definitions', { cascade: 'IMMEDIATELY', poolDefinition: {
        namespace: NS, displayName: 'Bookings benefit', programDefinitionIds: [programId],
        details: { benefits: [{ benefitKey: uuid(), providerAppId: BOOKINGS_APP, ...(limited ? { price: '1' } : {}), displayName: 'Booking session' }],
          ...(limited ? { creditConfiguration: { amount: String(p.sessions), unitDisplayName: 'Sessions', unitType: 'SESSION' } } : {}) } } })).poolDefinition;
      const itemSetId = (hasBookings(pool) || {}).itemSetId;
      if (!itemSetId) throw new Error('its pool definition has no Bookings item set');
      if (!covered.length) throw new Error(`none of its services was created: ${notCreated.join(', ')}`);
      const items = await api('POST', '/benefit-programs/v1/bulk/items/create', { returnEntity: true, items: covered.map((m) => ({
        namespace: NS, category: '', providerAppId: BOOKINGS_APP, itemSetId, externalId: m.item.id, displayName: m.plan.name })) });
      const refused = (items.results || []).filter((r) => !r.itemMetadata.success && (r.itemMetadata.error || {}).code !== 'ALREADY_EXISTS');
      if (refused.length) throw new Error(`linking failed: ${JSON.stringify(refused.map((r) => r.itemMetadata.error)).slice(0, 300)}`);
      for (let i = 0; i < 6 && result.linked.length < covered.length; i++) {
        if (i) await wait(5000);
        for (const m of covered.filter((x) => !result.linked.includes(x.plan.name))) {
          const pay = await api('GET', `/bookings/v2/services/${m.item.id}`).then((r) => r.service.payment || {}, () => ({}));
          if ((pay.pricingPlanIds || []).includes(result.id) && pay.options && pay.options.pricingPlan === true) result.linked.push(m.plan.name);
        }
      }
      // The link exists; Wix lists the plan on a service some seconds later, sometimes after this
      // wait. That is `pending`, not an error: nothing is missing and nothing is run again for it.
      result.pending = result.services.filter((n) => !result.linked.includes(n));
      if (notCreated.length) result.error = `not created, so not linked: ${notCreated.join(', ')}`;
    } catch (e) {
      result.error = String(e.message).slice(0, 300);
    }
  }

  // Images: imageUrl or imageMediaId on a service. The revision is read just before the change: the
  // price option and the add-on groups have moved it on since the create.
  let images = 0;
  for (const m of made.filter((x) => x.plan.imageUrl || x.plan.imageMediaId)) {
    try {
      const file = m.plan.imageMediaId
        ? { id: m.plan.imageMediaId, url: `https://static.wixstatic.com/media/${m.plan.imageMediaId}` }
        : (await api('POST', '/site-media/v1/files/import',
          { url: m.plan.imageUrl, mimeType: 'image/png', displayName: `${(m.item.mainSlug || {}).name || 'service'}.png` })).file;
      const image = { id: file.id, url: file.url, width: 1024, height: 1024 };
      const { revision } = (await api('GET', `/bookings/v2/services/${m.item.id}`)).service;
      await api('PATCH', `/bookings/v2/services/${m.item.id}`, { service: { id: m.item.id, revision,
        media: { mainMedia: { image }, coverMedia: { image } } } });
      images++;
    } catch (e) {
      failed.push({ name: m.plan.name, image: String(e.message).slice(0, 200) });
    }
  }

  return { services: [...made, ...reused].map((m) => ({ id: m.item.id, name: m.item.name || m.plan.name, slug: (m.item.mainSlug || {}).name, type: m.item.type || m.plan.type })),
    staff: staff.map((m) => m.name), categories: Object.keys(categoryId), locations: Object.keys(locationId),
    priceOptions, addOnGroups, sessions, images, plans: planResults, failed,
    // Already on the site under that name: reused, not changed.
    preexisting: reused.map((m) => m.plan.name),
    // Services left without their price option: they book at the default price.
    incomplete: failed.filter((f) => f.priceOption).map((f) => f.name) };
}
```

The plan accepts `currency`, `staff` names and `locations` at the top. A service has a `type` of
`APPOINTMENT`, `CLASS` or `COURSE`, a `category`, and one price form: `price` as a number, `price: { from }`,
`price: { option, choices }` (a price for each choice: `name` and `price`, or `minutes` and `price` for a price
by length), `price: { monthly, payments }` (a course paid each month from `firstPayment` or `weekly.start`,
"YYYY-MM-DD"), `priceText`, or `free: true`. A service
with a price can have `payment`: `online` (the default), `inPerson` or `both`. `addOns` is a list of groups,
each with `group`, `prompt`, `max` and `items` (`name`, `price`, and `minutes` for an add-on that adds time).
It can also have `tagLine`, `deposit` (paid online, so the service is paid online only) with `payInFull`, `duration` in minutes,
`capacity`, `waitlist`, `maxParticipants`, `requireManualApproval`, `staff`, `location`, and an
image as `imageUrl` or as `imageMediaId`, the id of a file in the Media Manager of the site.
`atCustomer: true` puts an appointment at the customer's place (the booking form asks for their
address). A business that serves both at its own address and at the customer's gets two services:
one with `location`, one with `atCustomer` (one service with both shows each time twice and asks every
visitor for an address). A class or a
course gets its sessions from `weekly`; a class also from `sessions`. The times are local times, in the future.

`plans` at the top are pricing plans, each linked to the services it pays for: `name`, `price`,
`services` (names from `services`, none with `requireManualApproval`), `sessions` per period (omit
for unlimited), `period` (`WEEK`, `MONTH`, the default, or `YEAR`), `recurring` (the default for a
paid plan: renews until cancelled; `false`: paid once, valid one period) and `description`. `price: 0`
is a free plan: one period, one per buyer, never recurring. A plan with the same name is reused. The
result's `plans[]` says per plan which services show the plan (`linked`), which are linked and do not show it yet (`pending`: Wix lists the plan on a service some seconds later; nothing to run again), and, in `error`, what didn't link. A service the site already has under the same name is not created again: it is in `preexisting`, and the function can run twice.

## Step 5: what the pages import

- The list of services: `createServicesStore(options)` in `/js/wix/services-store.js`.
- The booking of one service: `createBookingFlowStore(service)` in `/js/wix/booking-flow-store.js`.
- The reads: `fetchServices` and `fetchServiceBySlug` in `/js/wix/services.js`.
- The phone field's picker: `phoneCountryOptions(allowed)` and `phoneCountryLabel(iso2)` in `/js/wix/phone-core.js`.
- A failed booking as the visitor's sentence: the flow store's `error` already is one;
  `toBookingFailure(e)` in `/js/wix/booking-errors-core.js` maps an error from a direct `bookService` call.

A name that a module does not export stops the whole page. `static.md` shows how to use each one.

## Step 5: the visitor read

```javascript
async function run() {
  const clientId = '<appId from step 2>';
  const tokenRes = await fetch('https://www.wixapis.com/oauth2/token', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, grantType: 'anonymous' }) });
  const token = (await tokenRes.json()).access_token;
  const res = await fetch('https://www.wixapis.com/bookings/v2/services/query', { method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { paging: { limit: 20, offset: 0 } } }) });
  const data = await res.json();
  return { status: res.status, count: (data.services || []).length, names: (data.services || []).map((s) => s.name) };
}
```

The check passes when the names are the services that step 4 created.
