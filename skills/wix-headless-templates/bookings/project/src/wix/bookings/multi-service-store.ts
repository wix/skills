// Multi-service appointments as a framework-free store — the logic behind useMultiServiceBooking,
// usable from React, a static page, or another framework. A page that mounts it offers several
// appointments in one visit: mounting it IS the owner's wish (the brief asked for back-to-back
// treatments). The owner's Bookings setting (multi-service appointments) is read and reported
// (`ownerSettingOn`), never a gate: no public API can switch it on, and the visitor's calls (List
// Multi Service Availability Time Slots, Create Multi Service Booking) answer without it. The
// visitor picks up to five appointment services, a location they all share, optionally a staff member for each, and one
// time when they fit back to back; each service is paid its own way (online or in person, where it
// offers both); one booking form; then every booking is made at once, all or none, and checked out in
// one cart. Add-ons are not offered here. The rules live in multi-service-core; this store orchestrates.
// One store per surface: createMultiServiceStore().
import { fetchBookingForm, fetchBookingsSettings, fetchBusinessCountry, resolveDisplayTimeZone } from "./booking";
import { bookMultiService, fetchMultiServiceSlots } from "./multi-service";
import { MULTI_SERVICE_MAX, groupByDay, multiServiceRefusal, sharedLocationOf } from "./multi-service-core";
import { dayLabel, startOfDay, timeZoneLabel } from "./booking-core";
import { addressPartsForCountry, fieldComplete, formSubmissionOf } from "./booking-address-core";
import { bookingFailedError, phoneViolationTargets, type BookingFailure } from "./booking-errors-core";
import { PHONE_ERROR_MESSAGE, defaultPhoneCountry, findPhoneCountry, phoneError, toInternationalPhone } from "../phone-core";
import type { BookingFormField, BookingResult, MultiServiceSlot, PaymentChoice, ServiceDetail, ServiceLocation } from "./types";

const WINDOW_DAYS = 7;

/** The entries of `byTarget` whose field is in `targets`. */
function onlyTargets<T>(byTarget: Record<string, T>, targets: Set<string>): Record<string, T> {
  return Object.fromEntries(Object.entries(byTarget).filter(([t]) => targets.has(t)));
}

/** Everything a multi-service surface renders from. */
export interface MultiServiceState {
  /**
   * The owner's Bookings setting "multi-service appointments" (information, not a gate): true when on,
   * false when off or unread, null while the settings load. The surface works either way.
   */
  ownerSettingOn: boolean | null;
  /** The services picked, in the order they are booked (back to back). */
  services: ServiceDetail[];
  maxServices: number;
  /** The business locations every picked service shares — a picker when there are two or more; `locationId` is the one booked (the first by default). [] when they are held without one (a site without business locations, or a location type they share, such as the customer's place). */
  locations: ServiceLocation[];
  locationId: string | undefined;
  /** The staff member named for each service (by index), null for any staff member. */
  staffIds: (string | null)[];
  /** The times the services fit back to back, by day; null while loading; [] until two services are picked. */
  days: { dayKey: string; dayLabel: string; slots: MultiServiceSlot[] }[] | null;
  /** The 7-day window start; page with nextWeek/prevWeek (prev clamps to today). */
  windowStart: Date;
  selectedSlot: MultiServiceSlot | null;
  /** The zone the times are in (the response's) and its label; null/"" until known. */
  timeZone: string | null;
  timeZoneLabel: string;
  /** How each service is paid (by index): its own option, or the visitor's pick where service.paymentOptions has both. */
  payments: PaymentChoice[];
  /** The booking form (the first service's), and its values, like the booking flow's. A new first service: nothing books until its form arrives, and answers to fields it lacks are dropped. */
  formFields: BookingFormField[];
  values: Record<string, string>;
  lists: Record<string, string[]>;
  addresses: Record<string, Record<string, string>>;
  phoneCountries: Record<string, string>;
  fieldErrors: Record<string, string>;
  /** Two or more services, a bookable time, the first service's form loaded and every required field filled. */
  canBook: boolean;
  booking: boolean;
  /** Set once a free / pay-in-person booking completes; a paid one navigates to the Wix checkout instead. */
  confirmed: BookingResult | null;
  /** The visitor's sentence for the last failure (a refused add, a failed read or booking); null otherwise. */
  error: string | null;
  errorCode: string | null;
  bookingFailure: BookingFailure | null;
}

