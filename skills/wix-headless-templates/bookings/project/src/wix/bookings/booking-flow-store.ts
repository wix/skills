// The whole booking state machine for one service as a framework-free store — the logic behind
// useBookingFlow, usable from React (useBookingFlow wraps it), from a static page's booking surface,
// from Vue/Svelte, or as the specification for a port: the display time zone (the site's setting),
// the availability window (day-grouped slots, week paging, optional staff filter, next availability),
// a course's seats and dates, a class's upcoming sessions, participants (capped by the seats the
// visitor's current cart already holds in the session; a group appointment's group size), the price
// choice of a service priced by an option (or Wix's preview of a price by number of participants), the payment choice, deposit choice, add-on selection, the
// schema-driven form (a phone field's country code included), the CTA state, book() — or addToCart(), which books into the
// visitor's current cart (one business location per cart, nothing that clashes with what it already holds) and checkoutCart()
// later — a booking summary, and the "I have a promo code" choice. All correctness (slot scheduleId vs
// eventId vs a course's schedule, ANY_RESOURCE, the slot's location, formSubmission, payment option,
// checkout-or-place) lives in the data layer; this store orchestrates. A late response from a
// superseded window is dropped. The visitor's picks live in the URL (`?date=`, `?time=`, `?resource=`,
// `?location=`, `?participants=`): the store opens on them and writes them back, so a link (and the
// return from a plan's own checkout) reopens the same choice. An
// appointment whose staff have public genders gets "any female / any male staff" for each gender its
// staff have (the owner's time-slots setting is not needed: Wix takes the gender without it). With the
// members solution on the site, a signed-in member (refreshMember() after a login) pays with a plan
// they own, a visitor or member can buy a plan and book with it ("Buy plan & book"), a class session
// or course the visitor already holds is said before booking it again, and `?bookingId=` turns the
// surface into rescheduling the member's booking. Without members everything stays visitor-only.
// One store per booking surface: createBookingFlowStore(service).
import {
  addBookingToCart,
  bookService,
  checkoutCurrentCart,
  fetchAddOnGroups,
  fetchBookingForm,
  fetchBookingsSettings,
  fetchBusinessCountry,
  fetchCartTotals,
  fetchCourseAvailability,
  fetchCurrentCart,
  fetchExistingBooking,
  fetchStaffGenders,
  fetchMember,
  fetchNextAvailableSlots,
  fetchOfferedDays,
  fetchOwnedPlans,
  fetchPlansToBuy,
  fetchRescheduledBooking,
  fetchServicePricing,
  fetchSessions,
  fetchSlots,
  previewParticipantsPrice,
  rescheduleBooking,
  resolveDisplayTimeZone,
  startPlanCheckout,
} from "./booking";
import { RESCHEDULE_MESSAGES, RESCHEDULE_PARAM, alreadyBookedOf, buyPlanRoute, planParticipantsCap, planPaymentRows, plansCoveringStart, rescheduleStatusOf, slotFitsReschedule } from "./booking-member-core";
import { businessLocationsOf, ctaStateOf, durationLabel, isCourseEnded, isTooLateToBook } from "./services-core";
import { CART_CONFLICT_MESSAGE, CART_NOTICE, bookingSummaryOf, cartConflict, promoCodeOffered, type CurrentCartBookings } from "./booking-cart-core";
import { addressPartsForCountry, fieldComplete, formSubmissionOf } from "./booking-address-core";
import { openCheckout, warmCheckout } from "../embedded-checkout/embedded-checkout";
import { BookingFailedError, UNKNOWN_BOOKING_ERROR, bookingFailedError, phoneViolationTargets, type BookingFailure } from "./booking-errors-core";
import { PHONE_ERROR_MESSAGE, defaultPhoneCountry, findPhoneCountry, phoneError, toInternationalPhone } from "../phone-core";
import {
  addOnsDuration,
  addOnsTotal,
  canSelectMore,
  dayLabel,
  durationAddOnIds,
  genderOptionsOf,
  groupSlotsByDay,
  instantOf,
  maxParticipants,
  parseDayParam,
  parseTimeParam,
  participantsPreviewInput,
  previewKey,
  previewedPrice,
  priceCoversOf,
  rulePriceFor,
  selectedAddOns,
  showsNextAvailability,
  slotAt,
  slotTime,
  slotsWithGender,
  spotsHeldInCart,
  isRequestedGenderRejected,
  staffOfGender,
  startOfDay,
  timeZoneLabel,
  toLocalDateString,
  withAddOnQuantity,
  type AddOnSelection,
  type BookingDay,
  type ParticipantsPreview,
  type ParticipantsPreviewInput,
  type StaffGender,
} from "./booking-core";
import type { AddedToCart, AddOnGroup, AlreadyBooked, PriceChoice, BookingFormField, BookingMember, BookingResult, BookingsSettings, BookingSummary, CartState, CartTotals, CourseAvailability, CtaState, OwnedPlan, PaymentChoice, PlanPaymentRow, PlanToBuy, PriceOption, PriceRule, RequestedGender, RescheduleState, ServiceDetail, ServiceLocation, Session, Slot, Weekday } from "./types";

export type { BookingDay, BookingFailure };

const WINDOW_DAYS = 7;
const RESOURCE_PARAM = "resource";
const LOCATION_PARAM = "location";
const DATE_PARAM = "date";
const TIME_PARAM = "time";
const PARTICIPANTS_PARAM = "participants";
const PLAN_PARAM = "plan";
// A site that refuses a gender (REQUESTED_GENDER_NOT_ALLOWED) refuses it on every request, so once Wix
// said so the gender is never sent again this visit, on every service's surface. The choice stays: the
// times are narrowed here to the ones a staff member of that gender can take, and the booking names
// that staff member (never with a gender).
let genderRefusedThisVisit = false;

// Wix's price previews, by service, staff member, slot and count, shared by every surface of the visit
// so the same question is asked once. A failed or empty answer is asked again next time.
const previewCache = new Map<string, Promise<ParticipantsPreview | null>>();
function loadPreview(input: ParticipantsPreviewInput): Promise<ParticipantsPreview | null> {
  const key = previewKey(input);
  let pending = previewCache.get(key);
  if (!pending) {
    pending = previewParticipantsPrice(input).catch(() => null);
    previewCache.set(key, pending);
    void pending.then((r) => { if (!r?.serviceChoices && !r?.total) previewCache.delete(key); });
  }
  return pending;
}

