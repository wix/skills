# Bookings — playbook

The booking machinery ships as files — services reads (paged, filtered by category and location),
availability (appointment AND class, with a course's seats and a class's sessions), the site's
display time zone, a price by option (service variants), add-ons, the online or in-person payment
choice, monthly course pricing, the schema-driven booking form, a class timetable across every service,
paying with a pricing plan (one the member owns, or "Buy plan & book"), the notice for a session the
visitor already booked, rescheduling a member's booking, and the exact `createBooking → cart →
checkout-or-place` sequence, typed end-to-end. **The presentation is yours**: you design and implement the
service card, the listing surface, and the booking surface on the shipped hooks/DTOs, plus
the home page and the brand. You never write booking logic; you never skip designing.

Read [Bookings flow](FLOW.md) before designing the visitor's surfaces: what each step of booking must
let the visitor do, the rules the stores apply, and the outcome checks a finished site passes. It
never says how a page looks or where a control sits; the contracts below supply the implementation.

## The file map (deployed into `src/`)

**On Astro and React the shipped files are tested and work as they are** — this table and the
contracts below are everything you need to use them, so don't spend the run reading their source;
wire them and build your surfaces. Reading them is the right move when something is off (a runtime
error, a field this playbook doesn't cover) or when the brief wants a behaviour they don't offer —
then read the file that owns it and change or extend it. On `lib`, `static`, and a port the
components don't deploy at all, and each wiring section below opens with the files to read before
writing their equivalents. Files you edit: `SiteLayout.astro`, `styles/global.css`, and the two
pages' island imports. Files you **create**: your listing and booking components, plus your home page.

| file | what it is |
|---|---|
| `wix/config.ts` · `wix/sdk.ts` | shared auth seam (deploy configures it — nothing to set by hand) |
| `wix/phone-core.ts` · `wix/phone-countries.ts` | the phone field's country-code picker: `phoneCountryOptions(allowed?)` → `[{ iso2, name, dial, flag, dialLabel, label /* "Israel +972" */ }]`, `phoneCountryLabel(iso2)` → "🇮🇱 +972", `toInternationalPhone(iso2, typed)`, `isValidPhone(iso2, typed)`, `defaultPhoneCountry(...)`, `PHONE_ERROR_MESSAGE`. The flow store already uses them; see "The phone field" |
| `wix/media.ts` · `wix/money.ts` | `imgAttrs(url, sizes)` — every `<img>` attribute for a DTO image (`src`, `srcSet`, `sizes`, lazy): `<img {...imgAttrs(s.imageUrl, "33vw")} alt={s.name} />`; `imgSrc()` / `imgSrcSet()` / `formatMoney()` underneath |
| `wix/bookings/types.ts` | the DTOs (`ServiceSummary`, `ServiceDetail`, `ServiceImage`, `BookingCategory`, `LocationOption`, `Slot`, `Session`, `CourseAvailability`, `PriceOption`, `PriceRule`, `Waiver`, `AddOnGroup`, `BookingFormField`, `BookingResult`, `RequestedGender`, `TimetableDay`, `TimetableSession`, `BookingSummary`, `CartState`, `CartTotals`, `AddedToCart`, `MultiServiceSlot`) — contracts below |
| `wix/bookings/services.ts` | `fetchServices` (one page, filtered), `fetchServiceBySlug`, `fetchServicesByIds`, `fetchBookingCategories`, `fetchLocations` — the transport; the rules and DTO mappers (price by rate type, deposits, CTA state, locations, gallery, group size, the listing's JSON-LD `servicesJsonLd` + `jsonLdText`) are in `services-core.ts` beside it (shared with the REST layer) |
| `wix/bookings/errors.ts` | `readFailureResponse(e, what)` — a server page's answer to a read that threw: 404 when `isNotFound(e)` (in `services-core.ts`: `fetchServiceBySlug` throws on a missing or hidden service), 400 when `isInvalidFilter(e)` (a malformed `?category=`/`?location=`), else 500, logged. The readers never catch |
| `wix/bookings/booking.ts` | `fetchSlots`, `fetchNextAvailableSlots`, `fetchBookingsSettings`, `fetchStaffGenders` (the staff's genders, for "any female / male staff"), `fetchGenderSelection` (the owner's setting, information only), `fetchSessions`, `fetchOfferedDays`, `fetchCourseAvailability`, `fetchPriceOption`, `fetchServicePricing` (the price option and the `PriceRule`), `previewParticipantsPrice` (Wix's price for a count), `fetchCurrentCart` / `fetchCartBookings` (the visitor's current cart and the seats it holds), `fetchCartTotals` (Calculate Current Cart), `fetchAddOnGroups`, `fetchBookingForm`, `bookService`, `addBookingToCart` (book into the current cart), `checkoutCurrentCart`, `fetchMember`, `fetchOwnedPlans`, `fetchPlansToBuy`, `startPlanCheckout`, `fetchExistingBooking`, `fetchRescheduledBooking`, `rescheduleBooking` (the member's side) — the transport; the request bodies, the slot/session/price-option/add-on mappers, and the checkout-or-place rule are in `booking-core.ts` beside it, the current-cart rules (one location per cart, the update after the first add, the totals, the clash with the cart, the promo code, the summary) in `booking-cart-core.ts`, the member's rules (owned plans and plans to buy as payment rows, the buy-plan route, the cart lines a plan pays, an existing booking, the reschedule) in `booking-member-core.ts` (all shared with the REST layer) |
| `wix/bookings/multi-service.ts` | `fetchMultiServiceSlots`, `bookMultiService` — multi-service appointments (several appointments back to back, all or none, one checkout); the rules are in `multi-service-core.ts` beside it |
| `wix/bookings/booking-errors-core.ts` | `toBookingFailure(e)` → `{ code, message }`: a failed booking or checkout as the visitor's sentence (Wix Bookings' own texts) plus the server's code. `bookService` and the flow store already use it; see "When booking fails" |
| `wix/bookings/timetable.ts` | `fetchTimetable(window)` — every service's class sessions in a window and their services; the body and the session mapping are in `timetable-core.ts` beside it (shared with the REST layer) |
| `wix/bookings/services-store.ts` · `booking-flow-store.ts` · `timetable-store.ts` · `multi-service-store.ts` | the listing, booking, timetable and multi-service state machines, framework-free (`createServicesStore()`, `createBookingFlowStore(service)`, `createTimetableStore()`, `createMultiServiceStore()` — `getState`/`subscribe` + actions, one instance per surface); the hooks below bind them to React, every other stack uses them directly |
| `hooks/bookings/useServices.ts` | React binding of `services-store.ts`: listing + category/location filters + paging (+ each card's next time, opt-in) — contract below |
| `hooks/bookings/useBookingFlow.ts` | React binding of `booking-flow-store.ts`: the whole booking state machine — contract below |
| `hooks/bookings/useTimetable.ts` | React binding of `timetable-store.ts`: the class timetable — contract below |
| `hooks/bookings/useMultiServiceBooking.ts` | React binding of `multi-service-store.ts`: several appointments booked together — contract below |
| `components/bookings/ServicesView.tsx` (+ `ServiceCard`) · `ServiceBookingView.tsx` · `TimetableView.tsx` · `MultiServiceBookingView.tsx` | **REFERENCE implementations** — correct, plain; build your own instead of shipping them |
| `styles/global.css` | the design system: Tailwind v4 + the `@theme` token block (shared across verticals) |

Astro stack additionally gets:

| file | what it is |
|---|---|
| `layouts/SiteLayout.astro` | site chrome — **yours to brand** (keep the `seo-tags` slot + global.css import). If storefront is also deployed, its layout won — add a Services nav link there |
| `pages/services.astro` | SSR listing — **keep the frontmatter and the JSON-LD script** (an ItemList of the services on the page), swap the island import to YOUR component |
| `pages/services/[slug].astro` | SSR detail + booking with owner-editable SEO — **keep the frontmatter and the SEO pieces** (`wixMetadata`, `loadSEOTagsServiceConfig`, `<SEO.Tags>`) exactly; swap the island import. The booking island stays `client:only="react"` (availability is timezone-specific) |
| `pages/thank-you.astro` | where the checkout returns after a payment, with `?orderId=` — **keep the route**; the copy and the layout are yours |

## What you build — the design job

1. **The service card + listing surface** — your tile (image, type badge, duration/price
   presentation) and rhythm, with skeletons while loading and an honest empty state — on
   `useServices`.
2. **The booking surface** — slot picking one day at a time (a strip of the days that have
   availability, then that day's times bucketed into morning, afternoon and evening; full sessions
   disabled), week paging at the strip's ends with "next available", the time-zone line, staff
   filter (only when >1 staff), participants, the price option's choices, the payment choice, deposit
   choice, add-ons, the schema-driven form, the plan rows, the booking summary, "Add to cart", the
   CTA labelled from `ctaState`, and the confirmed state — or, for a course, its dates, seats, and
   one CTA — on `useBookingFlow`, which owns ALL booking logic; you own how it looks. `FLOW.md`
   lists every option a visitor must be able to reach; one page or several is your call.
3. **The home page** — hero, featured services (fetch in frontmatter → your components),
   brand story.

Plus the **theme** (`@theme` block, one edit) and the **chrome** (`SiteLayout`, one pass).
Style everything with Tailwind utilities on the tokens.

### What a complete booking site shows (recommended defaults)

Defaults for a brief that says nothing about them; the prompt wins where it differs. Look at the
services before designing (appointments vs classes, categories, staff, prices, images) and design
for this business, not a stereotype of its category. Then, by default:

- **Home:** what the business offers and one booking action in the first screen; real services
  under truthful headings; not a repeat of the listing.
- **Listing:** a real service card — image, name, type badge (Appointment / Class / Course; "Online"
  when `conferencing`), `durationLabel` and the price line, link — in the first screen; the price
  line is `price` with "From " before it when `priceFrom` and " / month" after it when `pricePer`
  is "month", `basePrice` struck through beside a discounted price, `discountName` when present,
  nothing when `price` is ""; classes/courses show `offeredDays` ("Mon, Wed") once loaded; category pills only when `categories.length > 1`, a
  location filter only when there is more than one option (`locations` + "Other locations" when
  `hasOtherLocations`); a "Load more" affordance while `hasMore`; `services === null` → skeleton
  tiles, `[]` → your honest empty state. A filter is a link: `/services?category=<id>`,
  `/services?location=<id>` (the store reads and writes them). While `activeLocationId` is set and
  isn't `OTHER_LOCATIONS_ID`, a card links to `/services/<slug>?location=<id>`: the booking starts
  at that location. "Up to {groupSize} people" when `groupSize` is set. A card may show its next
  bookable time: pass `nextAvailable: true` to `useServices` and render `nextAvailable[service.id]`
  as a link of its own made with `withSlotParams(href, slot)` from `booking-core.ts` (the service page
  opens with that time picked; under a location filter the time is that location's); it costs one
  request per eligible service, so turn it on only when the brief wants it.
- **Service page (appointment / class):** name, price, and the first bookable day's times in the
  first screen **at 390px wide too** — the image is a bounded band on a phone, not a full-screen
  hero; the gallery (`service.images`, more than one) as a strip or a carousel; "Up to {groupSize}
  people" when set. **One day at a time:** a horizontal strip of the days in `days` (weekday and day number),
  the active day's slots under it bucketed into morning / afternoon / evening, and the week pagers
  at the strip's ends. Never list every day's times at once: a week of a busy calendar is well over a
  hundred chips and the form ends up below a wall of numbers. Switching day drops a slot chosen on
  another day. "Times in {timeZoneLabel}" once known, with a switch only when
  `customerCanChangeTimeZone`; the price option when `priceOption` is set, one control per choice
  with its `label` and `price`, above the day strip (a `STAFF_MEMBER` option takes the staff
  filter's place); a location picker only when `locations.length > 1` ("Any location" plus each,
  with its price when `priceRule.type === "LOCATION"`), and a slot chip names its location while
  none is picked; a `priceRule` of type `DATE_TIME` listed once ("Weekdays: $120 · Weekends:
  $140"); the staff filter only when `service.staff.length > 1` (photos when
  `imageUrl`), with "Any female staff" / "Any male staff" beside "Anyone" for each of `genderOptions`
  (`setRequestedGender`); a slot chip keyed by `slot.key`, disabled with "Full" when `!bookable` ("Full, waitlist"
  when `waitlistCapacity`), "N left" when `remainingCapacity` is small; a week with no times says so
  and offers `nextAvailable[0]` through `jumpTo(dayKey)` (`nextAvailable === null` → still looking,
  `[]` → none); a participants control only when `maxParticipants > 1` (from `minParticipants`; a
  group appointment has one too), with "per person" beside a price whose `priceCovers` is "person"
  and "for the whole group" beside one that covers the "booking", "From" in front whenever
  `priceFrom` (a price by group size is "From {price} per person" until a time is picked and Wix
  prices the count); the deposit / pay-in-full
  choice only when `service.deposit?.fullUpfrontAllowed` and `paymentOption` is "ONLINE"; a "Pay
  online" / "Pay in person" choice only when `service.paymentOptions.length > 1`; add-on groups when `addOnGroups.length`,
  with their `addOnsTotal`; upcoming `sessions` for a class (or a running course) as a list (informational — booking is
  the slot; they start on a link's `?date=` like the day picker); the form under the times with the
  booking `summary` beside it when the column has room for both, else below it (decide by the
  column's width, a container query, not the viewport: a half-width column squeezes a side summary
  to a word per line) (what, when, where, who,
  add-ons, price with `basePrice` struck, subtotal, pay now / later, and `summary.cartTotals` once the
  cart holds bookings), `cartNotice` near the form, `cartConflict` as it is, the "I have a promo
  code" checkbox when `promoCodeOffered`, and the CTA under the form with "Add to cart" beside it
  (`canAddToCart`); after `addedToCart`, "Go to checkout" (`checkoutCart()`) and "Continue browsing".
- **Plans and members (when the service `hasPricingPlans`):** the flow's `planRows` beside the
  service's own payment rows once a time is picked: "Pay with {label}" for a plan the member owns
  (`detail`: "7/10 sessions left - Exp. Jan 4, 2027"; `cost`: the credits it takes), a plan to buy
  (`label`, `detail`: what it includes, `cost`: its price); a disabled row with its `disabledReason`.
  On the selected row (primary background) keep `detail` in the primary-foreground colour family,
  never the muted grey.
  Pick with `setPlanChoice(id)`, back to the service's own row with `setPaymentOption(option)` or
  `setPlanChoice(null)`. The CTA reads "Buy plan & book" when `planCta` is "buyPlanAndBook" and "Buy
  plan" when it is "buyPlan" (the plan's own checkout first, then back to this page to book: the
  return link carries `?date=`, `?time=`, `?resource=`, `?location=` and `?participants=`, so the
  same time and number of people are picked again). For a visitor who isn't signed in that route is
  `planCta` "logInToBuyPlan": render a "Log in to buy plan" link to
  `/login?returnTo=${encodeURIComponent(planLoginReturnTo)}` instead of the button (the link adds
  `?plan=`, so the plan they picked is picked again after the login). Wix's checkout
  signs the buyer in on its own pages only, so a visitor would come back still a visitor, unable to
  book with the plan they just bought.
  `summary.plan` names the plan paying. With the `members` solution on the site, call
  `refreshMember()` whenever its session changes, so a login brings the member's own plans. A
  visitor's session never asks Get My Member (no 403 in the console): `fetchMember` reads the member
  only for member tokens.
- **Already booked (classes and courses):** `alreadyBooked.confirm` (a member): a step with
  `alreadyBooked.title` ("Book this again?"), its `message`, "Book Anyways"
  (`dismissAlreadyBooked()`) and "Go Back" (`goBackFromAlreadyBooked()`); otherwise its `message`
  as a notice near the CTA.
- **Reschedule (`?bookingId=` on the service page, a member's booking):** while `reschedule` is set,
  show the time picker and one "Reschedule" CTA (`confirmReschedule()`, gated on `canReschedule`),
  no form, payment or cart; render `reschedule.message` when set ("Log in to reschedule your
  booking." with a login link, "This booking can't be rescheduled online. Please contact us.", and
  "Your booking has been rescheduled" once `reschedule.done`). Link it from the member's bookings
  as `/services/{slug}?bookingId={id}`, only where Wix allows the move (Query Extended Bookings
  with `withBookingAllowedActions`: `allowedActions.reschedule`). Wix moves a member's booking only
  when the service's policy allows it: when the brief lets clients move their bookings, seed the
  service with `reschedule: true`. Even then Wix refuses a service whose price varies (by option,
  length, location, date or group size, or a "From" price) (`reschedule.message` says so before a time is picked); tell the owner when the brief
  wants both.
- **Several services in one booking (optional):** when the brief wants it (back-to-back treatments,
  "book several services in one visit"), mount `useMultiServiceBooking`: mounting it is the owner's
  wish, so it works whatever the owner's Bookings setting says (`ownerSettingOn` reports it, as
  information — no public call switches it on, and the visitor's calls answer without it). A surface
  where the visitor adds appointments (each "Add" disabled with `refusalFor(service)`), picks the
  shared location and a staff member per service, one time from `days`, how each is paid, and books
  them together. The rules stay: appointments only, up to five, one shared location, all or none.
- **Service page (course):** the same header, "{price} / month, {subscription.payments} monthly
  payments" when `service.subscription`, then `service.course` dates, the flow's `offeredDays`,
  `course.spotsLeft` ("Full" when `course.full`), the sessions list while it runs, the form, one CTA
  — there is no slot picker (`days` is `[]`); `ctaState === "viewCourse"` (full or ended) disables it,
  and `ctaState === "bookingNotOpenYet"` shows "Booking opens {service.bookingOpensAt}" instead of
  the form.
- **Not bookable online:** `ctaState === "notBookableOnline"` (the owner turned online booking off):
  show the service and how to book instead (call, visit), with no picker, form or CTA.
- **Policy:** `service.policyText` near the CTA when it isn't "" (the owner's cancellation or
  booking rules, as written), and a line when `service.waiver` is set ("A signed waiver is required
  before booking"): the waiver is signed on Wix's own form, not on this page; when it is missing,
  `book()` fails with `errorCode` NO_VALID_INTAKE_FORM_SUBMISSION and the flow's `error` says so.
- **CTA label:** from `ctaState` — "Book" / "Request to book" / disabled — then the money: "· deposit
  {deposit.amount}" when `payDeposit` and an amount is known, "— free" when `service.free` (with paid add-ons picked, "· {addOnsTotal}"), else
  the flow's `price` and `priceFrom` (they follow the chosen price choice): "· {price}", "· from
  {price}" when `priceFrom`, "/ month" after it when `service.pricePer`; nothing when `price` is "".
  A plan row picked: "Book" (no price), or the `planCta` label above. A `service.planOnly` service
  books only through a plan row: say it is booked with a pricing plan while `planRows` is empty.
- **Confirmed state:** rendered only from `confirmed`; a visitor returning from the hosted checkout
  is not a success signal. Its copy follows `ctaState`: "You're booked" + "a confirmation email is
  on its way" for `book` (the booking sends email + SMS); "Request sent" + "you'll hear back once it's
  approved" for `requestToBook` — never promise a confirmed seat for a request.
- **Links reopen the choice:** the flow opens on `?date=` (that day, `activeDayKey`; a class's or
  course's sessions start there too), `?time=` (that time picked, once the week loads), `?resource=`,
  `?location=` and `?participants=` (that count, within the slot's seats), and writes the visitor's
  picks back. Land the day strip on `activeDayKey` and call `pickDay(dayKey)` when the visitor switches day.
- **Timetable (optional, a studio with classes):** a page on `useTimetable` listing every class session
  of a week or a day, with the location and staff filters when they have two or more options; each
  session links to `session.href`, the service page with that session picked.
- **A slug that resolves to nothing** shows only the not-found state — no heading or empty picker
  rendered around it.
- **Copy:** nothing the owner didn't supply — no invented reviews, availability pressure, or
  guarantees; no Wix IDs or technical words in visible text.

### The contracts your components consume

Everything you need to build on the shipped code; read the source only when something is off.

```ts
// ServiceSummary (tiles) — display-ready, every money value already a string ("" = unknown, omit it):
// { id, slug, name, tagLine, type: "APPOINTMENT"|"CLASS"|"COURSE",
//   rateType: "FIXED"|"VARIED"|"CUSTOM"|"NO_FEE"|"SUBSCRIPTION",
//   price /* "€75" | "From"-able "€30" | "Ask for a quote" | "Free" | "" */, priceFrom /* prefix "From " */,
//   priceAmount|null, currency /* the amount behind `price`, for totals — never render these */,
//   basePrice /* struck-through pre-discount price or "" */, discountName, calculatedAtCheckout, hasPricingPlans,
//   pricePer /* "month" for a SUBSCRIPTION course, else "" */, subscription: { payments } | null,
//   free, durationMinutes|null, durationLabel /* "1 hr 30 min" | "" */, imageUrl /* https or "" */,
//   categoryId|null, categoryName, scheduleId|null,
//   staff: [{ id, name, imageUrl }], locations: [{ id|null, name, type: "BUSINESS"|"CUSTOM"|"CUSTOMER" }],
//   conferencing, hasAddOns, requiresManualApproval, onlineBookingEnabled /* false → ctaState "notBookableOnline" */,
//   bookingOpensAt|null /* COURSE: ISO instant booking opens (early-booking limit) */,
//   bookingClosesAt|null /* ISO instant policy stops booking */, tooLateToBook /* at read time */,
//   ctaState: "book"|"requestToBook"|"viewCourse"|"bookingNotOpenYet"|"notBookableOnline" /* at read time; the flow re-checks the clock and adds a course's fullness */,
//   defaultCapacity|null, maxParticipantsPerBooking|null,
//   groupSize|null /* people per session: a class/course's capacity, a group appointment's largest group; null one-to-one */,
//   groupAppointment /* APPOINTMENT taking a group: the visitor says how many come; one price per session */,
//   minParticipants /* a group appointment's smallest group; 1 otherwise */,
//   deposit: { amount /* "€20" | "" (percentage) */, fullUpfrontAllowed } | null,
//   offeredDays: Weekday[] /* "MONDAY"… — classes/courses, filled by the listing store */ }
// ServiceDetail adds: description, images: [{ url, alt }] /* the gallery, owner's order; [] none */, formId, paymentOption, paymentOptions: ("ONLINE"|"OFFLINE")[] /* both → the visitor chooses */,
//   planOnly /* sold only through a pricing plan: books only with a plan row (planRows) */, cancellationFeeEnabled, saveCreditCardEnabled /* either → the Wix checkout page */,
//   course: { startDate|null, endDate|null, ended /* at read time */ } | null   /* ISO instants; COURSE only */,
//   policyText /* the owner's policy text, "" when none */,
//   waiver: { formId, required } | null   /* a waiver or intake form asked for before booking */.
// BookingCategory = { id, name }.  LocationOption = { id, name }.

