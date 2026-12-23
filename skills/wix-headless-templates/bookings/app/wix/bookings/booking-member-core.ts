// The signed-in member's side of a booking — transport-agnostic, imported by BOTH transports
// (./booking.ts over the SDK, rest/booking.ts over fetch) and by the flow store: who the member is
// (Get My Member), the pricing plans they own that cover the service (eCommerce List Existing
// Memberships, the memberships a cart line can pay with), the plans a visitor could buy to book it
// (Plan Benefits List Plans By Item Identifier), the payment rows both make (sorted, disabled with
// Wix's reasons), how "Buy plan & book" goes (one cart with the plan and the booking, or the plan's
// own checkout first), the cart lines that pay with a plan, the visitor's existing booking of the
// same class session or course (Query Extended Bookings), and the reschedule of a member's booking
// (read, check, the slot it moves to, the messages). Raw entities may carry `_id` (SDK) or `id`
// (REST). Imports are type-only, so a strip to JS emits no imports.
import type { Raw } from "./booking-core";
import type {
  AlreadyBooked,
  BookingMember,
  OwnedPlan,
  PlanPaymentRow,
  PlanToBuy,
  RescheduledBooking,
  RescheduleStatus,
  ServiceDetail,
  ServiceLocation,
  Slot,
} from "./types";

/** The Wix Bookings app id (a copy of booking-core's): the provider of a service's plan benefits and a cart line's app. */
const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";
/** The Wix Pricing Plans app id: the app of an owned plan's membership and of a plan's cart line. */
export const PRICING_PLANS_APP_ID = "1522827f-c56c-a5c9-2ac9-00f9e6ae12d3";
const STAFF_RESOURCE_TYPE_ID = "1cd44cf8-756f-41c3-bd90-3e2ffcaf1155";

const rawId = (raw: Raw | undefined | null): string => raw?._id ?? raw?.id ?? "";
const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// ---- the member ---------------------------------------------------------------------------------------

/** Get My Member's response → the member's ids; null for a visitor (no member, or no contact on it). */
export function toBookingMember(res: Raw | null | undefined): BookingMember | null {
  const member: Raw | undefined = res?.member ?? undefined;
  const memberId = rawId(member);
  const contactId: string = member?.contactId ?? member?.contact?.contactId ?? "";
  return memberId && contactId ? { memberId, contactId } : null;
}

/**
 * Whether a cookie string holds a member session of a Wix-managed Astro site: its `wixSession`
 * cookie ({ clientId, tokens }, which the integration's browser client reads too) carries a refresh
 * token whose role is "member" — what the SDK's OAuthStrategy loggedIn() checks. No such cookie, or
 * a visitor's, is false: Get My Member would only answer 403.
 */
export function memberSessionInCookie(cookie: string | null | undefined): boolean {
  const entry = String(cookie ?? "").split(/;\s*/).find((part) => part.startsWith("wixSession="));
  if (!entry) return false;
  try {
    const value = JSON.parse(decodeURIComponent(entry.slice("wixSession=".length)));
    return value?.tokens?.refreshToken?.role === "member";
  } catch {
    return false;
  }
}

// ---- plans the member owns --------------------------------------------------------------------------

/**
 * The List Existing Memberships body (`@wix/ecom` membershipsHost): one line for the service, the way
 * a cart line names it. A member's call returns the memberships that can pay for it; `scheduledDate`
 * (the slot's start) and the number of people narrow the answer when known.
 */
export function existingMembershipsRequest(serviceId: string, { start, participants = 1 }: { start?: string | null; participants?: number } = {}): Raw {
  return {
    lineItems: [
      {
        id: "0",
        rootCatalogItemId: serviceId,
        catalogReference: { catalogItemId: serviceId, appId: BOOKINGS_APP_ID },
        serviceProperties: { numberOfParticipants: participants, ...(start ? { scheduledDate: new Date(start).toISOString() } : {}) },
      },
    ],
  };
}

