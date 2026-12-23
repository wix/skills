// Service rules and DTO mapping — transport-agnostic, imported by BOTH transports: ./services.ts
// (the SDK, managed Astro and React) and the REST twin in templates/bookings/rest/services.ts
// (fetch, a static site or a port to another language). Every rule about price, "Free", duration,
// media, staff, locations, deposits, the CTA state, and the payment option lives HERE, once. A raw
// entity may come from the SDK (`_id`, dates as Date, media as a `wix:image://` string) or from REST
// (`id`, dates as ISO strings, media as an { id, url, width, height } object); the mappers accept
// both. Imports are type-only so a strip to JS emits no imports.
import type {
  BookingCategory,
  BookingsSettings,
  CourseSpan,
  CtaState,
  Deposit,
  LocationOption,
  PaymentChoice,
  RateType,
  ServiceDetail,
  ServiceImage,
  ServiceLocation,
  ServiceSummary,
  ServiceType,
  StaffSummary,
  Waiver,
} from "./types";

/** A raw Services V2 entity as either transport returns it. */
export type Raw = Record<string, any>;
/** Media value + size → https URL. Injected: the SDK transport scales through @wix/sdk, REST through the URL form. */
export type ImgSrc = (value: any, width: number, height: number) => string;

/** The Wix Bookings app id — the cart's catalogReference.appId and the services filter. */
export const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";
/** Staff-member resource type id (ANY_RESOURCE fallback + staff filtering). */
export const STAFF_RESOURCE_TYPE_ID = "1cd44cf8-756f-41c3-bd90-3e2ffcaf1155";
/**
 * Requested on every service read: without STAFF_MEMBER_DETAILS `staffMemberDetails` is absent (staff
 * = []); without DISCOUNT_INFO_DETAILS `payment.discountInfo` is absent (no discount is ever shown).
 */
export const SERVICES_CONDITIONAL_FIELDS = ["STAFF_MEMBER_DETAILS", "DISCOUNT_INFO_DETAILS"] as const;
/** Listing page size — Wix's own list pages 20 at a time. */
export const SERVICES_PAGE_SIZE = 20;
/**
 * Reserved location-filter id for "held somewhere else" (custom or customer locations) — the same
 * literal Wix's service list accepts in `?location=`, never a real location GUID.
 */
export const OTHER_LOCATIONS_ID = "OTHER_LOCATIONS";

const SERVICE_TYPES: readonly string[] = ["APPOINTMENT", "CLASS", "COURSE"];
const RATE_TYPES: readonly string[] = ["FIXED", "VARIED", "CUSTOM", "NO_FEE", "SUBSCRIPTION"];

export const rawId = (raw: Raw | undefined | null): string => raw?._id ?? raw?.id ?? "";

export interface ServicesFilterOptions {
  slug?: string;
  /** These services only (a timetable resolving its sessions' services); at most 100. */
  ids?: string[];
  categoryId?: string | null;
  /** A business location id, or OTHER_LOCATIONS_ID for the custom/customer bucket. */
  locationId?: string | null;
}

/**
 * The filter every services read shares, in REST query-language form: this app's services, never
 * hidden ones (filtered by the SERVER — a page is never under-filled by hidden services), optionally
 * one slug (`mainSlug.name`), one category (`category.id`), one business location
 * (`locations.business.id`) or the "other locations" bucket (`locations.type` CUSTOM/CUSTOMER).
 * The SDK transport applies the same rules with its query builder.
 */
export function servicesFilter({ slug, ids, categoryId, locationId }: ServicesFilterOptions = {}): Raw {
  return {
    appId: BOOKINGS_APP_ID,
    hidden: false,
    ...(slug ? { "mainSlug.name": slug } : {}),
    ...(ids ? { id: { $in: ids } } : {}),
    ...(categoryId ? { "category.id": categoryId } : {}),
    ...(locationId === OTHER_LOCATIONS_ID
      ? { "locations.type": { $hasSome: ["CUSTOM", "CUSTOMER"] } }
      : locationId
        ? { "locations.business.id": locationId }
        : {}),
  };
}

/** The Query Categories body: only categories that hold at least one bookable service come back. */
export const CATEGORIES_QUERY: Raw = { filter: { services: {} } };
/** The Query Locations body: only business locations that host a visible service of this app. */
export const LOCATIONS_QUERY: Raw = { filter: { services: { appId: BOOKINGS_APP_ID, hidden: false } } };