// useServices({ initialServices?, initialHasMore?, initialCategories?, initialLocations?,
//               initialCategoryId?, initialLocationId?, pageSize? = 20, syncUrl? = true,
//               nextAvailable? = false, nextAvailableConcurrency? = 4 }) →
// { services: ServiceSummary[]|null /* null = loading → skeletons */, hasMore, loadingMore, loadMore(),
//   nextAvailable: { [serviceId]: Slot | null }  // with the option: a card's next bookable time (null = none); no key = loading
//                                                // or not shown (courses, VARIED prices, add-ons, not bookable online)
//   categories, activeCategoryId, setActiveCategoryId(id|null),
//   locations: LocationOption[], hasOtherLocations, activeLocationId, setActiveLocationId(id|null),  // id | OTHER_LOCATIONS_ID | null
//   error }
// Filters are applied by Wix (a fresh first page per selection; services goes null meanwhile) and
// mirrored to ?category= / ?location=; the store reads them on start.

// useBookingFlow(service: ServiceDetail) →
// { days: [{ dayKey, dayLabel, slots: Slot[] }] | null,   // day-grouped; null = loading; [] for a COURSE
//   windowStart, nextWeek(), prevWeek(), jumpTo(dayKey),  // 7-day paging on day boundaries (prev clamps to today)
//   activeDayKey, pickDay(dayKey),                        // the day on screen: from ?date=, then the visitor's; null after paging → the first day
//   nextAvailable: Slot[] | null,                         // next bookable times beyond the window; null = loading, [] = none / not applicable
//   staffId, setStaffId(id|undefined),                    // picker only when service.staff.length > 1; seeded from ?resource=; a named one clears the gender
//   genderOptions: ("ANY_FEMALE"|"ANY_MALE")[], requestedGender, setRequestedGender(g|null),
//                                                         // "any female / male staff" beside "Anyone": each gender the service's staff
//                                                         // have (appointments), the owner's setting or not; Wix refusing it narrows the
//                                                         // times to that gender's staff and books one of them by name
//   locations: ServiceLocation[], locationId, setLocationId(id|undefined),  // the service's business locations; picker only when
//                                                         // locations.length > 1 (undefined = any); times and a class's sessions follow it; seeded from ?location=
//   selectedSlot, setSelectedSlot(slot|null),             // ignores a !bookable slot
//   // Slot = { key, startLocal, endLocal, dayKey, label, bookable, totalCapacity|null, remainingCapacity|null,
//   //          waitlistCapacity|null, scheduleId|null, eventId|null, eventTitle, location|null, staff: [{id,name}] }
//   timeZone|null, timeZoneLabel /* "Eastern Time (EDT)" | "" */,
//   displayTimeZone: "BUSINESS"|"CUSTOMER", customerCanChangeTimeZone, setDisplayTimeZone(zone),
//   course: { totalCapacity|null, spotsLeft|null, full } | null,   // COURSE seats; null while loading / ended
//   courseEnded,                                          // COURSE: over by the visitor's clock — not service.course.ended
//   offeredDays: Weekday[],                               // a class/course's weekdays ("MONDAY"…); [] for appointments
//   sessions: Session[] | null, hasMoreSessions, loadMoreSessions(),  // class (and running course) sessions, 7 a page, from ?date= else today
//   // Session = { id, title, startLocal, endLocal, dayKey, dayLabel, label, durationMinutes, staff, totalCapacity|null, spotsLeft|null, isFullyBooked, isCancelled }
//   participants, minParticipants, maxParticipants, setParticipants(n),
//                                                         // seats in this booking; control only when maxParticipants > 1; the max counts
//                                                         // the slot's seats left less the seats the visitor's cart holds in that session
//   payDeposit, setPayDeposit(bool),                      // only when service.deposit?.fullUpfrontAllowed
//   priceOption: { id, name /* "Hair length", a duration option's name; "" for staff or unnamed */, type: "CUSTOM"|"STAFF_MEMBER"|"DURATION",
//                  choices: [{ id, label, price, staffId|null, durationMinutes|null }] } | null,   // VARIED services priced by an option
//   priceChoiceId|null, setPriceChoice(id|null),          // required before booking when priceOption is set; a staff choice sets staffId,
//                                                         // a duration choice reloads days at that length
//   priceRule: { type: "LOCATION"|"DATE_TIME"|"NUMBER_OF_PARTICIPANTS", choices: [{ id, label, price, locationId|null,
//                participants: { min, max|null }|null }] } | null,
//                                                         // VARIED services Wix prices by the slot's location, its start or the group size: nothing to pick
//   price, priceFrom,                                     // the price beside the CTA: the chosen choice's, the price the rule gives the
//                                                         // selected slot (or chosen location), Wix's previewed total for a group-size
//                                                         // price once a slot is picked, else the service's ("from": a group-size price
//                                                         // before its preview answers — no time yet, pending, refused — is the lowest
//                                                         // range's, priceFrom true, per person; never a price for the group)
//   pricePending,                                         // a group-size price is being previewed for the current count and slot
//   priceCovers: "person"|"booking",                      // each participant pays `price`, or it is the whole booking's (group appointment, previewed total);
//                                                         // render "From " whenever priceFrom, "for the whole group" included
//   paymentOption: "ONLINE"|"OFFLINE", setPaymentOption(option),  // a choice only when service.paymentOptions.length > 1
//   addOnGroups: [{ id, name, prompt, maxSelectable|null, addOns: [{ id, name, price, durationMinutes|null, maxQuantity|null }] }],
//   addOns /* { [addOnId]: quantity } */, toggleAddOn(id), setAddOnQuantity(id, n), canSelectMore(groupId),
//   addOnsTotal /* formatted or "" */, addOnsMinutes,     // sent with the booking; an add-on with minutes reloads days at the longer length
//   formFields: [{ target, label, type, control?, options?: [{ label, value }], required, addressParts?, defaultCountry?, allowedCountries? }],
//                                                         // never empty (contact-basics fallback); only required ones gate canBook
//                                                         // type: STRING (control "dropdown"|"radio" when it has options) | EMAIL | PHONE | NUMBER | URL
//                                                         //       | BOOLEAN (one checkbox) | ARRAY (a checkbox per option) | DATE | ADDRESS
//   values, setValue(target, value),                      // text inputs write here, keyed by target (a phone: the number as typed;
//                                                         // a BOOLEAN "true" or ""; a DATE "YYYY-MM-DD"; a choice its option's value)
//   lists, toggleListValue(target, value),                // type "ARRAY": the chosen option values by target
//   phoneCountries, setPhoneCountry(target, iso2),        // type "PHONE": the country-code picker's value by target ("IL"); see "The phone field"
//   fieldErrors,                                          // { [target]: message } to show under that field ("Enter a valid phone number.")
//   addresses, setAddressPart(target, sub, value),        // type "ADDRESS": one control per addressParts entry ({ sub, label, required, choices? });
//                                                         // setting "country" recomputes the parts — re-read them
//   ctaState, canBook,                                    // label the CTA from ctaState; gate it on canBook (false unless book/requestToBook)
//   book(): Promise<BookingResult>,                       // paid → the Wix checkout opens over the page, or the
//                                                         // browser navigates to the hosted one where it cannot embed;
//   booking, confirmed, error,                            // free/offline → confirmed is set (REAL success)
//   errorCode, bookingFailure,                            // after a failed book(): the server's code; the whole mapped failure
//   addToCart(): Promise<{ bookingIds, cartId }>,         // books the selection INTO the visitor's current cart instead of checking out
//   canAddToCart, addingToCart, addedToCart,              // gate "Add to cart" on canAddToCart; once addedToCart is set, offer checkoutCart() or keep browsing
//   checkoutCart(): Promise<BookingResult>,               // the Wix checkout for the whole current cart (the browser navigates)
//   cart: { count, bookings, totals: CartTotals|null, loaded },  // the current cart: lines (any app), bookings, Wix's totals once it holds bookings
//   cartNotice,                                           // "We'll use the info you provided for existing bookings in your cart." or ""
//   cartConflict,                                         // "You already have this session in your cart…" — same named staff overlapping, or a
//                                                         // session the cart's seats fill; both CTAs stay disabled while set
//   promoCodeOffered, wantsPromoCode, setWantsPromoCode(bool),  // "I have a promo code": a priced service paid in person (no plan row), no bookings in the cart;
//                                                         // ticked → book() goes through the Wix checkout page, where the code is entered
//   summary: { serviceName, dateTime, location, staff, duration, participants, price, priceFrom, priceCovers,
//              basePrice /* struck */, discountName, discountAtCheckout, addOns: [{ label, price }],
//              subtotal, payNow, payLater /* "" when unknown */, taxAtCheckout,
//              cartTotals: { subtotal, discount, discountNames, tax, total, payNow, payLater } | null,
//              plan: { name, detail, kind: "owned"|"buy" } | null /* the plan paying; amounts "" then */ }
//                                                         // the booking summary to render beside the form
//   member: { memberId, contactId } | null, memberChecked, refreshMember(),   // the signed-in member (members solution); call
//                                                         // refreshMember() after a login or logout
//   planRows: [{ id, kind: "owned"|"buy", label, detail, cost, disabled, disabledReason, plan, planToBuy }],
//                                                         // owned plans still running at the booked time (unlimited first, then soonest to end), then plans to buy while
//                                                         // no owned one can pay (only once the member and their own plans are known, so no
//                                                         // plan they own is sold to them); [] until a time is picked, for a group appointment
//                                                         // plan (owned): { name, creditsLeft|null /* null unlimited */, creditsTotal|null, expiresAt|null, sessionBased, … }
//                                                         // planToBuy: { planId, name, description, price, included: { total|null, sessionBased }|null, needsDetails, … }
//   planChoice, setPlanChoice(id|null),                   // the picked plan row (the first usable owned plan until the visitor picks); a picked
//                                                         // owned plan caps maxParticipants at what it pays for (an unlimited one: 1);
//                                                         // on a class or course a new payment row clears the add-ons
//   planCta: "book" | "buyPlanAndBook" | "buyPlan" | "logInToBuyPlan", // "Buy plan & book": one checkout; "buyPlan": book() opens the plan's checkout, books nothing; "logInToBuyPlan": a visitor logs in first
//   planLoginReturnTo,                                     // with "logInToBuyPlan": this page with the picks, for /login?returnTo=
//   alreadyBooked: { bookingId, startTime, confirm, title, message } | null,  // this class session / course is already booked
//   dismissAlreadyBooked(), goBackFromAlreadyBooked(),    // "Book Anyways" / "Go Back" (confirm: canBook waits for one; canBook also
//                                                         // waits while a member's check for the picked session is in flight)
//   reschedule: { status, booking, message, done } | null,   // `?bookingId=`: status "loading"|"ready"|"loginRequired"|"notFound"|
//                                                         // "accessDenied"|"failed"|"wrongService"|"notReschedulable"
//                                                         // booking: { bookingId, kind: "appointment"|"class"|"other", startDate|null /* ISO */,
//                                                         //   participants, durationMinutes|null /* its booked length */, locationId|null, validUntil|null /* the paying plan's end */, … }: the booking being moved
//   canReschedule, rescheduling, confirmReschedule(),     // move the booking to selectedSlot (a class: a session with seats for all of it;
//                                                         // a plan-paid booking: no time after validUntil — those can't be picked; an appointment
//                                                         // keeps its length: priced by duration, the booked duration's choice is picked and locked)
// addToCart() is refused before any booking is made when the cart holds another business location's
// bookings: errorCode "CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION", error says what to do.
// A window, staff, gender, location, zone, duration-choice or timed add-on change clears selectedSlot and sets days to null while the new week loads.
// The picks are mirrored to ?date= ?time= ?resource= ?location= ?participants= (createBookingFlowStore(service, { syncUrl: false }) to opt out).
// The flow reschedules the booking in ?bookingId=; createBookingFlowStore(service, { rescheduleBookingId }) names one without the URL.

