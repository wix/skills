// Booking rules, request builders, and DTO mapping — transport-agnostic, imported by BOTH transports:
// ./booking.ts (the SDK) and the REST twin in templates/bookings/rest/booking.ts (fetch). The
// availability request bodies, the slot identity + mapper, the calendar-events bodies (sessions,
// recurring MASTER events → offered days and course seats), the price option and its choices, the
// add-on rules, the form-field rules, the participants cap (with the seats the visitor's current cart
// already holds), the participants price preview, the createBooking body (with the chosen price choice, the
// add-ons and the payment option), the cart body, and the checkout-or-place decision live HERE, once — these
// are the payloads that are exact and easy to get subtly wrong. Raw entities may carry `_id` (SDK)
// or `id` (REST). Imports are type-only so a strip to JS emits no imports.
import type {
  AddOn,
  AddOnGroup,
  BookingFormField,
  BookingResult,
  BookingsSettings,
  CourseAvailability,
  PaymentChoice,
  PriceChoice,
  PriceOption,
  PriceRule,
  PriceRuleChoice,
  RequestedGender,
  ServiceDetail,
  ServicePricing,
  ServiceLocation,
  Session,
  Slot,
  SlotsPage,
  Weekday,
} from "./types";

export type Raw = Record<string, any>;

export const rawId = (raw: Raw | undefined | null): string => raw?._id ?? raw?.id ?? "";

// Copies of services-core's ids (same values) so this file stands alone when stripped.
/** The Wix Bookings app id — the cart line's catalogReference.appId and the events filter. */
export const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";
/** Staff-member resource type id (ANY_RESOURCE fallback + staff filtering). */
export const STAFF_RESOURCE_TYPE_ID = "1cd44cf8-756f-41c3-bd90-3e2ffcaf1155";
/** One availability page: Wix's headless package pages 1000 and follows the cursor; 100 truncates a busy week. */
export const SLOTS_PAGE_LIMIT = 1000;
/** Next-availability defaults: 3 upcoming times, clamped to 1..6, scanned to the end of the month 6 months out. */
export const NEXT_AVAILABLE_DEFAULT = 3;
export const NEXT_AVAILABLE_MAX = 6;
export const NEXT_AVAILABLE_MONTHS = 6;
/** Sessions list page size (Wix's viewer shows 7 upcoming sessions per page). */
export const SESSIONS_PAGE_SIZE = 7;

const WEEKDAYS: Weekday[] = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

const pad = (n: number) => String(n).padStart(2, "0");
/** Local wall-clock "YYYY-MM-DDThh:mm:ss" (NO Z) — the format the availability and calendar APIs require. */
export function toLocalDateString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/** Midnight at the start of the given day (local). */
export const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());

/** The visitor's IANA time zone — used only when the site shows times in the CUSTOMER's zone. */
export const defaultTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The display-zone POLICY → the `timeZone` the availability and calendar requests send: the
 * visitor's zone under CUSTOMER_TIME_ZONE; `undefined` (omit the param) under the Wix default,
 * BUSINESS_TIME_ZONE — the server then computes in the business zone and echoes it back.
 */
export function resolveDisplayTimeZone(settings: Pick<BookingsSettings, "displayTimeZone">): string | undefined {
  return settings.displayTimeZone === "CUSTOMER" ? defaultTimeZone() : undefined;
}

/** "Eastern Time (EDT)" for a zone at a date (the abbreviation is date-dependent); "" when it can't be formatted. */
export function timeZoneLabel(timeZone: string | null | undefined, referenceDate = new Date(), locale?: string): string {
  if (!timeZone) return "";
  try {
    const part = (style: "longGeneric" | "short") =>
      new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: style }).formatToParts(referenceDate).find((p) => p.type === "timeZoneName")?.value ?? "";
    const generic = part("longGeneric");
    const abbr = part("short");
    if (!generic) return abbr;
    if (!abbr || abbr === generic) return generic;
    return `${generic} (${abbr})`;
  } catch {
    return "";
  }
}

// ---- availability ----------------------------------------------------------------------------------

export interface SlotsWindow {
  from?: Date;
  days?: number;
  /** IANA zone to compute in; undefined = omit → the business zone (see resolveDisplayTimeZone). */
  timeZone?: string;
  staffId?: string;
  /** A follow-up page (from the previous response's cursor). */
  cursor?: string;
  /** What the visitor chose that changes a session's length: a DURATION price choice, add-ons with a duration. */
  choices?: SlotChoices;
  /** One business location's slots only (a service offered at several); undefined = every location. */
  locationId?: string;
}

/** List Availability Time Slots narrowed to one business location, or nothing. */
const appointmentLocationFilter = (locationId: string | undefined): Raw => (locationId ? { locations: [{ id: locationId, locationType: "BUSINESS" }] } : {});

/** List Event Time Slots' `eventFilter`: one staff member's and/or one location's sessions (Events V3 filter fields), or nothing. */
function eventFilterOf(staffId: string | undefined, locationId: string | undefined): Raw {
  const filter: Raw = {
    ...(staffId ? { "resources.id": { $hasSome: [staffId] } } : {}),
    ...(locationId ? { "location.id": locationId } : {}),
  };
  return Object.keys(filter).length ? { eventFilter: filter } : {};
}

/** The visitor's choices that change which appointment times come back: their length, and a staff gender. */
export interface SlotChoices {
  /** "Any female / any male staff member" (offered for each gender the service's staff have, see genderOptionsOf). Dropped beside a named staff member. */
  requestedGender?: RequestedGender | null;
  /** A DURATION price choice's minutes. */
  durationMinutes?: number | null;
  /** Ids of the selected add-ons that carry a duration. */
  addOnIds?: string[];
  /** The minutes those add-ons add. */
  addOnsMinutes?: number;
}

/**
 * `customerChoices` of List Availability Time Slots, or nothing. Timed add-ons alone: their ids, and
 * Wix adds their minutes to the service's own. A chosen duration alone: `durationInMinutes`. Both:
 * the ids with `durationInMinutes` as the chosen duration PLUS the add-ons' minutes; Wix checks that
 * sum against the service's durations and refuses the chosen duration on its own (400). A staff
 * gender rides as `requestedGender: { gender }` (the caller drops it beside a named staff member).
 */
export function customerChoicesOf(choices: SlotChoices | undefined): Raw {
  if (!choices) return {};
  const addOnIds = (choices.addOnIds ?? []).filter(Boolean);
  const out: Raw = {
    ...(choices.durationMinutes ? { durationInMinutes: choices.durationMinutes + (addOnIds.length ? (choices.addOnsMinutes ?? 0) : 0) } : {}),
    ...(addOnIds.length ? { addOnIds } : {}),
    ...(choices.requestedGender ? { requestedGender: { gender: choices.requestedGender } } : {}),
  };
  return Object.keys(out).length ? { customerChoices: out } : {};
}

/** A named staff member drops the gender: the request never carries both (Wix's own calendar does the same). */
const choicesFor = (choices: SlotChoices | undefined, staffId: string | undefined): SlotChoices | undefined =>
  staffId && choices?.requestedGender ? { ...choices, requestedGender: null } : choices;

/** [start of `from`'s day, start of the day `days` later) as the local strings both time-slot APIs take. */
export function slotsRange({ from = new Date(), days = 7 }: SlotsWindow): { fromLocalDate: string; toLocalDate: string } {
  const start = startOfDay(from);
  return { fromLocalDate: toLocalDateString(start), toLocalDate: toLocalDateString(addDays(start, days)) };
}

/**
 * The List Availability Time Slots body for an APPOINTMENT service: bookable slots only, the staff
 * resources included on each slot, optionally narrowed to one staff member, one 1000-slot page at a
 * time (the transport follows `cursorPagingMetadata.cursors.next`). No `timeZone` key when none is
 * resolved — the server computes in the business zone and echoes it. `choices` lengthens the slots
 * to what the visitor chose (customerChoicesOf); `locationId` keeps one business location's slots.
 */
export function appointmentSlotsRequest(serviceId: string, { timeZone, staffId, cursor, choices, locationId, ...window }: SlotsWindow): Raw {
  return {
    serviceId,
    ...slotsRange(window),
    ...(timeZone ? { timeZone } : {}),
    ...customerChoicesOf(choicesFor(choices, staffId)),
    ...appointmentLocationFilter(locationId),
    bookable: true,
    cursorPaging: cursor ? { limit: SLOTS_PAGE_LIMIT, cursor } : { limit: SLOTS_PAGE_LIMIT },
    includeResourceTypeIds: [STAFF_RESOURCE_TYPE_ID],
    ...(staffId ? { resourceTypes: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, resourceIds: [staffId] }] } : {}),
  };
}

/**
 * The List Event Time Slots body for a CLASS service: its sessions INCLUDING full ones (they render
 * disabled as "Full" instead of vanishing), optionally one staff member's and/or one location's,
 * paged like appointments (the cursor rides `pagingMetadata.cursors.next` on this API).
 */
export function classSlotsRequest(serviceId: string, { timeZone, staffId, cursor, choices: _choices, locationId, ...window }: SlotsWindow): Raw {
  return {
    serviceIds: [serviceId],
    ...slotsRange(window),
    ...(timeZone ? { timeZone } : {}),
    includeNonBookable: true,
    cursorPaging: cursor ? { limit: SLOTS_PAGE_LIMIT, cursor } : { limit: SLOTS_PAGE_LIMIT },
    ...eventFilterOf(staffId, locationId),
  };
}

/** The next page's cursor out of either time-slots response (they name the metadata differently); null at the end. */
export const nextSlotsCursor = (res: Raw | null | undefined): string | null =>
  res?.cursorPagingMetadata?.cursors?.next ?? res?.pagingMetadata?.cursors?.next ?? null;

export interface NextAvailableOptions {
  limit?: number;
  staffId?: string;
  /** Appointments: a staff gender to narrow "any staff" by (dropped beside `staffId`). */
  requestedGender?: RequestedGender | null;
  timeZone?: string;
  /** One business location's times only; undefined = every location. */
  locationId?: string;
}