export interface MultiServiceStore {
  getState(): MultiServiceState;
  subscribe(listener: (state: MultiServiceState) => void): () => void;
  /** Read the settings (the display zone, and `ownerSettingOn`) and the business country. Call once when mounted (a browser). */
  start(): void;
  stop(): void;
  /** Why this service can't be added now (another type, a group appointment, a price set by a choice, the limit, no shared location); null when it can. */
  refusalFor(service: ServiceDetail): string | null;
  /** Add a service at the end; false (with `error` set) when refusalFor says no. */
  addService(service: ServiceDetail): boolean;
  removeService(index: number): void;
  /** One of `locations` by id; reloads the times. */
  setLocationId(id: string): void;
  /** A staff member of service `index` (one of its `staff`), or null for anyone; reloads the times. */
  setStaffId(index: number, id: string | null): void;
  nextWeek(): void;
  prevWeek(): void;
  /** Ignored for a non-bookable time. */
  setSelectedSlot(slot: MultiServiceSlot | null): void;
  /** One of services[index].paymentOptions. */
  setPaymentOption(index: number, option: PaymentChoice): void;
  setValue(target: string, value: string): void;
  toggleListValue(target: string, value: string): void;
  setAddressPart(target: string, sub: string, value: string): void;
  setPhoneCountry(target: string, iso2: string): void;
  /** Book every service, all or none. On "redirect" the browser is already navigating; otherwise `confirmed` is set. Rejects with `.error` set. */
  book(): Promise<BookingResult>;
}

export interface MultiServiceStoreOptions {
  /** At most this many services (default and cap: MULTI_SERVICE_MAX, 5). */
  maxServices?: number;
}