// useMultiServiceBooking({ maxServices? = 5 }) →            // several APPOINTMENT services back to back, one location, all or none
// { ownerSettingOn /* the owner's Bookings setting "multi-service appointments": information, never a gate; null loading */,
//   services, maxServices, refusalFor(service) /* why it can't join, or null */, addService(service) /* ServiceDetail */, removeService(i),
//   locations, locationId, setLocationId(id),            // the business locations every picked service shares (the first by default); [] when
//                                                         // they are held without one (no business location, or all at the customer's place)
//   staffIds, setStaffId(i, id|null),                    // a staff member per service (null = anyone)
//   days: [{ dayKey, dayLabel, slots: MultiServiceSlot[] }] | null,   // [] until two services; null loading
//   // MultiServiceSlot = { key, startLocal, endLocal, dayKey, label, bookable, location, parts: [{ serviceId, scheduleId, startLocal, endLocal, staff }] }
//   windowStart, nextWeek(), prevWeek(), selectedSlot, setSelectedSlot(slot), timeZone, timeZoneLabel,
//   payments, setPaymentOption(i, option),               // how each service is paid (a choice where it offers both)
//   formFields, values, setValue, lists, toggleListValue, addresses, setAddressPart, phoneCountries, setPhoneCountry, fieldErrors,
//                                                         // the first service's form; a new first service: canBook waits for its form, and
//                                                         // answers to fields it doesn't have are dropped
//   canBook, booking, book(), confirmed, error, errorCode, bookingFailure }
// No add-ons here. Each booking id goes into one cart: paid online → the Wix checkout; nothing due online → the order is placed.

