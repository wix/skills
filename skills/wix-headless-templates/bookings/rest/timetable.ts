// The timetable read over REST — the twin of app/wix/bookings/timetable.ts. Same export, same DTOs; the
// body comes from timetable-core (the SAME file the SDK transport uses, deployed flat next to this
// one), so this file is only the transport. Safe from a browser with a visitor token.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-event-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-services.md
import { wixRequest } from "../../shared/rest/client.js";
import { nextSlotsCursor, toSlot, type Raw } from "../app/wix/bookings/booking-core.js";
import { fetchServicesByIds } from "./services.js";
import { timetableRequest, type TimetableWindow } from "../app/wix/bookings/timetable-core.js";
import type { ServiceSummary, Slot } from "../app/wix/bookings/types.js";

export interface TimetablePage {
  /** Every session in the window, one per event (sessions of different services at one time stay apart). */
  slots: Slot[];
  /** The visible services those sessions belong to (a session of a service not here has no page). */
  services: ServiceSummary[];
  /** The zone the local times are in (the one sent, or the business zone). */
  timeZone: string | null;
}

/**
 * The class sessions of every service in the window, following the cursor, and the services they
 * belong to.
 *   POST /service-availability/v2/time-slots/event  { fromLocalDate, toLocalDate, timeZone?, includeNonBookable: true, cursorPaging, eventFilter? }  (no serviceIds: every service)
 *   POST /bookings/v2/services/query                { query: { filter: { appId, hidden: false, id: { $in } } } }
 */
export async function fetchTimetable(window: TimetableWindow = {}): Promise<TimetablePage> {
  const raws: Raw[] = [];
  let timeZone: string | null = null;
  let cursor: string | undefined;
  do {
    const res = await wixRequest<Raw>("/service-availability/v2/time-slots/event", { body: timetableRequest({ ...window, cursor }) });
    raws.push(...((res?.timeSlots ?? []) as Raw[]));
    timeZone ??= res?.timeZone ?? null;
    cursor = nextSlotsCursor(res) ?? undefined;
  } while (cursor);
  const slots = raws.map(toSlot);
  const services = await fetchServicesByIds(slots.map((s) => s.serviceId ?? ""));
  return { slots, services, timeZone };
}
