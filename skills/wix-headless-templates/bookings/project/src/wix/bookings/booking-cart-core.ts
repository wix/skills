// The visitor's current cart and what the booking flow decides from it — transport-agnostic, imported
// by BOTH transports (./booking.ts over the SDK, rest/booking.ts over fetch) and by the flow store:
// the Get Current Cart reading, the Add Line Items To Current Cart body (one line per BOOKING id),
// the one-location rule (a cart holds bookings of one business location), the Update Current Cart
// body sent after the first add, the Calculate Current Cart totals, the clash with what the cart
// already holds ("You already have this session in your cart"), the promo-code choice, and the booking
// summary. Raw entities may carry `_id` (SDK) or `id` (REST). Imports are type-only, so a strip to JS
// emits no imports.
import type { CartBooking, Raw } from "./booking-core";
import type { BookingSummary, BookingSummaryLine, CartTotals, PaymentChoice, ServiceDetail } from "./types";

/** The Wix Bookings app id — a cart line's catalogReference.appId (a copy of booking-core's). */
const BOOKINGS_APP_ID = "13d21c63-b5ec-5912-8397-c3a5ddb27a97";

/** Wix's code for a cart that already holds bookings at another business location. */
export const CART_DIFFERENT_LOCATION = "CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION";
/** What the visitor reads when the selection clashes with a booking already in their cart (Wix's own text). */
export const CART_CONFLICT_MESSAGE = "You already have this session in your cart. Please go back and make another selection.";
/** Shown beside the form while the cart holds bookings: Wix keeps the details given for those (Wix's own text). */
export const CART_NOTICE = "We'll use the info you provided for existing bookings in your cart.";
/** Shown under a ticked promo-code box (Wix's own text). */
export const PROMO_CODE_MESSAGE = "You'll be able to add your promo code on the checkout page.";

const rawId = (raw: Raw | undefined | null): string => raw?._id ?? raw?.id ?? "";

/** The visitor's current cart, as far as the booking flow needs it. */
export interface CurrentCart {
  cartId: string | null;
  /** Lines of any app. */
  count: number;
  /** The Bookings lines' booking ids (the line's catalog item id IS the booking id), in cart order. */
  bookingIds: string[];
  /** The business location the cart is tied to; null when none yet. */
  locationId: string | null;
}

/** The current cart with its bookings read (the seats each holds, its slot and staff member) — what fetchCurrentCart answers. */
export interface CurrentCartBookings extends CurrentCart {
  bookings: CartBooking[];
}

/** No cart yet: what a 404 from Get Current Cart means. */
export const EMPTY_CART: CurrentCart = { cartId: null, count: 0, bookingIds: [], locationId: null };

/** A Get Current Cart / Add Line Items / Update Current Cart response (SDK unwraps, REST wraps in `cart`) → CurrentCart. */
export function toCurrentCart(res: Raw | null | undefined): CurrentCart {
  const cart: Raw = res?.cart ?? res ?? {};
  const lines = (cart.lineItems ?? []) as Raw[];
  return {
    cartId: rawId(cart) || null,
    count: lines.length,
    bookingIds: lines.flatMap((line) => {
      const ref: Raw | undefined = line?.source?.catalogReference ?? line?.catalogReference;
      return ref?.appId === BOOKINGS_APP_ID && ref.catalogItemId ? [String(ref.catalogItemId)] : [];
    }),
    locationId: cart.businessInfo?.locationId ?? null,
  };
}

/**
 * The Add Line Items To Current Cart body: one line per booking (quantity 1; the booking carries the
 * seats). Paid with a plan the member owns (`membership`): each line carries it as `membershipPayment`.
 */
export function addToCurrentCartRequest(bookingIds: string[], membership?: { id: string; appId: string } | null): Raw {
  return {
    catalogItems: bookingIds.map((id) => ({
      quantity: 1,
      catalogReference: { catalogItemId: id, appId: BOOKINGS_APP_ID },
      ...(membership?.id ? { membershipPayment: { existingMembership: { appId: membership.appId, membershipId: membership.id } } } : {}),
    })),
  };
}

/**
 * A cart is tied to one business location: a booking at another one can't join it. Checked BEFORE
 * the booking is created, so a refused add leaves no booking behind. A cart without a location, or a
 * booking at no business location, never clashes.
 */
export const cartAtOtherLocation = (cart: Pick<CurrentCart, "locationId">, bookingLocationId: string | null | undefined): boolean =>
  !!bookingLocationId && !!cart.locationId && cart.locationId !== bookingLocationId;

