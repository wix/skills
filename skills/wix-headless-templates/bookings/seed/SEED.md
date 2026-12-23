# Bookings — seeding

Seed by **running `seed-bookings.mjs` with a plan file** — don't hand-write the REST calls.
The script mints its own site token via the Wix CLI (logged-in session + `wix.config.json`
required), installs the Bookings app if needed, resolves the staff resources (polling — a fresh
install provisions the owner asynchronously; extra staff named in the plan are created), creates
the extra locations, waiver forms, booking form fields and booking policies the plan asks for, the
price options, the add-ons, the pricing plans (each linked to the services it covers) and the
automatic discounts, and creates everything in the right order.

```bash
# from the project root (where wix.config.json lives):
node <SKILL_ROOT>/templates/bookings/seed/seed-bookings.mjs plan.json
```

`plan.json` is plain data — write it from the brief. **Default to 3–4 services** (the seed
shows the shape; the owner adds the rest in the dashboard) and make them exercise the UI:
mix APPOINTMENT, CLASS, and COURSE when it fits the business, include one of each price type the
brief allows (a fixed price, a free/pay-in-person one, a "From" price, a quote), and give every
service an image — the default is an `imagePrompt` (AI-generated, ~1 Wix AI credit per image,
account-billed): brand-contextual — subject, aesthetic/mood, palette, lighting — always ending
"no text, no watermarks". At least one image in the set shows the real subject of the business —
the actual product/space/service, not abstract decoration. For an asset the user actually supplied
use `imageMediaId` (a file already in the site's Media Manager, such as one the user uploaded there: used as it is, no copy; a `static.wixstatic.com/media/<file id>` URL of a site file counts as one), `imagePath` (a file on this machine — uploaded to Wix Media) or `imageUrl` (their own hosted
URL; verify it with `curl -sI` → 200) — never a stock-photo or guessed URL. Images resolve in
parallel and never block the seed; a failed image leaves that service text-only.

```json
{
  "staff": ["Maya Lin"],
  "locations": [{ "name": "Downtown studio", "timeZone": "America/New_York",
                  "address": { "formattedAddress": "12 5th Street, New York", "city": "New York", "country": "US" } }],
  "services": [
    { "type": "APPOINTMENT", "name": "Deep Tissue Massage", "tagLine": "60 minutes of relief",
      "description": "…", "price": 85, "duration": 60, "category": "Massage", "deposit": 20, "payInFull": true,
      "staff": "Maya Lin", "imageUrl": "https://…" },
    { "type": "APPOINTMENT", "name": "Intro Consultation", "description": "…", "free": true,
      "duration": 30, "category": "Massage", "requireManualApproval": true, "imageUrl": "https://…" },
    { "type": "APPOINTMENT", "name": "Custom Treatment", "description": "…", "priceText": "Ask for a quote",
      "duration": 90, "category": "Massage", "location": "Downtown studio", "imageUrl": "https://…" },
    { "type": "APPOINTMENT", "name": "Home Visit Massage", "description": "…", "price": 120, "duration": 60,
      "category": "Massage", "atCustomer": true, "imageUrl": "https://…" },
    { "type": "CLASS", "name": "Morning Yoga", "description": "…", "price": { "from": 20 }, "capacity": 12,
      "waitlist": 4, "maxParticipants": 3, "category": "Classes", "conferencing": true, "imageUrl": "https://…",
      "weekly": { "days": ["MONDAY", "WEDNESDAY"], "time": "09:00", "duration": 60, "start": "2026-10-05", "end": "2026-12-20" },
      "sessions": [{ "start": "2026-10-03T09:00:00", "end": "2026-10-03T10:00:00" }] },
    { "type": "APPOINTMENT", "name": "Haircut", "description": "…", "duration": 45, "category": "Hair", "payment": "both",
      "price": { "option": "Hair length", "choices": [{ "name": "Short", "price": 40 }, { "name": "Medium", "price": 55 }, { "name": "Long", "price": 70 }] },
      "addOns": [{ "group": "Treatments", "prompt": "Add a treatment", "max": 1,
                   "items": [{ "name": "Deep conditioning", "price": 15 }, { "name": "Scalp massage", "price": 10, "minutes": 15 }] }] },
    { "type": "COURSE", "name": "6-Week Pottery Course", "description": "…", "price": 240, "capacity": 8,
      "category": "Courses", "imageUrl": "https://…",
      "weekly": { "days": ["TUESDAY"], "time": "18:00", "duration": 120, "start": "2026-10-06", "end": "2026-11-10" } }
  ],
  "plans": [
    { "name": "Yoga Monthly", "price": 120, "sessions": 8, "services": ["Morning Yoga"] }
  ]
}
```

