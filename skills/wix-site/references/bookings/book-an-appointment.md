---
name: "Book an Appointment"
description: End-to-end visitor flow for Wix Bookings — answer "what services do you offer / do you do X / how much is it / can I cancel for free" (a treatment, a tour, a class, a stay), check availability for a day or an exact time, and book an appointment (optionally with a named staff member), places in a class session (several people, adult and child prices) or a whole course through Query Services, Time Slots V2 (appointment and event slots), Get Form Summary, Create Booking and the eCommerce cart (Place Order when nothing is due now, the hosted checkout when it is). Includes the validation quirks that return 400 if you guess wrong.
---
# RECIPE: Book an Appointment

## When to use this recipe

Any visitor request about a Wix Bookings service catalog, availability, or making an appointment. Examples:

- "What services do you offer?" / "Do you do couples massage?"
- "How much is the cabin per night, and can I cancel for free?"
- "Is there a free slot for a haircut this Friday at 2pm?"
- "Find a haircut slot next Tuesday morning"
- "Book me a haircut with Maria tomorrow"
- "When is the next available massage?"
- "How much is the tour for two adults and a child? Book it for Saturday"
- "I want to join the pottery course"

## Inputs you need before STEP 6

| Input | How to get it |
|---|---|
| Visitor token | STEP 1 (`GenerateVisitorToken`, or reuse one already in the conversation) |
| Business timezone | `GetBusinessDetails` tool if the MCP has it, otherwise the `timeZone` field of any STEP 3 response |
| Service GUID, `schedule.id`, `form.id`, `type`, duration, `payment.options` | STEP 2 (`POST /bookings/v2/services/query`) |
| Staff resource GUID (only if the user named a person) | STEP 2 with `conditionalFields: ["STAFF_MEMBER_DETAILS"]` → `staffMemberDetails.staffMembers[].staffMemberId` |
| A bookable slot (`localStartDate`, `localEndDate`, `scheduleId`, `location`, `availableResources`) | STEP 3 (`POST /_api/service-availability/v2/time-slots`) |
| Fresh confirmation the slot is still open | STEP 4 (`POST /_api/service-availability/v2/time-slots/get`) |
| Booking form field keys and the visitor's answers | STEP 5 (`GET /form-schema-service/v4/forms/{formId}/summary`) + ask the visitor |

## Decision tree — pick the shortest path

- **"What do you offer?" / "Do you do X?"** → STEP 1 + STEP 2. Answer from the catalog; offer to check availability.
- **"How much is X?" / "Can I cancel?" / "What does it include?"** → STEP 1 + STEP 2: the price is in `payment`, the terms are in `description` and `bookingPolicy`. Your answer has three parts: the facts, the link to the service's page (`urls.servicePage.url`, exactly as returned), and the offer to book. Give the link whenever the field holds a full `https://…` address: it is where the visitor reads the details and books. Leave it out when the field is missing or holds a bare path (`/service-page/…`), and make the offer to book alone. If the visitor says the page doesn't open, the site has no booking pages (pitfall 12): book it for them through STEP 6 and STEP 7.
- **"Is X free on <day> at <time>?"** → STEP 1 + STEP 2 + STEP 3 with a one-minute window at that time.
- **"Find an X slot <day> <morning/afternoon>"** → STEP 1 + STEP 2 + STEP 3 over the day-part window.
- **"When is the next X?"** → STEP 1 + STEP 2 + STEP 3 over 14 days with `timeSlotsPerDay: 1`, then drill into one day.
- **"Book me X [with <staff>] <day> [at <time>]"** → STEP 1 → STEP 2 → STEP 3 (with `resourceIds` if staff named) → STEP 5 (collect details) → STEP 4 (re-validate) → STEP 6 → STEP 7.
- **Availability question about a `CLASS` service** ("when is the next yoga class?", "any spots on Friday?") → STEP 1 → STEP 2 → STEP 3-CLASS. Answer from the sessions and stop; do not create a booking.
- **"Book me into <class> <day> [at <time>]"** → STEP 1 → STEP 2 → STEP 3-CLASS → STEP 5 → STEP 6 (class body) → STEP 7.
- **"How much is it for two adults and a child?" / a service with several prices** (`payment.rateType: "VARIED"`) → STEP 1 → STEP 2 → STEP 2b before you quote a price or book.
- **"Sign me up for <course>"** → STEP 1 → STEP 2 → STEP 5 → STEP 6 (course body) → STEP 7. No slot steps.
- **The visitor wants to fill in their details on the site, not in chat** → STEP 1 → STEP 2 → STEP 3 (STEP 3-CLASS for a class) → "If the visitor prefers to enter their details on the site" (end of STEP 5) → STEP 4 → STEP 6 → STEP 7. Get Form Summary is not needed on this path.

**This recipe holds every call and body these paths need**, for appointments, classes and courses. Go straight to the calls: don't search the docs or read the API reference for them first. Look something up only when a call fails in a way this page doesn't explain.

**Run STEP 5 to STEP 7 only when the visitor asked to book.** STEP 6 creates a booking and STEP 7 can confirm it and take the slot, so never run them for an availability question.

**End every answer about services, prices or times with an offer to book**, as its last sentence: "Tell me which time suits you and I'll book it." After a price or terms answer about one service, put its page link in that sentence when it is a full address: "You can see the details and book at <`urls.servicePage.url`>, or tell me your dates and I'll book it for you." Do this also when the visitor said not to book yet. An offer books nothing, and a list of times with no next step leaves them stuck.