/**
 * List Existing Memberships → the member's plans that cover the service. The membership's id is the
 * one eCommerce takes on the cart line (an opaque id, not the plan's, order's or benefit pool's). A
 * membership without credits is unlimited (`creditsLeft` null); a punch card counts sessions.
 */
export function toOwnedPlans(res: Raw | null | undefined): OwnedPlan[] {
  const out: OwnedPlan[] = [];
  for (const entry of (res?.memberships ?? []) as Raw[]) {
    const m: Raw = entry?.membership ?? {};
    const id: string = rawId(m);
    if (!id || !m.appId || out.some((p) => p.id === id)) continue;
    const credits: Raw | undefined = m.credits ?? undefined;
    const covered: Raw | undefined = ((entry.coveredLineItems ?? []) as Raw[])[0];
    out.push({
      id,
      appId: m.appId,
      name: m.name?.translated || m.name?.original || "",
      creditsLeft: credits ? (num(credits.remaining) ?? 0) : null,
      creditsTotal: credits ? num(credits.total) : null,
      creditCost: num(covered?.redemptionCost ?? credits?.redemptionCost),
      sessionBased: !!credits && /PUNCH/i.test(String(credits.balanceType ?? "")),
      expiresAt: m.expirationDate ? new Date(m.expirationDate).toISOString() : null,
    });
  }
  return out;
}

/** A plan's credits count sessions (a punch card) rather than credits. */
const sessionUnit = (config: Raw | undefined | null): boolean =>
  /SESSION|PUNCH/i.test(String(config?.unitType ?? "")) || /session/i.test(String(config?.unitDisplayName ?? ""));

// ---- plans a visitor could buy -------------------------------------------------------------------------

/**
 * The List Plans By Item Identifier body: the Bookings app's item with the service's id (Bookings
 * stores its items without a category, so none is sent), the day the slot is used (plan start rules
 * are checked against it; the course's start, or today, without a slot) and how many people come
 * (a plan whose credits can't cover them all is left out).
 */
export function plansToBuyRequest(serviceId: string, { targetDate, participants = 1 }: { targetDate?: string | null; participants?: number } = {}): Raw {
  return {
    itemIdentifier: { externalId: serviceId, providerAppId: BOOKINGS_APP_ID },
    count: Math.max(1, Math.floor(participants) || 1),
    ...(targetDate ? { targetDate } : {}),
  };
}

// As the services' prices: whole amounts without decimals, fractional ones with two; "" without a currency (never a guessed one).
const formatPlanPrice = (amount: unknown, currency: string | undefined): string => {
  const n = num(amount);
  if (n === null) return "";
  if (n === 0) return "Free";
  if (!currency) return "";
  const digits = n % 1 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
};

/** The List Purchasable Plans body (`@wix/ecom` membershipsHost): the same one line for the service. */
export const purchasablePlansRequest = existingMembershipsRequest;

/**
 * List Purchasable Plans → plan id → the benefit id eCommerce takes on a booking's cart line paid by
 * that plan once bought (`futureMembership.benefitId`: an opaque id, not the Pricing Plans benefit
 * key). The benefit that covers the service's line, else the plan's first.
 */
export function toPurchasableBenefits(res: Raw | null | undefined): Map<string, string> {
  const covering = new Set(((res?.coverages ?? []) as Raw[]).map((c) => String(c?.benefitId ?? "")).filter(Boolean));
  const out = new Map<string, string>();
  for (const plan of (res?.purchasablePlans ?? []) as Raw[]) {
    const ref: Raw | undefined = plan?.catalogReference ?? undefined;
    if (ref?.appId !== PRICING_PLANS_APP_ID || !ref.catalogItemId) continue;
    const ids = ((plan.benefits ?? []) as Raw[]).map((b) => String(b?.benefitId ?? "")).filter(Boolean);
    const id = ids.find((b) => covering.has(b)) ?? ids[0];
    if (id && !out.has(ref.catalogItemId)) out.set(String(ref.catalogItemId), id);
  }
  return out;
}