/** Start of today → end of the last day of the month NEXT_AVAILABLE_MONTHS ahead (Wix's scan window). */
export function nextAvailableRange(now = new Date()): { fromLocalDate: string; toLocalDate: string } {
  const lastDay = new Date(now.getFullYear(), now.getMonth() + NEXT_AVAILABLE_MONTHS + 1, 0, 23, 59, 59);
  return { fromLocalDate: toLocalDateString(startOfDay(now)), toLocalDate: toLocalDateString(lastDay) };
}

export const clampNextAvailable = (n: number | undefined): number => Math.min(Math.max(n ?? NEXT_AVAILABLE_DEFAULT, 1), NEXT_AVAILABLE_MAX);

/** The next-availability body: the same two APIs, bookable slots only, the first `limit` of them. */
export function nextAvailableRequest(service: Pick<ServiceDetail, "id" | "type">, { limit, staffId, timeZone, locationId, requestedGender }: NextAvailableOptions = {}): Raw {
  const cursorPaging = { limit: clampNextAvailable(limit) };
  if (service.type === "CLASS") {
    return {
      serviceIds: [service.id],
      ...nextAvailableRange(),
      ...(timeZone ? { timeZone } : {}),
      includeNonBookable: false,
      cursorPaging,
      ...eventFilterOf(staffId, locationId),
    };
  }
  return {
    serviceId: service.id,
    ...nextAvailableRange(),
    ...(timeZone ? { timeZone } : {}),
    ...customerChoicesOf(choicesFor({ requestedGender }, staffId)),
    ...appointmentLocationFilter(locationId),
    bookable: true,
    cursorPaging,
    includeResourceTypeIds: [STAFF_RESOURCE_TYPE_ID],
    ...(staffId ? { resourceTypes: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, resourceIds: [staffId] }] } : {}),
  };
}

/**
 * Next-availability is shown only where a plain time is the whole choice: not VARIED pricing, add-ons,
 * or a course. A service with several session lengths (a "dynamic duration") is priced by a DURATION
 * option, so VARIED covers it.
 */
export const showsNextAvailability = (service: Pick<ServiceDetail, "type" | "rateType" | "hasAddOns">): boolean =>
  service.type !== "COURSE" && service.rateType !== "VARIED" && !service.hasAddOns;

/** A listing card asks for its next time only where the service page would show one, and only for a service bookable online. */
export const showsNextAvailabilityOnCard = (service: Pick<ServiceDetail, "type" | "rateType" | "hasAddOns"> & Partial<Pick<ServiceDetail, "onlineBookingEnabled">>): boolean =>
  showsNextAvailability(service) && service.onlineBookingEnabled !== false;

/**
 * `fn` over `items` with at most `limit` calls in flight, results in the items' order; a call that
 * throws gives `fallback` for its item. The listing's next-availability (one call per service) runs
 * through it so a page of 20 services doesn't fire 20 requests at once.
 */
export async function runBounded<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>, fallback: R): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i]);
      } catch {
        out[i] = fallback;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

// ---- staff gender ------------------------------------------------------------------------------------

/**
 * Get Time Slots Configuration By App Id, the one read a visitor may make of it (the query is the
 * owner's). The path the @wix/bookings SDK resolves for
 * `timeSlotsConfiguration.getTimeSlotsConfigurationByAppId(appId)`.
 */
export const TIME_SLOTS_CONFIGURATION_PATH = `/_api/time-slots-config/v1/time-slots-configurations/app/${BOOKINGS_APP_ID}`;

/**
 * The owner's time-slots configuration says "any female / any male staff member" is offered:
 * `staffSelection.allowGenderSelection` is on and the customer may choose staff (`strategy` isn't
 * CUSTOMER_CANNOT_CHOOSE). Off when unread. Information only: the flow offers a gender whenever the
 * service's staff have it (genderOptionsOf), and Wix takes it with the setting off.
 */
export function genderSelectionAllowed(res: Raw | null | undefined): boolean {
  const selection: Raw = (res?.timeSlotsConfiguration ?? res)?.staffSelection ?? {};
  return selection.allowGenderSelection === true && selection.strategy !== "CUSTOMER_CANNOT_CHOOSE";
}

/** The application error code on an SDK or REST error, or "". */
const errorCode = (e: unknown): string => {
  const err = (e ?? {}) as Raw;
  return err.details?.applicationError?.code ?? err.data?.details?.applicationError?.code ?? err.applicationError?.code ?? err.code ?? "";
};

/** Wix refused a staff gender on an availability request: the site doesn't make staff genders public. */
export const isRequestedGenderRejected = (e: unknown): boolean => errorCode(e) === "REQUESTED_GENDER_NOT_ALLOWED";

/** An availability body carries a staff gender. */
export const hasRequestedGender = (body: Raw): boolean => !!body?.customerChoices?.requestedGender;

/** The same availability body without the staff gender (the retry after REQUESTED_GENDER_NOT_ALLOWED). */
export function withoutRequestedGender(body: Raw): Raw {
  if (!hasRequestedGender(body)) return body;
  const { requestedGender: _gender, ...rest } = body.customerChoices as Raw;
  const { customerChoices: _choices, ...without } = body;
  return Object.keys(rest).length ? { ...without, customerChoices: rest } : without;
}

/** A staff member's gender as far as "any female / any male staff" goes. */
export type StaffGender = "FEMALE" | "MALE";

/** The staff gender each "any … staff" choice names. */
export const GENDER_OF: Record<RequestedGender, StaffGender> = { ANY_FEMALE: "FEMALE", ANY_MALE: "MALE" };

/**
 * The Query Staff Members body: the business's service providers, one page of 100 (the most it
 * returns; a business with more lists the first 100 by id).
 *   POST /bookings/v1/staff-members/query  → { staffMembers: [{ id, resourceId, name, gender? }] }
 */
export const STAFF_MEMBERS_QUERY: Raw = { query: { cursorPaging: { limit: 100 } } };

/**
 * Query Staff Members → each staff member's gender, keyed by both its resource id (what a service's
 * `staff` and a slot's staff carry) and its staff member id. Only FEMALE and MALE are kept (the two
 * "any" choices); a member whose gender the business keeps private comes back without one.
 */
export function toStaffGenders(res: Raw | null | undefined): Record<string, StaffGender> {
  const out: Record<string, StaffGender> = {};
  for (const m of (res?.staffMembers ?? res?.items ?? []) as Raw[]) {
    const gender = m?.gender;
    if (gender !== "FEMALE" && gender !== "MALE") continue;
    for (const id of [m.resourceId, rawId(m)]) if (id) out[String(id)] = gender;
  }
  return out;
}

/** The "any … staff" choices the staff can serve: each gender at least one of `staffIds` has, in Wix's order (female, male). */
export function genderOptionsOf(staffIds: string[], genders: Record<string, StaffGender>): RequestedGender[] {
  const have = new Set(staffIds.map((id) => genders[id]).filter(Boolean));
  return (["ANY_FEMALE", "ANY_MALE"] as RequestedGender[]).filter((g) => have.has(GENDER_OF[g]));
}

/**
 * The staff member of the requested gender to book a slot with: the first of the slot's staff who has
 * it; null when none does. The narrowing after Wix refused `requestedGender`: the booking then names
 * this staff member and sends no gender.
 */
export function staffOfGender(slot: Pick<Slot, "staff">, gender: RequestedGender, genders: Record<string, StaffGender>): string | null {
  return slot.staff.find((m) => genders[m.id] === GENDER_OF[gender])?.id ?? null;
}

/** The slots a staff member of the requested gender can take (staffOfGender finds one). */
export const slotsWithGender = (slots: Slot[], gender: RequestedGender, genders: Record<string, StaffGender>): Slot[] =>
  slots.filter((slot) => staffOfGender(slot, gender, genders) !== null);

// ---- deep links ----------------------------------------------------------------------------------------

/** `?date=` → "YYYY-MM-DD" when it is a real calendar day, else null. */
export function parseDayParam(value: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? value! : null;
}

/** `?time=` → "hh:mm" (24-hour, the shown zone's wall clock), else null. */
export function parseTimeParam(value: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value ?? "");
  return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/** A slot's start as `?time=` writes it ("hh:mm"). */
export const slotTime = (slot: Pick<Slot, "startLocal">): string => slot.startLocal.slice(11, 16);

/** The bookable slot a link's day and time name, or null (another zone, taken, gone). */
export function slotAt(slots: Slot[], dayKey: string, time: string): Slot | null {
  return slots.find((s) => s.bookable && s.dayKey === dayKey && slotTime(s) === time) ?? null;
}

/**
 * A service page link that opens on this slot: `date` and `time`, plus `location` when the slot is at
 * a business location (the page then shows that location's times) unless the link already names one.
 * Keeps the link's own query.
 */
export function withSlotParams(href: string, slot: Pick<Slot, "dayKey" | "startLocal" | "location">): string {
  const params = [`date=${slot.dayKey}`, `time=${encodeURIComponent(slotTime(slot))}`];
  if (slot.location?.type === "BUSINESS" && slot.location.id && !/[?&]location=/.test(href)) params.push(`location=${encodeURIComponent(slot.location.id)}`);
  return `${href}${href.includes("?") ? "&" : "?"}${params.join("&")}`;
}

/**
 * A slot's identity: start|end|location. The same time at two locations is two slots; two staff at one time is one.
 * A location without an id (the customer's place) is told apart by its type.
 */
export const slotKey = (raw: Raw): string =>
  `${raw.localStartDate ?? ""}|${raw.localEndDate ?? ""}|${rawId(raw.location) || raw.location?.locationType || ""}`;

/** Multi-staff appointments return one slot per staff member for the same time — merged into one, staff concatenated. */
export function dedupeSlots(raws: Raw[]): Raw[] {
  const byKey = new Map<string, Raw>();
  for (const raw of raws) {
    const key = slotKey(raw);
    const seen = byKey.get(key);
    if (!seen) byKey.set(key, raw);
    else if (raw.availableResources?.length) byKey.set(key, { ...seen, availableResources: [...(seen.availableResources ?? []), ...raw.availableResources] });
  }
  return [...byKey.values()];
}

const timeLabel = (local: string, locale?: string): string => {
  try {
    return new Date(local).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  } catch {
    return local.slice(11, 16);
  }
};

// A slot at the customer's place carries only its type: kept, so it books as CUSTOM, not the business.
const toSlotLocation = (raw: Raw | undefined): ServiceLocation | null => {
  if (!raw || (!rawId(raw) && !raw.name && !raw.locationType)) return null;
  const type = (["BUSINESS", "CUSTOM", "CUSTOMER"].includes(raw.locationType) ? raw.locationType : "BUSINESS") as ServiceLocation["type"];
  return { id: rawId(raw) || null, name: raw.name ?? "", type };
};

export function toSlot(raw: Raw): Slot {
  const start: string = raw.localStartDate ?? "";
  const staff = ((raw.availableResources ?? []) as Raw[])
    .flatMap((ar) => (ar.resources ?? []) as Raw[])
    .map((r) => ({ id: rawId(r), name: r.name ?? "" }))
    .filter((r) => r.id);
  return {
    key: slotKey(raw),
    startLocal: start,
    endLocal: raw.localEndDate ?? "",
    dayKey: start.slice(0, 10),
    label: timeLabel(start),
    bookable: raw.bookable !== false,
    totalCapacity: raw.totalCapacity ?? null,
    remainingCapacity: raw.remainingCapacity ?? null,
    waitlistCapacity: raw.eventInfo?.waitingList?.remainingCapacity ?? null,
    serviceId: raw.serviceId ?? null,
    scheduleId: raw.scheduleId ?? null,
    eventId: raw.eventInfo?.eventId ?? null,
    eventTitle: raw.eventInfo?.eventTitle ?? "",
    location: toSlotLocation(raw.location),
    staff,
  };
}

/** Raw slots from one or more pages → a deduped, ordered SlotsPage with the response's zone. */
export function toSlotsPage(raws: Raw[], timeZone: string | null | undefined): SlotsPage {
  const slots = dedupeSlots(raws).map(toSlot).sort((a, b) => a.startLocal.localeCompare(b.startLocal));
  return { slots, timeZone: timeZone ?? null };
}

export interface BookingDay {
  dayKey: string;
  dayLabel: string;
  slots: Slot[];
}

export const dayLabel = (dayKey: string, locale?: string): string => {
  try {
    return new Date(`${dayKey}T12:00:00`).toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
  } catch {
    return dayKey;
  }
};

/** Slots grouped by day, days in order — what a slot picker renders. */
export function groupSlotsByDay(slots: Slot[]): BookingDay[] {
  const byDay = new Map<string, Slot[]>();
  for (const s of slots) byDay.set(s.dayKey, [...(byDay.get(s.dayKey) ?? []), s]);
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dayKey, daySlots]) => ({ dayKey, dayLabel: dayLabel(dayKey), slots: daySlots }));
}