**Book only the time the visitor asked for or agreed to.** If that time isn't free, don't take the nearest one for them. Say it isn't available, offer at least two real times from STEP 3, and stop until they choose.

**Once you ran STEP 6, STEP 7 is never optional.** Create Booking only makes a `CREATED` booking. It becomes a real booking when an eCommerce order is placed for it, and that is true for free and pay-in-person services too. Every booking of every service type ends with STEP 7.

**Branch on the service `type` from STEP 2 before you look for slots.** The steps above are for `APPOINTMENT`. A `CLASS` is a scheduled group session: STEP 3's endpoint rejects it with `400 INVALID_SERVICE_TYPE_PROVIDED` ("Only appointment services are supported"), so use **STEP 3-CLASS** for availability and the class body in STEP 6, then STEP 7 as usual; skip STEP 4. A `COURSE` is booked as a whole: skip STEP 3 and STEP 4 (it has no slots to list), use the course body in STEP 6, then STEP 7 as well.

---

## Date and time rules

Apply these before STEP 3 on every request.

- **Business timezone is the reference.** Resolve "today", "tomorrow", "this Friday" against the current date in the business timezone, never UTC or your own clock. Don't guess the date: read it in your first call with `new Date().toLocaleString("en-US", { timeZone: "<BUSINESS_TIMEZONE>", dateStyle: "full", timeStyle: "short" })`. If the visitor states their own zone or city, either convert their time into the business zone, or pass their IANA zone as `timeZone` in STEP 3 and Wix returns slots in it.
- **Relative dates.** "Tomorrow" = today + 1. "This <weekday>" = the next occurrence on or after today. "Next <weekday>" = the following week's occurrence when today is that weekday or later, otherwise same as "this". "This weekend" = coming Saturday and Sunday. State the resolved date in your reply so the visitor can correct you.
- **Day parts.** Morning `08:00-12:00`, midday `11:00-14:00`, afternoon `12:00-17:00`, evening `17:00-21:00`, unspecified `00:00-23:59`. If the window is empty, widen to the whole day and say so.
- **Exact times.** For "at 2pm" query `fromLocalDate = <date>T14:00:00`, `toLocalDate = <date>T14:01:00` and check the returned `localStartDate` equals the requested time. Slot granularity is per service (15/30/60 min); if the exact minute is not offered, return the two nearest slots.
- **Formats.** Time-slot APIs take **local** ISO date-times with no offset (`2026-09-18T14:00:00`) plus an IANA `timeZone`; any offset in the string is ignored when `timeZone` is set. Create Booking takes **absolute** times (`2026-09-22T18:00:00.000Z` or `2026-09-22T11:00:00.000-07:00`). Convert local → absolute per date (DST changes the offset), and keep `endDate - startDate` equal to the service duration.
- **Past and policy limits.** Past times return an empty list. Slots flagged `tooEarlyToBook` / `tooLateToBook` are excluded by `bookable: true`. Never say a time is free without a fresh STEP 3 or STEP 4 call.

---

## STEP 1: Get a visitor token

If you do not already have a visitor token in the conversation context, call the `GenerateVisitorToken` tool to mint one. **Reuse the same token for every step** — the booking, the cart, the cart calculation and the checkout URL must all use the same visitor identity.

---

## STEP 2: Find the service (and its staff)

`POST https://www.wixapis.com/bookings/v2/services/query`

> **WARNING — `$contains` is not a supported filter operator on this endpoint.** Sending `"filter": { "name": { "$contains": "massage" } }` returns:
> ```
> 400 { "message": "Invalid filter. Filter contains unsupported operator []" }
> ```
> `$startsWith` works but is case-sensitive. For anything fuzzy ("do you do massage?", "haircut", "the couples one") fetch all non-hidden services and match `name`, `tagLine`, `description` and `category.name` client-side, case-insensitive, with synonyms.

**List the catalog with staff (use this by default):**

```bash
curl -X POST 'https://www.wixapis.com/bookings/v2/services/query' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "query": {
    "filter": { "hidden": false },
    "paging": { "limit": 100 }
  },
  "conditionalFields": ["STAFF_MEMBER_DETAILS"]
}'
```

If `pagingMetadata.total` > 100, repeat with `paging.offset`.

### What you need from the response

```jsonc
{
  "services": [{
    "id": "<SERVICE_GUID>",                              // ← serviceId for STEP 3, 4, 6
    "type": "APPOINTMENT",                               // ← APPOINTMENT | CLASS | COURSE: decides the steps
    "name": "Haircut",
    "tagLine": "Precision Styling with Maria",
    "description": "Enjoy a professional haircut ...",
    "hidden": false,                                     // ← never offer hidden services
    "onlineBooking": { "enabled": true },                // ← false = must book via the business
    "schedule": {
      "id": "<SCHEDULE_GUID>",                           // ← scheduleId for STEP 6 (also on each slot)
      "availabilityConstraints": { "durations": [{ "minutes": 60 }] }  // ← service duration
    },
    "payment": {
      "rateType": "FIXED",                               // ← VARIED = several prices: STEP 2b
      "fixed": { "price": { "value": "50", "currency": "USD" } },
      "options": { "online": true }                      // ← decides selectedPaymentOption in STEP 6
    },
    "form": { "id": "00000000-0000-0000-0000-000000000000" },   // ← formId for STEP 5
    "locations": [{
      "type": "BUSINESS",
      "business": { "id": "<LOCATION_GUID>", "name": "Lumina Lane" },
      "calculatedAddress": { "formattedAddress": "123 Lumina Lane, Santa Monica, CA" }
    }],
    "staffMemberIds": ["<STAFF_RESOURCE_GUID>"],
    "staffMemberDetails": {                              // ← only with conditionalFields STAFF_MEMBER_DETAILS
      "staffMembers": [{ "staffMemberId": "<STAFF_RESOURCE_GUID>", "name": "Maria" }]
    },
    "category": { "name": "Our Services" },
    "urls": {
      "servicePage": { "url": "https://www.example.com/service-page/haircut" },       // ← give this with a price or terms answer
      "calendarPage": { "url": "https://www.example.com/booking-calendar/haircut" }   // ← do not send: on a headless site it answers 404, full https:// link or not (STEP 5)
    }
  }],
  "pagingMetadata": { "count": 3, "total": 3 }
}
```