/**
 * List Plans By Item Identifier → the plans to offer, once per plan (Wix lists a plan once per
 * benefit; the first benefit that covers the service is kept), with the price of its first variant.
 * `benefitIds` (toPurchasableBenefits) gives each plan its eCommerce benefit id; a plan without one
 * ("") is sold through its own checkout. `needsDetails`: the buyer picks the plan's start date or
 * fills its form at purchase, which only the plan's own checkout asks for.
 */
export function toPlansToBuy(res: Raw | null | undefined, benefitIds: Map<string, string> = new Map()): PlanToBuy[] {
  const byPlan = new Map<string, PlanToBuy>();
  for (const entry of (res?.planBenefits ?? []) as Raw[]) {
    const plan: Raw | undefined = entry?.planInfo?.plan ?? undefined;
    const planId = rawId(plan);
    const benefit: Raw | undefined = entry?.benefitInfo ?? undefined;
    if (!planId || byPlan.has(planId) || !benefit || !plan?.name) continue;
    const variant: Raw | undefined = (plan.pricingVariants ?? [])[0];
    const config: Raw | undefined = benefit.creditConfiguration ?? undefined;
    const sessionBased = !!config && sessionUnit(config);
    byPlan.set(planId, {
      planId,
      pricingVariantId: rawId(variant) || null,
      name: plan.name,
      description: plan.description ?? "",
      price: formatPlanPrice(variant?.pricingStrategies?.[0]?.flatRate?.amount, plan.currency),
      benefitId: benefitIds.get(planId) ?? "",
      included: config ? { total: num(config.amount), sessionBased, creditCost: sessionBased ? null : num(benefit.price) } : null,
      needsDetails: variant?.billingTerms?.startType === "CUSTOM" || !!plan.formId,
    });
  }
  return [...byPlan.values()];
}

// ---- the payment rows plans make ----------------------------------------------------------------------

/** Wix's sentences for an owned plan that can't pay for this booking. */
export const PLAN_MULTIPLE_PARTICIPANTS = (name: string) => `Your plan "${name}" can only be used for one participant per booking. Choose another plan or payment method.`;
export const PLAN_NOT_ENOUGH_SESSIONS = (name: string) => `Your plan "${name}" does not have enough sessions left for this booking. Choose another plan or payment method.`;
export const PLAN_NOT_ENOUGH_CREDITS = (name: string) => `Your plan "${name}" does not have enough credits left for this booking. Choose another plan or payment method.`;
/** The CTA while a plan to buy is picked and the plan and the booking go in one checkout. */
export const BUY_PLAN_AND_BOOK_LABEL = "Buy plan & book";

/**
 * Why an owned plan can't pay for `participants` people, or "" when it can: an unlimited plan
 * covers one participant per booking; a limited one needs participants × the credits one booking
 * costs (at least 1) left.
 */
export function planDisabledReason(plan: OwnedPlan, participants: number): string {
  if (plan.creditsLeft === null) return participants > 1 ? PLAN_MULTIPLE_PARTICIPANTS(plan.name) : "";
  const needed = Math.max(1, participants) * (plan.creditCost || 1);
  if (plan.creditsLeft >= needed) return "";
  return plan.sessionBased ? PLAN_NOT_ENOUGH_SESSIONS(plan.name) : PLAN_NOT_ENOUGH_CREDITS(plan.name);
}

/**
 * The owned plans still running when the booking starts (`startsAt`, ms): a plan that ends before it
 * can't pay for it, so it isn't offered (Wix's own page lists only the plans that cover the slot).
 * Without a start (none picked, or its zone unknown) every plan is kept.
 */
export function plansCoveringStart(plans: OwnedPlan[], startsAt: number | null): OwnedPlan[] {
  if (startsAt === null) return plans;
  return plans.filter((p) => {
    const end = p.expiresAt ? Date.parse(p.expiresAt) : NaN;
    return Number.isNaN(end) || end >= startsAt;
  });
}