/**
 * How many participants one booking may hold: the participants policy's cap, else the service's
 * capacity; never more than the seats left on the chosen slot (a course: its seats left) less the
 * seats this visitor's cart already holds in the same session (`heldInCart`, see
 * `spotsHeldInCart`); never below 1. A one-to-one appointment takes 1. A group appointment
 * (`groupAppointment`) takes up to its largest group (`groupSize`) within the same caps. A
 * participants control is shown only when this is above 1.
 */
export function maxParticipants(
  service: Pick<ServiceDetail, "maxParticipantsPerBooking" | "defaultCapacity" | "type"> & Partial<Pick<ServiceDetail, "groupAppointment" | "groupSize">>,
  slot: (Pick<Slot, "remainingCapacity"> & Partial<Pick<Slot, "totalCapacity">>) | null,
  heldInCart = 0,
): number {
  if (service.type === "APPOINTMENT" && !service.groupAppointment) return 1;
  const group = service.type === "APPOINTMENT" ? (service.groupSize ?? service.defaultCapacity ?? 1) : Infinity;
  const policy = service.maxParticipantsPerBooking ?? (service.type === "APPOINTMENT" ? group : service.defaultCapacity) ?? 1;
  // Time Slots documents a group appointment's slot capacity as its largest group, but live sites answer
  // an open time with the one-to-one values (1 of 1). An open slot of a group appointment takes the whole group.
  const openGroupSlot = service.type === "APPOINTMENT" && !!service.groupAppointment && slot?.totalCapacity === 1 && (slot.remainingCapacity ?? 0) >= 1;
  const seats = slot?.remainingCapacity == null || openGroupSlot ? Infinity : slot.remainingCapacity - Math.max(0, heldInCart);
  const cap = Math.min(policy, group, seats);
  return Math.max(1, Number.isFinite(cap) ? Math.floor(cap) : 1);
}

/**
 * What `price` is charged for: "person" — each participant pays it (a class, a course, a
 * one-to-one appointment, and a group appointment priced by a CUSTOM choice, which Wix still prices
 * per participant); "booking" — it is the whole booking's: a group appointment's one price for the
 * session, or a total Wix previewed for the picked count (`previewed`). A service priced by group
 * size before Wix previewed the count (`byGroupSize`) shows a range's price, and Wix prices a range
 * per participant (its preview answers `pricePerParticipant`): "person", a group appointment too.
 */
export function priceCoversOf(
  service: Pick<ServiceDetail, "type"> & Partial<Pick<ServiceDetail, "groupAppointment">>,
  { optionType, previewed = false, byGroupSize = false }: { optionType?: PriceOption["type"] | null; previewed?: boolean; byGroupSize?: boolean } = {},
): "person" | "booking" {
  if (previewed) return "booking";
  if (byGroupSize) return "person";
  return service.type === "APPOINTMENT" && service.groupAppointment && optionType !== "CUSTOM" ? "booking" : "person";
}

// ---- the visitor's current cart: seats already held ------------------------------------------------

/**
 * The booking ids of a Get Current Cart response's Bookings lines (`source.catalogReference`, the
 * Bookings app id; the line's catalog item id IS the booking id), in cart order. Lines of other apps
 * are left out. [] for no cart.
 */
export function cartBookingIdsOf(res: Raw | null | undefined): string[] {
  const cart: Raw = res?.cart ?? res ?? {};
  return ((cart.lineItems ?? []) as Raw[]).flatMap((line) => {
    const ref: Raw | undefined = line?.source?.catalogReference ?? line?.catalogReference;
    return ref?.appId === BOOKINGS_APP_ID && ref.catalogItemId ? [String(ref.catalogItemId)] : [];
  });
}

/** One page of Query Extended Bookings (its limit is 100). */
export const CART_BOOKINGS_PAGE = 100;

/** The cart's booking ids in pages of CART_BOOKINGS_PAGE, one query each, so a cart of any size is read whole. */
export function cartBookingPages(ids: string[]): string[][] {
  const pages: string[][] = [];
  for (let i = 0; i < ids.length; i += CART_BOOKINGS_PAGE) pages.push(ids.slice(i, i + CART_BOOKINGS_PAGE));
  return pages;
}

/** The Query Extended Bookings body for the cart's bookings by id (the reader's `id` filter takes `$in`). */
export const cartBookingsQuery = (ids: string[]): Raw => ({ query: { filter: { id: { $in: ids } }, cursorPaging: { limit: Math.min(Math.max(ids.length, 1), CART_BOOKINGS_PAGE) } } });

/** A booking the visitor's cart holds, as far as the seats it takes go. */
export interface CartBooking {
  bookingId: string;
  serviceId: string | null;
  /** A class session's event; null for appointments and courses. */
  eventId: string | null;
  /** A course books its schedule; null otherwise. */
  scheduleId: string | null;
  /** The booked slot's start and end as instants (ms); null for a course or when unreadable. */
  start: number | null;
  end: number | null;
  /** The named staff member's resource id; null for "any staff". */
  staffId: string | null;
  /** The seats it holds: `totalParticipants`, else the sum over its choices; at least 1. */
  participants: number;
}

/**
 * A local wall-clock "YYYY-MM-DDThh:mm:ss" in an IANA zone → the instant (ms); a value with its own
 * offset or Z is read as it is. null when either can't be read.
 */
export function instantOf(value: string | null | undefined, timeZone?: string | null): number | null {
  if (!value) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(value.slice(10))) {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  const asUtc = Date.parse(`${value.length === 16 ? `${value}:00` : value}Z`);
  if (Number.isNaN(asUtc)) return null;
  if (!timeZone) return null;
  // The zone's offset at an instant, from its wall clock there; applied twice so a DST edge settles.
  const offset = (t: number): number => {
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t)).map((p) => [p.type, p.value]));
      return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - t;
    } catch {
      return NaN;
    }
  };
  const first = asUtc - offset(asUtc);
  const t = asUtc - offset(first);
  return Number.isNaN(t) ? null : t;
}

/** The Query Extended Bookings response → the cart's bookings, in the order of `ids` (a booking the reader didn't return is left out). */
export function toCartBookings(res: Raw | null | undefined, ids: string[]): CartBooking[] {
  const byId = new Map<string, Raw>();
  for (const e of (res?.extendedBookings ?? []) as Raw[]) {
    const booking: Raw | undefined = e?.booking ?? e;
    if (rawId(booking)) byId.set(rawId(booking), booking!);
  }
  return ids.flatMap((id): CartBooking[] => {
    const booking = byId.get(id);
    if (!booking) return [];
    const slot: Raw | undefined = booking.bookedEntity?.slot;
    const schedule: Raw | undefined = booking.bookedEntity?.schedule;
    const byChoice = ((booking.participantsChoices?.serviceChoices ?? []) as Raw[]).reduce((sum, c) => sum + (Number(c.numberOfParticipants) || 1), 0);
    return [{
      bookingId: id,
      serviceId: slot?.serviceId ?? schedule?.serviceId ?? null,
      eventId: slot?.eventId ?? null,
      scheduleId: slot ? null : (schedule?.scheduleId ?? null),
      start: slot ? instantOf(slot.startDate, slot.timezone) : null,
      end: slot ? instantOf(slot.endDate, slot.timezone) : null,
      staffId: rawId(slot?.resource) || null,
      participants: Number(booking.totalParticipants) || byChoice || 1,
    }];
  });
}

