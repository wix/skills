// Bookings seed — a BUILD-TIME script, never shipped in the app. Run from the project root
// (where wix.config.json lives) with a plan file:
//
//   node <SKILL_ROOT>/templates/bookings/seed/seed-bookings.mjs plan.json
//
// It mints its own site token via the Wix CLI, installs the Wix Bookings app if needed,
// resolves the staff resources (polling — a fresh install provisions the owner async; extra staff
// named in the plan are created), creates extra business locations and booking policies the plan
// asks for, creates categories (idempotent by name) and services (bulk; APPOINTMENT + CLASS +
// COURSE mixed; FIXED / VARIED / CUSTOM / NO_FEE / SUBSCRIPTION pricing, online and in-person
// payment, deposits, manual approval), the price option of a service priced by choice (its options
// and variants), add-ons and their groups, schedules CLASS sessions and the weekly recurring
// sessions of classes and courses, imports+attaches images, and creates the pricing plans the plan
// lists and links each to the services it covers. Prints a JSON result to stdout.
//
// Plan shape (see SEED.md):
//   { "currency"?, "staff"?: ["Name"], "locations"?: [{ "name", "timeZone", "address"? }],
//     "plans"?: [{ "name", "price", "services": [names], "sessions"?, "period"? ("WEEK"|"MONTH"|"YEAR"), "recurring"?, "description"? }],
//     "services": [{ "type": "APPOINTMENT"|"CLASS"|"COURSE", "name", "description", "tagLine"?,
//                    "price"? (number | { "from": number } | { "option": "Hair length", "choices": [{ "name", "price" }] }
//                              | { "option": "Duration", "choices": [{ "minutes", "price" }] } | { "monthly": number, "payments": number, "firstPayment"? }),
//                    "priceText"?, "free"?, "payment"? ("online" | "inPerson" | "both"), "deposit"?, "payInFull"?,
//                    "addOns"?: [{ "group"?, "prompt"?, "max"?, "items": [{ "name", "price", "minutes"? | "maxQuantity"? }] }],
//                    "duration"? (APPOINTMENT, minutes), "capacity"?, "waitlist"?, "maxParticipants"?,
//                    "requireManualApproval"?, "conferencing"?, "staff"? (name | [names]), "location"? (name), "atCustomer"? (APPOINTMENT),
//                    "category"? (name), "imageMediaId"? | "imageUrl"? | "imagePath"? | "imagePrompt"?,
//                    "sessions"?: [{ "start", "end", "capacity"? }],            // CLASS: one-off sessions, local "YYYY-MM-DDThh:mm:ss"
//                    "weekly"?: { "days": ["MONDAY"], "time": "18:00", "duration": 60, "start", "end" } }] }  // CLASS or COURSE: recurring
//
// Seeding is ADDITIVE — never deletes or overwrites existing content. Unexpected shapes →
// read the live API reference; every call below carries a docs: line with its reference page.
import { setSiteCurrency } from "../../shared/seed/site.mjs";
import { readFileSync } from "node:fs";
import { resolveItemImages } from "../../shared/seed/images.mjs";
import { seedSiteId } from "../../shared/seed/site-context.mjs";
import { wixToken } from "../../shared/seed/wix-cli.mjs";
import { isMain } from "../../shared/seed/main.mjs";

const API = "https://www.wixapis.com";
const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";
const PRICING_PLANS_APP_ID = "1522827f-c56c-a5c9-2ac9-00f9e6ae12d3";
const PLANS_NAMESPACE = "@wix/pricing-plans";
const PLAN_PERIODS = ["WEEK", "MONTH", "YEAR"]; // a billing cycle can't be shorter than 7 days
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

export function makeCtx({ cwd = process.cwd() } = {}) {
  // The content site: the config's site, or the parent on a migration preview (site-context.mjs stops
  // a seed there unless --allow-parent is passed after the user confirmed).
  const siteId = seedSiteId({ cwd, argv: process.argv });
  const token = wixToken(siteId, cwd);
  return { token, siteId };
}

