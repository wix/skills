// The seat picker for a seated event (event.seating) — wire as-is: EventRegistrationView renders
// it in place of the tier rows. The organizer's map drawn by @wix/seating-plan-viewer (pan, zoom,
// keyboard and screen-reader access built in), a legend of the tiers in their map colors, the
// picked places (an area's quantity per price, a seat's or table's price, a donation tier's
// amount), the preliminary invoice and the checkout CTA. Every rule (what can be picked, the ticket
// a place sells, the order limit, the reservation lines) comes from @wix/events-registration-core
// through useEventSeating; this only renders it. Colors are the organizer's, set per category in
// the dashboard's seating map editor; a tier without one gets no swatch, and the map draws its
// places in the viewer's default color. The map fills its container: keep an explicit height on it.
import { SeatingPlanViewer } from "@wix/seating-plan-viewer";
import { useEventSeating } from "../../hooks/events/useEventSeating";
import type { EventDetail, SeatPlace, TicketTier } from "../../wix/events/types";

const input =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-shadow focus:ring-2 focus:ring-primary";
const stepper = "h-8 w-8 rounded-control border border-border text-foreground transition-colors hover:bg-secondary disabled:opacity-40";
const badge = "rounded-control bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground";
const cta =
  "mt-5 rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50";

function Swatch({ color }: { color: string | undefined }) {
  if (!color) return null;
  return <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

function AreaStepper({ label, quantity, onChange }: { label: string; quantity: number; onChange: (q: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label={`Fewer in ${label}`} disabled={quantity === 0} onClick={() => onChange(quantity - 1)} className={stepper}>
        −
      </button>
      <span className="w-6 text-center text-sm tabular-nums">{quantity}</span>
      <button type="button" aria-label={`More in ${label}`} onClick={() => onChange(quantity + 1)} className={stepper}>
        +
      </button>
    </div>
  );
}

export default function SeatingPicker({ event }: { event: EventDetail }) {
  const {
    tiers,
    seatingMap,
    loading,
    seatSelections,
    selectedPlaceIds,
    placeTotals,
    guestPrices,
    ticketCount,
    ticketLimitPerOrder,
    totals,
    canCheckout,
    submitting,
    error,
    togglePlace,
    setAreaQuantity,
    setPlaceOption,
    setGuestPrice,
    clearPlaces,
    checkout,
  } = useEventSeating(event);

  if (tiers === null || (loading && !seatingMap)) {
    return <div className="h-[420px] animate-pulse rounded-lg bg-secondary" aria-busy="true" />;
  }
  if (!seatingMap) {
    return (
      <p className="rounded-md border border-border p-4 text-sm text-muted-foreground">
        {error ?? "The seating map couldn't load — refresh the page to try again."}
      </p>
    );
  }

  const tierById = new Map<string, TicketTier>(tiers.map((t) => [t.id, t]));
  const mapPlaces = Object.values(seatingMap.places);
  const mapTiers = tiers.filter((t) => mapPlaces.some((p) => p.tierId === t.id));
  const pickedPlaces = [...new Set(seatSelections.map((s) => s.placeId))]
    .map((id) => seatingMap.places[id])
    .filter((p): p is SeatPlace => Boolean(p));
  const pickedTiers = [...new Set(pickedPlaces.map((p) => p.tierId))].map((id) => tierById.get(id)).filter((t): t is TicketTier => Boolean(t));

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground">
        {mapTiers.map((t) => (
          <li key={t.id} className="flex items-center gap-2">
            <Swatch color={seatingMap.tierColors[t.id]} />
            <span>{t.name}</span>
            {t.price && <span className="text-muted-foreground">{t.price}</span>}
            {!t.available && <span className={badge}>{t.soldOut ? "Sold out" : "Not on sale"}</span>}
          </li>
        ))}
      </ul>

      <SeatingPlanViewer
        plan={seatingMap.plan as any}
        className="rounded-lg border border-border bg-background"
        style={{ height: 420 }}
        placesStock={seatingMap.placesStock}
        categoryColors={seatingMap.categoryColors}
        selectedPlaceIds={selectedPlaceIds}
        onPlaceActivate={(place) => togglePlace(place.id)}
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Pick your seats on the map — up to {ticketLimitPerOrder} tickets per order; a table sold whole counts all its seats.
      </p>

      {pickedPlaces.length > 0 && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Your seats ({ticketCount} {ticketCount === 1 ? "ticket" : "tickets"})
            </p>
            <button type="button" onClick={clearPlaces} className="text-xs text-muted-foreground underline">
              Clear
            </button>
          </div>
          {pickedPlaces.map((place) => {
            const tier = tierById.get(place.tierId);
            if (!tier) return null;
            const entries = seatSelections.filter((s) => s.placeId === place.id);
            const options = tier.pricingType === "OPTIONS" ? tier.options : [];
            return (
              <div key={place.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3">
                <div className="flex min-w-0 items-start gap-2">
                  <span className="mt-1">
                    <Swatch color={seatingMap.tierColors[tier.id]} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{place.label}</p>
                    <p className="text-xs text-muted-foreground">{[place.section, tier.name].filter(Boolean).join(" · ")}</p>
                    {placeTotals[place.id] && <p className="mt-1 text-sm tabular-nums text-foreground">{placeTotals[place.id]}</p>}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  {place.kind !== "area" && options.length > 0 && (
                    <select
                      aria-label={`Price for ${place.label}`}
                      value={entries[0]?.optionId ?? ""}
                      onChange={(e) => setPlaceOption(place.id, e.target.value)}
                      className={`${input} w-auto`}
                    >
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} — {o.price}
                        </option>
                      ))}
                    </select>
                  )}
                  {place.kind === "area" &&
                    (options.length ? options : [null]).map((o) => {
                      const quantity = entries.find((s) => !o || s.optionId === o.id)?.quantity ?? 0;
                      const name = o ? `${o.name} — ${o.price}` : place.label;
                      return (
                        <div key={o?.id ?? "all"} className="flex items-center gap-2">
                          {o && <span className="text-xs text-muted-foreground">{name}</span>}
                          <AreaStepper label={name} quantity={quantity} onChange={(q) => setAreaQuantity(place.id, q, o?.id)} />
                        </div>
                      );
                    })}
                  <button type="button" aria-label={`Remove ${place.label}`} onClick={() => togglePlace(place.id)} className="text-sm text-muted-foreground hover:text-foreground">
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
          {pickedTiers
            .filter((t) => t.pricingType === "GUEST")
            .map((t) => (
              <label key={t.id} className="block max-w-xs">
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.name}: your amount per ticket{t.minPrice ? ` (at least ${t.minPrice})` : ""}
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={t.minPriceValue || 0}
                  step="0.01"
                  value={guestPrices[t.id] ?? ""}
                  onChange={(e) => setGuestPrice(t.id, e.target.value)}
                  className={input}
                />
              </label>
            ))}
        </div>
      )}

      {totals && (
        <dl className="mt-4 space-y-1 text-sm text-muted-foreground">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd className="tabular-nums">{totals.subtotal}</dd>
          </div>
          {event.taxSettings && !event.taxSettings.includedInPrice && totals.tax && (
            <div className="flex justify-between">
              <dt>{event.taxSettings.name}</dt>
              <dd className="tabular-nums">{totals.tax}</dd>
            </div>
          )}
          {totals.fee && (
            <div className="flex justify-between">
              <dt>Ticket service fee</dt>
              <dd className="tabular-nums">{totals.fee}</dd>
            </div>
          )}
          <div className="flex justify-between font-medium text-foreground">
            <dt>Total</dt>
            <dd className="tabular-nums">{totals.total}</dd>
          </div>
        </dl>
      )}
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      <button type="button" disabled={!canCheckout || submitting || loading} onClick={() => checkout().catch(() => {})} className={cta}>
        {submitting ? "Reserving…" : ticketCount > 0 ? `Get ${ticketCount} ticket${ticketCount > 1 ? "s" : ""}` : "Get tickets"}
      </button>
    </div>
  );
}
