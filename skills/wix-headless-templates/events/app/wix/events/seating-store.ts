// The seated checkout for one event as a framework-free store — the logic behind useEventSeating,
// usable from React (the hook wraps it), from Vue/Svelte on a bundled stack, or as the
// specification for a port. A seated event (event.seating) sells places on the organizer's seating
// map: a seat, a quantity in a standing area, or a table sold whole. Each place's category names
// the ticket it sells, so the place decides the ticket and its price.
//
// Every seating rule comes from @wix/events-registration-core, Wix's own package for it, fed Wix's
// raw objects: which places exist and what they have left (getPlaces, getPlanStock), what can be
// picked (getPlaceAvailability, addPlace, setPlaceQuantity, …), the order limit, the preliminary
// invoice, the reservation lines (each with its seat id) and the organizer's colors. This store
// keeps the selection and maps it to the DTOs the page renders; the page owns how it looks.
//
// Every stack: a bundled one installs the package from npm; on the static stack the import is
// js/wix/events-registration-core.js, a copy of the package's browser bundle at the version the
// lock pins (deploy writes it). One store per event surface: createSeatingStore(event).
import {
  addPlace,
  clampPlaceSelection,
  getCategoryColors,
  getCheckoutTotals,
  getOrderLimit,
  getPlaceAvailability,
  getPlaceLabel,
  getPlaceSelectionInvoice,
  getPlaceSelectionQuantity,
  getPlaceSelectionReservationLines,
  getPlaceSelectionSubtotal,
  getPlaces,
  getPlanStock,
  getPricingOptions,
  getSeatingPlanExternalId,
  getSelectedPlanPlaceIds,
  getTicketDefinitionColors,
  isAvailabilityError,
  removePlace,
  setPlaceDonation,
  setPlacePricingOption,
  setPlaceQuantity,
  type Place,
  type PlaceSelection,
  type ReservationErrorCode,
  type SelectionIssue,
} from "@wix/events-registration-core";
import { fetchSeatingSummary, fetchTicketDefinitions, startSeatCheckout, type CheckoutPaths } from "./registration";
import { errorCode, errorMessage, toTiers } from "./registration-core";
import { formatMoney, type Raw } from "./events-core";
import type { EventDetail, RegistrationResult, SeatPlace, SeatSelection, SeatingMap, SelectionTotals, TicketTier } from "./types";

export interface SeatingStoreOptions {
  /** Where the hosted checkout returns to; defaults are the Astro routes. */
  paths?: CheckoutPaths;
}

export interface SeatingState {
  /** The event's tiers (for the legend and each place's name and price) — null while loading. */
  tiers: TicketTier[] | null;
  /** The map — null while loading, or when it couldn't load (then `loading` is false: say so). */
  seatingMap: SeatingMap | null;
  loading: boolean;
  /** The picked entries, in the order they were picked. */
  seatSelections: SeatSelection[];
  /** The place ids to show as selected on the map (every seat of a picked table). */
  selectedPlaceIds: string[];
  /** What each picked place costs before tax and fees, formatted, by place id. */
  placeTotals: Record<string, string>;
  /** GUEST (donation) tiers: the amount the guest typed, per tier id — applied to every place of that tier. */
  guestPrices: Record<string, string>;
  /** Tickets the picks hold: 1 per seat, an area's quantity, every seat of a whole table. */
  ticketCount: number;
  /** The event's cap on one order; a whole table counts all its seats. */
  ticketLimitPerOrder: number;
  /** The preliminary invoice for the picks (formatted); null with nothing picked. The hosted checkout is authoritative. */
  totals: SelectionTotals | null;
  /** The picks can be reserved as they are — gate the checkout CTA on this. */
  canCheckout: boolean;
  submitting: boolean;
  error: string | null;
}

