// Bookings DTOs — the serializable shapes every hook, component, and page consumes.
// Plain JSON: safe as Astro island props or across server/client boundaries. Images are
// resolved https URLs; every displayable price is a ready formatted string ("" when the
// site sent no currency — the surface omits it, never guesses one).

/** The three Wix Bookings service types. Anything else never becomes a DTO. */
export type ServiceType = "APPOINTMENT" | "CLASS" | "COURSE";

/** How the service is priced (Services V2 `payment.rateType`). */
export type RateType = "FIXED" | "VARIED" | "CUSTOM" | "NO_FEE" | "SUBSCRIPTION";

/**
 * What the one CTA does: book now, send a request the owner approves, or nothing to book —
 * a full or ended course is only viewable (`viewCourse`), a course whose booking hasn't opened
 * yet waits (`bookingNotOpenYet`, see `bookingOpensAt`), and a service the owner turned online
 * booking off for is shown but never booked (`notBookableOnline`).
 */
export type CtaState = "book" | "requestToBook" | "viewCourse" | "bookingNotOpenYet" | "notBookableOnline";

export type Weekday = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";

/** Where a service (or one slot) takes place. BUSINESS locations have an id; CUSTOM/CUSTOMER don't. */
export interface ServiceLocation {
  id: string | null;
  name: string;
  type: "BUSINESS" | "CUSTOM" | "CUSTOMER";
}

/** A staff member as the service lists them; `id` is the resource GUID used for filtering and booking. */
export interface StaffSummary {
  id: string;
  name: string;
  /** Resolved https URL ("" when the staff member has no photo). */
  imageUrl: string;
}

/** Deposit terms when the service takes one; null otherwise. */
export interface Deposit {
  /** Formatted deposit amount ("" when the deposit is a percentage — the server resolves it at booking). */
  amount: string;
  /** True when the visitor may choose to pay the full price upfront instead. */
  fullUpfrontAllowed: boolean;
}

/** A service as a listing/grid tile needs it. */
export interface ServiceSummary {
  id: string;
  slug: string;
  name: string;
  tagLine: string;
  type: ServiceType;
  rateType: RateType;
  /**
   * Display-ready price: FIXED → "€75"; VARIED → the lowest price (render "From €30", see `priceFrom`);
   * CUSTOM → the owner's text ("Ask for a quote"); NO_FEE → "Free"; "" when nothing can be shown.
   */
  price: string;
  /** True for VARIED pricing — `price` is the minimum, prefix it ("From €30"). */
  priceFrom: boolean;
  /** The pre-discount price when a discount applies to a FIXED price ("" otherwise) — render struck through. */
  basePrice: string;
  /** The discount's name when one applies ("" otherwise). */
  discountName: string;
  /** True when a discount applies but the amount is only known at checkout (VARIED, add-ons). */
  calculatedAtCheckout: boolean;
  /** True when the service can be paid with a pricing plan / membership (`options.pricingPlan` or linked plans). */
  hasPricingPlans: boolean;
  /** NO_FEE (or a FIXED price of 0) and not paid with a plan: books without a checkout. */
  free: boolean;
  /** What `price` is charged per: "month" for a SUBSCRIPTION course, else "" (the whole service). */
  pricePer: "" | "month";
  /** SUBSCRIPTION only: how many monthly payments the course takes; null otherwise. */
  subscription: { payments: number } | null;
  /** Session length in minutes (appointments; classes and courses may have none). */
  durationMinutes: number | null;
  /** "1 hr 30 min" / "45 min" ("" when unknown). */
  durationLabel: string;
  /** Resolved https URL ("" when the service has no image). */
  imageUrl: string;
  categoryId: string | null;
  categoryName: string;
  /** The service's schedule id — classes/courses hang their sessions on it; a COURSE books this whole schedule. */
  scheduleId: string | null;
  staff: StaffSummary[];
  locations: ServiceLocation[];
  /** Sessions carry a video-conference link. */
  conferencing: boolean;
  /** The service offers add-ons (next-availability is not shown for these; the add-ons load on the booking page). */
  hasAddOns: boolean;
  /** The owner approves each booking by hand: the CTA is "Request to book", and success is a sent request. */
  requiresManualApproval: boolean;
  /** False: the owner turned online booking off; the service is shown, `ctaState` is "notBookableOnline". */
  onlineBookingEnabled: boolean;
  /**
   * COURSE only: ISO instant booking opens (the first session's start less the early-booking limit);
   * null when there is no limit or no session. Before it, `ctaState` is "bookingNotOpenYet": show
   * "Booking opens <date>".
   */
  bookingOpensAt: string | null;
  /** ISO instant the late/after-start booking policy stops booking (courses: start or end); null = never. */
  bookingClosesAt: string | null;
  /** `bookingClosesAt` had passed when this was read — a snapshot; the booking flow re-checks it against the visitor's clock. */
  tooLateToBook: boolean;
  /** CTA state from the policy when this was read; the booking flow recomputes it with the clock and a course's fullness (`ctaState` there). */
  ctaState: CtaState;
  /** Seats per session (classes/courses) — 1 for appointments; null when unknown. */
  defaultCapacity: number | null;
  /** Policy cap on participants per booking; null when the policy sets none. */
  maxParticipantsPerBooking: number | null;
  deposit: Deposit | null;
  /** Weekly days a class/course meets (from its recurring sessions) — filled by the listing store, [] until then. */
  offeredDays: Weekday[];
}