/**
 * Whether an offset page has a successor: from the response's total when the server counted, else
 * from a full page (a short page is the last one).
 */
export function hasMorePage(meta: Raw | undefined | null, offset: number, count: number, limit: number): boolean {
  const total = meta?.total;
  if (typeof total === "number" && !meta?.tooManyToCount) return offset + count < total;
  return count >= limit;
}

/**
 * A media value the image helpers can resolve. The SDK hands over a `wix:image://v1/<id>/<name>#…`
 * string (or an https URL); REST hands over the image OBJECT with a bare file id — rebuilt into the
 * same `wix:image://` form the SDK produces, so imgSrc scales both identically.
 */
export function mediaValue(image: unknown): unknown {
  if (!image || typeof image === "string") return image;
  const o = image as Raw;
  const url: string = o.url ?? "";
  if (/^(https?:|wix:image:)/.test(url)) return url;
  if (o.id) return `wix:image://v1/${o.id}/${encodeURIComponent(o.filename ?? "")}#originWidth=${o.width ?? 0}&originHeight=${o.height ?? 0}`;
  return url;
}

/**
 * A Money value → display string, the way Wix's own bookings surfaces format it: whole amounts
 * without decimals ("€75"), fractional ones with two ("€49.99"); "" when the value or the currency
 * is missing — never a guessed currency (a USD default mislabels every non-USD site).
 */
