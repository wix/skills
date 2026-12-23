// REFERENCE booking surface: time-zone label, location picker (a service at several locations), staff filter (with photos, and
// "any female / any male staff" for the genders the service's staff have), the slot picker ONE DAY AT
// A TIME (a strip of the days that have availability with the week pagers at its ends, then that
// day's times bucketed into morning / afternoon / evening) with next availability, a course's dates
// and seats, a class's upcoming sessions, participants (a group appointment's too, from its smallest group), the price option's choices, the online or
// in-person payment choice, deposit choice, add-ons, the schema-driven form (a phone field with its
// country-code picker, checkboxes, choices, a date) with the booking summary beside it, the cart notice
// and a clash with the cart, "I have a promo code", the owner's policy text, "Add to cart" (then: go to
// checkout or keep browsing), and the CTA labelled
// from ctaState and the flow's price (a price set by location or time follows the chosen slot) — on
// the @theme tokens. A service with online booking off, or a course whose booking hasn't opened,
// shows its information and why it can't be booked, with no picker or form. A week of a busy calendar is well
// over a hundred slots; listing every day at once buries the form and reads as a wall of numbers.
// The active day and the picks live in the store (and the URL), so a shared link reopens them.
// Correct and complete; per the skill's model you design and build your own on useBookingFlow.
// Mount client:only — availability is timezone/session-specific.
import { useBookingFlow } from "../../hooks/bookings/useBookingFlow";
import { dayLabel } from "../../wix/bookings/booking-core";
import { phoneCountryLabel, phoneCountryOptions } from "../../wix/phone-core";
import type { BookingSummary, CtaState, PaymentChoice, RequestedGender, ServiceDetail, Slot } from "../../wix/bookings/types";

const GENDER_LABEL: Record<RequestedGender, string> = { ANY_FEMALE: "Any female staff", ANY_MALE: "Any male staff" };

const chip = (selected: boolean, disabled = false) =>
  `rounded-control border px-4 py-1.5 text-sm transition-colors ${
    disabled
      ? "cursor-not-allowed border-border text-muted-foreground line-through opacity-60"
      : selected
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border text-foreground hover:bg-secondary"
  }`;

const dayTile = (selected: boolean) =>
  `w-[68px] shrink-0 rounded-md border px-1 py-2 text-center transition-colors ${selected ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:bg-secondary"}`;
const pager = "w-[68px] shrink-0 rounded-md border border-border px-1 py-2 text-center text-xs leading-tight text-foreground transition-colors hover:bg-secondary";

const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-shadow focus:ring-2 focus:ring-primary";
const heading = "mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground";
// The phone field: the country's flag and code, then the number, inside one input-styled box.
const phoneBox = "flex w-full items-stretch rounded-md border border-border bg-background text-sm text-foreground transition-shadow focus-within:ring-2 focus-within:ring-primary";

// startLocal is "YYYY-MM-DDThh:mm:ss" (no zone): chars 11–13 are the local hour, no Date parsing needed.
const hourOf = (s: Slot): number => Number(s.startLocal.slice(11, 13));
const BUCKETS: { label: string; test: (h: number) => boolean }[] = [
  { label: "Morning", test: (h) => h < 12 },
  { label: "Afternoon", test: (h) => h >= 12 && h < 17 },
  { label: "Evening", test: (h) => h >= 17 },
];
const fmtDay = (dayKey: string, opts: Intl.DateTimeFormatOptions): string => {
  try {
    return new Date(`${dayKey}T12:00:00`).toLocaleDateString(undefined, opts);
  } catch {
    return dayKey;
  }
};

const dateLabel = (iso: string | null): string => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
};

