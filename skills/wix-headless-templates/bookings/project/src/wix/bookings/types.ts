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
  /**
   * `price` as a number with its currency, for totals (a booking summary); never render these.
   * FIXED: the price (after a discount `price` shows); VARIED: the lowest; SUBSCRIPTION: per month;
   * 0 for a free service; null for CUSTOM and when the site sent no amount. `currency` "" then.
   */
  priceAmount: number | null;
  currency: string;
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
  /**
   * How many people one session takes, to show on the card ("Up to 12 people"): a class's or a
   * course's capacity (`defaultCapacity`), a group appointment's largest group; null for a one-to-one
   * appointment and when unknown. Seats LEFT on a session are the slot's `remainingCapacity`.
   */
  groupSize: number | null;
  /**
   * APPOINTMENT only: one session takes a group (`multipleParticipants`), so the visitor says how
   * many people come; Wix prices it per session, not per person. False for a one-to-one
   * appointment, a class and a course.
   */
  groupAppointment: boolean;
  /** The fewest people one booking may hold: a group appointment's smallest group (`minGroupSize`); 1 otherwise. */
  minParticipants: number;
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
  /**
   * The service's gallery (`media.items`), in the owner's order, as https URLs; [] when it has none.
   * `alt` is the service's name (Wix stores no alt text for these). `imageUrl` stays the main image.
   */
  images: ServiceImage[];
  /** The @wix/forms booking-form id (null → the contact-basics fallback form). */
  formId: string | null;
  /** The payment option a booking sends when the visitor makes no choice ("ONLINE" | "OFFLINE"). */
  paymentOption: PaymentChoice;
  /** The ways the visitor may pay: both when the service takes online and in-person payment, else the one it takes; one for a free service and for a SUBSCRIPTION course (ONLINE). */
  paymentOptions: PaymentChoice[];
  /**
   * The service is sold only through a pricing plan (`hasPricingPlans`, no online or in-person
   * payment): it books only with a plan row of the booking flow (`planRows` — a plan the member
   * owns, or "Buy plan & book").
   */
  planOnly: boolean;
  /** True → checkout is always required regardless of price (cancellation-fee policy). */
  cancellationFeeEnabled: boolean;
  /** True → checkout is always required regardless of price (save-credit-card policy: the card goes on file there). */
  saveCreditCardEnabled: boolean;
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