export function formatPrice(value: string | number | undefined | null, currency: string | undefined | null, locale?: string): string {
  if (value == null || value === "" || !currency) return "";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  const digits = amount % 1 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "symbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** Money as the API sends it ({ value, currency }) → display string ("" when incomplete). */
export const formatMoney = (money: Raw | undefined | null, locale?: string): string => formatPrice(money?.value, money?.currency, locale);

/** "1 hr 30 min" / "45 min" / "2 hr" through Intl unit formatting ("" when unknown). */
export function durationLabel(minutes: number | null | undefined, locale?: string): string {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return "";
  try {
    const unit = (u: "hour" | "minute", n: number) => new Intl.NumberFormat(locale, { style: "unit", unit: u, unitDisplay: "short" }).format(n);
    if (minutes < 60) return unit("minute", minutes);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? unit("hour", hours) : `${unit("hour", hours)} ${unit("minute", rest)}`;
  } catch {
    return `${minutes} min`;
  }
}

/** A service offers add-ons when any of its groups holds add-on ids. */
export const hasAddOns = (raw: Raw): boolean => ((raw.addOnGroups ?? []) as Raw[]).some((g) => (g.addOnIds ?? []).length > 0);

export interface ResolvedPrice {
  rateType: RateType;
  price: string;
  priceFrom: boolean;
  priceAmount: number | null;
  currency: string;
  basePrice: string;
  discountName: string;
  calculatedAtCheckout: boolean;
  hasPricingPlans: boolean;
  free: boolean;
  pricePer: "" | "month";
  subscription: { payments: number } | null;
}

/**
 * The price a tile shows, by `payment.rateType` — Wix's own rule: FIXED → the price; VARIED → the
 * minimum with a "From" flag; CUSTOM → the owner's free text; NO_FEE → "Free" (Wix shows nothing;
 * a headless brief expects the word); SUBSCRIPTION (courses) → the amount per monthly payment, with
 * `pricePer: "month"` and the number of payments. A discount (from DISCOUNT_INFO_DETAILS) yields a concrete
 * discounted price only for a single FIXED price with no add-ons; otherwise it is "calculated at
 * checkout". A FIXED price of 0 counts as free too — it books without a checkout. A service paid
 * with a plan (`options.pricingPlan` or `pricingPlanIds`) is never free: NO_FEE then shows no price.
 */
export function resolvePrice(raw: Raw): ResolvedPrice {
  const payment: Raw = raw.payment ?? {};
  const rateType = (RATE_TYPES.includes(payment.rateType) ? payment.rateType : "NO_FEE") as RateType;
  // Paid with a plan: either field marks it (Wix's rule), and such a service is never "Free".
  const hasPricingPlans = ((payment.pricingPlanIds ?? []) as string[]).length > 0 || payment.options?.pricingPlan === true;
  let price = "";
  let priceFrom = false;
  let free = false;
  let pricePer: "" | "month" = "";
  let subscription: { payments: number } | null = null;
  let money: Raw | undefined; // the Money `price` was formatted from, for priceAmount
  switch (rateType) {
    case "FIXED":
      money = payment.fixed?.price;
      price = formatMoney(money);
      free = Number(payment.fixed?.price?.value ?? 0) === 0 && !hasPricingPlans;
      if (free) price = "Free";
      break;
    case "VARIED":
      money = payment.varied?.minPrice ?? payment.varied?.defaultPrice;
      price = formatMoney(money);
      priceFrom = !!price;
      break;
    case "CUSTOM":
      price = payment.custom?.description ?? "";
      break;
    case "NO_FEE":
      free = !hasPricingPlans;
      price = free ? "Free" : "";
      break;
    case "SUBSCRIPTION":
      money = payment.subscription?.amountPerBillingCycle;
      price = formatMoney(money);
      pricePer = price ? "month" : "";
      subscription = { payments: Number(payment.subscription?.totalPayments ?? 0) || 0 };
      break;
    default:
      break;
  }
  const discountName: string = payment.discountInfo?.discountName ?? "";
  const after = discountName && rateType === "FIXED" && !free && !hasAddOns(raw) ? formatMoney(payment.discountInfo?.priceAfterDiscount) : "";
  // The amount behind `price` (the discounted one when `price` shows it); a free NO_FEE service is 0.
  const amountOf = (m: Raw | undefined): number | null => (m?.value != null && m.value !== "" && Number.isFinite(Number(m.value)) ? Number(m.value) : null);
  const priceAmount = rateType === "NO_FEE" ? (free ? 0 : null) : rateType === "CUSTOM" ? null : amountOf(after ? payment.discountInfo?.priceAfterDiscount : money);
  return {
    rateType,
    price: after || price,
    priceFrom,
    priceAmount,
    currency: priceAmount == null ? "" : ((after ? payment.discountInfo?.priceAfterDiscount?.currency : money?.currency) ?? ""),
    basePrice: after ? price : "",
    discountName,
    calculatedAtCheckout: !!discountName && !after,
    hasPricingPlans,
    free,
    pricePer,
    subscription,
  };
}

/**
 * Deposit terms from the service's payment: `options.deposit` says a deposit is taken; the amount is
 * `fixed|varied.deposit` (a percentage deposit stores no amount — the server resolves it, so the
 * amount stays ""); `fullUpfrontPaymentAllowed` lets the visitor pay everything now instead.
 */
export function depositOf(raw: Raw): Deposit | null {
  const payment: Raw = raw.payment ?? {};
  const rate: Raw = payment.fixed ?? payment.varied ?? {};
  const value = rate.deposit?.value ?? rate.depositDetails?.amount?.value;
  const takesDeposit = payment.options?.deposit !== false && (payment.options?.deposit === true || (!!value && Number(value) > 0));
  if (!takesDeposit) return null;
  return {
    amount: formatMoney(rate.deposit ?? rate.depositDetails?.amount),
    fullUpfrontAllowed: rate.fullUpfrontPaymentAllowed === true,
  };
}

/** A service `locations[]` entry → DTO (BUSINESS carries the location's id and name). */
export function toLocation(raw: Raw): ServiceLocation {
  const type = (["BUSINESS", "CUSTOM", "CUSTOMER"].includes(raw.type) ? raw.type : "CUSTOM") as ServiceLocation["type"];
  return {
    id: type === "BUSINESS" ? rawId(raw.business) || rawId(raw) || null : null,
    name: raw.business?.name ?? raw.custom?.address?.formattedAddress ?? (type === "CUSTOMER" ? "Your location" : ""),
    type,
  };
}

/**
 * A Query Locations response → the listing's location options (sorted by name) and the "other
 * locations" flag. Sorted because the response carries no order the owner set: neither Query
 * Locations nor the Locations API has a position field.
 */
export function toLocationOptions(res: Raw | null | undefined): { locations: LocationOption[]; hasOtherLocations: boolean } {
  const locations = ((res?.businessLocations?.locations ?? []) as Raw[])
    .map((l) => ({ id: rawId(l.business) || rawId(l), name: l.business?.name ?? "" }))
    .filter((l) => l.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { locations, hasOtherLocations: res?.customLocations?.exists === true || res?.customerLocations?.exists === true };
}

/**
 * The site's business country (ISO-2) from a Query Locations response: the default business
 * location's `address.country`; null when it has none (another location's country is not the business's).
 */
export function businessCountryOf(res: Raw | null | undefined): string | null {
  const business = ((res?.businessLocations?.locations ?? []) as Raw[]).find((l) => l.business?.default === true)?.business;
  const country = business?.address?.country;
  return typeof country === "string" && country ? country : null;
}

/**
 * The business locations a visitor picks from on the service page, in the order the owner listed
 * them on the service (`service.locations`, the one order the owner sets), each once; custom and
 * customer locations, and a business location without an id, are not choices.
 */
export function businessLocationsOf(locations: ServiceLocation[] | null | undefined): ServiceLocation[] {
  const seen = new Set<string>();
  return (locations ?? []).filter((l) => {
    if (l.type !== "BUSINESS" || !l.id || seen.has(l.id)) return false;
    seen.add(l.id);
    return true;
  });
}

/**
 * The gallery (`media.items[].image`) in the owner's order, as https URLs at 1200px; items without
 * an image dropped. Wix stores no alt text for them, so `alt` is the service's name.
 */
export function galleryOf(raw: Raw, imgSrc: ImgSrc): ServiceImage[] {
  const alt: string = raw.name ?? "";
  return ((raw.media?.items ?? []) as Raw[])
    .map((item) => imgSrc(mediaValue(item?.image), 1200, 1200))
    .filter((url): url is string => !!url)
    .map((url) => ({ url, alt }));
}

/**
 * How many people one session takes: a CLASS's or COURSE's `defaultCapacity`; an APPOINTMENT's only
 * when it is a group appointment — `multipleParticipants.maxGroupSize` when the entity carries it
 * enabled, else a `defaultCapacity` above 1 (a one-to-one appointment has 1) unless the entity says
 * `enabled: false` — and null otherwise.
 */
export function groupSizeOf(raw: Raw): number | null {
  const capacity = Number(raw.defaultCapacity);
  const known = Number.isFinite(capacity) && capacity > 0 ? capacity : null;
  if (raw.type === "CLASS" || raw.type === "COURSE") return known;
  const group: Raw = raw.multipleParticipants ?? {};
  const max = Number(group.maxGroupSize);
  if (group.enabled === true && Number.isFinite(max) && max > 1) return max;
  // Turned off on the entity: one-to-one, whatever the capacity says.
  if (group.enabled === false) return null;
  return known && known > 1 ? known : null;
}

/**
 * An APPOINTMENT that takes a group: `multipleParticipants.enabled` when the entity carries it, else
 * a `defaultCapacity` above 1 (a one-to-one appointment has 1), the same reading as `groupSizeOf`.
 * False for classes and courses, which always take several people.
 */
export function isGroupAppointment(raw: Raw): boolean {
  if (raw.type !== "APPOINTMENT") return false;
  const group: Raw | undefined = raw.multipleParticipants;
  if (group && typeof group.enabled === "boolean") return group.enabled;
  return Number(raw.defaultCapacity) > 1;
}

/**
 * The fewest people one booking may hold: a group appointment's `multipleParticipants.minGroupSize`
 * (never above its largest group); 1 for everything else and when unset.
 */
export function minParticipantsOf(raw: Raw): number {
  if (!isGroupAppointment(raw)) return 1;
  const min = Math.floor(Number(raw.multipleParticipants?.minGroupSize));
  const max = groupSizeOf(raw);
  if (!Number.isFinite(min) || min <= 1) return 1;
  return max != null ? Math.min(min, max) : min;
}

/**
 * The listing's structured data: a schema.org ItemList of the services on the page, in their order,
 * each with its service page's absolute URL (`serviceUrl(slug)`), name and image. Stringify it into a
 * `<script type="application/ld+json">` with every "<" escaped (`jsonLdText`).
 */
export function servicesJsonLd(services: Pick<ServiceSummary, "slug" | "name" | "imageUrl">[], serviceUrl: (slug: string) => string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: services
      .filter((s) => s.slug)
      .map((s, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: serviceUrl(s.slug),
        name: s.name,
        ...(s.imageUrl ? { image: s.imageUrl } : {}),
      })),
  };
}