- `type` — `APPOINTMENT` (visitor picks a free slot; needs `duration` in minutes), `CLASS` (fixed
  sessions the visitor picks one of), or `COURSE` (the visitor books the whole series; no slot
  picking). Classes and courses get their sessions from `weekly` and/or `sessions`:
  - `weekly` — `{ days: ["MONDAY", …], time: "18:00", duration: 60, start: "YYYY-MM-DD", end: "YYYY-MM-DD" }`
    creates one recurring session per weekday from the first such day on/after `start` until `end`.
    This is what makes a course bookable and what the listing shows as "Mon, Wed". **A course needs
    `weekly`** (its seats and dates come from the recurring sessions).
  - `sessions` — one-off class sessions, **future local wall-clock** `YYYY-MM-DDThh:mm:ss`, no Z.
  - A class with neither shows no bookable times.
  - A class offered at several locations: give each `weekly` entry or session its `location` (a
    name from `locations`), and make `weekly` a list for different days at different places — one
    service: `"weekly": [{ "days": ["MONDAY", "WEDNESDAY"], "time": "18:00", "duration": 60, "start": "2026-10-05", "end": "2026-12-20", "location": "Downtown" },
    { "days": ["TUESDAY", "THURSDAY"], "time": "18:00", "duration": 60, "start": "2026-10-05", "end": "2026-12-20", "location": "Harbor" }]`.
    A session at a `location` runs at its times in that location's time zone. An entry without a
    `location` on a service with one named location (`"location": "Harbor"`, as every COURSE has) is
    held there, in that location's zone; otherwise Wix puts it at the schedule's default location, in the
    schedule's zone. A COURSE is held at one location (the seed stops on a course with several).
- `price` — a number → a fixed price; `priceText: "Ask for a quote"` → a custom price (text, pay
  in person); omit or `free: true` → a no-fee, pay-in-person service (books without checkout).
  - `{ "option": "Hair length", "choices": [{ "name": "Short", "price": 40 }, …] }` → a price by
    option: the visitor picks a choice and pays its price; the listing shows "From" the lowest.
    This is the form for any price that depends on something the brief lists (hair length, car
    size, age group, a level). `choices` of `{ "minutes": 60, "price": 95 }` make it a price by
    session length (appointments; the service's durations are the choices').
  - `{ "monthly": 120, "payments": 6 }` → a COURSE paid in that many monthly payments at
    checkout (at least 2; recurring billing starts on `weekly.start`, or on `firstPayment`,
    "YYYY-MM-DD"). Wix supports this for courses only, with a fixed number of payments.
  - `{ "from": 30 }` → varied pricing with no option: shown as "From €30" and charged at 30.
  - `{ "option": "Location", "choices": [{ "location": "Downtown", "price": 90 }, { "location": "Harbor", "price": 110 }] }`
    → a price by location: the price depends on the business location the visitor books at. Each
    `location` is a name from `locations`; the service is offered at every location its choices name.
  - `{ "option": "Weekday or weekend", "choices": [{ "name": "Weekdays", "days": ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"], "price": 120 }, { "name": "Weekends", "days": ["SATURDAY", "SUNDAY"], "price": 140 }] }`
    → a price by day and time: the price depends on when the session is. A choice can add a time
    window, `"from": "18:00", "to": "22:00"` (business time zone; both or neither); a session no choice matches is
    charged the lowest price.
  - `{ "option": "Season", "choices": [{ "name": "Summer", "months": [6, 7, 8], "price": 140 }, { "name": "Holidays", "dates": { "start": "2026-12-20", "end": "2027-01-05" }, "price": 160 }, { "name": "Rest of the year", "months": [1, 2, 3, 4, 5, 9, 10, 11, 12], "price": 120 }] }`
    → a price by month or by date range, also a DATE_TIME price: `months` are 1 (January) to 12;
    `dates` runs from the start of `start` to the end of `end` ("YYYY-MM-DD", business time zone), and
    `"everyYear": true` repeats it on the same days each year. One option can mix `days`, `months` and
    `dates` choices, one kind per choice. List a choice for every part of the year the business sells
    (a session no choice matches is charged the lowest price).
  - `{ "option": "Group size", "choices": [{ "name": "Small group", "minParticipants": 1, "maxParticipants": 3, "price": 30 }, { "minParticipants": 4, "price": 25 }] }`
    → a price by group size (a CLASS, a COURSE or a group appointment): Wix prices the booking by the range the number of
    people falls in. `maxParticipants` left out is an open range ("4 or more", stored as 4 to 999, the most Wix takes); `name` is optional
    (the booking page shows the bounds instead). Whole numbers from 1 to 999. The booking page shows
    the price Wix previews for the count picked.
