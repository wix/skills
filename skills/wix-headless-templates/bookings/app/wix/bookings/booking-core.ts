// Booking rules, request builders, and DTO mapping — transport-agnostic, imported by BOTH transports:
// ./booking.ts (the SDK) and the REST twin in templates/bookings/rest/booking.ts (fetch). The
// availability request bodies, the slot identity + mapper, the calendar-events bodies (sessions,
// recurring MASTER events → offered days and course seats), the price option and its choices, the
// add-on rules, the form-field rules, the createBooking body (with the chosen price choice, the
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

/** The visitor's choices that change how long the booked session is. Appointments only. */
export interface SlotChoices {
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
 * sum against the service's durations and refuses the chosen duration on its own (400).
 */
export function customerChoicesOf(choices: SlotChoices | undefined): Raw {
  if (!choices) return {};
  const addOnIds = (choices.addOnIds ?? []).filter(Boolean);
  const timed = addOnIds.length ? { addOnIds } : {};
  if (choices.durationMinutes) return { customerChoices: { durationInMinutes: choices.durationMinutes + (addOnIds.length ? (choices.addOnsMinutes ?? 0) : 0), ...timed } };
  return addOnIds.length ? { customerChoices: timed } : {};
}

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
    ...customerChoicesOf(choices),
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
export function nextAvailableRequest(service: Pick<ServiceDetail, "id" | "type">, { limit, staffId, timeZone, locationId }: NextAvailableOptions = {}): Raw {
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
    ...appointmentLocationFilter(locationId),
    bookable: true,
    cursorPaging,
    includeResourceTypeIds: [STAFF_RESOURCE_TYPE_ID],
    ...(staffId ? { resourceTypes: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, resourceIds: [staffId] }] } : {}),
  };
}

/** Next-availability is shown only where a plain time is the whole choice: not VARIED pricing, add-ons, or a course. */
export const showsNextAvailability = (service: Pick<ServiceDetail, "type" | "rateType" | "hasAddOns">): boolean =>
  service.type !== "COURSE" && service.rateType !== "VARIED" && !service.hasAddOns;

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
 * capacity (1 for appointments), never more than the seats left on the chosen slot, never below 1.
 */
export function maxParticipants(service: Pick<ServiceDetail, "maxParticipantsPerBooking" | "defaultCapacity" | "type">, slot: Pick<Slot, "remainingCapacity"> | null): number {
  const policy = service.maxParticipantsPerBooking ?? service.defaultCapacity ?? 1;
  const seats = slot?.remainingCapacity ?? Infinity;
  const cap = service.type === "APPOINTMENT" ? 1 : Math.min(policy, seats);
  return Math.max(1, Number.isFinite(cap) ? cap : 1);
}

// ---- calendar events: sessions, offered days, course seats ---------------------------------------------

/**
 * The Query Events body for a schedule's upcoming sessions (INSTANCE events from the start of today,
 * open-ended, oldest first), cursor-paged, optionally one business location's (`location.id`). Later
 * pages send the cursor. No `timeZone` key when none is resolved — the server uses the business zone
 * and echoes it on each event.
 */