// useTimetable({ view? = "week" | "day", serviceHref? = (slug) => `/services/${slug}`, initialLocations? }) →
// { days: [{ dayKey, dayLabel, sessions: TimetableSession[] }] | null,  // every day of the window ([] sessions on a free day); null = loading
//   windowStart, view, setView(view), next(), prev(), jumpTo(dayKey),     // pages by its window (a day or a week), never before today
//   locations, locationId, setLocationId(id|null),                       // filter only when locations.length > 1
//   staff: [{ id, name }], staffId, setStaffId(id|null),                 // filter only when staff.length > 1 (grows as sessions are seen)
//   timeZone, timeZoneLabel, error }
// TimetableSession = { key, serviceId, serviceName, serviceSlug, title, startLocal, endLocal, dayKey, label, endLabel, durationMinutes,
//                      bookable, totalCapacity|null, remainingCapacity|null, waitlistCapacity|null, location|null, staff, href }
// Every service's class sessions (courses are not in it); a session of a hidden service is left out. Mount client-side.
// book() rejects on refusal AND records .error (the visitor's sentence) and .errorCode — render .error beside the CTA as-is.
// A phone number the check or Wix refuses lands in .fieldErrors[target] instead, with .error null.
```

### The reference files for stacks where the components don't deploy

On `lib`, `static`, and a port, nothing under `components/` or `hooks/` arrives. The state machines
behind the hooks do arrive — `wix/bookings/services-store.ts`, `booking-flow-store.ts`,
`timetable-store.ts`, `multi-service-store.ts` — so you
never rewrite them: create a store per surface, `subscribe`, render from `getState()`, call its
actions. Their `ServicesState` / `BookingFlowState` interfaces are the render contract; read those.
What you write is the rendering — tiles, the slot picker, the form, the CTA — and for that read
these first; they are tested code for exactly that behaviour:

1. `components/bookings/ServiceBookingView.tsx` — the booking surface as working code: the course
   panel (dates, seats), the time-zone line, the staff filter only when there is more than one staff
   member, the day strip with the week pagers at its ends, the active day's slot chips in morning /
   afternoon / evening buckets (disabled "Full"), the empty week pointing at `nextAvailable`,
   the location picker, the sessions list, participants, the price option's choices (or a rule's prices), the payment choice, deposit choice, add-ons, one input per `formFields` entry typed
   from its `type` (a `<select>` or radio buttons when it has `options`, a checkbox for BOOLEAN, a checkbox per option for ARRAY, a date input for DATE; an ADDRESS field as one control per
   `addressParts` entry, a `<select>` when the part has `choices`; a PHONE field as the country-code
   picker plus the number, with `fieldErrors` under it), the booking summary beside the form, the cart notice and
   clash, the promo-code checkbox, the policy text, "Add to cart" (then "Go to checkout" / "Continue browsing"), the CTA disabled until `canBook` and labelled
   from `ctaState` + the money, `error` inline, the not-bookable-online and booking-not-open panels, and the confirmed state rendered only from
   `confirmed` with copy by `ctaState`.
2. `components/bookings/MultiServiceBookingView.tsx` — several appointments booked together: the
   "Add" buttons disabled with `refusalFor`, the picked services with a staff member and payment
   choice each, the shared location, the times, a short form, one CTA.
3. `components/bookings/TimetableView.tsx` — the timetable: Day / Week, the pagers, the filters only
   with two or more options, each day with its sessions linking to `href`, "Full" when not bookable.
4. `components/bookings/ServicesView.tsx` — category pills only when `categories.length > 1`, the
   location filter only when there is more than one option, skeleton tiles while `services === null`,
   the honest empty state, "Load more" while `hasMore`, and `ServiceCard`: image with the type (and
   "Online") badge, name, tagLine, "duration · price line", offered days, locations.

All under `templates/bookings/app/`.

### Wiring — Astro (default)

1. Set the `@theme` tokens (one edit); brand `SiteLayout.astro` (one pass — merge into the
   storefront layout instead if both verticals are deployed).
2. Write your components under `src/components/bookings/` (new names — don't overwrite the
   references), swap the island imports in `pages/services.astro` and
   `pages/services/[slug].astro`. Listing island: `client:load` with the SSR props; booking
   island: `client:only="react"`. **Author your surfaces in as few messages as possible** —
   batch multiple Writes per message.
3. Write `pages/index.astro` (home) — it exists from the scaffold; Read it before overwriting.

With members on the site (`deploy.mjs members bookings`, a brief with member accounts, pricing
plans or "my bookings"), the members login writes the session the shared SDK seam reads, so the
flow's member calls run as the member. Tell the flow when the session changes:

```tsx
const session = useMember();                                   // the members solution's hook
const flow = useBookingFlow(service);
useEffect(() => { if (!session.loading) flow.refreshMember(); }, [session.loggedIn, session.loading]);
// reschedule: reschedule?.status === "loginRequired" → link /login?returnTo=<this page with ?bookingId=>
```

### Wiring — another JS framework (`--stack lib`: Vue, Svelte, Solid, plain Vite)

Read the reference files listed above before writing any surface.

`deploy.mjs bookings --stack lib` put the data layer in `src/wix/` and nothing else: `sdk.ts`
(the visitor client, configured with the public client id), `media.ts`, `money.ts`,
`phone-core.ts` with `phone-countries.ts` (the phone field's rules and its country list), and
`wix/bookings/` — `services.ts`, `booking.ts`, `timetable.ts`, `multi-service.ts`, `types.ts`, `errors.ts`, the `*-core.ts` rules, and the
stores `services-store.ts`, `booking-flow-store.ts`, `timetable-store.ts`, `multi-service-store.ts`. None of it is React. The hooks and components
don't ship on this stack; the stores replace the hooks, and you write the components in your
framework to the contracts on this page:

- bind the stores with your framework's external-store primitive (Vue: `shallowRef` updated in
  `subscribe`; Svelte: `readable(store.getState(), (set) => store.subscribe(() => set(store.getState())))`;
  Solid: a signal set in `subscribe`). `createServicesStore(options)` per listing (`start()` when
  mounted, `stop()` when unmounted), `createBookingFlowStore(service)` per booking surface (the
  `ServiceDetail` from `fetchServiceBySlug`; `start()` in the browser only — availability is
  timezone-specific). State in, actions out — exactly the hooks' contracts above;
- your tiles, slot picker, form, and CTA to the defaults in "What a complete booking site shows" —
  the shipped `ServiceBookingView.tsx` and `ServicesView.tsx` are readable as behaviour specs.

Routes `/services`, `/services/:slug` (via `fetchServiceBySlug`, a throw that `isNotFound` from `services-core.ts` → your 404); dev server on
4321; a static build goes through `npx @wix/cli@latest release` with `site.outputDirectory`
pointing at the build folder, an SSR build is hosted by you. Service-page tags from the
`ServiceDetail` (name, tagLine, description); the listing's JSON-LD from `servicesJsonLd(services,
slug => absolute service URL)`, written with `jsonLdText` (`services-core.ts`).

### Wiring — static site (`--stack static`, no bundler)

Read `static.md` in this folder: it is the whole playbook for this stack, in one file. The pages
import the layer from the site's `js/wix/` folder and write every control on the stores;
`static.md` shows how to drive each store, with the listing, the service page, the routes, the
rules and the seed.

### Wiring — server-rendered, another language (Flask, Laravel, Rails, …)

Read the reference files listed above before writing any surface.

Run `deploy.mjs bookings --stack static` in the project folder anyway: `js/wix/` is both the
browser-side code and the readable spec. Then split by where the call runs. **Reads on the
server:** port `js/wix/services.ts` and `services-core.ts` to your language — the same four
functions (a page of services with its filters, one service, categories, locations) returning the
same DTO shapes as dicts, one anonymous visitor token per process for these public reads (mint and refresh per `client.ts`) — and render the listing and the service page in
your templates to the contracts above, so service names and prices are in the HTML; page tags from
the `ServiceDetail`. **Booking in the browser:** the booking surface on
`./js/wix/booking-flow-store.js` with the rendered `ServiceDetail` (a JSON script tag, or
`fetchServiceBySlug(slug)` from `./js/wix/services.js`), exactly as the static wiring above — the
browser owns the visitor's token, so the server never handles per-visitor tokens, and the booking,
its cart, and the checkout redirect are the visitor's. Routes stay `/services`, `/services/<slug>`.
Add your public https origin to the OAuth app's allowed domains before checkout can return.

**Pre-rendered (Frozen-Flask, Pelican, any static-site generator) → Wix-hosted.** Same port for
the reads, run at build time with one anonymous token; the generator must emit a page for every
slug `fetchServices()` returns — follow `hasMore` across its pages. Run `deploy.mjs bookings --stack static --out <build dir>` so
`js/wix/` is inside the output the pages import from, point `site.outputDirectory` at that folder,
`wix release`. Pages sit at different depths (`/`, `/services/…`): give the templates one base path
to `js/wix/` (a template variable, or root-relative `/js/wix/…`), never a relative `./js/wix/` — it
breaks one level down. The frozen listing is the first paint; availability and booking still run
client-side on the service page through `createBookingFlowStore()` from
`./js/wix/booking-flow-store.js`, exactly as on a static site, so the booking contract above
applies. Close with the live URL, the rebuild + release command, and one line for the owner:
dashboard edits to services reach the site when that command runs; availability and booking are
live regardless.

### Wiring — React SPA (Vite etc.)

Import `./styles/global.css` once at the app entry (needs `@tailwindcss/vite` in the vite
plugins — deploy added the dep). Routes: `/services` → your listing; `/services/:slug` →
fetch with `fetchServiceBySlug(slug)` client-side (a throw that `isNotFound` → your 404), then your booking surface on
`useBookingFlow(service)`. Deploy wrote the public client id into `wix/config.ts`; nothing else
to configure.

Routes on Wix hosting: the host serves files only, so a clean route answers 404 when loaded directly — hash routes, or one HTML file per route, decided before the first route is written; any URL handed to Wix as a return target must be one the host serves (SKILL.md step 1).

## Hard rules

- **Booking logic only through the shipped exports** — `useBookingFlow`/`bookService` own the
  sequence (createBooking → cart holds the seat, carries the contact and location → checkout-or-place
  decided from the calculated cart), the payment option, the price choice (`participantsChoices`,
  also the range Wix previewed for a price by group size),
  the add-ons (`bookedAddOns`), ANY_RESOURCE, the slot's
  location, a course's schedule booking, participants, the deposit flag, the notifications, and the
  formSubmission shape. Never re-derive any of it, never call `confirmBooking`, never hand-build a
  checkout URL. The same goes for the cart (`addToCart`/`addBookingToCart`: the one-location check,
  the line per booking id, the cart update; `checkoutCart`) and for several services at once
  (`useMultiServiceBooking`/`bookMultiService`: all or none, every booking id in one cart).
- **The CTA and the confirmed copy follow `ctaState`** — "Request to book" / "Request sent" for
  `requestToBook`, no booking CTA for `viewCourse`, `bookingNotOpenYet` (say when it opens) or
  `notBookableOnline` (say how to book instead). A request is not a confirmed seat.
- **Locations and rule prices come from the flow** — a service offered at several locations gets
  the flow's `locations` picker (`setLocationId`), never a hand-written list; a price by location
  or by day and time is `priceRule`, and `price` follows the selected slot (a day-and-time price
  only while the times show in the business zone, where Wix evaluates it). The booking sends no
  choice for it: Wix prices the booked slot.
- **Options, add-ons and the payment choice come from the flow** — render `priceOption`,
  `addOnGroups` and `service.paymentOptions` as the flow gives them and call its actions; `book()`
  sends the picks and the cart prices the booking. A list of options written into the page books
  at the service's default price, and a service with a `priceOption` is not bookable until a
  choice is made (`canBook`); when the option can't be read the flow sets `error` and stays
  unbookable.
- **Pricing plans pay through the flow** — render `planRows` and call `setPlanChoice`; `book()`
  books with the member's plan, or puts the plan and the booking in one Wix checkout ("Buy plan &
  book"), or opens the plan's own checkout first (`planCta` "buyPlan": a cancellation-fee or
  save-card policy, more than one participant, or a plan that asks for a start date or a form; a
  visitor logs in first, `planCta` "logInToBuyPlan"). The member's own
  plans need the `members` solution's login (deploy `members bookings`); without it every visitor
  sees only the plans to buy. Never build plan or membership cart lines yourself.
- **Money strings are final** — render `price`, `basePrice`, `deposit.amount`, a choice's `price`,
  `addOnsTotal` as given; "" means unknown, so omit it. Never format amounts yourself, add them up
  into a total (the cart owns it, with discounts and tax) or assume a currency.
- **The form is schema-driven** — render `formFields` as given (values keyed by `target`);
  never hardcode field names beyond what the fallback already guarantees. The form is the one
  Bookings shapes for this service: an address appears only for a service at the customer's
  location, and such a service can't be booked without it. A PHONE field is the country-code picker
  and the number ("The phone field"); never a bare `<input type="tel">`, which sends a number Wix
  rejects without its country code.
- **Gate the CTA on `canBook`** and surface `error` as-is — `book()` can reject (slot taken,
  validation, a site not taking online bookings yet); the store has already turned the server's
  answer into the visitor's sentence. Never print the rejected error, its JSON or its code.
- **The confirmed state must reflect REAL success**: render it only from `confirmed` (set by
  the free/offline branch). A visitor returning from the hosted checkout redirect is NOT a
  success signal — don't fake a confirmation page off the return URL.
- Where the shipped components deploy (Astro, React): theme via the `@theme` tokens, and your
  markup uses Tailwind utilities on the same tokens — one design system across shipped and written
  code. No parallel theme files, no hardcoded palette values. Where they don't (`lib`, `static`, a
  port): style with whatever your stack does well, on one token set of your own; the rule that
  survives is the token set, not Tailwind.
- Live data or an honest empty state — never mock services, slots, or availability.
- Keep the detail page's SEO pieces exactly as shipped (Astro), and the listing's JSON-LD script.
- **Caching: decide by what a page's server render shows.** `/services` and `/services/[slug]`
  ship cached on Wix's CDN for an hour (`routeRules` in `astro.config.mjs`, with the adapter's
  `cacheWix()` provider). Only 200s are stored; a release and any change to the site's Wix data
  refresh them. A page is cached only when its URL matches a route in `routeRules`.
  - **Nothing linked to the calling visitor or member, and every Wix call in the server render is
    cacheable** (a "Cacheable" note on the method's Wix API reference page): cache it by adding its
    route to `routeRules` (e.g. `"/about": { "maxAge": 3600 }`).
  - **A Wix call without that note** fires no invalidation, so its data would go stale: make it in a
    client island, or keep the page out of `routeRules`.
  - **Anything linked to the calling visitor or member** (visitor info, member info, their cart,
    orders, bookings, submissions): either keep the page out of `routeRules`, or render that part in
    a `client:load` island and cache the page. Availability, the booking form and checkout are in
    the `client:only` booking island for this reason.
  - A cached render goes to every visitor, so it never contains anything linked to one.
- **Browsing and booking need no login.** They run on the Wix visitor session the shipped client
  already holds; don't gate services or booking behind sign-in unless the brief asks for accounts.
- **Call every hook before any conditional return.** Hooks first, branches after.

## The phone field

Wix stores a booking form's phone in international form and refuses a number without its country
code (`0546798034` fails with FORMAT_ERROR and INVALID_PHONE_COUNTRY_CODE_ERROR). So a PHONE field
is two controls in one box: the country's flag and code ("🇮🇱 +972 ▾"), then the number.

- The flag and code are text over a **transparent native `<select>`** that covers them: a click
  opens the browser's own list, typing a name jumps to it, a phone shows its own picker. Options
  come from `phoneCountryOptions(field.allowedCountries)`, value `iso2`, text `label`
  ("Israel +972": the name first, or typing a name does not jump). The visible part is
  `phoneCountryLabel(phoneCountries[target])`. No images, no picker library.
- The store holds the country in `phoneCountries[target]` and starts it on the field's own
  `defaultCountry` (the owner's setting in the booking form), else the country of the site's
  default business location (Bookings' Query Locations, which a visitor can read), else the region
  of the visitor's browser language, else "US". `setPhoneCountry(target, iso2)` changes it.
- `values[target]` is the number as typed. `book()` checks every filled phone first; one that can't
  be a valid number (a US number needs all 10 digits; a field limited to some countries refuses a
  pasted "+" number from another) rejects with "Enter a valid phone number." in `fieldErrors[target]` and nothing
  is sent. Otherwise it sends `"+" + country code + digits` (formatting stripped, one national
  trunk 0 dropped, a number typed with "+" kept as is). If Wix still refuses the phone, the same
  message goes to `fieldErrors[target]` and `error` stays null.
- Render `fieldErrors[target]` under its field; it clears when the visitor edits the number or
  changes the country.

## When booking fails

`book()` (and `bookService`) can fail at any step: the booking, the cart, placing the order, or
starting the hosted checkout. The store maps every failure to Wix Bookings' own sentence and puts it
in `error`, with the server's code in `errorCode`; the raw error goes to the console. Render `error`
as given, as a line under the CTA. Branch on `errorCode` only to change the surface, never to
write your own text.

| `errorCode` | `error` says |
|---|---|
| `SLOT_NOT_AVAILABLE` | the slot is no longer available, choose another session |
| `SESSION_CAPACITY_EXCEEDED`, `SCHEDULE_CAPACITY_EXCEEDED` | not enough spots left, choose another session |
| `EXCEEDED_ALLOWED_MAX_NUMBER_OF_PARTICIPANTS` | you can only book up to N participants at a time |
| `BOOKING_POLICY_VIOLATION` | the service's booking policy refused it |
| `VIOLATIONS_WITH_ERROR_SEVERITY` | the rule's own text from the server |
| `INVALID_CHOICES` | the selected option isn't available |
| `NON_SUFFICIENT_FUNDS` | the plan doesn't have enough credits |
| `PREMIUM_REQUIRED`, `SITE_NOT_ACCEPTING_PAYMENTS` | the service is not yet available for online bookings, contact us |
| `NO_VALID_INTAKE_FORM_SUBMISSION` | the service needs a signed waiver before booking, contact us |
| anything else, `UNKNOWN` | there's a problem booking this right now, refresh and try again |

`bookingFailure.formViolations` / `.fieldViolations` carry what the server said about form fields,
when it said anything. A refused phone number is already moved under its field (`fieldErrors`,
"The phone field").

## Point the user to their dashboard

Hand the owner these links — `{siteId}` is `siteId` in `wix.config.json` (the deploy JSON prints it as
`dashboardUrl`); a service id fills the placeholder from the seed result.

| page | `https://manage.wix.com/dashboard/{siteId}/` + |
|---|---|
| Services | `bookings/services` |
| Edit a service | `bookings/services/form/{serviceId}` |
| Calendar | `bookings/calendar` |
| Bookings list | `bookings/bookings/bookings-list` |
| Staff | `bookings/staff` |
| Availability | `bookings/availability` |
| Booking form | `bookings/settings/booking-form-page` |
| Policies | `bookings/settings/policies` |
| Upgrade the plan | full URL: `https://premium.wix.com/wix/api/premiumStart?siteGuid={siteId}` |
| Connect a payment method (services paid online) | `wix-cashier/payments` |

