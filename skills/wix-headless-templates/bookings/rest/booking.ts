// Availability, the calendar reads (sessions, offered days, course seats), the price option, add-ons, settings, the
// booking form, the createBooking → Cart V2 → checkout-or-place sequence, and the visitor's current cart (book
// into it, its totals, its checkout), and the signed-in member's side (who they are, their plans, the plans to
// buy, an existing booking of the same session, a reschedule) over REST — the twin of
// app/wix/bookings/booking.ts. Same exports, same DTOs; every body comes from booking-core (the SAME
// file the SDK transport uses, deployed flat next to this one), so this file is only the transport:
// literal paths, one fetch per step. Failures are loud where a visitor acts (booking): a taken slot,
// a refused cart, a checkout that won't start all throw the visitor's message (booking-errors-core) —
// surface it. Reads that only
// inform (settings, sessions, offered days, add-ons) fall back to an empty default.
// All calls run with the visitor token: the booking and its cart are the token's (see ./client).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-availability-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-event-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-management/calendar/events-v3/query-events.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/list-add-on-groups-by-service-id.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/service-options-and-variants/query-service-options-and-variants.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-booking.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart.md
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
import { loadTokens, wixRequest } from "../../shared/rest/client.js";
import { DEFAULT_BOOKINGS_SETTINGS, LOCATIONS_QUERY, businessCountryOf, isCourseEnded, toBookingsSettings } from "../app/wix/bookings/services-core.js";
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
  sessionsRequest,
  STAFF_MEMBERS_QUERY,
  toStaffGenders,
  formSchemaQuery,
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
  TIME_SLOTS_CONFIGURATION_PATH,
  type BookingOptions,
  type CartBooking,
  type NextAvailableOptions,
  type ParticipantsPreview,
  type ParticipantsPreviewInput,
  type Raw,
  type SessionsOptions,
  type StaffGender,
  type SlotsWindow,
} from "../app/wix/bookings/booking-core.js";
import { addressFieldParts } from "../app/wix/bookings/booking-address-core.js";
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
} from "../app/wix/bookings/booking-cart-core.js";
import { bookingFailedError } from "../app/wix/bookings/booking-errors-core.js";
import {
  existingBookingQuery,
  futureMembershipLinesRequest,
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
  rescheduleRequest,
  rescheduleSlotOf,
  toBookingMember,
  toExistingBooking,
  toOwnedPlans,
  toPlansToBuy,
  toPurchasableBenefits,
  toRescheduledBooking,
} from "../app/wix/bookings/booking-member-core.js";
import type { AddedToCart, AddOnGroup, BookingFormField, BookingMember, BookingResult, BookingsSettings, CartTotals, CourseAvailability, OwnedPlan, PlanToBuy, PriceOption, RescheduledBooking, ServiceDetail, ServicePricing, Session, Slot, SlotsPage, Weekday } from "../app/wix/bookings/types.js";

export { resolveDisplayTimeZone, toLocalDateString };

// The two time-slot endpoints. APPOINTMENT pages on `cursorPagingMetadata`, CLASS on `pagingMetadata`.
//   POST /service-availability/v2/time-slots        { serviceId, fromLocalDate, toLocalDate, timeZone?, bookable, cursorPaging, includeResourceTypeIds, resourceTypes? }
//   POST /service-availability/v2/time-slots/event  { serviceIds, fromLocalDate, toLocalDate, timeZone?, includeNonBookable, cursorPaging, eventFilter? }
const listSlots = (type: string, body: Raw): Promise<Raw> =>
  wixRequest<Raw>(type === "CLASS" ? "/service-availability/v2/time-slots/event" : "/service-availability/v2/time-slots", { body });

/**
 * One time-slots call. An appointment request whose staff gender Wix refuses (REQUESTED_GENDER_NOT_ALLOWED:
 * the site keeps staff genders private) is asked again without it, and `genderRejected` says so.
 */
async function listSlotsWithGender(type: string, body: Raw): Promise<{ res: Raw; genderRejected: boolean }> {
  try {
    return { res: await listSlots(type, body), genderRejected: false };
  } catch (e) {
    if (type === "CLASS" || !hasRequestedGender(body) || !isRequestedGenderRejected(e)) throw e;
    return { res: await listSlots(type, withoutRequestedGender(body)), genderRejected: true };
  }
}