/** The fixed span of a COURSE (its sessions' first start and last end). */
export interface CourseSpan {
  /** ISO instants; null when the course has no sessions yet. */
  startDate: string | null;
  endDate: string | null;
  /** The last session was over (or none existed) when this was read — a snapshot; the booking flow's `courseEnded` re-checks the clock. */
  ended: boolean;
}

/** A service as the booking page needs it. */
export interface ServiceDetail extends ServiceSummary {
  /** Description HTML/text as stored. */
  description: string;
  /** The @wix/forms booking-form id (null → the contact-basics fallback form). */
  formId: string | null;
  /** The payment option a booking sends when the visitor makes no choice ("ONLINE" | "OFFLINE"). */
  paymentOption: PaymentChoice;
  /** The ways the visitor may pay: both when the service takes online and in-person payment, else the one it takes; one for a free service and for a SUBSCRIPTION course (ONLINE). */
  paymentOptions: PaymentChoice[];
  /** The service is sold only through a pricing plan (`hasPricingPlans`, no online or in-person payment), so this layer cannot book it. */
  planOnly: boolean;
  /** True → checkout is always required regardless of price (cancellation-fee policy). */
  cancellationFeeEnabled: boolean;
  /** COURSE only; null for appointments and classes. */
  course: CourseSpan | null;
  /** The owner's policy text for this service ("Cancel at least 24 hours ahead…"); "" when none. Show it near the CTA. */
  policyText: string;
  /**
   * A form (a waiver or intake form) the owner asks for before booking; null when none. `required`:
   * Wix refuses the booking until the visitor has a valid submission; otherwise it is optional.
   */
  waiver: Waiver | null;
}

/** A waiver or intake form a service asks for before booking. */
export interface Waiver {
  formId: string;
  required: boolean;
}

/** How a booking is paid: at Wix checkout, or in person. */
export type PaymentChoice = "ONLINE" | "OFFLINE";

/** One choice of a service's price option, with its price. */
export interface PriceChoice {
  /** The choice's key: the staff member's resource id (STAFF_MEMBER), else the choice id, else a CUSTOM choice's text. */
  id: string;
  /** A CUSTOM choice without a choice id: its text, which the booking sends in place of the id; null otherwise. */
  custom: string | null;
  /** "Long", a staff member's name, or a duration ("1 hr 30 min"). */
  label: string;
  /** Formatted price of the service with this choice ("" when the site sent no currency). */
  price: string;
  priceAmount: number;
  currency: string;
  /** STAFF_MEMBER options: the staff member's resource id (the slot is booked with them); null otherwise. */
  staffId: string | null;
  /** DURATION options: the session length this choice books; null otherwise. */
  durationMinutes: number | null;
}

/**
 * The option a VARIED-price service is priced by: the visitor picks one choice, and the booking
 * carries it. A service has at most one. Options Wix prices by rule (date and time, number of
 * participants, location) have no choice to pick and never become one of these (see PriceRule).
 */
