---
name: "Attend an Event"
description: End-to-end visitor flow for Wix Events — answer "what's on / which events are free", give date, place and ticket prices, RSVP yes or no to a free event, answer a visitor who wants to cancel or change an RSVP, send the visitor to the event's page to buy paid tickets, and produce calendar links, through Query Events, Query Available Tickets and Create RSVP. Includes the wrapped-body rules and the 400/403 texts you get when you guess.
---
# RECIPE: Attend an Event

## When to use this recipe

- "What's happening next month?" / "Which events are free?" / "Show me only the Community events"
- "Tell me about the retreat: when, where, how much?"
- "I'd like to come to Open Studio Night, I'm Dana Cohen…" (RSVP yes) / "I won't be coming" from a visitor who has not answered yet (RSVP no)
- "Cancel my registration" / "I said yes but can't make it now" (STEP 6: it cannot be done from the chat)
- "Get me 2 Early Bird tickets" / "Are there tickets left?"
- "Add it to my calendar"

## Inputs you need

| Input | How to get it |
|---|---|
| Visitor token | STEP 1 |
| Event `id`, `slug`, `registration.initialType` (`RSVP` or `TICKETING`), dates, location, categories, calendar links | STEP 2 |
| Ticket definition `id`s and prices (ticketed events) | STEP 3 |
| Guest first name, last name, email (RSVP) — the form is built in, do not invent extra fields | Ask the visitor |
| The event's page on the site, `eventPageUrl.base` + `eventPageUrl.path` (paid tickets) | STEP 2, with the `URLS` fieldset |

## Decision tree

- **"What's on?" / "Which are free?"** → STEP 1 + STEP 2. Free = `registration.initialType === "RSVP"`.
- **"Only the <category> events"** → STEP 2 with `fields: ["CATEGORIES"]`, filter client-side on `categories.categories[].name`.
- **"Tell me about X / how much are tickets?"** → STEP 2 + STEP 3 (ticketed only).
- **"I'll come" / "I can't come" (free event)** → STEP 2 → STEP 4. `status: "YES"`; `"NO"` only when `registration.rsvp.responseType === "YES_AND_NO"`.
- **"Cancel my registration" / "I said yes but can't come now"** → STEP 6: answer without an RSVP call. A visitor cannot look up, cancel or change an RSVP through the API.
- **"Get me N tickets"** → STEP 2 → STEP 3 → STEP 5: quote the ticket types and prices, and send the visitor to the event's page to buy. Do not reserve tickets for them (STEP 5 says why). No `eventPageUrl` → the site has no event page (STEP 5).
- **"Add to calendar"** → STEP 2: `calendarUrls.google` / `calendarUrls.ics`.

---

## Date and time rules

- `dateAndTimeSettings.formatted.dateAndTime` is already a human string in the event's timezone (e.g. `October 24, 2026, 9:00 AM – 1:30 PM GMT+3`) — quote it as is.
- `dateAndTimeSettings.startDate` is UTC; use it only for sorting and for "next month" arithmetic in the business timezone (`GetBusinessDetails` → `timeZone`).
- Never list past events: filter `status` to `UPCOMING`/`STARTED`.

---

## STEP 1: Get a visitor token

`GenerateVisitorToken` once; reuse it.

The `curl` examples show the HTTP call only. Through the MCP, pass the token as the tool's `visitorToken` argument, exactly as `GenerateVisitorToken` returned it. Never put it in code or in an `Authorization` header: inside `ExecuteWixAPI` use `wix.request({ method, url, body })`, which attaches it.

---

## STEP 2: List or find events

`POST https://www.wixapis.com/events/v3/events/query`

```bash
curl -X POST 'https://www.wixapis.com/events/v3/events/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "query": {
    "filter": { "status": { "$in": ["UPCOMING", "STARTED"] } },
    "sort": [{ "fieldName": "dateAndTimeSettings.startDate", "order": "ASC" }],
    "paging": { "limit": 100 }
  },
  "fields": ["DETAILS", "TEXTS", "REGISTRATION", "URLS", "CATEGORIES"]
}'
```

Filtering by `slug` in the query returned nothing on this site — fetch the upcoming list and match `slug`/`title` client-side.