/**
 * The seats the visitor's cart already holds in the session they are about to book: a course by its
 * schedule; a class session by its event; an appointment by the same service at the same start and
 * end — with the same staff member when the visitor named one, any staff member otherwise (the cart
 * can't say which "any staff" booking takes whose seat, so every one at that time counts). 0 without
 * a slot (a class or appointment) or a cart.
 */
export function spotsHeldInCart(
  service: Pick<ServiceDetail, "id" | "type" | "scheduleId">,
  slot: Pick<Slot, "eventId" | "startLocal" | "endLocal"> | null,
  items: CartBooking[],
  { staffId, timeZone }: { staffId?: string | null; timeZone?: string | null } = {},
): number {
  const same = (item: CartBooking): boolean => {
    if (service.type === "COURSE") return !!service.scheduleId && item.scheduleId === service.scheduleId;
    if (!slot) return false;
    if (service.type === "CLASS") return !!slot.eventId && item.eventId === slot.eventId;
    if (item.serviceId !== service.id || (staffId && item.staffId !== staffId)) return false;
    const start = instantOf(slot.startLocal, timeZone);
    const end = instantOf(slot.endLocal, timeZone);
    return start !== null && end !== null && item.start === start && item.end === end;
  };
  return items.reduce((sum, item) => (same(item) ? sum + item.participants : sum), 0);
}

// ---- a price by number of participants: Wix's preview ------------------------------------------------

/** What one Preview Price call prices: the service, a staff member, the count, and (a slot-timed price) the slot. */
export interface ParticipantsPreviewInput {
  serviceId: string;
  /** Required by Preview Price for appointments and classes: the named staff member, else one the slot lists; null for a course. */
  resourceId: string | null;
  participants: number;
  /** The slot's local times and their zone, sent only when the service is also priced by date and time (PriceRule.withDateTime). */
  slot: { localStartDate: string; localEndDate: string; timeZone: string } | null;
}

/**
 * The Preview Price input for the picked count and slot, or null when there is nothing to price yet
 * (no slot for a class or an appointment). The resource is the named staff member, else the first
 * staff member the slot lists (a participants price doesn't depend on who; Wix needs one).
 */
export function participantsPreviewInput(
  service: Pick<ServiceDetail, "id" | "type">,
  slot: Pick<Slot, "startLocal" | "endLocal" | "staff"> | null,
  { staffId, participants, timeZone, withDateTime = false }: { staffId?: string | null; participants: number; timeZone?: string | null; withDateTime?: boolean },
): ParticipantsPreviewInput | null {
  if (service.type !== "COURSE" && !slot) return null;
  const resourceId = service.type === "COURSE" ? null : (staffId ?? slot?.staff[0]?.id ?? null);
  const timed = withDateTime && slot && timeZone ? { localStartDate: slot.startLocal, localEndDate: slot.endLocal, timeZone } : null;
  return { serviceId: service.id, resourceId, participants: Math.max(1, Math.floor(participants) || 1), slot: timed };
}

/** The cache key of a preview: service, staff member, slot and count. */
export const previewKey = (input: ParticipantsPreviewInput): string =>
  JSON.stringify([input.serviceId, input.resourceId, input.slot?.localStartDate ?? null, input.slot?.localEndDate ?? null, input.slot?.timeZone ?? null, input.participants]);

/**
 * The Preview Price body: one line item with the count as its one `serviceChoices` entry (no choice:
 * Wix picks the range the count falls in), the resource, and the slot's local times with their zone
 * when the price also depends on when (the three go together).
 */
export function previewPriceRequest(input: ParticipantsPreviewInput): Raw {
  return {
    bookingLineItems: [{
      serviceId: input.serviceId,
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
      ...(input.slot ? { localStartDate: input.slot.localStartDate, localEndDate: input.slot.localEndDate, timeZone: input.slot.timeZone } : {}),
      serviceChoices: [{ numberOfParticipants: input.participants }],
    }],
  };
}

/** What Wix previewed for a count: the choices to book (the range it chose) and the total. */
export interface ParticipantsPreview {
  /**
   * The booking's `participantsChoices.serviceChoices` as Wix resolved them: the count with the
   * participant range (or date-and-time rule) it matched, by `optionId` and `choiceId`. null when
   * the count matched no range: the plain count books.
   */
  serviceChoices: { numberOfParticipants: number; choices: { optionId?: string; choiceId?: string }[] }[] | null;
  /** The total for the count (`priceInfo.calculatedPrice`): 0 when a matched range makes it free; null when Wix sent none, or 0 without a matched range. */
  total: number | null;
  /** The price per participant when one range prices them all; null otherwise. */
  perParticipant: number | null;
}

/** The Preview Price response → the choices to book and the total. Only rule-matched choices (a participant range or a date-and-time rule) are kept. */
export function toParticipantsPreview(res: Raw | null | undefined): ParticipantsPreview {
  const info: Raw = res?.priceInfo ?? {};
  const line: Raw | undefined = (info.bookingLineItems ?? [])[0];
  const ruled = ((line?.serviceChoices ?? []) as Raw[]).filter((c) => {
    const choice: Raw | undefined = (c.choices ?? [])[0];
    return !!choice?.participantRange || !!choice?.dateTime;
  });
  const serviceChoices = ruled.map((c) => {
    const choice: Raw = (c.choices ?? [])[0];
    return {
      numberOfParticipants: Number(c.numberOfParticipants) || 1,
      choices: [{ ...(choice.optionId ? { optionId: String(choice.optionId) } : {}), ...(choice.choiceId ? { choiceId: String(choice.choiceId) } : {}) }],
    };
  });
  const total = line ? Number(info.calculatedPrice) : NaN;
  const per = ruled.length === 1 ? Number(ruled[0].pricePerParticipant) : NaN;
  return {
    serviceChoices: serviceChoices.length ? serviceChoices : null,
    // A matched range priced at 0 is a free booking, not a missing price.
    total: Number.isFinite(total) && (total > 0 || (total === 0 && serviceChoices.length > 0)) ? total : null,
    perParticipant: Number.isFinite(per) && per > 0 ? per : null,
  };
}

/** A previewed total, formatted in the service's currency (the response carries none), a free one included ("$0"); "" without a total or a currency. */
export const previewedPrice = (preview: Pick<ParticipantsPreview, "total"> | null | undefined, currency: string | null | undefined): string =>
  preview?.total != null ? money({ value: String(preview.total), currency }, true) : "";

// ---- calendar events: sessions, offered days, course seats ---------------------------------------------

/** The options of a sessions read: page size and cursor, zone, one business location, and the first day. */
export interface SessionsOptions {
  limit?: number;
  cursor?: string;
  timeZone?: string;
  locationId?: string;
  /** The first day to list ("YYYY-MM-DD", a link's `?date=`); today when absent, malformed or past. */
  fromDate?: string;
}

/**
 * The Query Events body for a schedule's upcoming sessions (INSTANCE events from the start of today,
 * or of `fromDate` when that is later, open-ended, oldest first), cursor-paged, optionally one
 * business location's (`location.id`). Later pages send the cursor. No `timeZone` key when none is
 * resolved — the server uses the business zone and echoes it on each event.
 */
export function sessionsRequest(scheduleId: string, { limit = SESSIONS_PAGE_SIZE, cursor, timeZone, locationId, fromDate }: SessionsOptions = {}): Raw {
  const today = toLocalDateString(startOfDay(new Date())).slice(0, 10);
  const from = fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate) && fromDate > today ? fromDate : today;
  return {
    query: { filter: { scheduleId, ...(locationId ? { "location.id": locationId } : {}) }, cursorPaging: cursor ? { limit, cursor } : { limit } },
    fromLocalDate: `${from}T00:00:00`,
    ...(timeZone ? { timeZone } : {}),
  };
}

/**
 * The Query Events body for the recurring (MASTER) events of several schedules at once — one batched
 * call per listing page; a MASTER event carries the weekly `recurrenceRule.days` and, for a course,
 * the whole course's `totalCapacity` / `remainingCapacity`.
 */
export function masterEventsRequest(scheduleIds: string[], timeZone?: string): Raw {
  return {
    query: { filter: { appId: BOOKINGS_APP_ID, scheduleId: { $in: scheduleIds } }, cursorPaging: { limit: 500 } },
    recurrenceType: ["MASTER"],
    fromLocalDate: toLocalDateString(startOfDay(new Date())),
    ...(timeZone ? { timeZone } : {}),
  };
}

export const nextEventsCursor = (res: Raw | null | undefined): string | null => res?.pagingMetadata?.cursors?.next ?? null;

const diffMinutes = (start: string, end: string): number => {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.round((b - a) / 60_000);
};

/** A calendar event → a Session; staff are its resources of the staff type. */
export function toSession(raw: Raw): Session {
  const start: string = raw.start?.localDate ?? "";
  const end: string = raw.end?.localDate ?? "";
  const remaining: number | null = raw.remainingCapacity ?? null;
  return {
    id: rawId(raw),
    title: raw.title ?? raw.scheduleName ?? "",
    startLocal: start,
    endLocal: end,
    dayKey: start.slice(0, 10),
    dayLabel: dayLabel(start.slice(0, 10)),
    label: timeLabel(start),
    durationMinutes: diffMinutes(start, end),
    staff: ((raw.resources ?? []) as Raw[])
      .filter((r) => r.type === STAFF_RESOURCE_TYPE_ID && rawId(r))
      .map((r) => ({ id: rawId(r), name: r.name ?? "" })),
    totalCapacity: raw.totalCapacity ?? null,
    spotsLeft: remaining,
    isFullyBooked: remaining != null && remaining <= 0,
    isCancelled: raw.status === "CANCELLED",
  };
}

