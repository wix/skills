# Bookings flow

What a visitor must be able to do on a bookings site, step by step, and which shipped piece does it.
This file says nothing about how the site looks. It doesn't set the number of pages, which page
holds a control, the order of the screens or any visual design. One page can hold the whole flow,
or it can spread over several, or start from a timetable. The business decides that. What is fixed
is what the visitor can do and the rules, and the stores already apply the rules.

The field and action names are the stores' (`INSTRUCTIONS.md` for Astro, React and `lib`;
`static.md` for static pages). Four stores:

| Store | React hook | Holds |
|---|---|---|
| `createServicesStore()` | `useServices` | the listing |
| `createBookingFlowStore(service)` | `useBookingFlow` | one service's booking, from choosing to after booking |
| `createTimetableStore()` | `useTimetable` | every class session in a week or a day (optional) |
| `createMultiServiceStore()` | `useMultiServiceBooking` | several appointments back to back (optional) |

## 1. Discover

| The visitor can | Shipped |
|---|---|
| see every live service: name, image, type, duration, price line | listing `services` (`ServiceSummary`: `imageUrl`, `type`, `conferencing`, `durationLabel`, `price`, `priceFrom`, `pricePer`, `basePrice`, `discountName`, `groupSize`, `offeredDays`) |
| narrow the list by category or location | `categories`, `setActiveCategoryId`; `locations`, `hasOtherLocations`, `setActiveLocationId` |
| reach services past the first page | `hasMore`, `loadMore()` |
| see a service's next free time and open it picked (optional) | `nextAvailable: true`, `nextAvailable[id]`, `withSlotParams(href, slot)` |
| browse a week of classes across services (optional) | timetable `days`, `next()`, `prev()`, `setView`, location and staff filters, `session.href` |

Rules: Wix filters and pages the list; a hidden service never appears. A card's next time isn't
offered for courses, prices set by a choice, services with add-ons, or services not booked online.
Search engines read the listing from `servicesJsonLd` written with `jsonLdText`.

## 2. The service

| The visitor can | Shipped |
|---|---|
| read what it is: description, gallery, staff, locations, duration, price, group size | `ServiceDetail` (`description`, `images`, `staff`, `locations`, `durationLabel`, `price`, `groupSize`, `subscription`) |
| read the owner's policy, and that a waiver is needed | `policyText`, `waiver` |
| learn when it can't be booked here, and why | `ctaState`: `notBookableOnline` (how to book instead), `bookingNotOpenYet` (`bookingOpensAt`), `viewCourse` (course full or over) |

A slug that resolves to nothing is a not-found state: `fetchServiceBySlug` throws and `isNotFound(e)` is true.

## 3. Choose

| The visitor can | Shipped |
|---|---|
| pick the price option the service is priced by | `priceOption`, `setPriceChoice(id)`; a staff option is the staff pick, a duration option reloads the times |
| pick a location, when there is more than one | `locations`, `setLocationId(id)` |
| pick a staff member, or "any female / male staff" | `setStaffId(id)`; `genderOptions`, `setRequestedGender(g)` |
| add add-ons, with quantities | `addOnGroups`, `toggleAddOn`, `setAddOnQuantity`, `canSelectMore(groupId)`, `addOnsTotal` |
| say how many people come | `participants`, `minParticipants`, `maxParticipants`, `setParticipants(n)` |
| see the price follow the picks | `price`, `priceFrom`, `priceCovers`, `pricePending`, `priceRule` (location, day and time, group size: nothing to pick) |

Rules:

- A service with a `priceOption` can't be booked until a choice is made. If the option can't be
  read, `error` says so and the service stays unbookable.
- The gender choice is offered on appointments for each gender at least one of the service's staff
  has (the business makes staff genders public), whether or not the owner's setting allows it.
  Naming a staff member drops it. If Wix refuses it, the choice stays: the times narrow to the ones
  a staff member of that gender can take, and the booking names that staff member, never with a gender.
- An add-on with minutes lengthens the session; the times reload and the chosen time is dropped.
- Participants: at most the per-booking limit, the group size, and the seats left on the time less
  the seats the visitor's cart already holds there. A one-to-one appointment is always 1. A group
  appointment runs from its smallest group to its largest. A time with fewer seats than
  `minParticipants` can't be booked.
- A price by group size is Wix's preview for the count and the time (`pricePending` while it is
  asked). Until it answers (no time picked yet, pending, or refused) the price is "From" the lowest
  range's, per person (`priceFrom` true, `priceCovers` "person"), never a price for the group.

## 4. Time

