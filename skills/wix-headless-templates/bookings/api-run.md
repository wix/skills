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

  // A price by option: `choices` with a `name`, `minutes` (by length), `location` (by business location),
  // `days` (by day and time, with both `from` and `to` "HH:mm" or neither), `months` (1 to 12), `dates`
  // ({ start, end, everyYear? }, "YYYY-MM-DD") or `minParticipants` (by group size, with an optional
  // `maxParticipants`) each.
  const whenKinds = (c) => [(c.days || []).length > 0, (c.months || []).length > 0, c.dates != null].filter(Boolean).length;
  const choicesOf = (s) => ((s.price && s.price.choices) || []).filter((c) => c.price != null && (c.name || c.minutes || c.location || whenKinds(c) || c.minParticipants != null));
  const every = (s, ok) => choicesOf(s).length > 0 && choicesOf(s).every(ok);
  const byLength = (s) => every(s, (c) => c.minutes != null);
  const byLocation = (s) => every(s, (c) => c.location);
  const byTime = (s) => every(s, (c) => whenKinds(c) > 0);
  const byGroup = (s) => every(s, (c) => c.minParticipants != null);
  // A group appointment: one booking holds groupSize.min (default 1) to groupSize.max people.
  const isGroup = (s) => s.type === 'APPOINTMENT' && s.groupSize != null;
  // "YYYY-MM-DD" (or with a time) → local "YYYY-MM-DDThh:mm:ss"; null for a date that doesn't exist.
  const localDate = (v, time) => {
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(:\d{2})?)?$/.exec(String(v || ''));
    const day = m && new Date(`${m[1]}T00:00:00Z`);
    if (!m || isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== m[1]) return null;
    return `${m[1]}T${m[2] ? m[2] + (m[3] || ':00') : time}`;
  };
  // The rate a service gets (the same precedence as `payment` below).
  const rateOf = (s) => (s.price != null && typeof s.price === 'object' ? (s.price.monthly != null ? 'SUBSCRIPTION' : 'VARIED')
    : s.priceText ? 'CUSTOM' : s.free || s.price == null ? 'NO_FEE' : 'FIXED');
  // A discount rule's name and dates ("YYYY-MM-DD" is UTC midnight; an end date runs to the end of the day).
  const discountName = (s) => String(s.discount.name || `${s.name} offer`).slice(0, 50);
  const iso = (v, end) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T${end ? '23:59:59' : '00:00:00'}.000Z` : String(v));
  const staffList = (plan.staff || []).map((e) => (typeof e === 'string' ? { name: e } : { name: e.name, gender: e.gender && String(e.gender).toUpperCase() }));
  // The business locations a service is offered at: `location`, `locations` and a price by location's.
  const placesOf = (s) => [...new Set([...list(s.locations), ...list(s.location), ...(byLocation(s) ? choicesOf(s).map((c) => c.location) : [])])];

  // Plan mistakes stop the run before any write. The seed script (seed-bookings.mjs) has the keys this
  // function leaves out: run it instead for those.
  for (const key of ['formFields']) if (plan[key]) throw new Error(`plan key "${key}" is not supported here; run seed-bookings.mjs instead`);
  // Wix has no public call for these: the owner turns them on in the dashboard.
  if (plan.multiServiceAppointments != null) throw new Error('plan key "multiServiceAppointments": multi-service appointments are turned on in the dashboard (Booking Settings); Wix has no public call to set them, and the multi-service page doesn\'t need the setting. Drop this key (turning it on is optional advice for the owner)');
  for (const key of ['genderSelection', 'allowGenderSelection']) if (plan[key] != null) throw new Error(`plan key "${key}": the owner's "any female / any male staff member" setting is turned on in the dashboard; Wix has no public call to set it, and the booking page doesn't need it. Give staff a "gender" in "staff" and drop this key`);
  for (const e of staffList) {
    if (!e.name) throw new Error('staff: every staff member needs a name');
    if (e.gender && !['FEMALE', 'MALE', 'NON_BINARY'].includes(e.gender)) throw new Error(`staff "${e.name}": gender must be one of FEMALE, MALE, NON_BINARY`);
  }
  const inPlans = new Set(plans.flatMap((p) => list(p.services)));
  for (const s of plan.services) {
    for (const key of ['waiver']) if (s[key] != null) throw new Error(`service "${s.name}": "${key}" is not supported here; run seed-bookings.mjs instead`);
    if (Array.isArray(s.weekly) || [...list(s.sessions), ...list(s.weekly)].some((e) => e.location)) throw new Error(`service "${s.name}": a list of "weekly" entries or a session "location" is not supported here; run seed-bookings.mjs instead`);
    if (s.atCustomer && s.type !== 'APPOINTMENT') throw new Error(`service "${s.name}": atCustomer is for an APPOINTMENT (Wix supports the customer's place for appointments only)`);
    for (const n of placesOf(s)) if (!(plan.locations || []).some((l) => l.name === n)) throw new Error(`service "${s.name}" names location "${n}" — add it to the plan's "locations"`);
    if (s.type === 'COURSE' && placesOf(s).length > 1) throw new Error(`service "${s.name}": a COURSE is held at one location; give it one "location"`);
    if (s.policyText != null && !(typeof s.policyText === 'string' && s.policyText.trim() && s.policyText.length <= 2500)) throw new Error(`service "${s.name}": policyText must be text of at most 2500 characters`);
    if (s.bookingOpensDaysBefore != null && !(Number.isInteger(Number(s.bookingOpensDaysBefore)) && Number(s.bookingOpensDaysBefore) > 0)) throw new Error(`service "${s.name}": bookingOpensDaysBefore must be a positive whole number of days`);
    if (s.reschedule != null && typeof s.reschedule !== 'boolean') throw new Error(`service "${s.name}": reschedule is true (clients may move their booking online) or false`);
    if (byTime(s) && choicesOf(s).some((c) => (c.from == null) !== (c.to == null))) throw new Error(`service "${s.name}": a price by day and time needs both "from" and "to" on a choice, or neither for the whole day`);
    if (byTime(s) && choicesOf(s).some((c) => whenKinds(c) !== 1 || ((c.from != null || c.to != null) && !(c.days || []).length))) throw new Error(`service "${s.name}": a price by when needs one of "days" (with "from" / "to"), "months" or "dates" on each choice`);
    if (byTime(s) && choicesOf(s).some((c) => c.months && (c.months.some((m) => !(Number.isInteger(m) && m >= 1 && m <= 12)) || new Set(c.months).size !== c.months.length))) throw new Error(`service "${s.name}": a price by month needs "months" as different whole numbers from 1 to 12`);
    if (byTime(s) && choicesOf(s).some((c) => c.dates && (!localDate(c.dates.start, '00:00:00') || !localDate(c.dates.end, '23:59:59') || localDate(c.dates.start, '00:00:00') > localDate(c.dates.end, '23:59:59')))) throw new Error(`service "${s.name}": a price by date range needs "dates" as { "start", "end" } real dates "YYYY-MM-DD", the end not before the start`);
    const whole = (n) => Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 999;
    if (byGroup(s) && choicesOf(s).some((c) => !whole(c.minParticipants) || (c.maxParticipants != null && (!whole(c.maxParticipants) || c.maxParticipants < c.minParticipants)))) throw new Error(`service "${s.name}": a price by group size needs minParticipants (and maxParticipants, not below it) as whole numbers from 1 to 999`);
    if (byGroup(s) && isGroup(s) && Number(s.groupSize.max) > 999) throw new Error(`service "${s.name}": a price by group size reaches 999 people, so groupSize.max can be 999 at most`);
    if (byGroup(s) && s.type === 'APPOINTMENT' && !isGroup(s)) throw new Error(`service "${s.name}": a price by group size is for a CLASS or a COURSE, or an APPOINTMENT with "groupSize" (more than one person per booking)`);
    if (s.type === 'APPOINTMENT' && s.capacity != null && Number(s.capacity) !== 1) throw new Error(`service "${s.name}": an appointment holds one booking per time (Wix: capacity 1); for several people in one booking give it "groupSize": { "min", "max" }`);
    if (s.groupSize != null) {
      const min = Number(s.groupSize.min ?? 1);
      const max = Number(s.groupSize.max);
      if (s.type !== 'APPOINTMENT') throw new Error(`service "${s.name}": groupSize is for an APPOINTMENT (a group appointment); a class or a course takes "capacity"`);
      if (!(Number.isInteger(min) && min >= 1) || !(Number.isInteger(max) && max >= 2 && max <= 1000) || min > max) throw new Error(`service "${s.name}": groupSize needs "max" as a whole number from 2 to 1000 and "min" (default 1) from 1 up to "max"`);
      if (s.maxParticipants != null && Number(s.maxParticipants) < min) throw new Error(`service "${s.name}": maxParticipants (${s.maxParticipants}) is below groupSize.min (${min}), so no group could book; raise it to at least ${min} or leave it out`);
    }
    if (s.waitlist != null && (!(Number.isInteger(Number(s.waitlist)) && Number(s.waitlist) >= 1) || s.type === 'APPOINTMENT')) throw new Error(`service "${s.name}": waitlist is a positive whole number of spots on a CLASS or a COURSE`);
    if (s.payment != null && !['online', 'inPerson', 'both', 'plan'].includes(s.payment)) throw new Error(`service "${s.name}": payment must be one of "online", "inPerson", "both", "plan"`);
    if (s.payment === 'plan') {
      // Wix takes no plan for manual approval or a group appointment; a deposit and a monthly price are paid online.
      if (s.requireManualApproval || isGroup(s) || s.deposit || rateOf(s) === 'SUBSCRIPTION' || s.onlineBooking === false) throw new Error(`service "${s.name}": payment "plan" can't go with requireManualApproval, groupSize, a deposit, a monthly price or onlineBooking: false`);
      if (!inPlans.has(s.name)) throw new Error(`service "${s.name}": payment "plan" needs a plan in "plans" whose "services" names it`);
    }
    if (s.discount != null) {
      const d = s.discount;
      if ((d.percent == null) === (d.amount == null)) throw new Error(`service "${s.name}": discount needs one of "percent" or "amount"`);
      if (d.percent != null && !(d.percent >= 0.1 && d.percent <= 100)) throw new Error(`service "${s.name}": discount percent must be from 0.1 to 100`);
      if (d.amount != null && !(d.amount > 0 && (typeof s.price !== 'number' || d.amount < s.price))) throw new Error(`service "${s.name}": discount amount must be above 0 and below the price`);
      if (d.name != null && !(String(d.name).trim() && String(d.name).length <= 50)) throw new Error(`service "${s.name}": discount name must be text of at most 50 characters`);
      if ((d.start != null && isNaN(new Date(iso(d.start)).getTime())) || (d.end != null && isNaN(new Date(iso(d.end, true)).getTime())) || (d.start != null && d.end != null && new Date(iso(d.start)) >= new Date(iso(d.end, true)))) throw new Error(`service "${s.name}": discount start / end must be "YYYY-MM-DD" dates, the end after the start`);
      if (!['FIXED', 'VARIED'].includes(rateOf(s))) throw new Error(`service "${s.name}": discount needs a fixed or varied price (a free, quoted or monthly price has nothing the checkout discounts)`);
      if (s.payment === 'inPerson' || s.onlineBooking === false) throw new Error(`service "${s.name}": discount is taken off at the Wix checkout, so the service must be paid online`);
    }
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
      if (isGroup(s)) throw new Error(`plan "${p.name}": service "${n}" is a group appointment (groupSize), and Wix can't take a plan for one`);
    }
  }

  // The currency is set first: a price is stored in the currency the site has when the service is created.
  if (plan.currency) {
    await api('PATCH', '/site-properties/v4/properties',
      { properties: { paymentCurrency: plan.currency }, fields: { paths: ['paymentCurrency'] } });
  }
  const currency = plan.currency || (await api('GET', '/site-properties/v4/properties')).properties.paymentCurrency;
  const money = (n) => ({ value: String(n), currency });

  // Staff: a new install makes the first staff member in the background. The plan's names are added, with
  // their gender; one the site has with no gender gets it (a gender already set is kept).
  const readStaff = async () => (await api('POST', '/bookings/v1/staff-members/query',
    { query: {}, fields: ['RESOURCE_DETAILS'] })).staffMembers || [];
  let staff = [];
  for (let i = 0; i < 15 && !staff.length; i++) {
    staff = await readStaff();
    if (!staff.length) await wait(2000);
  }
  const firstStaff = staff[0].resourceId;
  const wantedStaff = [...new Set([...staffList.map((e) => e.name), ...plan.services.flatMap((s) => list(s.staff))])];
  for (const name of wantedStaff) {
    const gender = (staffList.find((e) => e.name === name) || {}).gender;
    const have = staff.find((m) => m.name === name);
    if (!have) {
      await api('POST', '/bookings/v1/staff-members', { staffMember: { name, ...(gender ? { gender } : {}) }, fields: ['RESOURCE_DETAILS'] });
    } else if (gender && !['FEMALE', 'MALE', 'NON_BINARY'].includes(have.gender)) {
      await api('PATCH', `/bookings/v1/staff-members/${have.id}`, { staffMember: { id: have.id, revision: have.revision, gender } });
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
  for (const s of wanted.filter((x) => x.waitlist != null || x.maxParticipants != null || x.groupSize != null || x.policyText || x.bookingOpensDaysBefore || x.reschedule === true)) {
    policyId[s.name] = (await api('POST', '/bookings/v1/booking-policies', { bookingPolicy: { name: `${s.name} policy`,
      ...(s.waitlist != null ? { waitlistPolicy: { enabled: true, capacity: s.waitlist, reservationTimeInMinutes: 10 } } : {}),
      ...(s.maxParticipants != null || s.groupSize != null ? { participantsPolicy: { enabled: true, maxParticipantsPerBooking: s.maxParticipants ?? s.groupSize.max } } : {}),
      ...(s.policyText ? { customPolicyDescription: { enabled: true, description: s.policyText } } : {}),
      ...(s.bookingOpensDaysBefore ? { limitEarlyBookingPolicy: { enabled: true, earliestBookingInMinutes: s.bookingOpensDaysBefore * 1440 } } : {}),
      ...(s.reschedule === true ? { reschedulePolicy: { enabled: true, limitLatestReschedule: false, latestRescheduleInMinutes: 1440 } } : {}) } })).bookingPolicy.id;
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
          staffMemberIds: staffIds(s),
          // A group appointment: one booking holds min to max people; the capacity stays 1.
          ...(isGroup(s) ? { multipleParticipants: { enabled: true, minGroupSize: s.groupSize.min || 1, maxGroupSize: s.groupSize.max } } : {}) }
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
  // derive the variants. A choice by length needs a name; by location, by time or by group size, the option has no data.
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  const lengthName = (m) => [Math.floor(m / 60) ? `${Math.floor(m / 60)} hr` : '', m % 60 ? `${m % 60} min` : ''].filter(Boolean).join(' ');
  let priceOptions = 0;
  for (const m of made.filter((x) => choicesOf(x.plan).length)) {
    const s = m.plan;
    const optionId = uuid();
    const option = byLocation(s) ? { id: optionId, type: 'LOCATION' }
      : byTime(s) ? { id: optionId, type: 'DATE_TIME' }
      : byGroup(s) ? { id: optionId, type: 'NUMBER_OF_PARTICIPANTS' }
      : byLength(s) ? { id: optionId, type: 'DURATION', durationData: { name: s.price.option || 'Duration' } }
      : { id: optionId, type: 'CUSTOM', customData: { name: s.price.option || 'Option', choices: choicesOf(s).map((c) => c.name) } };
    const choice = (c) => byLocation(s) ? { optionId, businessLocationId: locationId[c.location] }
      : byTime(s) ? { optionId, dateTime: { ...(c.name ? { name: c.name } : {}),
          ...((c.months || []).length ? { ruleType: 'MONTHS', monthsRule: { months: c.months } }
            : c.dates ? { ruleType: 'DATE_RANGE', dateRangeRule: { localStartDate: localDate(c.dates.start, '00:00:00'),
                localEndDate: localDate(c.dates.end, '23:59:59'), ...(c.dates.everyYear ? { repeatsAnnually: true } : {}) } }
            : { ruleType: 'HOURS_AND_DAYS', hoursAndDaysRule: { days: c.days.map((d) => d.toUpperCase()),
                ...(c.from ? { startTime: c.from } : {}), ...(c.to ? { endTime: c.to } : {}) } }) } }
      : byGroup(s) ? { optionId, participantRange: { minParticipants: Number(c.minParticipants),
          maxParticipants: Number(c.maxParticipants != null ? c.maxParticipants : 999), ...(c.name ? { name: c.name } : {}) } }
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

  // Paid only with a plan (payment 'plan'): once a plan links it, online and in person go off. Create
  // Service needs one of them on, so this waits for the link. pricingPlanIds is read-only: not sent back.
  const planOnly = [];
  for (const m of made.filter((x) => x.plan.payment === 'plan')) {
    const result = { name: m.plan.name, done: false, error: null };
    planOnly.push(result);
    try {
      if (!planResults.some((r) => r.linked.includes(m.plan.name) || r.pending.includes(m.plan.name))) throw new Error('no plan linked it, so it stays payable online');
      const { service } = await api('GET', `/bookings/v2/services/${m.item.id}`);
      const { pricingPlanIds, discountInfo, ...pay } = service.payment || {};
      await api('PATCH', `/bookings/v2/services/${m.item.id}`, { service: { id: m.item.id, revision: service.revision,
        payment: { ...pay, options: { ...(pay.options || {}), online: false, inPerson: false, deposit: false, pricingPlan: true } } } });
      result.done = true;
    } catch (e) {
      result.error = String(e.message).slice(0, 200);
    }
  }

  // Automatic discounts: one eCommerce discount rule per service that asks for one, on that service only
  // (a Bookings catalog item: the service id). A rule with the same name is reused. `shown` says whether
  // the service lists it (payment.discountInfo).
  const discounts = [];
  const wantDiscount = made.filter((x) => x.plan.discount);
  if (wantDiscount.length) {
    let haveRules = null;
    try {
      haveRules = (await api('POST', '/ecom/v1/discount-rules/query', { query: { filter: { name: { $in: wantDiscount.map((m) => discountName(m.plan)) } }, cursorPaging: { limit: 100 } } })).discountRules || [];
    } catch (e) {
      for (const m of wantDiscount) discounts.push({ service: m.plan.name, name: discountName(m.plan), id: null, existing: false, shown: false, error: `the discount rules couldn't be read: ${String(e.message).slice(0, 200)}` });
    }
    for (const m of haveRules ? wantDiscount : []) {
      const d = m.plan.discount;
      const result = { service: m.plan.name, name: discountName(m.plan), id: null, existing: false, shown: false, error: null };
      discounts.push(result);
      try {
        const found = haveRules.find((r) => r.name === result.name);
        result.existing = !!found;
        result.id = found ? found.id : (await api('POST', '/ecom/v1/discount-rules', { discountRule: { name: result.name, active: true,
          ...(d.start || d.end ? { activeTimeInfo: { ...(d.start ? { start: iso(d.start) } : {}), ...(d.end ? { end: iso(d.end, true) } : {}) } } : {}),
          discounts: { values: [{ targetType: 'SPECIFIC_ITEMS',
            specificItemsInfo: { scopes: [{ id: `specific_${BOOKINGS_APP}`, type: 'CATALOG_ITEM', catalogItemFilter: { catalogAppId: BOOKINGS_APP, catalogItemIds: [m.item.id] } }] },
            ...(d.percent != null ? { discountType: 'PERCENTAGE', percentage: d.percent } : { discountType: 'FIXED_AMOUNT', fixedAmount: String(d.amount) }) }] } } })).discountRule.id;
      } catch (e) {
        result.error = String(e.message).slice(0, 200);
      }
    }
    const withRule = discounts.filter((r) => r.id);
    if (withRule.length) {
      const ids = withRule.map((r) => made.find((m) => m.plan.name === r.service).item.id);
      const read = await api('POST', '/bookings/v2/services/query', { query: { filter: { id: { $in: ids } }, paging: { limit: 100 } },
        conditionalFields: ['DISCOUNT_INFO_DETAILS'] }).catch(() => ({}));
      for (const r of withRule) {
        const id = made.find((m) => m.plan.name === r.service).item.id;
        const sv = (read.services || []).find((x) => x.id === id);
        r.shown = !!(sv && sv.payment && sv.payment.discountInfo && sv.payment.discountInfo.discountName);
      }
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
    priceOptions, addOnGroups, sessions, images, plans: planResults, planOnly, discounts, failed,
    // Already on the site under that name: reused, not changed.
    preexisting: reused.map((m) => m.plan.name),
    // Services left without their price option: they book at the default price.
    incomplete: failed.filter((f) => f.priceOption).map((f) => f.name) };
}
```

The plan accepts `currency`, `staff` (names, or `{ name, gender }` with `FEMALE`, `MALE` or `NON_BINARY`) and `locations` at the top. A service has a `type` of
`APPOINTMENT`, `CLASS` or `COURSE`, a `category`, and one price form: `price` as a number, `price: { from }`,
`price: { option, choices }` (a price for each choice: `name` and `price`, or `minutes` and `price` for a price
by length, `location` for a price by location, `days` for a price by day and time, `months` (1 to 12) for a price by
month, `dates: { start, end, everyYear }` ("YYYY-MM-DD") for a price by date range, or `minParticipants`,
an optional `maxParticipants` and an optional `name` for a price by group size on a class, a course or a group appointment), `price: { monthly, payments }` (a course paid each month from `firstPayment` or `weekly.start`,
"YYYY-MM-DD"), `priceText`, or `free: true`. A service
with a price can have `payment`: `online` (the default), `inPerson`, `both`, or `plan` (paid only with a pricing plan
that names it; switched once the plan is linked, reported in `planOnly`). `discount: { name, percent | amount, start, end }`
on a service paid online is an automatic discount on that service (an eCommerce discount rule; `discounts[].shown`
says whether the service lists it). `addOns` is a list of groups,
each with `group`, `prompt`, `max` and `items` (`name`, `price`, and `minutes` for an add-on that adds time).
It can also have `tagLine`, `deposit` (paid online, so the service is paid online only) with `payInFull`, `duration` in minutes,
`capacity`, `waitlist` (a class or a course), `maxParticipants`, `requireManualApproval`, `staff`, `location`, and an
image as `imageUrl` or as `imageMediaId`, the id of a file in the Media Manager of the site.
`groupSize: { min, max }` makes an appointment a group appointment: one booking holds `min` (default 1) to
`max` people (2 to 1000) and fills the time; it can't be paid with a plan. `atCustomer: true` puts an appointment at the customer's place (the booking form asks for their
address). A business that serves both at its own address and at the customer's gets two services:
one with `location`, one with `atCustomer` (one service with both shows each time twice and asks every
visitor for an address). A class or a
course gets its sessions from `weekly`; a class also from `sessions`. The times are local times, in the future.
The owner's settings for multi-service appointments and for "any female / any male staff" have no public call: the plan keys stop the
run. The pages don't need them (the multi-service page works once mounted; the gender choice follows the staff's genders); turning them on in the dashboard is optional advice for the owner. The keys this function leaves out (`formFields`, `waiver`,
weekly lists and session locations) and the test-only member plan are in `seed-bookings.mjs` (`SEED.md`).

`plans` at the top are pricing plans, each linked to the services it pays for: `name`, `price`,
`services` (names from `services`, none with `requireManualApproval`), `sessions` per period (omit
for unlimited), `period` (`WEEK`, `MONTH`, the default, or `YEAR`), `recurring` (the default for a
paid plan: renews until cancelled; `false`: paid once, valid one period) and `description`. `price: 0`
is a free plan: one period, one per buyer, never recurring. A plan with the same name is reused. The
result's `plans[]` says per plan which services show the plan (`linked`), which are linked and do not show it yet (`pending`: Wix lists the plan on a service some seconds later; nothing to run again), and, in `error`, what didn't link. A service the site already has under the same name is not created again: it is in `preexisting`, and the function can run twice.

## Step 5: what the pages import

What each step of booking must let the visitor do is in `FLOW.md`; these are the names that do it.

- The list of services: `createServicesStore(options)` and `OTHER_LOCATIONS_ID` in `/js/wix/services-store.js`.
- The booking of one service, from the time to the plan, the cart and a reschedule (`?bookingId=`):
  `createBookingFlowStore(service)` in `/js/wix/booking-flow-store.js`.
- A class timetable across every service (optional): `createTimetableStore(options)` in `/js/wix/timetable-store.js`.
- Several appointments booked back to back (optional): `createMultiServiceStore(options)` in `/js/wix/multi-service-store.js`.
- The reads: `fetchServices` and `fetchServiceBySlug` in `/js/wix/services.js`.
- A link that opens a service with a time picked: `withSlotParams(href, slot)` in `/js/wix/booking-core.js`.
- The listing's JSON-LD: `servicesJsonLd(services, urlOf)` and `jsonLdText(data)` in `/js/wix/services-core.js`.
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

## Read the site

For a site that exists (`wix-headless-kit/guides/existing-site.md`): what its booking business holds, before
the design. It makes the requests of `seed/read-site.mjs` and returns the same summary, with the
requests it made in `calls`. One `ExecuteWixAPI` function. Change only `siteId` and `limit` at
the top.

```javascript
async function run() {
  const siteId = 'META_SITE_ID';
  const limit = 12;

  const calls = [];
  const call = async ({ method = 'POST', path, body, docs }) => {
    const entry = { method, path: path.split('?')[0], docs };
    calls.push(entry);
    try {
      const res = await wix.request({ scope: 'site', siteId, method, url: 'https://www.wixapis.com' + path, body });
      entry.status = res.status;
      return res.data;
    } catch (e) {
      entry.error = String(e.message).slice(0, 200);
      throw e;
    }
  };
  const tryCall = async (opts) => { try { return await call(opts); } catch (e) { return null; } };
  const installed = async (appId) => {
    const r = await tryCall({ method: 'GET', path: '/apps-installer-service/v1/app-instances' });
    return r ? (r.appInstances ?? []).some((a) => a.appDefId === appId || a.appId === appId) : null;
  };
  const api = { call, tryCall, installed };

  // From here to the end of `read`: seed/read-site.mjs, as it is written there.
  const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";
  const D = "https://dev.wix.com/docs/api-reference/business-solutions/bookings";
  const read = async (api, { limit }) => {
    const services = await api.call({ path: "/_api/bookings/v2/services/query", body: { query: { paging: { limit }, filter: { hidden: { $eq: false } } } }, docs: `${D}/services/services-v2/query-services` });
    const staff = await api.tryCall({ path: "/bookings/v1/staff-members/query", body: { query: {}, fields: ["RESOURCE_DETAILS"] }, docs: `${D}/staff-members/staff-members/query-staff-members` });
    const cats = await api.tryCall({ path: "/bookings/v2/categories/query", body: { query: {} }, docs: `${D}/services/categories-v2/query-categories` });
    return {
      serviceCount: services.pagingMetadata?.total ?? (services.services ?? []).length,
      services: (services.services ?? []).map((s) => ({
        name: s.name, slug: s.mainSlug?.name ?? null, type: s.type ?? null,
        category: s.category?.name ?? null,
        price: s.payment?.fixed?.price ? `${s.payment.fixed.price.value} ${s.payment.fixed.price.currency}` : s.payment?.varied?.defaultPrice ? `from ${s.payment.varied.defaultPrice.value} ${s.payment.varied.defaultPrice.currency}` : (s.payment?.rateType ?? null),
        durationMinutes: s.schedule?.availabilityConstraints?.sessionDurations?.[0] ?? null,
        online: s.payment?.options?.online ?? false, inPerson: s.payment?.options?.inPerson ?? false, media: s.media?.mainMedia ? 1 : 0,
      })),
      staff: (staff?.staffMembers ?? []).map((m) => m.name),
      categories: (cats?.categories ?? []).map((c) => ({ id: c.id, name: c.name })),
    };
  };

  const out = { installed: await installed(BOOKINGS_APP_ID) };
  if (out.installed === false) return { ...out, scope: 'the app is not installed on this site: nothing to read', calls };
  try {
    Object.assign(out, await read(api, { limit }));
  } catch (e) {
    out.error = String(e.message).slice(0, 300);
  }
  return { ...out, calls };
}
```

A list here is one page, and a count is the whole site. The pages read everything live, so this
is for the design: how much there is and what it is like.