/** MASTER events → the weekdays each schedule meets on, in week order, without duplicates. */
export function offeredDaysByScheduleId(events: Raw[]): Record<string, Weekday[]> {
  const out: Record<string, Set<Weekday>> = {};
  for (const e of events) {
    if (!e.scheduleId) continue;
    const set = (out[e.scheduleId] ??= new Set());
    for (const d of (e.recurrenceRule?.days ?? []) as string[]) if (WEEKDAYS.includes(d as Weekday)) set.add(d as Weekday);
  }
  return Object.fromEntries(Object.entries(out).map(([id, set]) => [id, WEEKDAYS.filter((d) => set.has(d))]));
}

/** Course seats from its first MASTER event; null once the course ended or when it has no recurring session yet. */
export function courseAvailabilityOf(events: Raw[], ended: boolean): CourseAvailability | null {
  const first = events[0];
  if (ended || !first) return null;
  const spotsLeft: number | null = first.remainingCapacity ?? null;
  return { totalCapacity: first.totalCapacity ?? null, spotsLeft, full: spotsLeft != null && spotsLeft <= 0 };
}

// ---- the price option (service options and variants) ---------------------------------------------------

/** The Query Service Options And Variants body for one service. */
export const priceOptionRequest = (serviceId: string): Raw => ({ query: { filter: { serviceId: { $in: [serviceId] } } } });