A site on a free plan can't take bookings online yet: `book()` fails with `PREMIUM_REQUIRED` or
`SITE_NOT_ACCEPTING_PAYMENTS`, and the visitor reads that the service is not yet available for
online bookings. This is the site's plan, not a code failure. In the close, tell the owner, in
these words: "Your clients can't book this service yet. Upgrade your plan to start accepting
bookings." with the upgrade link above. Then, for services paid online, connecting a payment method
is the next step (the payments link).

## Seeding

Per `seed/SEED.md` — plain-data `plan.json` into `seed-bookings.mjs` from the project root.
Seed services that exercise the UI (an APPOINTMENT with duration+price, a free one, a CLASS with
recurring `weekly` sessions, a COURSE when it fits the business; a price by option, an add-on, a
service paid in person, a monthly course, a quote, a deposit,
a manual-approval service, a waitlist, a second staff member or location where the brief allows; an
image per service). Where the brief has them: a group appointment (`groupSize`), a price by group size,
month or date range, a pricing plan (and `"payment": "plan"` for members-only services), a service
`discount`, staff `gender`, two or three classes for a timetable. The frontend offers multi-service
appointments and the staff-gender choice without the owner's dashboard settings (no public call sets
them; turning them on is optional advice for the owner, see `seed/SEED.md`). A member with a plan, to test plan
payment, comes from the seed's test-only `--test-member-plan`, on a test site only.