- `payment` — how a priced service is paid: `"online"` (the default: Wix checkout), `"inPerson"`
  (booked without checkout, paid at the venue), `"both"` (the visitor chooses), or `"plan"` (paid only
  with a pricing plan: members-only classes, a service the plan's price already covers). `"plan"` needs
  a `plans` entry whose `services` names the service; Wix creates every service payable online or in
  person, so the seed turns both off once the plan is linked and reports it in `planOnly[]`
  (`done: false` with an `error`: the service stays payable online, say so). It can't go with
  `requireManualApproval`, `groupSize`, a deposit, a monthly price or `onlineBooking: false`. A monthly price
  is paid online only. A deposit is paid online, so a service with a deposit is paid online only
  (Wix refuses a deposit with in-person payment on), whatever `payment` says.
- `discount` — an automatic discount on the service, taken off at the Wix checkout and shown on the
  service page (struck price): `{ "name": "Spring offer", "percent": 15 }` or `{ "amount": 10 }`, with
  optional `"start"` / `"end"` ("YYYY-MM-DD", UTC; `end` is the end of that day). `name` (at most 50
  characters, default "<service> offer") is what visitors read. A fixed or varied price paid online
  only (a free, quoted, monthly or in-person price never reaches the checkout); `amount` below a fixed
  price. The seed creates an eCommerce discount rule on that one service (reused by name) and reports
  `discounts[]`: `shown: false` means the service doesn't list it yet — check the dashboard's
  Discounts page before telling the user it works.
- `addOns` — extras the visitor can add to a booking, in groups: `[{ "group": "Treatments",
  "prompt"?, "max"? (how many different ones may be picked), "items": [{ "name", "price",
  "minutes"? (it lengthens the session) | "maxQuantity"? }] }]`. An add-on with the same name is
  reused across services. At most 3 groups per service and 7 add-ons per group. The site currency wins over a per-service
  `currency`. `deposit: 20` makes the service take a deposit (fixed or varied prices only);
  `payInFull: true` also lets the visitor pay everything upfront.
- `currency` — 3-letter ISO code at the top of the plan, set **only when the brief names one**: a
  sentence about currency, or a price written with its unit ("9 dollars", "$9", "€20"). Do **not**
  infer it from a language, a country, or an address. The seed sets the site to it before creating
  anything, because prices are stored in the site currency at create time; a new site starts in the
  currency of the account that created it, not the business's.
- `capacity` — seats per session (classes) or for the whole series (courses); appointments are 1
  (the seed stops on another number: use `groupSize`). `waitlist: 4` (a CLASS or a COURSE) adds a
  waitlist of that size: once a session is full the booking page shows "Waitlist" (visitors join it on
  Wix, not on this frontend). `maxParticipants: 3` caps seats per booking. Both create a booking policy
  for that service.
- `groupSize: { "min": 2, "max": 6 }` — a group appointment (APPOINTMENT only): one booking holds
  `min` (default 1) to `max` people (2 to 1000) and takes the whole time, however many come (a private
  boat tour, an escape room, a group lesson at a time the customer picks). Its price covers the
  booking; add a price by group size for a price that depends on how many come. Wix takes no plan for
  a group appointment (the seed stops on a plan that covers one).
- `requireManualApproval: true` — bookings are requests the owner approves (the CTA reads "Request to
  book"). `conferencing: true` — sessions carry a video link (the tile shows "Online").
- `category` — a name; created idempotently. Every service gets one (required for live-site
  visibility) — uncategorized services fall into a default "Services" category.
- `staff` — top-level `["Name", …]` creates staff members (idempotent by name); an entry can be
  `{ "name": "Sam Lee", "gender": "MALE" }` (`FEMALE`, `MALE` or `NON_BINARY`) — only when the brief
  says it. A new staff member gets the gender; one the site has without a gender gets it; a gender the
  site already has is kept. The booking page offers "any female / any male staff member" for each
  gender the service's staff have, once the business shows staff genders to visitors (Wix has no
  public call for that, nor for the owner's "any female / any male" setting, which the page doesn't
  need) — say so. A service's `staff`
  (a name or names) assigns them to an appointment and puts their sessions on that person. Without
  it, appointments go to the site's default staff resource; the flow books with ANY_RESOURCE when
  the visitor doesn't choose. Staff photos and working hours are dashboard work — say so.
- `locations` — top-level `[{ name, timeZone, address? }]` creates extra business locations
  (idempotent by name; `timeZone` is required by the API); a service's `location` (a name from that
  list, or a location the site already has) puts it there — the listing then offers a location
  filter. `"locations": ["Downtown", "Harbor"]` on a service offers it at each of them (the visitor
  picks one). Without either, services sit at the default business location.