/** Structured data as the text of a JSON-LD script: "<" escaped so a name can't close the tag. */
export const jsonLdText = (data: unknown): string => JSON.stringify(data).replace(/</g, "\\u003c");

/** Staff from `staffMemberDetails` (needs STAFF_MEMBER_DETAILS), photo through the injected imgSrc. */
export function toStaff(raw: Raw, imgSrc: ImgSrc): StaffSummary[] {
  return ((raw.staffMemberDetails?.staffMembers ?? []) as Raw[])
    .map((m) => ({ id: m.staffMemberId ?? "", name: m.name ?? "", imageUrl: imgSrc(mediaValue(m.mainMedia?.image), 160, 160) }))
    .filter((m) => m.id);
}

/** An API date (Date on the SDK, ISO string on REST) → ISO string, or null. */
export function toIso(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const isMissingOrPast = (iso: string | null, now: number): boolean => !iso || new Date(iso).getTime() <= now;

/**
 * The instant policy stops booking (Wix's rule), or null when it never does: the first session's
 * start (less the late-booking limit) unless booking after start is on, and a course's last session
 * end — a course with no sessions closed from the start (the epoch). Only meaningful for services
 * with a fixed first session (classes, courses). An instant, not a flag: a cached page is shared
 * across time, so the visitor's clock decides (isTooLateToBook).
 */
export function bookingClosesAt(raw: Raw): string | null {
  const policy: Raw = raw.bookingPolicy ?? {};
  const first = toIso(raw.schedule?.firstSessionStart);
  const cutoffs: number[] = [];
  if (raw.type === "COURSE") cutoffs.push(new Date(toIso(raw.schedule?.lastSessionEnd) ?? 0).getTime());
  if (first && policy.bookAfterStartPolicy?.enabled !== true) {
    const lateMinutes = policy.limitLateBookingPolicy?.enabled ? (policy.limitLateBookingPolicy.latestBookingInMinutes ?? 0) : 0;
    cutoffs.push(new Date(first).getTime() - lateMinutes * 60_000);
  }
  return cutoffs.length ? new Date(Math.min(...cutoffs)).toISOString() : null;
}

/** Whether policy already forbids booking at `now`: `bookingClosesAt` has been reached. */
export function isTooLateToBook(closesAt: string | null, now = Date.now()): boolean {
  return closesAt !== null && new Date(closesAt).getTime() <= now;
}

/**
 * When booking a COURSE opens (Wix's rule): the first session's start less the early-booking limit
 * (`limitEarlyBookingPolicy.earliestBookingInMinutes`); null for other types, without the limit, or
 * without a session. An instant, not a flag, like `bookingClosesAt`: the visitor's clock decides
 * (isBeforeBookingOpens). Appointments and classes need no such date: their too-early times are not
 * bookable slots.
 */
export function bookingOpensAt(raw: Raw): string | null {
  if (raw.type !== "COURSE") return null;
  const policy: Raw = raw.bookingPolicy?.limitEarlyBookingPolicy ?? {};
  const minutes = policy.enabled === true ? Number(policy.earliestBookingInMinutes ?? 0) : 0;
  const first = toIso(raw.schedule?.firstSessionStart);
  if (!first || !(minutes > 0)) return null;
  return new Date(new Date(first).getTime() - minutes * 60_000).toISOString();
}

/** Whether booking hasn't opened yet at `now`: `bookingOpensAt` is still ahead. */
export function isBeforeBookingOpens(opensAt: string | null, now = Date.now()): boolean {
  return opensAt !== null && new Date(opensAt).getTime() > now;
}

/**
 * The CTA state, in Wix's order: online booking off → "notBookableOnline" (the service is shown, never
 * booked); a course that is full or too late to book is only viewable; a course whose booking hasn't
 * opened → "bookingNotOpenYet"; manual approval turns "Book" into "Request to book"; otherwise book.
 * `courseFull` comes from the course's sessions (the booking flow supplies it; the listing passes
 * false). `now` decides the opening date (a cached page is shared across time).
 */
export function ctaStateOf(
  service: Pick<ServiceSummary, "type" | "requiresManualApproval" | "tooLateToBook"> & Partial<Pick<ServiceSummary, "onlineBookingEnabled" | "bookingOpensAt">>,
  courseFull = false,
  now = Date.now(),
): CtaState {
  if (service.onlineBookingEnabled === false) return "notBookableOnline";
  if (service.type === "COURSE" && (courseFull || service.tooLateToBook)) return "viewCourse";
  if (service.type === "COURSE" && isBeforeBookingOpens(service.bookingOpensAt ?? null, now)) return "bookingNotOpenYet";
  if (service.requiresManualApproval) return "requestToBook";
  return "book";
}

/**
 * The owner's policy text (`bookingPolicy.customPolicyDescription`), "" unless it is enabled and has
 * text: Wix's service page shows it only when `enabled` is true (a Booking Policy's `enabled`
 * defaults to false).
 */
export function policyTextOf(raw: Raw): string {
  const custom: Raw = raw.bookingPolicy?.customPolicyDescription ?? {};
  const text = typeof custom.description === "string" ? custom.description.trim() : "";
  return custom.enabled === true ? text : "";
}

/**
 * The form the service's policy asks for before booking (`bookingPolicy.intakeFormPolicy`, timing
 * BEFORE_BOOKING), required or optional; null when it is off, has no form, or comes after booking.
 */
export function waiverOf(raw: Raw): Waiver | null {
  const policy: Raw = raw.bookingPolicy?.intakeFormPolicy ?? {};
  if (policy.enabled !== true || !policy.formId || policy.timing !== "BEFORE_BOOKING") return null;
  if (policy.completionRequirement === "REQUIRED_BEFORE_BOOKING") return { formId: policy.formId, required: true };
  if (policy.completionRequirement === "OPTIONAL") return { formId: policy.formId, required: false };
  return null;
}

/** Whether a COURSE has ended at `now` (its last session is over, or it has none); false for other types. */
export function isCourseEnded(course: CourseSpan | null, now = Date.now()): boolean {
  return !!course && isMissingOrPast(course.endDate, now);
}

/** A COURSE's span from its schedule; null for other types. */
export function courseSpanOf(raw: Raw, now = Date.now()): CourseSpan | null {
  if (raw.type !== "COURSE") return null;
  const endDate = toIso(raw.schedule?.lastSessionEnd);
  return { startDate: toIso(raw.schedule?.firstSessionStart), endDate, ended: isMissingOrPast(endDate, now) };
}

/** True for the three known types; an unknown type never becomes a DTO (Wix's own list would not render it either). */
export const isKnownType = (raw: Raw): boolean => SERVICE_TYPES.includes(raw.type);

/**
 * A by-slug read that resolved to no bookable service. The slug lookup is a query, and a query
 * answers a missing slug with an empty 200, so the miss is raised here, once, for both transports.
 */
export class BookingsNotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "BookingsNotFoundError";
  }
}