/** Everything a booking surface renders from. Read it with getState() or through a subscription. */
export interface BookingFlowState {
  /** Slots grouped by day, in order — [{ dayKey, dayLabel, slots }]. null while loading; [] for a COURSE (no slots). */
  days: BookingDay[] | null;
  /** The 7-day window start (a day boundary); page with nextWeek/prevWeek (prev clamps to today). */
  windowStart: Date;
  /** The next few bookable times beyond the window — what an empty week points at; null while loading, [] when none/not applicable. */
  nextAvailable: Slot[] | null;
  /**
   * The day the visitor is looking at ("YYYY-MM-DD"): from `?date=`, then pickDay / jumpTo / the
   * selected slot; null after week paging. Land the day strip on it when `days` holds it, else on the
   * first day with times.
   */
  activeDayKey: string | null;
  /** Staff filter — render a picker only when service.staff.length > 1. Seeded from `?resource=`. */
  staffId: string | undefined;
  /**
   * "Any female / any male staff member" — the choices to offer beside the staff filter ("ANY_FEMALE",
   * "ANY_MALE"): each gender at least one of the service's staff has (Query Staff Members, when the
   * business makes genders public), whatever the owner's time-slots setting says; [] for classes and
   * courses, for a service priced by staff member, and when no staff member's gender is known.
   * `requestedGender` is the pick, sent as `customerChoices.requestedGender` with "any staff". When
   * Wix refuses it (on the times, or only on the booking), the choice stays: the times are narrowed to the ones a staff member of that gender
   * can take, and the booking names that staff member instead (never both).
   */
  genderOptions: RequestedGender[];
  requestedGender: RequestedGender | null;
  /**
   * The business locations the service is offered at — render a location picker (with an "Any
   * location" choice) only when there are two or more. `locationId` is the chosen one (undefined =
   * every location); the times, next availability and a class's sessions follow it. Seeded from `?location=`
   * when the service is offered there.
   */
  locations: ServiceLocation[];
  locationId: string | undefined;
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
  /** Upcoming sessions of a class (or a running course) from a link's `?date=`, else from today; null while loading, [] for appointments. */
  sessions: Session[] | null;
  hasMoreSessions: boolean;
  /**
   * Seats in this booking, and the fewest and most allowed. `maxParticipants`: the participants
   * policy (else the capacity; a group appointment's largest group), never more than the seats left
   * on the selected slot (a course: its seats left) less the seats this visitor's current cart already
   * holds in the same session, nor more than a picked owned plan pays for (its credits; one for an
   * unlimited plan). `minParticipants`: a group appointment's smallest group, else 1.
   * Render a participants control only when `maxParticipants > 1` (a one-to-one appointment never
   * has one). When the slot has fewer seats than `minParticipants`, `canBook` stays false.
   */
  participants: number;
  minParticipants: number;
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
  /**
   * How a VARIED service is priced when there is nothing to pick: by the slot's location (LOCATION)
   * or by when it starts (DATE_TIME); null otherwise. Its choices are the prices to list ("Downtown
   * · $90"); `price` follows the selected slot.
   */
  priceRule: PriceRule | null;
  /**
   * The price to show beside the CTA: the chosen choice's price; for a service priced by rule, the
   * price the selected slot gets (or, with no slot yet, the chosen location's; a DATE_TIME price only
   * while the times show in the business zone, where Wix evaluates it); for a service priced by
   * number of participants, the total Wix previewed for `participants` once a slot is picked (a
   * course needs none); else the service's (`priceFrom` says it is a minimum). Priced by number of
   * participants, until Wix's preview answers for the count and the time (no time picked, the preview
   * pending, or refused) it is the service's lowest price with `priceFrom` true and `priceCovers`
   * "person" (a range's price is per participant) — never a price for the group.
   */
  price: string;
  priceFrom: boolean;
  /** A price by number of participants is being previewed for the current count and slot; `price` is the From price meanwhile. */
  pricePending: boolean;
  /**
   * What `price` is charged for: "person" — each participant (a class, a course, a one-to-one
   * appointment, a group-size price before its preview); "booking" — the whole booking: a group
   * appointment's one price for the session (a CUSTOM choice there is still per person), or a total
   * Wix previewed for the count.
   */
  priceCovers: "person" | "booking";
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
  /** Text values by target; a BOOLEAN field's is "true" when ticked, else "". */
  values: Record<string, string>;
  /** ARRAY fields' chosen option values by target (toggleListValue). */
  lists: Record<string, string[]>;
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
  /**
   * book / requestToBook — the CTA's label and the confirmed copy follow it. Nothing books in the
   * others: viewCourse (full or too late), bookingNotOpenYet (show "Booking opens" with
   * service.bookingOpensAt), notBookableOnline (online booking is off: say how to book instead).
   */
  ctaState: CtaState;
  /** True when a bookable slot is selected (or the service is a bookable course), a price choice is made where the service has an option, and every required field has a value. A planOnly service needs a plan row picked. Always false when ctaState is not book or requestToBook, while a member's already-booked step waits (or its check is in flight), and while rescheduling. */
  canBook: boolean;
  booking: boolean;
  /** Set after a free/offline booking completes — the only REAL success signal. */
  confirmed: BookingResult | null;
  /**
   * The visitor's current cart: its lines (`count`, of any app), how many are bookings, and Wix's
   * calculated totals once it holds bookings. Read on start() and again after addToCart().
   */
  cart: CartState;
  /** "We'll use the info you provided for existing bookings in your cart." while the cart holds bookings; "" otherwise. Show it near the form. */
  cartNotice: string;
  /**
   * The selection clashes with the cart: an appointment with the same named staff member at an
   * overlapping time, or a class session or course the cart's own seats already fill. The sentence
   * to show ("You already have this session in your cart…"); null otherwise. canBook and canAddToCart stay false while set.
   */
  cartConflict: string | null;
  /** addToCart() would run: canBook, and nothing was added for this selection yet. Offer "Add to cart" beside the CTA. */
  canAddToCart: boolean;
  addingToCart: boolean;
  /**
   * Set once addToCart() put the booking in the cart: let the visitor choose — checkoutCart() (pay the
   * whole cart at the Wix checkout) or keep browsing (another service, another time). Picking another
   * time clears it.
   */
  addedToCart: AddedToCart | null;
  /**
   * Offer an "I have a promo code" checkbox: a priced service paid in person (OFFLINE, no plan row
   * picked), with no bookings in the cart and no cancellation-fee or save-card policy — the cases that would skip the checkout
   * page. `wantsPromoCode` is the tick (setWantsPromoCode); when ticked, book() goes through the Wix
   * checkout page, where the code is entered. Say so under the box ("You'll be able to add your promo code on the checkout page.").
   */
  promoCodeOffered: boolean;
  wantsPromoCode: boolean;
  /**
   * What is being booked, for a summary beside the form: service, date and time, location, staff,
   * duration, add-on lines, the price (struck pre-discount price and discount name when one
   * applies), the selection's subtotal and what is paid now or later, and `cartTotals` (Wix's
   * calculation of the visitor's current cart, tax included) once the cart holds bookings.
   */
  summary: BookingSummary;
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
  /**
   * The signed-in member ({ memberId, contactId }); null for a visitor and until checked
   * (`memberChecked`). Read on start() — call refreshMember() after the members solution's login or logout.
   */
  member: BookingMember | null;
  memberChecked: boolean;
  /**
   * The payment rows plans make, to render beside the service's own ("Pay online" / "Pay in person"):
   * "Pay with <plan>" for each plan the member owns that covers the booking and still runs when it starts (unlimited first, then the
   * soonest to end; disabled with `disabledReason` when it can't pay for the participants), then —
   * only while none of those can be used, and once the member and their own plans are known — the
   * plans to buy. Loaded once a time is picked (a course: at once); [] for a service without plans,
   * for a group appointment, and while rescheduling.
   */
  planRows: PlanPaymentRow[];
  /** The picked plan row's id (setPlanChoice); null when the service's own payment (`paymentOption`) applies. The first usable owned plan is picked until the visitor picks a payment. */
  planChoice: string | null;
  /**
   * What the CTA does: "book"; "buyPlanAndBook" — label it "Buy plan & book": one Wix checkout holds
   * the plan and the booking; "buyPlan" — book() sends the visitor to the plan's own checkout first
   * (nothing is booked) and back to this page, picks in the URL, to book with it; "logInToBuyPlan" —
   * the same plan for a visitor who isn't signed in: label it "Log in to buy plan" and link it to the
   * members login with `planLoginReturnTo` as the page to come back to (canBook stays false). Wix's
   * checkout signs the buyer in on its own pages only, so a visitor would come back still a visitor,
   * unable to book with the plan they just bought.
   */
  planCta: "book" | "buyPlanAndBook" | "buyPlan" | "logInToBuyPlan";
  /** With `planCta` "logInToBuyPlan": this page's path with the picks in its query (`?date=`, `?time=`, `?participants=`…), for `/login?returnTo=`; "" otherwise. */
  planLoginReturnTo: string;
  /**
   * A confirmed booking of this class session or course the visitor already holds; null otherwise.
   * `confirm` (a member): show `title` + `message` with "Book Anyways" (dismissAlreadyBooked) and "Go
   * Back" (goBackFromAlreadyBooked) — canBook stays false until they answer. A visitor: show `message`.
   */
  alreadyBooked: AlreadyBooked | null;
  /**
   * Rescheduling the member's booking (the surface opened with `?bookingId=`); null otherwise. While
   * set, nothing is booked: the visitor picks a time and confirmReschedule() moves the booking. Show
   * `message` when it is set (a status that stops it, or the success sentence once `done`).
   */
  reschedule: RescheduleState | null;
  /** confirmReschedule() would run: the booking is ready and the picked time fits it (a class session needs seats for everyone in it; a booking paid with a plan can't move past `booking.validUntil`; an appointment priced by duration moves at its booked duration). */
  canReschedule: boolean;
  rescheduling: boolean;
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
  /** The visitor looks at another day: sets activeDayKey (and `?date=`), drops a slot chosen on another day; a day outside the window moves it there. */
  pickDay(dayKey: string): void;
  /** A named staff member, or undefined for anyone. A named one clears requestedGender. */
  setStaffId(id: string | undefined): void;
  /** One of genderOptions, or null for anyone; clears a named staff member and reloads the times. Anything else is ignored. */
  setRequestedGender(gender: RequestedGender | null): void;
  /** One of `locations` by id, or undefined for every location; reloads the times. Anything else is ignored. */
  setLocationId(id: string | undefined): void;
  /** Ignored for a non-bookable slot (full session, policy). */
  setSelectedSlot(slot: Slot | null): void;
  /** Only when customerCanChangeTimeZone; reloads the window in the other zone. */
  setDisplayTimeZone(zone: "BUSINESS" | "CUSTOMER"): void;
  setParticipants(n: number): void;
  /** Only meaningful when service.deposit?.fullUpfrontAllowed; otherwise the deposit is mandatory. */
  setPayDeposit(payDeposit: boolean): void;
  /** Pick a choice of priceOption by its id (null clears it). A staff choice also sets the staff filter; a duration choice reloads the times at that length. While rescheduling, the booked duration's choice is locked. */
  setPriceChoice(id: string | null): void;
  /** One of service.paymentOptions; anything else is ignored. */
  setPaymentOption(option: PaymentChoice): void;
  toggleAddOn(id: string): void;
  setAddOnQuantity(id: string, quantity: number): void;
  /** Whether `groupId` accepts another distinct add-on. */
  canSelectMore(groupId: string): boolean;
  loadMoreSessions(): Promise<void>;
  /** A text value; for a BOOLEAN field "true" (ticked) or "" (not). */
  setValue(target: string, value: string): void;
  /** An ARRAY field: add the option value when it isn't chosen, remove it when it is. */
  toggleListValue(target: string, value: string): void;
  /** One part of an ADDRESS field. Setting `country` recomputes the field's `addressParts` and drops parts the country lacks. */
  setAddressPart(target: string, sub: string, value: string): void;
  /** A PHONE field's country (ISO-2, one of the field's `allowedCountries` when it has them); anything else is ignored. */
  setPhoneCountry(target: string, iso2: string): void;
  /**
   * Books the selected slot (a course: the course) INTO the visitor's current cart, without checking
   * out: `addedToCart` is set and the cart re-read. Refused (rejects, with `.error` set) when the
   * selection clashes with the cart (`cartConflict`) or the cart holds another business location's
   * bookings (CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION) — then no booking is made.
   */
  addToCart(): Promise<AddedToCart>;
  /** Sends the visitor to the Wix checkout for the whole current cart (the browser navigates). Rejects with `.error` set when the cart is empty or checkout can't start. */
  checkoutCart(): Promise<BookingResult>;
  /** Tick or untick "I have a promo code"; ignored unless promoCodeOffered. */
  setWantsPromoCode(wants: boolean): void;
  /** Ask again who the visitor is — after the members solution's login or logout; the plans, an existing booking and a reschedule follow. */
  refreshMember(): void;
  /** Pick a plan row by id (one of planRows, not disabled), or null for the service's own payment. On a class or a course a new payment row clears the add-ons. */
  setPlanChoice(id: string | null): void;
  /** "Book Anyways": the member books this session again. */
  dismissAlreadyBooked(): void;
  /** "Go Back": drop the picked time (a course: just close the step). */
  goBackFromAlreadyBooked(): void;
  /** Move the booking being rescheduled to the picked time. Rejects with `.error` set when Wix refuses. */
  confirmReschedule(): Promise<void>;
  /**
   * Books the selected slot (a course: the course). On "redirect" the browser is already navigating; otherwise `confirmed` is set.
   * The selection is read when book() is called (addToCart() too): a change made while it waits is not sent.
   * With a plan row: paid with the member's plan; "Buy plan & book" puts the plan and the booking in one checkout, or (`planCta`
   * "buyPlan") goes to the plan's own checkout and books nothing.
   * Rejects with the refusal; its visitor message is in .error, its code in .errorCode. A phone number that fails the check, or
   * that Wix refuses, rejects with its message in .fieldErrors[target] instead (and .error stays null).
   */
  book(): Promise<BookingResult>;
}