/** The refusal the one-location rule throws, shaped like Wix's own so booking-errors-core maps its code to the visitor's sentence. */
export function differentLocationError(): Error {
  return Object.assign(new Error("The cart holds bookings at a different business location."), { details: { applicationError: { code: CART_DIFFERENT_LOCATION } } });
}

/** Every line in the cart (of any app) is one just added: the first add, when the cart takes the visitor's details. */
export const isFirstAdd = (cart: Pick<CurrentCart, "count" | "bookingIds">, addedIds: string[]): boolean =>
  cart.bookingIds.length > 0 && cart.count === cart.bookingIds.length && cart.bookingIds.every((id) => addedIds.includes(id));

/**
 * The Update Current Cart body after an add (`{ cart: { … } }`, only the fields given): the booking's
 * business location when the cart had none, and the contact the booking resolved on the first add —
 * so checkout doesn't ask for them again. null when there is nothing to send.
 */
export function currentCartUpdateRequest({ locationId, contact }: { locationId?: string | null; contact?: Raw | null }): Raw | null {
  const cart: Raw = {};
  if (locationId) cart.businessInfo = { locationId };
  if (contact) {
    const pick = (keys: string[]) => Object.fromEntries(keys.filter((k) => contact[k]).map((k) => [k, contact[k]]));
    const customer = pick(["firstName", "lastName", "phone", "email"]);
    if (Object.keys(customer).length) {
      cart.customerInfo = customer;
      const billing = pick(["firstName", "lastName", "phone"]);
      if (Object.keys(billing).length) cart.paymentInfo = { billingContact: billing };
    }
  }
  return Object.keys(cart).length ? { cart } : null;
}