async function req(ctx, path, { method = "POST", body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${ctx.token}`,
      "wix-site-id": ctx.siteId,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
  return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const money = (n, currency) => ({ value: String(n), currency: currency ?? "USD" });

// "1 hr 30 min": the name a duration choice gets when the plan gives none (Wix requires one).
const minutesLabel = (m) => [Math.floor(m / 60) ? `${Math.floor(m / 60)} hr` : "", m % 60 ? `${m % 60} min` : ""].filter(Boolean).join(" ");

// The choices of a price given as { option, choices }: [{ name | minutes, price }] with a price each.
const priceChoices = (s) => (Array.isArray(s.price?.choices) ? s.price.choices.filter((c) => c && c.price != null && (c.name || c.minutes)) : []);
const isDurationOption = (s) => priceChoices(s).length > 0 && priceChoices(s).every((c) => c.minutes != null);

// plain service -> flat Services V2 create object.
//   price: number -> FIXED; { from } -> VARIED (defaultPrice); { option, choices } -> VARIED with the
//   choices' lowest price as the default and the range in minPrice/maxPrice (the option itself is created
//   after the service, createPriceOption); { monthly, payments } -> SUBSCRIPTION (courses);
//   priceText -> CUSTOM; omitted / free -> NO_FEE.
//   payment: "online" (the default for a priced service), "inPerson", or "both" (the visitor chooses).
//   deposit -> payment.options.deposit + the rate's deposit amount; payInFull -> fullUpfrontPaymentAllowed.
//   A deposit is paid online only: online on, in person off (Create Service: deposit true needs online true
//   and inPerson false). A subscription is paid online only.
//   CUSTOM/NO_FEE pay in person (the API needs one option true even for NO_FEE).
export function buildService(s) {
  const isAppointment = s.type === "APPOINTMENT";
  const monthly = s.price != null && typeof s.price === "object" && s.price.monthly != null;
  const varied = !monthly && s.price != null && typeof s.price === "object";
  const custom = !varied && !monthly && typeof s.priceText === "string" && s.priceText.trim();
  const free = !varied && !monthly && !custom && (s.free === true || s.price == null);
  const deposit = s.deposit != null && Number(s.deposit) > 0 ? { deposit: money(s.deposit, s.currency), fullUpfrontPaymentAllowed: s.payInFull === true } : {};
  // How a priced service is paid: the plan's `payment`; only online for a deposit and for a subscription.
  const paid = monthly || deposit.deposit ? { online: true, inPerson: false } : { online: s.payment !== "inPerson", inPerson: s.payment === "inPerson" || s.payment === "both" };
  const choices = priceChoices(s);
  const amounts = choices.map((c) => Number(c.price));
  let payment;
  if (free) payment = { rateType: "NO_FEE", options: { online: false, inPerson: true } };
  else if (custom) payment = { rateType: "CUSTOM", custom: { description: s.priceText.trim() }, options: { online: false, inPerson: true } };
  else if (monthly) {
    if (s.type !== "COURSE") throw new Error(`service "${s.name}": a monthly price is for a COURSE`);
    // A calendar date, read as UTC midnight so the date stays the same in any time zone; one that
    // doesn't exist (2027-02-30) would roll over, so it must read back as written.
    const day = s.price.firstPayment ?? s.weekly?.start;
    const recurringStart = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(recurringStart.getTime()) || recurringStart.toISOString().slice(0, 10) !== day) throw new Error(`service "${s.name}": a monthly price needs price.firstPayment or weekly.start as "YYYY-MM-DD"`);
    payment = { rateType: "SUBSCRIPTION", subscription: {
      amountPerBillingCycle: money(s.price.monthly, s.currency), frequency: "MONTHLY", totalPayments: Math.max(2, Number(s.price.payments ?? 2)),
      firstChargeDate: "CHECKOUT", recurringStartDate: recurringStart.toISOString(),
    }, options: paid };
  } else if (varied) {
    const from = choices.length ? Math.min(...amounts) : s.price.from;
    const range = choices.length ? { minPrice: money(Math.min(...amounts), s.currency), maxPrice: money(Math.max(...amounts), s.currency) } : {};
    payment = { rateType: "VARIED", varied: { defaultPrice: money(from, s.currency), ...range, ...deposit }, options: { ...paid, deposit: !!deposit.deposit } };
  } else payment = { rateType: "FIXED", fixed: { price: money(s.price, s.currency), ...deposit }, options: { ...paid, deposit: !!deposit.deposit } };
  const out = {
    type: s.type,
    name: s.name,
    description: s.description,
    tagLine: s.tagLine,
    defaultCapacity: s.capacity ?? (isAppointment ? 1 : undefined),
    onlineBooking: { enabled: true, requireManualApproval: s.requireManualApproval === true, allowMultipleRequests: false },
    payment,
    category: { id: s.categoryId }, // mandatory for live-site visibility
    locations: serviceLocations(s),
    ...(s.conferencing === true ? { conferencing: { enabled: true } } : {}),
    ...(s.bookingPolicyId ? { bookingPolicy: { id: s.bookingPolicyId } } : {}),
  };
  if (isAppointment) {
    // classes and courses: no sessionDurations. Priced by duration: every choice's length is a session duration.
    out.schedule = { availabilityConstraints: { sessionDurations: isDurationOption(s) ? [...new Set(choices.map((c) => Number(c.minutes)))] : [s.duration ?? 60] } };
    out.staffMemberIds = s.staffMemberIds; // resourceId(s) — non-empty or MISSING_APPOINTMENT_RESOURCES
  }
  return out;
}

// A named business location by id; otherwise the default business location. Never OWNER_BUSINESS on the
// services endpoint. atCustomer: the customer gives the address when booking ({ type: "CUSTOMER" }, no
// options object; appointments only), alone or beside the named business location.
function serviceLocations(s) {
  const business = s.locationId ? { type: "BUSINESS", business: { id: s.locationId } } : { type: "BUSINESS" };
  if (s.atCustomer !== true) return [business];
  atCustomerError(s);
  return s.location || s.locationId ? [business, { type: "CUSTOMER" }] : [{ type: "CUSTOMER" }];
}

// Why a service can't be at the customer's place, thrown; nothing for one that can.
function atCustomerError(s) {
  if (s.atCustomer !== true) return;
  if (s.type !== "APPOINTMENT") throw new Error(`service "${s.name}": atCustomer is for an APPOINTMENT (Wix supports the customer's place for appointments only)`);
}

// ---- pricing plans: bodies ------------------------------------------------------------------------
// Plan → Create Plan (Plans V3) body. recurring (the default for a paid plan): renews every `period` until
// cancelled; recurring: false: paid once, valid for one `period`. A free plan (price 0) is one period, one
// per buyer: Wix refuses a free recurring plan (FREE_PRICING_VARIANT_IS_NOT_RECURRING).
export function buildPlan(p) {
  const period = String(p.period ?? "MONTH").toUpperCase();
  const free = Number(p.price) === 0;
  if (free && p.recurring === true) throw new Error(`plan "${p.name}": a free plan can't be recurring (Wix refuses it); drop "recurring" for one free period`);
  return {
    name: p.name,
    ...(p.description ? { description: p.description } : {}),
    visibility: "PUBLIC",
    buyable: true,
    buyerCanCancel: true,
    ...(free ? { purchaseLimits: [{ type: "PER_MEMBER_LIFETIME", maxCount: 1 }] } : {}),
    pricingVariants: [{
      id: crypto.randomUUID(),
      name: p.name,
      pricingStrategies: [{ flatRate: { amount: String(p.price) } }],
      billingTerms: p.recurring === false || free
        ? { startType: "ON_PURCHASE", billingCycle: { period, count: 1 }, endType: "CYCLES_COMPLETED", cyclesCompletedDetails: { billingCycleCount: 1 } }
        : { startType: "ON_PURCHASE", billingCycle: { period, count: 1 }, endType: "UNTIL_CANCELLED" },
    }],
  };
}

// The Bookings benefit of a plan: `sessions` per period → 1 credit a session; no `sessions` → unlimited (no
// price, no credits: a benefit can't have a price without a creditConfiguration).
export function buildPoolDefinition(programDefinitionId, p) {
  const limited = p.sessions != null;
  return {
    cascade: "IMMEDIATELY",
    poolDefinition: {
      namespace: PLANS_NAMESPACE,
      displayName: "Bookings benefit",
      programDefinitionIds: [programDefinitionId],
      details: {
        benefits: [{ benefitKey: crypto.randomUUID(), providerAppId: BOOKINGS_APP_ID, ...(limited ? { price: "1" } : {}), displayName: "Booking session" }],
        ...(limited ? { creditConfiguration: { amount: String(p.sessions), unitDisplayName: "Sessions", unitType: "SESSION" } } : {}),
      },
    },
  };
}

// One benefit item per covered service: what links the service to the plan.
export function buildPlanItems(itemSetId, services) {
  return {
    items: services.map((s) => ({ namespace: PLANS_NAMESPACE, category: "", providerAppId: BOOKINGS_APP_ID, itemSetId, externalId: s.id, displayName: s.name })),
    returnEntity: true,
  };
}

// Plan entries checked before any write: a name, a price, a known period and covered services that
// exist and can take a plan (Wix: a service with manual approval can't be paid with a plan).
export function validatePlans(plans, services) {
  const byName = new Map(services.map((s) => [s.name, s]));
  for (const p of plans) {
    if (!p?.name) throw new Error("plans: every plan needs a name");
    if (p.price == null || !(Number(p.price) >= 0)) throw new Error(`plan "${p.name}": price must be a number (0 for a free plan)`);
    if (Number(p.price) === 0 && p.recurring === true) throw new Error(`plan "${p.name}": a free plan can't be recurring (Wix refuses it); drop "recurring" for one free period`);
    if (!PLAN_PERIODS.includes(String(p.period ?? "MONTH").toUpperCase())) throw new Error(`plan "${p.name}": period must be one of ${PLAN_PERIODS.join(", ")}`);
    if (p.sessions != null && !(Number.isInteger(Number(p.sessions)) && Number(p.sessions) > 0)) throw new Error(`plan "${p.name}": sessions must be a positive whole number (omit it for unlimited)`);
    const names = Array.isArray(p.services) ? p.services : p.services ? [p.services] : [];
    if (!names.length) throw new Error(`plan "${p.name}": list the services it covers in "services"`);
    for (const n of names) {
      const s = byName.get(n);
      if (!s) throw new Error(`plan "${p.name}" names service "${n}", which is not in the plan's "services"`);
      if (s.requireManualApproval === true) throw new Error(`plan "${p.name}": service "${n}" requires manual approval, and Wix can't take a plan for such a service`);
    }
  }
}

// ---- operations ----------------------------------------------------------------------------------

// docs: https://dev.wix.com/docs/api-reference/articles/work-with-wix-apis/platform/about-apps-created-by-wix.md
export async function installApp(ctx, appDefId) {
  try {
    await req(ctx, "/apps-installer-service/v1/app-instance/install", { body: {
      tenant: { tenantType: "SITE", id: ctx.siteId },
      appInstance: { appDefId, enabled: true },
    } });
  } catch {
    /* already installed is fine */
  }
}
export const installBookingsApp = (ctx) => installApp(ctx, BOOKINGS_APP_ID);

// staffMemberIds takes resourceId, NOT the staff id.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/query-staff-members.md
export async function queryStaff(ctx) {
  const r = await req(ctx, "/bookings/v1/staff-members/query", {
    body: { query: {}, fields: ["RESOURCE_DETAILS"] },
  });
  return (r.staffMembers ?? []).map((m) => ({ resourceId: m.resourceId, id: m.id, name: m.name }));
}

// A fresh install provisions the default "Business Owner" resource ASYNC — poll until it lands.
export async function queryStaffWithRetry(ctx, { tries = 15, delayMs = 2000 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const s = await queryStaff(ctx);
      if (s.length) return s;
    } catch (e) {
      lastErr = e;
    }
    if (i < tries - 1) await sleep(delayMs);
  }
  if (lastErr) throw lastErr;
  return [];
}

// Extra staff members by name — idempotent (an existing name is reused). The response carries the
// resourceId the services need; a missing one is polled from the query.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/create-staff-member.md
export async function createStaff(ctx, names, existing) {
  const byName = new Map(existing.map((m) => [m.name, m]));
  for (const name of names) {
    if (byName.has(name)) continue;
    const r = await req(ctx, "/bookings/v1/staff-members", { body: { staffMember: { name }, fields: ["RESOURCE_DETAILS"] } });
    const m = r.staffMember ?? {};
    byName.set(name, { id: m.id, name, resourceId: m.resourceId ?? m.resource?.id });
  }
  const missing = [...byName.values()].filter((m) => !m.resourceId);
  if (missing.length) {
    for (let i = 0; i < 10; i++) {
      await sleep(2000);
      const fresh = await queryStaff(ctx);
      for (const m of missing) m.resourceId = fresh.find((f) => f.id === m.id || f.name === m.name)?.resourceId;
      if (missing.every((m) => m.resourceId)) break;
    }
  }
  return [...byName.values()];
}

// Extra business locations by name — idempotent. `timeZone` is required by the API; the address is
// what the plan supplies (formattedAddress, city, country).
// docs: https://dev.wix.com/docs/api-reference/business-management/locations/list-locations.md
// docs: https://dev.wix.com/docs/api-reference/business-management/locations/create-location.md
export async function createLocations(ctx, locations) {
  const existing = await req(ctx, "/locations/v1/locations", { method: "GET" });
  const byName = new Map((existing.locations ?? []).map((l) => [l.name, { id: l.id, name: l.name, default: l.default === true }]));
  for (const loc of locations) {
    if (!loc?.name || byName.has(loc.name)) continue;
    if (!loc.timeZone) throw new Error(`location "${loc.name}" needs a timeZone (IANA, e.g. "Europe/Berlin")`);
    const r = await req(ctx, "/locations/v1/locations", { body: { location: { name: loc.name, timeZone: loc.timeZone, address: loc.address ?? { formattedAddress: loc.name } } } });
    byName.set(loc.name, { id: r.location?.id, name: loc.name, default: false });
  }
  return [...byName.values()];
}

// A booking policy per service that asks for a waitlist or a participants cap; the service references it by id.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/policies/booking-policies/create-booking-policy.md
export async function createBookingPolicy(ctx, s) {
  const r = await req(ctx, "/bookings/v1/booking-policies", { body: { bookingPolicy: {
    name: `${s.name} policy`,
    ...(s.waitlist != null ? { waitlistPolicy: { enabled: true, capacity: Number(s.waitlist) } } : {}),
    ...(s.maxParticipants != null ? { participantsPolicy: { maxParticipantsPerBooking: Number(s.maxParticipants) } } : {}),
  } } });
  return r.bookingPolicy?.id;
}

// Every service needs a category.id or it's invisible on the live site. Idempotent by name.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/categories-v2/query-categories.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/categories-v2/create-category.md
export async function createCategories(ctx, names) {
  const existing = await req(ctx, "/bookings/v2/categories/query", { body: { query: {} } });
  const byName = new Map((existing.categories ?? []).map((c) => [c.name, { id: c.id, name: c.name }]));
  const out = [];
  for (const name of names) {
    let cat = byName.get(name);
    if (!cat) {
      const r = await req(ctx, "/bookings/v2/categories", { body: { category: { name } } });
      cat = { id: r.category?.id, name };
      byName.set(name, cat);
    }
    out.push(cat);
  }
  return out;
}

// The site's services by name: a service the plan names that the site already has is reused, never
// created a second time, so running the seed again adds only what is missing.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-services.md
export async function existingServices(ctx) {
  const byName = new Map();
  for (let offset = 0; ; offset += 100) {
    const r = await req(ctx, "/bookings/v2/services/query", { body: { query: { paging: { limit: 100, offset } } } });
    const page = r.services ?? [];
    for (const s of page) if (s.name && !byName.has(s.name)) byName.set(s.name, s);
    if (page.length < 100) break;
  }
  return byName;
}

// Bulk-create services (APPOINTMENT + CLASS + COURSE mixed). Run AFTER staff, locations, policies + categories.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/bulk-create-services.md
export async function createServices(ctx, services) {
  if (!services.length) return []; // Wix refuses an empty list (400)
  const body = { services: services.map(buildService), returnEntity: true };
  const r = await req(ctx, "/bookings/v2/bulk/services/create", { body });
  // Each result is matched to its request by itemMetadata.originalIndex: the results' order isn't the request's.
  // An index of 0 can be left out once any result has one; with none, the order is the request's.
  const results = r.results ?? [];
  const indexed = results.some((x) => x.itemMetadata?.originalIndex != null);
  return services.map((_, i) => {
    const res = results.find((x, k) => (indexed ? x.itemMetadata?.originalIndex || 0 : k) === i) ?? {};
    const item = res.item ?? {};
    return {
      id: item.id ?? res.itemMetadata?.id,
      slug: item.mainSlug?.name ?? slugify(item.name ?? services[i]?.name),
      revision: item.revision,
      type: item.type ?? services[i]?.type,
      scheduleId: item.schedule?.id,
      currency: item.payment?.fixed?.price?.currency ?? item.payment?.varied?.defaultPrice?.currency ?? item.payment?.subscription?.amountPerBillingCycle?.currency,
      success: res.itemMetadata?.success ?? false,
      error: res.itemMetadata?.error,
    };
  });
}

// The price option of a service whose plan price is { option, choices }: one option, one variant per
// choice with its price. Choices named by text make a CUSTOM option; choices given in minutes make a
// DURATION option. Every variant is listed by hand: Wix does not derive them from the option.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/service-options-and-variants/create-service-options-and-variants.md
export async function createPriceOption(ctx, serviceId, s, currency) {
  const choices = priceChoices(s);
  if (!choices.length) return null;
  const optionId = crypto.randomUUID();
  const byDuration = isDurationOption(s);
  const option = byDuration
    ? { id: optionId, type: "DURATION", durationData: { name: s.price.option || "Duration" } }
    : { id: optionId, type: "CUSTOM", customData: { name: s.price.option || "Option", choices: choices.map((c) => String(c.name)) } };
  const r = await req(ctx, "/bookings/v1/serviceOptionsAndVariants", { body: { serviceOptionsAndVariants: {
    serviceId,
    options: { values: [option] },
    variants: { values: choices.map((c) => ({
      choices: [byDuration ? { optionId, duration: { minutes: Number(c.minutes), name: String(c.name ?? minutesLabel(Number(c.minutes))) } } : { optionId, custom: String(c.name) }],
      price: money(c.price, currency),
    })) },
  } } });
  return r.serviceOptionsAndVariants?.id ?? null;
}

// Add-ons are site-wide and reused by name; a group ties some of them to one service, with how many
// the visitor may pick and a prompt. An item adds time (`minutes`) or is bought in a quantity
// (`maxQuantity`, default 1). Limits: 3 groups per service, 7 add-ons per group.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/add-ons/query-add-ons.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/add-ons/create-add-on.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/create-add-on-group.md
export async function createAddOnGroups(ctx, serviceId, groups, currency, byName = new Map()) {
  if (!byName.size) {
    const existing = await req(ctx, "/addons/v1/add-ons/query", { body: { query: { cursorPaging: { limit: 100 } } } });
    for (const a of existing.addOns ?? []) byName.set(a.name, a.id);
  }
  const created = [];
  for (const g of groups) {
    const ids = [];
    for (const item of g.items ?? []) {
      if (!item?.name) continue;
      if (!byName.has(item.name)) {
        const r = await req(ctx, "/addons/v1/add-ons", { body: { addOn: {
          name: item.name,
          price: money(item.price ?? 0, currency),
          ...(item.minutes ? { durationInMinutes: Number(item.minutes) } : { maxQuantity: Number(item.maxQuantity ?? 1) }),
        } } });
        byName.set(item.name, r.addOn?.id);
      }
      ids.push(byName.get(item.name));
    }
    if (!ids.length) continue;
    const r = await req(ctx, "/bookings/v2/services/add-on-groups/create", { body: {
      serviceId,
      addOnGroup: { name: g.group || "Add-ons", maxNumberOfAddOns: Number(g.max ?? ids.length), addOnIds: ids, ...(g.prompt ? { prompt: g.prompt } : {}) },
    } });
    created.push({ id: r.addOnGroup?.id, name: g.group || "Add-ons", addOnIds: ids });
  }
  return created;
}

// Calendar Events V3, bulk: one-off CLASS sessions and the weekly recurring (MASTER) sessions of
// classes and courses. start/end are LOCAL wall-clock "YYYY-MM-DDThh:mm:ss" (no Z), today-or-future.
// A recurring event repeats WEEKLY on ONE weekday (the API takes a single day per event) until `until`.
// docs: https://dev.wix.com/docs/api-reference/business-management/calendar/events-v3/bulk-create-event.md
// docs: https://dev.wix.com/docs/api-reference/business-management/calendar/events-v3/create-event.md
export async function scheduleEvents(ctx, events) {
  const body = {
    events: events.map((s) => ({
      event: {
        scheduleId: s.scheduleId,
        type: s.type ?? "CLASS",
        start: { localDate: s.start },
        end: { localDate: s.end },
        resources: [{ id: s.resourceId, permissionRole: "WRITER" }], // non-empty + WRITER, else UNKNOWN_ROLE
        ...(s.capacity != null ? { totalCapacity: s.capacity } : {}),
        ...(s.day ? { recurrenceRule: { frequency: "WEEKLY", interval: 1, days: [s.day], until: { localDate: s.until } } } : {}),
      },
    })),
  };
  const r = await req(ctx, "/calendar/v3/bulk/events/create", { body });
  return (r.results ?? []).map((res) => ({
    id: res.itemMetadata?.id,
    success: res.itemMetadata?.success ?? false,
    error: res.itemMetadata?.error,
  }));
}
export const scheduleClassSessions = scheduleEvents;

const pad2 = (n) => String(n).padStart(2, "0");
const localDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// `weekly: { days, time, duration, start, end }` → one MASTER event per weekday, starting on the first
// such weekday on/after `start`, repeating until the end of `end`.
export function weeklyEvents(plan, { scheduleId, resourceId, type }) {
  const w = plan.weekly;
  if (!w || !Array.isArray(w.days) || !w.days.length || !w.start || !w.end) return [];
  const [hh, mm] = String(w.time ?? "09:00").split(":").map(Number);
  const minutes = Number(w.duration ?? 60);
  return w.days.map((day) => {
    const wanted = WEEKDAYS.indexOf(String(day).toUpperCase());
    if (wanted < 0) throw new Error(`weekly.days: unknown weekday "${day}"`);
    const first = new Date(`${w.start}T00:00:00`);
    while (first.getDay() !== wanted) first.setDate(first.getDate() + 1);
    const startAt = new Date(first.getFullYear(), first.getMonth(), first.getDate(), hh || 0, mm || 0);
    const endAt = new Date(startAt.getTime() + minutes * 60_000);
    const fmt = (d) => `${localDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;
    return { scheduleId, resourceId, type, start: fmt(startAt), end: fmt(endAt), day: String(day).toUpperCase(), until: `${w.end}T23:59:59`, capacity: plan.capacity };
  });
}

// Bookings binds a service image by Wix Media file ID — an external url must be imported
// first; a plan `imagePrompt` is generated (Wix AI, 1 credit) then imported. Both live in the
// shared util (parallel, resilient, never blocks the seed).
export { importImage } from "../../shared/seed/images.mjs";

// Pricing plans, each linked to the services it covers: create the plan (or reuse one with the same
// name) → read its program definition (Create Plan makes it; polled, it lands a few seconds later) →
// reuse or create its Bookings pool definition → one benefit item per service. The service's
// payment.pricingPlanIds and payment.options.pricingPlan then update by themselves: a service is
// `linked` once it shows both. `services` is [{ id, name }] of the created services. A plan's failure,
// a covered service that wasn't created, or a link the service doesn't show is reported in `error`, not thrown.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plans-v3/query-plans.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plans-v3/create-plan.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/program-definitions/get-program-definition-by-external-id-and-namespace.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/query-pool-definitions.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/create-pool-definition.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/items/bulk-create-items.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/get-service.md
export async function createPlans(ctx, plans, services, { tries = 6, delayMs = 5000 } = {}) {
  const serviceByName = new Map(services.filter((s) => s?.id).map((s) => [s.name, s]));
  // A refused read (a 403, say) fails every plan, reported in each plan's error; the seed goes on.
  const existing = await req(ctx, "/pricing-plans/v3/plans/query", { body: { query: { filter: { name: { $in: plans.map((p) => p.name) } }, cursorPaging: { limit: 100 } } } })
    .catch((e) => ({ queryError: e }));
  const planByName = new Map((existing.plans ?? []).map((p) => [p.name, p]));
  const out = [];
  for (const p of plans) {
    const names = Array.isArray(p.services) ? p.services : [p.services];
    const covered = names.map((n) => serviceByName.get(n)).filter(Boolean);
    const notCreated = names.filter((n) => !serviceByName.has(n));
    const result = { name: p.name, id: null, services: covered.map((s) => s.name), linked: [], pending: [], error: null };
    out.push(result);
    try {
      if (existing.queryError) throw new Error(`the plans couldn't be read: ${existing.queryError.message}`);
      const plan = planByName.get(p.name) ?? (await req(ctx, "/pricing-plans/v3/plans", { body: { plan: buildPlan(p) } })).plan;
      result.id = plan?.id;
      if (!result.id) throw new Error("Create Plan returned no plan id");
      let programDefinitionId;
      for (let i = 0; i < tries && !programDefinitionId; i++) {
        try {
          const r = await req(ctx, `/benefit-programs/v1/program-definitions/by-namespace-and-external-id?externalId=${result.id}&namespace=${encodeURIComponent(PLANS_NAMESPACE)}`, { method: "GET" });
          programDefinitionId = r.programDefinition?.id;
        } catch (e) {
          if (!/-> 404/.test(e.message)) throw e;
        }
        if (!programDefinitionId && i < tries - 1) await sleep(delayMs);
      }
      if (!programDefinitionId) throw new Error("its program definition did not appear");
      const pools = await req(ctx, "/benefit-programs/v1/pool-definitions/query", { body: { query: { filter: { programDefinitionIds: { $hasSome: [programDefinitionId] } }, cursorPaging: { limit: 10 } } } });
      const bookingsPool = (pools.poolDefinitions ?? []).find((d) => (d.details?.benefits ?? []).some((b) => b.providerAppId === BOOKINGS_APP_ID));
      const pool = bookingsPool ?? (await req(ctx, "/benefit-programs/v1/pool-definitions", { body: buildPoolDefinition(programDefinitionId, p) })).poolDefinition;
      const itemSetId = (pool?.details?.benefits ?? []).find((b) => b.providerAppId === BOOKINGS_APP_ID)?.itemSetId;
      if (!itemSetId) throw new Error("its pool definition has no Bookings item set");
      if (!covered.length) throw new Error(`none of its services was created: ${notCreated.join(", ")}`);
      const items = await req(ctx, "/benefit-programs/v1/bulk/items/create", { body: buildPlanItems(itemSetId, covered) });
      const failed = (items.results ?? []).filter((r) => !r.itemMetadata?.success && r.itemMetadata?.error?.code !== "ALREADY_EXISTS");
      if (failed.length) throw new Error(`linking failed: ${JSON.stringify(failed.map((r) => r.itemMetadata?.error)).slice(0, 300)}`);
      // The service lists the plan a few seconds after the item exists.
      for (let i = 0; i < tries && result.linked.length < covered.length; i++) {
        if (i) await sleep(delayMs);
        for (const s of covered) {
          if (result.linked.includes(s.name)) continue;
          const pay = (await req(ctx, `/bookings/v2/services/${s.id}`, { method: "GET" }).catch(() => null))?.service?.payment;
          if ((pay?.pricingPlanIds ?? []).includes(result.id) && pay?.options?.pricingPlan === true) result.linked.push(s.name);
        }
      }
      // The link exists; Wix lists the plan on a service some seconds later, sometimes after this
      // wait. That is `pending`, not an error: nothing is missing and nothing is run again for it.
      result.pending = covered.filter((s) => !result.linked.includes(s.name)).map((s) => s.name);
      if (notCreated.length) result.error = `not created, so not linked: ${notCreated.join(", ")}`;
    } catch (e) {
      result.error = e.message;
    }
  }
  return out;
}

// Writes under media.mainMedia + media.coverMedia (writing media.image 200s but silently drops).
// The revision is read right before the PATCH: the price option, add-on groups and plan links written
// since the create have moved it on, and a stale revision is rejected.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/get-service.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/update-service.md
export async function attachServiceImage(ctx, it) {
  const { service } = await req(ctx, `/bookings/v2/services/${it.serviceId}`, { method: "GET" });
  return req(ctx, `/bookings/v2/services/${it.serviceId}`, {
    method: "PATCH",
    body: {
      service: {
        id: it.serviceId,
        revision: service?.revision,
        media: { mainMedia: { image: it.image }, coverMedia: { image: it.image } },
      },
    },
  });
}

/**
 * ONE-CALL seed: install → resolve staff (poll) + extra staff → extra locations → policies →
 * categories → services → CLASS sessions + weekly recurring sessions → images, ids threaded in
 * memory. The default path.
 */
export async function setupBookings(ctx, { services = [], staff = [], locations = [], plans = [], staffResourceId, currency } = {}, { planPoll } = {}) {
  // Plan mistakes stop the seed before any write.
  for (const s of services) atCustomerError(s);
  if (plans.length) validatePlans(plans, services);
  // Before any service exists: a service's price is stored in the site currency.
  if (currency) await setSiteCurrency(ctx, currency);
  await installBookingsApp(ctx);
  if (plans.length) await installApp(ctx, PRICING_PLANS_APP_ID);

  let allStaff = await queryStaffWithRetry(ctx);
  const wantedStaff = [...new Set([...staff, ...services.flatMap((s) => (Array.isArray(s.staff) ? s.staff : s.staff ? [s.staff] : []))].filter(Boolean))];
  if (wantedStaff.length) allStaff = await createStaff(ctx, wantedStaff, allStaff);
  const resourceId = staffResourceId ?? allStaff[0]?.resourceId;
  if (!resourceId) throw new Error("No staff resource resolved — Bookings provisioning may still be in progress; re-run the seed.");
  const resourceByName = new Map(allStaff.map((m) => [m.name, m.resourceId]));
  const staffIdsFor = (s) => {
    const names = Array.isArray(s.staff) ? s.staff : s.staff ? [s.staff] : [];
    const ids = names.map((n) => resourceByName.get(n)).filter(Boolean);
    return ids.length ? ids : [resourceId];
  };

  const allLocations = locations.length ? await createLocations(ctx, locations) : [];
  const locationByName = new Map(allLocations.map((l) => [l.name, l.id]));
  for (const s of services) if (s.location && !locationByName.has(s.location)) throw new Error(`service "${s.name}" names location "${s.location}" — add it to the plan's "locations"`);

  const policyIds = new Map();
  for (const s of services) if (s.waitlist != null || s.maxParticipants != null) policyIds.set(s.name, await createBookingPolicy(ctx, s));

  const catNames = [...new Set(services.map((s) => s.category).filter(Boolean))];
  const cats = catNames.length ? await createCategories(ctx, catNames) : await createCategories(ctx, ["Services"]);
  const catIdByName = new Map(cats.map((c) => [c.name, c.id]));
  const defaultCatId = cats[0]?.id;

  // A service the site already has under the same name is reused as it is: `existing: true`, no second
  // copy, and none of its sessions, price option, add-ons or image is written again. Only its plan
  // link is (a link that already exists is skipped by Wix).
  const have = await existingServices(ctx);
  const isNew = (s) => !have.has(s.name);
  const fresh = await createServices(ctx, services.filter(isNew).map((s) => ({
    ...s,
    currency: s.currency,
    categoryId: (s.category ? catIdByName.get(s.category) : undefined) ?? defaultCatId,
    locationId: s.location ? locationByName.get(s.location) : undefined,
    bookingPolicyId: policyIds.get(s.name),
    staffMemberIds: s.staffMemberIds ?? (s.type === "APPOINTMENT" ? staffIdsFor(s) : undefined),
  })));
  const created = services.map((s) => {
    const old = have.get(s.name);
    return old
      ? { id: old.id, slug: old.mainSlug?.name ?? slugify(old.name), revision: old.revision, type: old.type, scheduleId: old.schedule?.id, success: true, existing: true }
      : fresh.shift();
  });

  const events = [];
  created.forEach((c, i) => {
    const plan = services[i];
    if (!c.scheduleId || !plan || c.existing) return;
    const staffResource = staffIdsFor(plan)[0];
    if (c.type === "CLASS" && Array.isArray(plan.sessions)) {
      for (const ses of plan.sessions) events.push({ scheduleId: c.scheduleId, resourceId: staffResource, type: "CLASS", start: ses.start, end: ses.end, capacity: ses.capacity ?? plan.capacity });
    }
    if (c.type === "CLASS" || c.type === "COURSE") events.push(...weeklyEvents(plan, { scheduleId: c.scheduleId, resourceId: staffResource, type: c.type }));
  });
  const scheduled = events.length ? await scheduleEvents(ctx, events) : [];

  // The price option and the add-ons hang on a created service, each tried on its own. A failure is
  // reported, not thrown; a service left without its price option books at its default price and is
  // named in `incomplete`.
  const siteCurrency = currency ?? created.find((c) => c.currency)?.currency;
  const addOnIdsByName = new Map();
  const extras = { priceOptions: 0, addOnGroups: 0, errors: [], incomplete: [] };
  for (let i = 0; i < created.length; i++) {
    const plan = services[i];
    if (!created[i]?.id || !plan || created[i].existing) continue;
    try {
      if (await createPriceOption(ctx, created[i].id, plan, plan.currency ?? siteCurrency)) extras.priceOptions++;
    } catch (e) {
      extras.errors.push(`${plan.name}: ${e.message}`);
      extras.incomplete.push(plan.name);
    }
    try {
      if (Array.isArray(plan.addOns) && plan.addOns.length) extras.addOnGroups += (await createAddOnGroups(ctx, created[i].id, plan.addOns, plan.currency ?? siteCurrency, addOnIdsByName)).length;
    } catch (e) {
      extras.errors.push(`${plan.name}: ${e.message}`);
    }
  }

  // Pricing plans, linked to the created services they cover.
  const planResults = plans.length ? await createPlans(ctx, plans, created.map((c, i) => ({ id: c.id, name: services[i]?.name })), planPoll) : [];

  // Pass 2 — images: resolve (import by url / generate by prompt) in one parallel wave, then
  // attach. Failures leave the service text-only; the seed's exit never depends on images.
  const files = await resolveItemImages(ctx, created.map((c, i) => (c?.existing ? {} : {
    mediaId: services[i]?.imageMediaId,
    url: services[i]?.imageUrl,
    path: services[i]?.imagePath,
    prompt: services[i]?.imagePrompt,
    displayName: `${c?.slug || "service"}.png`,
  })));
  let imagesAttached = 0;
  for (let i = 0; i < created.length; i++) {
    if (!files[i] || !created[i]?.id) continue;
    try {
      await attachServiceImage(ctx, {
        serviceId: created[i].id,
        image: { id: files[i].id, url: files[i].url, width: 1024, height: 1024 },
      });
      imagesAttached++;
    } catch {
      /* never block on image failure — the service stays text-only */
    }
  }

  return {
    services: created,
    categories: cats,
    staff: allStaff,
    locations: allLocations,
    resourceId,
    sessionsScheduled: scheduled.filter((s) => s.success).length,
    sessionErrors: scheduled.filter((s) => !s.success).map((s) => s.error).filter(Boolean),
    priceOptions: extras.priceOptions,
    addOnGroups: extras.addOnGroups,
    optionErrors: extras.errors,
    incomplete: extras.incomplete, // services left without their price option: bookable at the default price
    plans: planResults,
    preexisting: services.filter((s) => have.has(s.name)).map((s) => s.name), // already on the site under that name: reused, not changed
    imagesAttached,
  };
}

// ---- CLI entry ----------------------------------------------------------------------------------

const invokedDirectly = isMain(import.meta.url);
if (invokedDirectly) {
  const planPath = process.argv[2];
  if (!planPath) {
    console.error("usage: node seed-bookings.mjs <plan.json>   (run from the project root)");
    process.exit(1);
  }
  const plan = JSON.parse(readFileSync(planPath, "utf8"));
  const ctx = makeCtx();
  setupBookings(ctx, plan)
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
