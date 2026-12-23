// Multi-service appointments: the rules, transport-agnostic, imported by BOTH transports
// (./multi-service.ts over the SDK, rest/multi-service.ts over fetch) and by the multi-service store.
// A visitor books up to five APPOINTMENT services back to back, at one location (a location every one
// of them is offered at), in one go: List Multi Service Availability Time Slots finds the times that
// fit the whole sequence, Create Multi Service Booking makes every booking or none, and each booking
// id goes into one cart for checkout (Wix checks out the single bookings, never the package id). Each
// service is paid its own way; add-ons are not offered here. The single-booking body is booking-core's
// (bookingRequest), so a part books exactly like a one-service appointment at that time.
import { STAFF_RESOURCE_TYPE_ID, rawId, slotsRange, toSlot, type Raw } from "./booking-core";
import type { MultiServiceSlot, PaymentChoice, ServiceDetail, ServiceLocation, Slot } from "./types";

/** The most services one visit books together (Wix's own page offers five; the API takes up to eight). */
export const MULTI_SERVICE_MAX = 5;
/** One page of List Multi Service Availability Time Slots (its maximum). */
export const MULTI_SERVICE_PAGE_LIMIT = 1000;

/** What deciding whether a service may join needs. */
export type MultiServiceCandidate = Pick<ServiceDetail, "id" | "type" | "rateType" | "groupAppointment" | "planOnly" | "onlineBookingEnabled" | "locations"> &
  Partial<Pick<ServiceDetail, "requiresManualApproval">>;

/** A service's business locations with an id, first seen first. */
const businessLocations = (s: Pick<ServiceDetail, "locations">): ServiceLocation[] => {
  const seen = new Set<string>();
  return (s.locations ?? []).filter((l) => l.type === "BUSINESS" && !!l.id && !seen.has(l.id) && !!seen.add(l.id));
};

/** Where a multi-service visit is held: one location type for every service (the availability request's `location.locationType`). */
export type MultiServiceLocationType = ServiceLocation["type"];

/** The order a type is preferred in when the services share several (Wix's own page: a business location first). */
const LOCATION_TYPE_PRECEDENCE: MultiServiceLocationType[] = ["BUSINESS", "CUSTOM", "CUSTOMER"];

/** The location types a service is offered at, in precedence order; a service that names none is held at the business. */
const locationTypesOf = (s: Pick<ServiceDetail, "locations">): MultiServiceLocationType[] => {
  const types = new Set((s.locations ?? []).map((l) => l.type));
  return types.size ? LOCATION_TYPE_PRECEDENCE.filter((t) => types.has(t)) : ["BUSINESS"];
};

/**
 * Where the services can be held together: the business locations every one of them is offered at
 * (type BUSINESS, in the first service's order — the visitor picks one); else the first location
 * type they all share with no id to name: BUSINESS on a site without business locations (booked at
 * "the business"), CUSTOM, or CUSTOMER (the customer's place). null when they share none — they
 * can't be booked together.
 */
export function sharedLocationOf(services: Pick<ServiceDetail, "locations">[]): { type: MultiServiceLocationType; locations: ServiceLocation[] } | null {
  const sets = services.map(businessLocations);
  if (sets.length && sets.every((ls) => ls.length)) {
    const [first, ...rest] = sets;
    const shared = first.filter((l) => rest.every((ls) => ls.some((o) => o.id === l.id)));
    if (shared.length) return { type: "BUSINESS", locations: shared };
  }
  const [first = [], ...rest] = services.map(locationTypesOf);
  // A business location with an id must be one they share (above); BUSINESS without one is a site that has none.
  const type = first.find((t) => rest.every((ts) => ts.includes(t)) && (t !== "BUSINESS" || sets.every((ls) => !ls.length)));
  return type ? { type, locations: [] } : null;
}

/**
 * The business locations every service is offered at (sharedLocationOf's), the visitor's pick; []
 * when the visit is held without a location id (a site without business locations, or a location
 * type they share); null when they can't be booked together.
 */
export const sharedLocationsOf = (services: Pick<ServiceDetail, "locations">[]): ServiceLocation[] | null => sharedLocationOf(services)?.locations ?? null;

