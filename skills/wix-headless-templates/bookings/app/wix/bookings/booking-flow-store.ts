// The whole booking state machine for one service as a framework-free store — the logic behind
// useBookingFlow, usable from React (useBookingFlow wraps it), from a static page's booking surface,
// from Vue/Svelte, or as the specification for a port: the display time zone (the site's setting),
// the availability window (day-grouped slots, week paging, optional staff filter, next availability),
// a course's seats and dates, a class's upcoming sessions, participants, the price choice of a
// service priced by an option, the payment choice, deposit choice, add-on selection, the
// schema-driven form (a phone field's country code included), the CTA state, and book(). All correctness (slot scheduleId vs
// eventId vs a course's schedule, ANY_RESOURCE, the slot's location, formSubmission, payment option,
// checkout-or-place) lives in the data layer; this store orchestrates. A late response from a
// superseded window is dropped. One store per booking surface: createBookingFlowStore(service).
import {
  bookService,
  fetchAddOnGroups,
  fetchBookingForm,
  fetchBookingsSettings,
  fetchBusinessCountry,
  fetchCourseAvailability,
  fetchNextAvailableSlots,
  fetchOfferedDays,
  fetchPriceOption,
  fetchSessions,
  fetchSlots,
  resolveDisplayTimeZone,
} from "./booking";
import { ctaStateOf, isCourseEnded, isTooLateToBook } from "./services-core";
import { addressComplete, addressPartsForCountry, formSubmissionOf } from "./booking-address-core";
import { bookingFailedError, phoneViolationTargets, type BookingFailure } from "./booking-errors-core";
import { PHONE_ERROR_MESSAGE, defaultPhoneCountry, findPhoneCountry, phoneError, toInternationalPhone } from "../phone-core";
import {
  addOnsDuration,
  addOnsTotal,
  canSelectMore,
  durationAddOnIds,
  groupSlotsByDay,
  maxParticipants,
  showsNextAvailability,
  startOfDay,
  timeZoneLabel,
  withAddOnQuantity,
  type AddOnSelection,
  type BookingDay,
} from "./booking-core";
import type { AddOnGroup, BookingFormField, BookingResult, BookingsSettings, CourseAvailability, CtaState, PaymentChoice, PriceOption, ServiceDetail, Session, Slot, Weekday } from "./types";

export type { BookingDay, BookingFailure };

const WINDOW_DAYS = 7;
const RESOURCE_PARAM = "resource";