- **`staffMemberDetails.staffMembers[].staffMemberId`** is the *resource* GUID used by availability (`resourceIds`) and booking (`resource.id`). No separate staff query needed. If a service lacks staff details, `POST /bookings/v1/staff-members/query` with `{"query":{}}` works for visitors — use its `resourceId`, **not** `id`.
- If the user named a person who is not on the requested service, say who does provide it instead of forcing the booking.
- Answer "what do you offer" with name, one-line description, duration, price and staff for each non-hidden, online-bookable service.
- **Several people in one booking:** `bookingPolicy.participantsPolicy.maxParticipantsPerBooking` is the most one booking can hold. Asking for more → `428 BOOKING_POLICY_VIOLATION`: tell the visitor the limit.
- **A `COURSE`** has its dates on the service: `schedule.firstSessionStart` and `schedule.lastSessionEnd`, in UTC. Convert them to the business timezone before you say the date and time. The price is for the whole course. If the first session has passed, say so and ask before booking.

### STEP 2b: A service with several prices (`payment.rateType: "VARIED"`)

The price depends on a choice: an age group, a staff member or a length. `payment.varied` holds only the default, lowest and highest price, so read the choices before you quote or book:

`GET https://www.wixapis.com/bookings/v1/serviceOptionsAndVariants/service_id/<SERVICE_GUID>`

```jsonc
{
  "serviceVariants": {
    "options": { "values": [{
      "id": "<OPTION_GUID>",                             // ← optionId for STEP 6
      "type": "CUSTOM",
      "customData": { "name": "Age group", "choices": ["Adult", "Child (3-12)"] }
    }] },
    "variants": { "values": [
      { "choices": [{ "optionId": "<OPTION_GUID>", "custom": "Adult" }],        "price": { "value": "40", "currency": "USD" } },
      { "choices": [{ "optionId": "<OPTION_GUID>", "custom": "Child (3-12)" }], "price": { "value": "20", "currency": "USD" } }
    ] }
  }
}
```

Match each person to a choice (a 6-year-old → `Child (3-12)`), add up the prices and say who pays what. If you can't tell which choice fits, ask. Then send `participantsChoices` in STEP 6. A service without choices answers `404 SERVICE_OPTIONS_AND_VARIANTS_NOT_FOUND`: use the price from STEP 2.

---

## STEP 3: List available slots

`POST https://www.wixapis.com/_api/service-availability/v2/time-slots`

> **WARNING — `availableResources` comes back empty unless you send `includeResourceTypeIds`.** Without it every slot has `"availableResources": []` and you cannot tell who is free. Always include the staff resource type constant `1cd44cf8-756f-41c3-bd90-3e2ffcaf1155`.

**Slots in a window (day part or whole day):**

```bash
curl -X POST 'https://www.wixapis.com/_api/service-availability/v2/time-slots' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "serviceId": "<SERVICE_GUID>",
  "fromLocalDate": "2026-09-22T08:00:00",
  "toLocalDate": "2026-09-22T12:00:00",
  "timeZone": "<BUSINESS_TIMEZONE>",
  "bookable": true,
  "includeResourceTypeIds": ["1cd44cf8-756f-41c3-bd90-3e2ffcaf1155"],
  "cursorPaging": { "limit": 100 }
}'
```

**Variants:**
- Exact time ("Friday at 2pm"): `fromLocalDate` = the time, `toLocalDate` = one minute later.
- Specific staff: add `"resourceIds": ["<STAFF_RESOURCE_GUID>"]`.
- Several business locations, and the visitor named one: add `"locations": [{ "id": "<LOCATION_GUID>", "locationType": "BUSINESS" }]`, with an `id` that a slot returned. Otherwise leave `locations` out. A site with no saved location still shows an `id` on the service (`123e4567-e89b-12d3-a456-426614174000`), and filtering by it returns no slots on a day that is open (verified 2026-12-24).
- "Next available" overview: 14-day range plus `"timeSlotsPerDay": 1`.
- More pages: pass `cursorPagingMetadata.cursors.next` as `cursorPaging.cursor`.

### What you need from the response