- Whether the visitor can register is `registration.status`: `OPEN_RSVP` or `OPEN_TICKETS` is open. Ignore `registration.tickets.soldOut` on an RSVP event: it reads `true` while RSVP is open.
- The address to quote is `location.address.formattedAddress`.

```jsonc
{ "events": [{
  "id": "2fd1a358-…",                                        // ← eventId for STEP 3, 4
  "slug": "half-day-clarity-retreat",
  "eventPageUrl": { "base": "https://<site>", "path": "/event-details/half-day-clarity-retreat" },  // ← base + path is the page to buy tickets on (STEP 5)
  "title": "Half-Day Clarity Retreat",
  "shortDescription": "…",
  "status": "UPCOMING",
  "dateAndTimeSettings": { "startDate": "2026-10-24T06:00:00Z", "timeZoneId": "Asia/Jerusalem",
                           "formatted": { "dateAndTime": "October 24, 2026, 9:00 AM – 1:30 PM GMT+3" } },
  "location": { "name": "Clearspace Studio", "type": "VENUE",
                "address": { "formattedAddress": "250 Broadway, New York, NY 10007, USA", "city": "New York", "country": "US" } },   // the field is formattedAddress, not formatted
  "registration": { "initialType": "TICKETING", "status": "OPEN_TICKETS",   // RSVP → "OPEN_RSVP"
                    "rsvp": { "responseType": "YES_ONLY" },
                    "tickets": { "soldOut": false } },              // about tickets only: an RSVP event can read soldOut: true with RSVP open
  "categories": { "categories": [{ "id": "…", "name": "Retreats" }] },     // only with CATEGORIES
  "calendarUrls": { "google": "https://…", "ics": "https://…" }             // only with URLS
}] }
```

---

## STEP 3: Ticket types and prices (ticketed events)

`POST https://www.wixapis.com/events/v1/checkout/available-tickets/query` — the **visitor-public** read. `ticket-definitions` endpoints are management-only and 403 the visitor.

```bash
curl -X POST 'https://www.wixapis.com/events/v1/checkout/available-tickets/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "filter": { "eventId": "<EVENT_GUID>" }, "limit": 20 }'
```

```jsonc
{ "definitions": [{
  "id": "b1ac0577-…",                              // ← the ticket type
  "name": "Early Bird", "description": "Book before October 10.",
  "price": { "amount": "290.00", "currency": "ILS", "value": "290.00" },
  "free": false,
  "limitPerCheckout": 6,                           // max per order
  "saleStatus": "SALE_STARTED"                     // SALE_STARTED | SALE_SCHEDULED | SALE_ENDED
}] }
```

Remaining stock is **not** exposed to visitors — answer "on sale" / "sale ended", never a count. Empty `definitions` with `saleStatus` missing means sold out or not yet on sale.

---

## STEP 4: RSVP to a free event

`POST https://www.wixapis.com/events/v2/rsvps` — body **must be wrapped in `rsvp`**.

```bash
curl -X POST 'https://www.wixapis.com/events/v2/rsvps' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "rsvp": { "eventId": "<EVENT_GUID>", "firstName": "Dana", "lastName": "Cohen", "email": "dana@example.com", "status": "YES" } }'
```

→ `{ "rsvp": { "id": "…", "revision": "1", "eventId": "…", "status": "YES" }, "calendarLinks": { "google": "…", "ics": "…" } }`. The answer does not repeat the guest's details. Tell the visitor a confirmation email is on its way, and offer the `calendarLinks`. Use `"status": "NO"` only when the event's `rsvp.responseType` is `YES_AND_NO`.

Each call creates a new RSVP: a second call with the same email does not replace the first (STEP 6).

---

## STEP 5: Paid tickets: send the visitor to the event's page

Tickets are bought on the site. Give the visitor the event's page, `eventPageUrl.base` + `eventPageUrl.path` from STEP 2 (for example `https://<site>/event-details/half-day-clarity-retreat`), together with the ticket types and prices from STEP 3. They choose the tickets and pay there.

