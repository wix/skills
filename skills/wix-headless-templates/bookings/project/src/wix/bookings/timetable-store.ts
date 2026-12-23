// The class timetable as a framework-free store — every service's class sessions for a day or a week,
// the logic behind useTimetable, usable from React (useTimetable wraps it), from a static page, from
// Vue/Svelte, or as the specification for a port. State, actions, subscribe/getState, emit after every
// change. The window pages by its own length (a day or a week, never before today); the location and
// staff filters are applied by Wix (a fresh window per selection); times are in the zone the site
// shows (its bookings settings). Each session links to its service page with the session picked
// (`?date=&time=`, plus `&location=`), where the booking flow opens on it. A late response from a
// superseded window is dropped. One store per mounted timetable: createTimetableStore(), not a singleton.
import { fetchBookingsSettings, resolveDisplayTimeZone } from "./booking";
import { timeZoneLabel } from "./booking-core";
import { fetchLocations } from "./services";
import { fetchTimetable } from "./timetable";
import { TIMETABLE_VIEW_DAYS, staffOptionsOf, timetableDays, toTimetableSessions, type TimetableView } from "./timetable-core";
import type { LocationOption, TimetableDay } from "./types";

export type { TimetableView };

export interface TimetableStoreOptions {
  /** "week" (the default) or "day": how many days one window holds and how far next()/prev() move. */
  view?: TimetableView;
  /** The service page for a slug; a session's `href` adds its date, time and location. Default `/services/<slug>`. */
  serviceHref?: (slug: string) => string;
  /** Business locations for the filter when the page already has them (else the store reads them). */
  initialLocations?: LocationOption[];
}

/** Everything a timetable surface renders from. Read it with getState() or through a subscription. */
export interface TimetableState {
  /** Every day of the window with its sessions (a day without any has []); null while the window loads — render skeletons. */
  days: TimetableDay[] | null;
  /** The window's first day (midnight, local); never before today. */
  windowStart: Date;
  view: TimetableView;
  /** Business locations hosting a service; render a location filter only when there are two or more. */
  locations: LocationOption[];
  /** The chosen location, or null for every location. */
  locationId: string | null;
  /** Staff teaching the sessions seen so far, by name; render a staff filter only when there are two or more. */
  staff: { id: string; name: string }[];
  /** The chosen staff member, or null for everyone. */
  staffId: string | null;
  /** The IANA zone the times are in and its label ("Eastern Time (EDT)"); null/"" until known. */
  timeZone: string | null;
  timeZoneLabel: string;
  /** The window couldn't be read; days is [] meanwhile. */
  error: string | null;
}

export interface TimetableStore {
  getState(): TimetableState;
  subscribe(listener: (state: TimetableState) => void): () => void;
  /** Read the site's zone, the locations and the first window. Call once when mounted (a browser). */
  start(): void;
  /** Stop reacting; drop late responses. */
  stop(): void;
  /** The next window (a day or a week on). */
  next(): void;
  /** The previous window, clamped to today. */
  prev(): void;
  /** The window starting at this day ("YYYY-MM-DD"), clamped to today. */
  jumpTo(dayKey: string): void;
  /** "day" or "week"; keeps the window's first day. */
  setView(view: TimetableView): void;
  /** A business location id, or null for every location. */
  setLocationId(id: string | null): void;
  /** A staff member's id (one of `staff`), or null for everyone. */
  setStaffId(id: string | null): void;
}

const startOfToday = (): Date => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

export function createTimetableStore({ view: initialView = "week", serviceHref = (slug) => `/services/${slug}`, initialLocations }: TimetableStoreOptions = {}): TimetableStore {
  let view: TimetableView = initialView in TIMETABLE_VIEW_DAYS ? initialView : "week";
  let windowStart = startOfToday();
  let days: TimetableDay[] | null = null;
  let locations: LocationOption[] = initialLocations ?? [];
  let locationId: string | null = null;
  let staff: { id: string; name: string }[] = [];
  let staffId: string | null = null;
  let requestZone: string | undefined;
  let timeZone: string | null = null;
  let error: string | null = null;
  let started = false;
  let zoneKnown = false;
  let generation = 0;
  const listeners = new Set<() => void>();
  let snapshot: TimetableState | null = null;
  const emit = () => {
    snapshot = null;
    for (const fn of listeners) fn();
  };

  function getState(): TimetableState {
    if (snapshot) return snapshot;
    snapshot = { days, windowStart, view, locations, locationId, staff, staffId, timeZone, timeZoneLabel: timeZoneLabel(timeZone, windowStart), error };
    return snapshot;
  }

  // The window or a filter changed: a fresh window from Wix; a late answer for the old one is dropped.
  function load(): void {
    if (!started || !zoneKnown) return;
    const id = ++generation;
    const length = TIMETABLE_VIEW_DAYS[view];
    const from = windowStart;
    days = null;
    error = null;
    emit();
    fetchTimetable({ from, days: length, timeZone: requestZone, staffId, locationId })
      .then((page) => {
        if (!started || generation !== id) return;
        const sessions = toTimetableSessions(page.slots, page.services, serviceHref);
        days = timetableDays(from, length, sessions);
        timeZone = page.timeZone ?? requestZone ?? null;
        // The staff filter's options grow from what Wix returns while no one is picked.
        if (!staffId) staff = staffOptionsOf(sessions, staff);
        emit();
      })
      .catch((e) => {
        if (!started || generation !== id) return;
        days = [];
        error = e instanceof Error ? e.message : String(e);
        emit();
      });
  }

  const moveTo = (day: Date): void => {
    const today = startOfToday();
    windowStart = day < today ? today : day;
    load();
  };
  const shift = (by: number): Date => new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + by);

  return {
    getState,
    subscribe(fn) {
      const listener = (): void => { try { fn(getState()); } catch (e) { console.error("timetable-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      // The zone policy first: the sessions are listed in the zone the owner chose.
      fetchBookingsSettings().then((s) => {
        if (!started) return;
        requestZone = resolveDisplayTimeZone(s);
        zoneKnown = true;
        load();
      });
      if (!initialLocations) fetchLocations().then((l) => { if (started) { locations = l.locations; emit(); } });
    },
    stop() {
      started = false;
      zoneKnown = false;
      generation++;
    },
    next() {
      moveTo(shift(TIMETABLE_VIEW_DAYS[view]));
    },
    prev() {
      moveTo(shift(-TIMETABLE_VIEW_DAYS[view]));
    },
    jumpTo(dayKey) {
      const day = new Date(`${dayKey}T12:00:00`);
      if (Number.isNaN(day.getTime())) return;
      moveTo(new Date(day.getFullYear(), day.getMonth(), day.getDate()));
    },
    setView(next) {
      if (next === view || !(next in TIMETABLE_VIEW_DAYS)) return;
      view = next;
      load();
    },
    setLocationId(id) {
      const next = id || null;
      if (next === locationId) return;
      locationId = next;
      load();
    },
    setStaffId(id) {
      const next = id || null;
      if (next === staffId) return;
      staffId = next;
      load();
    },
  };
}

