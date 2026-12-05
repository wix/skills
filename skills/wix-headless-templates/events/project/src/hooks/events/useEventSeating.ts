// React binding of the seating store (wix/events/seating-store.ts) — the seated checkout for one
// event (event.seating): the organizer's map, the picked places, the order limit, the preliminary
// invoice and checkout() reserving the seats → redirecting to Wix's hosted checkout. Every seating
// rule comes from @wix/events-registration-core through the store; you own how it looks. One store
// per event — a new event id gets a fresh one.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createSeatingStore, type SeatingState, type SeatingStore } from "../../wix/events/seating-store";
import type { EventDetail } from "../../wix/events/types";

export type UseEventSeating = SeatingState &
  Pick<SeatingStore, "togglePlace" | "setAreaQuantity" | "setPlaceOption" | "setGuestPrice" | "clearPlaces" | "reload" | "checkout">;

export function useEventSeating(event: EventDetail): UseEventSeating {
  const ref = useRef<{ id: string; store: SeatingStore } | null>(null);
  if (!ref.current || ref.current.id !== event.id) ref.current = { id: event.id, store: createSeatingStore(event) };
  const store = ref.current.store;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return {
    ...state,
    togglePlace: store.togglePlace,
    setAreaQuantity: store.setAreaQuantity,
    setPlaceOption: store.setPlaceOption,
    setGuestPrice: store.setGuestPrice,
    clearPlaces: store.clearPlaces,
    reload: store.reload,
    checkout: store.checkout,
  };
}