/** The booking summary: what is booked, its add-ons, the selection's sum, and the cart's totals once it holds bookings. */
function SummaryCard({ summary }: { summary: BookingSummary }) {
  const row = (label: string, value: string) =>
    value ? (
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{label}</span>
        <span>{value}</span>
      </div>
    ) : null;
  const t = summary.cartTotals;
  return (
    <aside className="rounded-lg border border-border p-4 text-sm" aria-label="Booking summary">
      <p className={heading}>Booking details</p>
      <p className="font-medium">{summary.serviceName}</p>
      {summary.dateTime && <p className="text-muted-foreground">{summary.dateTime}</p>}
      <p className="text-muted-foreground">{[summary.location, summary.staff, summary.duration].filter(Boolean).join(" · ")}</p>
      {summary.plan && (
        <p className="mt-2">
          {summary.plan.kind === "owned" ? `Paid with ${summary.plan.name}` : `With the ${summary.plan.name} plan`}
          {summary.plan.detail && <span className="block text-xs text-muted-foreground">{summary.plan.detail}</span>}
        </p>
      )}
      {summary.price && !summary.plan && (
        <p className="mt-2">
          {summary.priceFrom ? "From " : ""}
          {summary.price}
          {summary.priceCovers === "person" && summary.participants > 1 ? ` × ${summary.participants}` : ""}
          {summary.basePrice && <s className="ml-2 text-muted-foreground">{summary.basePrice}</s>}
        </p>
      )}
      {summary.discountName && (
        <p className="text-xs text-muted-foreground">{summary.discountName}{summary.discountAtCheckout ? " — final price is calculated at checkout." : ""}</p>
      )}
      {summary.addOns.map((a) => (
        <div key={a.label} className="flex justify-between gap-3 text-muted-foreground">
          <span>{a.label}</span>
          <span>{a.price}</span>
        </div>
      ))}
      <div className="mt-3 space-y-1 border-t border-border pt-3">
        {row("Subtotal", summary.subtotal)}
        {summary.subtotal && summary.taxAtCheckout && <p className="text-xs text-muted-foreground">Tax, if any, is added at checkout.</p>}
        {row("Pay now", summary.payNow)}
        {row("Pay later", summary.payLater)}
      </div>
      {t && (
        <div className="mt-3 space-y-1 border-t border-border pt-3">
          <p className={heading}>In your cart</p>
          {row("Subtotal", t.subtotal)}
          {row(t.discountNames.join(", ") || "Discount", t.discount ? `−${t.discount}` : "")}
          {row("Tax", t.tax)}
          {row("Total", t.total)}
          {row("Pay now", t.payNow)}
          {row("Pay later", t.payLater)}
        </div>
      )}
    </aside>
  );
}

/**
 * The CTA label follows ctaState, then the money: the deposit when one is being paid online, else
 * the flow's price (the chosen price choice's, a price Wix previewed for the group, or the service's)
 * with "/ month" for a monthly course, and "per person" when several people each pay it.
 */
function ctaLabel(
  service: ServiceDetail,
  ctaState: CtaState,
  payDeposit: boolean,
  paymentOption: PaymentChoice,
  { price, priceFrom, perPerson, addOnsTotal }: { price: string; priceFrom: boolean; perPerson: boolean; addOnsTotal: string },
): string {
  if (ctaState === "viewCourse" || ctaState === "notBookableOnline") return "Not available";
  if (ctaState === "bookingNotOpenYet") return service.bookingOpensAt ? `Booking opens ${dateLabel(service.bookingOpensAt)}` : "Booking not open yet";
  const verb = ctaState === "requestToBook" ? "Request to book" : "Book";
  if (service.free) return addOnsTotal ? `${verb} · ${addOnsTotal}` : `${verb} — free`; // paid add-ons on a free service
  if (service.deposit && payDeposit && paymentOption === "ONLINE" && service.deposit.amount) return `${verb} · deposit ${service.deposit.amount}`;
  if (!price) return verb;
  return `${verb} · ${priceFrom ? "from " : ""}${price}${service.pricePer ? ` / ${service.pricePer}` : ""}${perPerson ? " per person" : ""}`;
}

