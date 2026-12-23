// Availability, the calendar reads (sessions, offered days, course seats), the price option, add-ons,
// settings, the booking form, the createBooking → Cart V2 → checkout-or-place sequence (paid with a plan the
// member owns, or with a plan bought in the same checkout), the visitor's current cart (book into it, its
// totals, its checkout), and the signed-in member's side (who they are, their plans, the plans to buy,
// an existing booking of the same session, a reschedule) over the SDK. The
// payload shapes are exact and easy to get subtly wrong — they are built in ./booking-core (shared
// with the REST twin in templates/bookings/rest/); this file is the transport only. Copy as-is;
// extend by calling these exports, never by editing them. Failures are loud where a visitor acts
// (booking), silent-with-a-default where they only inform (settings, sessions, offered days).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-availability-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-event-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-management/calendar/events-v3/query-events.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/list-add-on-groups-by-service-id.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/service-options-and-variants/query-service-options-and-variants.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-booking.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/calculate-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/place-order.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form-summary.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-locations.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/pricing/pricing-api/preview-price.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/get-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-reader-v2/query-extended-bookings.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/add-line-items-to-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/update-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/calculate-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/get-my-member.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plan-benefits/list-plans-by-item-identifier.md
// List Existing Memberships and List Purchasable Plans have no reference page yet: `membershipsHost.listExistingMemberships` and `membershipsHost.listPurchasablePlans` of @wix/ecom.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/add-line-items.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/reschedule-booking.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/query-staff-members.md
// The time-slots configuration (staff selection) has no reference page yet: `timeSlotsConfiguration` of @wix/bookings.
import { availabilityTimeSlots, eventTimeSlots, bookings as bookingsModule, bookingsSettings as settingsModule, services as servicesModule, timeSlotsConfiguration as timeSlotsConfigurationModule } from "@wix/bookings";
import { createCart, calculateCart, placeOrder } from "@wix/auto_sdk_ecom_cart-v-2";
import { redirects as redirectsModule } from "@wix/redirects";
import { wixAuth, wixFetch, wixModule } from "../sdk";
import { BOOKINGS_APP_ID, DEFAULT_BOOKINGS_SETTINGS, LOCATIONS_QUERY, businessCountryOf, isCourseEnded, toBookingsSettings } from "./services-core";
import {
  FALLBACK_FIELDS,
  addOnGroupsRequest,
  appointmentSlotsRequest,
  bookingCartRequest,
  bookingIdOf,
  bookingOptions,
  bookingRequest,
  cartBookingPages,
  cartBookingsQuery,
  cartIdOf,
  checkoutRedirectRequest,
  checkoutRequired,
  classSlotsRequest,
  clampNextAvailable,
  confirmedResult,
  contactOf,
  courseAvailabilityOf,
  defaultTimeZone,
  genderSelectionAllowed,
  hasRequestedGender,
  isRequestedGenderRejected,
  masterEventsRequest,
  nextAvailableRequest,
  nextEventsCursor,
  nextSlotsCursor,
  offeredDaysByScheduleId,
  previewPriceRequest,
  priceOptionRequest,
  resolveDisplayTimeZone,
  formSchemaQuery,
  sessionsRequest,
  STAFF_MEMBERS_QUERY,
  toStaffGenders,
  toAddOnGroups,
  toCartBookings,
  toFormFields,
  toLocalDateString,
  toParticipantsPreview,
  toPriceOption,
  toServicePricing,
  toSession,
  toSlotsPage,
  withoutRequestedGender,
  type BookingOptions,
  type CartBooking,
  type NextAvailableOptions,
  type ParticipantsPreview,
  type ParticipantsPreviewInput,
  type Raw,
  type SessionsOptions,
  type StaffGender,
  type SlotsWindow,
} from "./booking-core";
import { addressFieldParts } from "./booking-address-core";
import {
  EMPTY_CART,
  addToCurrentCartRequest,
  cartAtOtherLocation,
  currentCartUpdateRequest,
  differentLocationError,
  isFirstAdd,
  toCartTotals,
  toCurrentCart,
  type CurrentCart,
  type CurrentCartBookings,
} from "./booking-cart-core";
import { bookingFailedError } from "./booking-errors-core";
import {
  existingBookingQuery,
  futureMembershipLinesRequest,
  memberSessionInCookie,
  existingMembershipsRequest,
  planCatalogItem,
  planCheckoutRedirectRequest,
  planLineIdOf,
  plansToBuyRequest,
  purchasablePlansRequest,
  rescheduleBookingQuery,
  rescheduleLoadFailure,
  reschedulePlanExpiry,
  reschedulePlanQuery,
  rescheduleSlotOf,
  toBookingMember,
  toExistingBooking,
  toOwnedPlans,
  toPlansToBuy,
  toPurchasableBenefits,
  toRescheduledBooking,
} from "./booking-member-core";
import type { AddedToCart, AddOnGroup, BookingFormField, BookingMember, BookingResult, BookingsSettings, CartTotals, CourseAvailability, OwnedPlan, PlanToBuy, PriceOption, RescheduledBooking, ServiceDetail, ServicePricing, Session, Slot, SlotsPage, Weekday } from "./types";