Do **not** reserve tickets for the visitor (`POST /events/v1/ticket-reservations`). A reservation holds the tickets for about 20 minutes, and the only way to hand it to the visitor was a redirect session (`POST /_api/redirects-api/v1/redirect-session` with `eventsCheckout`). That call needs a headless OAuth app client, which the visitor token is not, and answers `400 client Id does not seems to correspond to an headless oauth app`. A reservation the visitor cannot pay for only takes tickets off sale. Never hand-build `/event-details/<slug>/ticket-form`, and never call the legacy `POST /events/v1/checkout` to pay inline.

If `eventPageUrl` is missing, check that STEP 2 asked for `"URLS"` in `fields`. If it did, the site has no event pages (a headless site whose own frontend sells no tickets; verified 2026-12-14: `/event-details/<slug>` answers 404 there). Tickets cannot be bought through this chat then. Give the visitor the ticket types and prices, and the business's contact details from `GetBusinessDetails` to buy them. Do not reserve tickets and do not build a page address.

---

## STEP 6: Cancel or change an RSVP

A visitor cannot, and there is nothing to look up first. Make no RSVP call for this request and do not search the API reference for another way: there is none for a visitor.

- Query RSVPs and Search RSVPs answer the visitor token `403 WIX_EVENTS.READ_RSVP permission required` (verified 2026-12-22), so the visitor's registration cannot be found.
- Delete RSVP and Update RSVP answer `403 WIX_EVENTS.MANAGE_RSVP permission required`.
- A new RSVP with `"status": "NO"` does not cancel an earlier `YES`: both stay on the guest list (verified 2026-12-14).

Tell the visitor you could not cancel it from the chat, and that the organiser can remove them: give the business's contact details from `GetBusinessDetails`. Do not create a `NO` RSVP to stand in for a cancellation.

`GetBusinessDetails` is one of the site MCP's tools and takes no arguments. Its answer holds a `Site details` object (verified 2026-12-22):

```jsonc
{ "timeZone": "America/New_York", "phone": "+1 212-555-0100", "siteDisplayName": "…" }   // a contact field the owner left empty is absent
```

When it holds no contact field, say you have no contact details for the organiser; don't make one up.

---

## Common errors and how to avoid them

### 1. `403 WIX_EVENTS.MANAGE_RSVP permission required` or `403 WIX_EVENTS.READ_RSVP permission required`

You tried to delete, update, query or search an RSVP. A visitor cannot: see STEP 6. (Both `ExecuteWixAPI` and `CallWixSiteAPI` return the API's real status and message; verified 2026-12-22: the same status and error body came back through each.)

### 2. `400 rsvp.firstName must not be empty`

You sent a flat body. Wrap it: `{ "rsvp": { … } }`.

### 3. `POST /events/v1/tickets/available/query` → 404

The visitor read is `POST /events/v1/checkout/available-tickets/query`. Docs search "available tickets" lists it as *Query Available Tickets*.

### 4. `400 client Id does not seems to correspond to an headless oauth app`

You asked for a redirect session to a ticket checkout. The visitor token cannot create one, so do not reserve tickets either. Send the visitor to the event's page (STEP 5).

### 5. Query by `slug` returns `events: []`

Query the upcoming list and match client-side.

### 6. Listing categories through `/events/v1/categories`

Management-only. Request `fields: ["CATEGORIES"]` on the event query and read `categories.categories[].name`.

---

## Constants

| Constant | Value |
|---|---|
| Wix Events app id | `140603ad-af8d-84a5-2c80-a0f60cb47351` |
| Events query fields | `["DETAILS", "TEXTS", "REGISTRATION", "URLS", "CATEGORIES"]` |

---

## References

- [Query Events (V3)](https://dev.wix.com/docs/api-reference/business-solutions/events/event-management/events-v3/query-events)
- [Query Available Tickets](https://dev.wix.com/docs/api-reference/business-solutions/events/registration/ticketing/orders/query-available-tickets)
- [Create RSVP (V2)](https://dev.wix.com/docs/api-reference/business-solutions/events/registration/rsvp-v2/create-rsvp)
- [Event object: `eventPageUrl`](https://dev.wix.com/docs/api-reference/business-solutions/events/event-management/events-v3/event-object)