export interface BookingFlowStoreOptions {
  /** Open on `?date=`, `?time=`, `?resource=`, `?location=`, `?participants=` (and `?bookingId=`) and write the visitor's picks back (default true). */
  syncUrl?: boolean;
  /** Reschedule this booking (the member's) instead of booking; default: the URL's `?bookingId=`. */
  rescheduleBookingId?: string;
}

const readUrlParam = (name: string): string | undefined => {
  if (typeof window === "undefined") return undefined;
  try {
    return new URL(window.location.href).searchParams.get(name) || undefined;
  } catch {
    return undefined;
  }
};

const writeUrlParams = (values: Record<string, string | null | undefined>): void => {
  if (typeof window === "undefined" || typeof history === "undefined") return;
  try {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(values)) v ? url.searchParams.set(k, v) : url.searchParams.delete(k);
    history.replaceState(history.state, "", url.toString());
  } catch {
    /* an unusual URL — the pick still applies, it just isn't in the link */
  }
};

/**
 * `href` with these params: a value sets it, null removes it. The link is left as it was when nothing
 * changes (setting or removing re-encodes the whole query).
 */
const withUrlParams = (href: string, values: Record<string, string | null>): string => {
  try {
    const url = new URL(href);
    for (const [k, v] of Object.entries(values)) {
      if (v && url.searchParams.get(k) !== v) url.searchParams.set(k, v);
      else if (!v && url.searchParams.has(k)) url.searchParams.delete(k);
    }
    return url.toString();
  } catch {
    return href;
  }
};

/** A `?participants=` count: a whole number from 1, else null. */
const parseCountParam = (value: string | undefined): number | null => (value && /^\d{1,3}$/.test(value) && Number(value) >= 1 ? Number(value) : null);

const dayKeyOf = (d: Date): string => toLocalDateString(d).slice(0, 10);

/** A course's first day for the summary ("Mon, Jan 4"); "" without one. */
const courseStartLabel = (iso: string | null | undefined): string => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
};

/** The summary while a plan row pays: the plan named, and the amounts left to Wix's checkout. */
const withPlan = (summary: BookingSummary, row: PlanPaymentRow | null): BookingSummary =>
  row
    ? { ...summary, plan: { name: row.label, detail: row.detail, kind: row.kind }, subtotal: "", payNow: "", payLater: "" }
    : { ...summary, plan: null };