| The visitor can | Shipped |
|---|---|
| see the days with times and a day's times | `days`, `activeDayKey`, `pickDay(dayKey)` |
| move by week, or jump to the next free time | `nextWeek()`, `prevWeek()`, `nextAvailable`, `jumpTo(dayKey)` |
| pick a time; see full times and seats left | `setSelectedSlot(slot)`; `bookable`, `remainingCapacity`, `waitlistCapacity` |
| see times in their own zone, when the owner allows | `timeZoneLabel`, `customerCanChangeTimeZone`, `setDisplayTimeZone(zone)` |
| see a class's (or running course's) upcoming sessions, from the linked day | `sessions`, `loadMoreSessions()` (from `?date=`, else today) |
| for a course: see the dates, weekdays and seats, no time to pick | `service.course`, `offeredDays`, `course.spotsLeft`, `course.full`, `courseEnded` |
| share a link that reopens the same choice | `?date=`, `?time=`, `?resource=`, `?location=`, `?participants=` (read on start, written back; the plan's own checkout returns with them); `?plan=` on the login return picks the plan to buy again |

Rules: a full time can't be picked. Changing the day drops a time picked on another day. A change
of week, staff, gender, location, zone, duration choice or timed add-on clears the time and reloads.

## 5. Details

| The visitor can | Shipped |
|---|---|
| fill the owner's booking form | `formFields`, `values`, `setValue`, `lists`, `toggleListValue`, `addresses`, `setAddressPart`, `phoneCountries`, `setPhoneCountry`, `fieldErrors` |
| learn they already hold this class session or course | `alreadyBooked`, `dismissAlreadyBooked()`, `goBackFromAlreadyBooked()` |
| check what they are booking | `summary` (what, when, where, who, add-ons, price, subtotal, pay now and later, plan, cart totals) |

Rules: required fields gate `canBook`. A phone needs its country code; the store checks it before
sending. A service at the customer's place asks for an address and can't be booked without it. A
member who already holds the session confirms before booking again; a visitor sees a notice.
`refreshMember()` after a login re-runs the check for the member.

## 6. Pay

| The visitor can | Shipped |
|---|---|
| pay online or in person, when the service offers both | `paymentOption`, `setPaymentOption(option)` |
| pay a deposit or the full amount, when allowed | `payDeposit`, `setPayDeposit(bool)` |
| pay with a pricing plan they own, or buy one and book | `planRows`, `setPlanChoice(id)`, `planChoice`, `planCta`; `member`, `refreshMember()` |
| say they have a promo code | `promoCodeOffered`, `wantsPromoCode`, `setWantsPromoCode(bool)` |
| add the booking to the cart instead of paying now | `addToCart()`, `canAddToCart`, `cart`, `cartNotice`, `cartConflict` |

Plan rules:

- Rows appear once a time is picked (a course: at once), only for plans that cover the service and
  still run when the booking starts. A group appointment has none.
- Owned plans: unlimited first, then the soonest to end. A plan is disabled when its credits are fewer
  than participants times the credits a booking costs, and an unlimited plan is disabled for more
  than one participant. While any owned plan can pay, plans to buy are hidden, and they appear only
  once the member and their own plans are known (so a member is never sold a plan they own). While an owned plan
  is picked, the participants are capped at what it pays for (an unlimited plan: one), so the
  booking never falls back to another payment on its own.
- A plan to buy books in one Wix checkout ("Buy plan & book"). It goes to the plan's own checkout
  first ("Buy plan", then back to book) when the service has a cancellation-fee or save-card
  policy, more than one
  person comes, or the plan asks for a start date or a form. That route needs a signed-in member: a
  visitor is sent to log in first ("Log in to buy plan"), back to this page with the picks, because
  Wix's checkout signs the buyer in on its own pages only and the visitor would come back unable to
  book with the plan.
- A plan-only service (`planOnly`) books only with a plan row. On a class or a course, changing the
  payment row clears the add-ons.
- Owned plans need a signed-in member (the `members` solution). Without one, every visitor sees
  only the plans to buy. A visitor's session never asks for the member (no refused call in the console).

Cart rules:

- A cart holds one business location's bookings. Adding one from another location is refused
  before anything is booked.
- A clash blocks both "Book" and "Add to cart": the same named staff member at an overlapping time,
  or a class session whose seats the cart already fills.
- `book()` and `addToCart()` send the selection as it was when called: a change made while they wait
  (on a price preview, say) is not sent.
- A plan to buy can't go to the cart.

Promo code: offered for a priced service paid in person (not while a plan row pays), with no
bookings in the cart and no cancellation-fee or save-card policy. Ticked, the booking goes through the Wix checkout page, where the code is entered.

## 7. Submit

| The visitor can | Shipped |
|---|---|
| book, or send a request to book | `canBook`, `book()`; the label follows `ctaState` (`requestToBook`: a request, not a seat) |
| book several appointments back to back (optional, when the brief asks; the owner's setting is not needed) | multi-service `ownerSettingOn` (information only), `addService`, `refusalFor(service)`, `setLocationId`, `setStaffId(i, id)`, `days`, `setPaymentOption(i, option)`, `book()` |
| read why a booking failed | `error` (Wix Bookings' own sentence), `errorCode`, `fieldErrors` |

`book()` decides from Wix's calculation of the cart. Money due online, a cancellation-fee or save-card policy, a
monthly course or a ticked promo code goes to the Wix checkout. Otherwise (free, paid in person,
paid by an owned plan) the order is placed and `confirmed` is set. Multi-service: appointments only, up to five, one
shared location (a business location they share, else one location type they share, such as the customer's place),
no add-ons, no group appointments, services that need the business's approval or
prices set by a choice (so the confirmation always says booked), each service paid its
own way, all booked or none. The form is the first service's: when that service changes, nothing books until
its form has loaded, and answers to fields it doesn't have are dropped.

Already booked: for a member, "Book" waits until the check for the picked class session or course
has answered; a new time or a cleared one drops the check in flight.

## 8. After booking

| The visitor can | Shipped |
|---|---|
| see that the booking went through | `confirmed` only (a return from the hosted checkout is not proof); copy by `ctaState` |
| after adding to the cart, go to checkout or keep browsing | `addedToCart`, `checkoutCart()` |
| move a booking to another time (`?bookingId=`, a member's booking) | `reschedule`, `canReschedule`, `confirmReschedule()` |

Reschedule rules: the member must be signed in and own the booking, and Wix must allow moving it:
the service's policy allows it (seeded with `reschedule: true`), and the price doesn't vary (by option,
length, location, date or group size, or a "From" price). Wix answers that for the booking (`allowedActions.reschedule`); when it says
no, the page says so before a time is picked. Only appointments and class
sessions move, and only to a time of the same service. A class needs a session with seats for
everyone booked. The times open at the booked location and fit the booked add-ons, and a
customer's own address carries over. An appointment keeps its booked length: when Wix allows moving one
priced by duration, the booked duration's choice is picked, the times listed are at that length, and the
choice can't be changed. A booking paid with a plan can't move to a time after the plan
ends. While rescheduling there is
no form, payment or cart.

## Visitor messages

The stores set these; show them as given.

| When | Message |
|---|---|
| cart clash | "You already have this session in your cart. Please go back and make another selection." |
| the cart holds bookings | "We'll use the info you provided for existing bookings in your cart." |
| cart at another location | "This service is in a different location from other services in your cart. You can book it separately while your existing cart is saved, or proceed to your cart without this service." |
| promo code ticked | "You'll be able to add your promo code on the checkout page." |
| plan disabled | `Your plan "{name}" can only be used for one participant per booking.` / `does not have enough sessions left` / `does not have enough credits left` (each: "Choose another plan or payment method.") |
| already booked, member | "Book this again?", "You're already booked for {service} at {time}.", "Book Anyways", "Go Back" |
| already booked, visitor | "{service} at {time} was already booked on this browser." |
| reschedule | "Log in to reschedule your booking.", "This booking can't be rescheduled online. Please contact us.", "Your booking has been rescheduled" |
| multi-service refusal | "Only appointments can be booked back to back.", "You can book up to 5 services together.", "This service isn't offered at the same location as the others.", "This service needs the business's approval, so it's booked on its own." (and others from `refusalFor`) |
| booking failed | the `errorCode` table in `INSTRUCTIONS.md` "When booking fails" |

## Not offered, on purpose

- Joining a waitlist. A full session with a waitlist shows it as a label; Wix has no call that lets
  a visitor join from the site.
- A form for each participant. One form per booking, as on Wix's own booking page.
- A prorated course price. The page shows the course's full price; the owner's policy decides
  whether a course that already started can still be booked.
- Signing a waiver on the page. The visitor signs it on Wix's own form; the page says it is needed,
  and a booking without it fails with a sentence that says so.
- Express checkout (wallet buttons on the page). Payment happens on the Wix checkout.
- Inquiry services, where the visitor sends a message instead of booking. Use the `forms` solution
  for a contact form.
- Rescheduling from an emailed link without signing in. The member signs in and opens the
  service page with the booking's id.

## Outcome checks

- Every live service can be reached from the site (follow `hasMore` to the last page) and can be
  booked or brought to the Wix checkout, or its page says why not (`ctaState`).
- Every option a service has can be chosen somewhere: the price choice, the location, the staff
  member and staff gender, the add-ons, the number of participants, the payment (online, in person,
  deposit, a plan owned or bought) and every required form field.
- The listing, the times and the sessions come from Wix. No service, time, price or staff member is
  written into a page.