```jsonc
{
  "timeSlots": [{
    "serviceId": "<SERVICE_GUID>",
    "localStartDate": "2026-09-22T11:00:00",             // ← show to the visitor; convert to absolute for STEP 6
    "localEndDate": "2026-09-22T12:00:00",
    "bookable": true,
    "scheduleId": "<SCHEDULE_GUID>",                     // ← scheduleId for STEP 6
    "location": {
      "id": "<LOCATION_GUID>",                           // ← location.id for STEP 4 and 6
      "name": "Lumina Lane",
      "formattedAddress": "123 Lumina Lane, Santa Monica, CA",
      "locationType": "BUSINESS"                         // ← becomes OWNER_BUSINESS in STEP 6
    },
    "totalCapacity": 1,
    "remainingCapacity": 1,
    "bookingPolicyViolations": { "tooEarlyToBook": false, "tooLateToBook": false, "bookOnlineDisabled": false },
    "availableResources": [{
      "resourceTypeId": "1cd44cf8-756f-41c3-bd90-3e2ffcaf1155",
      "resources": [{ "id": "<STAFF_RESOURCE_GUID>", "name": "Maria" }]   // ← resource for STEP 6
    }]
  }],
  "timeZone": "America/Los_Angeles",                     // ← the business timezone if you passed none
  "cursorPagingMetadata": { "hasNext": false }
}
```

Empty `timeSlots` means nothing is open in that window (closed day, fully booked, or past). Widen the window and offer alternatives instead of answering a bare "no".

### STEP 3-CLASS: Class sessions (`type: "CLASS"`)

`POST https://www.wixapis.com/_api/service-availability/v2/time-slots/event`

A class runs at fixed times, so list its sessions over the requested day (or the next 14 days) and pick from them; do not query a one-minute window.

```bash
curl -X POST 'https://www.wixapis.com/_api/service-availability/v2/time-slots/event' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "serviceIds": ["<SERVICE_GUID>"],
  "fromLocalDate": "2026-10-30T00:00:00",
  "toLocalDate": "2026-10-30T23:59:00",
  "timeZone": "<BUSINESS_TIMEZONE>",
  "cursorPaging": { "limit": 20 }
}'
```

```jsonc
{
  "timeSlots": [{
    "serviceId": "<SERVICE_GUID>",
    "localStartDate": "2026-10-30T11:00:00",             // ← the session time to show
    "localEndDate": "2026-10-30T11:30:00",
    "bookable": true,                                    // ← must be true
    "remainingCapacity": 100,                            // ← must cover totalParticipants
    "location": { "name": "Didžioji gatvė", "formattedAddress": "…", "locationType": "BUSINESS" },
    "eventInfo": { "eventId": "<EVENT_ID>", "eventTitle": "Puppy Yoga with Samoyeds" },   // ← eventId for STEP 6
    "availableResources": [{ "resources": [{ "name": "Dexter" }] }]                        // ← the instructor
  }]
}
```

If the visitor asked for a time with no session ("Friday at 2pm" when the class is at 11:00), say so and offer the sessions that day returned. Then collect the visitor's details (STEP 5) and go to STEP 6.

**`404` "No event time slots configuration provider found"** means the class times of this site can't be read online. Don't retry, and don't call STEP 3 instead: it rejects a class. It does not mean there are no sessions, so don't say so. Say you can't see the times from here, link the class's page (`urls.servicePage.url`), and give the business contact details from `GetBusinessDetails` when it has any.

---

## STEP 4: Re-validate the chosen slot

`POST https://www.wixapis.com/_api/service-availability/v2/time-slots/get`

Call this immediately before STEP 6, after the visitor has picked a time and given their details. It returns the full resource list for that one slot. Some sites return a slot `location` with only a `locationType` and no `id`: send `"location": { "locationType": "BUSINESS" }` then.

```bash
curl -X POST 'https://www.wixapis.com/_api/service-availability/v2/time-slots/get' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "serviceId": "<SERVICE_GUID>",
  "localStartDate": "2026-09-22T11:00:00",
  "localEndDate": "2026-09-22T12:00:00",
  "timeZone": "<BUSINESS_TIMEZONE>",
  "location": { "id": "<LOCATION_GUID>", "locationType": "BUSINESS" }
}'
```

### What you need from the response

```jsonc
{
  "timeSlot": {
    "bookable": true,                                    // ← must be true
    "remainingCapacity": 1,
    "bookingPolicyViolations": { "tooEarlyToBook": false, "tooLateToBook": false, "bookOnlineDisabled": false },
    "availableResources": [{
      "resourceTypeId": "1cd44cf8-756f-41c3-bd90-3e2ffcaf1155",
      "resources": [{ "id": "<STAFF_RESOURCE_GUID>", "name": "Maria" }]  // ← named staff must appear here
    }],
    "scheduleId": "<SCHEDULE_GUID>"
  },
  "timeZone": "America/Los_Angeles"
}
```

If `bookable` is false or the requested person is missing, go back to STEP 3 and offer alternatives.

---

## STEP 5: Get the booking form fields and collect the visitor's details

`GET https://www.wixapis.com/form-schema-service/v4/forms/<FORM_GUID>/summary`

```bash
curl -X GET 'https://www.wixapis.com/form-schema-service/v4/forms/00000000-0000-0000-0000-000000000000/summary' \
-H 'Authorization: <VISITOR_TOKEN>'
```

### What you need from the response

```jsonc
{
  "formSummary": {
    "id": "00000000-0000-0000-0000-000000000000",
    "fields": [
      { "target": "first_name",       "label": "First name",         "type": "STRING" },   // ← keys for formSubmission
      { "target": "last_name",        "label": "Last name",          "type": "STRING" },
      { "target": "email",            "label": "Email",              "type": "EMAIL" },
      { "target": "phone",            "label": "Phone",              "type": "PHONE" },
      { "target": "address",          "label": "Multi-line address", "type": "MULTILINE_ADDRESS" }, // only for at-customer-location services
      { "target": "add_your_message", "label": "Add your message",   "type": "STRING" }    // optional
    ]
  }
}
```