export function sessionsRequest(scheduleId: string, { limit = SESSIONS_PAGE_SIZE, cursor, timeZone, locationId }: { limit?: number; cursor?: string; timeZone?: string; locationId?: string } = {}): Raw {
  return {
    query: { filter: { scheduleId, ...(locationId ? { "location.id": locationId } : {}) }, cursorPaging: cursor ? { limit, cursor } : { limit } },
    fromLocalDate: toLocalDateString(startOfDay(new Date())),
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
 * The response's option when Wix prices it by rule — LOCATION (one price per business location) or
 * DATE_TIME (one price per days-and-hours, months or date-range rule) — or null for every other
 * option and for no option. Each variant with a numeric price is one price (one without is skipped, as
 * bookings-uou's date-time-rule.ts does); a LOCATION choice is named by the service's
 * location (`locationNames`, the service's `locations`), a DATE_TIME choice by the rule's name, else
 * by the rule itself (`dateTimeRuleLabel`). NUMBER_OF_PARTICIPANTS stays null: its price needs the server's preview.
 */
export function toPriceRule(res: Raw | null | undefined, locationNames: Pick<ServiceLocation, "id" | "name">[] = []): PriceRule | null {
  const entity: Raw | undefined = (res?.serviceOptionsAndVariantsList ?? [])[0];
  const type = (entity?.options?.values ?? [])[0]?.type;
  if (type !== "LOCATION" && type !== "DATE_TIME") return null;
  const choices = ((entity?.variants?.values ?? []) as Raw[]).flatMap((variant): PriceRuleChoice[] => {
    const choice: Raw | undefined = (variant.choices ?? [])[0];
    const locationId: string | null = choice?.businessLocationId ?? null;
    const value = variant.price?.value;
    if (value == null || value === "" || !Number.isFinite(Number(value))) return [];
    if (!choice || (type === "LOCATION" && !locationId) || (type === "DATE_TIME" && !choice.dateTime)) return [];
    return [{
      id: rawId(choice) || locationId || "",
      label: type === "LOCATION" ? (locationNames.find((l) => l.id === locationId)?.name ?? "") : choice.dateTime.name || dateTimeRuleLabel(choice.dateTime),
      price: money(variant.price, true),
      priceAmount: Number(value),
      currency: variant.price?.currency ?? "",
      locationId: type === "LOCATION" ? locationId : null,
      dateTime: type === "DATE_TIME" ? choice.dateTime : null,
    }];
  });
  return { type, choices };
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
 */
export function rulePriceFor(rule: PriceRule | null | undefined, slot: Pick<Slot, "startLocal" | "location"> | null | undefined): PriceRuleChoice | null {
  if (!rule || !slot) return null;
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
function selectedAddOns(groups: AddOnGroup[], selection: AddOnSelection): { addOn: AddOn; groupId: string; quantity: number }[] {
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
 * `selectedPaymentOption` is the visitor's pick when the service offers both, else the service's one option.
 */
export function bookingRequest(
  service: Pick<ServiceDetail, "id" | "type" | "paymentOption" | "scheduleId" | "deposit"> & Partial<Pick<ServiceDetail, "paymentOptions">>,
  slot: Slot | null,
  { staffId, timeZone = defaultTimeZone(), idKey = "id", participants = 1, depositSelected, priceChoice, priceOption, addOnGroups = [], addOns = {}, paymentOption }: BookingOptions = {},
): Raw {
  const selectedPaymentOption: PaymentChoice = paymentOption && (service.paymentOptions ?? [service.paymentOption]).includes(paymentOption) ? paymentOption : service.paymentOption;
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
    ...(choice ? { participantsChoices: { serviceChoices: [{ numberOfParticipants: seats, choices: [choice] }] } } : { totalParticipants: seats }),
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
          : { resourceSelections: [{ resourceTypeId: STAFF_RESOURCE_TYPE_ID, selectionMethod: "ANY_RESOURCE" }] }),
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
 */
export function bookingCartRequest(bookingIds: string[], contact?: Raw | null, locationId?: string | null): Raw {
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
    catalogItems: bookingIds.map((id) => ({ quantity: 1, catalogReference: { catalogItemId: id, appId: BOOKINGS_APP_ID } })),
    cart,
  };
}

/** The cart id out of a Create Cart response — the SDK may unwrap the cart, REST wraps it. */
export const cartIdOf = (res: Raw | null | undefined): string => rawId(res) || rawId(res?.cart);

/** The cart's total from a Calculate Cart response (`summary.priceSummary.total`); 0 when absent. */
export const cartTotal = (calc: Raw | null | undefined): number => Number(calc?.summary?.priceSummary?.total?.amount ?? 0);

/**
 * Hosted checkout is required whenever a card must be involved: always when the service carries a
 * cancellation fee (a card goes on file) and for a SUBSCRIPTION course (its monthly payments are set
 * up there, even when nothing is due now); never when the calculated total is 0; never when the
 * CART LINE says the whole payment happens offline (`paymentConfig.paymentOption ===
 * "FULL_PAYMENT_OFFLINE"` — the server's resolution of the service's options, memberships included);
 * otherwise yes. Free and pay-in-person bookings therefore place the order directly.
 */
export function checkoutRequired(service: Pick<ServiceDetail, "cancellationFeeEnabled"> & Partial<Pick<ServiceDetail, "rateType">>, calc: Raw | null | undefined): boolean {
  if (service.cancellationFeeEnabled || service.rateType === "SUBSCRIPTION") return true;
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