/** Everything a booking surface renders from. Read it with getState() or through a subscription. */
export interface BookingFlowState {
  /** Slots grouped by day, in order — [{ dayKey, dayLabel, slots }]. null while loading; [] for a COURSE (no slots). */
  days: BookingDay[] | null;
  /** The 7-day window start (a day boundary); page with nextWeek/prevWeek (prev clamps to today). */
  windowStart: Date;
  /** The next few bookable times beyond the window — what an empty week points at; null while loading, [] when none/not applicable. */
  nextAvailable: Slot[] | null;
  /** Staff filter — render a picker only when service.staff.length > 1. Seeded from `?resource=`. */
  staffId: string | undefined;
  selectedSlot: Slot | null;
  /** The IANA zone the shown times are in (the response's), and its label ("Eastern Time (EDT)"); null/"" until known. */
  timeZone: string | null;
  timeZoneLabel: string;
  /** Which zone is in use and whether the owner lets the visitor switch (setDisplayTimeZone). */
  displayTimeZone: "BUSINESS" | "CUSTOMER";
  customerCanChangeTimeZone: boolean;
  /** COURSE only: seats from its sessions (null while loading, once ended, or for other types). */
  course: CourseAvailability | null;
  /** COURSE only: its last session is over (or it has none), by the visitor's clock. */
  courseEnded: boolean;
  /** Weekdays a class/course meets ("MONDAY"…), from its recurring sessions; [] for appointments or until loaded. */
  offeredDays: Weekday[];
  /** Upcoming sessions of a class (or a running course); null while loading, [] for appointments. */
  sessions: Session[] | null;
  hasMoreSessions: boolean;
  /** Seats in this booking and the most allowed (policy / capacity / seats left on the slot). */
  participants: number;
  maxParticipants: number;
  /** Deposit choice: true = pay the deposit now (the default when the service takes one); false = pay in full now. */
  payDeposit: boolean;
  /**
   * The option a VARIED-price service is priced by, with its choices and their prices; null when the
   * service has none (and until it loads). Render one control per choice (label and price).
   */
  priceOption: PriceOption | null;
  /** The chosen choice's id; null until the visitor picks. A service with a priceOption can't be booked without one. */
  priceChoiceId: string | null;
  /** The price to show beside the CTA: the chosen choice's price, else the service's (`priceFrom` says it is a minimum). */
  price: string;
  priceFrom: boolean;
  /** How the visitor pays: "ONLINE" (Wix checkout) or "OFFLINE" (in person). Offer the choice only when service.paymentOptions has both. */
  paymentOption: PaymentChoice;
  /** Add-on groups (empty unless service.hasAddOns), the selection (quantity by add-on id), and its totals. */
  addOnGroups: AddOnGroup[];
  addOns: AddOnSelection;
  /** Formatted extra price of the selected add-ons ("" when none). The selection is booked with the service and priced by the cart. */
  addOnsTotal: string;
  addOnsMinutes: number;
  /** Schema-driven form fields (never empty — contact basics fallback). */
  formFields: BookingFormField[];
  values: Record<string, string>;
  /** ADDRESS fields' values by target: { [sub]: value } (`country` an ISO-2 code). */
  addresses: Record<string, Record<string, string>>;
  /**
   * PHONE fields' country by target (ISO-2): the picker's value. Starts on the field's
   * `defaultCountry`, else the country of the site's default business location (applied when it
   * arrives, unless the visitor already typed a number or picked a country), else the region of
   * the visitor's locale, else "US"; a country outside the field's allowed countries is skipped. `values[target]` is the number as typed; book() sends
   * "+<country code><number>" (an empty optional phone is left out).
   */
  phoneCountries: Record<string, string>;
  /** A message to show under a field, by target: "Enter a valid phone number." for a phone number the form or Wix refused. Cleared when that field changes. */
  fieldErrors: Record<string, string>;
  /** book / requestToBook / viewCourse — the CTA's label and the confirmed copy follow it. */
  ctaState: CtaState;
  /** True when a bookable slot is selected (or the service is a bookable course), a price choice is made where the service has an option, and every required field has a value. Always false for a planOnly service. */
  canBook: boolean;
  booking: boolean;
  /** Set after a free/offline booking completes — the only REAL success signal. */
  confirmed: BookingResult | null;
  /**
   * The sentence for the visitor when something failed — render it as-is beside the CTA. After a
   * failed book() it is Wix's message for the server's code (slot taken, not enough spots, policy,
   * site not taking online bookings yet, …), never the raw error.
   */
  error: string | null;
  /** The server's code for the last failed book() ("SLOT_NOT_AVAILABLE", "UNKNOWN", …); null otherwise. Branch on it, show `error`. */
  errorCode: string | null;
  /** The last failed book() in full: code, message, and formViolations / fieldViolations when the server sent them. */
  bookingFailure: BookingFailure | null;
}