export interface PriceOption {
  id: string;
  /** The owner's name for a CUSTOM or DURATION option ("Hair length"); "" for STAFF_MEMBER or when unnamed. */
  name: string;
  type: "CUSTOM" | "STAFF_MEMBER" | "DURATION";
  choices: PriceChoice[];
}

/** One price of a service priced by rule: the location or the time it applies to, and the price. */
export interface PriceRuleChoice {
  id: string;
  /** LOCATION: the location's name; DATE_TIME: the owner's name for the rule ("Weekends"), else the rule in short ("Sat–Sun", "Fri 18:00–22:00", "Dec"). */
  label: string;
  /** Formatted price ("" when the site sent no currency). */
  price: string;
  priceAmount: number;
  currency: string;
  /** LOCATION only: the business location this price applies to; null otherwise. */
  locationId: string | null;
  /** DATE_TIME only: the rule as Wix returns it (`hoursAndDaysRule`, `monthsRule` or `dateRangeRule`), read by `rulePriceFor`; null otherwise. */
  dateTime: Record<string, any> | null;
}

/**
 * How a VARIED-price service is priced when the visitor picks nothing: by the business location the
 * slot is at (LOCATION) or by when the slot starts (DATE_TIME). The booking sends no choice; Wix
 * prices it from the booked slot. The flow shows the price the selected slot gets.
 */
export interface PriceRule {
  type: "LOCATION" | "DATE_TIME";
  choices: PriceRuleChoice[];
}

/** What the price-option read returns: the option the visitor picks from, or the rule Wix prices by. At most one is set. */
export interface ServicePricing {
  option: PriceOption | null;
  rule: PriceRule | null;
}

export interface BookingCategory {
  id: string;
  name: string;
}

/** A business location that hosts at least one bookable service (a listing filter option). */
export interface LocationOption {
  id: string;
  name: string;
}

/** Bookings settings the visitor-facing surfaces need. */
export interface BookingsSettings {
  /** Which zone times are shown in by default: the business's (the Wix default) or the visitor's. */
  displayTimeZone: "BUSINESS" | "CUSTOMER";
  /** The owner lets visitors switch between the two. */
  customerCanChange: boolean;
}

/** One time slot, appointment or class session. */
export interface Slot {
  /** Identity: start|end|location — two staff at the same time are ONE slot; React keys go here. */
  key: string;
  /** Local wall-clock strings "YYYY-MM-DDThh:mm:ss" (no Z) in the response's `timeZone`. */
  startLocal: string;
  endLocal: string;
  /** "YYYY-MM-DD" — for grouping slots by day. */
  dayKey: string;
  /** Display label, e.g. "9:00 AM". */
  label: string;
  /** False for a full class session or a policy-blocked time — render disabled ("Full"). */
  bookable: boolean;
  /** Seats: total and left (classes); null for appointments. */
  totalCapacity: number | null;
  remainingCapacity: number | null;
  /** Waitlist seats left when the class has a waitlist and the session is full; null otherwise. */
  waitlistCapacity: number | null;
  /** APPOINTMENT slots carry their own scheduleId; CLASS slots carry an eventId (+ title) instead. */
  scheduleId: string | null;
  eventId: string | null;
  eventTitle: string;
  location: ServiceLocation | null;
  /** Staff able to take this slot (may be empty — ANY_RESOURCE still books). */
  staff: { id: string; name: string }[];
}

/** A window of slots plus the IANA zone their local times are expressed in. */
export interface SlotsPage {
  slots: Slot[];
  /** The zone the server computed in — the one requested, or the business zone when none was sent. */
  timeZone: string | null;
}

/** One upcoming session of a class or course (informational — booking goes through a Slot / the course). */
export interface Session {
  id: string;
  title: string;
  startLocal: string;
  endLocal: string;
  dayKey: string;
  /** "Mon, Sep 7 · 9:00 AM" style label pieces: the day and the start time. */
  dayLabel: string;
  label: string;
  durationMinutes: number;
  staff: { id: string; name: string }[];
  totalCapacity: number | null;
  spotsLeft: number | null;
  isFullyBooked: boolean;
  isCancelled: boolean;
}