export default function ServiceBookingView({ service }: { service: ServiceDetail }) {
  const {
    days,
    nextWeek,
    prevWeek,
    jumpTo,
    pickDay,
    activeDayKey,
    nextAvailable,
    staffId,
    setStaffId,
    genderOptions,
    requestedGender,
    setRequestedGender,
    locations,
    locationId,
    setLocationId,
    selectedSlot,
    setSelectedSlot,
    timeZoneLabel,
    displayTimeZone,
    customerCanChangeTimeZone,
    setDisplayTimeZone,
    course,
    courseEnded,
    offeredDays,
    sessions,
    hasMoreSessions,
    loadMoreSessions,
    participants,
    minParticipants,
    maxParticipants,
    setParticipants,
    payDeposit,
    setPayDeposit,
    priceOption,
    priceChoiceId,
    setPriceChoice,
    priceRule,
    price,
    priceFrom,
    pricePending,
    priceCovers,
    paymentOption,
    setPaymentOption,
    addOnGroups,
    addOns,
    addOnsTotal,
    toggleAddOn,
    setAddOnQuantity,
    canSelectMore,
    formFields,
    values,
    setValue,
    lists,
    toggleListValue,
    addresses,
    setAddressPart,
    phoneCountries,
    setPhoneCountry,
    fieldErrors,
    ctaState,
    canBook,
    book,
    booking,
    confirmed,
    error,
    cartNotice,
    cartConflict,
    canAddToCart,
    addingToCart,
    addedToCart,
    addToCart,
    checkoutCart,
    promoCodeOffered,
    wantsPromoCode,
    setWantsPromoCode,
    summary,
    planRows,
    planChoice,
    setPlanChoice,
    planCta,
    planLoginReturnTo,
    alreadyBooked,
    dismissAlreadyBooked,
    goBackFromAlreadyBooked,
    reschedule,
    canReschedule,
    rescheduling,
    confirmReschedule,
  } = useBookingFlow(service);

  const isCourse = service.type === "COURSE";
  // The store's active day (a link's ?date=, the visitor's pick) when this week has it, else the first day with times.
  const current = days?.find((d) => d.dayKey === activeDayKey) ?? days?.[0] ?? null;
  const buckets = current ? BUCKETS.map((b) => ({ label: b.label, slots: current.slots.filter((s) => b.test(hourOf(s))) })).filter((b) => b.slots.length) : [];

  if (confirmed) {
    const when = isCourse ? (service.course?.startDate ? ` — starts ${dateLabel(service.course.startDate)}` : "") : selectedSlot ? ` — ${dayLabel(selectedSlot.dayKey)} at ${selectedSlot.label}` : "";
    return (
      <div className="rounded-lg border border-border bg-secondary p-8 text-center">
        <p className="text-lg font-semibold">{ctaState === "requestToBook" ? "Request sent" : "You're booked!"}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {service.name}
          {when}.{" "}
          {ctaState === "requestToBook" ? "You'll hear back once the request is approved." : "A confirmation email is on its way."}
        </p>
      </div>
    );
  }

  const courseInfo = isCourse && (
    <div className="mb-5 rounded-lg border border-border p-4 text-sm">
      <p className={heading}>Course</p>
      {service.course?.startDate && (
        <p>
          {dateLabel(service.course.startDate)}
          {service.course.endDate ? ` – ${dateLabel(service.course.endDate)}` : ""}
        </p>
      )}
      {offeredDays.length > 0 && <p className="mt-1 text-muted-foreground">{offeredDays.map((d) => d.slice(0, 3)).join(", ")}</p>}
      {course && course.spotsLeft != null && (
        <p className="mt-1 text-muted-foreground">{course.full ? "Full" : `${course.spotsLeft} spot${course.spotsLeft === 1 ? "" : "s"} left`}</p>
      )}
      {courseEnded && <p className="mt-1 text-muted-foreground">This course has ended.</p>}
    </div>
  );

  const policy = (service.policyText || service.waiver) && (
    <div className="mt-6 max-w-md rounded-lg border border-border p-4 text-sm">
      <p className={heading}>Policy</p>
      {service.policyText && <p className="whitespace-pre-line text-muted-foreground">{service.policyText}</p>}
      {/* A waiver is signed on Wix's own form, not here: say so before the visitor fills the form. */}
      {service.waiver && (
        <p className={`text-muted-foreground ${service.policyText ? "mt-2" : ""}`}>
          {service.waiver.required ? "A signed waiver is required before booking." : "We'll ask you to sign a waiver."}
        </p>
      )}
    </div>
  );

  // Rescheduling (`?bookingId=`) that can't go on, or went through: the store's sentence, and a way to log in.
  if (reschedule && (reschedule.done || reschedule.status !== "ready")) {
    const here = typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";
    return (
      <div className="rounded-lg border border-border bg-secondary p-6 text-sm">
        <p className={reschedule.done ? "text-lg font-semibold" : ""}>{reschedule.status === "loading" ? "Loading your booking…" : reschedule.message}</p>
        {reschedule.done && selectedSlot && <p className="mt-2 text-muted-foreground">{service.name} — {dayLabel(selectedSlot.dayKey)} at {selectedSlot.label}.</p>}
        {reschedule.status === "loginRequired" && (
          <a href={`/login?returnTo=${encodeURIComponent(here)}`} className="mt-3 inline-block underline">Log in</a>
        )}
      </div>
    );
  }

  // Online booking is off, or a course's booking hasn't opened: the information and why, no picker or form.
  if (ctaState === "notBookableOnline" || ctaState === "bookingNotOpenYet") {
    return (
      <div>
        {courseInfo}
        <p className="mb-5 text-sm text-muted-foreground">
          {ctaState === "notBookableOnline"
            ? "This service can't be booked online. Contact us to book."
            : `Booking opens ${service.bookingOpensAt ? dateLabel(service.bookingOpensAt) : "soon"}.`}
        </p>
        {policy}
      </div>
    );
  }

  // A price set by location is shown on the location picker; one set by time is listed once.
  const locationPrice = (id: string | null) => (priceRule?.type === "LOCATION" ? (priceRule.choices.find((c) => c.locationId === id)?.price ?? "") : "");

  return (
    <div>
      {reschedule?.booking && (
        <p className="mb-5 rounded-lg border border-border bg-secondary p-4 text-sm">
          You are rescheduling a booking
          {reschedule.booking.participants > 1 ? ` that was set for ${reschedule.booking.participants} participants` : ""}
          {reschedule.booking.startDate ? ` on ${dateLabel(reschedule.booking.startDate)}` : ""}. Pick a new time.
        </p>
      )}
      {courseInfo}

      {service.subscription && service.price && (
        <p className="mb-5 text-sm text-muted-foreground">
          {service.price} / month{service.subscription.payments ? `, ${service.subscription.payments} monthly payments` : ""}
        </p>
      )}

      {priceOption && (
        <div className="mb-5">
          <p className={heading}>{priceOption.name || (priceOption.type === "STAFF_MEMBER" ? "Staff" : "Duration")}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={priceOption.name || "Options"}>
            {priceOption.choices.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={priceChoiceId === c.id} className={chip(priceChoiceId === c.id)} onClick={() => setPriceChoice(c.id)}>
                {c.label}
                {c.price ? ` · ${c.price}` : ""}
              </button>
            ))}
          </div>
        </div>
      )}

      {locations.length > 1 && !isCourse && (
        <div className="mb-5">
          <p className={heading}>Location</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Location">
            <button type="button" role="radio" aria-checked={locationId === undefined} className={chip(locationId === undefined)} onClick={() => setLocationId(undefined)}>
              Any location
            </button>
            {locations.map((l) => (
              <button key={l.id} type="button" role="radio" aria-checked={locationId === l.id} className={chip(locationId === l.id)} onClick={() => setLocationId(l.id ?? undefined)}>
                {l.name}
                {locationPrice(l.id) ? ` · ${locationPrice(l.id)}` : ""}
              </button>
            ))}
          </div>
        </div>
      )}

      {priceRule?.type === "DATE_TIME" && priceRule.choices.length > 0 && (
        <p className="mb-5 text-sm text-muted-foreground">
          {priceRule.choices.map((c) => `${c.label || "Price"}: ${c.price}`).join(" · ")}
        </p>
      )}

      {service.staff.length > 1 && !isCourse && priceOption?.type !== "STAFF_MEMBER" && (
        <div className="mb-5">
          <p className={heading}>Staff</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={chip(staffId === undefined && !requestedGender)}
              onClick={() => {
                setStaffId(undefined);
                setRequestedGender(null);
              }}
            >
              Anyone
            </button>
            {genderOptions.map((g) => (
              <button key={g} type="button" className={chip(requestedGender === g)} onClick={() => setRequestedGender(g)}>
                {GENDER_LABEL[g]}
              </button>
            ))}
            {service.staff.map((m) => (
              <button key={m.id} type="button" className={`${chip(staffId === m.id)} inline-flex items-center gap-2`} onClick={() => setStaffId(m.id)}>
                {m.imageUrl && <img src={m.imageUrl} alt="" className="h-5 w-5 rounded-full object-cover" />}
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {!isCourse && (
        <>
          <p className={heading}>Pick a day</p>
          {days === null ? (
            <div className="flex gap-2" aria-busy="true">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="h-14 w-[68px] animate-pulse rounded-md bg-secondary" />
              ))}
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Choose a day">
              <button type="button" onClick={prevWeek} className={pager} aria-label="Previous week">
                Earlier
              </button>
              {days.length === 0 && (
                <p className="self-center text-sm text-muted-foreground">
                  No times this week.{" "}
                  {nextAvailable && nextAvailable.length > 0 ? (
                    <button type="button" className="underline" onClick={() => jumpTo(nextAvailable[0].dayKey)}>
                      Next available: {dayLabel(nextAvailable[0].dayKey)} at {nextAvailable[0].label}
                    </button>
                  ) : nextAvailable === null ? (
                    "Looking for the next available time…"
                  ) : (
                    "Try the next week."
                  )}
                </p>
              )}
              {days.map((day) => (
                <button key={day.dayKey} type="button" aria-pressed={day.dayKey === current?.dayKey} className={dayTile(day.dayKey === current?.dayKey)} onClick={() => pickDay(day.dayKey)}>
                  <span className="block text-[10px] uppercase tracking-wide opacity-70">{fmtDay(day.dayKey, { weekday: "short" })}</span>
                  <span className="block text-lg font-semibold leading-tight">{fmtDay(day.dayKey, { day: "numeric" })}</span>
                </button>
              ))}
              <button type="button" onClick={nextWeek} className={pager} aria-label="Next week">
                More
                <br />
                dates
              </button>
            </div>
          )}

          {current && (
            <div className="mt-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium">{fmtDay(current.dayKey, { weekday: "long", month: "short", day: "numeric" })}</p>
                <span className="text-xs text-muted-foreground">
                  {current.slots.length} {current.slots.length === 1 ? "time" : "times"}
                  {timeZoneLabel ? ` · in ${timeZoneLabel}` : ""}
                </span>
              </div>
              {customerCanChangeTimeZone && (
                <p className="mb-3 text-xs text-muted-foreground">
                  <button type="button" className="underline" onClick={() => setDisplayTimeZone(displayTimeZone === "BUSINESS" ? "CUSTOMER" : "BUSINESS")}>
                    {displayTimeZone === "BUSINESS" ? "Show in my time zone" : "Show in the business time zone"}
                  </button>
                </p>
              )}
              <div className="space-y-4">
                {buckets.map((b) => (
                  <div key={b.label}>
                    <p className="mb-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">{b.label}</p>
                    <div className="flex flex-wrap gap-2">
                      {b.slots.map((s) => (
                        <button
                          key={s.key}
                          type="button"
                          disabled={!s.bookable}
                          title={s.location?.name || undefined}
                          className={chip(selectedSlot?.key === s.key, !s.bookable)}
                          onClick={() => setSelectedSlot(s)}
                        >
                          {s.label}
                          {locations.length > 1 && !locationId && s.location?.name ? ` · ${s.location.name}` : ""}
                          {!s.bookable ? (s.waitlistCapacity ? " · Full, waitlist" : " · Full") : s.remainingCapacity != null && s.remainingCapacity <= 3 ? ` · ${s.remainingCapacity} left` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {sessions && sessions.length > 0 && (
        <div className="mt-6">
          <p className={heading}>Upcoming sessions</p>
          <ul className="space-y-1 text-sm">
            {sessions.map((s) => (
              <li key={s.id} className={s.isCancelled ? "text-muted-foreground line-through" : ""}>
                {s.dayLabel} · {s.label}
                {s.staff.length > 0 ? ` · ${s.staff.map((m) => m.name).join(", ")}` : ""}
                {s.isFullyBooked ? " · Full" : s.spotsLeft != null ? ` · ${s.spotsLeft} left` : ""}
              </li>
            ))}
          </ul>
          {hasMoreSessions && (
            <button type="button" className="mt-2 text-sm underline" onClick={() => void loadMoreSessions()}>
              More sessions
            </button>
          )}
        </div>
      )}

      {reschedule ? (
        <div className="mt-6">
          <button
            type="button"
            disabled={!canReschedule}
            onClick={() => confirmReschedule().catch(() => {})}
            className="rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {rescheduling ? "Rescheduling…" : selectedSlot ? `Reschedule to ${dayLabel(selectedSlot.dayKey)} at ${selectedSlot.label}` : "Reschedule"}
          </button>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </div>
      ) : (
      <>
      {maxParticipants > 1 && (
        <label className="mt-6 block max-w-md">
          <span className={heading}>Participants</span>
          <select value={participants} onChange={(e) => setParticipants(Number(e.target.value))} className={input}>
            {Array.from({ length: Math.max(0, maxParticipants - minParticipants + 1) }, (_, i) => minParticipants + i).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          {/* A group appointment's price covers the session; a previewed price is the group's total. A
              price by group size before Wix priced this count is only a minimum, per person. */}
          {pricePending ? (
            <span className="mt-1 block text-xs text-muted-foreground">Updating the price…</span>
          ) : priceRule?.type === "NUMBER_OF_PARTICIPANTS" && priceFrom && price ? (
            <span className="mt-1 block text-xs text-muted-foreground">
              From {price} per person{isCourse || selectedSlot ? "" : ` — pick a time to see the price for ${participants}`}
            </span>
          ) : (
            priceCovers === "booking" && price && <span className="mt-1 block text-xs text-muted-foreground">{`${priceFrom ? "From " : ""}${price} for the whole group`}</span>
          )}
        </label>
      )}
      {minParticipants > maxParticipants && selectedSlot && (
        <p className="mt-2 text-sm text-muted-foreground">This time has room for {maxParticipants} — the group needs at least {minParticipants}. Pick another time.</p>
      )}

      {addOnGroups.length > 0 && (
        <div className="mt-6 space-y-4">
          {addOnGroups.map((g) => (
            <div key={g.id}>
              <p className={heading}>{g.prompt || g.name}</p>
              <div className="flex flex-wrap gap-2">
                {g.addOns.map((a) => {
                  const q = addOns[a.id] ?? 0;
                  const blocked = q === 0 && !canSelectMore(g.id);
                  return (
                    <span key={a.id} className="inline-flex items-center gap-1">
                      <button type="button" disabled={blocked} className={chip(q > 0, blocked)} onClick={() => toggleAddOn(a.id)}>
                        {a.name}
                        {a.price ? ` · ${a.price}` : ""}
                        {a.durationMinutes ? ` · +${a.durationMinutes} min` : ""}
                      </button>
                      {q > 0 && a.maxQuantity && a.maxQuantity > 1 && (
                        <select value={q} onChange={(e) => setAddOnQuantity(a.id, Number(e.target.value))} className="rounded-md border border-border bg-background px-2 py-1 text-sm">
                          {Array.from({ length: a.maxQuantity }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
          {addOnsTotal && <p className="text-sm text-muted-foreground">Add-ons: {addOnsTotal}</p>}
        </div>
      )}

      {service.deposit?.fullUpfrontAllowed && paymentOption === "ONLINE" && (
        <div className="mt-6">
          <p className={heading}>Payment</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(payDeposit)} onClick={() => setPayDeposit(true)}>
              Pay deposit{service.deposit.amount ? ` · ${service.deposit.amount}` : ""}
            </button>
            <button type="button" className={chip(!payDeposit)} onClick={() => setPayDeposit(false)}>
              Pay in full{price ? ` · ${price}` : ""}
            </button>
          </div>
        </div>
      )}

      {service.planOnly && planRows.length === 0 && (
        <p className="mt-6 text-sm text-muted-foreground">This service is booked with a pricing plan{isCourse || selectedSlot ? "." : " — pick a time to see the plans."}</p>
      )}

      {(service.paymentOptions.length > 1 || planRows.length > 0) && (
        <div className="mt-6">
          <p className={heading}>Payment</p>
          {/* The service's own rows (none for a service sold only through plans), then the plan rows. */}
          <div className="grid max-w-md gap-2" role="radiogroup" aria-label="Payment">
            {!service.planOnly &&
              (service.paymentOptions.length > 1 ? service.paymentOptions : [paymentOption]).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={!planChoice && paymentOption === option}
                  className={`${chip(!planChoice && paymentOption === option)} text-left`}
                  onClick={() => (service.paymentOptions.length > 1 ? setPaymentOption(option) : setPlanChoice(null))}
                >
                  {service.free ? "Free" : option === "ONLINE" ? "Pay online" : "Pay in person"}
                  {price && !service.free ? ` · ${priceFrom ? "from " : ""}${price}` : ""}
                </button>
              ))}
            {planRows.map((row) => (
              <button
                key={row.id}
                type="button"
                role="radio"
                aria-checked={planChoice === row.id}
                disabled={row.disabled}
                className={`${chip(planChoice === row.id)} text-left disabled:opacity-50`}
                onClick={() => setPlanChoice(row.id)}
              >
                <span className="block font-medium">
                  {row.kind === "owned" ? `Pay with ${row.label}` : row.label}
                  {row.cost ? ` · ${row.cost}` : ""}
                </span>
                {/* On the selected (primary) row the detail stays in the primary-foreground family: muted grey is unreadable there. */}
                {(row.disabledReason || row.detail) && (
                  <span className={`block text-xs ${planChoice === row.id ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{row.disabledReason || row.detail}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* The form with the booking summary beside it — side by side only when THIS column is wide
          enough for both (a container query, not the viewport: in a half-width column at 1280px a
          viewport breakpoint squeezes the summary to one word per line); stacked below otherwise. */}
      <div className="@container mt-6">
      <div className="grid gap-6 @2xl:grid-cols-[minmax(0,28rem)_minmax(16rem,1fr)]">
      <div className="grid content-start gap-3">
        {cartNotice && <p className="text-xs text-muted-foreground">{cartNotice}</p>}
        {formFields.map((f) =>
          f.type === "ADDRESS" ? (
            <fieldset key={f.target} className="grid gap-3">
              <legend className={heading}>{f.label}{f.required ? " *" : ""}</legend>
              {(f.addressParts ?? []).map((p) => (
                <label key={p.sub} className="block">
                  <span className={heading}>{p.label}{p.required ? " *" : ""}</span>
                  {p.choices ? (
                    <select value={addresses[f.target]?.[p.sub] ?? ""} onChange={(e) => setAddressPart(f.target, p.sub, e.target.value)} className={input}>
                      <option value="">Choose…</option>
                      {p.choices.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={addresses[f.target]?.[p.sub] ?? ""}
                      required={p.required}
                      onChange={(e) => setAddressPart(f.target, p.sub, e.target.value)}
                      className={input}
                    />
                  )}
                </label>
              ))}
            </fieldset>
          ) : f.type === "PHONE" && !f.options?.length ? (
            // The visible flag and code sit under a transparent native <select>: a click opens the
            // browser's own list (type a name to jump), and a phone gets the OS picker.
            <div key={f.target}>
              <label htmlFor={`phone-${f.target}`} className={`block ${heading}`}>{f.label}{f.required ? " *" : ""}</label>
              <div className={phoneBox}>
                <span className="relative flex shrink-0 items-center gap-1 border-r border-border pl-3 pr-2">
                  <span aria-hidden="true">{phoneCountryLabel(phoneCountries[f.target])}</span>
                  <span aria-hidden="true" className="text-xs text-muted-foreground">▾</span>
                  <select
                    aria-label="Country code"
                    value={phoneCountries[f.target] ?? ""}
                    onChange={(e) => setPhoneCountry(f.target, e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  >
                    {phoneCountryOptions(f.allowedCountries).map((c) => (
                      <option key={c.iso2} value={c.iso2}>{c.label}</option>
                    ))}
                  </select>
                </span>
                <input
                  id={`phone-${f.target}`}
                  type="tel"
                  autoComplete="tel-national"
                  value={values[f.target] ?? ""}
                  required={f.required}
                  aria-invalid={fieldErrors[f.target] ? true : undefined}
                  aria-describedby={fieldErrors[f.target] ? `phone-${f.target}-error` : undefined}
                  onChange={(e) => setValue(f.target, e.target.value)}
                  className="min-w-0 flex-1 rounded-r-md bg-transparent px-3 py-2 outline-none"
                />
              </div>
              {fieldErrors[f.target] && <p id={`phone-${f.target}-error`} className="mt-1 text-xs text-destructive">{fieldErrors[f.target]}</p>}
            </div>
          ) : f.type === "BOOLEAN" ? (
            <label key={f.target} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={values[f.target] === "true"} required={f.required} onChange={(e) => setValue(f.target, e.target.checked ? "true" : "")} />
              <span>{f.label}{f.required ? " *" : ""}</span>
            </label>
          ) : f.type === "ARRAY" || f.control === "radio" ? (
            <fieldset key={f.target}>
              <legend className={heading}>{f.label}{f.required ? " *" : ""}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {(f.options ?? []).map((o) => (
                  <label key={o.value} className="inline-flex items-center gap-2">
                    {f.type === "ARRAY" ? (
                      <input type="checkbox" checked={(lists[f.target] ?? []).includes(o.value)} onChange={() => toggleListValue(f.target, o.value)} />
                    ) : (
                      <input type="radio" name={f.target} checked={values[f.target] === o.value} onChange={() => setValue(f.target, o.value)} />
                    )}
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
          <label key={f.target} className="block">
            <span className={heading}>{f.label}{f.required ? " *" : ""}</span>
            {f.options?.length ? (
              <select value={values[f.target] ?? ""} onChange={(e) => setValue(f.target, e.target.value)} className={input}>
                <option value="">Choose…</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ) : (
              <input
                type={f.type === "EMAIL" ? "email" : f.type === "NUMBER" ? "number" : f.type === "URL" ? "url" : f.type === "DATE" ? "date" : "text"}
                value={values[f.target] ?? ""}
                required={f.required}
                onChange={(e) => setValue(f.target, e.target.value)}
                className={input}
              />
            )}
          </label>
          ),
        )}
      </div>
      <SummaryCard summary={summary} />
      </div>
      </div>

      {promoCodeOffered && (
        <label className="mt-5 flex max-w-md items-start gap-2 text-sm">
          <input type="checkbox" checked={wantsPromoCode} onChange={(e) => setWantsPromoCode(e.target.checked)} className="mt-0.5" />
          <span>
            I have a promo code
            {wantsPromoCode && <span className="block text-xs text-muted-foreground">You'll be able to add your promo code on the checkout page.</span>}
          </span>
        </label>
      )}

      {policy}

      {cartConflict && <p role="alert" className="mt-5 text-sm text-destructive">{cartConflict}</p>}

      {/* A booking of this session the visitor already holds: a member answers first; a visitor is told. */}
      {alreadyBooked && (alreadyBooked.confirm ? (
        <div role="alertdialog" aria-label={alreadyBooked.title} className="mt-5 max-w-md rounded-lg border border-border p-4 text-sm">
          <p className="font-semibold">{alreadyBooked.title}</p>
          <p className="mt-1 text-muted-foreground">{alreadyBooked.message}</p>
          <div className="mt-3 flex gap-3">
            <button type="button" className="rounded-control border border-border px-4 py-2" onClick={dismissAlreadyBooked}>Book Anyways</button>
            <button type="button" className="rounded-control bg-primary px-4 py-2 font-semibold text-primary-foreground" onClick={goBackFromAlreadyBooked}>Go Back</button>
          </div>
        </div>
      ) : (
        <p className="mt-5 text-sm text-muted-foreground">{alreadyBooked.message}</p>
      ))}

      {/* A plan sold through its own checkout: a visitor logs in first, so they come back able to book with it. */}
      {planCta === "logInToBuyPlan" ? (
        <a
          href={`/login?returnTo=${encodeURIComponent(planLoginReturnTo)}`}
          className="mt-5 inline-block rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          Log in to buy plan
        </a>
      ) : (
      <button
        type="button"
        disabled={!canBook || booking}
        onClick={() => book().catch(() => {})}
        className="mt-5 rounded-control bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {booking
          ? "Booking…"
          : planCta === "buyPlanAndBook"
            ? "Buy plan & book"
            : planCta === "buyPlan"
              ? "Buy plan"
              : planChoice
                ? ctaState === "requestToBook" ? "Request to book" : "Book"
                : ctaLabel(service, ctaState, payDeposit, paymentOption, { price, priceFrom, perPerson: priceCovers === "person" && participants > 1, addOnsTotal })}
      </button>
      )}
      {/* Book into the visitor's current cart instead; then they choose: checkout for the whole cart, or keep browsing. */}
      {addedToCart ? (
        <div className="mt-4 rounded-lg border border-border bg-secondary p-4 text-sm">
          <p className="font-medium">Added to your cart.</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button type="button" className="rounded-control bg-primary px-5 py-2 font-semibold text-primary-foreground" onClick={() => checkoutCart().catch(() => {})}>
              Go to checkout
            </button>
            <a href="/services" className="self-center underline">Continue browsing</a>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={!canAddToCart}
          onClick={() => addToCart().catch(() => {})}
          className="ml-3 mt-5 rounded-control border border-border px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
        >
          {addingToCart ? "Adding…" : "Add to cart"}
        </button>
      )}
      {/* The store's visitor message (a failed book() is already mapped from the server's code); never the raw error. */}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      </>
      )}
    </div>
  );
}