/**
 * The most participants an owned plan pays for in one booking: one for an unlimited plan; for a
 * limited one, the bookings its credits cover (credits left ÷ the credits one booking costs, at
 * least 1) — planDisabledReason's rule turned around, so the count never outgrows the picked plan.
 */
export function planParticipantsCap(plan: OwnedPlan): number {
  if (plan.creditsLeft === null) return 1;
  return Math.floor(plan.creditsLeft / Math.max(1, plan.creditCost || 1));
}

/** Unlimited plans first, then the soonest to end; a plan that never ends sorts as the earliest (Wix's own order). */
export function sortOwnedPlans(plans: OwnedPlan[]): OwnedPlan[] {
  const unlimited = (p: OwnedPlan) => p.creditsLeft === null;
  const ends = (p: OwnedPlan) => {
    const t = p.expiresAt ? Date.parse(p.expiresAt) : NaN;
    return Number.isNaN(t) ? 0 : t;
  };
  return [...plans].sort((a, b) => (unlimited(a) !== unlimited(b) ? (unlimited(a) ? -1 : 1) : ends(a) - ends(b)));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const dayOf = (iso: string): string => {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
};

/** "7/10 sessions left - Exp. Jan 4, 2027", "5 credits left", "Exp. …"; "" for an unlimited plan that never ends. */
export function ownedPlanDetail(plan: OwnedPlan): string {
  const usage =
    plan.creditsLeft === null || plan.creditsTotal === null
      ? plan.creditsLeft !== null ? `${plural(plan.creditsLeft, "credit", "credits")} left` : ""
      : plan.sessionBased
        ? `${plan.creditsLeft}/${plural(plan.creditsTotal, "session", "sessions")} left`
        : `${plan.creditsLeft === 1 ? "One credit" : `${plan.creditsLeft} credits`} left`;
  const expiry = plan.expiresAt ? `Exp. ${dayOf(plan.expiresAt)}` : "";
  return usage && expiry ? `${usage} - ${expiry}` : usage || expiry;
}

/** "10 sessions included, <description>, 2 credits per session" — what a plan to buy grants. */
export function planToBuyDetail(plan: PlanToBuy): string {
  const total = plan.included?.total;
  const included = total ? `${plural(total, plan.included!.sessionBased ? "session" : "credit", plan.included!.sessionBased ? "sessions" : "credits")} included` : "";
  const perSession = plan.included && !plan.included.sessionBased && plan.included.creditCost ? `${plural(plan.included.creditCost, "credit", "credits")} per session` : "";
  return [included, plan.description, perSession].filter(Boolean).join(", ");
}

/**
 * The plan rows of the payment choice: the member's own plans that cover the booking (unlimited
 * first, then the soonest to end), each disabled with Wix's sentence when it can't pay for the
 * participants; then the plans to buy — only while none of the owned plans can be used (a plan the
 * member already holds leaves nothing to buy).
 */
export function planPaymentRows(owned: OwnedPlan[], toBuy: PlanToBuy[], participants: number): PlanPaymentRow[] {
  const ownedRows: PlanPaymentRow[] = sortOwnedPlans(owned).map((plan) => {
    const reason = planDisabledReason(plan, participants);
    return {
      id: `plan:${plan.id}`,
      kind: "owned",
      label: plan.name,
      detail: ownedPlanDetail(plan),
      cost: plan.sessionBased || plan.creditsLeft === null || !plan.creditCost ? "" : plural(plan.creditCost, "credit", "credits"),
      disabled: !!reason,
      disabledReason: reason,
      plan,
      planToBuy: null,
    };
  });
  if (ownedRows.some((r) => !r.disabled)) return ownedRows;
  return [
    ...ownedRows,
    ...toBuy.map((plan): PlanPaymentRow => ({
      id: `buy:${plan.planId}`,
      kind: "buy",
      label: plan.name,
      detail: planToBuyDetail(plan),
      cost: plan.price,
      disabled: false,
      disabledReason: "",
      plan: null,
      planToBuy: plan,
    })),
  ];
}

/**
 * How "Buy plan & book" goes: "inline" — one Wix checkout holds the plan and the booking it pays
 * for; "link" — the plan's own checkout first, back to this page to book with it. The plan's
 * checkout is the only way when the service keeps a card on file (a cancellation-fee or save-card
 * policy: a plan purchase doesn't save it), when more than one person comes (Wix books the buyer
 * alone there), when the plan asks the buyer for details at purchase (a start date, a form), and
 * when eCommerce gave no benefit id for it (the booking's line couldn't name what pays it).
 */
export function buyPlanRoute(
  service: Pick<ServiceDetail, "cancellationFeeEnabled"> & Partial<Pick<ServiceDetail, "saveCreditCardEnabled">>,
  plan: Pick<PlanToBuy, "needsDetails"> & Partial<Pick<PlanToBuy, "benefitId">>,
  participants: number,
): "inline" | "link" {
  return service.cancellationFeeEnabled || service.saveCreditCardEnabled || participants > 1 || plan.needsDetails || plan.benefitId === "" ? "link" : "inline";
}

// ---- cart lines that pay with a plan ------------------------------------------------------------------

/** A booking's cart line paid with a plan the member owns (`membershipPayment.existingMembership`). */
export const existingMembershipPayment = (plan: Pick<OwnedPlan, "id" | "appId">): Raw => ({ existingMembership: { appId: plan.appId, membershipId: plan.id } });

/** A plan's own cart line: the Pricing Plans catalog item, with its pricing variant when it has one. */
export function planCatalogItem(plan: Pick<PlanToBuy, "planId" | "pricingVariantId">): Raw {
  return {
    quantity: 1,
    catalogReference: {
      appId: PRICING_PLANS_APP_ID,
      catalogItemId: plan.planId,
      ...(plan.pricingVariantId ? { options: { type: "PLAN", planOptions: { pricingVariantId: plan.pricingVariantId } } } : {}),
    },
  };
}

/** The cart's line of this plan (Create Cart's answer, SDK-unwrapped or wrapped); "" when absent. */
export function planLineIdOf(res: Raw | null | undefined, planId: string): string {
  const cart: Raw = res?.cart ?? res ?? {};
  const line = ((cart.lineItems ?? []) as Raw[]).find((l) => {
    const ref: Raw | undefined = l?.source?.catalogReference ?? l?.catalogReference;
    return ref?.appId === PRICING_PLANS_APP_ID && ref.catalogItemId === planId;
  });
  return rawId(line);
}

/**
 * The Add Line Items body that puts the bookings in a cart already holding the plan, each paid by
 * the membership the plan will create (`futureMembership`: the plan's line and its benefit).
 */
export function futureMembershipLinesRequest(bookingIds: string[], planLineId: string, benefitId: string): Raw {
  return {
    catalogItems: bookingIds.map((id) => ({
      quantity: 1,
      catalogReference: { catalogItemId: id, appId: BOOKINGS_APP_ID },
      membershipPayment: { futureMembership: { lineItemId: planLineId, benefitId } },
    })),
  };
}

/** The Create Redirect Session body for a plan's own checkout, back to `returnUrl` (the booking page with the picks in its URL). */
export function planCheckoutRedirectRequest(planId: string, returnUrl: string): Raw {
  return { paidPlansCheckout: { planId }, callbacks: returnUrl ? { postFlowUrl: returnUrl } : {} };
}

// ---- already booked ------------------------------------------------------------------------------------

/**
 * The Query Extended Bookings body for a confirmed, future booking of the same class session (by
 * its event) or the same course (by its service), by the member's contact — or, for a visitor,
 * without one: Wix answers with the bookings made with this visitor's session. null for an
 * appointment (a second booking of a time isn't a duplicate) and for a class without a session.
 * The filter fields are the ones Bookings Reader V2's Supported Filters lists (`id`,
 * `bookedEntity.item.slot.eventId`, `contactDetails.contactId`, …); the reader also accepts them
 * with a `booking.` prefix (the method page's examples) and reads both as the same fields.
 */
export function existingBookingQuery(
  { serviceType, serviceId, eventId, contactId }: { serviceType: ServiceDetail["type"]; serviceId: string; eventId: string | null; contactId: string | null },
  now = new Date(),
): Raw | null {
  const byItem =
    serviceType === "CLASS" && eventId
      ? { "bookedEntity.item.slot.eventId": eventId }
      : serviceType === "COURSE"
        ? { "bookedEntity.item.schedule.serviceId": serviceId }
        : null;
  if (!byItem) return null;
  return {
    query: {
      filter: { ...byItem, ...(contactId ? { "contactDetails.contactId": contactId } : {}), status: "CONFIRMED", startDate: { $gte: now.toISOString() } },
      cursorPaging: { limit: 1 },
    },
  };
}

/** The first booking a Query Extended Bookings answer holds: its id and start (a course: its first session); null when none. */
export function toExistingBooking(res: Raw | null | undefined): { bookingId: string; startDate: string | null } | null {
  const booking: Raw | undefined = ((res?.extendedBookings ?? []) as Raw[])[0]?.booking;
  const bookingId = rawId(booking);
  if (!bookingId) return null;
  const start = booking?.bookedEntity?.slot?.startDate ?? booking?.bookedEntity?.schedule?.firstSessionStart ?? booking?.startDate ?? null;
  return { bookingId, startDate: start ? String(start) : null };
}

/** The start of an existing booking as the notice says it ("9:00 am"): in the slot's zone, or as written; "" when unreadable. */
export function existingBookingTime(startDate: string | null, timeZone?: string | null, locale?: string): string {
  if (!startDate) return "";
  try {
    const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(startDate.slice(10));
    const date = hasZone ? new Date(startDate) : new Date(startDate.slice(0, 19));
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "numeric", ...(hasZone && timeZone ? { timeZone } : {}) }).format(date).toLowerCase();
  } catch {
    return "";
  }
}