const minutesLabel = (minutes: number): string => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} hr` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
};

/**
 * The response's first `serviceOptionsAndVariants` → the option the visitor picks from, or null.
 * A service has one option; each variant holds one choice of it and that choice's price. A choice
 * is keyed like Wix's own page: the staff member's resource id, else the choice id, else (an older
 * CUSTOM choice without an id) its text, which the booking then sends as `custom`. CUSTOM choices
 * are labelled by the owner's text, STAFF_MEMBER choices by the staff member's name ("Staff member"
 * when the service doesn't list them; a choice without a staff member is dropped), DURATION choices by the duration's name or its minutes. An
 * option whose choices are all unusable comes back with no choices, so the service stays
 * unbookable instead of booking at the default price. Options Wix prices by rule (DATE_TIME,
 * NUMBER_OF_PARTICIPANTS, LOCATION) give the visitor nothing to pick: null, and the cart prices the booking.
 */
export function toPriceOption(res: Raw | null | undefined, service: Pick<ServiceDetail, "staff">): PriceOption | null {
  const entity: Raw | undefined = (res?.serviceOptionsAndVariantsList ?? [])[0];
  const option: Raw | undefined = (entity?.options?.values ?? [])[0];
  const type = option?.type;
  if (!option || (type !== "CUSTOM" && type !== "STAFF_MEMBER" && type !== "DURATION")) return null;
  const choices = ((entity?.variants?.values ?? []) as Raw[])
    .map((variant): PriceChoice | null => {
      const choice: Raw | undefined = (variant.choices ?? [])[0];
      const staffId: string | null = choice?.staffMemberId ?? null;
      const custom: string | null = choice?.custom ?? null;
      const id = staffId ?? (rawId(choice) || custom);
      if (!choice || !id || (type === "STAFF_MEMBER" && !staffId)) return null;
      const durationMinutes: number | null = choice.duration?.minutes ?? null;
      const label =
        type === "CUSTOM"
          ? (custom ?? "")
          : type === "STAFF_MEMBER"
            ? service.staff.find((s) => s.id === staffId)?.name || "Staff member"
            : choice.duration?.name || (durationMinutes ? minutesLabel(durationMinutes) : "");
      if (!label) return null;
      return {
        id,
        custom: type === "CUSTOM" && !rawId(choice) ? custom : null,
        label,
        price: money(variant.price, true),
        priceAmount: Number(variant.price?.value ?? 0) || 0,
        currency: variant.price?.currency ?? "",
        staffId,
        durationMinutes,
      };
    })
    .filter((c): c is PriceChoice => c !== null);
  // CUSTOM choices keep the owner's order (`customData.choices`); the others arrive in a usable one.
  const order: string[] = option.customData?.choices ?? [];
  if (type === "CUSTOM" && order.length) choices.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  return { id: rawId(option), name: option.customData?.name || option.durationData?.name || "", type, choices };
}

/**
 * The response's option when Wix prices it by rule — LOCATION (one price per business location),
 * DATE_TIME (one price per days-and-hours, months or date-range rule) or NUMBER_OF_PARTICIPANTS (one
 * price per range of group sizes) — or null for every other option and for no option. A service with
 * a NUMBER_OF_PARTICIPANTS option among its options is priced by it (`withDateTime` says a DATE_TIME
 * option prices it too); otherwise the first option decides. Each variant with a numeric price is
 * one price (one without is skipped, as Wix's own rule resolver does); a LOCATION choice is named by
 * the service's location (`locationNames`, the service's `locations`), a DATE_TIME choice by the
 * rule's name, else by the rule itself (`dateTimeRuleLabel`), a range by its name, else its bounds.
 * A NUMBER_OF_PARTICIPANTS price for the visitor's count comes from Wix's preview, not from these.
 */
export function toPriceRule(res: Raw | null | undefined, locationNames: Pick<ServiceLocation, "id" | "name">[] = []): PriceRule | null {
  const entity: Raw | undefined = (res?.serviceOptionsAndVariantsList ?? [])[0];
  const types = ((entity?.options?.values ?? []) as Raw[]).map((o) => o?.type);
  const type = types.includes("NUMBER_OF_PARTICIPANTS") ? "NUMBER_OF_PARTICIPANTS" : types[0];
  if (type !== "LOCATION" && type !== "DATE_TIME" && type !== "NUMBER_OF_PARTICIPANTS") return null;
  const choices = ((entity?.variants?.values ?? []) as Raw[]).flatMap((variant): PriceRuleChoice[] => {
    // A variant names one choice per option; take the one of the rule's kind.
    const all = (variant.choices ?? []) as Raw[];
    const choice: Raw | undefined = type === "NUMBER_OF_PARTICIPANTS" ? all.find((c) => c?.participantRange) : all[0];
    const locationId: string | null = choice?.businessLocationId ?? null;
    const value = variant.price?.value;
    if (value == null || value === "" || !Number.isFinite(Number(value))) return [];
    if (!choice || (type === "LOCATION" && !locationId) || (type === "DATE_TIME" && !choice.dateTime)) return [];
    const range = type === "NUMBER_OF_PARTICIPANTS" ? participantRangeOf(choice.participantRange) : null;
    return [{
      id: rawId(choice) || locationId || "",
      label: type === "LOCATION"
        ? (locationNames.find((l) => l.id === locationId)?.name ?? "")
        : type === "DATE_TIME" ? choice.dateTime.name || dateTimeRuleLabel(choice.dateTime) : choice.participantRange?.name || participantRangeLabel(range),
      price: money(variant.price, true),
      priceAmount: Number(value),
      currency: variant.price?.currency ?? "",
      locationId: type === "LOCATION" ? locationId : null,
      dateTime: type === "DATE_TIME" ? choice.dateTime : null,
      participants: range,
    }];
  });
  if (type === "NUMBER_OF_PARTICIPANTS") choices.sort((a, b) => (a.participants?.min ?? 1) - (b.participants?.min ?? 1));
  return { type, choices, ...(type === "NUMBER_OF_PARTICIPANTS" ? { withDateTime: types.includes("DATE_TIME") } : {}) };
}

/** A `participantRange` → inclusive bounds: an unset minimum is 1; an unset maximum, or Wix's highest count (999), is open. */
const participantRangeOf = (range: Raw | null | undefined): { min: number; max: number | null } => {
  const min = Math.floor(Number(range?.minParticipants));
  const max = Math.floor(Number(range?.maxParticipants));
  return { min: Number.isFinite(min) && min >= 1 ? min : 1, max: Number.isFinite(max) && max >= 1 && max < 999 ? max : null };
};

/** An unnamed range in a few words: "1 person", "1–3 people", "4+ people". */
export function participantRangeLabel(range: { min: number; max: number | null } | null): string {
  if (!range) return "";
  if (range.max === null) return `${range.min}+ people`;
  if (range.max === range.min) return `${range.min} ${range.min === 1 ? "person" : "people"}`;
  return `${range.min}–${range.max} people`;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthDay = (value: string | null | undefined): string => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(value ?? "");
  return m ? `${MONTH_NAMES[+m[1] - 1] ?? ""} ${+m[2]}` : "";
};

/**
 * An unnamed DATE_TIME rule in a few words: its days, a run of them as a range, with the time window
 * when it has one ("Sat–Sun", "Mon, Wed", "Fri 18:00–22:00"); its months ("Jun, Jul"); its dates ("Dec 20–Jan 5").
 */
export function dateTimeRuleLabel(rule: Raw | null | undefined): string {
  const hours = rule?.hoursAndDaysRule;
  if (hours) {
    const days = [...new Set(((hours.days ?? []) as string[]).map((d) => (WEEKDAYS as string[]).indexOf(d)).filter((i) => i >= 0))].sort((a, b) => a - b);
    const runs: number[][] = [];
    for (const d of days) {
      const run = runs[runs.length - 1];
      if (run && d === run[run.length - 1] + 1) run.push(d);
      else runs.push([d]);
    }
    const dayText = runs.map((run) => (run.length > 1 ? `${DAY_NAMES[run[0]]}–${DAY_NAMES[run[run.length - 1]]}` : DAY_NAMES[run[0]])).join(", ");
    const window = hours.startTime && hours.endTime ? `${String(hours.startTime).slice(0, 5)}–${String(hours.endTime).slice(0, 5)}` : "";
    return [dayText, window].filter(Boolean).join(" ");
  }
  if (rule?.monthsRule) return ((rule.monthsRule.months ?? []) as number[]).map((m) => MONTH_NAMES[m - 1]).filter(Boolean).join(", ");
  if (rule?.dateRangeRule) {
    const [from, to] = [monthDay(rule.dateRangeRule.localStartDate), monthDay(rule.dateRangeRule.localEndDate)];
    return from && to ? (from === to ? from : `${from}–${to}`) : "";
  }
  return "";
}

/** Both reads of the one Query Service Options And Variants response: the option to pick from, or the rule Wix prices by. */
export function toServicePricing(res: Raw | null | undefined, service: Pick<ServiceDetail, "staff"> & Partial<Pick<ServiceDetail, "locations">>): ServicePricing {
  return { option: toPriceOption(res, service), rule: toPriceRule(res, service.locations ?? []) };
}

interface LocalStart {
  /** "YYYY-MM-DDThh:mm:ss", so two compare as strings. */
  key: string;
  month: number;
  /** 1 Monday … 7 Sunday. */
  day: number;
  /** Seconds since midnight. */
  time: number;
}

function parseLocalStart(value: string | null | undefined): LocalStart | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value ?? "");
  if (!m) return null;
  const [, y, mo, d, h, mi, sec = "00"] = m;
  const weekday = new Date(Date.UTC(+y, +mo - 1, +d)).getUTCDay();
  return { key: `${y}-${mo}-${d}T${h}:${mi}:${sec}`, month: +mo, day: weekday === 0 ? 7 : weekday, time: +h * 3600 + +mi * 60 + +sec };
}

const parseClock = (value: string | null | undefined): number | null => {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value ?? "");
  return m ? +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0) : null;
};

/** Whether a DATE_TIME rule matches a slot's local start (Wix's resolver; ranges inclusive, an evening window past midnight belongs to its day). */
function ruleMatches(rule: Raw | null | undefined, at: LocalStart): boolean {
  if (rule?.hoursAndDaysRule) {
    const days = ((rule.hoursAndDaysRule.days ?? []) as string[]).map((d) => (WEEKDAYS as string[]).indexOf(d) + 1); // 1 Monday … 7 Sunday
    const start = parseClock(rule.hoursAndDaysRule.startTime);
    const end = parseClock(rule.hoursAndDaysRule.endTime);
    if (start === null || end === null) return days.includes(at.day);
    if (end > start) return days.includes(at.day) && at.time >= start && at.time < end;
    return (days.includes(at.day) && at.time >= start) || (days.some((d) => (d === 7 ? 1 : d + 1) === at.day) && at.time < end);
  }
  if (rule?.monthsRule) return ((rule.monthsRule.months ?? []) as number[]).includes(at.month);
  if (rule?.dateRangeRule) {
    const from = parseLocalStart(rule.dateRangeRule.localStartDate);
    const to = parseLocalStart(rule.dateRangeRule.localEndDate);
    if (!from || !to) return false;
    if (!rule.dateRangeRule.repeatsAnnually) return at.key >= from.key && at.key <= to.key;
    const [f, t, a] = [from, to, at].map((x) => x.key.slice(5));
    return t >= f ? a >= f && a <= t : a >= f || a <= t;
  }
  return false;
}

/**
 * The price a slot gets under a PriceRule, or null when none applies (the flow then shows the
 * service's starting price). LOCATION: the choice for the slot's business location. DATE_TIME: among
 * the rules matching the slot's local start as written, the highest price wins, the first on a tie
 * (Wix's resolver). Wix evaluates the rules in the business zone, so `slot.startLocal` must be in the
 * business zone: once the visitor switched to their own zone (displayTimeZone "CUSTOMER") the store
 * applies no DATE_TIME price and shows the service's starting price instead. LOCATION is zone-free.
 * NUMBER_OF_PARTICIPANTS gets null: its price is the preview's.
 */
export function rulePriceFor(rule: PriceRule | null | undefined, slot: Pick<Slot, "startLocal" | "location"> | null | undefined): PriceRuleChoice | null {
  // A participants price is Wix's preview for the count (participantsPreviewInput), not a slot's.
  if (!rule || !slot || rule.type === "NUMBER_OF_PARTICIPANTS") return null;
  if (rule.type === "LOCATION") return rule.choices.find((c) => c.locationId && c.locationId === slot.location?.id) ?? null;
  const at = parseLocalStart(slot.startLocal);
  if (!at) return null;
  let best: PriceRuleChoice | null = null;
  for (const c of rule.choices) if (ruleMatches(c.dateTime, at) && (!best || c.priceAmount > best.priceAmount)) best = c;
  return best;
}

// ---- add-ons -------------------------------------------------------------------------------------------

/** The List Add-On Groups By Service Id body. */
export const addOnGroupsRequest = (serviceId: string): Raw => ({ serviceId });

/** A Money as a formatted string; "" without a currency, and for a zero amount unless `zero` (a free price choice shows its price). */
const money = (m: Raw | undefined | null, zero = false): string => {
  const value = m?.value;
  const currency = m?.currency;
  if (value == null || value === "" || !currency) return "";
  const amount = Number(value);
  if (!Number.isFinite(amount) || (amount === 0 && !zero)) return "";
  const digits = amount % 1 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "symbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
};

/** The response's add-on groups → DTOs; translated names win over the originals (Wix's rule). */
export function toAddOnGroups(res: Raw | null | undefined): AddOnGroup[] {
  return ((res?.addOnGroupsDetails ?? []) as Raw[]).map((g) => ({
    id: g.groupId ?? "",
    name: g.groupNameTranslated ?? g.groupName ?? "",
    prompt: g.promptTranslated ?? g.prompt ?? "",
    maxSelectable: g.maxNumberOfAddOns ?? null,
    addOns: ((g.addOns ?? []) as Raw[])
      .map(
        (a): AddOn => ({
          id: a.addOnId ?? "",
          name: a.nameTranslated ?? a.name ?? "",
          price: money(a.price),
          priceAmount: Number(a.price?.value ?? 0) || 0,
          currency: a.price?.currency ?? "",
          durationMinutes: a.durationInMinutes ?? null,
          maxQuantity: a.maxQuantity ?? null,
        }),
      )
      .filter((a) => a.id),
  }));
}

/** Selected quantities keyed by add-on id (0 / absent = not selected). */
export type AddOnSelection = Record<string, number>;

/**
 * A group accepts another distinct add-on while under its `maxSelectable`. With `groups` (all of the
 * service's), an add-on two groups offer counts only in the first one, where it is booked.
 */
export function canSelectMore(group: AddOnGroup, selection: AddOnSelection, groups: AddOnGroup[] = [group]): boolean {
  if (group.maxSelectable == null) return true;
  return selectedAddOns(groups, selection).filter((s) => s.groupId === group.id).length < group.maxSelectable;
}

/** A selection with `id` set to `quantity` (clamped to the add-on's max, removed at 0); refuses a new pick when the group is full. */
export function withAddOnQuantity(groups: AddOnGroup[], selection: AddOnSelection, id: string, quantity: number): AddOnSelection {
  const group = groups.find((g) => g.addOns.some((a) => a.id === id));
  const addOn = group?.addOns.find((a) => a.id === id);
  if (!group || !addOn) return selection;
  const q = Math.max(0, Math.min(Math.floor(quantity), addOn.maxQuantity ?? 1));
  const next = { ...selection };
  if (q === 0) {
    delete next[id];
    return next;
  }
  if (!(selection[id] > 0) && !canSelectMore(group, selection, groups)) return selection;
  next[id] = q;
  return next;
}

/**
 * The selection resolved once: each selected add-on with its quantity and the FIRST group offering
 * it (an add-on in two groups is booked, priced and timed once, in that group, as Wix's page does).
 */
export function selectedAddOns(groups: AddOnGroup[], selection: AddOnSelection): { addOn: AddOn; groupId: string; quantity: number }[] {
  const seen = new Set<string>();
  return groups.flatMap((g) =>
    g.addOns.flatMap((addOn) => {
      const quantity = selection[addOn.id] ?? 0;
      if (quantity <= 0 || seen.has(addOn.id)) return [];
      seen.add(addOn.id);
      return [{ addOn, groupId: g.id, quantity }];
    }),
  );
}

/** Price × quantity over the selection, formatted ("" when nothing priced is selected or currencies are missing). */
export function addOnsTotal(groups: AddOnGroup[], selection: AddOnSelection): string {
  let total = 0;
  let currency = "";
  for (const { addOn: a, quantity } of selectedAddOns(groups, selection)) {
    if (a.priceAmount > 0) {
      total += a.priceAmount * quantity;
      currency ||= a.currency;
    }
  }
  return total > 0 ? money({ value: String(total), currency }) : "";
}

/** Extra minutes the selection adds to the session. */
export function addOnsDuration(groups: AddOnGroup[], selection: AddOnSelection): number {
  return selectedAddOns(groups, selection).reduce((minutes, { addOn, quantity }) => minutes + (addOn.durationMinutes ?? 0) * quantity, 0);
}

/** Ids of the selected add-ons that lengthen the session — what the availability request needs. */
export function durationAddOnIds(groups: AddOnGroup[], selection: AddOnSelection): string[] {
  return selectedAddOns(groups, selection).filter(({ addOn }) => (addOn.durationMinutes ?? 0) > 0).map(({ addOn }) => addOn.id);
}

/**
 * The selection as Create Booking's `bookedAddOns`: one entry per selected add-on with its group
 * and its `quantity` (1 for an add-on that adds time; Wix fills its minutes), the id spelled the
 * transport's way (`idKey`: `_id` on the SDK, `id` on REST).
 */
export function bookedAddOnsOf(groups: AddOnGroup[], selection: AddOnSelection, idKey: "_id" | "id" = "id"): Raw[] {
  return selectedAddOns(groups, selection).map(({ addOn, groupId, quantity }) => ({ [idKey]: addOn.id, groupId, quantity: addOn.durationMinutes ? 1 : quantity }));
}

// ---- the booking form -------------------------------------------------------------------------------

export const FALLBACK_FIELDS: BookingFormField[] = [
  { target: "first_name", label: "First Name", type: "STRING", required: true },
  { target: "last_name", label: "Last Name", type: "STRING", required: true },
  { target: "email", label: "Email", type: "EMAIL", required: true },
];

const FIELD_TYPES = ["STRING", "EMAIL", "PHONE", "NUMBER", "URL", "BOOLEAN", "ARRAY", "DATE"];
/** The summary's type for the address field Bookings adds to its form. */
const ADDRESS_TYPE = "MULTILINE_ADDRESS";

/**
 * Turns an address field's schema entry into its parts — `addressFieldParts` in
 * booking-address-core.ts. Passed in by the transports so this file keeps no runtime imports.
 */
export type AddressPartsOf = (schemaField: Raw, required: boolean) => Pick<BookingFormField, "addressParts" | "addressOverrides" | "defaultCountry">;

/**
 * The Get Form query that names the service, so Bookings applies its overrides for that service
 * (an address field is hidden and not required unless the service takes place at the customer's
 * location). The service id travels as `additionalMetadata`, a free-form object, which a GET
 * carries only the way the @wix/forms SDK sends it: the whole request as base64 JSON in `.r`.
 * A plain `additionalMetadata=<json>` is rejected (400), and `additionalMetadata.serviceIds=` is
 * ignored. Empty when there is no service id.
 */
export function formSchemaQuery(formId: string, serviceId?: string | null): string {
  if (!serviceId) return "";
  const request = JSON.stringify({ formId, additionalMetadata: { serviceIds: [serviceId] } });
  return `?.r=${encodeURIComponent(btoa(request))}`;
}

/**
 * A PHONE field's own settings, from the v4 `formFields[]` entry with the same target (Get Form
 * returns it beside the legacy `fields[]`): `phoneInputOptions.defaultCountryCode`, the country the
 * owner set (the forms template reads the same key), and `validation.phoneOptions.allowedCountryCodes`.
 * Empty when the schema has neither.
 */
export function phoneFieldSettings(form: Raw | null | undefined, target: string): Pick<BookingFormField, "defaultCountry" | "allowedCountries"> {
  const entry = ((form?.formFields ?? []) as Raw[]).find((f) => f?.inputOptions?.target === target);
  const options: Raw = entry?.inputOptions?.stringOptions ?? {};
  const preset = options.phoneInputOptions?.defaultCountryCode;
  const allowed = options.validation?.phoneOptions?.allowedCountryCodes;
  return {
    ...(typeof preset === "string" && preset ? { defaultCountry: preset.toUpperCase() } : {}),
    ...(Array.isArray(allowed) && allowed.length ? { allowedCountries: allowed.map((c: unknown) => String(c).toUpperCase()) } : {}),
  };
}

/** A summary field's options as { label, value } (Wix sends objects; a bare string is both). */
function optionsOf(raw: unknown): { label: string; value: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((o) => {
    if (typeof o === "string") return o ? [{ label: o, value: o }] : [];
    const value = o?.value ?? o?.label;
    return value == null || value === "" ? [] : [{ label: String(o.label ?? value), value: String(value) }];
  });
}

/** Whether a BOOLEAN field must be ticked: `validation.boolean.enum` [true] on the legacy schema entry, or `booleanOptions.validation.enum` on the v4 one. */
function mustBeTicked(form: Raw | null | undefined, schema: Raw | undefined, target: string): boolean {
  const entry = ((form?.formFields ?? []) as Raw[]).find((f) => f?.inputOptions?.target === target);
  const enums = [schema?.validation?.boolean?.enum, entry?.inputOptions?.booleanOptions?.validation?.enum];
  return enums.some((e) => Array.isArray(e) && e.length > 0 && e.every((v) => v === true));
}

/** How a STRING field with options is shown: the v4 `formFields[]` entry's `stringOptions.componentType` (RADIO_GROUP → radio, else a dropdown). */
function stringControlOf(form: Raw | null | undefined, target: string): "dropdown" | "radio" {
  const entry = ((form?.formFields ?? []) as Raw[]).find((f) => f?.inputOptions?.target === target);
  return entry?.inputOptions?.stringOptions?.componentType === "RADIO_GROUP" ? "radio" : "dropdown";
}

/**
 * Flat, render-ready fields from a form summary — deleted fields, unsupported types and fields the full
 * schema hides dropped, values keyed by `target`. `required` and `hidden` come from the full form
 * schema (`fields[].validation.required`, `fields[].hidden`, keyed by target; a checkbox that must be
 * ticked, `mustBeTicked`, is required too); the summary carries
 * neither, and it ignores the service, so only the schema reflects Bookings' overrides. Without the
 * schema every field counts as required. An address field (MULTILINE_ADDRESS) becomes an ADDRESS
 * field with its parts when `addressPartsOf` is given and the schema has it; otherwise it is left out.
 * A PHONE field carries the owner's default and allowed countries (`phoneFieldSettings`). A STRING
 * field with options is a dropdown or radio buttons (`control`); BOOLEAN is one checkbox, ARRAY a
 * checkbox per option (dropped without options), DATE a date. Signatures, files, times and other
 * types are left out.
 * ALWAYS non-empty: contact basics when the schema is missing or unusable.
 */
export function toFormFields(summary: Raw | null | undefined, form?: Raw | null, addressPartsOf?: AddressPartsOf): BookingFormField[] {
  const schemaFields = ((form?.fields ?? []) as Raw[]).filter((f) => f.target);
  const schemaByTarget = new Map<string, Raw>(schemaFields.map((f) => [f.target as string, f]));
  const hidden = new Set<string>(schemaFields.filter((f) => f.hidden === true).map((f) => f.target as string));
  const fields = ((summary?.fields ?? []) as Raw[])
    .filter((f) => !f.deleted && f.target && !hidden.has(f.target))
    // An address needs the schema: only it says whether Bookings hides the address for this
    // service, and which parts the owner set. Without it the address is left out.
    .filter((f) => f.type && (FIELD_TYPES.includes(f.type) || (f.type === ADDRESS_TYPE && !!addressPartsOf && schemaByTarget.has(f.target))))
    .filter((f) => f.type !== "ARRAY" || optionsOf(f.options).length > 0)
    .map((f): BookingFormField => {
      const target = f.target as string;
      const schema = schemaByTarget.get(target);
      const required = schema ? schema.validation?.required === true || (f.type === "BOOLEAN" && mustBeTicked(form, schema, target)) : true;
      const label = f.label ?? target;
      if (f.type === ADDRESS_TYPE && addressPartsOf) return { target, label, type: "ADDRESS", required, ...addressPartsOf(schema ?? {}, required) };
      const options = optionsOf(f.options);
      return {
        target,
        label,
        type: f.type as BookingFormField["type"],
        ...(options.length && (f.type === "STRING" || f.type === "ARRAY") ? { options } : {}),
        ...(options.length && f.type === "STRING" ? { control: stringControlOf(form, target) } : {}),
        required,
        ...(f.type === "PHONE" ? phoneFieldSettings(form, target) : {}),
      };
    });
  return fields.length ? fields : FALLBACK_FIELDS;
}

// ---- createBooking → cart → checkout-or-place --------------------------------------------------------

export interface BookingOptions {
  staffId?: string;
  /** The zone the slot's local times are expressed in (the SlotsPage's `timeZone`); defaults to the visitor's. */
  timeZone?: string;
  /** How the transport spells an entity id in a request: `_id` on the SDK, `id` on REST. */
  idKey?: "_id" | "id";
  /** Seats booked at once (default 1). */
  participants?: number;
  /** Pay the deposit only (true) or the full price now (false); sent only when the service lets the visitor choose. */
  depositSelected?: boolean;
  /** The chosen price choice of a service priced by an option (`toPriceOption`); the cart prices the booking by it. */
  priceChoice?: (Pick<PriceChoice, "id" | "custom"> & Partial<Pick<PriceChoice, "staffId">>) | null;
  /** The service's price option, for the choice's `optionId` (a STAFF_MEMBER option books the staff member instead). */
  priceOption?: Pick<PriceOption, "id" | "type"> | null;
  /** The add-on groups and the selection; booked as `bookedAddOnsOf` builds them with the transport's `idKey`. */
  addOnGroups?: AddOnGroup[];
  addOns?: AddOnSelection;
  /** How the visitor pays, one of `service.paymentOptions`; defaults to `service.paymentOption`. */
  paymentOption?: PaymentChoice;
  /** The staff gender the visitor narrowed "any staff" to; sent only with ANY_RESOURCE (no named staff member). */
  requestedGender?: RequestedGender | null;
  /**
   * A service priced by number of participants: the choices Wix's preview resolved for the count
   * (`ParticipantsPreview.serviceChoices`), booked as `participantsChoices` so the booking carries the
   * range Wix priced. Ignored beside a price choice.
   */
  participantsChoices?: ParticipantsPreview["serviceChoices"];
  /**
   * The visitor ticked "I have a promo code": the booking goes through the Wix checkout page, where
   * the code is entered, even when nothing is due now (`checkoutRequired`). Not part of the request.
   */
  enterPromoCode?: boolean;
  /**
   * Pay with a plan the member owns (`OwnedPlan`): the booking is `selectedPaymentOption: "MEMBERSHIP"`
   * and its cart line carries the membership. Add-ons stay priced. Ignored beside `planToBuy`.
   */
  membership?: { id: string; appId: string } | null;
  /**
   * Buy this plan and book with it in one checkout (`PlanToBuy`): the booking is "MEMBERSHIP" and its
   * cart line is paid by the membership the plan's line will create. Not part of the booking request.
   */
  planToBuy?: { planId: string; pricingVariantId: string | null; benefitId: string } | null;
}

/** A slot's location type → the booking's: BUSINESS → OWNER_BUSINESS, CUSTOMER → CUSTOM, CUSTOM → OWNER_CUSTOM. */
export function bookingLocationType(type: ServiceLocation["type"] | undefined): "OWNER_BUSINESS" | "CUSTOM" | "OWNER_CUSTOM" {
  if (type === "CUSTOMER") return "CUSTOM";
  if (type === "CUSTOM") return "OWNER_CUSTOM";
  return "OWNER_BUSINESS";
}

/**
 * The Create Booking `booking` object. APPOINTMENT: the SLOT's scheduleId (never service.schedule.id)
 * plus start/end as local wall-clock with the time zone; CLASS: the eventId; COURSE: no slot at all —
 * `bookedEntity.schedule` with the service's schedule id enrols the visitor in every session. A chosen
 * staff member is the slot's `resource` (its name added when the slot lists them); otherwise
 * ANY_RESOURCE of the staff type. The location is the SLOT's (id + name when it has them, type
 * mapped) so a multi-location business books the right place and a slot at the customer's place
 * books CUSTOM; only a slot without one falls back to the bare OWNER_BUSINESS type. When paying
 * ONLINE for a service that takes a deposit, `depositSelected` is the visitor's choice if full
 * payment is allowed, else `true` (Wix requires it); never when paying OFFLINE. `idKey` spells ids
 * the way the transport wants them: `_id` on the SDK, `id` on REST. A chosen CUSTOM or DURATION
 * choice replaces `totalParticipants` with `participantsChoices` (the participants all take that
 * choice; an id-less CUSTOM choice is named by its text): without it Wix prices a VARIED service
 * at its default price. A STAFF_MEMBER choice is not a participant choice: the slot's resource
 * prices it, and `totalParticipants` stays; without a `staffId` the choice's staff member is the
 * resource, so the visitor books the staff member they paid for. Selected add-ons ride as `bookedAddOns`.
 * A staff gender the visitor picked rides on the ANY_RESOURCE selection (`requestedGender`), the
 * narrowing the times were listed with. A service priced by number of participants books the
 * choices Wix's preview resolved for the count (`participantsChoices`) in place of `totalParticipants`;
 * without them (the preview failed) the plain count books and Wix prices it. A group appointment
 * books its count as `totalParticipants` like a class; Wix prices the session once.
 * `selectedPaymentOption` is the visitor's pick when the service offers both, else the service's one option;
 * "MEMBERSHIP" when a plan pays (`membership`, or `planToBuy` bought in the same checkout) — the
 * add-ons are still booked and priced.
 */
export function bookingRequest(
  service: Pick<ServiceDetail, "id" | "type" | "paymentOption" | "scheduleId" | "deposit"> & Partial<Pick<ServiceDetail, "paymentOptions">>,
  slot: Slot | null,
  { staffId, timeZone = defaultTimeZone(), idKey = "id", participants = 1, depositSelected, priceChoice, priceOption, addOnGroups = [], addOns = {}, paymentOption, requestedGender, participantsChoices, membership, planToBuy }: BookingOptions = {},
): Raw {
  // A plan pays (owned, or bought in the same checkout): MEMBERSHIP, and no deposit.
  const byPlan = !!(membership?.id || planToBuy?.planId);
  const selectedPaymentOption: PaymentChoice | "MEMBERSHIP" = byPlan
    ? "MEMBERSHIP"
    : paymentOption && (service.paymentOptions ?? [service.paymentOption]).includes(paymentOption) ? paymentOption : service.paymentOption;
  const deposit =
    selectedPaymentOption === "ONLINE" && service.deposit
      ? service.deposit.fullUpfrontAllowed
        ? depositSelected !== undefined ? { depositSelected } : {}
        : { depositSelected: true }
      : {};
  const seats = Math.max(1, Math.floor(participants));
  const choice = priceChoice?.id && priceOption?.id && priceOption.type !== "STAFF_MEMBER"
    ? priceChoice.custom != null ? { optionId: priceOption.id, custom: priceChoice.custom } : { optionId: priceOption.id, choiceId: priceChoice.id }
    : null;
  const bookedAddOns = bookedAddOnsOf(addOnGroups, addOns, idKey);
  const base = {
    selectedPaymentOption,
    ...deposit,
    ...(choice
      ? { participantsChoices: { serviceChoices: [{ numberOfParticipants: seats, choices: [choice] }] } }
      : participantsChoices?.length
        ? { participantsChoices: { serviceChoices: participantsChoices } }
        : { totalParticipants: seats }),
    ...(bookedAddOns.length ? { bookedAddOns } : {}),
  };
  if (service.type === "COURSE" || !slot) {
    if (!service.scheduleId) throw new Error("This course has no schedule to book.");
    return { ...base, bookedEntity: { schedule: { scheduleId: service.scheduleId, serviceId: service.id, timezone: timeZone } } };
  }
  const resourceId = staffId ?? (priceOption?.type === "STAFF_MEMBER" ? (priceChoice?.staffId ?? undefined) : undefined);
  const staffName = resourceId ? slot.staff.find((s) => s.id === resourceId)?.name : undefined;
  return {
    ...base,
    bookedEntity: {
      slot: {
        serviceId: service.id,
        scheduleId: slot.scheduleId ?? undefined,
        eventId: slot.eventId ?? undefined,
        startDate: slot.startLocal,
        endDate: slot.endLocal,
        timezone: timeZone,
        ...(resourceId
          ? { resource: { [idKey]: resourceId, ...(staffName ? { name: staffName } : {}) } }
          : { resourceSelections: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, selectionMethod: "ANY_RESOURCE", ...(requestedGender ? { requestedGender: { gender: requestedGender } } : {}) }] }),
        location: slot.location
          ? { ...(slot.location.id ? { [idKey]: slot.location.id } : {}), ...(slot.location.name ? { name: slot.location.name } : {}), locationType: bookingLocationType(slot.location.type) }
          : { locationType: "OWNER_BUSINESS" },
      },
    },
  };
}

/**
 * The rest of the Create Booking request — the SDK's second argument, REST's top-level siblings of
 * `booking`: the visitor's form values as the formSubmission DIRECTLY, and the notifications Wix's
 * own flow sends (confirmation by email and SMS, an SMS reminder) — without them the "confirmation
 * email is on its way" copy would be false.
 */
export function bookingOptions(formValues: Record<string, unknown>): Raw {
  return {
    participantNotification: { notifyParticipants: true, metadata: { channels: "EMAIL,SMS" } },
    sendSmsReminder: true,
    formSubmission: formValues,
  };
}

/** The booking id out of a Create Booking response (wrapped { booking } on both transports). */
export const bookingIdOf = (res: Raw | null | undefined): string => rawId(res?.booking);

/** The contact the server resolved from the form, echoed on the created booking. */
export const contactOf = (res: Raw | null | undefined): Raw | undefined => res?.booking?.contactDetails ?? undefined;

/**
 * The Create Cart body that holds the booked seat(s): one line per BOOKING id (catalogItemId is the
 * booking id, never the service id), the site channel, the booking's business location, and the
 * contact the booking already resolved — so the hosted checkout doesn't ask for name and email again.
 * Paid with a plan the member owns (`membership`): each line carries it as `membershipPayment`.
 */
export function bookingCartRequest(bookingIds: string[], contact?: Raw | null, locationId?: string | null, membership?: { id: string; appId: string } | null): Raw {
  const cart: Raw = { source: { channelType: "WEB" } };
  if (locationId) cart.businessInfo = { locationId };
  if (contact) {
    cart.customerInfo = {
      ...(contact.firstName ? { firstName: contact.firstName } : {}),
      ...(contact.lastName ? { lastName: contact.lastName } : {}),
      ...(contact.phone ? { phone: contact.phone } : {}),
      ...(contact.email ? { email: contact.email } : {}),
    };
    if (contact.fullAddress?.country) {
      cart.deliveryInfo = { address: { ...contact.fullAddress } };
      cart.paymentInfo = { billingAddress: { ...contact.fullAddress } };
    }
  }
  return {
    catalogItems: bookingIds.map((id) => ({
      quantity: 1,
      catalogReference: { catalogItemId: id, appId: BOOKINGS_APP_ID },
      ...(membership?.id ? { membershipPayment: { existingMembership: { appId: membership.appId, membershipId: membership.id } } } : {}),
    })),
    cart,
  };
}

/** The cart id out of a Create Cart response — the SDK may unwrap the cart, REST wraps it. */
export const cartIdOf = (res: Raw | null | undefined): string => rawId(res) || rawId(res?.cart);

/** The cart's total from a Calculate Cart response (`summary.priceSummary.total`); 0 when absent. */
export const cartTotal = (calc: Raw | null | undefined): number => Number(calc?.summary?.priceSummary?.total?.amount ?? 0);

/**
 * Hosted checkout is required whenever a card must be involved: always when the service carries a
 * cancellation-fee or save-card policy (a card goes on file) and for a SUBSCRIPTION course (its monthly payments are set
 * up there, even when nothing is due now); never when the calculated total is 0; never when the
 * CART LINE says the whole payment happens offline (`paymentConfig.paymentOption ===
 * "FULL_PAYMENT_OFFLINE"` — the server's resolution of the service's options, memberships included);
 * otherwise yes. Free and pay-in-person bookings therefore place the order directly — unless the
 * visitor has a promo code to enter (`promoCode`, see `promoCodeOffered`): the code goes in on the
 * checkout page, so it is required then. A calculation with an ERROR violation (a membership that
 * can't pay, for one) goes to the checkout page too, which shows it, rather than failing to place.
 */
export function checkoutRequired(
  service: Pick<ServiceDetail, "cancellationFeeEnabled"> & Partial<Pick<ServiceDetail, "rateType" | "saveCreditCardEnabled">>,
  calc: Raw | null | undefined,
  { promoCode = false }: { promoCode?: boolean } = {},
): boolean {
  if (service.cancellationFeeEnabled || service.saveCreditCardEnabled || service.rateType === "SUBSCRIPTION" || promoCode) return true;
  // A blocking problem the calculation found (a plan that can't pay, say) is shown and solved there.
  if (((calc?.summary?.violations ?? []) as Raw[]).some((v) => v?.severity === "ERROR")) return true;
  if (cartTotal(calc) === 0) return false;
  return calc?.cart?.lineItems?.[0]?.paymentConfig?.paymentOption !== "FULL_PAYMENT_OFFLINE";
}

/** The Create Redirect Session body for a cart's checkout; the cart id IS the checkout id. */
export function checkoutRedirectRequest(cartId: string, origin: string): Raw {
  return { ecomCheckout: { checkoutId: cartId }, callbacks: origin ? { postFlowUrl: `${origin}/` } : {} };
}

/** A placed order → the confirmed result; the order id is wherever the transport put it. */
export function confirmedResult(bookingId: string, order: Raw | null | undefined): BookingResult {
  return { kind: "confirmed", bookingId, orderId: order?.orderId ?? (rawId(order?.order) || null) };
}
