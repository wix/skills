# Bookings on a static site

The pages are HTML files at the root of the site. They import the bookings layer from `/js/wix/`:
the service and availability calls, and two stores that hold the state and the rules of booking.
Nothing on the screen ships; every element is yours, in the design of the site. This file shows
how to drive the layer. The skeletons show the calls and the fields and leave the markup to you.

## The layer

`/js/wix/services.js`: `fetchServices({ limit, offset, categoryId, locationId })`,
`fetchServiceBySlug(slug)` (throws when the slug resolves to nothing: `isNotFound(e)` from
`/js/wix/services-core.js` tells that apart from a failed read), `fetchBookingCategories()`,
`fetchLocations()`. `/js/wix/booking.js`: `fetchSlots`, `fetchNextAvailableSlots`,
`fetchBookingsSettings`, `fetchSessions`, `fetchOfferedDays`, `fetchCourseAvailability`,
`fetchAddOnGroups`, `fetchPriceOption`, `fetchServicePricing` (the price option and the `PriceRule`), `fetchBookingForm`, `bookService`; the pages reach these through the flow
store. Prices, durations and time labels come formatted and images come as https URLs; render
them as they are.

Two stores: `createServicesStore(options)` in `/js/wix/services-store.js` for the listing, and
`createBookingFlowStore(service)` in `/js/wix/booking-flow-store.js` for one service's booking
surface, built from the `ServiceDetail` that `fetchServiceBySlug` returns. The flow store owns the
rules: which slots are bookable, the seats left, the price choice of a service priced by an
option, how the visitor pays, the deposit, the add-ons' total, what the button says and whether it
is enabled, what the booking sends. A page reads the state and calls the
actions; it computes nothing of its own.

Every `.js` opens with its declarations: the state fields and the actions, with a comment on
each. Read the declarations of the store you are about to use.

## The pattern

One shape for both stores: create it, subscribe a render function, render once, start. A store
calls the listener on every change and not on subscribe, so the first render is yours. Controls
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
state, `[]` an honest empty state, `error` its own.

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
`description` (stored HTML, render as HTML), `imageUrl` as a bounded band on a phone, the staff
with their photos when `imageUrl` is set, the locations, `durationLabel`, the price line as on
the card (" / month" included), then the booking surface. The name, the price and the first
bookable day's times stay in the first screen at 390px wide. A slug that resolves to nothing shows only the not-found state.
Set `document.title` and the meta description from the service once it loads.

## The booking surface

On `createBookingFlowStore(service)`. From the state, and the action each control calls:

- `days` is null while loading, then the week's days, each with `dayKey`, `dayLabel` and
  `slots`; `[]` for a course. Show one day at a time: a strip of days, the active day's slots
  under it, `prevWeek()` and `nextWeek()` at the strip's ends. A week of a busy calendar is over a
  hundred chips; never list every day's times at once. The active day is the page's own state;
  switching day drops a slot chosen on another day.
- A slot carries `label`, `bookable`, `remainingCapacity` and `waitlistCapacity`. A slot with
  `bookable` false is disabled; a small `remainingCapacity` is worth a line; a full slot with
  `waitlistCapacity` can say so. `setSelectedSlot(slot)` with the slot object; `selectedSlot` is
  the chosen one.
- `nextAvailable` is null while looking, then the next bookable slots when the week has none:
  offer `jumpTo(slot.dayKey)`.
- `timeZoneLabel` names the zone the times are shown in; when `customerCanChangeTimeZone`,
  offer `setDisplayTimeZone("CUSTOMER")` or `"BUSINESS"`, the current one in `displayTimeZone`.
- `service.staff` with more than one member renders a staff choice calling `setStaffId(id)`, or
  `setStaffId(undefined)` for anyone; `staffId` is the pick.
- `locations`: the business locations the service is offered at. With more than one, a location
  choice calling `setLocationId(id)`, or `setLocationId(undefined)` for any; `locationId` is the
  pick (it starts from `?location=`), and the times and a class's `sessions` follow it. While none is picked, a slot names
  its `location.name`.
- `participants` and `maxParticipants`: a stepper calling `setParticipants(n)` when the maximum
  is above one.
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
  slot's location ("LOCATION": show each choice's `price` on the location choice) or by when it
  starts ("DATE_TIME": list `label` and `price` once). The booking sends no choice for it.