/**
 * Why `candidate` can't join the services already picked; null when it can. Appointments only (not
 * a group appointment), bookable online, booked outright (one that needs the owner's approval is a
 * request, and the visit is confirmed as booked all at once), no price that depends on a choice the visitor makes (a
 * VARIED service books here without a choice, and Wix would charge its default price), at most
 * MULTI_SERVICE_MAX, and a location all of them share.
 */
export function multiServiceRefusal(picked: MultiServiceCandidate[], candidate: MultiServiceCandidate, max = MULTI_SERVICE_MAX): string | null {
  if (candidate.type !== "APPOINTMENT") return "Only appointments can be booked back to back.";
  if (candidate.groupAppointment) return "A group appointment is booked on its own.";
  if (candidate.planOnly || candidate.onlineBookingEnabled === false) return "This service can't be booked online.";
  if (candidate.requiresManualApproval) return "This service needs the business's approval, so it's booked on its own.";
  if (candidate.rateType === "VARIED") return "This service's price depends on a choice, so it's booked on its own.";
  if (picked.length >= max) return `You can book up to ${max} services together.`;
  if (sharedLocationsOf([...picked, candidate]) === null) return "This service isn't offered at the same location as the others.";
  return null;
}

/** One service of the sequence as the availability request names it: the service and, optionally, one staff member. */
export interface MultiServiceEntry {
  serviceId: string;
  staffId?: string | null;
}

/** The window and place a multi-service availability request asks about. */
export interface MultiServiceWindow {
  from?: Date;
  days?: number;
  /** The shared business location; none on a site without one, or for another location type. */
  locationId?: string | null;
  /** The location type the services share (sharedLocationOf's); default BUSINESS. Only a BUSINESS location carries an id. */
  locationType?: MultiServiceLocationType;
  /** The zone the local times are in; omitted → the business zone (Wix's default), echoed in the response. */
  timeZone?: string;
  cursor?: string;
  /** How the transport spells the location id: `_id` on the SDK, `id` on REST. */
  idKey?: "_id" | "id";
}

/**
 * The List Multi Service Availability Time Slots body: the services in the visitor's order (each with
 * its staff resources listed, narrowed to one staff member when named), the shared location (its
 * type, and the business location's id when there is one), the window's local dates, and one page of 1000.
 * A later page sends only the cursor (Wix's rule).
 */
export function multiServiceSlotsRequest(entries: MultiServiceEntry[], { from, days = 7, locationId, locationType = "BUSINESS", timeZone, cursor, idKey = "id" }: MultiServiceWindow = {}): Raw {
  if (cursor) return { cursorPaging: { cursor, limit: MULTI_SERVICE_PAGE_LIMIT } };
  return {
    services: entries.map(({ serviceId, staffId }) => ({
      serviceId,
      includeResourceTypeIds: [STAFF_RESOURCE_TYPE_ID],
      ...(staffId ? { resourceTypes: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, resourceIds: [staffId] }] } : {}),
    })),
    location: { ...(locationId && locationType === "BUSINESS" ? { [idKey]: locationId } : {}), locationType },
    ...slotsRange({ from, days }),
    ...(timeZone ? { timeZone } : {}),
    cursorPaging: { limit: MULTI_SERVICE_PAGE_LIMIT },
  };
}

/** The next page's cursor; null at the end. */
export const nextMultiServiceCursor = (res: Raw | null | undefined): string | null => res?.cursorPagingMetadata?.cursors?.next || null;

/** One multi-service time slot → its DTO: the whole sequence's start and end, and one part per service (its own times, schedule and staff). */
export function toMultiServiceSlot(raw: Raw): MultiServiceSlot {
  const whole = toSlot(raw);
  return {
    key: whole.key,
    startLocal: whole.startLocal,
    endLocal: whole.endLocal,
    dayKey: whole.dayKey,
    label: whole.label,
    bookable: whole.bookable,
    location: whole.location,
    parts: ((raw.nestedTimeSlots ?? []) as Raw[]).map((p) => {
      const part = toSlot(p);
      return { serviceId: p.serviceId ?? "", scheduleId: p.scheduleId ?? null, startLocal: part.startLocal, endLocal: part.endLocal, staff: part.staff };
    }),
  };
}