/** Seats on a COURSE, from its recurring sessions; null once the course has ended or has no sessions. */
export interface CourseAvailability {
  totalCapacity: number | null;
  spotsLeft: number | null;
  full: boolean;
}

/** An optional extra the visitor can add to a booking. */
export interface AddOn {
  id: string;
  name: string;
  /** Formatted price ("" when the add-on is free or the currency is unknown). */
  price: string;
  /** The same amount as a number (0 when none) with its currency — for totals; never render these. */
  priceAmount: number;
  currency: string;
  /** Extra minutes the add-on adds to the session; null for quantity-based add-ons. */
  durationMinutes: number | null;
  /** Max units of this add-on per booking; null when it is a one-off (0/1). */
  maxQuantity: number | null;
}

export interface AddOnGroup {
  id: string;
  name: string;
  /** The owner's question for this group ("Add a scalp massage?"). */
  prompt: string;
  /** Max distinct add-ons the visitor may pick from this group; null = unlimited. */
  maxSelectable: number | null;
  addOns: AddOn[];
}

/**
 * A booking-form field (flat, from the form summary + schema). Text fields' values are keyed by
 * `target` in `values`; an ADDRESS field's value is an object of parts in `addresses[target]`.
 */
export interface BookingFormField {
  target: string;
  label: string;
  /**
   * STRING: text (`control` says a dropdown or radio buttons); BOOLEAN: one checkbox,
   * its value "true" or ""; ARRAY: checkboxes, one per option (the values are in the store's
   * `lists[target]`); DATE: a date input ("YYYY-MM-DD"); the others as their names say.
   */
  type: "STRING" | "EMAIL" | "PHONE" | "NUMBER" | "URL" | "BOOLEAN" | "ARRAY" | "DATE" | "ADDRESS";
  /** How a STRING field with `options` is shown: a "dropdown" or "radio" buttons (pick one); absent = text. */
  control?: "dropdown" | "radio";
  /** The choices of a dropdown, radio or ARRAY field. Render `label`, store and send `value`. */
  options?: { label: string; value: string }[];
  /** The form marks it required — the only fields that gate `canBook`; the rest may stay empty. */
  required: boolean;
  /**
   * ADDRESS only: the parts to render, in order, `country` first. Which parts appear follows the
   * chosen country (Wix's per-country address templates), so re-read them after the country changes.
   */
  addressParts?: BookingAddressPart[];
  /** ADDRESS only: what recomputing the parts for a country needs. Not for rendering. */
  addressOverrides?: AddressOverrides;
  /**
   * ADDRESS: the owner's pre-selected country (ISO-2), already set as the value's `country`.
   * PHONE: the country the owner set for the number's code (ISO-2); the store's `phoneCountries`
   * holds the one in use (this, else the visitor's locale region, else "US").
   */
  defaultCountry?: string;
  /** PHONE only: the countries the owner accepts numbers from (ISO-2); absent means every country. */
  allowedCountries?: string[];
}

/** One part of an ADDRESS field — its own control; `sub` is also the key in the submitted object. */
export interface BookingAddressPart {
  /** `country`, `addressLine`, `streetName`, `streetNumber`, `city`, `subdivision`, `postalCode`, … */
  sub: string;
  /** "Postal code", or the country's own word for its subdivision ("State", "Province", "Region"). */
  label: string;
  required: boolean;
  /**
   * `country`: ISO-2 codes to offer (the owner's allowed countries, else every country).
   * `subdivision`: the country's states / provinces / regions (the bare code, "NY", which Create
   * Booking takes); absent when the country has none on record — render a text input then.
   */
  choices?: { value: string; label: string }[];
}

/** The owner's address settings, kept on the field so the parts can be recomputed for a country. */
export interface AddressOverrides {
  required: Record<string, boolean | undefined>;
  show: Record<string, boolean | undefined>;
  /** Empty means every country. */
  allowedCountries: string[];
}

/** The outcome of book(): either the browser is being redirected, or it's done. */
export type BookingResult =
  | { kind: "redirect"; url: string }
  | { kind: "confirmed"; bookingId: string; orderId: string | null };