/** The read threw because the service doesn't exist, is hidden, or is of an unknown type — the page's 404. */
export function isNotFound(e: unknown): boolean {
  return e instanceof BookingsNotFoundError;
}

/** Wix rejected a listing filter as malformed (a `?category=`/`?location=` that isn't an id) — the page's 400. */
export function isInvalidFilter(e: unknown): boolean {
  const err = (e ?? {}) as { code?: unknown; details?: { applicationError?: { code?: unknown } } };
  return (err.details?.applicationError?.code ?? err.code) === "INVALID_FILTER";
}

export function toSummary(raw: Raw, imgSrc: ImgSrc): ServiceSummary {
  const priced = resolvePrice(raw);
  const durationMinutes: number | null = raw.schedule?.availabilityConstraints?.sessionDurations?.[0] ?? null;
  const type = (isKnownType(raw) ? raw.type : "APPOINTMENT") as ServiceType;
  const requiresManualApproval = raw.onlineBooking?.requireManualApproval === true;
  const closesAt = bookingClosesAt(raw);
  const tooLateToBook = isTooLateToBook(closesAt);
  const opensAt = bookingOpensAt(raw);
  const onlineBookingEnabled = raw.onlineBooking?.enabled !== false;
  return {
    id: rawId(raw),
    slug: raw.mainSlug?.name ?? raw.supportedSlugs?.[0]?.name ?? "",
    name: raw.name ?? "",
    tagLine: raw.tagLine ?? "",
    type,
    ...priced,
    durationMinutes,
    durationLabel: durationLabel(durationMinutes),
    imageUrl: imgSrc(mediaValue(raw.media?.mainMedia?.image), 800, 800),
    categoryId: rawId(raw.category) || null,
    categoryName: raw.category?.name ?? "",
    scheduleId: rawId(raw.schedule) || null,
    staff: toStaff(raw, imgSrc),
    locations: ((raw.locations ?? []) as Raw[]).map(toLocation),
    conferencing: raw.conferencing?.enabled === true,
    hasAddOns: hasAddOns(raw),
    requiresManualApproval,
    onlineBookingEnabled,
    bookingOpensAt: opensAt,
    bookingClosesAt: closesAt,
    tooLateToBook,
    ctaState: ctaStateOf({ type, requiresManualApproval, tooLateToBook, onlineBookingEnabled, bookingOpensAt: opensAt }),
    defaultCapacity: raw.defaultCapacity ?? null,
    maxParticipantsPerBooking: raw.bookingPolicy?.participantsPolicy?.maxParticipantsPerBooking ?? null,
    groupSize: groupSizeOf(raw),
    groupAppointment: isGroupAppointment(raw),
    minParticipants: minParticipantsOf(raw),
    deposit: depositOf(raw),
    offeredDays: [],
  };
}