export function createMultiServiceStore({ maxServices = MULTI_SERVICE_MAX }: MultiServiceStoreOptions = {}): MultiServiceStore {
  const max = Math.max(2, Math.min(Math.floor(maxServices) || MULTI_SERVICE_MAX, MULTI_SERVICE_MAX));
  let ownerSettingOn: boolean | null = null;
  let services: ServiceDetail[] = [];
  let locationId: string | undefined;
  let staffIds: (string | null)[] = [];
  let payments: PaymentChoice[] = [];
  let windowStart = startOfDay(new Date());
  let slots: MultiServiceSlot[] | null = [];
  let selectedSlot: MultiServiceSlot | null = null;
  let requestZone: string | undefined;
  let timeZone: string | null = null;
  let formFields: BookingFormField[] = [];
  let formFor: string | null = null; // the service whose form is loaded (or loading)
  let formReady = false; // the form of the current first service arrived: until then nothing books
  let values: Record<string, string> = {};
  let lists: Record<string, string[]> = {};
  let addresses: Record<string, Record<string, string>> = {};
  let phoneCountries: Record<string, string> = {};
  let fieldErrors: Record<string, string> = {};
  let businessCountry: string | null = null;
  const touched = new Set<string>();
  let booking = false;
  let confirmed: BookingResult | null = null;
  let error: string | null = null;
  let bookingFailure: BookingFailure | null = null;
  let started = false;
  let generation = 0;
  const listeners = new Set<() => void>();
  let snapshot: MultiServiceState | null = null;
  const emit = () => {
    snapshot = null;
    for (const fn of listeners) fn();
  };

  const shared = (): ServiceLocation[] => sharedLocationOf(services)?.locations ?? [];
  const formComplete = () => formFields.every((f) => fieldComplete(f, values, addresses, lists));
  const phoneTargets = () => formFields.filter((f) => f.type === "PHONE").map((f) => f.target);
  const phoneErrors = (): Record<string, string> =>
    Object.fromEntries(formFields.filter((f) => f.type === "PHONE").flatMap((f) => {
      const message = phoneError(phoneCountries[f.target], values[f.target], f.allowedCountries);
      return message ? [[f.target, message]] : [];
    }));
  // As the booking flow sends them: each phone as "+<country code><digits>", a blank one left out.
  const submittedValues = (): Record<string, string> => {
    const out = { ...values };
    for (const t of phoneTargets()) {
      if ((out[t] ?? "").trim()) out[t] = toInternationalPhone(phoneCountries[t], out[t]);
      else delete out[t];
    }
    return out;
  };
  const withoutFieldError = (target: string) => {
    if (!(target in fieldErrors)) return;
    const rest = { ...fieldErrors };
    delete rest[target];
    fieldErrors = rest;
  };
  const failWith = (message: string | null, failure: BookingFailure | null = null) => {
    error = message;
    bookingFailure = failure;
  };

  function getState(): MultiServiceState {
    if (snapshot) return snapshot;
    snapshot = {
      ownerSettingOn,
      services,
      maxServices: max,
      locations: shared(),
      locationId,
      staffIds,
      days: slots === null ? null : groupByDay(slots).map((d) => ({ ...d, dayLabel: dayLabel(d.dayKey) })),
      windowStart,
      selectedSlot,
      timeZone,
      timeZoneLabel: timeZoneLabel(timeZone, selectedSlot ? new Date(selectedSlot.startLocal) : windowStart),
      payments,
      formFields,
      values,
      lists,
      addresses,
      phoneCountries,
      fieldErrors,
      canBook: services.length >= 2 && !!selectedSlot?.bookable && formReady && formComplete() && !booking,
      booking,
      confirmed,
      error,
      errorCode: bookingFailure?.code ?? null,
      bookingFailure,
    };
    return snapshot;
  }

  // The times for the services, location, staff and window: two services at least; a late answer for an older pick is dropped.
  function loadSlots(): void {
    const id = ++generation;
    selectedSlot = null;
    if (!started || services.length < 2) {
      slots = [];
      emit();
      return;
    }
    slots = null;
    emit();
    const locationType = sharedLocationOf(services)?.type ?? "BUSINESS";
    const entries = services.map((s, i) => ({ serviceId: s.id, staffId: staffIds[i] }));
    const request = { from: windowStart, days: WINDOW_DAYS, locationId, locationType, timeZone: requestZone };
    // Live sites differ on the business location id: a real location needs it (without it the answer is
    // empty), while the placeholder id a site without locations gives its services answers empty with it.
    // So an empty week at the one shared location is asked again without the id; with several, the
    // visitor's pick stands.
    fetchMultiServiceSlots(entries, request)
      .then((page) =>
        page.slots.length || !request.locationId || shared().length > 1 || !started || generation !== id
          ? page
          : fetchMultiServiceSlots(entries, { ...request, locationId: undefined }),
      )
      .then((page) => {
        if (!started || generation !== id) return;
        slots = page.slots;
        timeZone = page.timeZone ?? requestZone ?? null;
        emit();
      })
      .catch((e) => {
        if (!started || generation !== id) return;
        slots = [];
        failWith(bookingFailedError(e, services[0] ?? {}).message);
        emit();
      });
  }

  // The form of the first service, when it changes; a phone field starts on its own country, then the business's.
  // Until the new form arrives nothing books (the old form's fields would go out); then the answers to
  // fields the new form doesn't have are dropped, and the ones it shares (an email, say) are kept.
  function loadForm(): void {
    const first = services[0];
    if (!started || !first || formFor === first.id) return;
    formFor = first.id;
    formReady = false;
    fetchBookingForm(first.formId, first.id).then((fields) => {
      if (!started || formFor !== first.id) return;
      const targets = new Set(fields.map((f) => f.target));
      values = onlyTargets(values, targets);
      lists = onlyTargets(lists, targets);
      addresses = onlyTargets(addresses, targets);
      phoneCountries = onlyTargets(phoneCountries, targets);
      fieldErrors = onlyTargets(fieldErrors, targets);
      for (const t of [...touched]) if (!targets.has(t)) touched.delete(t);
      formFields = fields;
      formReady = true;
      for (const field of fields) {
        if (field.type === "ADDRESS" && field.defaultCountry && !addresses[field.target]?.country) {
          addresses = { ...addresses, [field.target]: { ...addresses[field.target], country: field.defaultCountry } };
        }
        if (field.type === "PHONE" && !touched.has(field.target)) {
          phoneCountries = { ...phoneCountries, [field.target]: defaultPhoneCountry({ fieldDefault: field.defaultCountry, businessCountry: businessCountry ?? undefined, allowed: field.allowedCountries }) };
        }
      }
      emit();
    });
  }

  // The services changed: the location stays when they all still share it, else the first shared one.
  function servicesChanged(): void {
    const locs = shared();
    if (!locs.some((l) => l.id === locationId)) locationId = locs[0]?.id ?? undefined;
    confirmed = null;
    loadForm();
    loadSlots();
  }

  function moveWindow(start: Date): void {
    const today = startOfDay(new Date());
    windowStart = start < today ? today : start;
    loadSlots();
  }

  return {
    getState,
    subscribe(fn) {
      const listener = (): void => { try { fn(getState()); } catch (e) { console.error("multi-service-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      fetchBookingsSettings().then((s) => {
        if (!started) return;
        ownerSettingOn = s.multiServiceAppointments === true;
        requestZone = resolveDisplayTimeZone(s);
        loadSlots();
      });
      fetchBusinessCountry().then((country) => {
        if (!started || !country) return;
        businessCountry = country;
        for (const field of formFields) {
          if (field.type !== "PHONE" || touched.has(field.target)) continue;
          phoneCountries = { ...phoneCountries, [field.target]: defaultPhoneCountry({ fieldDefault: field.defaultCountry, businessCountry: country, allowed: field.allowedCountries }) };
        }
        emit();
      });
      loadForm();
    },
    stop() {
      started = false;
      generation++;
    },
    refusalFor(service) {
      return multiServiceRefusal(services, service, max);
    },
    addService(service) {
      const refusal = multiServiceRefusal(services, service, max);
      if (refusal) {
        failWith(refusal);
        emit();
        return false;
      }
      failWith(null);
      services = [...services, service];
      staffIds = [...staffIds, null];
      payments = [...payments, service.paymentOption];
      servicesChanged();
      return true;
    },
    removeService(index) {
      if (index < 0 || index >= services.length) return;
      services = services.filter((_, i) => i !== index);
      staffIds = staffIds.filter((_, i) => i !== index);
      payments = payments.filter((_, i) => i !== index);
      failWith(null);
      servicesChanged();
    },
    setLocationId(id) {
      if (id === locationId || !shared().some((l) => l.id === id)) return;
      locationId = id;
      loadSlots();
    },
    setStaffId(index, id) {
      const service = services[index];
      if (!service || (id !== null && !service.staff.some((m) => m.id === id)) || staffIds[index] === id) return;
      staffIds = staffIds.map((s, i) => (i === index ? id : s));
      loadSlots();
    },
    nextWeek() {
      moveWindow(new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + WINDOW_DAYS));
    },
    prevWeek() {
      moveWindow(new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() - WINDOW_DAYS));
    },
    setSelectedSlot(slot) {
      if (slot && !slot.bookable) return;
      selectedSlot = slot;
      emit();
    },
    setPaymentOption(index, option) {
      const service = services[index];
      if (!service || !service.paymentOptions.includes(option) || payments[index] === option) return;
      payments = payments.map((p, i) => (i === index ? option : p));
      emit();
    },
    setValue(target, value) {
      values = { ...values, [target]: value };
      touched.add(target);
      withoutFieldError(target);
      emit();
    },
    toggleListValue(target, value) {
      const field = formFields.find((f) => f.target === target && f.type === "ARRAY");
      if (!field || !(field.options ?? []).some((o) => o.value === value)) return;
      const current = lists[target] ?? [];
      lists = { ...lists, [target]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] };
      touched.add(target);
      emit();
    },
    setAddressPart(target, sub, value) {
      let address = { ...addresses[target], [sub]: value };
      if (sub === "country") {
        formFields = formFields.map((f) =>
          f.target === target && f.type === "ADDRESS" && f.addressOverrides ? { ...f, addressParts: addressPartsForCountry(value || undefined, f.addressOverrides, f.required) } : f,
        );
        const parts = formFields.find((f) => f.target === target)?.addressParts ?? [];
        address = Object.fromEntries(Object.entries(address).filter(([k]) => parts.some((p) => p.sub === k)));
      }
      addresses = { ...addresses, [target]: address };
      emit();
    },
    setPhoneCountry(target, iso2) {
      const field = formFields.find((f) => f.target === target && f.type === "PHONE");
      const code = findPhoneCountry(iso2)?.iso2;
      if (!field || !code || (field.allowedCountries?.length && !field.allowedCountries.includes(code))) return;
      touched.add(target);
      if (phoneCountries[target] === code) return;
      phoneCountries = { ...phoneCountries, [target]: code };
      withoutFieldError(target);
      emit();
    },
    async book() {
      if (services.length < 2) throw new Error("Pick at least two services.");
      if (!selectedSlot) throw new Error("Pick a time first.");
      if (!formReady) throw new Error("The booking form is still loading — try again in a moment.");
      const invalid = phoneErrors();
      if (Object.keys(invalid).length) {
        fieldErrors = { ...fieldErrors, ...invalid };
        failWith(null);
        emit();
        throw new Error(PHONE_ERROR_MESSAGE);
      }
      booking = true;
      failWith(null);
      fieldErrors = {};
      emit();
      try {
        const result = await bookMultiService(services, selectedSlot, formSubmissionOf(formFields, submittedValues(), addresses, lists), {
          timeZone: timeZone ?? requestZone ?? undefined,
          picks: services.map((_, i) => ({ staffId: staffIds[i], paymentOption: payments[i] })),
        });
        if (result.kind === "redirect") window.location.href = result.url;
        else confirmed = result;
        return result;
      } catch (e) {
        const failure = bookingFailedError(e, services[0] ?? {}).failure;
        const phones = phoneViolationTargets(failure, phoneTargets());
        if (phones.length) {
          fieldErrors = { ...fieldErrors, ...Object.fromEntries(phones.map((t) => [t, PHONE_ERROR_MESSAGE])) };
          failWith(null, failure);
        } else {
          failWith(failure.message, failure);
        }
        throw e;
      } finally {
        booking = false;
        emit();
      }
    },
  };
}
