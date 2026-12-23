// React binding of the timetable store (wix/bookings/timetable-store.ts) — every service's class
// sessions for a day or a week, with location and staff filters, lives there, framework-free; this hook
// subscribes to one instance per mounted timetable and exposes its state and actions under one name.
// Mount it client-side: the sessions are listed in the zone the site shows times in.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createTimetableStore, type TimetableState, type TimetableStore, type TimetableStoreOptions } from "../../wix/bookings/timetable-store";

export type UseTimetableOptions = TimetableStoreOptions;

export type UseTimetable = TimetableState & Pick<TimetableStore, "next" | "prev" | "jumpTo" | "setView" | "setLocationId" | "setStaffId">;

export function useTimetable(options: UseTimetableOptions = {}): UseTimetable {
  const ref = useRef<TimetableStore | null>(null);
  if (!ref.current) ref.current = createTimetableStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return {
    ...state,
    next: store.next,
    prev: store.prev,
    jumpTo: store.jumpTo,
    setView: store.setView,
    setLocationId: store.setLocationId,
    setStaffId: store.setStaffId,
  };
}