export function createBookingFlowStore(service: ServiceDetail, { syncUrl = true, rescheduleBookingId }: BookingFlowStoreOptions = {}): BookingFlowStore {
  const isCourse = service.type === "COURSE";
  const readParam = (name: string): string | undefined => (syncUrl ? readUrlParam(name) : undefined);
  const rescheduleId = rescheduleBookingId ?? readParam(RESCHEDULE_PARAM);
  const writeParams = (values: Record<string, string | null | undefined>): void => { if (syncUrl) writeUrlParams(values); };
  // `?date=` opens that day's week (never before today); `?time=` with it picks that time once the week loads.
  // A class's or course's sessions start on it too (a course has no week of times: only its sessions do).
  const today = startOfDay(new Date());
  const dateParam = parseDayParam(readParam(DATE_PARAM));
  const sessionsFrom = dateParam && new Date(`${dateParam}T00:00:00`) >= today ? dateParam : null;
  const linkedDay = isCourse ? null : sessionsFrom;
  let windowStart = linkedDay ? startOfDay(new Date(`${linkedDay}T12:00:00`)) : today;
  let activeDayKey: string | null = linkedDay;
  let pendingTime: string | null = linkedDay ? parseTimeParam(readParam(TIME_PARAM)) : null;
  let staffId: string | undefined = readParam(RESOURCE_PARAM);
  // The business locations to pick from, in the owner's order on the service; a `?location=` the service isn't offered at is ignored.
  const locations: ServiceLocation[] = businessLocationsOf(service.locations);
  const locationParam = readParam(LOCATION_PARAM);
  let locationId: string | undefined = locations.length > 1 && locations.some((l) => l.id === locationParam) ? locationParam : undefined;
  let staffGenders: Record<string, StaffGender> = {}; // by resource id, from Query Staff Members
  let requestedGender: RequestedGender | null = null;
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
  const minParticipants = Math.max(1, Math.floor(service.minParticipants ?? 1) || 1);
  // `?participants=` (a link, or the return from a plan's own checkout) opens on that count; the slot's seats still cap it.
  let participants = Math.max(minParticipants, parseCountParam(readParam(PARTICIPANTS_PARAM)) ?? minParticipants);
  // A plan to buy the visitor picked before logging in (planLoginReturnTo): picked again once its row shows.
  let pendingPlan: string | null = readParam(PLAN_PARAM) ? `buy:${readParam(PLAN_PARAM)}` : null;
  let cart: CurrentCartBookings | null = null; // the visitor's current cart (null until read): seats it holds, clashes, the promo-code rule
  let cartTotals: CartTotals | null = null;
  let cartGeneration = 0; // each cart read: a newer one drops an older answer (and its totals)
  let addingToCart = false;
  let addedToCart: AddedToCart | null = null;
  let wantsPromoCode = false;
  let preview: { key: string; result: ParticipantsPreview | null; settled: boolean } | null = null;
  let payDeposit = !!service.deposit;
  let priceOption: PriceOption | null = null;
  let priceOptionSettled = service.rateType !== "VARIED"; // a VARIED service is not bookable until its option is known
  let priceChoiceId: string | null = null;
  let priceRule: PriceRule | null = null;
  let paymentOption: PaymentChoice = service.paymentOption;
  let addOnGroups: AddOnGroup[] = [];
  let addOnsLoaded = !service.hasAddOns;
  let addOns: AddOnSelection = {};
  let formFields: BookingFormField[] = [];
  let values: Record<string, string> = {};
  let lists: Record<string, string[]> = {};
  let addresses: Record<string, Record<string, string>> = {};
  let phoneCountries: Record<string, string> = {};
  let fieldErrors: Record<string, string> = {};
  const touched = new Set<string>(); // fields the visitor typed in or picked a phone country for
  let booking = false;
  let confirmed: BookingResult | null = null;
  let error: string | null = null;
  let bookingFailure: BookingFailure | null = null;
  // The member and what follows from them: their plans, the plans to buy, an existing booking, a reschedule.
  let member: BookingMember | null = null;
  let memberChecked = false;
  let memberGeneration = 0; // each Get My Member call: a newer one drops an older answer
  let memberReadGeneration = 0; // what follows from one member (their plans, the booking to reschedule): only a change of member drops it
  let ownedPlans: OwnedPlan[] = [];
  // The member's own plans are known (a visitor has none): until then no plan to buy is offered, so a
  // member is never sold a plan they already own while their plans load.
  let ownedPlansSettled = false;
  let plansToBuy: { key: string; plans: PlanToBuy[]; settled: boolean } | null = null;
  let planChoice: string | null = null;
  let paymentPicked = false; // the visitor picked a payment row: no plan is picked for them any more
  // The already-booked check for the current member and session (`key`); `settled` once Wix answered.
  let existing: { key: string; found: AlreadyBooked | null; settled: boolean } | null = null;
  const dismissedExisting = new Set<string>(); // the checks the visitor answered ("Book Anyways" / "Go Back")
  let reschedule: RescheduleState | null = rescheduleId ? { status: "loading", booking: null, message: "", done: false } : null;
  let rescheduling = false;
  let rescheduleAddOnsApplied = false;
  let started = false;
  let generation = 0;
  let nextGeneration = 0; // next availability: its own counter, so paging the week can't strand it loading
  let sessionGeneration = 0; // session pages: a new location, zone or stop drops the late ones, a new week doesn't
  const listeners = new Set<() => void>();
  let snapshot: BookingFlowState | null = null;
  const emit = () => {
    snapshot = null;
    // A new slot, staff member, cart or course seats can lower the cap: the count follows it.
    participants = clampParticipants(participants, selectedSlot);
    // A class session moves with everyone in the booking.
    if (reschedule?.booking?.kind === "class") participants = reschedule.booking.participants;
    refreshPreview();
    refreshPlansToBuy();
    refreshExisting();
    autoPickPlan();
    for (const fn of listeners) fn();
  };

  const courseEnded = (): boolean => isCourseEnded(service.course);
  const ctaState = (): CtaState => ctaStateOf({ ...service, tooLateToBook: isTooLateToBook(service.bookingClosesAt) }, course?.full ?? false);
  const bookableCta = (cta: CtaState): boolean => cta === "book" || cta === "requestToBook";
  // Until the form is read its required fields aren't known: nothing is complete yet.
  let formLoaded = false;
  const formComplete = () => formLoaded && formFields.every((f) => fieldComplete(f, values, addresses, lists));
  // A plan to buy the visitor picked whose row is being asked for again (another time or count): its row
  // isn't there yet, and booking now would quietly pay the service's own price.
  const planRowPending = (): boolean => !!planChoice?.startsWith("buy:") && !planRow() && !!plansToBuy && !plansToBuy.settled;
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
  // The seats left to book: the slot's, a course's from its sessions; less what the cart already holds there.
  const seatsOf = (slot: Slot | null) => (isCourse ? { remainingCapacity: course?.spotsLeft ?? null } : slot);
  const cartItems = () => cart?.bookings ?? [];
  const heldFor = (slot: Slot | null): number => spotsHeldInCart(service, slot, cartItems(), { staffId: bookingStaffId(slot), timeZone: zoneForBooking() });
  // A picked owned plan caps the count too (its credits; one for an unlimited plan): a count it can't
  // pay for would disable the row and quietly book with the service's own payment instead.
  const maxFor = (slot: Slot | null): number => {
    const max = maxParticipants(service, seatsOf(slot), heldFor(slot));
    const plan = pickedOwnedPlan();
    return plan ? Math.max(1, Math.min(max, planParticipantsCap(plan))) : max;
  };
  // The selection against the cart: the same named staff member at an overlapping time, or a session its seats fill.
  const conflicts = (): boolean => conflictsAt(isCourse ? null : selectedSlot);
  const conflictsAt = (slot: Slot | null): boolean => {
    return cartConflict(
      {
        type: service.type,
        staffId: bookingStaffId(slot),
        slotStart: slot ? instantOf(slot.startLocal, zoneForBooking()) : null,
        slotEnd: slot ? instantOf(slot.endLocal, zoneForBooking()) : null,
        seatsLeft: seatsOf(slot)?.remainingCapacity ?? null,
        heldInCart: heldFor(slot),
      },
      cartItems(),
    );
  };
  // Between the fewest and the most allowed; the most wins when the slot can't take the fewest.
  const clampParticipants = (n: number, slot: Slot | null): number => Math.max(1, Math.min(Math.max(Math.floor(n) || minParticipants, minParticipants), maxFor(slot)));
  // Priced by number of participants (and nothing chosen): Wix previews the price of the count once there is a slot.
  const previewInput = (): ParticipantsPreviewInput | null =>
    priceRule?.type === "NUMBER_OF_PARTICIPANTS" && !priceChoice()
      ? participantsPreviewInput(service, isCourse ? null : selectedSlot, { staffId: bookingStaffId(selectedSlot), participants, timeZone: zoneForBooking(), withDateTime: priceRule.withDateTime })
      : null;
  // The price a service priced by rule gets: the selected slot's, else (no slot yet) the chosen location's.
  // Wix evaluates DATE_TIME rules in the business zone, so none applies while the times show in the visitor's.
  const rulePrice = () =>
    (priceRule?.type === "DATE_TIME" && settings.displayTimeZone === "CUSTOMER" ? null : rulePriceFor(priceRule, selectedSlot)) ??
    (priceRule?.type === "LOCATION" && locationId ? (priceRule.choices.find((c) => c.locationId === locationId) ?? null) : null);
  // Gender narrows "any staff" on appointments: each gender the service's staff have, where a staff member can be picked.
  const genderOptions = (): RequestedGender[] =>
    service.type === "APPOINTMENT" && priceOption?.type !== "STAFF_MEMBER" ? genderOptionsOf(service.staff.map((m) => m.id), staffGenders) : [];
  const genderPicked = (): RequestedGender | null => (!staffId && genderOptions().includes(requestedGender as RequestedGender) ? requestedGender : null);
  const genderToSend = (): RequestedGender | null => (genderRefusedThisVisit ? null : genderPicked());
  // Wix refused the gender: it isn't sent again; the picked gender narrows the times here instead.
  const narrowedGender = (): RequestedGender | null => (genderRefusedThisVisit ? genderPicked() : null);
  const refuseGender = (): void => {
    genderRefusedThisVisit = true;
  };
  const narrowToGender = (list: Slot[]): Slot[] => {
    const gender = narrowedGender();
    return gender ? slotsWithGender(list, gender, staffGenders) : list;
  };
  // The staff member the booking names: the picked one, else (Wix refused the gender) the slot's first of that gender.
  const bookingStaffId = (slot: Slot | null): string | undefined => {
    if (staffId) return staffId;
    const gender = narrowedGender();
    return gender && slot ? (staffOfGender(slot, gender, staffGenders) ?? undefined) : undefined;
  };
  // What changes which times fit: a DURATION choice, add-ons that add time, a staff gender. Sent with the availability request.
  const slotChoices = () => ({
    durationMinutes: priceChoice()?.durationMinutes ?? null,
    addOnIds: durationAddOnIds(addOnGroups, addOns),
    addOnsMinutes: addOnsDuration(addOnGroups, addOns),
    requestedGender: genderToSend(),
  });

  // Plans pay for the booking once a time is picked (a course: at once); never a group appointment
  // (Wix can't charge a plan for one), nor while rescheduling.
  const plansApply = (): boolean => service.hasPricingPlans && !service.groupAppointment && !reschedule && (isCourse || !!selectedSlot);
  // When the booking starts (ms): the slot's start in its zone, a course's first day; null while unknown.
  const bookingStart = (): number | null => {
    if (isCourse) {
      const t = service.course?.startDate ? Date.parse(service.course.startDate) : NaN;
      return Number.isNaN(t) ? null : t;
    }
    return selectedSlot ? instantOf(selectedSlot.startLocal, zoneForBooking()) : null;
  };
  // The member's plans that still run when the booking starts: one that ends before it can't pay.
  const usableOwnedPlans = (): OwnedPlan[] => (member ? plansCoveringStart(ownedPlans, bookingStart()) : []);
  // The plans to buy wait for the member and their own plans: an owned plan that can pay hides them.
  const plansToBuyRows = (): PlanToBuy[] => (memberChecked && ownedPlansSettled && plansToBuy?.key === plansKey() ? plansToBuy.plans : []);
  const planRows = (): PlanPaymentRow[] => (plansApply() ? planPaymentRows(usableOwnedPlans(), plansToBuyRows(), participants) : []);
  // The owned plan the picked row pays with (disabled or not); null for a plan to buy or the service's own payment.
  const pickedOwnedPlan = (): OwnedPlan | null =>
    planChoice?.startsWith("plan:") && plansApply() ? (usableOwnedPlans().find((p) => `plan:${p.id}` === planChoice) ?? null) : null;
  const planRow = (): PlanPaymentRow | null => {
    const row = planChoice ? planRows().find((r) => r.id === planChoice) : undefined;
    return row && !row.disabled ? row : null;
  };
  const planRouteOf = (row: PlanPaymentRow | null): "inline" | "link" | null => (row?.planToBuy ? buyPlanRoute(service, row.planToBuy, participants) : null);
  // Where the plan's own checkout comes back to: this page with the picks in the link (the slot's day
  // and time, the staff member, the location, the number of people, and for the login return the plan
  // row to buy), so the store reopens on them.
  const relativeUrl = (href: string): string => {
    if (!href) return "";
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  };
  const planReturnUrl = (slot: Slot | null, planId: string | null = null): string => {
    if (typeof window === "undefined") return "";
    const picks: Record<string, string | null> = {
      [PLAN_PARAM]: planId,
      [RESOURCE_PARAM]: staffId ?? null,
      [LOCATION_PARAM]: locationId ?? null,
      [PARTICIPANTS_PARAM]: participants > minParticipants ? String(participants) : null,
    };
    if (slot) Object.assign(picks, { [DATE_PARAM]: slot.dayKey, [TIME_PARAM]: slotTime(slot) });
    return withUrlParams(window.location.href, picks);
  };
  // The plans to buy are asked for the slot's day and the number of people.
  const plansKey = (): string => {
    const start = isCourse ? (service.course?.startDate ?? "") : selectedSlot ? (instantOf(selectedSlot.startLocal, zoneForBooking()) ?? selectedSlot.startLocal) : "";
    return `${start}|${participants}`;
  };
  // A slot the booking can move to: seats for a class's whole booking, and never past the end of the plan that paid for it.
  const fitsReschedule = (slot: Slot, booking: NonNullable<RescheduleState["booking"]>): boolean =>
    slotFitsReschedule(slot, booking, instantOf(slot.startLocal, zoneForBooking()));
  // An appointment keeps its booked length when it moves. On a service priced by duration that is the
  // choice of the booked minutes less what its add-ons add: the times are listed at it and the move
  // goes only with it. null when nothing pins it (no duration option, the length unknown, no choice matches).
  const rescheduleBookedMinutes = (): number | null => {
    const booking = reschedule?.status === "ready" && !reschedule.done ? reschedule.booking : null;
    return booking?.kind === "appointment" ? (booking.durationMinutes ?? null) : null;
  };
  const rescheduleDurationChoice = (): PriceChoice | null => {
    const booked = rescheduleBookedMinutes();
    if (!booked || priceOption?.type !== "DURATION" || !addOnsLoaded) return null;
    const base = booked - addOnsDuration(addOnGroups, addOns);
    return priceOption.choices.find((c) => c.durationMinutes === base) ?? null;
  };
  // The length is settled: the price option (and the add-ons) are known, and a pinned duration is the chosen one.
  const rescheduleLengthKept = (): boolean => {
    if (rescheduleBookedMinutes() && service.rateType === "VARIED" && (!priceOptionSettled || !addOnsLoaded)) return false;
    const pinned = rescheduleDurationChoice();
    return !pinned || pinned.id === priceChoiceId;
  };
  const readyToReschedule = (slot: Slot | null): boolean =>
    reschedule?.status === "ready" && !reschedule.done && !!reschedule.booking && !!slot && fitsReschedule(slot, reschedule.booking) && rescheduleLengthKept();

  // The staff member the summary names: the named one (a staff choice's), else the selected slot's only one.
  const staffName = (choice: PriceChoice | null): string => {
    const id = bookingStaffId(selectedSlot) ?? choice?.staffId ?? undefined;
    if (id) return service.staff?.find((m) => m.id === id)?.name ?? selectedSlot?.staff.find((m) => m.id === id)?.name ?? "";
    return selectedSlot?.staff.length === 1 ? selectedSlot.staff[0].name : "";
  };

  // The cart: its lines and bookings (the seats they hold, clashes), then Wix's totals once it holds bookings.
  // Only the latest read lands: the first read answering after the one addToCart() asked for is dropped.
  function loadCart(): void {
    if (!started) return;
    const id = ++cartGeneration;
    void fetchCurrentCart().then((read) => {
      if (!started || id !== cartGeneration) return;
      cart = read;
      if (!read.bookingIds.length) cartTotals = null;
      emit();
      if (read.bookingIds.length) fetchCartTotals().then((t) => { if (started && id === cartGeneration) { cartTotals = t; emit(); } });
    });
  }

  // The preview of the current count and slot: asked once per change (cached for the visit), dropped
  // when a newer count or slot asked meanwhile.
  function refreshPreview(): void {
    const input = started ? previewInput() : null;
    if (!input) {
      preview = null;
      return;
    }
    const key = previewKey(input);
    if (preview?.key === key) return;
    preview = { key, result: null, settled: false };
    void loadPreview(input).then((result) => {
      if (!started || preview?.key !== key) return;
      preview = { key, result, settled: true };
      emit();
    });
  }

  // The plans to buy for the current day and count: asked once per change, a late answer for another dropped.
  function refreshPlansToBuy(): void {
    if (!started || !plansApply()) return;
    const key = plansKey();
    if (plansToBuy?.key === key) return;
    plansToBuy = { key, plans: [], settled: false };
    const [start] = key.split("|");
    const targetDate = start ? (/^\d+$/.test(start) ? new Date(Number(start)).toISOString() : start) : null;
    void fetchPlansToBuy(service.id, { targetDate, participants }).then((plans) => {
      if (!started || plansToBuy?.key !== key) return;
      plansToBuy = { key, plans, settled: true };
      emit();
    });
  }

  // Until the visitor picks a payment row, a plan they own that can pay is picked for them (Wix's own
  // default); a service sold only through plans picks its first row of any kind. A picked plan that no
  // longer covers the time (another slot, after it ends) gives way to one that does. A plan to buy the
  // visitor picked before logging in comes first: it is their own pick, back from the login.
  function autoPickPlan(): void {
    if (paymentPicked) return;
    const wanted = pendingPlan ? planRows().find((r) => r.id === pendingPlan && !r.disabled) : undefined;
    if (wanted) {
      planChoice = wanted.id;
      pendingPlan = null;
      paymentPicked = true;
      wantsPromoCode = false;
      writeParams({ [PLAN_PARAM]: null });
      return;
    }
    if (planRow()) return;
    const rows = planRows().filter((r) => !r.disabled);
    const pick = rows.find((r) => r.kind === "owned") ?? (service.planOnly ? rows[0] : undefined);
    if (pick) planChoice = pick.id;
  }

  // A confirmed booking of this class session or course the visitor already holds: asked once the
  // member is known, for each member and session (the key); a member's answer waits for their contact.
  // A new session, a cleared time or another member drops the check in flight: its answer is ignored.
  const existingApplies = (): boolean => !reschedule && service.type !== "APPOINTMENT" && (isCourse || !!selectedSlot?.eventId);
  const existingKey = (): string | null =>
    started && memberChecked && existingApplies() ? `${member?.contactId ?? ""}|${isCourse ? "course" : selectedSlot?.eventId}` : null;
  // The check that can stop a booking hasn't answered yet: the member isn't known, or a member's check is in flight.
  const existingPending = (): boolean => existingApplies() && (!memberChecked || (!!member && !(existing?.settled && existing.key === existingKey())));
  const currentAlreadyBooked = (): AlreadyBooked | null =>
    existing?.settled && existing.key === existingKey() && !dismissedExisting.has(existing.key) ? existing.found : null;

  function refreshExisting(): void {
    const key = existingKey();
    if (!key) {
      existing = null;
      return;
    }
    if (existing?.key === key) return;
    existing = { key, found: null, settled: false };
    const contactId = member?.contactId ?? null;
    const eventId = isCourse ? null : (selectedSlot?.eventId ?? null);
    const timeZone = zoneForBooking() ?? null;
    void fetchExistingBooking({ serviceType: service.type, serviceId: service.id, eventId, contactId })
      .catch(() => null)
      .then((found) => {
        if (!started || existing?.key !== key) return;
        existing = { key, found: found ? alreadyBookedOf(found, { serviceName: service.name ?? "", member: !!contactId, timeZone }) : null, settled: true };
        emit();
      });
  }

  // Who the visitor is; a change of member drops what followed from the last one. Asking again about
  // the same member (refreshMember() right after start(), say) keeps the plans and reschedule reads in
  // flight: they have their own generation, bumped only when the member changes.
  function checkMember(): void {
    if (!started) return;
    const id = ++memberGeneration;
    void fetchMember().then((m) => {
      if (!started || id !== memberGeneration) return;
      const changed = !memberChecked || (m?.memberId ?? null) !== (member?.memberId ?? null);
      member = m;
      memberChecked = true;
      if (changed) {
        const reads = ++memberReadGeneration;
        ownedPlans = [];
        existing = null;
        if (planChoice?.startsWith("plan:")) planChoice = null;
        const asksPlans = !!m && service.hasPricingPlans && !service.groupAppointment;
        ownedPlansSettled = !asksPlans;
        if (asksPlans) {
          // One retry; a lookup that still fails offers no owned plan (the transports already answer [] on failure).
          void fetchOwnedPlans(service.id)
            .catch(() => fetchOwnedPlans(service.id))
            .catch((): OwnedPlan[] => [])
            .then((plans) => {
              if (!started || reads !== memberReadGeneration) return;
              ownedPlans = plans;
              ownedPlansSettled = true;
              emit();
            });
        }
        loadReschedule();
      }
      emit();
    });
  }

  // The booking to reschedule: a member's, read by id; it opens the times at its location with its add-ons.
  function loadReschedule(): void {
    if (!started || !rescheduleId || reschedule?.done) return;
    if (!member) {
      reschedule = { status: "loginRequired", booking: null, message: RESCHEDULE_MESSAGES.loginRequired, done: false };
      return;
    }
    reschedule = { status: "loading", booking: null, message: "", done: false };
    const id = memberReadGeneration;
    fetchRescheduledBooking(rescheduleId)
      .then((booking) => {
        if (!started || id !== memberReadGeneration) return;
        const status = rescheduleStatusOf(booking, service);
        reschedule = { status, booking, message: status === "ready" ? "" : RESCHEDULE_MESSAGES[status as Exclude<typeof status, "loading" | "ready">], done: false };
        if (status === "ready" && booking) {
          if (booking.locationId && booking.locationId !== locationId && locations.some((l) => l.id === booking.locationId)) {
            locationId = booking.locationId;
            loadSlots();
            loadNextAvailable();
          }
          applyRescheduleAddOns();
          applyRescheduleDuration();
        }
        emit();
      })
      .catch((e: { reason?: "notFound" | "accessDenied" | "failed" }) => {
        if (!started || id !== memberReadGeneration) return;
        const status = e?.reason ?? "failed";
        reschedule = { status, booking: null, message: RESCHEDULE_MESSAGES[status], done: false };
        emit();
      });
  }

  // The booking keeps its add-ons: the times listed must fit the minutes they add.
  function applyRescheduleAddOns(): void {
    const booking = reschedule?.booking;
    if (rescheduleAddOnsApplied || !booking || !booking.addOnIds.length || !addOnGroups.length) return;
    rescheduleAddOnsApplied = true;
    const known = new Set(addOnGroups.flatMap((g) => g.addOns.map((a) => a.id)));
    setAddOns(Object.fromEntries(booking.addOnIds.filter((id) => known.has(id)).map((id) => [id, 1])));
  }

  // The booked length's duration choice, once it is known: the times reload at that length.
  function applyRescheduleDuration(): void {
    const choice = rescheduleDurationChoice();
    if (!choice || choice.id === priceChoiceId) return;
    priceChoiceId = choice.id;
    loadSlots();
  }

  function getState(): BookingFlowState {
    if (snapshot) return snapshot;
    const cta = ctaState();
    const target = bookableCta(cta) && (isCourse ? !courseEnded() && !!service.scheduleId : !!selectedSlot?.bookable);
    const choice = priceChoice();
    const ruled = choice ? null : rulePrice();
    const previewed = !choice && preview?.settled ? previewedPrice(preview.result, priceRule?.choices.find((c) => c.currency)?.currency) : "";
    const rows = planRows();
    const plan = planRow();
    const route = planRouteOf(plan);
    // The plan's own checkout needs a signed-in member: they come back here to book with the plan.
    const logInFirst = route === "link" && !member;
    // A service sold only through plans books with a plan row.
    const priced = (!service.planOnly || !!plan) && priceOptionSettled && (!priceOption || !!choice);
    const max = maxFor(selectedSlot);
    const conflict = !!cart && (isCourse || !!selectedSlot) && conflicts();
    const alreadyBooked = currentAlreadyBooked();
    // The cart is read first (null until then): a clash with it can't be checked before.
    const canBook =
      !reschedule && target && priced && participants >= minParticipants && formComplete() && !!cart && !planRowPending() && !booking && !addingToCart && !conflict && !alreadyBooked?.confirm && !existingPending() && !logInFirst;
    // Priced by group size and Wix hasn't priced this count and time yet: the lowest range's price is a
    // minimum ("From"), never the group's price, whatever count is picked.
    const byGroupSize = !choice && priceRule?.type === "NUMBER_OF_PARTICIPANTS";
    const price = choice ? choice.price : previewed || (ruled ? ruled.price : service.price);
    const priceFrom = choice || ruled || previewed ? false : byGroupSize ? !!price : service.priceFrom;
    const priceCovers = priceCoversOf(service, { optionType: priceOption?.type, previewed: !!previewed, byGroupSize });
    // The amount behind `price`, for the summary's sum and the promo-code rule.
    const ruleCurrency = priceRule?.choices.find((c) => c.currency)?.currency ?? "";
    const amount = choice ? choice.priceAmount : previewed ? (preview?.result?.total ?? null) : ruled ? ruled.priceAmount : (service.priceAmount ?? null);
    const currency = (choice ? choice.currency : previewed ? ruleCurrency : ruled ? ruled.currency : service.currency) ?? "";
    // Never while a plan row pays: nothing is paid in person, so there is no code to enter.
    const offered = !plan && promoCodeOffered({ service, priceAmount: amount, paymentOption, cartBookings: cart?.bookingIds.length ?? 0, cartLoaded: !!cart });
    snapshot = {
      days: slots === null ? null : groupSlotsByDay(slots),
      windowStart,
      nextAvailable,
      activeDayKey,
      staffId,
      genderOptions: genderOptions(),
      requestedGender: staffId ? null : requestedGender,
      locations,
      locationId,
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
      minParticipants,
      maxParticipants: max,
      payDeposit,
      priceOption,
      priceChoiceId: choice?.id ?? null,
      priceRule,
      price,
      priceFrom,
      pricePending: !!preview && !preview.settled,
      priceCovers,
      paymentOption,
      addOnGroups,
      addOns,
      addOnsTotal: addOnsTotal(addOnGroups, addOns),
      addOnsMinutes: addOnsDuration(addOnGroups, addOns),
      formFields,
      values,
      lists,
      addresses,
      phoneCountries,
      fieldErrors,
      ctaState: cta,
      canBook,
      booking,
      confirmed,
      cart: { count: cart?.count ?? 0, bookings: cart?.bookingIds.length ?? 0, totals: cartTotals, loaded: !!cart },
      cartNotice: cart?.bookingIds.length ? CART_NOTICE : "",
      cartConflict: conflict ? CART_CONFLICT_MESSAGE : null,
      // A plan to buy goes to checkout with the booking (or before it): never into the cart alone.
      canAddToCart: canBook && !addedToCart && !plan?.planToBuy,
      addingToCart,
      addedToCart,
      promoCodeOffered: offered,
      wantsPromoCode: offered && wantsPromoCode,
      summary: withPlan(bookingSummaryOf({
        serviceName: service.name ?? "",
        dateTime: isCourse ? courseStartLabel(service.course?.startDate) : selectedSlot ? `${dayLabel(selectedSlot.dayKey)} · ${selectedSlot.label}` : "",
        location: selectedSlot?.location?.name || (service.locations?.length === 1 ? service.locations[0].name : ""),
        staff: staffName(choice),
        duration: durationLabel((choice?.durationMinutes ?? service.durationMinutes ?? 0) + addOnsDuration(addOnGroups, addOns)),
        participants,
        price,
        priceFrom,
        priceCovers,
        priceAmount: amount,
        currency,
        basePrice: choice || ruled || previewed ? "" : (service.basePrice ?? ""),
        discountName: service.discountName ?? "",
        discountAtCheckout: !!service.calculatedAtCheckout,
        free: !!service.free,
        addOns: selectedAddOns(addOnGroups, addOns).map(({ addOn, quantity }) => ({ name: addOn.name, priceAmount: addOn.priceAmount, currency: addOn.currency, quantity })),
        paymentOption,
        deposit: service.deposit && (payDeposit || !service.deposit.fullUpfrontAllowed) ? service.deposit.amount : null,
        cartTotals,
      }), plan),
      error,
      errorCode: bookingFailure?.code ?? null,
      bookingFailure,
      member,
      memberChecked,
      planRows: rows,
      planChoice: plan?.id ?? null,
      planCta: logInFirst ? "logInToBuyPlan" : route === "inline" ? "buyPlanAndBook" : route === "link" ? "buyPlan" : "book",
      planLoginReturnTo: logInFirst ? relativeUrl(planReturnUrl(selectedSlot, plan?.planToBuy?.planId ?? null)) : "",
      alreadyBooked,
      reschedule,
      canReschedule: readyToReschedule(selectedSlot) && !rescheduling,
      rescheduling,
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
    fetchSlots(service, { from: windowStart, days: WINDOW_DAYS, staffId, locationId, timeZone: requestZone, choices: slotChoices() })
      .then((page) => {
        if (!started || generation !== id) return; // superseded — drop it
        if (page.genderRejected) refuseGender();
        slots = narrowToGender(page.slots);
        timeZone = page.timeZone ?? requestZone ?? null;
        // A link's `?time=` picks its slot once, in the week it opened on (gone or taken: nothing is picked).
        if (pendingTime && linkedDay) {
          const linked = slotAt(slots, linkedDay, pendingTime);
          if (linked) selectedSlot = linked;
          pendingTime = null;
        }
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

  // Next availability follows the staff filter, the location, the gender and the zone, not the window: it
  // has its own generation, so paging the week while it loads doesn't drop its answer (it stayed null).
  function loadNextAvailable(): void {
    if (!started || !showsNextAvailability(service)) return;
    const id = ++nextGeneration;
    nextAvailable = null;
    emit();
    // Narrowed here (Wix refused the gender): ask for the most, keep the usual few that fit.
    const narrowing = !!narrowedGender();
    fetchNextAvailableSlots(service, { staffId, locationId, timeZone: requestZone, requestedGender: genderToSend(), ...(narrowing ? { limit: 6 } : {}) })
      .then((page) => {
        if (!started || nextGeneration !== id) return;
        if (page.genderRejected) refuseGender();
        nextAvailable = narrowedGender() ? narrowToGender(page.slots).slice(0, 3) : page.slots;
        emit();
      })
      .catch(() => {
        if (!started || nextGeneration !== id) return;
        nextAvailable = [];
        emit();
      });
  }

  // The window starting at this day (never before today), looking at that day.
  function jumpTo(dayKey: string): void {
    const day = new Date(`${dayKey}T12:00:00`);
    if (Number.isNaN(day.getTime())) return;
    const today = startOfDay(new Date());
    const target = startOfDay(day);
    const start = target < today ? today : target;
    moveWindow(start, dayKeyOf(start));
  }

  // A new window: the times reload; the link carries the window's first day and no time.
  function moveWindow(start: Date, dayKey: string | null): void {
    windowStart = start;
    activeDayKey = dayKey;
    writeParams({ [DATE_PARAM]: dayKey ?? dayKeyOf(start), [TIME_PARAM]: null });
    loadSlots();
  }

  // Sessions: a class always, a course while it still runs, never an appointment. They start on a
  // link's ?date= (the day the picker opens on), else today; paging the week leaves them as they are.
  function loadSessions(): void {
    const scheduleId = service.scheduleId;
    if (!started || !scheduleId || service.type === "APPOINTMENT" || (isCourse && courseEnded())) {
      sessions = sessions ?? [];
      return;
    }
    const id = sessionGeneration;
    fetchSessions(scheduleId, { timeZone: requestZone, locationId, fromDate: sessionsFrom ?? undefined }).then((page) => {
      if (!started || sessionGeneration !== id) return;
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

  // On a class or a course, a new payment row drops the add-ons (Wix's own rule: they are priced
  // against the way the booking is paid).
  function clearAddOnsOnRowChange(): void {
    if ((service.type === "CLASS" || isCourse) && Object.keys(addOns).length) addOns = {};
  }

  function loadForZone(): void {
    loadSlots();
    loadNextAvailable();
    loadSessions();
    loadSchedule();
    emit();
  }

  // What has to hold before a booking is made (book or addToCart): a bookable CTA, a slot (a course
  // needs none), the price option settled and chosen, no clash with the cart, valid phone numbers.
  function guard(): void {
    const cta = ctaState();
    if (cta === "notBookableOnline") throw new Error("This service can't be booked online.");
    if (cta === "bookingNotOpenYet") throw new Error("Booking for this course hasn't opened yet.");
    if (!isCourse && !selectedSlot) throw new Error("Pick a time first.");
    if (isCourse && cta === "viewCourse") throw new Error("This course can't be booked anymore.");
    if (reschedule) throw new Error("Pick a new time and reschedule the booking.");
    if (service.planOnly && !planRow()) throw new Error("Choose a plan to book this service.");
    if (!formLoaded) throw new Error("The booking form is still loading — try again in a moment.");
    if (!cart) throw new Error("Checking your cart — try again in a moment.");
    if (planRowPending()) throw new Error("Checking the plan for this time — try again in a moment.");
    if (existingPending()) throw new Error("Checking your existing bookings — try again in a moment.");
    const already = currentAlreadyBooked();
    if (already?.confirm) throw new Error(already.message);
    if (!priceOptionSettled) throw new Error("The prices couldn't be loaded. Reload the page to book.");
    if (priceOption && !priceChoice()) throw new Error("Choose an option first.");
    if (cart && conflicts()) {
      error = CART_CONFLICT_MESSAGE;
      bookingFailure = null;
      emit();
      throw new Error(CART_CONFLICT_MESSAGE);
    }
    const invalid = phoneErrors();
    if (Object.keys(invalid).length) {
      fieldErrors = { ...fieldErrors, ...invalid };
      error = null;
      bookingFailure = null;
      emit();
      throw new Error(PHONE_ERROR_MESSAGE);
    }
  }

  // A booking call starts: the last failure and field errors are cleared.
  function begin(): void {
    error = null;
    bookingFailure = null;
    fieldErrors = {};
    emit();
  }

  // The visitor's picks as the booking sends them, read all at once when book() or addToCart() is
  // called: the slot, the form and every choice. A change made while the call waits (on Wix's price
  // preview, say) never reaches it, so the slot, the count, the staff member and the price that go
  // out are always the ones the visitor submitted together.
  function submission() {
    const row = planRow();
    return {
      slot: isCourse ? null : selectedSlot,
      form: formSubmissionOf(formFields, submittedValues(), addresses, lists),
      previewInput: previewInput(),
      picks: {
        // The named staff member — or, once Wix refused the gender, one of that gender who can take the slot.
        staffId: bookingStaffId(isCourse ? null : selectedSlot),
        timeZone: zoneForBooking(),
        participants,
        depositSelected: service.deposit?.fullUpfrontAllowed ? payDeposit : undefined,
        priceChoice: priceChoice(),
        priceOption,
        addOnGroups,
        addOns,
        paymentOption,
        requestedGender: genderToSend(),
        membership: row?.plan ? { id: row.plan.id, appId: row.plan.appId } : null,
        planToBuy: row?.planToBuy && planRouteOf(row) === "inline" ? { planId: row.planToBuy.planId, pricingVariantId: row.planToBuy.pricingVariantId, benefitId: row.planToBuy.benefitId } : null,
      },
    };
  }

  // A price by number of participants books the range Wix priced the submitted count with (the cached
  // preview, or asked now); without one the plain count books.
  async function picksOf(sent: ReturnType<typeof submission>) {
    const participantsChoices = sent.previewInput ? ((await loadPreview(sent.previewInput))?.serviceChoices ?? null) : null;
    return { ...sent.picks, participantsChoices };
  }

  // Wix can take a staff gender on the times and refuse it on the booking (REQUESTED_GENDER_NOT_ALLOWED:
  // the owner doesn't let "any staff" be narrowed by gender). Then it is never sent again this visit,
  // the times are narrowed here, and the booking goes once more naming a staff member of that gender
  // who can take the slot. With none, the refusal stands.
  async function withGenderFallback<T>(sent: ReturnType<typeof submission>, call: (picks: Awaited<ReturnType<typeof picksOf>>) => Promise<T>): Promise<T> {
    const picks = await picksOf(sent);
    try {
      return await call(picks);
    } catch (e) {
      const gender = picks.requestedGender;
      if (!gender || !isRequestedGenderRejected(e)) throw e;
      refuseGender();
      if (slots) slots = narrowToGender(slots);
      if (nextAvailable) nextAvailable = narrowToGender(nextAvailable);
      const named = sent.slot ? staffOfGender(sent.slot, gender, staffGenders) : null;
      if (!named) {
        // The narrowed times no longer hold that slot: unpick it, or the next Book goes to any staff member.
        if (sent.slot && selectedSlot?.key === sent.slot.key) {
          selectedSlot = null;
          writeParams({ [TIME_PARAM]: null });
        }
        throw e;
      }
      // The guard checked the cart with no staff member named; the one named now may already have this time there.
      if (cart && conflictsAt(sent.slot)) throw new BookingFailedError({ code: "CART_CONFLICT", message: CART_CONFLICT_MESSAGE }, e);
      return call({ ...picks, requestedGender: null, staffId: named });
    }
  }

  // A failed booking call: the visitor's sentence in .error — or, for a phone number Wix refused, under
  // that field. The transports already map and log; a raw error from another transport is mapped here.
  function fail(e: unknown): unknown {
    bookingFailure = bookingFailedError(e, service).failure;
    const phones = phoneViolationTargets(bookingFailure, phoneTargets());
    if (phones.length) {
      fieldErrors = { ...fieldErrors, ...Object.fromEntries(phones.map((t) => [t, PHONE_ERROR_MESSAGE])) };
      error = null;
    } else {
      error = bookingFailure.message;
    }
    return e;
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
        sessionGeneration++; // a session page requested before the zone was known is dropped
        loadForZone();
      });
      // When the business's country arrives, a phone field the visitor hasn't touched takes the country
      // the shared rule picks from its own default, that country and its allowed countries. The form
      // doesn't wait for it.
      const businessCountry = fetchBusinessCountry();
      fetchBookingForm(service.formId, service.id).then((f) => {
        if (!started) return;
        formFields = f;
        formLoaded = true;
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
      if (service.hasAddOns) {
        fetchAddOnGroups(service.id).then((g) => {
          if (!started) return;
          addOnGroups = g;
          addOnsLoaded = true;
          applyRescheduleAddOns();
          applyRescheduleDuration();
          emit();
        }).catch(() => {
          if (!started) return;
          addOnsLoaded = true; // none to offer: a reschedule doesn't wait for them
          applyRescheduleDuration();
          emit();
        });
      }
      // The member (with the members solution on the site): their plans, an existing booking, a reschedule.
      checkMember();
      // The visitor's current cart: the seats it holds lower the cap, a booking in it can clash with the
      // selection, and its bookings decide the promo-code choice and the summary's totals.
      loadCart();
      // Only a surface that can offer it reads the staff's genders (the business makes them public or not).
      if (service.type === "APPOINTMENT" && service.staff.length > 1) {
        fetchStaffGenders().then((genders) => { if (started) { staffGenders = genders; emit(); } });
      }
      if (!priceOptionSettled) {
        // One retry, then the service stays unbookable with the error shown: booking without the
        // option would charge the default price.
        fetchServicePricing(service)
          .catch(() => fetchServicePricing(service))
          .then(({ option, rule }) => {
            if (!started) return;
            priceOption = option;
            priceRule = rule;
            priceOptionSettled = true;
            // A staff filter chosen before the option arrived (the ?resource= param) is that staff member's choice.
            if (option?.type === "STAFF_MEMBER" && staffId) priceChoiceId = option.choices.find((c) => c.staffId === staffId)?.id ?? null;
            applyRescheduleDuration();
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
      cartGeneration++;
      memberGeneration++;
      memberReadGeneration++;
      generation++;
      nextGeneration++;
      sessionGeneration++;
    },
    nextWeek() {
      moveWindow(new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + WINDOW_DAYS), null);
    },
    prevWeek() {
      const today = startOfDay(new Date());
      const prev = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() - WINDOW_DAYS);
      moveWindow(prev < today ? today : prev, null);
    },
    jumpTo,
    pickDay(dayKey) {
      const day = new Date(`${dayKey}T12:00:00`);
      if (Number.isNaN(day.getTime())) return;
      const end = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + WINDOW_DAYS);
      if (day < windowStart || day >= end) {
        jumpTo(dayKey);
        return;
      }
      activeDayKey = dayKey;
      // Switching day drops a slot chosen on another day — otherwise the CTA names a time that isn't on screen.
      const dropped = !!selectedSlot && selectedSlot.dayKey !== dayKey;
      if (dropped) selectedSlot = null;
      writeParams({ [DATE_PARAM]: dayKey, ...(dropped ? { [TIME_PARAM]: null } : {}) });
      emit();
    },
    setStaffId(id) {
      if (id === staffId) return;
      staffId = id;
      // A named staff member and a gender are never both sent: naming one clears the gender.
      if (id) requestedGender = null;
      writeParams({ [RESOURCE_PARAM]: id ?? null });
      // Priced by staff member: the staff filter and the price choice are one pick.
      if (priceOption?.type === "STAFF_MEMBER") priceChoiceId = priceOption.choices.find((c) => c.staffId === id)?.id ?? null;
      loadSlots();
      loadNextAvailable();
    },
    setRequestedGender(gender) {
      if (gender !== null && !genderOptions().includes(gender)) return;
      if (gender === requestedGender) return;
      requestedGender = gender;
      if (gender && staffId) {
        staffId = undefined; // "any female staff" is a choice of "anyone", not of the named member
        writeParams({ [RESOURCE_PARAM]: null });
      }
      loadSlots();
      loadNextAvailable();
    },
    setLocationId(id) {
      if (id === locationId || (id !== undefined && !locations.some((l) => l.id === id))) return;
      locationId = id;
      writeParams({ [LOCATION_PARAM]: id ?? null });
      loadSlots(); // a new generation: a late page of the old times is dropped
      loadNextAvailable();
      // A class's upcoming sessions follow the location: the list starts over, a late page of the old one is dropped.
      if (service.type !== "APPOINTMENT") {
        sessionGeneration++;
        sessions = null;
        sessionsCursor = null;
        loadSessions();
      }
      emit();
    },
    setSelectedSlot(slot) {
      if (slot && !slot.bookable) return;
      // Rescheduling: a class only to a session with seats for everyone in the booking; a plan-paid booking not past the plan's end.
      if (slot && reschedule?.status === "ready" && reschedule.booking && !fitsReschedule(slot, reschedule.booking)) return;
      if (slot?.key !== selectedSlot?.key) addedToCart = null; // a new time: the visitor can book or add it
      selectedSlot = slot;
      if (slot) activeDayKey = slot.dayKey;
      // Warm the checkout up once there is a time to pay for.
      if (slot && !service.free) warmCheckout();
      // The link reopens on this time: its day and its start in the shown zone.
      writeParams(slot ? { [DATE_PARAM]: slot.dayKey, [TIME_PARAM]: slotTime(slot) } : { [TIME_PARAM]: null });
      emit();
    },
    setDisplayTimeZone(zone) {
      if (!settings.customerCanChange || zone === settings.displayTimeZone) return;
      settings = { ...settings, displayTimeZone: zone };
      requestZone = resolveDisplayTimeZone(settings);
      timeZone = null;
      generation++;
      sessionGeneration++;
      loadForZone();
    },
    setParticipants(n) {
      if (reschedule) return; // a reschedule moves the booking as it is
      participants = clampParticipants(n, selectedSlot);
      writeParams({ [PARTICIPANTS_PARAM]: participants > minParticipants ? String(participants) : null });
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
      // A booking being rescheduled keeps its length.
      const pinned = rescheduleDurationChoice();
      if (pinned && next?.id !== pinned.id) return;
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
      if (!service.paymentOptions.includes(option) || (option === paymentOption && !planRow())) return;
      paymentPicked = true;
      const fromPlan = !!planRow();
      planChoice = null;
      paymentOption = option;
      if (fromPlan) clearAddOnsOnRowChange();
      emit();
    },
    setPlanChoice(id) {
      const row = id ? planRows().find((r) => r.id === id && !r.disabled) : null;
      if (id && !row) return;
      paymentPicked = true;
      if ((row?.id ?? null) === (planRow()?.id ?? null)) return;
      planChoice = row?.id ?? null;
      if (row) wantsPromoCode = false; // a plan pays: no promo code to enter
      clearAddOnsOnRowChange();
      emit();
    },
    refreshMember() {
      checkMember();
    },
    dismissAlreadyBooked() {
      if (!existing || !currentAlreadyBooked()) return;
      dismissedExisting.add(existing.key);
      emit();
    },
    goBackFromAlreadyBooked() {
      if (!existing || !currentAlreadyBooked()) return;
      dismissedExisting.add(existing.key);
      if (!isCourse && selectedSlot) {
        selectedSlot = null;
        writeParams({ [TIME_PARAM]: null });
      }
      emit();
    },
    async confirmReschedule() {
      const current = reschedule;
      const slot = selectedSlot;
      if (!current?.booking || !slot || !readyToReschedule(slot) || rescheduling) throw new Error(current?.message || "Pick a new time first.");
      rescheduling = true;
      error = null;
      bookingFailure = null;
      emit();
      try {
        await rescheduleBooking(service, current.booking, slot, { staffId: staffId ?? null, timeZone: zoneForBooking() ?? null });
        reschedule = { ...current, done: true, message: RESCHEDULE_MESSAGES.done };
      } catch (e) {
        bookingFailure = bookingFailedError(e, service).failure;
        // The service's policy doesn't let clients move it (or not this late): the reschedule's own
        // sentence, not the booking one. Wix's sentence for another code it sent (slot taken), else ours.
        error =
          bookingFailure.code === "BOOKING_POLICY_VIOLATION"
            ? RESCHEDULE_MESSAGES.notReschedulable
            : bookingFailure.code !== UNKNOWN_BOOKING_ERROR
              ? bookingFailure.message
              : RESCHEDULE_MESSAGES.failed;
        throw e;
      } finally {
        rescheduling = false;
        emit();
      }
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
      const id = sessionGeneration;
      const cursor = sessionsCursor;
      sessionsCursor = null;
      emit();
      const page = await fetchSessions(service.scheduleId, { cursor, timeZone: requestZone, locationId, fromDate: sessionsFrom ?? undefined });
      if (!started || sessionGeneration !== id) return;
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
    toggleListValue(target, value) {
      const field = formFields.find((f) => f.target === target && f.type === "ARRAY");
      if (!field || !(field.options ?? []).some((o) => o.value === value)) return;
      const current = lists[target] ?? [];
      lists = { ...lists, [target]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] };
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
      guard();
      const sent = submission();
      const row = planRow();
      const enterPromoCode = getState().wantsPromoCode;
      booking = true;
      begin();
      try {
        // The plan's own checkout first: nothing is booked; the visitor comes back here, picks in the URL.
        if (row?.planToBuy && planRouteOf(row) === "link") {
          if (!member) throw new Error("Log in to buy this plan, then book with it.");
          const url = await startPlanCheckout(row.planToBuy.planId, planReturnUrl(sent.slot));
          window.location.href = url;
          return { kind: "redirect", url } as BookingResult;
        }
        const result = await withGenderFallback(sent, (picks) => bookService(service, sent.slot, sent.form, { ...picks, enterPromoCode }));
        if (result.kind === "redirect") {
          // In place when the checkout is warmed up on this page, else the Wix-hosted page.
          if (!result.checkoutId || !openCheckout(result.checkoutId)) window.location.href = result.url;
        } else {
          confirmed = result;
        }
        return result;
      } catch (e) {
        throw fail(e);
      } finally {
        booking = false;
        emit();
      }
    },
    async addToCart() {
      guard();
      if (planRow()?.planToBuy) throw new Error("A plan to buy goes to checkout with the booking.");
      if (addedToCart) return addedToCart;
      const sent = submission();
      addingToCart = true;
      begin();
      try {
        const added = await withGenderFallback(sent, (picks) => addBookingToCart(service, sent.slot, sent.form, picks));
        // Another time picked meanwhile is a new choice: it can still be booked or added.
        if (isCourse || selectedSlot?.key === sent.slot?.key) addedToCart = added;
        loadCart(); // the cart now holds it: its count, seats and totals
        return added;
      } catch (e) {
        throw fail(e);
      } finally {
        addingToCart = false;
        emit();
      }
    },
    async checkoutCart() {
      error = null;
      bookingFailure = null;
      emit();
      try {
        const result = await checkoutCurrentCart();
        if (result.kind === "redirect" && (!result.checkoutId || !openCheckout(result.checkoutId))) window.location.href = result.url;
        return result;
      } catch (e) {
        bookingFailure = bookingFailedError(e, service).failure;
        error = bookingFailure.message;
        emit();
        throw e;
      }
    },
    setWantsPromoCode(wants) {
      if (!getState().promoCodeOffered || wants === wantsPromoCode) return;
      wantsPromoCode = wants;
      emit();
    },
  };
}