export interface BookingFlowStore {
  getState(): BookingFlowState;
  subscribe(listener: (state: BookingFlowState) => void): () => void;
  /** Load settings, the first window, next availability, sessions/seats, add-ons, and the form. Call once when mounted (a browser). */
  start(): void;
  /** Stop reacting; drop late responses. */
  stop(): void;
  nextWeek(): void;
  prevWeek(): void;
  /** Move the window to the week holding this day ("YYYY-MM-DD" — a nextAvailable slot's dayKey). */
  jumpTo(dayKey: string): void;
  setStaffId(id: string | undefined): void;
  /** Ignored for a non-bookable slot (full session, policy). */
  setSelectedSlot(slot: Slot | null): void;
  /** Only when customerCanChangeTimeZone; reloads the window in the other zone. */
  setDisplayTimeZone(zone: "BUSINESS" | "CUSTOMER"): void;
  setParticipants(n: number): void;
  /** Only meaningful when service.deposit?.fullUpfrontAllowed; otherwise the deposit is mandatory. */
  setPayDeposit(payDeposit: boolean): void;
  /** Pick a choice of priceOption by its id (null clears it). A staff choice also sets the staff filter; a duration choice reloads the times at that length. */
  setPriceChoice(id: string | null): void;
  /** One of service.paymentOptions; anything else is ignored. */
  setPaymentOption(option: PaymentChoice): void;
  toggleAddOn(id: string): void;
  setAddOnQuantity(id: string, quantity: number): void;
  /** Whether `groupId` accepts another distinct add-on. */
  canSelectMore(groupId: string): boolean;
  loadMoreSessions(): Promise<void>;
  setValue(target: string, value: string): void;
  /** One part of an ADDRESS field. Setting `country` recomputes the field's `addressParts` and drops parts the country lacks. */
  setAddressPart(target: string, sub: string, value: string): void;
  /** A PHONE field's country (ISO-2, one of the field's `allowedCountries` when it has them); anything else is ignored. */
  setPhoneCountry(target: string, iso2: string): void;
  /**
   * Books the selected slot (a course: the course). On "redirect" the browser is already navigating; otherwise `confirmed` is set.
   * Rejects with the refusal; its visitor message is in .error, its code in .errorCode. A phone number that fails the check, or
   * that Wix refuses, rejects with its message in .fieldErrors[target] instead (and .error stays null).
   */
  book(): Promise<BookingResult>;
}

const readResourceParam = (): string | undefined => {
  if (typeof window === "undefined") return undefined;
  try {
    return new URL(window.location.href).searchParams.get(RESOURCE_PARAM) || undefined;
  } catch {
    return undefined;
  }
};