- `atCustomer: true` — the service takes place at the customer's place (a mobile car detailer, a
  home visit, a house call): Wix stores it as a `CUSTOMER` location and the booking form asks the
  visitor for their address. APPOINTMENT only (Wix offers no customer's place for classes and
  courses; the seed stops on one). A business that serves both at its own address and at the
  customer's gets two services: one with `location`, one with `atCustomer` (one service with both
  shows each time twice and asks every visitor for an address). Never give a mobile business a
  business address instead.
- `policyText: "Cancel at least 24 hours ahead."` — the policy text shown to clients when they book
  (at most 2500 characters). `bookingOpensDaysBefore: 14` — visitors can book at most 14 days ahead.
  `reschedule: true` — clients may move their own booking to another time online (Wix's default
  is off, and a member's "change time" is refused without it). Wix still refuses it for a service
  whose price varies (a `price` object other than `monthly`: by option, length, location, date or
  group size, or `from`), so it does nothing there. Each, like
  `waitlist`, gives the service its own booking policy.
- `onlineBooking: false` — the service is listed but not bookable online (the visitor calls or
  walks in); it is paid in person, so it can't take a `deposit` or a monthly price.
- `waiver: { "name": "Health waiver", "required": true }` — the visitor signs a waiver (first name,
  email, signature) on Wix's own form before booking; `required: false` lets them skip it. One
  waiver form per name, reused across services and runs. It needs the Wix Waivers & Intake Forms app
  and a Premium plan on the site (the signature field): without them Wix refuses the waiver, the seed
  reports it in `formErrors` and creates the service without it (with the rest of its policy). Then put the waiver's words on the
  booking form instead, as a required checkbox (`formFields`: `{ "label": "I have read and accept
  the health waiver", "type": "checkbox", "required": true }`), and tell the user.
- `formFields` — top-level extra questions on the booking form of the services the seed creates:
  `[{ "label": "Date of birth", "type": "date", "required": true }, { "label": "How did you hear about us?",
  "type": "dropdown", "options": ["Instagram", "A friend", "Google"] }]`. Types: `text`, `longtext`,
  `number`, `date`, `checkbox`, `dropdown`, `radio`, `multiselect` (`options` required for the last
  three). The seed keeps one booking form, "Booking form (custom fields)", a copy of the standard
  one, and adds only the labels it doesn't have yet; services already on the site keep their form.
  Result: `bookingForm: { id, added }`; a refused form is in `formErrors`.
- `plans` — top-level pricing plans, each linked to the services it covers, so those services can
  be booked with the plan: `[{ "name", "price", "services": ["Morning Yoga", …], "sessions"?,
  "period"?, "recurring"?, "description"? }]`. `services` (required) names entries of the
  top-level `services` list. `period` is `"WEEK"`, `"MONTH"` (the default) or `"YEAR"`. `recurring` (the
  default for a paid plan) renews the plan every period until the buyer cancels (a membership);
  `recurring: false` is paid once and valid for one period (a package). `sessions` is how many
  bookings each period covers; omit it for unlimited. `price: 0` makes a free plan: one period, one
  per buyer, never recurring (Wix refuses a free recurring plan; the seed stops on one). The seed
  installs Wix Pricing Plans, reuses a plan with the same name, and reports per plan which services
  show it (`plans[].linked`: the service lists the plan and takes plan payments), which are linked
  and don't show it yet (`plans[].pending`: Wix lists the plan on a service some seconds after the
  link, sometimes after the seed's wait; nothing is missing and nothing is run again) and, in
  `plans[].error`, a plan Wix refused or a covered service that wasn't created. Any appointment, class
  or course can be covered; a service with `requireManualApproval` or `groupSize` can't take a plan (the
  seed stops on one). A covered service stays payable online or in person too unless it has
  `"payment": "plan"`. To try paying with a plan on a test site, see the test-only helper below. A plan's price is in the site currency: set `currency` when the brief
  names one.

- A class timetable (several classes in one weekly view) needs two or three `CLASS` services with
  `weekly` sessions on different days or times, each with its `staff` and `capacity` — one class
  makes an empty-looking timetable.

