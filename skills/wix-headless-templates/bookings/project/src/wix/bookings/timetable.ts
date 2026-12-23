// The timetable read over the SDK: every service's class sessions in a window, and the services they
// belong to. The body is built in ./timetable-core (shared with the REST twin in
// templates/bookings/rest/timetable.ts); this file is the transport only. Non-fatal by design is the
// store's call: this throws, and the timetable store shows its error.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-event-time-slots.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-services.md
import { eventTimeSlots } from "@wix/bookings";
import { wixModule } from "../sdk";
import { nextSlotsCursor, toSlot, type Raw } from "./booking-core";
import { fetchServicesByIds } from "./services";
import { timetableRequest, type TimetableWindow } from "./timetable-core";
import type { ServiceSummary, Slot } from "./types";

const classSlots = wixModule(eventTimeSlots);

export interface TimetablePage {
  /** Every session in the window, one per event (sessions of different services at one time stay apart). */
  slots: Slot[];
  /** The visible services those sessions belong to (a session of a service not here has no page). */
  services: ServiceSummary[];
  /** The zone the local times are in (the one sent, or the business zone). */
  timeZone: string | null;
}

/**
 * The class sessions of every service in the window (List Event Time Slots without `serviceIds`,
 * following the cursor), and the services they belong to (one Query Services by id).
 */
export async function fetchTimetable(window: TimetableWindow = {}): Promise<TimetablePage> {
  const raws: Raw[] = [];
  let timeZone: string | null = null;
  let cursor: string | undefined;
  do {
    const res = (await classSlots.listEventTimeSlots(timetableRequest({ ...window, cursor }) as any)) as Raw;
    raws.push(...((res.timeSlots ?? []) as Raw[]));
    timeZone ??= res.timeZone ?? null;
    cursor = nextSlotsCursor(res) ?? undefined;
  } while (cursor);
  const slots = raws.map(toSlot);
  const services = await fetchServicesByIds(slots.map((s) => s.serviceId ?? ""));
  return { slots, services, timeZone };
}
