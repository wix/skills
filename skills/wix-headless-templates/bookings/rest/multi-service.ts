// Multi-service appointments over REST — the twin of app/wix/bookings/multi-service.ts. Same exports,
// same DTOs; every body comes from multi-service-core and booking-core (the SAME files the SDK
// transport uses, deployed flat next to this one), so this file is only the transport: literal paths,
// one fetch per step. All calls run with the visitor token: the bookings and their cart are the token's.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-multi-service-availability-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-multi-service-booking.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
import { wixRequest } from "../../shared/rest/client.js";
import { bookingCartRequest, bookingRequest, cartIdOf, checkoutRedirectRequest, confirmedResult, defaultTimeZone, type Raw } from "../app/wix/bookings/booking-core.js";
import {
  multiServiceBookingIdsOf,
  multiServiceBookingOptions,
  multiServiceCheckoutRequired,
  multiServiceSlotsRequest,
  nextMultiServiceCursor,
  partAsSlot,
  toMultiServiceSlots,
  type MultiServiceEntry,
  type MultiServicePick,
  type MultiServiceWindow,
} from "../app/wix/bookings/multi-service-core.js";
import { bookingFailedError } from "../app/wix/bookings/booking-errors-core.js";
import type { BookingResult, MultiServiceSlot, ServiceDetail } from "../app/wix/bookings/types.js";

/**
 * The times in [start of `from`'s day, +days) when the services fit back to back at the location, in
 * the visitor's order (the cursor followed to the end of the window). Throws on failure.
 *   POST /_api/service-availability/v2/multi-service-time-slots
 *     { services: [{ serviceId, includeResourceTypeIds, resourceTypes? }], location: { id?, locationType }, fromLocalDate, toLocalDate, timeZone?, cursorPaging }
 *     → { timeSlots: [{ localStartDate, localEndDate, bookable, location, nestedTimeSlots: [{ serviceId, localStartDate, localEndDate, scheduleId, availableResources }] }], timeZone, cursorPagingMetadata }
 */
export async function fetchMultiServiceSlots(entries: MultiServiceEntry[], window: Omit<MultiServiceWindow, "cursor" | "idKey"> = {}): Promise<{ slots: MultiServiceSlot[]; timeZone: string | null }> {
  const raws: Raw[] = [];
  let timeZone: string | null = null;
  let cursor: string | undefined;
  do {
    const res = await wixRequest<Raw>("/_api/service-availability/v2/multi-service-time-slots", { body: multiServiceSlotsRequest(entries, { ...window, cursor, idKey: "id" }) });
    raws.push(...((res?.timeSlots ?? []) as Raw[]));
    timeZone ??= res?.timeZone ?? null;
    cursor = nextMultiServiceCursor(res) ?? undefined;
  } while (cursor);
  return { slots: toMultiServiceSlots(raws, entries.map((e) => e.serviceId)), timeZone };
}

/**
 * Book every service at its part of `slot`, all or none, then one cart with every booking id →
 * calculate → the Wix checkout when anything is due online (or a cancellation fee), else place the
 * order. Throws a BookingFailedError. `origin` is the site's real https origin (browser: window.location.origin).
 *   POST /_api/bookings-service/v2/multi_service_bookings  { bookings: [<booking>…], multiServiceBookingType, participantNotification, sendSmsReminder, formSubmission, returnFullEntity }
 *     → { multiServiceBooking: { id, bookings: [{ bookingId, booking }] } }
 *   POST /ecom/v2/carts                     { catalogItems: [one per bookingId], cart: { source, businessInfo?, customerInfo? } }
 *   POST /ecom/v2/carts/{cartId}/calculate  {}
 *   POST /headless/v1/redirect-session      { ecomCheckout: { checkoutId: <cartId> }, callbacks: { postFlowUrl } }
 *   POST /ecom/v2/carts/{cartId}/place-order {}
 */
export async function bookMultiService(
  services: ServiceDetail[],
  slot: MultiServiceSlot,
  formValues: Record<string, unknown>,
  {
    timeZone = defaultTimeZone(),
    picks = [],
    origin = typeof window !== "undefined" ? window.location.origin : "",
  }: { timeZone?: string; picks?: MultiServicePick[]; origin?: string } = {},
): Promise<BookingResult> {
  try {
    const entities = services.map((service, i) =>
      bookingRequest(service, partAsSlot(slot, i), { staffId: picks[i]?.staffId ?? undefined, paymentOption: picks[i]?.paymentOption, timeZone, idKey: "id" }),
    );
    const created = await wixRequest<Raw>("/_api/bookings-service/v2/multi_service_bookings", { body: { bookings: entities, ...multiServiceBookingOptions(formValues) } });
    const bookingIds = multiServiceBookingIdsOf(created);
    const contact = (created?.multiServiceBooking?.bookings ?? [])[0]?.booking?.contactDetails;

    const newCart = await wixRequest<Raw>("/ecom/v2/carts", { body: bookingCartRequest(bookingIds, contact, slot.location?.type === "BUSINESS" ? slot.location.id : null) });
    const cartId = cartIdOf(newCart);
    if (!cartId) throw new Error("The booking couldn't be reserved — please try again.");

    const calc = await wixRequest<Raw>(`/ecom/v2/carts/${cartId}/calculate`, { body: {} });
    if (multiServiceCheckoutRequired(services, calc)) {
      const session = await wixRequest<Raw>("/headless/v1/redirect-session", { body: checkoutRedirectRequest(cartId, origin) });
      const url = session?.redirectSession?.fullUrl;
      if (!url) throw new Error("Checkout couldn't start — please try again.");
      return { kind: "redirect", url };
    }
    return confirmedResult(bookingIds[0], await wixRequest<Raw>(`/ecom/v2/carts/${cartId}/place-order`, { body: {} }));
  } catch (e) {
    throw bookingFailedError(e, services[0] ?? {});
  }
}
