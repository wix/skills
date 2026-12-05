// Ticket tiers, the reserve → hosted-checkout redirect, and RSVP over REST — the twin of
// app/wix/events/registration.ts. Same exports, same DTOs; rules and mappers from
// registration-core (the SAME file the SDK transport uses, deployed flat next to this one). The
// request shapes are exact and rewriting them is how registrations break. Failures are loud.
// All calls run with the visitor token — the reservation and the RSVP are the token's.
// Query Available Ticket Definitions: wix.events.ticketdef.v3.TicketDefinitionManagement.QueryAvailableTicketDefinitions
//   (POST /events/v3/ticket-definitions/available/query, as the @wix/events SDK issues it; the V3 family's reference:)
// docs: https://dev.wix.com/docs/api-reference/business-solutions/events/event-management/ticket-definitions-v3/create-ticket-definition.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/events/registration/ticketing/ticket-reservations/create-ticket-reservation.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/events/registration/rsvp-v2/create-rsvp.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// Seating (reserved seats): Get Seating Reservation Summary By External Id
//   (GET /seating/v1/reservations/seating-reservation-summary/{externalId}) — exposure PUBLIC, maturity BETA,
//   visitor-callable (verified 2026-11-24); no reference page on dev.wix.com yet. A changed shape fails closed (no map, no sale).
import { wixRequest } from "../../shared/rest/client.js";
import {
  availableTiersQuery,
  checkoutCallbacks,
  redirectResult,
  reservationError,
  reservationId,
  reservationTickets,
  rsvpBody,
  rsvpFormOf,
  rsvpResult,
  toTiers,
  type CheckoutEvent,
  type CheckoutPaths,
  type RsvpValues,
  type TierEvent,
} from "../app/wix/events/registration-core.js";
import type { Raw } from "../app/wix/events/events-core.js";
import type { EventDetail, RegistrationResult, TicketSelection, TicketTier } from "../app/wix/events/types.js";

export { type CheckoutPaths, type RsvpValues, type TierEvent };

/**
 * A REST response in the shape the SDK hands out, which @wix/events-registration-core and the
 * seat map read: every `id` is `_id`, `createdDate`/`updatedDate` are `_createdDate`/`_updatedDate`,
 * and a timestamp (a key ending in `Date`, an ISO string) is a Date. The SDK's own rename, as the
 * bundled stacks get it.
 */
function sdkShape(value: unknown, key = ""): any {
  if (Array.isArray(value)) return value.map((item) => sdkShape(item));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const name = k === "id" ? "_id" : k === "createdDate" || k === "updatedDate" ? `_${k}` : k;
      out[name] = sdkShape(v, k);
    }
    return out;
  }
  if (typeof value === "string" && /Date$/.test(key) && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) return new Date(value);
  return value;
}

/**
 * Ticket tiers for a TICKETING event, in the organizer's order — the VISITOR-public V3 read (hidden
 * tiers excluded server-side), never the ticket-definitions management query (403 for a visitor).
 * Pass the EventDetail: sale dates format in its zone, its tax settings price the notes.
 * POST /events/v3/ticket-definitions/available/query  { query: { filter: { eventId }, sort: [{ fieldName: "sortIndex", order: "ASC" }] } }  → { ticketDefinitions }
 */
export async function fetchTicketTiers(event: TierEvent): Promise<TicketTier[]> {
  const res = await wixRequest<Raw>("/events/v3/ticket-definitions/available/query", { body: { query: availableTiersQuery(event.id) } });
  return toTiers(res?.ticketDefinitions, event);
}

/**
 * The same visitor-public read as fetchTicketTiers, in the SDK's shape: Wix's own ticket
 * definitions, which the seating store hands to @wix/events-registration-core as they are.
 * POST /events/v3/ticket-definitions/available/query  (as fetchTicketTiers)  → { ticketDefinitions }
 */
export async function fetchTicketDefinitions(event: Pick<EventDetail, "id">): Promise<Raw[]> {
  const res = await wixRequest<Raw>("/events/v3/ticket-definitions/available/query", { body: { query: availableTiersQuery(event.id) } });
  return sdkShape(res?.ticketDefinitions ?? []);
}

/**
 * A seated event's (event.seating) reservation summary, in the SDK's shape: the organizer's plan
 * and which places are taken, from the visitor-callable read. `externalId` is the event's plan id,
 * as @wix/events-registration-core's getSeatingPlanExternalId(event.id) builds it (the seating
 * store passes it). Null when the event has no plan. Read it again after a PLACE_RESERVED refusal:
 * the occupancy is live.
 * GET /seating/v1/reservations/seating-reservation-summary/{externalId}  → { plan, places? }
 */
export async function fetchSeatingSummary(externalId: string): Promise<Raw | null> {
  const res = await wixRequest<Raw>(`/seating/v1/reservations/seating-reservation-summary/${encodeURIComponent(externalId)}`, { method: "GET" });
  return res?.plan ? sdkShape(res) : null;
}