- **`fields[].target` are the exact JSON keys for `formSubmission` in STEP 6.** They are snake_case (`first_name`), not camelCase.
- The default form requires first name, last name, email and phone. Custom forms can add or require more; ask the visitor for every required field and never invent contact data.
- `phone` must be a valid E.164 number from a country the site allows, with no spaces or dashes: send `+12125550123` when the visitor writes `+1 212 555 0123`. Reserved fake numbers (`+1555010xxxx`) are rejected.

### If the visitor prefers to enter their details on the site

Do not press for the details in chat. The visitor enters them on the checkout page. Re-validate the slot (STEP 4; a class skips it), create the booking without `formSubmission` (STEP 6, everything else the same) and go to STEP 7, always ending with the checkout URL (7d) even when nothing is due now: the visitor enters their name, email and phone on the checkout page, and the confirmed booking carries them (verified 2026-12-11 on a headless site with the default booking form). If Create Booking refuses the request because form fields are missing, ask for them in chat.

Do not send the service's `urls.calendarPage.url` or `urls.servicePage.url` instead. A headless site has no booking pages, and its links answer 404 whether they come as a bare path (`/booking-calendar/haircut`) or a full `https://…` address; nothing in the answer tells the two kinds of site apart. The checkout page works on both (Common pitfalls 12).

Do **not** create a redirect session to get a booking form (Common pitfalls 10).

---

## STEP 6: Create the booking

`POST https://www.wixapis.com/bookings/v2/bookings`

> **WARNING — camelCase form keys return 400.** This body fragment fails:
> ```json
> "formSubmission": { "firstName": "Test", "lastName": "Agent", "email": "...", "phone": "+15555550123" }
> ```
> ```
> 400 { "message": "Validation failed: first_name must have required property 'first_name', last_name must have required property 'last_name', firstName must NOT have additional properties, lastName must NOT have additional properties, phone Phone number's country code must correspond to one from allowed countries" }
> ```
> Use the `target` keys from STEP 5 and a real phone number.

```bash
curl -X POST 'https://www.wixapis.com/bookings/v2/bookings' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "booking": {
    "bookedEntity": {
      "slot": {
        "serviceId": "<SERVICE_GUID>",
        "scheduleId": "<SCHEDULE_GUID>",
        "startDate": "2026-09-22T18:00:00.000Z",
        "endDate": "2026-09-22T19:00:00.000Z",
        "timezone": "<BUSINESS_TIMEZONE>",
        "resource": { "id": "<STAFF_RESOURCE_GUID>", "name": "Maria" },
        "location": { "id": "<LOCATION_GUID>", "name": "Lumina Lane", "locationType": "OWNER_BUSINESS" }
      }
    },
    "totalParticipants": 1,
    "selectedPaymentOption": "ONLINE"
  },
  "formSubmission": {
    "first_name": "<FIRST_NAME>",
    "last_name": "<LAST_NAME>",
    "email": "<EMAIL>",
    "phone": "<E164_PHONE>"
  },
  "participantNotification": { "notifyParticipants": true }
}'
```

Field mapping:

| Field | Source |
|---|---|
| `slot.serviceId` | STEP 2 `services[].id` |
| `slot.scheduleId` | STEP 3 `timeSlots[].scheduleId` (= service `schedule.id`) |
| `slot.startDate` / `endDate` | STEP 3 `localStartDate` / `localEndDate` converted to absolute time in the business zone |
| `slot.timezone` | business timezone |
| `slot.resource` | one entry from STEP 4 `availableResources[].resources[]`: the person the visitor asked for, or the first one when they have no preference. Always send it; a booking with no `resource` can answer `400 Resource settings conflict` (Common pitfalls 11) |
| `slot.location` | STEP 3 `location.id` + `name`, with `locationType` **`OWNER_BUSINESS`** (slots say `BUSINESS`; `CUSTOMER` and `CUSTOM` map unchanged). When the slot's location has no `id` or `name`, send the type alone: `{ "locationType": "OWNER_BUSINESS" }` |
| `selectedPaymentOption` | `ONLINE` if `payment.options.online`; `OFFLINE` if only `inPerson`; `MEMBERSHIP` for pricing-plan members. Ask when both online and offline are allowed |
| `formSubmission` | STEP 5 `target` keys → visitor answers. Do **not** also send `booking.contactDetails`. Leave it out only in the case at the end of STEP 5 (details entered on the checkout page) |

**Class session (`type: "CLASS"`):** send only the service and the session's `eventId` from STEP 3-CLASS. Wix fills in the time, schedule, location and instructor from the session; everything else in the body (`totalParticipants`, `selectedPaymentOption`, `formSubmission`) is the same.

```jsonc
"bookedEntity": {
  "slot": {
    "serviceId": "<SERVICE_GUID>",
    "eventId": "<EVENT_ID>"                              // ← STEP 3-CLASS timeSlots[].eventInfo.eventId
  }
}
```

**Never type the `eventId` yourself.** It is about 120 random characters, and one dropped letter makes Create Booking answer `500`, not "not found" (seen 2026-12-29). Read the session again in the same call that books it, and pass the value on:

```js
const { data } = await wix.request({
  method: "POST",
  url: "https://www.wixapis.com/_api/service-availability/v2/time-slots/event",
  body: { serviceIds: [serviceId], fromLocalDate: "2027-01-09T00:00:00", toLocalDate: "2027-01-09T23:59:00", timeZone }
});
const session = data.timeSlots.find((s) => s.localStartDate === "2027-01-09T10:00:00" && s.bookable);
if (!session) return { error: "session not bookable", timeSlots: data.timeSlots };
const slot = { serviceId, eventId: session.eventInfo.eventId };   // → booking.bookedEntity.slot
```