**Wix has no public call for these** — the seed stops on the plan keys `multiServiceAppointments`
and `genderSelection` with where the owner turns each on: multi-service appointments (several
appointments booked back to back) in the dashboard's Booking Settings, and "any female / any male
staff member" in the booking calendar's staff settings. The frontend doesn't need either: a page
that mounts the multi-service store offers several appointments, and the booking page offers each
gender the staff have. Drop the key; turning the settings on is optional advice you may pass to the
owner (Wix's own booking pages follow them).

**Seeding is additive — never delete or overwrite existing content**; ask first if a cleanup
seems needed. A service the site already has under the same name is reused as it is, not created
again and not changed: the result names it in `preexisting[]` and marks it `existing`. Running the
seed a second time with the same plan therefore creates nothing twice.

## Supplied content

The general rules are in `templates/shared/SUPPLIED-CONTENT.md`. For bookings, each service the
user lists is one entry. Its name becomes `name` and its length in minutes becomes `duration`. Its
price becomes `price` ("on request" → `priceText`; a price list by size, length, age or level →
`{ "option", "choices" }`, one choice per listed price, a class's price by how many people book together
→ choices of `minParticipants` / `maxParticipants`; "from €30" with no list → `{ "from": 30 }`;
a course priced per month → `{ "monthly", "payments" }`); a service marked free, or with no price,
gets `"free": true`. "Pay at the studio" is `"payment": "inPerson"`; an extra offered with a
service, at a price, is an `addOns` item. A group activity with a capacity or fixed times becomes
a `CLASS` with `capacity` and `weekly` (recurring days) or one `sessions` entry per listed time; a
multi-week series with a start and an end becomes a `COURSE` with `weekly`; everything else is an
`APPOINTMENT`. A service done at the customer's home, office or car gets `"atCustomer": true`. A
category or group becomes `category`; a named practitioner becomes `staff`; a named branch becomes
`location` (+ a `locations` entry with its time zone), several branches `locations`; a price list by
branch is a price by location, a weekend or evening rate a price by day and time, a summer or
holiday rate a price by `months` or `dates`. An appointment booked for a group ("up to 6 people",
"for 2–4 guests") gets `groupSize`; a named practitioner's gender, when the brief gives it, goes in
`staff` as `{ "name", "gender" }`; "10% off", an intro offer or a sale on a service is its `discount`;
a service "for members only" or "included in the membership" gets `"payment": "plan"` with the plan
that covers it. Cancellation or
booking rules in the brief's words become `policyText`, "book up to two weeks ahead"
`bookingOpensDaysBefore`, "clients can move their booking themselves" `reschedule: true`, "call to book" `onlineBooking: false`, a waiver or consent form `waiver`,
and questions the client answers when booking `formFields`. Their photo becomes `imageUrl`. A service
with no duration is a question for the user. Opening hours are not seeded — say so; the owner sets
them in the dashboard. A pass, a package of sessions or a membership that pays for services is a
`plans` entry whose `services` names every service it pays for ("a monthly membership for all
classes" lists each class); a plan with no price or no covered service is a question for the user.
The service page names the plan (`hasPricingPlans`).

## Test sites only — a member with a plan

To test paying with a plan (the "Buy plan & book" and owned-plan rows) you need a member who owns
one. `--test-member-plan` gives a member a plan with a paid **offline order** (as if bought at the
front desk). It is **never part of a seed and never runs by default**: run it only on a test site,
after the user agreed, since it adds a member and an order to the site.

```bash
node <SKILL_ROOT>/templates/bookings/seed/seed-bookings.mjs --test-member-plan tester@example.com "Yoga Monthly"
```

The plan is found by name (seed it first). The member is found by login email, or created with only
that email and the name "Test Member": a created member has no password, so sign up on the site with
that email first, or use the site's "Forgot password" link. The result says `testOnly: true`, the
member and order ids and the order `status` (`ACTIVE` once paid). The function is
`giveTestMemberPlan(ctx, { email, plan, firstName?, lastName? })`.

## Escape hatch — individual functions
`setupBookings` composes exported steps — `installBookingsApp`, `queryStaffWithRetry`, `createStaff`,
`createLocations`, `createWaiverForm`, `ensureBookingForm`, `createBookingPolicy`, `createCategories`, `createServices`, `createPriceOption`, `createAddOnGroups`, `scheduleEvents`
(`weeklyEvents` builds the recurring ones), `createPlans` (after `installApp` with the Pricing Plans
app; `validatePlans` checks the entries), `makePlanOnly`, `createDiscounts`, `importImage`, `attachServiceImage`, plus `makeCtx()` —
import them only for a partial re-seed.

## Reference
Unexpected shape or an uncovered operation → read the live Wix API reference; every call the script
makes carries a `docs:` line with its reference page.
