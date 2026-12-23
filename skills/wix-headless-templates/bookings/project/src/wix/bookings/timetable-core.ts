// Timetable rules — transport-agnostic, imported by BOTH transports: ./timetable.ts (the SDK) and the
// REST twin in templates/bookings/rest/timetable.ts (fetch). The timetable lists the class sessions of
// EVERY service for a day or a week: one List Event Time Slots body without `serviceIds` (Wix then
// returns every service's sessions), narrowed by location and staff, and the mapping of its slots to
// sessions that each link to their service page with the session picked. Imports are type-only so a
// strip to JS emits no imports.
import type { ServiceSummary, Slot, TimetableDay, TimetableSession } from "./types";

export type Raw = Record<string, any>;

/** One page of event time slots: the API's most; the transport follows the cursor. */
export const TIMETABLE_PAGE_LIMIT = 1000;
/** The window lengths a timetable shows: one day or one week. */
export const TIMETABLE_VIEW_DAYS = { day: 1, week: 7 } as const;
export type TimetableView = keyof typeof TIMETABLE_VIEW_DAYS;

const pad = (n: number) => String(n).padStart(2, "0");
/** A Date's local day as "YYYY-MM-DD". */
export const dayKeyOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localString = (d: Date): string => `${dayKeyOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export interface TimetableWindow {
  from?: Date;
  /** 1 (a day) or 7 (a week). */
  days?: number;
  /** IANA zone to compute in; undefined → the business zone (the response echoes it). */
  timeZone?: string;
  /** One staff member's sessions only. */
  staffId?: string | null;
  /** One business location's sessions only. */
  locationId?: string | null;
  /** A follow-up page (the previous response's `pagingMetadata.cursors.next`). */
  cursor?: string;
}

/**
 * The List Event Time Slots body for the timetable: no `serviceIds`, so every service's class sessions
 * in [start of `from`'s day, +days) come back, full ones included (shown "Full"), optionally one staff
 * member's (`resources.id`) and/or one location's (`location.id`) — the Events V3 filter fields the
 * booking flow uses for one class. No `timeZone` key when none is resolved.
 */
export function timetableRequest({ from = new Date(), days = 7, timeZone, staffId, locationId, cursor }: TimetableWindow = {}): Raw {
  const start = startOfDay(from);
  const filter: Raw = {
    ...(staffId ? { "resources.id": { $hasSome: [staffId] } } : {}),
    ...(locationId ? { "location.id": locationId } : {}),
  };
  return {
    fromLocalDate: localString(start),
    toLocalDate: localString(addDays(start, days)),
    ...(timeZone ? { timeZone } : {}),
    includeNonBookable: true,
    cursorPaging: cursor ? { limit: TIMETABLE_PAGE_LIMIT, cursor } : { limit: TIMETABLE_PAGE_LIMIT },
    ...(Object.keys(filter).length ? { eventFilter: filter } : {}),
  };
}

const timeLabel = (local: string, locale?: string): string => {
  try {
    return local ? new Date(local).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) : "";
  } catch {
    return local.slice(11, 16);
  }
};

const dayLabel = (dayKey: string, locale?: string): string => {
  try {
    return new Date(`${dayKey}T12:00:00`).toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
  } catch {
    return dayKey;
  }
};

const minutesBetween = (start: string, end: string): number => {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.round((b - a) / 60_000);
};

/**
 * The service page link that opens on this session: `serviceHref(slug)` plus `date`, `time` and, at a
 * business location, `location` — the parameters the booking flow reads (see its deep links). The
 * same rule as booking-core's `withSlotParams`, kept here so this file stands alone when stripped.
 */
export function sessionHref(serviceHref: (slug: string) => string, slug: string, slot: Pick<Slot, "dayKey" | "startLocal" | "location">): string {
  const base = serviceHref(slug);
  const params = [`date=${slot.dayKey}`, `time=${encodeURIComponent(slot.startLocal.slice(11, 16))}`];
  if (slot.location?.type === "BUSINESS" && slot.location.id && !/[?&]location=/.test(base)) params.push(`location=${encodeURIComponent(slot.location.id)}`);
  return `${base}${base.includes("?") ? "&" : "?"}${params.join("&")}`;
}

/**
 * Event slots of any service → timetable sessions, oldest first. A session whose service is not among
 * `services` (hidden, or not this app's) is dropped: there is no page to link it to. The service's
 * name names the session; its own title stays in `title`.
 */
export function toTimetableSessions(slots: Slot[], services: Pick<ServiceSummary, "id" | "slug" | "name">[], serviceHref: (slug: string) => string = (slug) => `/services/${slug}`): TimetableSession[] {
  const byId = new Map(services.map((s) => [s.id, s]));
  return slots
    .flatMap((slot): TimetableSession[] => {
      const service = slot.serviceId ? byId.get(slot.serviceId) : undefined;
      if (!service || !service.slug) return [];
      return [{
        key: slot.eventId ?? `${service.id}|${slot.key}`,
        eventId: slot.eventId,
        serviceId: service.id,
        serviceName: service.name,
        serviceSlug: service.slug,
        title: slot.eventTitle || service.name,
        startLocal: slot.startLocal,
        endLocal: slot.endLocal,
        dayKey: slot.dayKey,
        label: slot.label,
        endLabel: timeLabel(slot.endLocal),
        durationMinutes: minutesBetween(slot.startLocal, slot.endLocal),
        bookable: slot.bookable,
        totalCapacity: slot.totalCapacity,
        remainingCapacity: slot.remainingCapacity,
        waitlistCapacity: slot.waitlistCapacity,
        location: slot.location,
        staff: slot.staff,
        href: sessionHref(serviceHref, service.slug, slot),
      }];
    })
    .sort((a, b) => a.startLocal.localeCompare(b.startLocal) || a.serviceName.localeCompare(b.serviceName));
}

/** Every day of the window, in order, each with its sessions ([] on a day without any) — a timetable shows the empty days too. */
export function timetableDays(windowStart: Date, days: number, sessions: TimetableSession[]): TimetableDay[] {
  const start = startOfDay(windowStart);
  return Array.from({ length: Math.max(1, days) }, (_, i) => {
    const dayKey = dayKeyOf(addDays(start, i));
    return { dayKey, dayLabel: dayLabel(dayKey), sessions: sessions.filter((s) => s.dayKey === dayKey) };
  });
}

/**
 * The staff filter's options: everyone teaching a session seen so far, by name, each once. Grows with
 * every unfiltered page and never shrinks, so filtering by one staff member doesn't empty the list.
 */
export function staffOptionsOf(sessions: Pick<TimetableSession, "staff">[], known: { id: string; name: string }[] = []): { id: string; name: string }[] {
  const byId = new Map(known.map((s) => [s.id, s]));
  for (const s of sessions) for (const m of s.staff) if (m.id && !byId.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