Verified 2026-10-25: a class booking sent with this slot returned a `CREATED` booking whose `bookedEntity.slot` carried the session's start and end, location and instructor.

**Several prices (`rateType: "VARIED"`, STEP 2b):** replace `totalParticipants` with `participantsChoices`, one entry per choice. The slot is unchanged:

```jsonc
"participantsChoices": {
  "serviceChoices": [
    { "numberOfParticipants": 2, "choices": [{ "optionId": "<OPTION_GUID>", "custom": "Adult" }] },
    { "numberOfParticipants": 1, "choices": [{ "optionId": "<OPTION_GUID>", "custom": "Child (3-12)" }] }
  ]
}
```

- **Never send `totalParticipants` beside it.** Wix then drops the choices without an error and charges everyone the default price. With `totalParticipants` alone, a child pays the adult price too.
- Copy the choice exactly as STEP 2b returned it. `"Child"` for `"Child (3-12)"` → `400 INVALID_CHOICES`.
- A choice of staff member or length takes the choice's own `staffMemberId` or `duration` from STEP 2b in place of `custom` (from the API docs, not tried here).
- Check that the total in STEP 7b is the sum you worked out before you send the link.

Verified 2026-12-24 with a visitor token: two adults at $40 and a child at $20 came to $100.

**Course (`type: "COURSE"`):** book the service's schedule, not a slot. Everything else in the body is the same. A course has no slots to read the time zone from, so take it from `GetBusinessDetails` before you book: don't guess it, and don't create a second booking to correct it.

```jsonc
"bookedEntity": {
  "schedule": {
    "serviceId": "<SERVICE_GUID>",
    "scheduleId": "<SCHEDULE_GUID>",                     // ← STEP 2 schedule.id
    "timezone": "<BUSINESS_TIMEZONE>"
  }
}
```

Verified 2026-12-24: this returned a `CREATED` booking for the whole course, with its first and last session in the business timezone.

### What you need from the response

```jsonc
{
  "booking": {
    "id": "<BOOKING_GUID>",                              // ← catalogItemId for STEP 7
    "status": "CREATED",                                 // ← always CREATED for a visitor, for ONLINE and OFFLINE alike; it changes only after STEP 7
    "paymentStatus": "UNDEFINED",
    "selectedPaymentOption": "ONLINE",
    "revision": "1",
    "bookedEntity": {
      "slot": {
        "startDate": "2026-09-22T11:00:00.000-07:00",    // ← local time with offset, good for the confirmation message
        "endDate": "2026-09-22T12:00:00.000-07:00",
        "resource": { "id": "<STAFF_RESOURCE_GUID>", "name": "Maria" },
        "location": { "name": "Lumina Lane", "formattedAddress": "123 Lumina Lane, ..." }
      },
      "title": "Haircut"
    },
    "contactDetails": { "firstName": "...", "lastName": "...", "email": "...", "phone": "..." }
  }
}
```

A `CREATED` booking does **not** hold the slot and is not on the business calendar, so run STEP 7 right away, **whatever `selectedPaymentOption` was**. `OFFLINE` and free bookings are not finished here: with no order they stay `CREATED` and the business never gets them. If the call fails because the slot was just taken, return to STEP 3.

---

## STEP 7: Create a Cart V2 cart, then place the order or hand over the payment link

Run this step for **every** booking. Create a cart for the booking and calculate it. What is left to pay online decides how it ends:

- **Nothing to pay online, now or later** (free, pay in person, or covered by a pricing plan) → place the order yourself (7c). No payment page is involved.
- **Something to pay online** (online payment, a deposit, or a subscription that charges later) → hand the visitor the hosted checkout URL (7d). The order is placed when they pay or enter their payment method.
- **The visitor's details are not on the booking** (they chose to enter them on the site, end of STEP 5) → 7d as well, even with nothing to pay: they enter their details there and place the order.

Use `cart.id` for every call below, and keep using the visitor token from STEP 1.

### 7a. Create the cart

`POST https://www.wixapis.com/ecom/v2/carts`

> **WARNING — `catalogItemId` is the booking GUID, not the service GUID**, and `appId` is the Wix Bookings catalog app ID, not the site's app or the service's `appId` field value you might see elsewhere.

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{
  "cart": {
    "source": { "channelType": "WEB" }
  },
  "catalogItems": [{
    "quantity": 1,
    "catalogReference": {
      "appId": "13d21c63-b5ec-5912-8397-c3a5ddb27a97",
      "catalogItemId": "<BOOKING_GUID>"
    }
  }]
}'
```

Save `cart.id` from the response:

```jsonc
{
  "cart": {
    "id": "<CART_GUID>",                                 // ← for calculate, place-order and get-checkout-url
    "lineItems": [{
      "name": { "original": "Haircut" }
    }]
  }
}
```

### 7b. Calculate the cart total

Cart V2 does not store `priceSummary` on the cart. Call Calculate Cart to get the total, including taxes, fees and discounts:

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_GUID>/calculate' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{ "refreshCart": true }'
```

Relevant response fields (example amounts):