export interface SeatingStore {
  getState(): SeatingState;
  subscribe(listener: (state: SeatingState) => void): () => void;
  /** Load the tiers and the map. Call once when mounted (a browser). */
  start(): void;
  /** Stop reacting; drop a late response. */
  stop(): void;
  /** Pick or drop the place the map reported (wire to the viewer's onPlaceActivate with place.id). Refuses a place that can't be added, saying why. */
  togglePlace(placeId: string): void;
  /** An area's quantity, or one of its pricing options' (`optionId`); 0 drops it. Refuses past what's left or the order cap, saying why. */
  setAreaQuantity(placeId: string, quantity: number, optionId?: string): void;
  /** A picked seat or table on an OPTIONS tier: the price every ticket at it takes. */
  setPlaceOption(placeId: string, optionId: string): void;
  /** GUEST tiers: the amount per ticket the guest pays, for every picked place of that tier. */
  setGuestPrice(tierId: string, value: string): void;
  /** Drop every pick. */
  clearPlaces(): void;
  /** Read the map again (occupancy is live); picks that are gone are dropped, an area keeps what still fits. */
  reload(): Promise<void>;
  /** Reserves the picks + redirects to the Wix-hosted checkout. Throws (and sets .error) on refusal; a taken place reloads the map. */
  checkout(): Promise<RegistrationResult>;
}

const KIND: Record<Place["archetype"], SeatPlace["kind"]> = { REGULAR_SEAT: "seat", AREA: "area", WHOLE_TABLE: "table" };

/** "Row 3" for a bare number; a named row or table ("Balcony") as it is. */
const numbered = (word: string, title: string): string => (/^\d+$/.test(title) ? `${word} ${title}` : title);

/** "Row A · Seat 4", "Table 2 · Seat 1", "Standing" (an area), "Table 1 (4 seats)" (sold whole). The section shows beside it. */
export function placeLabel(place: Place): string {
  const { area, table, row, seat } = getPlaceLabel(place);
  if (place.archetype === "WHOLE_TABLE") return `${table ? numbered("Table", table) : "Table"} (${place.places?.length ?? 0} seats)`;
  if (place.archetype === "AREA") return area || "General admission";
  return [row && numbered("Row", row), table && numbered("Table", table), seat && `Seat ${seat}`].filter(Boolean).join(" · ");
}

/**
 * The event as @wix/events-registration-core reads it (`registration.tickets`: the order limit and
 * the tax), rebuilt from the EventDetail so the page passes one object. The organizer's additional
 * fees aren't in it: the preview leaves them out, as the tier picker's totals do, and the hosted
 * checkout charges them.
 */
export function coreEvent(event: EventDetail): Raw {
  const tax = event.taxSettings;
  return {
    _id: event.id,
    slug: event.slug,
    registration: {
      status: event.registrationStatus,
      tickets: {
        ticketLimitPerOrder: event.ticketLimitPerOrder,
        ...(tax
          ? {
              taxSettings: {
                type: tax.includedInPrice ? "INCLUDED_IN_PRICE" : "ADDED_AT_CHECKOUT",
                name: tax.name,
                rate: String(tax.ratePercent),
                appliedToDonations: tax.appliedToDonations,
              },
            }
          : {}),
      },
    },
  };
}

const ISSUE_COPY: Record<string, string> = {
  EMPTY_BASKET: "Pick at least one seat first.",
  ORDER_LIMIT_EXCEEDED: "That's more tickets than one order allows.",
  PLACE_STOCK_EXCEEDED: "Some of your seats are no longer available — pick again.",
  PLACE_NOT_ON_SALE: "One of your seats is no longer on sale.",
  TICKET_NOT_ON_SALE: "One of your seats is no longer on sale.",
  MISSING_PRICING_OPTION: "Pick a price for each seat.",
  UNKNOWN_PRICING_OPTION: "Pick a price for each seat.",
};
const DONATION_COPY: Record<string, string> = {
  EMPTY_DONATION: "Enter your amount per ticket.",
  MINIMUM_NOT_REACHED: "Your amount is below the minimum.",
  ABOVE_MAXIMUM: "Your amount is too high.",
};

/** Visitor copy for the first issue getPlaceSelectionReservationLines returned. */
export function issueMessage(issues: SelectionIssue[]): string {
  const issue = issues[0];
  if (!issue) return "";
  if (issue.code === "INVALID_DONATION") return DONATION_COPY[issue.donationError ?? ""] ?? "Check your amount.";
  return ISSUE_COPY[issue.code] ?? "Check your seats and try again.";
}

const BLOCKED_COPY: Record<string, (limit: number) => string> = {
  PLACE_NOT_ON_SALE: () => "That place isn't on sale.",
  PLACE_STOCK: () => "That place is taken.",
  ORDER_LIMIT: (limit) => `Up to ${limit} tickets per order — a table counts all its seats.`,
};

