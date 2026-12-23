// React binding of the booking-flow store (wix/bookings/booking-flow-store.ts) — the whole booking
// state machine for one service lives there, framework-free: the display zone, the availability
// window (day-grouped slots, week paging, the active day, staff, staff-gender and location filters, next
// availability; the picks mirrored to ?date= ?time= ?resource= ?location=), a course's seats, a
// class's sessions, participants, the price choice (or the price a rule gives the slot), the payment choice, deposit choice, add-ons, the schema-driven form, the CTA state,
// book() — or addToCart() into the visitor's current cart and checkoutCart() — the booking summary and the promo-code choice,
// and, with the members solution on the site, the member's plan rows (pay with a plan, "Buy plan & book"), an already-booked
// notice, and rescheduling a booking (`?bookingId=`). Call refreshMember() when the members session changes (after a login).
// All correctness lives in the data layer; you own how it looks. Mount the surface client-only: availability is timezone/session-specific.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createBookingFlowStore, type BookingFlowState, type BookingFlowStore } from "../../wix/bookings/booking-flow-store";
import type { ServiceDetail } from "../../wix/bookings/types";

export type UseBookingFlow = BookingFlowState &
  Pick<
    BookingFlowStore,
    | "nextWeek"
    | "prevWeek"
    | "jumpTo"
    | "pickDay"
    | "setStaffId"
    | "setRequestedGender"
    | "setLocationId"
    | "setSelectedSlot"
    | "setDisplayTimeZone"
    | "setParticipants"
    | "setPayDeposit"
    | "setPriceChoice"
    | "setPaymentOption"
    | "toggleAddOn"
    | "setAddOnQuantity"
    | "canSelectMore"
    | "loadMoreSessions"
    | "setValue"
    | "toggleListValue"
    | "setAddressPart"
    | "setPhoneCountry"
    | "book"
    | "addToCart"
    | "checkoutCart"
    | "setWantsPromoCode"
    | "refreshMember"
    | "setPlanChoice"
    | "dismissAlreadyBooked"
    | "goBackFromAlreadyBooked"
    | "confirmReschedule"
  >;

export function useBookingFlow(service: ServiceDetail): UseBookingFlow {
  const ref = useRef<{ serviceId: string; store: BookingFlowStore } | null>(null);
  if (!ref.current || ref.current.serviceId !== service.id) ref.current = { serviceId: service.id, store: createBookingFlowStore(service) };
  const store = ref.current.store;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return {
    ...state,
    nextWeek: store.nextWeek,
    prevWeek: store.prevWeek,
    jumpTo: store.jumpTo,
    pickDay: store.pickDay,
    setStaffId: store.setStaffId,
    setRequestedGender: store.setRequestedGender,
    setLocationId: store.setLocationId,
    setSelectedSlot: store.setSelectedSlot,
    setDisplayTimeZone: store.setDisplayTimeZone,
    setParticipants: store.setParticipants,
    setPayDeposit: store.setPayDeposit,
    setPriceChoice: store.setPriceChoice,
    setPaymentOption: store.setPaymentOption,
    toggleAddOn: store.toggleAddOn,
    setAddOnQuantity: store.setAddOnQuantity,
    canSelectMore: store.canSelectMore,
    loadMoreSessions: store.loadMoreSessions,
    setValue: store.setValue,
    toggleListValue: store.toggleListValue,
    setAddressPart: store.setAddressPart,
    setPhoneCountry: store.setPhoneCountry,
    book: store.book,
    addToCart: store.addToCart,
    checkoutCart: store.checkoutCart,
    setWantsPromoCode: store.setWantsPromoCode,
    refreshMember: store.refreshMember,
    setPlanChoice: store.setPlanChoice,
    dismissAlreadyBooked: store.dismissAlreadyBooked,
    goBackFromAlreadyBooked: store.goBackFromAlreadyBooked,
    confirmReschedule: store.confirmReschedule,
  };
}