/**
 * Every slot for a service in [start of `from`'s day, +days) — APPOINTMENT and CLASS use different
 * endpoints; this branches and follows the cursor until the week is complete. Same-time slots across
 * staff are merged; full class sessions come back with `bookable: false`. `timeZone` undefined → the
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
    const choices = genderRejected ? { ...window.choices, requestedGender: null } : window.choices;
    const body = service.type === "CLASS" ? classSlotsRequest(service.id, { ...window, cursor }) : appointmentSlotsRequest(service.id, { ...window, choices, cursor });
    const answer = await listSlotsWithGender(service.type, body);
    const res = answer.res;
    genderRejected ||= answer.genderRejected;
    raws.push(...((res?.timeSlots ?? []) as Raw[]));
    timeZone ??= res?.timeZone ?? null;
    cursor = nextSlotsCursor(res) ?? undefined;
  } while (cursor);
  return { ...toSlotsPage(raws, timeZone), ...(genderRejected ? { genderRejected } : {}) };
}

/**
 * The next few bookable times (default 3, clamped 1..6) scanning from today to the end of the month
 * six months out — what an empty week points at. Not meaningful for VARIED pricing, add-ons, or a
 * course (`showsNextAvailability`); those return []. Same two endpoints as fetchSlots.
 */
export async function fetchNextAvailableSlots(service: Pick<ServiceDetail, "id" | "type">, options: NextAvailableOptions = {}): Promise<SlotsPage> {
  if (service.type === "COURSE") return { slots: [], timeZone: null };
  const { res, genderRejected } = await listSlotsWithGender(service.type, nextAvailableRequest(service, options));
  const page = toSlotsPage((res?.timeSlots ?? []) as Raw[], res?.timeZone);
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
    return toStaffGenders(await wixRequest<Raw>("/bookings/v1/staff-members/query", { body: STAFF_MEMBERS_QUERY }));
  } catch {
    return {};
  }
}

/**
 * Whether the owner's time-slots configuration offers "any female / any male staff member" (its staff
 * selection) — information only: the flow offers a gender from the staff's genders (fetchStaffGenders)
 * either way. Never rejects: false on failure, the default. The path is the one the @wix/bookings SDK
 * resolves for `timeSlotsConfiguration.getTimeSlotsConfigurationByAppId(appId)` (no public reference page yet).
 *   GET /_api/time-slots-config/v1/time-slots-configurations/app/{bookingsAppId}  → { timeSlotsConfiguration: { staffSelection: { strategy, allowGenderSelection } } }
 */
export async function fetchGenderSelection(): Promise<boolean> {
  try {
    return genderSelectionAllowed(await wixRequest<Raw>(TIME_SLOTS_CONFIGURATION_PATH, { method: "GET" }));
  } catch {
    return false;
  }
}

/**
 * Which zone the site shows times in and whether visitors may switch. Never rejects: Wix's default
 * (business zone) on failure. The path is the one the @wix/bookings SDK resolves for
 * `bookingsSettings.getBookingsSettings()` (no public reference page yet).
 *   GET /_api/bookings-settings/v2/settings  → { bookingsSettings: { displayTimeZone: { basedOn, customerCanChange } } }
 */
export async function fetchBookingsSettings(): Promise<BookingsSettings> {
  try {
    return toBookingsSettings(await wixRequest<Raw>("/_api/bookings-settings/v2/settings", { method: "GET" }));
  } catch {
    return DEFAULT_BOOKINGS_SETTINGS;
  }
}

/**
 * The site's business country (ISO-2), a phone field's default after the form's own. Never rejects: null on failure.
 *   POST /bookings/v2/services/locations/query  { filter: { services: { appId, hidden: false } } }  → businessLocations.locations[].business.{ default, address.country }
 */
export async function fetchBusinessCountry(): Promise<string | null> {
  try {
    return businessCountryOf(await wixRequest<Raw>("/bookings/v2/services/locations/query", { body: LOCATIONS_QUERY }));
  } catch {
    return null;
  }
}