export function toDetail(raw: Raw, imgSrc: ImgSrc): ServiceDetail {
  const summary = toSummary(raw, imgSrc);
  const online = raw.payment?.options?.online === true;
  const inPerson = raw.payment?.options?.inPerson === true;
  const subscription = summary.rateType === "SUBSCRIPTION";
  // Derive — never hardcode "ONLINE": a free/pay-in-person service booked ONLINE gets rejected by the
  // cart with INSUFFICIENT_INVENTORY. Online-only → ONLINE; in-person-only → OFFLINE; both/neither → ONLINE.
  // A SUBSCRIPTION course is paid online whatever the options say (its monthly payments).
  const paymentOption: PaymentChoice = !subscription && !online && inPerson ? "OFFLINE" : "ONLINE";
  return {
    ...summary,
    description: raw.description ?? "",
    images: galleryOf(raw, imgSrc),
    formId: rawId(raw.form) || null,
    paymentOption,
    // Both → the visitor chooses (a deposit applies only while ONLINE is chosen). Nothing to choose
    // for a free service or a SUBSCRIPTION course.
    paymentOptions: online && inPerson && !summary.free && !subscription ? ["ONLINE", "OFFLINE"] : [paymentOption],
    planOnly: !online && !inPerson && summary.hasPricingPlans,
    cancellationFeeEnabled: raw.bookingPolicy?.cancellationFeePolicy?.enabled === true,
    saveCreditCardEnabled: raw.bookingPolicy?.saveCreditCardPolicy?.enabled === true,
    course: courseSpanOf(raw),
    policyText: policyTextOf(raw),
    waiver: waiverOf(raw),
  };
}