export { resolveDisplayTimeZone, toLocalDateString };

const apptSlots = wixModule(availabilityTimeSlots);
const classSlots = wixModule(eventTimeSlots);
const bookings = wixModule(bookingsModule);
const settings = wixModule(settingsModule);
const services = wixModule(servicesModule);
const cart = wixModule({ createCart, calculateCart, placeOrder });
const redirects = wixModule(redirectsModule);
const timeSlotsConfiguration = wixModule(timeSlotsConfigurationModule);

/** A POST to a Wix REST endpoint whose SDK module isn't bundled (the Calendar events module); throws on a non-2xx. */
async function postJson(path: string, body: Raw): Promise<Raw> {
  const r = await wixFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} failed (${r.status}).`);
  return (await r.json()) as Raw;
}

/**
 * A JSON call over wixFetch (the current-cart endpoints have no bundled SDK module) whose refusal keeps
 * Wix's `details`, so booking-errors-core maps its code to the visitor's sentence.
 */
async function requestJson(path: string, method: "POST" | "PATCH", body: Raw): Promise<Raw> {
  const r = await wixFetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) {
    const json = (await r.json().catch(() => null)) as Raw | null;
    throw Object.assign(new Error(json?.message || `${path} failed (${r.status}).`), { status: r.status, details: json?.details });
  }
  return r.status === 204 ? {} : ((await r.json()) as Raw);
}

/** Get Current Cart; a visitor without a cart (404) has the empty one. Throws on any other failure. */
async function readCurrentCart(): Promise<CurrentCart> {
  const r = await wixFetch("/ecom/v2/carts/current");
  if (r.status === 404) return EMPTY_CART;
  if (!r.ok) throw new Error(`/ecom/v2/carts/current failed (${r.status}).`);
  return toCurrentCart((await r.json()) as Raw);
}

/**
 * One List Availability Time Slots call. A staff gender Wix refuses (REQUESTED_GENDER_NOT_ALLOWED: the
 * site keeps staff genders private) is asked again without it, and `genderRejected` says so.
 */
async function listAppointmentSlots(body: Raw): Promise<{ res: Raw; genderRejected: boolean }> {
  try {
    return { res: (await apptSlots.listAvailabilityTimeSlots(body as any)) as Raw, genderRejected: false };
  } catch (e) {
    if (!hasRequestedGender(body) || !isRequestedGenderRejected(e)) throw e;
    return { res: (await apptSlots.listAvailabilityTimeSlots(withoutRequestedGender(body) as any)) as Raw, genderRejected: true };
  }
}

/**
 * Every slot for a service in [start of `from`'s day, +days) — APPOINTMENT and CLASS use different
 * APIs; this branches and follows the cursor until the week is complete. Same-time slots across staff
 * are merged; full class sessions come back with `bookable: false`. `timeZone` undefined → the
 * business zone (the response says which zone the local times are in). COURSE has no slots ([]).
 * A staff gender Wix refuses is dropped and the page says `genderRejected`.
 */
export async function fetchSlots(service: Pick<ServiceDetail, "id" | "type">, window: SlotsWindow = {}): Promise<SlotsPage> {
  if (service.type === "COURSE") return { slots: [], timeZone: window.timeZone ?? null };
  const raws: Raw[] = [];
  let timeZone: string | null = null;
  let cursor: string | undefined;
  let genderRejected = false;
  do {
    let res: Raw;
    if (service.type === "CLASS") {
      res = (await classSlots.listEventTimeSlots(classSlotsRequest(service.id, { ...window, cursor }) as any)) as Raw;
    } else {
      const choices = genderRejected ? { ...window.choices, requestedGender: null } : window.choices;
      const answer = await listAppointmentSlots(appointmentSlotsRequest(service.id, { ...window, choices, cursor }));
      res = answer.res;
      genderRejected ||= answer.genderRejected;
    }
    raws.push(...((res.timeSlots ?? []) as Raw[]));
    timeZone ??= res.timeZone ?? null;
    cursor = nextSlotsCursor(res) ?? undefined;
  } while (cursor);
  return { ...toSlotsPage(raws, timeZone), ...(genderRejected ? { genderRejected } : {}) };
}

/**
 * The next few bookable times (default 3, clamped 1..6) scanning from today to the end of the month
 * six months out — what an empty week points at. Not meaningful for VARIED pricing, add-ons, or a
 * course (`showsNextAvailability`); those return [].
 */
export async function fetchNextAvailableSlots(service: Pick<ServiceDetail, "id" | "type">, options: NextAvailableOptions = {}): Promise<SlotsPage> {
  if (service.type === "COURSE") return { slots: [], timeZone: null };
  const body = nextAvailableRequest(service, options);
  const { res, genderRejected } = service.type === "CLASS" ? { res: (await classSlots.listEventTimeSlots(body as any)) as Raw, genderRejected: false } : await listAppointmentSlots(body);
  const page = toSlotsPage((res.timeSlots ?? []) as Raw[], res.timeZone);
  return { ...page, slots: page.slots.slice(0, clampNextAvailable(options.limit)), ...(genderRejected ? { genderRejected } : {}) };
}

/**
 * Each staff member's gender, by resource id (and staff member id), from Query Staff Members — what
 * the flow offers "any female / any male staff" from. A visitor reads it when the business makes
 * staff genders public; a member without one is left out. Never rejects: {} on failure (no choice offered).
 *   POST /bookings/v1/staff-members/query  { query: { cursorPaging: { limit: 100 } } }  → { staffMembers: [{ id, resourceId, gender? }] }
 */
export async function fetchStaffGenders(): Promise<Record<string, StaffGender>> {
  try {
    return toStaffGenders(await postJson("/bookings/v1/staff-members/query", STAFF_MEMBERS_QUERY));
  } catch {
    return {};
  }
}

/**
 * Whether the owner's time-slots configuration offers "any female / any male staff member" (its staff
 * selection) — information only: the flow offers a gender from the staff's genders (fetchStaffGenders)
 * either way. Never rejects: false on failure, the default.
 */
export async function fetchGenderSelection(): Promise<boolean> {
  try {
    return genderSelectionAllowed((await timeSlotsConfiguration.getTimeSlotsConfigurationByAppId(BOOKINGS_APP_ID)) as Raw);
  } catch {
    return false;
  }
}

/** Which zone the site shows times in and whether visitors may switch. Never rejects: Wix's default (business zone) on failure. */
export async function fetchBookingsSettings(): Promise<BookingsSettings> {
  try {
    return toBookingsSettings((await settings.getBookingsSettings()) as Raw);
  } catch {
    return DEFAULT_BOOKINGS_SETTINGS;
  }
}

/** The site's business country (ISO-2), a phone field's default after the form's own. Never rejects: null on failure. */
export async function fetchBusinessCountry(): Promise<string | null> {
  try {
    return businessCountryOf((await services.queryLocations(LOCATIONS_QUERY as any)) as Raw);
  } catch {
    return null;
  }
}

/** The service's add-on groups with their add-ons (prices formatted). Non-fatal (empty on failure). */
export async function fetchAddOnGroups(serviceId: string): Promise<AddOnGroup[]> {
  try {
    // The SDK takes the id positionally; REST sends addOnGroupsRequest(serviceId) as the body.
    const res: Raw = await services.listAddOnGroupsByServiceId(addOnGroupsRequest(serviceId).serviceId);
    return toAddOnGroups(res);
  } catch {
    return [];
  }
}

/**
 * The option a VARIED-price service is priced by, with each choice's price; null for every other
 * rate type, for a service with no option, and for options Wix prices by rule. Throws when the read
 * fails: a booking sent without the choice is charged the service's default price, so a failed read
 * must not look like "no option".
 * Over wixFetch: the request is one POST and its SDK module would add to the booking island's chunk.
 */
export async function fetchPriceOption(service: Pick<ServiceDetail, "id" | "rateType" | "staff">): Promise<PriceOption | null> {
  if (service.rateType !== "VARIED") return null;
  return toPriceOption(await postJson("/bookings/v1/serviceOptionsAndVariants/query", priceOptionRequest(service.id)), service);
}

/**
 * The same read, both ways a VARIED service is priced: the option the visitor picks from
 * (`option`, as fetchPriceOption) or the rule Wix prices the booked slot by (`rule`: LOCATION or
 * DATE_TIME, see rulePriceFor). Both null for other rate types and for a service with neither.
 * Throws when the read fails, like fetchPriceOption.
 */
export async function fetchServicePricing(service: Pick<ServiceDetail, "id" | "rateType" | "staff" | "locations">): Promise<ServicePricing> {
  if (service.rateType !== "VARIED") return { option: null, rule: null };
  return toServicePricing(await postJson("/bookings/v1/serviceOptionsAndVariants/query", priceOptionRequest(service.id)), service);
}

/**
 * What Wix's Preview Price gives a service priced by number of participants for one count (and slot):
 * the total and the range to book (`toParticipantsPreview`). Never rejects: null when it fails —
 * the flow then shows the service's From price and books the plain count.
 * Over wixFetch: one POST, and the pricing module would add to the booking island's chunk.
 */
export async function previewParticipantsPrice(input: ParticipantsPreviewInput): Promise<ParticipantsPreview | null> {
  try {
    return toParticipantsPreview(await postJson("/bookings/v2/pricing/preview", previewPriceRequest(input)));
  } catch {
    return null;
  }
}

/**
 * The visitor's current cart: its lines, its business location, and its bookings as seats per
 * session (Get Current Cart's Bookings lines, then those bookings' slots — Query Extended Bookings by
 * id, a page of 100 per call). Never rejects: the empty cart when the visitor has none (Wix answers
 * 404) or a read fails. Over wixFetch, like the other reads that only inform.
 */
export async function fetchCurrentCart(): Promise<CurrentCartBookings> {
  try {
    const cart = await readCurrentCart();
    const pages = await Promise.all(
      cartBookingPages(cart.bookingIds).map(async (page) => toCartBookings(await postJson("/_api/bookings-reader/v2/extended-bookings/query", cartBookingsQuery(page)), page)),
    );
    return { ...cart, bookings: pages.flat() };
  } catch {
    return { ...EMPTY_CART, bookings: [] };
  }
}

/** The bookings the visitor's current cart holds, as seats per session (fetchCurrentCart's `bookings`). Never rejects: [] without a cart. */
export async function fetchCartBookings(): Promise<CartBooking[]> {
  return (await fetchCurrentCart()).bookings;
}

/** The current cart as Wix calculates it (subtotal, discount, tax, pay now / later). Never rejects: null without a cart or on failure. */
export async function fetchCartTotals(): Promise<CartTotals | null> {
  try {
    return toCartTotals(await requestJson("/ecom/v2/carts/current/calculate", "POST", {}));
  } catch {
    return null;
  }
}

/**
 * Upcoming sessions of a class or course schedule, oldest first, 7 per page; `nextCursor` fetches the
 * next page, from today or a later `fromDate`. Informational (booking goes through a Slot or the course itself). Non-fatal.
 */
export async function fetchSessions(scheduleId: string, options: SessionsOptions = {}): Promise<{ sessions: Session[]; nextCursor: string | null }> {
  try {
    const res = await postJson("/calendar/v3/events/query", sessionsRequest(scheduleId, options));
    return { sessions: ((res.events ?? []) as Raw[]).map(toSession), nextCursor: nextEventsCursor(res) };
  } catch {
    return { sessions: [], nextCursor: null };
  }
}

async function queryMasterEvents(scheduleIds: string[], timeZone?: string): Promise<Raw[]> {
  if (!scheduleIds.length) return [];
  try {
    return ((await postJson("/calendar/v3/events/query", masterEventsRequest(scheduleIds, timeZone))).events ?? []) as Raw[];
  } catch {
    return [];
  }
}

/** The weekdays each class/course schedule meets on — ONE batched call for a whole listing page. Non-fatal ({}). */
export async function fetchOfferedDays(scheduleIds: string[], timeZone?: string): Promise<Record<string, Weekday[]>> {
  return offeredDaysByScheduleId(await queryMasterEvents(scheduleIds, timeZone));
}

/** A COURSE's seats (total, left, full) from its recurring sessions; null once ended or without sessions. Non-fatal. */
export async function fetchCourseAvailability(service: Pick<ServiceDetail, "scheduleId" | "course">, timeZone?: string): Promise<CourseAvailability | null> {
  if (!service.scheduleId) return null;
  return courseAvailabilityOf(await queryMasterEvents([service.scheduleId], timeZone), !service.course || isCourseEnded(service.course));
}

/**
 * The service's booking-form fields, flat and render-ready (values are keyed by `target`).
 * ALWAYS returns a non-empty list — contact basics when the schema is missing/unusable —
 * so the form can render unconditionally. Pass the service id: the schema then carries the
 * service's overrides (which fields are hidden and required for it).
 */
export async function fetchBookingForm(formId: string | null, serviceId?: string | null): Promise<BookingFormField[]> {
  if (!formId) return FALLBACK_FIELDS;
  try {
    // Over wixFetch, not the @wix/forms `forms` module: that generated module is 15 MB and would
    // ride into the booking island's client chunk (11 MB per visitor). The summary has labels and
    // types; only the full schema says which fields are required and hidden.
    const id = encodeURIComponent(formId);
    const json = async (path: string): Promise<Raw | null> => {
      const r = await wixFetch(path);
      return r.ok ? ((await r.json()) as Raw) : null;
    };
    const [res, form] = await Promise.all([
      json(`/form-schema-service/v4/forms/${id}/summary`),
      json(`/form-schema-service/v4/forms/${id}${formSchemaQuery(formId, serviceId)}`).catch(() => null),
    ]);
    if (!res) return FALLBACK_FIELDS;
    return toFormFields(res.formSummary, form?.form, addressFieldParts);
  } catch {
    return FALLBACK_FIELDS;
  }
}

/** Create Booking with the visitor's picks; throws when Wix answers without a booking. */
async function createOne(service: ServiceDetail, slot: Slot | null, formValues: Record<string, unknown>, options: Omit<BookingOptions, "idKey">): Promise<{ created: Raw; bookingId: string }> {
  const created: Raw = await bookings.createBooking(bookingRequest(service, slot, { ...options, idKey: "_id" }) as any, bookingOptions(formValues) as any);
  const bookingId = bookingIdOf(created);
  if (!bookingId) throw new Error("The booking couldn't be created — the slot may have just been taken.");
  return { created, bookingId };
}

/**
 * Book a slot (or, for a COURSE, the whole course — pass `slot: null`): createBooking → createCart
 * (holds the seat, carries the contact and location) → calculateCart → hosted checkout (paid) or
 * placeOrder (free / pay-in-person, decided from the calculated cart). Call from the browser.
 * `formValues` is the object your inputs wrote, keyed by field `target` — passed as the
 * formSubmission DIRECTLY. The options carry what the visitor chose: the price choice (with its
 * option), the add-ons (groups and selection), and the payment option; `enterPromoCode` sends it
 * through the checkout page whatever is due. Throws a BookingFailedError
 * (./booking-errors-core) on any failure: `message` is the visitor's sentence, `code` the server's;
 * the raw error is logged. Surface the message, don't swallow it.
 */
export async function bookService(
  service: ServiceDetail,
  slot: Slot | null,
  formValues: Record<string, unknown>,
  { timeZone = defaultTimeZone(), ...options }: Omit<BookingOptions, "idKey"> = {},
): Promise<BookingResult> {
  try {
    const { created, bookingId } = await createOne(service, slot, formValues, { ...options, timeZone });
    const locationId = slot?.location?.type === "BUSINESS" ? slot.location.id : null;
    const plan = options.planToBuy ?? null;

    // Buy plan & book: the plan's line first (a booking's line can only point at a line already in the
    // cart), then the booking paid by the membership that plan creates.
    const newCart: Raw = plan
      ? await cart.createCart({ ...bookingCartRequest([], contactOf(created), locationId), catalogItems: [planCatalogItem(plan)] } as any)
      : await cart.createCart(bookingCartRequest([bookingId], contactOf(created), locationId, options.membership) as any);
    const cartId = cartIdOf(newCart);
    if (!cartId) throw new Error("The booking couldn't be reserved — please try again.");
    if (plan) {
      const planLineId = planLineIdOf(newCart, plan.planId);
      if (!planLineId) throw new Error("The plan couldn't be added — please try again.");
      await requestJson(`/ecom/v2/carts/${encodeURIComponent(cartId)}/add-line-items`, "POST", futureMembershipLinesRequest([bookingId], planLineId, plan.benefitId));
    }

    const calc: Raw = await cart.calculateCart(cartId);
    if (checkoutRequired(service, calc, { promoCode: options.enterPromoCode })) {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const session: Raw = await redirects.createRedirectSession(checkoutRedirectRequest(cartId, origin));
      const url = session?.redirectSession?.fullUrl;
      if (!url) throw new Error("Checkout couldn't start — please try again.");
      return { kind: "redirect", url, checkoutId: cartId };
    }

    const order: Raw = await cart.placeOrder(cartId);
    return confirmedResult(bookingId, order);
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/**
 * Book a slot (or a course) INTO the visitor's current cart instead of checking out now: the
 * one-location check first (a cart holds one business location's bookings; refused with
 * CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION before any booking is made; a cart read that fails other than
 * 404 throws too, so no booking is left outside the cart), then Create
 * Booking, Add Line Items To Current Cart (Wix creates the cart when there is none), and, when the
 * cart had no location or this is its first line, Update Current Cart with the location and the
 * contact the booking resolved (best effort: the lines are in, checkout can still ask). The visitor
 * pays the whole cart later at the Wix checkout (checkoutCurrentCart). Throws a BookingFailedError
 * like bookService.
 */
export async function addBookingToCart(
  service: ServiceDetail,
  slot: Slot | null,
  formValues: Record<string, unknown>,
  { timeZone = defaultTimeZone(), ...options }: Omit<BookingOptions, "idKey"> = {},
): Promise<AddedToCart> {
  try {
    const locationId = slot?.location?.type === "BUSINESS" ? slot.location.id : null;
    if (locationId && cartAtOtherLocation(await readCurrentCart(), locationId)) throw differentLocationError();
    const { created, bookingId } = await createOne(service, slot, formValues, { ...options, timeZone });
    const after = toCurrentCart(await requestJson("/ecom/v2/carts/current/add-line-items", "POST", addToCurrentCartRequest([bookingId], options.membership)));
    const update = currentCartUpdateRequest({ locationId: locationId && !after.locationId ? locationId : null, contact: isFirstAdd(after, [bookingId]) ? contactOf(created) : null });
    if (update) await requestJson("/ecom/v2/carts/current", "PATCH", update).catch(() => undefined);
    return { bookingIds: [bookingId], cartId: after.cartId };
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/**
 * The Wix checkout for the visitor's whole current cart (every booking added to it): the cart id IS
 * the checkout id. Throws when there is no cart, or the redirect can't start.
 */
export async function checkoutCurrentCart(): Promise<BookingResult> {
  const current = await readCurrentCart();
  if (!current.cartId || !current.count) throw new Error("Your cart is empty.");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const session: Raw = await redirects.createRedirectSession(checkoutRedirectRequest(current.cartId, origin));
  const url = session?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start — please try again.");
  return { kind: "redirect", url, checkoutId: current.cartId };
}

// ---- the signed-in member: plans, an existing booking, a reschedule -------------------------------------

/**
 * Whether this session is a member's, without a request: the shared client's OAuthStrategy knows from
 * its tokens (loggedIn()); on a Wix-managed Astro site the integration keeps them in its `wixSession`
 * cookie. null when it can't be told (no browser): ask Wix.
 */
function memberSession(): boolean | null {
  const auth = wixAuth();
  if (auth) return auth.loggedIn();
  return typeof document === "undefined" ? null : memberSessionInCookie(document.cookie);
}

/**
 * The signed-in member (Get My Member), or null for a visitor — the member session comes from the
 * members solution's login, which the shared seam carries. A visitor's session isn't asked (Wix
 * answers 403, an error in the console); after a login the same call reads the member. Never
 * rejects: null on any failure.
 */
export async function fetchMember(): Promise<BookingMember | null> {
  if (memberSession() === false) return null;
  try {
    const r = await wixFetch("/members/v1/members/my");
    return r.ok ? toBookingMember((await r.json()) as Raw) : null;
  } catch {
    return null;
  }
}

/**
 * The member's pricing plans that cover the service: eCommerce List Existing Memberships (`@wix/ecom`
 * membershipsHost), the memberships a cart line for it can pay with, each with the id the cart line
 * takes, its balance and when it ends. Member calls: a visitor has none. Never rejects: [] on failure.
 */
export async function fetchOwnedPlans(serviceId: string): Promise<OwnedPlan[]> {
  try {
    return toOwnedPlans(await postJson("/ecom/memberships-spi-host/v1/list-existing-memberships", existingMembershipsRequest(serviceId)));
  } catch {
    return [];
  }
}

/**
 * The plans a visitor could buy to book the service (List Plans By Item Identifier), for the slot's
 * day and the number of people, each with the benefit id a booking's cart line pays with once it is
 * bought (List Purchasable Plans, `membershipsHost.listPurchasablePlans` of @wix/ecom). Never
 * rejects: [] on failure; a refused purchasable-plans read leaves the ids "" (the plan's own
 * checkout then sells it).
 */
export async function fetchPlansToBuy(serviceId: string, options: { targetDate?: string | null; participants?: number } = {}): Promise<PlanToBuy[]> {
  try {
    const [plans, purchasable] = await Promise.all([
      postJson("/pricing-plan-benefits/v3/plan-benefits/list-plans-by-item-identifier", plansToBuyRequest(serviceId, options)),
      postJson("/ecom/memberships-spi-host/v1/list-purchasable-plans", purchasablePlansRequest(serviceId, { start: options.targetDate, participants: options.participants })).catch(() => null),
    ]);
    return toPlansToBuy(plans, toPurchasableBenefits(purchasable));
  } catch {
    return [];
  }
}

/**
 * A confirmed, future booking the visitor already holds for this class session or course (by the
 * member's contact; for a visitor, the bookings Wix ties to this session). null for an appointment,
 * when there is none, and on failure.
 */
export async function fetchExistingBooking(args: { serviceType: ServiceDetail["type"]; serviceId: string; eventId: string | null; contactId: string | null }): Promise<{ bookingId: string; startDate: string | null } | null> {
  const body = existingBookingQuery(args);
  if (!body) return null;
  try {
    return toExistingBooking(await postJson("/_api/bookings-reader/v2/extended-bookings/query", body));
  } catch {
    return null;
  }
}

/**
 * The member's booking to reschedule (Query Extended Bookings by id); null when Wix returns none.
 * Throws with `reason` "notFound" | "accessDenied" | "failed" when the read is refused. Then, in its
 * own read (with the eCommerce transactions), when the plan that paid for it ends: a refused read
 * leaves `validUntil` null — no cap rather than no reschedule.
 */
export async function fetchRescheduledBooking(bookingId: string): Promise<RescheduledBooking | null> {
  let booking: RescheduledBooking | null;
  try {
    booking = toRescheduledBooking(await requestJson("/_api/bookings-reader/v2/extended-bookings/query", "POST", rescheduleBookingQuery(bookingId)));
  } catch (e) {
    throw Object.assign(new Error("The booking couldn't be read."), { reason: rescheduleLoadFailure(e) });
  }
  if (!booking) return null;
  const validUntil = await requestJson("/_api/bookings-reader/v2/extended-bookings/query", "POST", reschedulePlanQuery(bookingId))
    .then(reschedulePlanExpiry)
    .catch(() => null);
  return { ...booking, validUntil: validUntil ?? booking.validUntil };
}

/**
 * Move the booking to the slot (Reschedule Booking, with the booking's revision and the customer
 * notified). A class moves by the session's event; an appointment keeps its location and a
 * customer's address. Throws a BookingFailedError: Wix's code mapped to the visitor's sentence.
 */
export async function rescheduleBooking(
  service: ServiceDetail,
  booking: RescheduledBooking,
  slot: Slot,
  { staffId, timeZone }: { staffId?: string | null; timeZone?: string | null } = {},
): Promise<void> {
  try {
    await bookings.rescheduleBooking(booking.bookingId, rescheduleSlotOf(slot, booking, { serviceId: service.id, staffId, timeZone, idKey: "_id" }) as any, {
      revision: booking.revision || "1",
      participantNotification: { notifyParticipants: true },
    } as any);
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/** The plan's own Wix checkout, coming back to `returnUrl` (the booking page, picks in its URL) to book with it. Resolves to the URL. */
export async function startPlanCheckout(planId: string, returnUrl: string): Promise<string> {
  const session: Raw = await redirects.createRedirectSession(planCheckoutRedirectRequest(planId, returnUrl) as any);
  const url = session?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start — please try again.");
  return url;
}