/** Pages of slots → the bookable sequences that line up with the services (one part each, same order), ordered by start. */
export function toMultiServiceSlots(raws: Raw[], serviceIds: string[]): MultiServiceSlot[] {
  const seen = new Set<string>();
  return raws
    .map(toMultiServiceSlot)
    .filter((s) => {
      if (seen.has(s.key) || s.parts.length !== serviceIds.length || s.parts.some((p, i) => p.serviceId !== serviceIds[i] || !p.startLocal || !p.endLocal)) return false;
      seen.add(s.key);
      return true;
    })
    .sort((a, b) => a.startLocal.localeCompare(b.startLocal));
}

/** Slots of any kind grouped by day, days in order. */
export function groupByDay<T extends { dayKey: string }>(slots: T[]): { dayKey: string; slots: T[] }[] {
  const byDay = new Map<string, T[]>();
  for (const s of slots) byDay.set(s.dayKey, [...(byDay.get(s.dayKey) ?? []), s]);
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dayKey, daySlots]) => ({ dayKey, slots: daySlots }));
}

/** Part `index` of a sequence as a one-service Slot, so it books with booking-core's bookingRequest: its own times, schedule and staff, the sequence's location. */
export function partAsSlot(slot: MultiServiceSlot, index: number): Slot {
  const part = slot.parts[index];
  return {
    key: `${part.startLocal}|${part.endLocal}|${slot.location?.id ?? ""}`,
    startLocal: part.startLocal,
    endLocal: part.endLocal,
    dayKey: part.startLocal.slice(0, 10),
    label: slot.label,
    bookable: slot.bookable,
    totalCapacity: null,
    remainingCapacity: null,
    waitlistCapacity: null,
    serviceId: part.serviceId,
    scheduleId: part.scheduleId,
    eventId: null,
    eventTitle: "",
    location: slot.location,
    staff: part.staff,
  };
}

/** What each part of a multi-service booking is booked with: the staff member the visitor named (else any) and how it is paid. */
export interface MultiServicePick {
  staffId?: string | null;
  paymentOption: PaymentChoice;
}

/**
 * The rest of the Create Multi Service Booking request beside `bookings`: one sequence
 * (SEQUENTIAL_BOOKINGS), the visitor's form values as the formSubmission, the notifications Wix's own
 * flow sends, and the created bookings returned in full.
 */
export function multiServiceBookingOptions(formValues: Record<string, unknown>): Raw {
  return {
    multiServiceBookingType: "SEQUENTIAL_BOOKINGS",
    participantNotification: { notifyParticipants: true, metadata: { channels: "EMAIL,SMS" } },
    sendSmsReminder: true,
    formSubmission: formValues,
    returnFullEntity: true,
  };
}

/** The single bookings' ids out of a Create Multi Service Booking response, in the sequence's order; throws when any is missing (nothing to check out). */
export function multiServiceBookingIdsOf(res: Raw | null | undefined): string[] {
  const results = (res?.multiServiceBooking?.bookings ?? []) as Raw[];
  const ids = results.map((r) => String(r?.bookingId ?? rawId(r?.booking) ?? ""));
  if (!ids.length || ids.some((id) => !id)) throw new Error("The bookings couldn't be created — a time may have just been taken.");
  return ids;
}

/**
 * Checkout is required for the whole cart when any service carries a cancellation-fee or save-card
 * policy (a card goes on file); never when the calculated total is 0; never when EVERY line is paid in person
 * (`paymentConfig.paymentOption === "FULL_PAYMENT_OFFLINE"`); otherwise yes — booking-core's rule over
 * several lines.
 */
export function multiServiceCheckoutRequired(services: (Pick<ServiceDetail, "cancellationFeeEnabled"> & Partial<Pick<ServiceDetail, "saveCreditCardEnabled">>)[], calc: Raw | null | undefined): boolean {
  if (services.some((s) => s.cancellationFeeEnabled || s.saveCreditCardEnabled)) return true;
  if (Number(calc?.summary?.priceSummary?.total?.amount ?? 0) === 0) return false;
  const lines = (calc?.cart?.lineItems ?? []) as Raw[];
  return !(lines.length && lines.every((l) => l?.paymentConfig?.paymentOption === "FULL_PAYMENT_OFFLINE"));
}