/**
 * The service's add-on groups with their add-ons (prices formatted). Non-fatal (empty on failure).
 *   POST /bookings/v2/services/add-on-groups/list-add-on-groups-by-service-id  { serviceId }  → { addOnGroupsDetails }
 */
export async function fetchAddOnGroups(serviceId: string): Promise<AddOnGroup[]> {
  try {
    return toAddOnGroups(await wixRequest<Raw>("/bookings/v2/services/add-on-groups/list-add-on-groups-by-service-id", { body: addOnGroupsRequest(serviceId) }));
  } catch {
    return [];
  }
}

/**
 * The option a VARIED-price service is priced by, with each choice's price; null for every other
 * rate type, for a service with no option, and for options Wix prices by rule. Throws when the read
 * fails: a booking sent without the choice is charged the service's default price, so a failed read
 * must not look like "no option".
 *   POST /bookings/v1/serviceOptionsAndVariants/query  { query: { filter: { serviceId: { $in: [id] } } } }  → { serviceOptionsAndVariantsList }
 */
export async function fetchPriceOption(service: Pick<ServiceDetail, "id" | "rateType" | "staff">): Promise<PriceOption | null> {
  if (service.rateType !== "VARIED") return null;
  return toPriceOption(await wixRequest<Raw>("/bookings/v1/serviceOptionsAndVariants/query", { body: priceOptionRequest(service.id) }), service);
}

/**
 * The same read, both ways a VARIED service is priced: the option the visitor picks from
 * (`option`, as fetchPriceOption) or the rule Wix prices the booked slot by (`rule`: LOCATION or
 * DATE_TIME, see rulePriceFor). Both null for other rate types and for a service with neither.
 * Throws when the read fails, like fetchPriceOption.
 */
export async function fetchServicePricing(service: Pick<ServiceDetail, "id" | "rateType" | "staff" | "locations">): Promise<ServicePricing> {
  if (service.rateType !== "VARIED") return { option: null, rule: null };
  return toServicePricing(await wixRequest<Raw>("/bookings/v1/serviceOptionsAndVariants/query", { body: priceOptionRequest(service.id) }), service);
}

/**
 * What Wix's Preview Price gives a service priced by number of participants for one count (and slot):
 * the total and the range to book (`toParticipantsPreview`). Never rejects: null when it fails (the
 * flow then shows the service's From price and books the plain count).
 *   POST /bookings/v2/pricing/preview  { bookingLineItems: [{ serviceId, resourceId?, localStartDate?, localEndDate?, timeZone?, serviceChoices: [{ numberOfParticipants }] }] }
 *     → { priceInfo: { calculatedPrice, bookingLineItems: [{ serviceChoices: [{ numberOfParticipants, choices: [{ optionId, choiceId, participantRange }], pricePerParticipant }] }] } }
 */
export async function previewParticipantsPrice(input: ParticipantsPreviewInput): Promise<ParticipantsPreview | null> {
  try {
    return toParticipantsPreview(await wixRequest<Raw>("/bookings/v2/pricing/preview", { body: previewPriceRequest(input) }));
  } catch {
    return null;
  }
}

/** Get Current Cart; a visitor without a cart (404) has the empty one. Throws on any other failure. */
async function readCurrentCart(): Promise<CurrentCart> {
  try {
    return toCurrentCart(await wixRequest<Raw>("/ecom/v2/carts/current", { method: "GET" }));
  } catch (e) {
    if ((e as { status?: number })?.status === 404) return EMPTY_CART;
    throw e;
  }
}

/**
 * The visitor's current cart: its lines, its business location, and its bookings as seats per
 * session. Never rejects: the empty cart when the visitor has none (404) or a read fails.
 *   GET  /ecom/v2/carts/current                                → { cart: { id, businessInfo: { locationId }, lineItems: [{ source: { catalogReference: { appId, catalogItemId: <bookingId> } } }] } }
 *   POST /_api/bookings-reader/v2/extended-bookings/query      { query: { filter: { id: { $in: ids } }, cursorPaging } }  → { extendedBookings: [{ booking }] }
 */
