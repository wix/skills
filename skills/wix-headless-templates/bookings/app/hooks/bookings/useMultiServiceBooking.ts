// React binding of the multi-service store (wix/bookings/multi-service-store.ts): several appointment
// services booked back to back in one visit — the services picked (up to five), the location they all
// share, a staff member per service, the times they fit together, how each is paid, one booking form,
// and book() (all or none, one checkout) — lives there, framework-free. Mounting it offers it: the
// owner's Bookings setting is only reported (`ownerSettingOn`), never a gate. Mount it client-only.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createMultiServiceStore, type MultiServiceState, type MultiServiceStore, type MultiServiceStoreOptions } from "../../wix/bookings/multi-service-store";

export type UseMultiServiceBooking = MultiServiceState &
  Pick<
    MultiServiceStore,
    | "refusalFor"
    | "addService"
    | "removeService"
    | "setLocationId"
    | "setStaffId"
    | "nextWeek"
    | "prevWeek"
    | "setSelectedSlot"
    | "setPaymentOption"
    | "setValue"
    | "toggleListValue"
    | "setAddressPart"
    | "setPhoneCountry"
    | "book"
  >;

export function useMultiServiceBooking(options: MultiServiceStoreOptions = {}): UseMultiServiceBooking {
  const ref = useRef<MultiServiceStore | null>(null);
  if (!ref.current) ref.current = createMultiServiceStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return {
    ...state,
    refusalFor: store.refusalFor,
    addService: store.addService,
    removeService: store.removeService,
    setLocationId: store.setLocationId,
    setStaffId: store.setStaffId,
    nextWeek: store.nextWeek,
    prevWeek: store.prevWeek,
    setSelectedSlot: store.setSelectedSlot,
    setPaymentOption: store.setPaymentOption,
    setValue: store.setValue,
    toggleListValue: store.toggleListValue,
    setAddressPart: store.setAddressPart,
    setPhoneCountry: store.setPhoneCountry,
    book: store.book,
  };
}