/** Wix's sentences for a booking the visitor already holds. */
export const BOOK_AGAIN_TITLE = "Book this again?";
export const BOOK_ANYWAY_LABEL = "Book Anyways";
export const GO_BACK_LABEL = "Go Back";

/**
 * What the flow shows for an existing booking: a member confirms ("Book this again?" with "Book
 * Anyways" / "Go Back") before booking again; a visitor sees a notice and can still book.
 */
export function alreadyBookedOf(found: { bookingId: string; startDate: string | null }, { serviceName, member, timeZone }: { serviceName: string; member: boolean; timeZone?: string | null }): AlreadyBooked {
  const startTime = existingBookingTime(found.startDate, timeZone);
  const at = startTime ? `${serviceName} at ${startTime}` : serviceName;
  return member
    ? { bookingId: found.bookingId, startTime, confirm: true, title: BOOK_AGAIN_TITLE, message: `You’re already booked for ${at}.` }
    : { bookingId: found.bookingId, startTime, confirm: false, title: "", message: `${at} was already booked on this browser.` };
}

// ---- reschedule ----------------------------------------------------------------------------------------

/** The URL parameter that turns the service's booking surface into rescheduling that booking. */
export const RESCHEDULE_PARAM = "bookingId";

/** The visitor's sentences while rescheduling. */
export const RESCHEDULE_MESSAGES: Record<Exclude<RescheduleStatus, "loading" | "ready">, string> & { done: string; failed: string } = {
  loginRequired: "Log in to reschedule your booking.",
  notFound: "We couldn't find your booking. Try refreshing the page or contacting the business owner.",
  accessDenied: "You don't have permission to view this booking. Make sure you're logged in with the correct account or contact the business owner.",
  failed: "We weren't able to reschedule your booking. Please try again or contact us.",
  wrongService: "This booking can't be rescheduled online. Please contact us.",
  notReschedulable: "This booking can't be rescheduled online. Please contact us.",
  done: "Your booking has been rescheduled",
};