export function createBookingFlowStore(service: ServiceDetail): BookingFlowStore {
  const isCourse = service.type === "COURSE";
  let windowStart = startOfDay(new Date());
  let staffId: string | undefined = readResourceParam();
  let slots: Slot[] | null = isCourse ? [] : null;
  let nextAvailable: Slot[] | null = showsNextAvailability(service) ? null : [];
  let selectedSlot: Slot | null = null;
  let settings: BookingsSettings = { displayTimeZone: "BUSINESS", customerCanChange: false };
  let requestZone: string | undefined; // what the requests send; undefined = the business zone
  let timeZone: string | null = null; // what the response says the times are in
  let course: CourseAvailability | null = null;
  let offeredDays: Weekday[] = service.offeredDays;
  let sessions: Session[] | null = service.type === "APPOINTMENT" ? [] : null;
  let sessionsCursor: string | null = null;
  let participants = 1;
  let payDeposit = !!service.deposit;
  let priceOption: PriceOption | null = null;
  let priceOptionSettled = service.rateType !== "VARIED"; // a VARIED service is not bookable until its option is known
  let priceChoiceId: string | null = null;
  let paymentOption: PaymentChoice = service.paymentOption;
  let addOnGroups: AddOnGroup[] = [];
  let addOns: AddOnSelection = {};
  let formFields: BookingFormField[] = [];
  let values: Record<string, string> = {};
  let addresses: Record<string, Record<string, string>> = {};
  let phoneCountries: Record<string, string> = {};
  let fieldErrors: Record<string, string> = {};
  const touched = new Set<string>(); // fields the visitor typed in or picked a phone country for
  let booking = false;
  let confirmed: BookingResult | null = null;
  let error: string | null = null;
  let bookingFailure: BookingFailure | null = null;
  let started = false;
  let generation = 0;
  const listeners = new Set<() => void>();
  let snapshot: BookingFlowState | null = null;
  const emit = () => {
    snapshot = null;
    for (const fn of listeners) fn();
  };

  const courseEnded = (): boolean => isCourseEnded(service.course);
  const ctaState = (): CtaState => ctaStateOf({ ...service, tooLateToBook: isTooLateToBook(service.bookingClosesAt) }, course?.full ?? false);
  const formComplete = () =>
    formFields.every((f) =>
      f.type === "ADDRESS" ? addressComplete(f, addresses[f.target]) : !f.required || (values[f.target] ?? "").trim().length > 0,
    );
  const zoneForBooking = () => timeZone ?? requestZone ?? undefined;
  const phoneTargets = () => formFields.filter((f) => f.type === "PHONE").map((f) => f.target);
  // The check before submit: a filled phone number must make a valid international number.
  const phoneErrors = (): Record<string, string> =>
    Object.fromEntries(formFields.filter((f) => f.type === "PHONE").flatMap((f) => {
      const message = phoneError(phoneCountries[f.target], values[f.target], f.allowedCountries);
      return message ? [[f.target, message]] : [];
    }));
  // What Create Booking gets: each phone as "+<country code><digits>"; a blank one is left out (Wix refuses "").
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
  const priceChoice = () => priceOption?.choices.find((c) => c.id === priceChoiceId) ?? null;
  // What changes a session's length: a DURATION choice, add-ons that add time. Sent with the availability request.
  const slotChoices = () => ({ durationMinutes: priceChoice()?.durationMinutes ?? null, addOnIds: durationAddOnIds(addOnGroups, addOns), addOnsMinutes: addOnsDuration(addOnGroups, addOns) });

  function getState(): BookingFlowState {
    if (snapshot) return snapshot;
    const cta = ctaState();
    const target = isCourse ? !courseEnded() && cta !== "viewCourse" && !!service.scheduleId : !!selectedSlot?.bookable;
    const choice = priceChoice();
    const priced = !service.planOnly && priceOptionSettled && (!priceOption || !!choice);
    snapshot = {
      days: slots === null ? null : groupSlotsByDay(slots),
      windowStart,
      nextAvailable,
      staffId,
      selectedSlot,
      timeZone,
      timeZoneLabel: timeZoneLabel(timeZone, selectedSlot ? new Date(selectedSlot.startLocal) : windowStart),
      displayTimeZone: settings.displayTimeZone,
      customerCanChangeTimeZone: settings.customerCanChange,
      course,
      courseEnded: courseEnded(),
      offeredDays,
      sessions,
      hasMoreSessions: !!sessionsCursor,
      participants,
      maxParticipants: maxParticipants(service, selectedSlot),
      payDeposit,
      priceOption,
      priceChoiceId: choice?.id ?? null,
      price: choice ? choice.price : service.price,
      priceFrom: choice ? false : service.priceFrom,
      paymentOption,
      addOnGroups,
      addOns,
      addOnsTotal: addOnsTotal(addOnGroups, addOns),
      addOnsMinutes: addOnsDuration(addOnGroups, addOns),
      formFields,
      values,
      addresses,
      phoneCountries,
      fieldErrors,
      ctaState: cta,
      canBook: target && priced && formComplete() && !booking,
      booking,
      confirmed,
      error,
      errorCode: bookingFailure?.code ?? null,
      bookingFailure,
    };
    return snapshot;
  }

  // The window, the staff filter, or the zone changed: clear the picker and load the slots for the new selection.
  function loadSlots(): void {
    if (!started || isCourse) return;
    const id = ++generation;
    slots = null;
    selectedSlot = null;
    emit();
    fetchSlots(service, { from: windowStart, days: WINDOW_DAYS, staffId, timeZone: requestZone, choices: slotChoices() })
      .then((page) => {
        if (!started || generation !== id) return; // superseded — drop it
        slots = page.slots;
        timeZone = page.timeZone ?? requestZone ?? null;
        emit();
      })
      .catch((e) => {
        if (!started || generation !== id) return;
        slots = [];
        error = e instanceof Error ? e.message : String(e);
        bookingFailure = null;
        emit();
      });
  }

  // Next availability follows the staff filter and the zone, not the window.
  function loadNextAvailable(): void {
    if (!started || !showsNextAvailability(service)) return;
    const id = generation;
    nextAvailable = null;
    fetchNextAvailableSlots(service, { staffId, timeZone: requestZone })
      .then((page) => {
        if (!started || generation !== id) return;
        nextAvailable = page.slots;
        emit();
      })
      .catch(() => {
        if (!started || generation !== id) return;
        nextAvailable = [];
        emit();
      });
  }

  // Sessions: a class always, a course while it still runs, never an appointment.
  function loadSessions(): void {
    const scheduleId = service.scheduleId;
    if (!started || !scheduleId || service.type === "APPOINTMENT" || (isCourse && courseEnded())) {
      sessions = sessions ?? [];
      return;
    }
    const id = generation;
    fetchSessions(scheduleId, { timeZone: requestZone }).then((page) => {
      if (!started || generation !== id) return;
      sessions = page.sessions;
      sessionsCursor = page.nextCursor;
      emit();
    });
  }

  // The recurring sessions: the weekdays a class/course meets, and a course's seats.
  function loadSchedule(): void {
    if (!started || service.type === "APPOINTMENT" || !service.scheduleId) return;
    const id = generation;
    const scheduleId = service.scheduleId;
    fetchOfferedDays([scheduleId], requestZone).then((days) => {
      if (!started || generation !== id) return;
      offeredDays = days[scheduleId] ?? offeredDays;
      emit();
    });
    if (!isCourse) return;
    fetchCourseAvailability(service, requestZone).then((c) => {
      if (!started || generation !== id) return;
      course = c;
      timeZone = timeZone ?? requestZone ?? null;
      emit();
    });
  }

  // An add-on that adds time changes which times fit: reload them (the chosen time is dropped).
  function setAddOns(next: AddOnSelection): void {
    const before = addOnsDuration(addOnGroups, addOns);
    addOns = next;
    if (!isCourse && service.type === "APPOINTMENT" && addOnsDuration(addOnGroups, addOns) !== before) loadSlots();
    else emit();
  }

  function loadForZone(): void {
    loadSlots();
    loadNextAvailable();
    loadSessions();
    loadSchedule();
    emit();
  }

  return {
    getState,
    subscribe(fn) {
      const listener = (): void => { try { fn(getState()); } catch (e) { console.error("booking-flow-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      // The zone policy first: everything time-related is requested in the zone the owner chose.
      fetchBookingsSettings().then((s) => {
        if (!started) return;
        settings = s;
        requestZone = resolveDisplayTimeZone(s);
        loadForZone();
      });
      // When the business's country arrives, a phone field the visitor hasn't touched takes the country
      // the shared rule picks from its own default, that country and its allowed countries. The form
      // doesn't wait for it.
      const businessCountry = fetchBusinessCountry();
      fetchBookingForm(service.formId, service.id).then((f) => {
        if (!started) return;
        formFields = f;
        for (const field of f) {
          if (field.type === "ADDRESS" && field.defaultCountry && !addresses[field.target]?.country) {
            addresses = { ...addresses, [field.target]: { ...addresses[field.target], country: field.defaultCountry } };
          }
          if (field.type === "PHONE" && !phoneCountries[field.target]) {
            phoneCountries = { ...phoneCountries, [field.target]: defaultPhoneCountry({ fieldDefault: field.defaultCountry, allowed: field.allowedCountries }) };
          }
        }
        emit();
        businessCountry.then((country) => {
          if (!started || !country) return;
          for (const field of f) {
            if (field.type !== "PHONE" || touched.has(field.target)) continue;
            phoneCountries = { ...phoneCountries, [field.target]: defaultPhoneCountry({ fieldDefault: field.defaultCountry, businessCountry: country, allowed: field.allowedCountries }) };
          }
          emit();
        });
      });
      if (service.hasAddOns) fetchAddOnGroups(service.id).then((g) => { if (started) { addOnGroups = g; emit(); } });
      if (!priceOptionSettled) {
        // One retry, then the service stays unbookable with the error shown: booking without the
        // option would charge the default price.
        fetchPriceOption(service)
          .catch(() => fetchPriceOption(service))
          .then((option) => {
            if (!started) return;
            priceOption = option;
            priceOptionSettled = true;
            // A staff filter chosen before the option arrived (the ?resource= param) is that staff member's choice.
            if (option?.type === "STAFF_MEMBER" && staffId) priceChoiceId = option.choices.find((c) => c.staffId === staffId)?.id ?? null;
            emit();
          })
          .catch(() => {
            if (!started) return;
            error = "The prices couldn't be loaded. Reload the page to book.";
            bookingFailure = null;
            emit();
          });
      }
    },
    stop() {
      started = false;
      generation++;
    },
    nextWeek() {
      windowStart = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + WINDOW_DAYS);
      loadSlots();
    },
    prevWeek() {
      const today = startOfDay(new Date());
      const prev = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() - WINDOW_DAYS);
      windowStart = prev < today ? today : prev;
      loadSlots();
    },
    jumpTo(dayKey) {
      const day = new Date(`${dayKey}T12:00:00`);
      if (Number.isNaN(day.getTime())) return;
      const today = startOfDay(new Date());
      const target = startOfDay(day);
      windowStart = target < today ? today : target;
      loadSlots();
    },
    setStaffId(id) {
      if (id === staffId) return;
      staffId = id;
      // Priced by staff member: the staff filter and the price choice are one pick.
      if (priceOption?.type === "STAFF_MEMBER") priceChoiceId = priceOption.choices.find((c) => c.staffId === id)?.id ?? null;
      loadSlots();
      loadNextAvailable();
    },
    setSelectedSlot(slot) {
      if (slot && !slot.bookable) return;
      selectedSlot = slot;
      participants = Math.min(participants, maxParticipants(service, slot));
      emit();
    },
    setDisplayTimeZone(zone) {
      if (!settings.customerCanChange || zone === settings.displayTimeZone) return;
      settings = { ...settings, displayTimeZone: zone };
      requestZone = resolveDisplayTimeZone(settings);
      timeZone = null;
      generation++;
      loadForZone();
    },
    setParticipants(n) {
      participants = Math.max(1, Math.min(Math.floor(n) || 1, maxParticipants(service, selectedSlot)));
      emit();
    },
    setPayDeposit(v) {
      if (!service.deposit) return;
      payDeposit = service.deposit.fullUpfrontAllowed ? v : true;
      emit();
    },
    setPriceChoice(id) {
      const next = id ? (priceOption?.choices.find((c) => c.id === id) ?? null) : null;
      if ((next?.id ?? null) === priceChoiceId) return;
      const lengthChanged = (next?.durationMinutes ?? null) !== (priceChoice()?.durationMinutes ?? null);
      priceChoiceId = next?.id ?? null;
      if (priceOption?.type === "STAFF_MEMBER" && (next?.staffId ?? undefined) !== staffId) {
        staffId = next?.staffId ?? undefined;
        loadSlots();
        loadNextAvailable();
      } else if (lengthChanged) {
        loadSlots(); // the times are for the chosen length
      } else {
        emit();
      }
    },
    setPaymentOption(option) {
      if (!service.paymentOptions.includes(option) || option === paymentOption) return;
      paymentOption = option;
      emit();
    },
    toggleAddOn(id) {
      setAddOns(withAddOnQuantity(addOnGroups, addOns, id, addOns[id] > 0 ? 0 : 1));
    },
    setAddOnQuantity(id, quantity) {
      setAddOns(withAddOnQuantity(addOnGroups, addOns, id, quantity));
    },
    canSelectMore(groupId) {
      const group = addOnGroups.find((g) => g.id === groupId);
      return group ? canSelectMore(group, addOns, addOnGroups) : false;
    },
    async loadMoreSessions() {
      if (!started || !sessionsCursor || !service.scheduleId) return;
      const id = generation;
      const cursor = sessionsCursor;
      sessionsCursor = null;
      emit();
      const page = await fetchSessions(service.scheduleId, { cursor, timeZone: requestZone });
      if (!started || generation !== id) return;
      sessions = [...(sessions ?? []), ...page.sessions];
      sessionsCursor = page.nextCursor;
      emit();
    },
    setValue(target, value) {
      values = { ...values, [target]: value };
      touched.add(target);
      withoutFieldError(target);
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
    setAddressPart(target, sub, value) {
      let address = { ...addresses[target], [sub]: value };
      if (sub === "country") {
        formFields = formFields.map((f) =>
          f.target === target && f.type === "ADDRESS" && f.addressOverrides
            ? { ...f, addressParts: addressPartsForCountry(value || undefined, f.addressOverrides, f.required) }
            : f,
        );
        const parts = formFields.find((f) => f.target === target)?.addressParts ?? [];
        address = Object.fromEntries(Object.entries(address).filter(([k]) => parts.some((p) => p.sub === k)));
      }
      addresses = { ...addresses, [target]: address };
      emit();
    },
    async book() {
      if (!isCourse && !selectedSlot) throw new Error("Pick a time first.");
      if (isCourse && ctaState() === "viewCourse") throw new Error("This course can't be booked anymore.");
      if (service.planOnly) throw new Error("This service is booked with a membership plan.");
      if (!priceOptionSettled) throw new Error("The prices couldn't be loaded. Reload the page to book.");
      if (priceOption && !priceChoice()) throw new Error("Choose an option first.");
      const invalid = phoneErrors();
      if (Object.keys(invalid).length) {
        fieldErrors = { ...fieldErrors, ...invalid };
        error = null;
        bookingFailure = null;
        emit();
        throw new Error(PHONE_ERROR_MESSAGE);
      }
      booking = true;
      error = null;
      bookingFailure = null;
      fieldErrors = {};
      emit();
      try {
        const result = await bookService(service, isCourse ? null : selectedSlot, formSubmissionOf(formFields, submittedValues(), addresses), {
          staffId,
          timeZone: zoneForBooking(),
          participants,
          depositSelected: service.deposit?.fullUpfrontAllowed ? payDeposit : undefined,
          priceChoice: priceChoice(),
          priceOption,
          addOnGroups,
          addOns,
          paymentOption,
        });
        if (result.kind === "redirect") {
          window.location.href = result.url;
        } else {
          confirmed = result;
        }
        return result;
      } catch (e) {
        // bookService already maps and logs; a raw error from another transport is mapped and logged here.
        bookingFailure = bookingFailedError(e, service).failure;
        // Wix refused a phone number: say so under that field, not as the general error.
        const phones = phoneViolationTargets(bookingFailure, phoneTargets());
        if (phones.length) {
          fieldErrors = { ...fieldErrors, ...Object.fromEntries(phones.map((t) => [t, PHONE_ERROR_MESSAGE])) };
          error = null;
        } else {
          error = bookingFailure.message;
        }
        throw e;
      } finally {
        booking = false;
        emit();
      }
    },
  };
}