- `price` and `priceFrom`: the price beside the button, the chosen choice's once there is one,
  the price `priceRule` gives the selected slot (or the chosen location; a "DATE_TIME" price only
  while `displayTimeZone` is "BUSINESS", the zone Wix prices in), else the service's,
  with `priceFrom` true while it is a minimum. `service.pricePer` is "month"
  for a course paid monthly, and `service.subscription.payments` is the number of payments.
- `service.paymentOptions`: with both "ONLINE" and "OFFLINE", a choice between paying online and
  paying in person calling `setPaymentOption(option)`; `paymentOption` is the pick. With one entry
  there is nothing to choose.
- `addOnGroups`: one group per entry with its `prompt` or `name` and its `addOns` (`name`,
  `price`, `durationMinutes`); `toggleAddOn(id)`, `setAddOnQuantity(id, n)` up to `maxQuantity`,
  `canSelectMore(groupId)` before offering another in a group; `addOns` holds the selection by id,
  `addOnsTotal` the formatted sum. `book()` sends the selection and the cart prices it. An add-on
  with `durationMinutes` lengthens the session: `days` reloads and the chosen slot is dropped.
- `service.planOnly`: the service is sold only through a pricing plan, which this layer does not
  book. Show the service's information and say so; no slot picker, form or button.
- A course: `service.type` is "COURSE", `days` stays `[]`; show `service.course` (the span and
  `ended`), `offeredDays`, `course.spotsLeft` and `course.full`, the `sessions` with
  `loadMoreSessions()` while `hasMoreSessions`, the form and one button.
- `formFields`: the booking form as given, each with `target`, `label`, `type` ("STRING",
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
- `book()` navigates the whole document to the hosted checkout for a service paid online; for a
  free service or one paid in person it sets `confirmed`, the only success signal. A visitor returning from
  checkout is not one. Render the confirmed state from `confirmed` alone.

A sketch of the binding, fields in, markup yours:

```js
root.addEventListener("click", function (e) {
  var b = e.target.closest("button");
  if (!b) return;
  var d = b.dataset;
  if (d.day) { activeDay = d.day; render(store.getState()); }
  else if (d.week === "next") store.nextWeek();
  else if (d.week === "prev") store.prevWeek();
  else if (d.slot) store.setSelectedSlot(slotByKey(store.getState(), d.slot));
  else if (d.staff !== undefined) store.setStaffId(d.staff || undefined);
  else if (d.choice) store.setPriceChoice(d.choice);
  else if (d.pay) store.setPaymentOption(d.pay);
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
form.addEventListener("submit", function (e) { e.preventDefault(); store.book().catch(function () {}); });

function render(s) {
  var day = (s.days || []).find(function (x) { return x.dayKey === activeDay; });
  var html = "";
  (day ? day.slots : []).forEach(function (sl) {
    html += '<button type="button" data-slot="' + sl.key + '"' + (sl.bookable ? "" : " disabled")
      + ' aria-pressed="' + (s.selectedSlot && s.selectedSlot.key === sl.key) + '">' + esc(sl.label) + "</button>";
  });
  slotsEl.innerHTML = html;
  // Sold only through a plan, not bookable online, or not open yet: say so instead of the picker, form and button.
  var closed = service.planOnly || s.ctaState === "notBookableOnline" || s.ctaState === "bookingNotOpenYet";
  slotsEl.hidden = form.hidden = ctaEl.hidden = closed;
  ctaEl.disabled = !s.canBook || s.booking;
  ctaEl.textContent = s.booking ? "Booking…" : (s.ctaState === "requestToBook" ? "Request to book" : s.ctaState === "viewCourse" ? "Not available" : "Book")
    + (s.price ? " · " + (s.priceFrom ? "from " : "") + s.price + (service.pricePer ? " / " + service.pricePer : "") : "");
  errorEl.textContent = s.error || "";
  doneEl.hidden = !s.confirmed;
}
```

`slotByKey` finds the slot object in `s.days` by its `key`; `esc` escapes `&`, `<`, `>` and `"`
in anything that came from the site.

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
service where the brief allows, and an image per service.