/** An amount in a currency, formatted like every other price here; "" without a currency or a finite amount. */
export function formatAmount(amount: number | string | null | undefined, currency: string | null | undefined): string {
  if (amount == null || amount === "" || !currency) return "";
  const n = Number(amount);
  if (!Number.isFinite(n)) return "";
  const digits = n % 1 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "symbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}

/**
 * A Calculate Current Cart response → its totals, in the cart's currency (`businessInfo.currencyCode`,
 * else the payment currency). null without a summary. The discount shows only when something is off.
 */
export function toCartTotals(res: Raw | null | undefined): CartTotals | null {
  const summary: Raw | undefined = res?.summary;
  if (!summary) return null;
  const cart: Raw = res?.cart ?? {};
  const currency: string = cart.businessInfo?.currencyCode ?? cart.paymentInfo?.currencyCode ?? "";
  const price: Raw = summary.priceSummary ?? {};
  const pay: Raw = summary.paymentSummary ?? {};
  const fmt = (m: Raw | undefined, keepZero = true): string => {
    const amount = m?.amount;
    if (amount == null || amount === "" || (!keepZero && Number(amount) === 0)) return "";
    return formatAmount(amount, currency);
  };
  return {
    subtotal: fmt(price.subtotal),
    discount: fmt(price.discount, false),
    discountNames: ((summary.discounts ?? []) as Raw[]).map((d) => d?.name?.translated ?? d?.name?.original ?? "").filter(Boolean),
    tax: fmt(price.tax),
    total: fmt(price.total),
    payNow: fmt(pay.payNow ?? price.total),
    payLater: fmt(pay.payLater, false),
  };
}

/**
 * Whether the selection clashes with what the visitor's cart already holds (Wix's own two cases):
 * an appointment with the SAME named staff member at an overlapping time (back to back is fine;
 * "any staff" names no one to compare, and classes don't count — one teacher, many seats), or a
 * class session or course the cart's own seats already fill (`seatsLeft` the slot's open seats,
 * `heldInCart` the cart's seats in that same session). `slotStart`/`slotEnd` are the selected slot as
 * instants (ms; booking-core's `instantOf` of its local times in the zone they are shown in).
 */
export function cartConflict(
  { type, staffId, slotStart, slotEnd, seatsLeft, heldInCart = 0 }: {
    type: ServiceDetail["type"];
    staffId?: string | null;
    slotStart?: number | null;
    slotEnd?: number | null;
    seatsLeft?: number | null;
    heldInCart?: number;
  },
  items: CartBooking[],
): boolean {
  if (type !== "APPOINTMENT") return heldInCart > 0 && seatsLeft != null && seatsLeft > 0 && seatsLeft - heldInCart <= 0;
  if (!staffId || slotStart == null || slotEnd == null) return false;
  return items.some(
    (item) => !item.eventId && !item.scheduleId && item.staffId === staffId && item.start != null && item.end != null && slotStart < item.end && item.start < slotEnd,
  );
}

/**
 * The "I have a promo code" choice: offered where checkout would otherwise be skipped for a priced
 * service paid in person — the price above 0, paying OFFLINE (never while a plan pays: the store
 * leaves it out then), no cancellation-fee or save-card policy (those go through checkout anyway, with
 * their warning), and no bookings in the cart yet (a cart's bookings
 * are paid at its own checkout). Ticking it sends the booking through the Wix checkout page, where
 * the code is entered. Not until the cart has been read.
 */
export function promoCodeOffered({
  service,
  priceAmount,
  paymentOption,
  cartBookings,
  cartLoaded,
}: {
  service: Pick<ServiceDetail, "cancellationFeeEnabled" | "free"> & Partial<Pick<ServiceDetail, "saveCreditCardEnabled">>;
  priceAmount: number | null;
  paymentOption: PaymentChoice;
  cartBookings: number;
  cartLoaded: boolean;
}): boolean {
  return cartLoaded && cartBookings === 0 && !service.free && !service.cancellationFeeEnabled && !service.saveCreditCardEnabled && paymentOption === "OFFLINE" && (priceAmount ?? 0) > 0;
}

/** What the summary is built from: the flow's picks, already labelled by the store. */
export interface BookingSummaryInput {
  serviceName: string;
  dateTime: string;
  location: string;
  staff: string;
  duration: string;
  participants: number;
  /** The price as shown, what it covers, and its amount (null when unknown: no subtotal then). */
  price: string;
  priceFrom: boolean;
  priceCovers: "person" | "booking";
  priceAmount: number | null;
  currency: string;
  /** The service's own discount, only while `price` is the service's own price. */
  basePrice: string;
  discountName: string;
  discountAtCheckout: boolean;
  free: boolean;
  addOns: { name: string; priceAmount: number; currency: string; quantity: number }[];
  paymentOption: PaymentChoice;
  /** The deposit being paid now (formatted, "" for a percentage); null when none is. */
  deposit: string | null;
  cartTotals: CartTotals | null;
}

/**
 * The booking summary: the picks as given, one line per add-on ("+ Scalp massage × 2"), and the
 * selection's sum — price × participants when each pays it (else the price once) plus the add-ons —
 * only when every amount and the currency are known (a From price is never summed). Online: all of
 * it now, or the deposit now and the rest later; in person: all of it later. Tax is Wix's, at checkout.
 */
export function bookingSummaryOf(input: BookingSummaryInput): BookingSummary {
  const addOns: BookingSummaryLine[] = input.addOns.map((a) => ({
    label: `+ ${a.name}${a.quantity > 1 ? ` × ${a.quantity}` : ""}`,
    price: a.priceAmount > 0 ? formatAmount(a.priceAmount * a.quantity, a.currency) : "",
  }));
  const currency = input.currency || input.addOns.find((a) => a.currency)?.currency || "";
  const seats = input.priceCovers === "person" ? Math.max(1, input.participants) : 1;
  const extras = input.addOns.reduce((sum, a) => sum + (a.priceAmount > 0 ? a.priceAmount * a.quantity : 0), 0);
  const known = !input.priceFrom && input.priceAmount != null && !!currency && input.addOns.every((a) => a.priceAmount <= 0 || !a.currency || a.currency === currency);
  const total = known ? (input.priceAmount as number) * seats + extras : null;
  const subtotal = total == null ? "" : input.free && total === 0 ? "" : formatAmount(total, currency);
  const deposit = input.paymentOption === "ONLINE" ? input.deposit : null;
  return {
    serviceName: input.serviceName,
    dateTime: input.dateTime,
    location: input.location,
    staff: input.staff,
    duration: input.duration,
    participants: input.participants,
    price: input.price,
    priceFrom: input.priceFrom,
    priceCovers: input.priceCovers,
    basePrice: input.basePrice,
    discountName: input.discountName,
    discountAtCheckout: input.discountAtCheckout,
    addOns,
    subtotal,
    payNow: total === 0 || input.paymentOption === "OFFLINE" ? "" : deposit != null ? deposit : subtotal,
    payLater: total === 0 ? "" : input.paymentOption === "OFFLINE" ? subtotal : "",
    taxAtCheckout: !input.free,
    cartTotals: input.cartTotals,
  };
}