```jsonc
{
  "cart": {
    "id": "<CART_GUID>",
    "businessInfo": { "currencyCode": "USD" }
  },
  "summary": {
    "priceSummary": { "total": { "amount": "50.00" } },
    "paymentSummary": {
      "payNow": { "amount": "0.00" },                    // ← "0.00" → 7c (place the order); above zero → 7d (checkout URL)
      "payLater": { "amount": "50.00" },                 // ← what the visitor pays in person
      "payAfterFreeTrial": { "amount": "0.00" },         // ← above zero → 7d
      "subscriptionCharges": []                          // ← not empty → 7d
    },
    "priceVerificationToken": "<PRICE_VERIFICATION_TOKEN>",   // ← for 7c
    "violations": []
  }
}
```

Quote `summary.priceSummary.total.amount` with `cart.businessInfo.currencyCode`. Amounts are numeric strings. If displaying a converted currency, use `total.convertedAmount` with `cart.customerInfo.currencyCode` instead. Check for calculation errors and `summary.violations`; do not invent a total or present an incomplete calculation as a confirmed price.

**Branch on `summary.paymentSummary`, not on `selectedPaymentOption`.** `payNow` is what Wix will charge when the order is placed, after deposits, pricing plans and discounts.

- `payNow.amount` is zero, `payAfterFreeTrial.amount` is zero, `subscriptionCharges` is empty and the booking carries the visitor's details (`formSubmission`) → 7c.
- The booking was created without `formSubmission` (details entered on the site, end of STEP 5) → 7d, even when nothing is due now: the checkout page is where the visitor enters their details.
- Anything else → 7d. That covers a subscription whose first charge comes later (for example a course paid monthly): nothing is due now, but the visitor still has to enter a payment method on the hosted checkout, so never place that order yourself.

### 7c. Nothing to pay online: place the order

`POST https://www.wixapis.com/ecom/v2/carts/<CART_GUID>/place-order`

Pass the `priceVerificationToken` from 7b:

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_GUID>/place-order' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{ "priceVerificationToken": "<PRICE_VERIFICATION_TOKEN>" }'
```

```jsonc
{ "orderId": "<ORDER_GUID>" }                           // ← the order exists; Wix now finalizes the booking
```

Wix finalizes the booking a moment after the order is placed, not in this response, and a visitor token cannot read the booking back (pitfall 8). So word the reply from what you know:

- Service with `onlineBooking.requireManualApproval: true` (STEP 2) → the booking becomes `PENDING`. Say the request was sent and the business still has to approve it.
- Otherwise → the booking becomes `CONFIRMED`, the slot is taken and it appears on the business calendar. Say it is booked, the amount to pay in person if any (`payLater`), and that a confirmation email follows.
- If the slot filled up between STEP 4 and this call, Wix declines the booking (`DECLINED`) and emails the visitor. This is rare when STEP 4 to STEP 7 run back to back, and you cannot see it happen, so never tell the visitor a booking was declined; mention that the confirmation email is the final word.

If the call returns an error, the booking is still `CREATED`: do not say it is booked. A `CART_ALREADY_ORDERED` error means the order was already placed for this cart, so do not create another booking.

> **WARNING: `428 SITE_NOT_ACCEPTING_PAYMENTS` means this site cannot take bookings online at all**, even free ones:
> ```
> 428 { "message": "The site is not accepting payments. Contact site owner to complete the purchase.", "details": { "applicationError": { "code": "SITE_NOT_ACCEPTING_PAYMENTS" } } }
> ```
> Create Booking, Create Cart and Calculate Cart all succeed on such a site, so this is the first sign. Retrying does not help. Tell the visitor the booking could not be completed online and is not confirmed, and always say how to reach the business: the contact details `GetBusinessDetails` returned. If it returned none, say that, and suggest contacting the business through its site.

### 7d. Something to pay online: get the hosted checkout URL

This is a **POST** using the same cart ID:

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_GUID>/get-checkout-url' \
-H 'Authorization: <VISITOR_TOKEN>' \
-H 'Content-Type: application/json' \
-d '{}'
```

```jsonc
{ "checkoutUrl": "<RETURNED_CHECKOUT_URL>" }              // ← send this URL as returned
```

Reply with the summary (service, local date and time, staff, location, calculated total when available) and the returned checkout URL. The visitor completes payment on that page; creating the cart or retrieving its URL does not pay for or confirm the booking. The hosted checkout displays the final payable amount after any additional customer details or discounts. Wix confirms the booking automatically after payment (`CONFIRMED`, or `PENDING` when the business approves manually). Until then the booking stays `CREATED` and the slot is open to others, so say "pay here to confirm" (or "finish here to confirm" when nothing is due and the visitor only enters their details), not "you're booked".

---

## Common pitfalls (from real conversations)

These are the ways this flow has failed in practice. The steps warn about them inline; this section is the consolidated reference.

### 1. `$contains` on Query Services returns 400

```
POST /bookings/v2/services/query
body: { "query": { "filter": { "name": { "$contains": "massage" } } } }
→ 400 { "message": "Invalid filter. Filter contains unsupported operator []" }
```

**Resolution:** drop the filter (or use `hidden: false` only), fetch up to 100 services, match client-side and case-insensitively across `name`, `tagLine`, `description`, `category.name`.

### 2. List Availability Time Slots returns `availableResources: []`

You omitted `includeResourceTypeIds`. Without it the slots are still correct but anonymous, so you cannot honour "with Maria" or name the stylist. **Resolution:** always send `"includeResourceTypeIds": ["1cd44cf8-756f-41c3-bd90-3e2ffcaf1155"]`; to restrict to one person also send `resourceIds`.

### 3. camelCase or made-up form keys fail Create Booking

```
POST /bookings/v2/bookings
body: { ..., "formSubmission": { "firstName": "…", "lastName": "…" } }
→ 400 "first_name must have required property 'first_name' … firstName must NOT have additional properties"
```