/** One gallery image of a service. */
export interface ServiceImage {
  url: string;
  alt: string;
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

/** One price of a service priced by rule: the location, the time or the group size it applies to, and the price. */
export interface PriceRuleChoice {
  id: string;
  /**
   * LOCATION: the location's name; DATE_TIME: the owner's name for the rule ("Weekends"), else the
   * rule in short ("Sat–Sun", "Fri 18:00–22:00", "Dec"); NUMBER_OF_PARTICIPANTS: the range's name
   * ("Small group"), else its bounds ("1–3 people", "4+ people").
   */
  label: string;
  /** Formatted price ("" when the site sent no currency). */
  price: string;
  priceAmount: number;
  currency: string;
  /** LOCATION only: the business location this price applies to; null otherwise. */
  locationId: string | null;
  /** DATE_TIME only: the rule as Wix returns it (`hoursAndDaysRule`, `monthsRule` or `dateRangeRule`), read by `rulePriceFor`; null otherwise. */
  dateTime: Record<string, any> | null;
  /** NUMBER_OF_PARTICIPANTS only: the group sizes the price applies to, inclusive (`max` null = no upper bound); null otherwise. */
  participants: { min: number; max: number | null } | null;
}

/**
 * How a VARIED-price service is priced when the visitor picks nothing: by the business location the
 * slot is at (LOCATION), by when the slot starts (DATE_TIME), or by how many people come
 * (NUMBER_OF_PARTICIPANTS). LOCATION and DATE_TIME: the booking sends no choice, Wix prices it from
 * the booked slot, and the flow shows the price the selected slot gets. NUMBER_OF_PARTICIPANTS: the
 * flow asks Wix's Preview Price for the picked count and slot, shows that total, and books the range
 * Wix chose.
 */
export interface PriceRule {
  type: "LOCATION" | "DATE_TIME" | "NUMBER_OF_PARTICIPANTS";
  choices: PriceRuleChoice[];
  /** NUMBER_OF_PARTICIPANTS only: the service also has a DATE_TIME option, so the preview sends the slot's local times with the count. */
  withDateTime?: boolean;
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
  /** The owner lets visitors book several appointments back to back in one visit (multi-service appointments); absent = off. */
  multiServiceAppointments?: boolean;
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
  /** The service the slot belongs to (a timetable lists several services' sessions). */
  serviceId: string | null;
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
  /**
   * True when the request asked for a staff gender and Wix refused it (REQUESTED_GENDER_NOT_ALLOWED):
   * the slots are the ones without the gender. The flow stops sending it for the visit and narrows the
   * times to the staff of that gender itself (staffOfGender), booking one of them by name.
   */
  genderRejected?: boolean;
}

/** "Any female staff member" / "any male staff member" — narrows ANY_RESOURCE by gender (appointments). */
export type RequestedGender = "ANY_FEMALE" | "ANY_MALE";

/** One class session on the timetable: a Slot of any service, with the service it books. */
export interface TimetableSession {
  /** Unique per session (the event id when there is one) — React keys go here. */
  key: string;
  eventId: string | null;
  serviceId: string;
  /** The service's name (the session's own title when they differ is `title`). */
  serviceName: string;
  serviceSlug: string;
  title: string;
  /** Local wall-clock "YYYY-MM-DDThh:mm:ss" in the timetable's `timeZone`. */
  startLocal: string;
  endLocal: string;
  dayKey: string;
  /** "9:00 AM" — the start; `endLabel` the end. */
  label: string;
  endLabel: string;
  durationMinutes: number;
  /** False for a full or policy-blocked session ("Full"). */
  bookable: boolean;
  totalCapacity: number | null;
  remainingCapacity: number | null;
  waitlistCapacity: number | null;
  location: ServiceLocation | null;
  staff: { id: string; name: string }[];
  /** The service page with this session picked (`?date=&time=`, `&location=` at a business location). */
  href: string;
}

/** One day of the timetable — every day of the window, [] sessions on a day without any. */
export interface TimetableDay {
  dayKey: string;
  dayLabel: string;
  sessions: TimetableSession[];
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

/**
 * What a calculated cart comes to (Calculate Current Cart), every amount formatted in the cart's
 * currency; "" when Wix sent none (and `discount` when nothing is off).
 */
export interface CartTotals {
  subtotal: string;
  /** Off the subtotal ("" when no discount applies); `discountNames` names them. */
  discount: string;
  discountNames: string[];
  tax: string;
  total: string;
  /** Due at checkout, and left to pay in person or later ("" when nothing is). */
  payNow: string;
  payLater: string;
}

/** One line of a booking summary: an add-on ("+ Scalp massage × 2") with its price ("" when free). */
export interface BookingSummaryLine {
  label: string;
  price: string;
}

/**
 * What the visitor is about to book, as a summary beside the form renders it. Built from the
 * selection; the totals are the selection's sum where every amount is known, and Wix's own
 * calculation (`cartTotals`) of the visitor's current cart once it holds bookings.
 */
export interface BookingSummary {
  serviceName: string;
  /** "Mon, Jan 4 · 10:00 AM" for the selected slot, the course's first day for a course; "" until picked. */
  dateTime: string;
  /** The slot's location name (else the service's one location); "" when none. */
  location: string;
  /** The named staff member, else the slot's one staff member; "" for anyone. */
  staff: string;
  /** "1 hr 30 min": the chosen length, plus the minutes add-ons add; "" when unknown. */
  duration: string;
  participants: number;
  /** The price as the CTA shows it (per person or for the booking, `priceCovers`). */
  price: string;
  priceFrom: boolean;
  priceCovers: "person" | "booking";
  /** The pre-discount price to show struck through ("" when no discount applies to `price`). */
  basePrice: string;
  /** The discount's name ("" when none); `discountAtCheckout`: its amount is only known at checkout. */
  discountName: string;
  discountAtCheckout: boolean;
  /** The selected add-ons, one line each. */
  addOns: BookingSummaryLine[];
  /** The selection's total (price × participants when per person, plus add-ons); "" when an amount is unknown. */
  subtotal: string;
  /** Pay now and later for the selection: online — all of it (or the deposit) now; in person — all of it later. "" when unknown. */
  payNow: string;
  payLater: string;
  /** Tax is added at checkout (Wix calculates it on the cart). */
  taxAtCheckout: boolean;
  /** The visitor's current cart as Wix calculated it (subtotal, tax, pay now / later); null while it holds no bookings or can't be read. */
  cartTotals: CartTotals | null;
  /**
   * The plan paying for the booking (the picked plan row: its name, and what is left or what it
   * includes); null/absent when none. While a plan pays, the selection's amounts are "" (Wix prices
   * the add-ons and the plan at checkout).
   */
  plan?: { name: string; detail: string; kind: "owned" | "buy" } | null;
}

/** The visitor's current cart as the booking flow uses it. */
export interface CartState {
  /** Lines in the cart, of any app (0 when there is no cart). */
  count: number;
  /** How many of them are bookings. */
  bookings: number;
  /** Calculated totals once it holds bookings; null otherwise or until read. */
  totals: CartTotals | null;
  /** The cart has been read (false until then: wait before offering a promo code). */
  loaded: boolean;
}

/** What addToCart() leaves: the bookings it created and the cart they are in. */
export interface AddedToCart {
  bookingIds: string[];
  cartId: string | null;
}

/** One part of a multi-service slot: a service's appointment in the sequence. */
export interface MultiServiceSlotPart {
  serviceId: string;
  scheduleId: string | null;
  startLocal: string;
  endLocal: string;
  /** Staff able to take this part (may be empty: any staff member still books). */
  staff: { id: string; name: string }[];
}

/** A time that fits every service back to back at one location (multi-service appointments). */
export interface MultiServiceSlot {
  /** Identity: start|end|location. */
  key: string;
  /** The first service's start and the last one's end, local "YYYY-MM-DDThh:mm:ss". */
  startLocal: string;
  endLocal: string;
  dayKey: string;
  label: string;
  bookable: boolean;
  location: ServiceLocation | null;
  /** One per service, in the visitor's order. */
  parts: MultiServiceSlotPart[];
}

/**
 * The outcome of book(): a checkout to pay in, or it's done. `checkoutId` (the Wix checkout's)
 * opens in place; `url` is the full page, and the only one for a plan's own checkout.
 */
export type BookingResult =
  | { kind: "redirect"; url: string; checkoutId?: string }
  | { kind: "confirmed"; bookingId: string; orderId: string | null };

/** The signed-in member as the booking flow needs them; the flow holds null for a visitor. */
export interface BookingMember {
  memberId: string;
  /** The member's contact: the key Wix matches their existing bookings by. */
  contactId: string;
}

/** A pricing plan the member owns that covers the service (one eCommerce existing membership). */
export interface OwnedPlan {
  /** The membership the cart line pays with (List Existing Memberships' opaque id). */
  id: string;
  /** The app that provides the membership (Wix Pricing Plans). */
  appId: string;
  name: string;
  /** Credits or sessions left; null for an unlimited plan. */
  creditsLeft: number | null;
  /** What the plan started with; null for an unlimited plan or when unknown. */
  creditsTotal: number | null;
  /** Credits one booking of this service costs; null when Wix prices it at one (sessions, or unknown). */
  creditCost: number | null;
  /** The balance counts sessions (a punch card), not credits. */
  sessionBased: boolean;
  /** ISO instant the plan ends; null when it doesn't or it couldn't be read. */
  expiresAt: string | null;
}

/** A pricing plan the visitor could buy to book the service with. */
export interface PlanToBuy {
  planId: string;
  /** The plan's pricing variant (its cart line carries it); null for a plan with one price. */
  pricingVariantId: string | null;
  name: string;
  description: string;
  /** The plan's price, formatted ("$120", "Free"); "" when unknown. */
  price: string;
  /**
   * The eCommerce benefit id that pays for the service once the plan is bought (List Purchasable
   * Plans): the booking's cart line names it. "" when eCommerce gave none: the plan is sold through its
   * own checkout.
   */
  benefitId: string;
  /** What the plan grants for the service; null for an unlimited plan. */
  included: { total: number | null; sessionBased: boolean; creditCost: number | null } | null;
  /** The buyer picks a start date or fills a form at purchase: only the plan's own checkout can sell it. */
  needsDetails: boolean;
}

/**
 * A payment row a plan makes, beside "Pay online" / "Pay in person": "owned" — "Pay with <plan>"
 * (`detail`: sessions or credits left and the end date; `cost`: what this booking takes); "buy" —
 * a plan to buy (`detail`: what it includes; `cost`: its price). A disabled row is rendered with
 * `disabledReason` and can't be picked.
 */
export interface PlanPaymentRow {
  /** `plan:<membership id>` or `buy:<plan id>` — what setPlanChoice takes. */
  id: string;
  kind: "owned" | "buy";
  label: string;
  detail: string;
  cost: string;
  disabled: boolean;
  disabledReason: string;
  plan: OwnedPlan | null;
  planToBuy: PlanToBuy | null;
}

/**
 * The visitor already holds a confirmed booking of this class session or course. `confirm`: a
 * member — show `title` and `message` as a step with "Book Anyways" (dismissAlreadyBooked) and "Go
 * Back" (goBackFromAlreadyBooked); booking waits for it. A visitor: show `message` as a notice.
 */
export interface AlreadyBooked {
  bookingId: string;
  /** "9:00 am"; "" when unknown. */
  startTime: string;
  confirm: boolean;
  title: string;
  message: string;
}

/** A member's booking being moved to another time. */
export interface RescheduledBooking {
  bookingId: string;
  /** The booking's revision, which the move sends; null when it has none. */
  revision: string | null;
  serviceId: string | null;
  /** Only an appointment or a class session can move online. */
  kind: "appointment" | "class" | "other";
  /** The booked start (ISO); null when unreadable. */
  startDate: string | null;
  /** How long the booking runs (minutes, add-ons included): an appointment moves at this length; null when unreadable. */
  durationMinutes?: number | null;
  participants: number;
  /** Add-ons booked with it: they stay, so the times listed fit them. */
  addOnIds: string[];
  /** The booked business location; the times open there. */
  locationId: string | null;
  /** A customer's own address the booking keeps; null when the location isn't one. */
  customAddress: string | null;
  /** When the pricing plan that paid for it ends (ISO): it can't move to a time that starts after. null when no plan paid, the plan never ends, or it couldn't be read. */
  validUntil: string | null;
  /**
   * Wix's answer to whether the customer may move it: false when the policy doesn't allow it, or the
   * service's price varies (by option, length, location, date or group size, or a "From" price), an add-on the service dropped, a service offered
   * at several durations, or a back-to-back booking. null when unknown.
   */
  allowed?: boolean | null;
}

/**
 * Where a reschedule stands: `loading`, `ready` (pick a time, then confirmReschedule()); the rest stop it
 * with `reschedule.message`: `loginRequired`, `notFound`, `accessDenied`, `failed`, `wrongService`
 * (the booking is another service's), `notReschedulable` (not an appointment or a class, or Wix doesn't allow it).
 */
export type RescheduleStatus = "loading" | "ready" | "loginRequired" | "notFound" | "accessDenied" | "failed" | "wrongService" | "notReschedulable";

/** The reschedule state of a booking surface opened with `?bookingId=`. */
export interface RescheduleState {
  status: RescheduleStatus;
  booking: RescheduledBooking | null;
  /** The sentence for the status ("Log in to reschedule your booking."); after a move, "Your booking has been rescheduled"; "" while loading or ready. */
  message: string;
  /** The move went through. */
  done: boolean;
}
