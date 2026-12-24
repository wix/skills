# Bookings on a static site

The pages are HTML files at the root of the site. They import the bookings layer from `/js/wix/`:
the service and availability calls, and the stores that hold the state and the rules of booking.
Nothing on the screen ships; every element is yours, in the design of the site. This file shows
how to drive the layer. The skeletons show the calls and the fields and leave the markup to you.

Read [Bookings flow](FLOW.md) first: what each step of booking must let the visitor do, the rules the
stores apply, and the outcome checks. It leaves the pages, their order and their look to you.

## The layer

`/js/wix/services.js`: `fetchServices({ limit, offset, categoryId, locationId })`,
`fetchServiceBySlug(slug)` (throws when the slug resolves to nothing: `isNotFound(e)` from
`/js/wix/services-core.js` tells that apart from a failed read), `fetchServicesByIds(ids)`,
`fetchBookingCategories()`, `fetchLocations()`. `/js/wix/booking.js`: `fetchSlots`, `fetchNextAvailableSlots`,
`fetchBookingsSettings`, `fetchStaffGenders`, `fetchGenderSelection` (the owner's setting, information only), `fetchSessions`, `fetchOfferedDays`, `fetchCourseAvailability`,
`fetchAddOnGroups`, `fetchPriceOption`, `fetchServicePricing` (the price option and the `PriceRule`), `previewParticipantsPrice`,
`fetchCurrentCart`, `fetchCartBookings`, `fetchCartTotals`, `fetchBookingForm`, `bookService`,
`addBookingToCart`, `checkoutCurrentCart`, and the member's side: `fetchMember`, `fetchOwnedPlans`,
`fetchPlansToBuy`, `startPlanCheckout`, `fetchExistingBooking`, `fetchRescheduledBooking`,
`rescheduleBooking`; `/js/wix/multi-service.js`: `fetchMultiServiceSlots`,
`bookMultiService`. The pages reach these through the stores. Prices, durations and time labels come formatted and images come as https URLs; render
them as they are.

Four stores: `createServicesStore(options)` in `/js/wix/services-store.js` for the listing,
`createBookingFlowStore(service)` in `/js/wix/booking-flow-store.js` for one service's booking
surface, built from the `ServiceDetail` that `fetchServiceBySlug` returns,
`createTimetableStore(options)` in `/js/wix/timetable-store.js` for a class timetable (optional), and
`createMultiServiceStore(options)` in `/js/wix/multi-service-store.js` for several appointments
booked back to back (optional, see "Several services in one booking"). The flow store owns the
rules: which slots are bookable, the seats left, the price choice of a service priced by an
option, how the visitor pays, the deposit, the add-ons' total, what the button says and whether it
is enabled, what the booking sends. A page reads the state and calls the
actions; it computes nothing of its own.

Every `.js` opens with its declarations: the state fields and the actions, with a comment on
each. Read the declarations of the store you are about to use.

## The pattern

One shape for every store: create it, subscribe a render function, render once, start. A store
calls the listener on every change and not on subscribe, so the first render is yours; `stop()`
ends its work when the surface goes away. Controls
call the store's actions; delegate from the surface's root and read what to do from the element,
so a re-render of the markup keeps the listeners.

```js
import { fetchServiceBySlug } from "/js/wix/services.js";
import { createBookingFlowStore } from "/js/wix/booking-flow-store.js";

var service = await fetchServiceBySlug(new URLSearchParams(location.search).get("slug"));
var store = createBookingFlowStore(service);
function render(s) {
  // read s, write your markup into the page
}
store.subscribe(render);
render(store.getState());
store.start();
```

The visitor token persists in `localStorage` on its own; never mint one in a page.

## The listing

`services.html` on `createServicesStore()`. The state: `services` (null on the first load, then
the page), `categories`, `locations`, `hasOtherLocations`, `activeCategoryId`,
`activeLocationId`, `hasMore`, `loadingMore`, `error`. The actions: `setActiveCategoryId(id)`,
`setActiveLocationId(id)`, `loadMore()`. The store reads `?category=` and `?location=` on start
and writes them back on change, so a filter is a link, `services.html?category=…`.

A card shows the summary: `imageUrl`, `name`, `tagLine`, the type (`type` is "APPOINTMENT",
"CLASS" or "COURSE"; "Online" when `conferencing`), `durationLabel`, the price line and a link to
`service.html?slug=…`; while `activeLocationId` is set and isn't `OTHER_LOCATIONS_ID`, the link
carries the location, `service.html?slug=…&location=<id>`, so the booking starts there. The price line is `price`, with "From " before it when `priceFrom` and
" / month" after it when `pricePer` is "month", `basePrice` struck beside it when the price is
discounted, `discountName` under it when present, and nothing when `price` is "". Classes and courses show `offeredDays` once loaded. Category
chips only when `categories` has more than one; a location filter only when `locations` has more
than one option, plus an "Other locations" entry with `OTHER_LOCATIONS_ID` (exported beside the
store) when `hasOtherLocations`. A load-more control while `hasMore`; `services` null is a loading
state, `[]` an honest empty state, `error` its own. "Up to {groupSize} people" when `groupSize`
is set.

Each card can show its next bookable time: `createServicesStore({ nextAvailable: true })` fills
`nextAvailable` by service id with a slot (or null when there is none; no key while it loads or
for a service that doesn't show one). Render it as a link of its own,
`withSlotParams("service.html?slug=" + slug, slot)` from `/js/wix/booking-core.js`, which opens the
service page with that time picked. Under a business-location filter the time is that location's
(a new filter asks again). It is one request per service, so only when the brief wants it.

Search engines read the listing as an ItemList: once the first page is in, write a
`<script type="application/ld+json">` into the head with
`jsonLdText(servicesJsonLd(s.services, function (slug) { return location.origin + "/service.html?slug=" + encodeURIComponent(slug); }))`
from `/js/wix/services-core.js` (replace it when the page changes).

```js
import { createServicesStore, OTHER_LOCATIONS_ID } from "/js/wix/services-store.js";

var shop = createServicesStore();
moreEl.addEventListener("click", function () { shop.loadMore(); });
shop.subscribe(function (s) {
  moreEl.hidden = !s.hasMore;
  // category links from s.categories, the grid from s.services, states for null, [] and s.error
});
shop.start();
```

## The service page

`service.html?slug=…` loads the service with `fetchServiceBySlug` and shows `name`, `tagLine`,
`description` (stored HTML, render as HTML), `imageUrl` as a bounded band on a phone, the gallery
`images` (each `{ url, alt }`, the owner's order) when there is more than one, "Up to {groupSize}
people" when set, the staff
with their photos when `imageUrl` is set, the locations, `durationLabel`, the price line as on
the card (" / month" included), then the booking surface. The name, the price and the first
bookable day's times stay in the first screen at 390px wide. A slug that resolves to nothing shows only the not-found state.
Set `document.title` and the meta description from the service once it loads.

## The booking surface

On `createBookingFlowStore(service)`. From the state, and the action each control calls:

- `days` is null while loading, then the week's days, each with `dayKey`, `dayLabel` and
  `slots`; `[]` for a course. Show one day at a time: a strip of days, the active day's slots
  under it, `prevWeek()` and `nextWeek()` at the strip's ends. A week of a busy calendar is over a
  hundred chips; never list every day's times at once. `activeDayKey` is the day on screen (from
  `?date=`, then the visitor's): show it when `days` holds it, else the first day; switching day
  calls `pickDay(dayKey)`, which drops a slot chosen on another day.
- A slot carries `label`, `bookable`, `remainingCapacity` and `waitlistCapacity`. A slot with
  `bookable` false is disabled; a small `remainingCapacity` is worth a line; a full slot with
  `waitlistCapacity` can say so. `setSelectedSlot(slot)` with the slot object; `selectedSlot` is
  the chosen one.
- `nextAvailable` is null while looking, then the next bookable slots when the week has none:
  offer `jumpTo(slot.dayKey)`.
- `timeZoneLabel` names the zone the times are shown in (`timeZone`, its IANA name); when `customerCanChangeTimeZone`,
  offer `setDisplayTimeZone("CUSTOMER")` or `"BUSINESS"`, the current one in `displayTimeZone`.
- `service.staff` with more than one member renders a staff choice calling `setStaffId(id)`, or
  `setStaffId(undefined)` for anyone; `staffId` is the pick. Beside "anyone", one choice per
  `genderOptions` entry ("ANY_FEMALE": "Any female staff", "ANY_MALE": "Any male staff") calling
  `setRequestedGender(gender)`, `requestedGender` the pick. The list holds each gender at least one
  of the service's staff has (read with Query Staff Members, when the business makes genders
  public), whatever the owner's time-slots setting says; naming a staff member clears the gender. If
  Wix refuses the gender (on the times, or only on the booking), the choice stays: the times narrow to the ones a staff member of that
  gender can take, and the booking names that staff member (never a gender beside a named one).
- The page's URL carries the picks: the store opens on `?date=` (that day), `?time=` (that time
  picked once the week loads), `?resource=`, `?location=` and `?participants=` (that count, within
  the slot's seats), and writes them back as the visitor picks, so a shared link (and the return from
  a plan's own checkout) reopens the same choice. `createBookingFlowStore(service, { syncUrl: false })`
  leaves the URL alone.
- `sessions` (a class, a running course) start on the link's `?date=` when it has one, like the day
  picker, else today; `loadMoreSessions()` continues from there.
- `locations`: the business locations the service is offered at. With more than one, a location
  choice calling `setLocationId(id)`, or `setLocationId(undefined)` for any; `locationId` is the
  pick (it starts from `?location=`), and the times and a class's `sessions` follow it. While none is picked, a slot names
  its `location.name`.
- `participants`, `minParticipants` and `maxParticipants`: a stepper (or a list from
  `minParticipants` to `maxParticipants`) calling `setParticipants(n)` when the maximum is above
  one. The maximum already counts the seats left on the selected time, less the seats the visitor's
  cart holds in the same session; a group appointment (`service.groupAppointment`) gets the control
  too, from its smallest group. When the time has fewer seats than `minParticipants`, say so and
  let the visitor pick another time (`canBook` stays false).
- `service.deposit`: when `fullUpfrontAllowed` and `paymentOption` is "ONLINE", a choice between
  the deposit and the full amount, `setPayDeposit(true|false)`, with `payDeposit` as the current
  pick and `deposit.amount` as the figure.
- `priceOption`: null, or the option a service with a "From" price is priced by (`rateType`
  "VARIED"): `name` ("Hair length", or a "DURATION" option's name; "" for "STAFF_MEMBER" or unnamed) and `choices`,
  each with `id`, `label` and `price`. One control per choice calling `setPriceChoice(choice.id)`;
  `priceChoiceId` is the pick. The service cannot be booked without one: `canBook` stays false,
  also when the option could not be read (`error` says so).
  A "STAFF_MEMBER" option is the staff choice with a price on each member, so render it in place
  of the staff choice. A "DURATION" choice reloads `days` with times of that length.
- `priceRule`: null, or how a "From" service is priced when there is nothing to pick: by the
  slot's location ("LOCATION": show each choice's `price` on the location choice), by when it
  starts ("DATE_TIME": list `label` and `price` once), or by group size ("NUMBER_OF_PARTICIPANTS":
  each choice's `label`, "Small group" or "1–3 people", and `price` may be listed once). The
  booking sends no choice for the first two; for a group-size price it sends the range Wix chose.
- `price` and `priceFrom`: the price beside the button, the chosen choice's once there is one,
  the price `priceRule` gives the selected slot (or the chosen location; a "DATE_TIME" price only
  while `displayTimeZone` is "BUSINESS", the zone Wix prices in), for a group-size price the total
  Wix previews for `participants` once a time is picked (`pricePending` while it is asked; a
  refused preview leaves the "From" price), else the service's,
  with `priceFrom` true while it is a minimum. `priceCovers` says what the price pays for:
  "person" (each participant; say "per person" when `participants > 1`) or "booking" (the whole
  group: a group appointment's one price for the session, or a previewed total). Put "From" in
  front whenever `priceFrom`, also beside "for the whole group". A group-size price before Wix
  previews the count and time (no time picked, the preview pending or refused) is the service's
  lowest price with `priceFrom` true and `priceCovers` "person": "From $25 per person", never "$25
  for the whole group". `service.pricePer` is "month"
  for a course paid monthly, and `service.subscription.payments` is the number of payments.
- `service.paymentOptions`: with both "ONLINE" and "OFFLINE", a choice between paying online and
  paying in person calling `setPaymentOption(option)`; `paymentOption` is the pick. With one entry
  there is nothing to choose.
- `addOnGroups`: one group per entry with its `prompt` or `name` and its `addOns` (`name`,
  `price`, `durationMinutes`); `toggleAddOn(id)`, `setAddOnQuantity(id, n)` up to `maxQuantity`,
  `canSelectMore(groupId)` before offering another in a group; `addOns` holds the selection by id,
  `addOnsTotal` the formatted sum. `book()` sends the selection and the cart prices it. An add-on
  with `durationMinutes` lengthens the session (`addOnsMinutes`, the minutes added): `days` reloads
  and the chosen slot is dropped.
- `planRows` (a service that `hasPricingPlans`, once a time is picked): payment rows beside the
  service's own. `kind` "owned": "Pay with {label}" for a plan the member owns, `detail` ("7/10
  sessions left - Exp. Jan 4, 2027") and `cost` (the credits it takes); `kind` "buy": a plan to buy,
  `detail` (what it includes) and `cost` (its price). A `disabled` row shows its `disabledReason`
  and can't be picked. A row's `plan` (owned: `name`, `creditsLeft`, null when unlimited,
  `expiresAt`) or `planToBuy` (`name`, `description`, `price`) holds the raw figures behind
  `detail`. `setPlanChoice(id)` picks one, `setPlanChoice(null)` or
  `setPaymentOption(option)` goes back to the service's own payment; `planChoice` is the pick (the
  first usable owned plan until the visitor picks). The button reads "Buy plan & book" when
  `planCta` is "buyPlanAndBook" and "Buy plan" when it is "buyPlan" (`book()` opens the plan's own
  checkout, books nothing, and the visitor comes back to this page with the day, time, staff,
  location and `?participants=` in its URL). For a visitor who isn't signed in that route is
  `planCta` "logInToBuyPlan": the button reads "Log in to buy plan" and goes to
  `login.html?returnTo=` + `planLoginReturnTo` (this page with the picks and `?plan=`, so the same
  plan is picked again after the login), because Wix's checkout
  signs the buyer in on its own pages only. `summary.plan`
  names the plan paying. On the picked row (primary background) keep `detail` in the
  primary-foreground colour, never the muted grey. `service.planOnly`: sold only through plans, it books only through a plan
  row; while `planRows` is empty, say it is booked with a pricing plan. Plans to buy appear only once
  the member and their own plans are known, so a member is never offered a plan they own.
- The member: with the members layer installed (`deploy.mjs members bookings --stack static`), its
  login puts member tokens in `/js/wix/client.js`, so `fetchMember` and the plan reads run as the
  member; with a visitor's tokens `fetchMember` answers null without asking Wix (no 403 in the console). `member` (`{ memberId, contactId }` or null) and `memberChecked` say who it is; call
  `store.refreshMember()` after a login or logout (`subscribeMember` of `/js/wix/member-store.js`).
- `alreadyBooked` (a class session or course the visitor already holds): when `confirm` (a member),
  a step with `title` ("Book this again?"), `message`, "Book Anyways" calling
  `dismissAlreadyBooked()` and "Go Back" calling `goBackFromAlreadyBooked()` — the button stays
  disabled until one is clicked; otherwise show `message` near the button. For a member, `canBook`
  also stays false while the check for the picked session is in flight.
- `reschedule` (the page opened with `?bookingId=`, a member's booking, or
  `createBookingFlowStore(service, { rescheduleBookingId })`): show the slot picker and
  one "Reschedule" button calling `confirmReschedule()`, gated on `canReschedule`
  (`rescheduling` in flight); no form, payment or cart. Show `reschedule.message` when it is set:
  the reason it can't go on (`status` "loginRequired" with a link to the login page and back,
  "notFound", "accessDenied", "wrongService", "notReschedulable") or "Your booking has been
  rescheduled" once `done`. `reschedule.booking` is the booking being moved (`kind`, `startDate`,
  `participants`, `durationMinutes`, `validUntil`: a booking paid with a plan can't move to a time
  after the plan ends, and such a time can't be picked). An appointment keeps its booked length: on
  a service priced by duration the booked duration's choice is picked and can't be changed.
- A course: `service.type` is "COURSE", `days` stays `[]`; show `service.course` (the span and
  `ended`; `courseEnded` is the same by the visitor's clock), `offeredDays`, `course.spotsLeft` and `course.full`, the `sessions` with
  `loadMoreSessions()` while `hasMoreSessions`, the form and one button.
- `formFields`: the booking form as given, `[]` until it loads after `start()`, so build the form
  from it in every render. Each has `target`, `label`, `type` ("STRING",
  "EMAIL", "PHONE", "NUMBER", "URL", "BOOLEAN", "ARRAY", "DATE", "ADDRESS"), `options` (each
  `{ label, value }`) for a choice field, `required`. One control per text field calling
  `setValue(field.target, value)`; `values` holds them by target. A "STRING" field with `options`
  is a `<select>` (`control` "dropdown") or radio buttons (`control` "radio") setting the option's
  `value`; "BOOLEAN" is one checkbox setting "true" or ""; "DATE" a date input ("YYYY-MM-DD");
  "ARRAY" a checkbox per option calling `toggleListValue(field.target, option.value)`, with
  `lists[field.target]` holding the picks.
  An "ADDRESS" field (only for a service at the customer's location, which can't be booked
  without it) has `addressParts`, `country` first, each `{ sub, label, required, choices? }`:
  one control per part calling `setAddressPart(field.target, part.sub, value)`, a `<select>` when
  the part has `choices`; `addresses[field.target]` holds the parts. Setting `country` changes
  which parts the field has, so render again from the new state.
  A "PHONE" field is the country-code picker and the number: `phoneCountries[field.target]` is the
  country, `setPhoneCountry(field.target, iso2)` changes it, `fieldErrors[field.target]` is the
  message under it. See "The phone field".
- `ctaState` is "book", "requestToBook", "viewCourse", "bookingNotOpenYet" or
  "notBookableOnline"; the button's words follow it, and a request is not a confirmed seat.
  "bookingNotOpenYet": a course whose booking opens at `service.bookingOpensAt`; say when, with no
  form. "notBookableOnline": the owner turned online booking off; show the service and how to book
  instead, with no slot picker, form or button.
- `service.policyText`: the owner's policy, shown near the button when it isn't "".
  `service.waiver` (`{ formId, required }` or null): a waiver signed on Wix's own form, not on
  the page; say it is needed. Without a signed one, `book()` fails with `errorCode`
  "NO_VALID_INTAKE_FORM_SUBMISSION" and `error` says so. `canBook` gates the button, `booking` is the in-flight state,
  `error` is the message for the visitor when `book()` rejects, already Wix's sentence for the
  server's answer; `errorCode` is that answer's code. See "When booking fails".
- `book()` opens the Wix checkout in an iframe over the page for a service paid online, or
  navigates to the Wix-hosted checkout where it cannot embed; after the payment the visitor lands
  on `/thank-you.html?orderId=…`. For a free service or one paid in person it sets `confirmed`,
  the only success signal. A visitor returning from checkout is not one. Render the confirmed
  state from `confirmed` alone.
- `addToCart()` books the same selection into the visitor's current cart instead of checking out:
  offer it beside the button, gated on `canAddToCart` (`addingToCart` in flight). Once it resolves,
  `addedToCart` is set: let the visitor choose between `checkoutCart()` (the Wix checkout for the
  whole cart, opened the way `book()` opens it) and keeping on browsing (a link to the services). Picking
  another time clears it. A cart holds one business location's bookings: a booking at another one
  is refused before anything is made, with `errorCode` "CART_IS_ALREADY_ASSOCIATED_WITH_DIFFERENT_LOCATION"
  and `error` saying what to do. `cart` is `{ count, bookings, totals, loaded }` (`totals`: Wix's
  calculation of the cart once it holds bookings). `cartNotice` ("We'll use the info you provided for
  existing bookings in your cart.") goes near the form when it isn't "".
- `cartConflict`: the selection clashes with the cart (the same named staff member at an overlapping
  time, or a class session the cart's seats already fill). Show the sentence as it is; both buttons
  stay disabled while it is set.
- `promoCodeOffered` (a priced service paid in person, no plan row picked, no bookings in the cart,
  no cancellation-fee or save-card policy): show an "I have a promo code" checkbox (`wantsPromoCode`,
  `setWantsPromoCode(bool)`); ticked, say "You'll be able to add your promo code on the checkout
  page." and `book()` goes through the Wix checkout page, where the code is entered.
- `summary` is the booking summary to show beside the form (below it when the form's column is too
  narrow for both: decide by the column's width, not the viewport's): `serviceName`, `dateTime`, `location`,
  `staff`, `duration`, `price` (with `priceFrom`, `priceCovers`, `participants`), `basePrice` struck
  through, `discountName` (`discountAtCheckout`: the final price is calculated at checkout),
  `addOns` (`[{ label, price }]`), `subtotal`, `payNow`, `payLater` ("" when unknown; tax is added at
  checkout when `taxAtCheckout`), and `cartTotals` (`{ subtotal, discount, discountNames, tax, total,
  payNow, payLater }`, null until the cart holds bookings).

A sketch of the binding, fields in, markup yours:

```js
root.addEventListener("click", function (e) {
  var b = e.target.closest("button");
  if (!b) return;
  var d = b.dataset;
  if (d.day) store.pickDay(d.day);
  else if (d.week === "next") store.nextWeek();
  else if (d.week === "prev") store.prevWeek();
  else if (d.slot) store.setSelectedSlot(slotByKey(store.getState(), d.slot));
  else if (d.staff !== undefined) store.setStaffId(d.staff || undefined);
  else if (d.gender !== undefined) store.setRequestedGender(d.gender || null);
  else if (d.choice) store.setPriceChoice(d.choice);
  else if (d.pay) store.setPaymentOption(d.pay);
  else if (d.plan !== undefined) store.setPlanChoice(d.plan || null);
  else if (d.already === "book") store.dismissAlreadyBooked();
  else if (d.already === "back") store.goBackFromAlreadyBooked();
  else if (d.addon) store.toggleAddOn(d.addon);
});
root.addEventListener("input", function (e) {
  var t = e.target, d = t.dataset;
  if (d.address) store.setAddressPart(d.address, d.part, t.value);
  else if (d.location !== undefined) store.setLocationId(t.value || undefined); // a <select>, "" for any location
  else if (d.list) store.toggleListValue(d.list, t.value);                      // an ARRAY field's option checkbox
  else if (d.field && t.type === "checkbox") store.setValue(d.field, t.checked ? "true" : ""); // a BOOLEAN
  else if (d.field) store.setValue(d.field, t.value);
});
form.addEventListener("submit", function (e) {
  e.preventDefault();
  var s = store.getState();
  // A plan sold through its own checkout: a visitor logs in first and comes back to this page, picks kept.
  if (s.planCta === "logInToBuyPlan") { location.href = "/login.html?returnTo=" + encodeURIComponent(s.planLoginReturnTo); return; }
  store.book().catch(function () {});
});
addToCartEl.addEventListener("click", function () { store.addToCart().catch(function () {}); });
checkoutEl.addEventListener("click", function () { store.checkoutCart().catch(function () {}); });

function render(s) {
  var day = (s.days || []).find(function (x) { return x.dayKey === s.activeDayKey; }) || (s.days || [])[0];
  var html = "";
  (day ? day.slots : []).forEach(function (sl) {
    html += '<button type="button" data-slot="' + sl.key + '"' + (sl.bookable ? "" : " disabled")
      + ' aria-pressed="' + (s.selectedSlot && s.selectedSlot.key === sl.key) + '">' + esc(sl.label) + "</button>";
  });
  slotsEl.innerHTML = html;
  // Not bookable online, or not open yet: say so instead of the picker, form and button.
  var closed = s.ctaState === "notBookableOnline" || s.ctaState === "bookingNotOpenYet";
  slotsEl.hidden = form.hidden = ctaEl.hidden = closed;
  ctaEl.disabled = s.planCta === "logInToBuyPlan" ? false : !s.canBook || s.booking;
  ctaEl.textContent = s.booking ? "Booking…" : s.planCta === "buyPlanAndBook" ? "Buy plan & book" : s.planCta === "buyPlan" ? "Buy plan"
    : s.planCta === "logInToBuyPlan" ? "Log in to buy plan"
    : (s.ctaState === "requestToBook" ? "Request to book" : s.ctaState === "viewCourse" ? "Not available" : "Book")
    + (s.price && !s.planChoice ? " · " + (s.priceFrom ? "from " : "") + s.price + (service.pricePer ? " / " + service.pricePer : "") : "");
  addToCartEl.hidden = closed || !!s.addedToCart;
  addToCartEl.disabled = !s.canAddToCart;
  addedEl.hidden = !s.addedToCart;                        // "Added to your cart" + checkoutEl + a "Continue browsing" link
  errorEl.textContent = s.cartConflict || s.error || "";
  doneEl.hidden = !s.confirmed;
}
```

`slotByKey` finds the slot object in `s.days` by its `key`; `esc` escapes `&`, `<`, `>` and `"`
in anything that came from the site.

## The timetable

An optional `timetable.html` on `createTimetableStore({ view, serviceHref })` lists every class
session of a week (`view` "week", the default) or a day ("day"). `serviceHref` turns a slug into the
service page, `function (slug) { return "/service.html?slug=" + encodeURIComponent(slug); }`; each
session's `href` adds its date, time and location, so the service page opens with it picked. The
state: `days` (null while loading, then every day of the window with its `sessions`, [] on a free
day), `view`, `windowStart`, `locations` and `locationId`, `staff` and `staffId`,
`timeZone`, `timeZoneLabel`, `error`. The actions: `next()`, `prev()` (never before today), `jumpTo(dayKey)`,
`setView("day" | "week")`, `setLocationId(id | null)`, `setStaffId(id | null)`. A session carries
`serviceName`, `label` and `endLabel`, `staff`, `location`, `bookable` ("Full" when false, "Full,
waitlist" with `waitlistCapacity`), `remainingCapacity` and `href`. Show a location filter only with
two or more `locations`, a staff filter only with two or more `staff`.

```js
import { createTimetableStore } from "/js/wix/timetable-store.js";

var timetable = createTimetableStore({ serviceHref: function (slug) { return "/service.html?slug=" + encodeURIComponent(slug); } });
timetable.subscribe(render);
render(timetable.getState());
timetable.start();
```

## Several services in one booking

When the brief wants it (back-to-back treatments, several services in one visit), a page lets the
visitor book up to five appointment services back to back at one location, in one go.
`createMultiServiceStore({ maxServices? })` works as soon as the page mounts it: mounting it is the
owner's wish. The owner's Bookings setting (multi-service appointments) is no gate — no public call
switches it on, and the visitor's calls answer without it; `start()` reads it into `ownerSettingOn`
(true, false, null while loading) as information. The state: `ownerSettingOn`, `services` (in booking order), `maxServices`,
`locations` (the business locations they all share; `[]` when they are held without one: a site
without business locations, or all at the customer's place) and `locationId` (the first by default),
`staffIds` (by index, null = anyone), `days` (null while loading, `[]` until two services are
picked; each `{ dayKey, dayLabel, slots }`, a slot `{ key, label, bookable, startLocal, endLocal,
location, parts: [{ serviceId, startLocal, endLocal, staff }] }`), `windowStart`, `selectedSlot`,
`timeZone`, `timeZoneLabel`, `payments` (by index), the booking form like the flow store's (`formFields`,
`values`, `lists`, `addresses`, `phoneCountries`, `fieldErrors`; the first service's form: when
that service changes, `canBook` waits for its form and answers to fields it lacks are dropped), `canBook`, `booking`,
`confirmed`, `error`, `errorCode`. The actions: `refusalFor(service)` (why a service can't join:
not an appointment, a group appointment, one that needs the business's approval, a price set by a
choice, the limit, no shared location;
null when it can — disable its "Add" button with that text), `addService(service)`,
`removeService(index)`, `setLocationId(id)`, `setStaffId(index, id | null)`, `nextWeek()`,
`prevWeek()`, `setSelectedSlot(slot)`, `setPaymentOption(index, "ONLINE" | "OFFLINE")` (only for a
service whose `paymentOptions` has both), `setValue`, `toggleListValue`, `setAddressPart`,
`setPhoneCountry`, and `book()`: every booking at once, all or none, then one checkout (or the
order placed when nothing is due online). Add-ons are not offered here; a service with add-ons books without them.
The candidates are `ServiceDetail`s: `fetchServiceBySlug` per service (a listing's `ServiceSummary` lacks the form and the payment options).

## The phone field

Wix refuses a booking whose phone has no country code, so a "PHONE" field is never a bare
`<input type="tel">`. It is one box holding the country's flag and code, then the number. The flag
and code are text under a transparent native `<select>` that covers them: a click opens the
browser's own list, typing a country's name jumps to it, a phone shows its own picker. The helpers
are in `/js/wix/phone-core.js`; the country list is `/js/wix/phone-countries.js`. Build the
options once, from `phoneCountryOptions(field.allowedCountries)`, `label` as the text ("Israel
+972", the name first so typing jumps). Both `data-` attributes carry the field's `target` ("phone" here).

```html
<div class="phone">
  <label for="phone-number">Phone</label>
  <div class="phone-box">
    <span class="phone-country">
      <span class="phone-flag" aria-hidden="true"></span><span aria-hidden="true">▾</span>
      <select class="phone-select" aria-label="Country code" data-phone-country="phone"></select>
    </span>
    <input id="phone-number" type="tel" autocomplete="tel-national" data-field="phone">
  </div>
  <p class="phone-error" role="alert"></p>
</div>
```

```js
import { phoneCountryLabel, phoneCountryOptions } from "/js/wix/phone-core.js";

const phoneFlagEl = document.querySelector(".phone-flag");
const phoneErrorEl = document.querySelector(".phone-error");

// once, when the form fields arrive (field: the PHONE entry of s.formFields)
const select = document.querySelector('[data-phone-country="' + field.target + '"]');
select.innerHTML = phoneCountryOptions(field.allowedCountries)
  .map(function (c) { return '<option value="' + c.iso2 + '">' + esc(c.label) + "</option>"; }).join("");
select.addEventListener("change", function () { store.setPhoneCountry(field.target, select.value); });

// in render(s)
select.value = s.phoneCountries[field.target] || "";
phoneFlagEl.textContent = phoneCountryLabel(s.phoneCountries[field.target]); // "🇮🇱 +972"
phoneErrorEl.textContent = s.fieldErrors[field.target] || "";
```

The stylesheet puts `.phone-country` at `position: relative` and the select over it at
`position: absolute; inset: 0; opacity: 0; cursor: pointer`, with the box styled like the other
inputs. The store starts the country on the field's own `defaultCountry` (the owner's setting),
else the country of the site's default business location (set when it arrives, unless the visitor
already typed a number or picked a country; the form doesn't wait for it), else the region of the
browser's language, else "US". `values[target]` is the number as typed;
`book()` checks it first ("Enter a valid phone number." in `fieldErrors[target]`, nothing sent)
and sends "+" with the country code and the digits. If Wix still refuses the phone, the same
message goes to `fieldErrors[target]` and `error` stays empty.

## When booking fails

`book()` can fail at the booking, the cart, the order or the start of the checkout. The store turns
every failure into Wix Bookings' sentence for it, in `error`, and the server's code in
`errorCode`; the raw error goes to the console. Show `error` as a line under the button, as it is.
`errorCode` is for changing the surface, never for text of your own:

- `SLOT_NOT_AVAILABLE`: the time was taken; the visitor picks another.
- `SESSION_CAPACITY_EXCEEDED`, `SCHEDULE_CAPACITY_EXCEEDED`, `EXCEEDED_ALLOWED_MAX_NUMBER_OF_PARTICIPANTS`:
  too many seats.
- `BOOKING_POLICY_VIOLATION`, `VIOLATIONS_WITH_ERROR_SEVERITY`, `INVALID_CHOICES`, `NON_SUFFICIENT_FUNDS`.
- `PREMIUM_REQUIRED`, `SITE_NOT_ACCEPTING_PAYMENTS`: the site can't take bookings online yet
  (the owner's plan, see "The owner's links").
- `NO_VALID_INTAKE_FORM_SUBMISSION`: the service needs a signed waiver first (`service.waiver`).
- `UNKNOWN` or any other code: a general "try again" sentence.

A page that calls `bookService` itself gets the same: it rejects with `message` as the visitor's
sentence and `code` beside it (`/js/wix/booking-errors-core.js`).
`bookingFailure.formViolations` and `.fieldViolations` carry what the server said about form fields,
when it said anything; a refused phone is already in `fieldErrors` (see "The phone field").

## Pages and routes

Wix static hosting serves files. Make every page a file in the root and link to the file:
`/services.html`, `/service.html?slug=…`. A link to a folder gives the visitor a 404 page. Every
page declares its charset in the head; the host sends none. Write the pages' scripts as files of
their own and keep each file small; a page's code travels as text in the upload call.

## The page manifest

On Wix static hosting, `_wix/pages.json`, uploaded with the pages, lists the public pages. The
service entry carries the Bookings mapping: Wix's sitemap lists each service at this page. Copy it
as it is:

```json
[
  { "path": "/", "static": true },
  { "path": "/services.html", "static": true },
  { "path": "/service.html?slug=[slug]", "static": false, "appDefId": "13d21c63-b5ec-5912-8397-c3a5ddb27a97", "pageIdentifier": "wix.bookings.sub_pages.service_page", "identifiers": { "slug": "BOOKINGS.SERVICE.SLUG" } }
]
```

`static` is true for a fixed address and false for one with a parameter, written in brackets. A site
has one such file, and Wix adds no entries to a site that has it: every public page has an entry,
and an item page of another Wix Business Solution has the entry its own `static.md` gives. Leave out
a page a visitor reaches only inside a booking. Keep the file in step with the pages.

## Rules

- Booking goes through the flow store and `bookService`. They own the sequence, the payment
  option, the price choice, the add-ons, the staff choice, the seat count, the deposit flag and
  the form submission shape.
- Choices, add-ons and their prices come from the store. A page that writes its own list of
  options charges the service's default price, and the owner's later changes never reach it.
- The button and the confirmed copy follow `ctaState`; a request is not a confirmed seat.
- Money strings are final: `price`, `basePrice`, `deposit.amount`, a choice's `price`,
  `addOnsTotal` as given; "" means unknown, so omit it. The total is the cart's, shown at
  checkout; do not add the strings up.
- The form is `formFields` as given, values keyed by `target`; `required` gates `canBook`. A
  "PHONE" field has the country-code picker, and `fieldErrors` shows under its field.
- Gate the button on `canBook` and show `error` as it is; `book()` can reject, and that message is
  for the visitor. Never print the rejected error, its JSON or its code.
- Render the confirmed state only from `confirmed`.
- Live data or an honest empty state; nothing invented: no reviews, no availability pressure, no
  guarantees, no Wix ids or technical words in visible text.
- Browsing and booking need no login; the visitor session is already there.
- Render form inputs once; a render touches their values, the button and the error, not the inputs.
- Every control on the page has a rule in the stylesheet; one primary action per surface, the
  rest compact or text actions.
- On Wix static hosting, the site has `_wix/pages.json` with the service entry.

## The owner's links

`https://manage.wix.com/dashboard/{siteId}/` followed by `bookings/services` (services),
`bookings/services/form/{serviceId}` (edit one), `bookings/calendar`,
`bookings/bookings/bookings-list`, `bookings/staff`, `bookings/availability`,
`bookings/settings/booking-form-page` (the form), `bookings/settings/policies`,
`wix-cashier/payments` (connect a payment method). The plan upgrade is
`https://premium.wix.com/wix/api/premiumStart?siteGuid={siteId}`.

A site on a free plan can't take bookings online yet: `book()` fails with `PREMIUM_REQUIRED` or
`SITE_NOT_ACCEPTING_PAYMENTS`. This is the plan, not a code failure. In the close, tell the owner,
in these words: "Your clients can't book this service yet. Upgrade your plan to start accepting
bookings." with the upgrade link. For services paid online, connecting a payment method is the next
step (the payments link).

## Seeding

Per `seed/SEED.md` and `seed/seed-bookings.mjs`: a plain-data plan, run in the script's order with
its waits (a fresh install provisions the owner's staff resource asynchronously, and the script
polls for it). Seed three or four services that exercise the surface: an appointment with a
duration and a price, a free one, a class with weekly sessions, a course when it fits the
business, a price by option, an add-on, a service paid in person, a deposit or a manual-approval
service where the brief allows, and an image per service. The brief's group appointments, prices by
group size, month or date range, plans (members-only: `"payment": "plan"`), service discounts, staff
genders and timetable classes have plan keys too (`SEED.md`); multi-service appointments and the
staff-gender choice work without the owner's dashboard settings (turning them on is optional advice).