/** A failed reservation that means the map is stale: someone else took a place, or the ticket went off sale. */
function staleMap(e: unknown): boolean {
  const code = errorCode(e);
  return code === "PLACE_NOT_FOUND" || isAvailabilityError(code as ReservationErrorCode);
}

export function createSeatingStore(event: EventDetail, { paths }: SeatingStoreOptions = {}): SeatingStore {
  const wixEvent = coreEvent(event) as any;
  const orderLimit = getOrderLimit(wixEvent);
  let definitions: Raw[] = [];
  let tiers: TicketTier[] | null = null;
  let summary: Raw | null = null;
  let places: Place[] = [];
  let byId: Record<string, Place> = {};
  let selection: PlaceSelection = [];
  let guestPrices: Record<string, string> = {};
  let loading = true;
  let submitting = false;
  let error: string | null = null;
  let started = false;
  const listeners = new Set<() => void>();
  let snapshot: SeatingState | null = null;
  const emit = () => {
    snapshot = null;
    for (const fn of listeners) fn();
  };

  function toSeatPlace(place: Place): SeatPlace {
    const onSale = getPlaceAvailability(place, [], { orderLimit }).onSale;
    const capacity = place.capacity ?? 1;
    return {
      id: place.id,
      kind: KIND[place.archetype],
      label: placeLabel(place),
      section: place.sectionTitle ?? "",
      tierId: String(place.ticket._id ?? ""),
      capacity,
      remaining: onSale ? (Number.isFinite(place.stock) ? place.stock : capacity) : 0,
      seatIds: place.archetype === "WHOLE_TABLE" ? (place.places ?? []).map((p) => String(p._id ?? "")).filter(Boolean) : [place.id],
    };
  }

  function seatingMap(): SeatingMap | null {
    const plan = summary?.plan;
    if (!plan) return null;
    return {
      plan,
      places: Object.fromEntries(places.map((p) => [p.id, toSeatPlace(p)])),
      placesStock: getPlanStock(plan, places, selection),
      categoryColors: getCategoryColors(plan),
      tierColors: getTicketDefinitionColors(plan),
    };
  }

  function reservationLines() {
    return getPlaceSelectionReservationLines(selection, byId, { eventId: event.id, orderLimit });
  }

  function getState(): SeatingState {
    if (snapshot) return snapshot;
    const invoice = selection.length ? getCheckoutTotals(getPlaceSelectionInvoice(wixEvent, definitions as any, selection)) : null;
    snapshot = {
      tiers,
      seatingMap: seatingMap(),
      loading,
      seatSelections: selection.map((s) => ({ id: s.id, placeId: s.placeId, quantity: s.quantity, ...(s.pricingOptionIds?.[0] ? { optionId: s.pricingOptionIds[0] } : {}) })),
      selectedPlaceIds: getSelectedPlanPlaceIds(selection, byId),
      placeTotals: Object.fromEntries(
        [...new Set(selection.map((s) => s.placeId))].map((placeId) => [placeId, formatMoney(getPlaceSelectionSubtotal(wixEvent, definitions as any, selection, { placeId }))]),
      ),
      guestPrices,
      ticketCount: getPlaceSelectionQuantity(selection),
      ticketLimitPerOrder: orderLimit,
      totals: invoice
        ? { subtotal: formatMoney(invoice.subTotal), tax: formatMoney(invoice.tax?.amount), fee: formatMoney(invoice.addedFee), total: formatMoney(invoice.buyerTotal) }
        : null,
      canCheckout: selection.length > 0 && "tickets" in reservationLines(),
      submitting,
      error,
    };
    return snapshot;
  }

  async function load(): Promise<void> {
    loading = true;
    emit();
    try {
      const [defs, next] = await Promise.all([fetchTicketDefinitions(event), fetchSeatingSummary(getSeatingPlanExternalId(event.id))]);
      if (!started) return;
      definitions = defs;
      tiers = toTiers(defs, event);
      summary = next;
      places = next ? getPlaces(next as any, defs as any) : [];
      byId = Object.fromEntries(places.map((p) => [p.id, p]));
      // Keep what's still free on the new map.
      selection = clampPlaceSelection(selection, byId);
    } catch (e) {
      if (!started) return;
      tiers = tiers ?? [];
      error = errorMessage(e);
    } finally {
      loading = false;
      emit();
    }
  }

  /** Add a place (one of an area's pricing options when given), or say why it can't be. Returns whether it was added. */
  function add(place: Place, optionId?: string): boolean {
    const availability = getPlaceAvailability(place, selection, { orderLimit, pricingOptionId: optionId });
    if (!availability.canAdd) {
      // A taken place counts as not on sale; say it's taken.
      const reason = availability.blockedBy === "PLACE_NOT_ON_SALE" && place.soldOut ? "PLACE_STOCK" : availability.blockedBy;
      error = BLOCKED_COPY[reason ?? ""]?.(orderLimit) ?? null;
      return false;
    }
    const tierId = String(place.ticket._id ?? "");
    selection = addPlace(
      selection,
      { place, quantity: 1, ...(optionId ? { pricingOptionIds: [optionId] } : {}), ...(guestPrices[tierId] ? { donation: guestPrices[tierId] } : {}) },
      { orderLimit },
    );
    error = null;
    return true;
  }

  /** An area entry's quantity, refusing past what's left or the order cap and saying which. */
  function setQuantity(place: Place, optionId: string | undefined, quantity: number): void {
    const { limit } = getPlaceAvailability(place, selection, { orderLimit, pricingOptionId: optionId });
    if (quantity > limit.max) {
      error = limit.limitedBy === "ORDER_LIMIT" ? BLOCKED_COPY.ORDER_LIMIT(orderLimit) : "No more places left there.";
      return;
    }
    selection = setPlaceQuantity(selection, { place, pricingOptionId: optionId, quantity }, { orderLimit });
    error = null;
  }

  async function run(): Promise<RegistrationResult> {
    const lines = reservationLines();
    if ("issues" in lines) {
      error = issueMessage(lines.issues);
      emit();
      throw new Error(error);
    }
    submitting = true;
    error = null;
    emit();
    try {
      const result = await startSeatCheckout(event, lines.tickets as Raw[], paths);
      if (result.kind === "redirect" && typeof window !== "undefined") window.location.href = result.url;
      return result;
    } catch (e) {
      error = errorMessage(e);
      // Someone took a place between the map loading and the reservation: refresh it, keep what's still free.
      if (staleMap(e)) await load();
      throw e;
    } finally {
      submitting = false;
      emit();
    }
  }

  return {
    getState,
    subscribe(fn) {
      const listener = (): void => { try { fn(getState()); } catch (e) { console.error("seating-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      void load();
    },
    stop() {
      started = false;
    },
    togglePlace(placeId) {
      const place = byId[placeId];
      if (!place) return;
      if (selection.some((s) => s.placeId === placeId)) {
        selection = removePlace(selection, { place });
        error = null;
      } else {
        // A seat or table on an OPTIONS tier starts on its first price; the guest changes it beside the pick.
        add(place, getPricingOptions(place.ticket)[0]?.optionId ?? undefined);
      }
      emit();
    },
    setAreaQuantity(placeId, quantity, optionId) {
      const place = byId[placeId];
      if (!place || place.archetype !== "AREA") return;
      const entry = selection.find((s) => s.placeId === placeId && (!optionId || s.pricingOptionIds?.[0] === optionId));
      const wanted = Math.trunc(quantity) || 0;
      if (!entry) {
        if (wanted > 0 && add(place, optionId) && wanted > 1) setQuantity(place, optionId, wanted);
      } else if (wanted < 1) {
        selection = removePlace(selection, { place, pricingOptionId: optionId });
        error = null;
      } else {
        setQuantity(place, optionId, wanted);
      }
      emit();
    },
    setPlaceOption(placeId, optionId) {
      const place = byId[placeId];
      if (!place) return;
      selection = setPlacePricingOption(selection, { place, pricingOptionId: optionId });
      emit();
    },
    setGuestPrice(tierId, value) {
      guestPrices = { ...guestPrices, [tierId]: value };
      for (const place of places) if (String(place.ticket._id ?? "") === tierId) selection = setPlaceDonation(selection, { place, donation: value });
      error = null;
      emit();
    },
    clearPlaces() {
      selection = [];
      error = null;
      emit();
    },
    reload: () => (started ? load() : Promise.resolve()),
    checkout: run,
  };
}