const oneBookingQuery = (bookingId: string): Raw => ({ query: { filter: { id: { $eq: bookingId } }, cursorPaging: { limit: 1 } } });

/**
 * The Query Extended Bookings body for one booking by id, with what Wix lets the caller do with it:
 * Wix answers whether the customer may move it (its policy, and its own limits: no price that varies
 * (by option, length, location, date or group size, or a "From" price), no add-on the service dropped, no several-durations service, no
 * back-to-back booking).
 */
export const rescheduleBookingQuery = (bookingId: string): Raw => ({ ...oneBookingQuery(bookingId), withBookingAllowedActions: true });

/**
 * The Query Extended Bookings body for the plan a booking was paid with: the same booking, with its
 * eCommerce transactions. Its own read, so a refused transactions lookup can't stop the reschedule.
 */
export const reschedulePlanQuery = (bookingId: string): Raw => ({ ...oneBookingQuery(bookingId), withEcomTransactions: true });

/** That answer → when the plan that paid for the booking ends (ISO); null when no plan paid, it never ends, or it's unreadable. */
export function reschedulePlanExpiry(res: Raw | null | undefined): string | null {
  const end = ((res?.extendedBookings ?? []) as Raw[])[0]?.transactions?.chargedMembershipPaymentDetails?.expirationDate;
  if (!end) return null;
  const t = Date.parse(String(end));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Minutes from `start` to `end` (ISO); null when either is missing or unreadable, or the end isn't after the start. */
function minutesBetween(start: unknown, end: unknown): number | null {
  const a = start ? Date.parse(String(start)) : NaN;
  const b = end ? Date.parse(String(end)) : NaN;
  return Number.isNaN(a) || Number.isNaN(b) || b <= a ? null : Math.round((b - a) / 60_000);
}

/** Query Extended Bookings → the booking to move; null when the answer holds none. Wix tags an appointment INDIVIDUAL and a class GROUP. */
export function toRescheduledBooking(res: Raw | null | undefined): RescheduledBooking | null {
  const row: Raw | undefined = ((res?.extendedBookings ?? []) as Raw[])[0];
  const booking: Raw | undefined = row?.booking;
  const bookingId = rawId(booking);
  if (!booking || !bookingId) return null;
  const entity: Raw = booking.bookedEntity ?? {};
  const tags: string[] = entity.tags ?? [];
  const slot: Raw | undefined = entity.slot ?? undefined;
  const byChoice = ((booking.participantsChoices?.serviceChoices ?? []) as Raw[]).reduce((sum, c) => sum + (Number(c.numberOfParticipants) || 1), 0);
  const location: Raw | undefined = slot?.location ?? undefined;
  return {
    bookingId,
    revision: booking.revision != null ? String(booking.revision) : null,
    serviceId: slot?.serviceId ?? entity.schedule?.serviceId ?? null,
    kind: tags.includes("INDIVIDUAL") ? "appointment" : tags.includes("GROUP") ? "class" : "other",
    startDate: booking.startDate ? String(booking.startDate) : (slot?.startDate ?? null),
    // The booked length (a duration choice and add-ons included): the move keeps it.
    durationMinutes: minutesBetween(booking.startDate ?? slot?.startDate, booking.endDate ?? slot?.endDate),
    participants: Number(booking.totalParticipants) || byChoice || 1,
    addOnIds: ((booking.bookedAddOns ?? []) as Raw[]).map(rawId).filter(Boolean),
    locationId: rawId(location) || null,
    customAddress: location?.locationType === "CUSTOM" ? (location.formattedAddress ?? "") : null,
    // The transports fill it from reschedulePlanQuery (its own read); this answer carries it only when it holds the transactions.
    validUntil: reschedulePlanExpiry(res),
    // Wix's answer to "may the customer move it"; null when the answer doesn't say.
    allowed: typeof row?.allowedActions?.reschedule === "boolean" ? row.allowedActions.reschedule : null,
  };
}

/** Whether the booking can be moved on this service's page: a member, its booking, an appointment or a class of this service, and Wix allows it. */
export function rescheduleStatusOf(booking: RescheduledBooking | null, service: Pick<ServiceDetail, "id">): RescheduleStatus {
  if (!booking) return "notFound";
  if (booking.kind === "other") return "notReschedulable";
  if (booking.serviceId && booking.serviceId !== service.id) return "wrongService";
  if (booking.allowed === false) return "notReschedulable";
  return "ready";
}

/**
 * Whether the booking can move to this slot: bookable; a class session only with seats for everyone
 * in the booking (null seats: unknown, allowed); and a booking paid with a plan never to a time that
 * starts after the plan ends (`startsAt`, ms; an unknown start or no end: allowed).
 */
export const slotFitsReschedule = (
  slot: Pick<Slot, "remainingCapacity" | "bookable">,
  booking: Pick<RescheduledBooking, "kind" | "participants"> & Partial<Pick<RescheduledBooking, "validUntil">>,
  startsAt: number | null = null,
): boolean =>
  slot.bookable &&
  (booking.kind !== "class" || slot.remainingCapacity == null || slot.remainingCapacity >= booking.participants) &&
  !(booking.validUntil && startsAt !== null && startsAt > Date.parse(booking.validUntil));

const bookedLocationType = (type: ServiceLocation["type"] | undefined): string => (type === "CUSTOMER" ? "CUSTOM" : type === "CUSTOM" ? "OWNER_CUSTOM" : "OWNER_BUSINESS");

/**
 * The slot the booking moves to. A class moves to the picked session by its event alone. An
 * appointment: the slot's schedule, start and end in its zone, its location (a customer's own
 * address carries over), and the named staff member — else the slot's first one (the move books a
 * resource, as Wix's own page does when "any staff" isn't offered there). `idKey` as bookingRequest.
 */
export function rescheduleSlotOf(
  slot: Slot,
  booking: Pick<RescheduledBooking, "kind" | "customAddress">,
  { serviceId, staffId, timeZone, idKey = "id" }: { serviceId: string; staffId?: string | null; timeZone?: string | null; idKey?: "_id" | "id" },
): Raw {
  if (booking.kind === "class") return { eventId: slot.eventId ?? undefined };
  const resourceId = staffId ?? slot.staff[0]?.id ?? null;
  const type = bookedLocationType(slot.location?.type);
  return {
    serviceId,
    scheduleId: slot.scheduleId ?? undefined,
    startDate: slot.startLocal,
    endDate: slot.endLocal,
    ...(timeZone ? { timezone: timeZone } : {}),
    location: {
      ...(slot.location?.id ? { [idKey]: slot.location.id } : {}),
      locationType: type,
      ...(type === "CUSTOM" && booking.customAddress !== null ? { formattedAddress: booking.customAddress } : {}),
    },
    ...(resourceId
      ? { resource: { [idKey]: resourceId } }
      : { resourceSelections: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, selectionMethod: "ANY_RESOURCE" }] }),
  };
}

/**
 * The Reschedule Booking body over REST (the SDK takes the slot and the options as arguments): the
 * slot, the booking's revision (Wix refuses a move without the current one), and the notice to the
 * customer that Wix's own page sends.
 */
export function rescheduleRequest(slot: Raw, revision: string | null): Raw {
  return { slot, revision: revision || "1", participantNotification: { notifyParticipants: true } };
}

/** The reason a failed read of the booking gives the visitor (by the HTTP status). */
export function rescheduleLoadFailure(e: unknown): "notFound" | "accessDenied" | "failed" {
  const status = Number((e as { status?: unknown } | null)?.status ?? 0);
  return status === 404 ? "notFound" : status === 401 || status === 403 ? "accessDenied" : "failed";
}