/**
 * RSVP to a free (RSVP-type) event — completes fully client-side: no reservation, no redirect, no
 * payment. `values` answer the ORGANIZER'S form (event.rsvpForm), keyed by input name; the body
 * carries the built-in identity at the top level, the answers as `form.inputValues`, and
 * `additionalGuestDetails` when the form has a guest control. "NO" only when the event's
 * rsvpResponseType is "YES_AND_NO". Throws on closed registration, a guest limit, a missing
 * mandatory answer (INVALID_FORM_RESPONSE), or an invalid email — surface the message. A full
 * event with a waitlist answers "WAITLIST".
 * POST /events/v2/rsvps  { rsvp: { eventId, status, firstName, lastName, email, form: { inputValues: [{ inputName, value | values }] }, additionalGuestDetails?: { guestCount, guestNames } } }  → { rsvp: { id, status } }
 */
export async function submitRsvp(
  event: Pick<EventDetail, "id" | "rsvpForm">,
  values: RsvpValues,
  status: "YES" | "NO" = "YES",
  guests: { guestCount: number; guestNames: string[] } = { guestCount: 0, guestNames: [] },
): Promise<RegistrationResult> {
  const res = await wixRequest<Raw>("/events/v2/rsvps", { body: { rsvp: rsvpBody(event.id, rsvpFormOf(event), values, status, guests) } });
  return rsvpResult(res?.rsvp, status);
}

/**
 * Ticketed checkout, the exact sequence: reserve the selected tiers (a PENDING hold that
 * auto-expires), then mint the Wix-hosted checkout redirect and return its URL — the caller
 * navigates the FULL document to it; Wix collects guest details + payment and emails the tickets.
 * Selections carry the pricing option or the guest's price where the tier needs one (`ticketInfo`);
 * pass `tiers` so a missing guest price is refused before the request. `origin` must be the site's
 * real https origin as registered on the OAuth app's allowed domains (browser:
 * window.location.origin). Never hand-build the checkout URL. `paths` overrides the return routes —
 * a static site passes `{ confirmation: "/event-confirmation.html", event: "/event.html?slug=…" }`.
 * POST /events/v1/ticket-reservations  { ticketReservation: { tickets: [{ eventId, ticketDefinitionId, quantity, ticketInfo?: { pricingOptionId?, guestPrice? } }] } }  → { ticketReservation: { id, status: "PENDING", expirationDate } }
 * POST /headless/v1/redirect-session   { eventsCheckout: { reservationId, eventSlug }, callbacks: { thankYouPageUrl, postFlowUrl } }
 */
export async function startTicketCheckout(
  event: CheckoutEvent,
  selections: TicketSelection[],
  paths: CheckoutPaths = {},
  tiers: TicketTier[] = [],
  origin: string = typeof window !== "undefined" ? window.location.origin : "",
): Promise<RegistrationResult> {
  return reserveAndRedirect(event, reservationTickets(event.id, selections, tiers), paths, origin);
}

/**
 * Seated checkout (event.seating): reserve the picked places, then the same hosted-checkout
 * redirect, which lists each seat. `tickets` are the lines @wix/events-registration-core's
 * getPlaceSelectionReservationLines built — each carries its seat id and the ticket its place
 * sells; the seating store builds them. Taken places refuse with PLACE_RESERVED (409): read the
 * summary again and let the guest re-pick.
 * POST /events/v1/ticket-reservations  { ticketReservation: { tickets: [{ eventId, ticketDefinitionId, quantity, ticketInfo: { seatId, pricingOptionId?, guestPrice? } }] } }
 */
export async function startSeatCheckout(
  event: CheckoutEvent,
  tickets: Raw[],
  paths: CheckoutPaths = {},
  origin: string = typeof window !== "undefined" ? window.location.origin : "",
): Promise<RegistrationResult> {
  if (!tickets.length) throw new Error("Pick at least one seat first.");
  return reserveAndRedirect(event, tickets, paths, origin);
}

async function reserveAndRedirect(event: CheckoutEvent, tickets: Raw[], paths: CheckoutPaths, origin: string): Promise<RegistrationResult> {
  let reservation: Raw | undefined;
  try {
    // Until the site has a premium plan AND a payment method this is a 403 NO_PAYMENT_METHOD_CONFIGURED — a business gate, not a bug.
    reservation = (await wixRequest<Raw>("/events/v1/ticket-reservations", { body: { ticketReservation: { tickets } } }))?.ticketReservation;
  } catch (e) {
    throw reservationError(e);
  }
  const session = await wixRequest<Raw>("/headless/v1/redirect-session", {
    body: { eventsCheckout: { reservationId: reservationId(reservation), eventSlug: event.slug }, callbacks: checkoutCallbacks(origin, event.slug, paths) },
  });
  return redirectResult(session);
}