/** The by-slug query's first row as a detail; none, or an unknown type, throws BookingsNotFoundError (a real 404, never a fallback). */
export function visibleService(raw: Raw | undefined | null, imgSrc: ImgSrc): ServiceDetail {
  if (!raw || !isKnownType(raw)) throw new BookingsNotFoundError("Service");
  return toDetail(raw, imgSrc);
}

export function toCategory(raw: Raw): BookingCategory {
  return { id: rawId(raw), name: raw.name ?? "" };
}

/** Categories in the owner's order (`sortOrder`), ids present. */
export function toCategories(raws: Raw[]): BookingCategory[] {
  return [...raws].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map(toCategory).filter((c) => c.id);
}

/** Bookings settings (the SDK returns the entity, REST wraps it in `bookingsSettings`); the Wix default is the business zone. */
export function toBookingsSettings(raw: Raw | null | undefined): BookingsSettings {
  const settings: Raw = raw?.bookingsSettings ?? raw ?? {};
  return {
    displayTimeZone: settings.displayTimeZone?.basedOn === "CUSTOMER_TIME_ZONE" ? "CUSTOMER" : "BUSINESS",
    customerCanChange: settings.displayTimeZone?.customerCanChange === true,
    multiServiceAppointments: settings.multiServiceAppointments?.enabled === true,
  };
}

/** The settings when they can't be read — Wix's own fallback: business zone, no switching. */
export const DEFAULT_BOOKINGS_SETTINGS: BookingsSettings = { displayTimeZone: "BUSINESS", customerCanChange: false, multiServiceAppointments: false };