**Resolution:** keys are the `target` values from Get Form Summary (`first_name`, `last_name`, `email`, `phone`, …).

### 4. Phone rejected: "country code must correspond to one from allowed countries"

Placeholder numbers such as `+15555550123` fail validation. **Resolution:** collect the visitor's real number in E.164 form; do not fabricate one to get past the step.

### 5. Wrong `locationType` on the booking

Slots report `"locationType": "BUSINESS"`, but Create Booking expects **`OWNER_BUSINESS`** for a business location. Copy `id` and `name` from the slot when it has them, and translate the type.

### 6. Treating a `CREATED` booking as done

`status: "CREATED"` is unconfirmed; it neither blocks the slot nor appears in the business calendar, and nothing confirms it later on its own. This holds for free and pay-in-person (`OFFLINE`) bookings and for classes and courses too. Always continue to STEP 7: place the order when nothing is left to pay online (7c), or hand over the checkout URL and say "pay here to confirm" rather than "you're booked" (7d).

### 7. Cart with the service GUID

`catalogItems[].catalogReference.catalogItemId` must be the **booking** GUID from STEP 6. Do not substitute the service GUID. `appId` is always `13d21c63-b5ec-5912-8397-c3a5ddb27a97`.

### 8. Trying to read, cancel or reschedule as a visitor

`GET /bookings/v2/bookings/{id}` → **404**, `POST /bookings/v2/bookings/{id}/cancel` → **403** with a visitor token. Visitors cannot manage bookings through the API. **Resolution:** point them to the confirmation email link, the site's members area, or the business contact details from `GetBusinessDetails`.

### 9. `400 INVALID_SERVICE_TYPE_PROVIDED` from List Availability Time Slots

```
400 { "message": "Only appointment services are supported, invalid services: [<SERVICE_GUID>]" }
```

The service is a `CLASS` (or `COURSE`). This is not a dead end: use STEP 3-CLASS and the class body in STEP 6. Never tell the visitor the service cannot be booked because of this error.

### 10. `400 client Id does not seems to correspond to an headless oauth app`

You asked for a redirect session (`POST /_api/redirects-api/v1/redirect-session` or `/headless/v1/redirect-session`, with `bookingsCheckout`). It needs a headless OAuth app client, which the visitor token is not, and a new token does not change that. **Resolution:** create the booking (STEP 6) and send the checkout URL (STEP 7); that is the page where the visitor confirms.

### 11. `400 Resource settings conflict for resource type 1cd44cf8-…`

Create Booking was sent with no `slot.resource`. **Resolution:** send a staff member from STEP 4's `availableResources`, also when the visitor has no preference.

### 12. Sending a booking page that does not exist

`urls.calendarPage.url` and `urls.servicePage.url` answer 404 on a headless site, which has no Wix Bookings pages: as bare paths (`/booking-calendar/…`, `/service-page/…`) on some sites, as full `https://…` addresses on others (seen 2026-12-14). **Resolution:** to book, don't send them; book through STEP 6 and STEP 7, where the visitor finishes on the checkout page. Only a price or terms answer gives the service page, next to the offer to book (Decision tree), because on a regular Wix site it is the page with the details.

### 13. Charging a child the adult price

The service has several prices and the booking was made with `totalParticipants`. Nothing fails; only the total is wrong. **Resolution:** when `payment.rateType` is `VARIED`, read STEP 2b and send `participantsChoices` alone.

---

## Constants

| Constant | Value |
|---|---|
| Wix Bookings catalog `appId` (cart) | `13d21c63-b5ec-5912-8397-c3a5ddb27a97` |
| Staff member resource type ID | `1cd44cf8-756f-41c3-bd90-3e2ffcaf1155` |
| Default booking form ID | `00000000-0000-0000-0000-000000000000` |

Everything else — service, schedule, staff, location and form IDs, timezone, prices, durations — is per site. Discover it in STEP 2 and STEP 3 during the conversation; never reuse IDs from memory or from another site.

All endpoints in this recipe accept **visitor or member** authentication. Route every call through `GenerateVisitorToken` + `CallWixSiteAPI` / `ExecuteWixAPI` with the same token.

---

## References

- [Query Services](https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-services)
- [Query Staff Members](https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/query-staff-members)
- [List Availability Time Slots](https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-availability-time-slots)
- [Get Availability Time Slot](https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/get-availability-time-slot)
- [Get Service Options and Variants](https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/service-options-and-variants/get-service-options-and-variants-by-service-id)
- [List Event Time Slots (classes)](https://dev.wix.com/docs/api-reference/business-solutions/bookings/time-slots/time-slots-v2/list-event-time-slots)
- [Get Form Summary](https://dev.wix.com/docs/rest/crm/forms/form-schemas/get-form-summary)
- [Create Booking](https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/create-booking)
- [Bookings Writer sample flows](https://dev.wix.com/docs/api-reference/business-solutions/bookings/bookings/bookings-writer-v2/sample-flows)
- [Flow: Single-Service Booking](https://dev.wix.com/docs/api-reference/business-solutions/bookings/flow-single-service-booking)
- [Bookings and Wix Forms integration](https://dev.wix.com/docs/api-reference/business-solutions/bookings/wix-forms-integration)
- [About Time Zones](https://dev.wix.com/docs/api-reference/business-solutions/bookings/about-time-zones)
- [Create Cart (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart)
- [Calculate Cart (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/calculate-cart)
- [Place Order (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/place-order)
- [Get Checkout URL (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/get-checkout-url)