export async function fetchCurrentCart(): Promise<CurrentCartBookings> {
  try {
    const cart = await readCurrentCart();
    const pages = await Promise.all(
      cartBookingPages(cart.bookingIds).map(async (page) => toCartBookings(await wixRequest<Raw>("/_api/bookings-reader/v2/extended-bookings/query", { body: cartBookingsQuery(page) }), page)),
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

/**
 * The current cart as Wix calculates it. Never rejects: null without a cart or on failure.
 *   POST /ecom/v2/carts/current/calculate  {}  → { cart: { businessInfo: { currencyCode } }, summary: { priceSummary, paymentSummary, discounts } }
 */
export async function fetchCartTotals(): Promise<CartTotals | null> {
  try {
    return toCartTotals(await wixRequest<Raw>("/ecom/v2/carts/current/calculate", { body: {} }));
  } catch {
    return null;
  }
}

// The Calendar Events query: sessions (INSTANCE events of one schedule) and recurring MASTER events.
//   POST /calendar/v3/events/query  { query: { filter, cursorPaging }, fromLocalDate, timeZone?, recurrenceType? }  → { events, pagingMetadata }
const queryEvents = (body: Raw): Promise<Raw> => wixRequest<Raw>("/calendar/v3/events/query", { body });

/**
 * Upcoming sessions of a class or course schedule, oldest first, 7 per page; `nextCursor` fetches the
 * next page, from today or a later `fromDate`. Informational (booking goes through a Slot or the course itself). Non-fatal.
 */
export async function fetchSessions(scheduleId: string, options: SessionsOptions = {}): Promise<{ sessions: Session[]; nextCursor: string | null }> {
  try {
    const res = await queryEvents(sessionsRequest(scheduleId, options));
    return { sessions: ((res?.events ?? []) as Raw[]).map(toSession), nextCursor: nextEventsCursor(res) };
  } catch {
    return { sessions: [], nextCursor: null };
  }
}

async function queryMasterEvents(scheduleIds: string[], timeZone?: string): Promise<Raw[]> {
  if (!scheduleIds.length) return [];
  try {
    return ((await queryEvents(masterEventsRequest(scheduleIds, timeZone)))?.events ?? []) as Raw[];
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
 * The service's booking-form fields, flat and render-ready (values keyed by `target`). ALWAYS a
 * non-empty list — contact basics when the schema is missing/unusable — so the form renders
 * unconditionally.  GET /form-schema-service/v4/forms/{formId}/summary (labels, types) and
 * GET /form-schema-service/v4/forms/{formId}?.r=… (which fields are required and hidden for this
 * service — the summary doesn't say; `formSchemaQuery` in the core builds the query).
 */
export async function fetchBookingForm(formId: string | null, serviceId?: string | null): Promise<BookingFormField[]> {
  if (!formId) return FALLBACK_FIELDS;
  try {
    const id = encodeURIComponent(formId);
    const [res, form] = await Promise.all([
      wixRequest<Raw>(`/form-schema-service/v4/forms/${id}/summary`, { method: "GET" }),
      wixRequest<Raw>(`/form-schema-service/v4/forms/${id}${formSchemaQuery(formId, serviceId)}`, { method: "GET" }).catch(() => null),
    ]);
    return toFormFields(res?.formSummary, form?.form, addressFieldParts);
  } catch {
    return FALLBACK_FIELDS;
  }
}

/** Create Booking with the visitor's picks; throws when Wix answers without a booking. */
async function createOne(service: ServiceDetail, slot: Slot | null, formValues: Record<string, unknown>, options: Omit<BookingOptions, "idKey">): Promise<{ created: Raw; bookingId: string }> {
  const created = await wixRequest<Raw>("/bookings/v2/bookings", {
    body: { booking: bookingRequest(service, slot, { ...options, idKey: "id" }), ...bookingOptions(formValues) },
  });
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
 * (booking-errors-core) on any failure: `message` is the visitor's sentence, `code` the server's;
 * the raw error is logged. Surface the message, don't swallow it. `origin` is the site's real https origin as registered on the OAuth app's allowed
 * domains (browser: window.location.origin).
 *   POST /bookings/v2/bookings            { booking: { …, participantsChoices? | totalParticipants, bookedAddOns? }, participantNotification, sendSmsReminder, formSubmission }
 *   POST /ecom/v2/carts                   { catalogItems: [{ quantity: 1, catalogReference: { catalogItemId: <bookingId>, appId }, membershipPayment? }], cart: { source, businessInfo?, customerInfo? } }
 *     (buy plan & book: catalogItems is the plan's line, then
 *   POST /ecom/v2/carts/{cartId}/add-line-items { catalogItems: [{ …booking line, membershipPayment: { futureMembership: { lineItemId, benefitId } } }] })
 *   POST /ecom/v2/carts/{cartId}/calculate {}
 *   POST /headless/v1/redirect-session    { ecomCheckout: { checkoutId: <cartId> }, callbacks: { postFlowUrl } }
 *   POST /ecom/v2/carts/{cartId}/place-order {}
 */
export async function bookService(
  service: ServiceDetail,
  slot: Slot | null,
  formValues: Record<string, unknown>,
  {
    timeZone = defaultTimeZone(),
    origin = typeof window !== "undefined" ? window.location.origin : "",
    ...options
  }: Omit<BookingOptions, "idKey"> & { origin?: string } = {},
): Promise<BookingResult> {
  try {
    const { created, bookingId } = await createOne(service, slot, formValues, { ...options, timeZone });
    const locationId = slot?.location?.type === "BUSINESS" ? slot.location.id : null;
    const plan = options.planToBuy ?? null;

    // Buy plan & book: the plan's line first (a booking's line can only point at a line already in the
    // cart), then the booking paid by the membership that plan creates.
    const newCart = await wixRequest<Raw>("/ecom/v2/carts", {
      body: plan
        ? { ...bookingCartRequest([], contactOf(created), locationId), catalogItems: [planCatalogItem(plan)] }
        : bookingCartRequest([bookingId], contactOf(created), locationId, options.membership),
    });
    const cartId = cartIdOf(newCart);
    if (!cartId) throw new Error("The booking couldn't be reserved — please try again.");
    if (plan) {
      const planLineId = planLineIdOf(newCart, plan.planId);
      if (!planLineId) throw new Error("The plan couldn't be added — please try again.");
      await wixRequest<Raw>(`/ecom/v2/carts/${encodeURIComponent(cartId)}/add-line-items`, { body: futureMembershipLinesRequest([bookingId], planLineId, plan.benefitId) });
    }

    const calc = await wixRequest<Raw>(`/ecom/v2/carts/${cartId}/calculate`, { body: {} });
    if (checkoutRequired(service, calc, { promoCode: options.enterPromoCode })) {
      const session = await wixRequest<Raw>("/headless/v1/redirect-session", { body: checkoutRedirectRequest(cartId, origin) });
      const url = session?.redirectSession?.fullUrl;
      if (!url) throw new Error("Checkout couldn't start — please try again.");
      return { kind: "redirect", url, checkoutId: cartId };
    }

    const order = await wixRequest<Raw>(`/ecom/v2/carts/${cartId}/place-order`, { body: {} });
    return confirmedResult(bookingId, order);
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/**
 * Book a slot (or a course) INTO the visitor's current cart instead of checking out now — the twin of
 * the SDK's addBookingToCart: the one-location check first (refused with
 * CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION before any booking is made; a cart read failing other than 404
 * throws too), Create Booking, Add
 * Line Items To Current Cart (Wix creates the cart when there is none), then — when the cart had no
 * location or this is its first line — Update Current Cart (best effort). Throws a BookingFailedError.
 *   GET   /ecom/v2/carts/current                      (the cart's businessInfo.locationId; 404 = no cart)
 *   POST  /bookings/v2/bookings                       (as bookService)
 *   POST  /ecom/v2/carts/current/add-line-items       { catalogItems: [{ quantity: 1, catalogReference: { catalogItemId: <bookingId>, appId } }] }
 *   PATCH /ecom/v2/carts/current                      { cart: { businessInfo?: { locationId }, customerInfo?, paymentInfo?: { billingContact } } }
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
    const after = toCurrentCart(await wixRequest<Raw>("/ecom/v2/carts/current/add-line-items", { body: addToCurrentCartRequest([bookingId], options.membership) }));
    const update = currentCartUpdateRequest({ locationId: locationId && !after.locationId ? locationId : null, contact: isFirstAdd(after, [bookingId]) ? contactOf(created) : null });
    if (update) await wixRequest<Raw>("/ecom/v2/carts/current", { method: "PATCH", body: update }).catch(() => undefined);
    return { bookingIds: [bookingId], cartId: after.cartId };
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/**
 * The Wix checkout for the visitor's whole current cart: the cart id IS the checkout id. Throws when
 * there is no cart or the redirect can't start. `origin` as bookService.
 *   GET  /ecom/v2/carts/current
 *   POST /headless/v1/redirect-session    { ecomCheckout: { checkoutId: <cartId> }, callbacks: { postFlowUrl } }
 */
export async function checkoutCurrentCart({ origin = typeof window !== "undefined" ? window.location.origin : "" }: { origin?: string } = {}): Promise<BookingResult> {
  const current = await readCurrentCart();
  if (!current.cartId || !current.count) throw new Error("Your cart is empty.");
  const session = await wixRequest<Raw>("/headless/v1/redirect-session", { body: checkoutRedirectRequest(current.cartId, origin) });
  const url = session?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start — please try again.");
  return { kind: "redirect", url, checkoutId: current.cartId };
}

// ---- the signed-in member: plans, an existing booking, a reschedule -------------------------------------

/**
 * The signed-in member, or null for a visitor: the members solution's login puts member tokens in
 * ./client (`role: "member"`), so this read runs as the member. A visitor's tokens are not sent at
 * all (Wix would answer 403, an error in the console). Never rejects.
 *   GET /members/v1/members/my   → { member: { id, contactId, … } }
 */
export async function fetchMember(): Promise<BookingMember | null> {
  if (loadTokens()?.role !== "member") return null;
  try {
    return toBookingMember(await wixRequest<Raw>("/members/v1/members/my", { method: "GET" }));
  } catch {
    return null;
  }
}

/**
 * The member's pricing plans that cover the service, with the membership id a cart line pays with.
 * Member calls. Never rejects: [] on failure.
 *   POST /ecom/memberships-spi-host/v1/list-existing-memberships   { lineItems: [{ id, rootCatalogItemId, catalogReference, serviceProperties }] }
 *     → { memberships: [{ membership: { id, appId, name, credits?, expirationDate? }, coveredLineItems }] }
 */
export async function fetchOwnedPlans(serviceId: string): Promise<OwnedPlan[]> {
  try {
    return toOwnedPlans(await wixRequest<Raw>("/ecom/memberships-spi-host/v1/list-existing-memberships", { body: existingMembershipsRequest(serviceId) }));
  } catch {
    return [];
  }
}

/**
 * The plans a visitor could buy to book the service, for the slot's day and the number of people,
 * each with the benefit id a booking's cart line pays with once it is bought. Never rejects: [] on
 * failure; a refused purchasable-plans read leaves the ids "" (the plan's own checkout then sells it).
 *   POST /pricing-plan-benefits/v3/plan-benefits/list-plans-by-item-identifier   { itemIdentifier: { externalId, providerAppId }, count, targetDate? }
 *   POST /ecom/memberships-spi-host/v1/list-purchasable-plans   { lineItems: [{ id, rootCatalogItemId, catalogReference, serviceProperties }] }
 *     → { purchasablePlans: [{ catalogReference: { catalogItemId, appId }, benefits: [{ benefitId }] }], coverages: [{ benefitId, lineItemId }] }
 */
export async function fetchPlansToBuy(serviceId: string, options: { targetDate?: string | null; participants?: number } = {}): Promise<PlanToBuy[]> {
  try {
    const [plans, purchasable] = await Promise.all([
      wixRequest<Raw>("/pricing-plan-benefits/v3/plan-benefits/list-plans-by-item-identifier", { body: plansToBuyRequest(serviceId, options) }),
      wixRequest<Raw>("/ecom/memberships-spi-host/v1/list-purchasable-plans", { body: purchasablePlansRequest(serviceId, { start: options.targetDate, participants: options.participants }) }).catch(() => null),
    ]);
    return toPlansToBuy(plans, toPurchasableBenefits(purchasable));
  } catch {
    return [];
  }
}

/**
 * A confirmed, future booking the visitor already holds for this class session or course. null for an
 * appointment, when there is none, and on failure.
 *   POST /_api/bookings-reader/v2/extended-bookings/query   { query: { filter: { bookedEntity.item.slot.eventId | bookedEntity.item.schedule.serviceId, contactDetails.contactId?, status, startDate }, cursorPaging: { limit: 1 } } }
 */
export async function fetchExistingBooking(args: { serviceType: ServiceDetail["type"]; serviceId: string; eventId: string | null; contactId: string | null }): Promise<{ bookingId: string; startDate: string | null } | null> {
  const body = existingBookingQuery(args);
  if (!body) return null;
  try {
    return toExistingBooking(await wixRequest<Raw>("/_api/bookings-reader/v2/extended-bookings/query", { body }));
  } catch {
    return null;
  }
}

/**
 * The member's booking to reschedule; null when Wix returns none. Throws with `reason` "notFound" |
 * "accessDenied" | "failed" when the read is refused. Then, in its own read, when the plan that paid
 * for it ends (`validUntil`; a refused read leaves it null — no cap rather than no reschedule).
 *   POST /_api/bookings-reader/v2/extended-bookings/query   { query: { filter: { id: { $eq: <bookingId> } }, cursorPaging: { limit: 1 } } }
 *   POST /_api/bookings-reader/v2/extended-bookings/query   { query: …the same…, withEcomTransactions: true }
 *     → extendedBookings[0].transactions.chargedMembershipPaymentDetails.expirationDate
 */
export async function fetchRescheduledBooking(bookingId: string): Promise<RescheduledBooking | null> {
  let booking: RescheduledBooking | null;
  try {
    booking = toRescheduledBooking(await wixRequest<Raw>("/_api/bookings-reader/v2/extended-bookings/query", { body: rescheduleBookingQuery(bookingId) }));
  } catch (e) {
    throw Object.assign(new Error("The booking couldn't be read."), { reason: rescheduleLoadFailure(e) });
  }
  if (!booking) return null;
  const validUntil = await wixRequest<Raw>("/_api/bookings-reader/v2/extended-bookings/query", { body: reschedulePlanQuery(bookingId) })
    .then(reschedulePlanExpiry)
    .catch(() => null);
  return { ...booking, validUntil: validUntil ?? booking.validUntil };
}

/**
 * Move the booking to the slot. Throws a BookingFailedError: Wix's code mapped to the visitor's sentence.
 *   POST /_api/bookings-service/v2/bookings/{bookingId}/reschedule   { slot, revision, participantNotification: { notifyParticipants: true } }
 */
export async function rescheduleBooking(
  service: ServiceDetail,
  booking: RescheduledBooking,
  slot: Slot,
  { staffId, timeZone }: { staffId?: string | null; timeZone?: string | null } = {},
): Promise<void> {
  try {
    await wixRequest<Raw>(`/_api/bookings-service/v2/bookings/${encodeURIComponent(booking.bookingId)}/reschedule`, {
      body: rescheduleRequest(rescheduleSlotOf(slot, booking, { serviceId: service.id, staffId, timeZone }), booking.revision),
    });
  } catch (e) {
    throw bookingFailedError(e, service);
  }
}

/**
 * The plan's own Wix checkout, coming back to `returnUrl` to book with it. Resolves to the URL.
 *   POST /headless/v1/redirect-session   { paidPlansCheckout: { planId }, callbacks: { postFlowUrl } }
 */
export async function startPlanCheckout(planId: string, returnUrl: string): Promise<string> {
  const session = await wixRequest<Raw>("/headless/v1/redirect-session", { body: planCheckoutRedirectRequest(planId, returnUrl) });
  const url = session?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start — please try again.");
  return url;
}
