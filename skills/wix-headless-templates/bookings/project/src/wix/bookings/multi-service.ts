// Multi-service appointments over the SDK: the times that fit several appointment services back to
// back, and the booking of all of them at once → one cart → checkout-or-place. The bodies and the
// mappers are in ./multi-service-core (shared with the REST twin in templates/bookings/rest/); this
// file is the transport only. Copy as-is; extend by calling these exports, never by editing them.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-multi-service-availability-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-multi-service-booking.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
import { bookings as bookingsModule, multiServiceAvailabilityTimeSlots as multiServiceSlotsModule } from "@wix/bookings";
import { createCart, calculateCart, placeOrder } from "@wix/auto_sdk_ecom_cart-v-2";
import { redirects as redirectsModule } from "@wix/redirects";
import { wixModule } from "../sdk";
import { bookingCartRequest, bookingRequest, cartIdOf, checkoutRedirectRequest, confirmedResult, defaultTimeZone, type Raw } from "./booking-core";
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
} from "./multi-service-core";
import { bookingFailedError } from "./booking-errors-core";
import type { BookingResult, MultiServiceSlot, ServiceDetail } from "./types";

const slotsApi = wixModule(multiServiceSlotsModule);
const bookings = wixModule(bookingsModule);
const cart = wixModule({ createCart, calculateCart, placeOrder });
const redirects = wixModule(redirectsModule);

/**
 * The times in [start of `from`'s day, +days) when the services fit back to back at the location, in
 * the visitor's order (the cursor followed to the end of the window). Only sequences with one part
 * per service are kept. `timeZone` undefined → the business zone, echoed as `timeZone`. Throws on
 * failure (the store shows its message).
 */
export async function fetchMultiServiceSlots(entries: MultiServiceEntry[], window: Omit<MultiServiceWindow, "cursor" | "idKey"> = {}): Promise<{ slots: MultiServiceSlot[]; timeZone: string | null }> {
  const raws: Raw[] = [];
  let timeZone: string | null = null;
  let cursor: string | undefined;
  do {
    const res = (await slotsApi.listMultiServiceAvailabilityTimeSlots(multiServiceSlotsRequest(entries, { ...window, cursor, idKey: "_id" }) as any)) as Raw;
    raws.push(...((res.timeSlots ?? []) as Raw[]));
    timeZone ??= res.timeZone ?? null;
    cursor = nextMultiServiceCursor(res) ?? undefined;
  } while (cursor);
  return { slots: toMultiServiceSlots(raws, entries.map((e) => e.serviceId)), timeZone };
}

/**
 * Book every service at its part of `slot`, all or none (Create Multi Service Booking), then one cart
 * with every booking id (the contact and the location carried) → calculate → the Wix checkout when
 * anything is due online (or a cancellation fee), else place the order. `picks[i]` is part i's staff
 * member and payment option. Throws a BookingFailedError (./booking-errors-core): `message` is the
 * visitor's sentence, `code` the server's.
 */
export async function bookMultiService(
  services: ServiceDetail[],
  slot: MultiServiceSlot,
  formValues: Record<string, unknown>,
  { timeZone = defaultTimeZone(), picks = [] }: { timeZone?: string; picks?: MultiServicePick[] } = {},
): Promise<BookingResult> {
  try {
    const entities = services.map((service, i) =>
      bookingRequest(service, partAsSlot(slot, i), { staffId: picks[i]?.staffId ?? undefined, paymentOption: picks[i]?.paymentOption, timeZone, idKey: "_id" }),
    );
    const { formSubmission, ...options } = multiServiceBookingOptions(formValues);
    const created: Raw = await bookings.createMultiServiceBooking(entities as any, { ...options, formSubmission } as any);
    const bookingIds = multiServiceBookingIdsOf(created);
    const contact = (created?.multiServiceBooking?.bookings ?? [])[0]?.booking?.contactDetails;

    const newCart: Raw = await cart.createCart(bookingCartRequest(bookingIds, contact, slot.location?.type === "BUSINESS" ? slot.location.id : null) as any);
    const cartId = cartIdOf(newCart);
    if (!cartId) throw new Error("The booking couldn't be reserved — please try again.");

    const calc: Raw = await cart.calculateCart(cartId);
    if (multiServiceCheckoutRequired(services, calc)) {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const session: Raw = await redirects.createRedirectSession(checkoutRedirectRequest(cartId, origin));
      const url = session?.redirectSession?.fullUrl;
      if (!url) throw new Error("Checkout couldn't start — please try again.");
      return { kind: "redirect", url };
    }
    return confirmedResult(bookingIds[0], await cart.placeOrder(cartId));
  } catch (e) {
    throw bookingFailedError(e, services[0] ?? {});
  }
}
