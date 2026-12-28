---
name: "Setup Rentals"
description: Initializes a Wix Rentals backend — creates a resource type, the bookable resources (rooms, vehicles, equipment), and the rental services carrying serviceResources plus a duration range so customers pick their own length in hours or days. Rentals has no APIs of its own; it is Services V2 with rentals-specific field values. Specifies the *how* (calls + format); how many resources and services, their ranges and prices come from the request.
---
**RECIPE**: Business Recipe – Initial Setup for Wix Rentals (Services V2 + Resources V2)

> **Standard call shape (every curl below).** The `<AUTH>` placeholder is shorthand for `Authorization: Bearer <TOKEN>` only. Body-bearing requests also need `Content-Type: application/json`.

A concise checklist for turning a freshly provisioned Wix site with the **Wix Rentals** app installed into a populated catalog of rentable resources.
**Notice** that this recipe is **NOT** meant for coding purposes and is **ONLY** meant for initial Rentals backend setup. (The frontend read/booking contract is the sibling recipe `how-to-code-rentals.md`.)

> **This recipe is the *how*, not the *what*.** What to seed — how many resource types and resources, how many services, whether they are hourly or daily, their duration ranges and prices — is determined by the request you're fulfilling. This recipe only specifies the calls and the request format; it does not decide quantities.

> **⚠️ Wix Rentals has NO APIs of its own.** It runs on the **Wix Bookings** APIs with rentals-specific field values, so a rental offering is a Bookings *service* and a reservation is a Bookings *booking*. There is no `@wix/rentals` package and no `/rentals/` REST namespace — do not go looking for one, and do not report rentals as "not supported headlessly".
>
> **The Wix Rentals doc set is four pages** — this recipe is distilled from them, and they are where to go when a task falls outside the common path:
> - [About Wix Rentals](https://dev.wix.com/docs/api-reference/business-solutions/rentals/introduction.md) — the model, the app id, and the constraints
> - [Wix Rentals and the Bookings APIs](https://dev.wix.com/docs/api-reference/business-solutions/rentals/wix-rentals-and-the-bookings-apis.md) — each rentals concept mapped to its Bookings API
> - [About Wix Rentals Availability](https://dev.wix.com/docs/api-reference/business-solutions/rentals/about-wix-rentals-availability.md) — resource schedules, hourly vs daily, buffer time
> - [Wix Rentals: Sample Flows](https://dev.wix.com/docs/api-reference/business-solutions/rentals/sample-flows.md) — the call sequences, including [Set up a rental service](https://dev.wix.com/docs/api-reference/business-solutions/rentals/sample-flows.md#set-up-a-rental-service), which is this recipe end to end

> ### The invariants (read these before anything else)
> A service is a rental because of **five field values**, all set at create time in STEP 4:
> 1. **`appId` = `ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e`** — and it is **IMMUTABLE after create**. A service created without it is a plain Bookings service *forever*; no update converts it. This is the most expensive mistake in this recipe.
> 2. **`serviceResources: [{ "resourceType": { "id": "<resourceTypeId>" }, "resourceIds": { "values": ["<resourceId>", …] } }]`** — the resource type, and optionally its resource ids. Without `resourceIds` every resource of the type is eligible; with them, only the ones listed. (Dropping `serviceResources` altogether returns `MISSING_APPOINTMENT_RESOURCES` — see STEP 4.)
> 3. **`primaryResourceType`** — the resource type GUID, which makes availability come from the rooms/vehicles instead of staff schedules. It must reference **one of the types listed in `serviceResources`**. Omitting it silently falls back to the **staff** resource type.
> 4. **`form.id` = `3a2ea2ce-91f4-4617-ab24-629933c0c31a`** — the Rentals default booking form, provisioned at install and identical on every site. Omit it and you get the standard Bookings form instead.
> 5. **`durationRange`** — with a single `unitType` (`HOUR` or `DAY`) and its matching `hourOptions`/`dayOptions`. Mutually exclusive with `sessionDurations`.
>
> And one ordering rule: **resources must exist before the service** (STEP 2 before STEP 4), or availability is permanently empty.
>
> **Rental services never use a category** — omit the field. The bookings "a category or it's invisible" rule is specific to Wix Bookings and does not apply to rentals. See STEP 3.

> **API surfaces:** everything is on the **public** host `https://www.wixapis.com/bookings/...`. Services are **Services V2** (`…/bookings/v2/services`) — the method page's schema header shows an internal `…/_api/bookings/v2/services` form, **do not use that**. Resource types are `…/bookings/v2/resources/resource-types`, resources are `…/bookings/v2/resources`. The Wix Rentals **app id** is `ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e` (needed here on the service, and by the frontend for filtering + the cart).

---

## Article: Steps for Setting Up Wix Rentals

**YOU MUST** complete the following steps **in the given order** (1-5) without skipping any and **without requiring additional user input**. STEP 5 (attributes) runs only when the request calls for filterable resource properties, and **Add-ons** only when it calls for optional extras. The **Attach images** step runs **only when imagery is on** — skip it entirely otherwise.

**⚠️ CRITICAL ORDER REQUIREMENT: resource type (STEP 1) → resources (STEP 2) → services (STEP 4).** (STEP 3 is intentionally empty — rental services use no category.) A rental service declares its resource type in `serviceResources` and points at it via `primaryResourceType`, and its availability is derived from the *resources* in that type — so both must exist before the service. A service created against a resource type that holds **no resources has permanently empty availability**: it is created successfully, appears in the catalog, and can never be booked.

**Check for pre-existing services first** — same demo-data cleanup as bookings, same rules. List with `POST https://www.wixapis.com/bookings/v2/services/query` (body `{"query": {"paging": {"limit": 100}}}`), and `DELETE https://www.wixapis.com/bookings/v2/services/<serviceId>` the install's own samples. **Do not assume every existing service is a sample** — if it isn't obviously install demo data, **ask the user first**. Full rationale: `setup-bookings.md` § "Check for pre-existing services first".

### STEP 1: Create the resource type

A **resource type** is the category of thing being rented — "Meeting rooms", "Vans", "Cameras". A service connects to exactly **one** resource type, and Wix derives that service's availability from the resources inside it. Create one resource type per kind of thing the request rents.

```bash
curl -X POST 'https://www.wixapis.com/bookings/v2/resources/resource-types' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{ "resourceType": { "name": "Meeting rooms" } }'
```

The response is `{ "resourceType": { "id": "<resourceTypeId>", … } }` — **keep each `id`**, STEP 2 and STEP 4 both need it. Full contract: <https://dev.wix.com/docs/api-reference/business-solutions/bookings/resources/resource-types-v2/create-resource-type.md>

- **`name` is required, max 40 characters, and must be unique per site.** A duplicate returns `409 RESOURCE_TYPE_ALREADY_EXISTS_FOR_NAME` — query or rename rather than retrying the same name.
- Sites have a cap on resource types (`429 MAX_NUMBER_OF_RESOURCE_TYPES_REACHED`). Create one per genuine category, not one per item.

### STEP 2: Create the resources

A **resource** is an individual bookable thing — "Room A", "Room B", "Van 3". Create one per rentable unit. Two resources of the same type mean two customers can rent in parallel.

```bash
curl -X POST 'https://www.wixapis.com/bookings/v2/resources' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "resource": {
      "name": "Room A",
      "typeId": "<RESOURCE_TYPE_ID_FROM_STEP_1>"
    }
  }'
```

Keep each resource's returned **`id`** — it's needed for attributes (STEP 5) and the handoff, **not** by the service.

**A resource's `typeId` binds it to its type; the service binds to the type.** STEP 4's `serviceResources` names the resource *type*; the service then books any resource of it, unless it also lists `resourceIds`, which limits it to those. A resource added later joins a service that lists no ids on its own; for a service that lists them, add its id to `resourceIds`.

- **⚠️ Omit `workingHoursSchedules`.** ([Why, in detail](https://dev.wix.com/docs/api-reference/business-solutions/rentals/about-wix-rentals-availability.md#resource-schedules).) Rental resources have no working hours: they're bookable **24/7** (unless the service sets `INTERSECT_BUSINESS_WORKING_HOURS`, which limits hourly services to the business hours), and a multi-day daily rental is always **one booking**.
- **Locations** — `locationOptions.specificLocationOptions` binds a resource to business locations. Omit it for a single-location site (the default).

### STEP 3: No category — rental services don't use categories

**⚠️ Rental services do not use categories at all. Omit `category` from the service payload entirely** — do not send `"category": {}`, a made-up id, or try to create one. There is no step here; the numbering is kept so STEP 4 keeps its name.

This is the one place where the bookings invariant does **not** carry over. `setup-bookings.md` STEP 2 calls `category.id` critical because a Bookings service without one is hidden on the live site. **That rule is specific to Wix Bookings and does not apply to Wix Rentals** — rentals are surfaced through the `appId`-filtered catalog read, not through Bookings categories. Confirmed on a live Rentals site: services created with no category come back from that read with `hidden: false`, and the Rentals install's own demo service ships without one.

On a Rentals-only site the categories API isn't reachable anyway — it belongs to the **Wix Bookings app**, so `POST …/bookings/v2/categories` returns **`428 APP_NOT_INSTALLED`**. That is expected: rentals don't use categories, so there is nothing to do here. If the site also runs Wix Bookings for plain services, the categories API works there — assign categories only to those Bookings services, never to rentals.

### STEP 4: Create the rental services

Create the services **one at a time** with `POST https://www.wixapis.com/bookings/v2/services` — one call per service, each with a top-level `service` object. A rental service is a normal **Services V2 `APPOINTMENT`** carrying the rentals-specific values.

**⚠️ Do NOT use the bulk endpoint (`…/bookings/v2/bulk/services/create`) for rentals.** It creates the service correctly but attaches a **schedule tagged with the Wix Bookings app id instead of the Wix Rentals one**, and calendar events inherit their app id from the schedule — so every booking and every event on that service becomes invisible in the Rentals dashboard calendar. The service itself looks perfect, which is what makes this hard to spot. Verified on a live site: bulk-created schedules carry `13d21c63-b5ec-5912-8397-c3a5ddb27a97`; single-created ones carry the rentals app id. Use single create until that is fixed upstream. (Bulk is still fine for plain Wix Bookings services — see `setup-bookings.md`.)

**⚠️ CRITICAL: the V2 service payload is FLAT** — name/description/tagLine are top-level, not nested under `info`. Price uses `value` (a **string**), not `amount`. Full field contract: <https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/create-service.md>

**One hourly rental service, bookable 1–8 hours at $40/hour:**

```json
{
  "service": {
    "type": "APPOINTMENT",
    "appId": "ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e",
    "name": "Meeting Room",
    "description": "A brand-appropriate description of what is being rented.",
    "tagLine": "Short tagline",
    "defaultCapacity": 1,
    "serviceResources": [ {
      "resourceType": { "id": "<RESOURCE_TYPE_ID_FROM_STEP_1>" },
      "resourceIds": { "values": ["<RESOURCE_ID_FROM_STEP_2>"] }
    } ],
    "primaryResourceType": "<RESOURCE_TYPE_ID_FROM_STEP_1>",
    "form": { "id": "3a2ea2ce-91f4-4617-ab24-629933c0c31a" },
    "onlineBooking": { "enabled": true, "requireManualApproval": false, "allowMultipleRequests": false },
    "schedule": {
      "availabilityConstraints": {
        "durationRange": {
          "unitType": "HOUR",
          "hourOptions": { "minDurationInMinutes": 60, "maxDurationInMinutes": 480 }
        }
      }
    },
    "payment": {
      "rateType": "FIXED",
      "fixed": { "price": { "value": "40.00", "currency": "USD" } },
      "options": { "online": true, "inPerson": false }
    },
    "locations": [ { "type": "BUSINESS" } ]
  }
}
```

**`serviceResources` carries both levels.** `resourceType.id` is the type from STEP 1; `resourceIds.values` lists the individual resources from STEP 2 that this service can book (max **100** ids, max **8** `serviceResources` entries).

**`resourceIds` is optional.** Without it the service books any resource of the type; list ids to limit it to specific resources.

**⚠️ Price decides how many services you create.** The rate lives on the **service**, not the resource, so resources that rent at **different rates must be separate services**, each pinning its own resource in `resourceIds`. Three meeting rooms at ₪60, ₪120 and ₪250 per hour are **three services** sharing one resource type — not one service with three resources. Resources that rent at the **same** rate can share a single service.

**For a daily rental**, swap the duration range (everything else is identical):

```json
"durationRange": {
  "unitType": "DAY",
  "dayOptions": { "minDurationInDays": 1, "maxDurationInDays": 5 }
}
```

**For an overnight rental** (check-in and check-out times, for example a vacation house), add `timeBoundaries` to `dayOptions`:

```json
"durationRange": {
  "unitType": "DAY",
  "dayOptions": {
    "minDurationInDays": 1,
    "maxDurationInDays": 14,
    "timeBoundaries": {
      "type": "OVERNIGHT",
      "overnightTimes": { "checkInTime": "15:00", "checkOutTime": "11:00" }
    }
  }
}
```

- Times are `HH:mm` in the business time zone, on the hour or half hour. Neither can be `00:00`, and `checkOutTime` must be earlier than or the same as `checkInTime` (the same time means 24-hour nights). Otherwise the create fails with `INVALID_OVERNIGHT_TIMES`.
- `minDurationInDays` and `maxDurationInDays` are numbers of nights, and the price is per night.

Doc: <https://dev.wix.com/docs/api-reference/business-solutions/rentals/wix-rentals-and-the-bookings-apis.md#check-in-and-check-out-times>

**To make rentals bookable only during the business working hours**, add `workingHours` next to `durationRange`:

```json
"schedule": {
  "availabilityConstraints": {
    "durationRange": { "unitType": "HOUR", "hourOptions": { "minDurationInMinutes": 60, "maxDurationInMinutes": 480 } },
    "workingHours": { "mode": "INTERSECT_BUSINESS_WORKING_HOURS" }
  }
}
```

- The service has no working hours of its own: it uses the business hours, intersected with the resources' working hours.
- **⚠️ The business needs a schedule.** With none, the service returns no slots.
- The whole rental must fit inside the business hours, so it can't cross closing time. **⚠️ Set it only when `unitType` is `HOUR`. Never set it on a `DAY` service.**
- Only add this when the owner asks for rentals limited to business hours. The template doesn't set it.

Doc: <https://dev.wix.com/docs/api-reference/business-solutions/rentals/wix-rentals-and-the-bookings-apis.md#business-working-hours>

**⚠️ CRITICAL FORMAT REQUIREMENTS:**

- **`appId` must be the Wix Rentals app id** `ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e`, and it is **immutable after create** — a service created without it is a plain Bookings service forever, and no update can convert it. Getting this wrong is the single most expensive mistake in this recipe.
- **`appId` also means the service does NOT appear in the Wix Bookings dashboard** — it appears in the Rentals dashboard. That is correct and expected; don't "fix" it.
- **⚠️ `serviceResources` is REQUIRED and is the real cause of `MISSING_APPOINTMENT_RESOURCES` — do not trust the error text.** The message reads *"service of type appointment requires at least one staff member or service resource"*, which invites you to go check whether your resource type has resources in it. **That is a dead end** — the create fails even when the type is fully populated. What the service actually needs is the resource type declared **on the service**:
  ```json
  "serviceResources": [ {
    "resourceType": { "id": "<resourceTypeId>" },
    "resourceIds": { "values": ["<resourceId>"] }
  } ]
  ```
  Verified on a live site: adding this field is what makes the create succeed. `resourceType.id` is the type from STEP 1; `resourceIds.values` lists the resources from STEP 2 this service can book. Max **8** `serviceResources` entries, max **100** ids each. `resourceIds` is optional: without it every resource of the type is eligible.
- **`primaryResourceType`** is the resource type **GUID** from STEP 1, and **must be one of the types listed in `serviceResources`**. It is what makes availability come from the rooms/vehicles rather than from staff schedules. Omitting it silently falls back to the **staff** resource type, which produces a normal staff-driven appointment service.
- **`form.id` selects the booking form. Set it to the Wix Rentals default booking form — `3a2ea2ce-91f4-4617-ab24-629933c0c31a`.** Installing the Rentals app provisions that form, and because it is cloned from the template with the template's own id, **the GUID is the same on every site** — treat it as a constant, like the `appId`. Omit the field and the service uses the standard Wix Bookings form instead, so the rentals form's own fields won't be there. It's the Rentals app's own choice too: `RentalsProvisioner` sets it on every service it creates.
- **`durationRange` and `sessionDurations` are mutually exclusive** — send one or the other, never both. `durationRange` also **can't be combined with `workingHours`** on the service, except when `workingHours.mode` is `INTERSECT_BUSINESS_WORKING_HOURS` (hourly services; see **Business working hours** above). `INTERSECT_RESOURCE_HOURS` and `OVERRIDE_RESOURCE_HOURS` fail with a `durationRange`.
- **`unitType` selects which config object is read:** `HOUR` → `hourOptions`, `DAY` → `dayOptions`. Sending `dayOptions` with `unitType: "HOUR"` leaves the range unset.
- **Ranges:** hourly `minDurationInMinutes`/`maxDurationInMinutes` are **30–1440**; daily `minDurationInDays`/`maxDurationInDays` are **1–40**. Min must be **≤** max.
- **One unit type per service.** A service is hourly *or* daily, never both. If the request wants a room by the hour **and** by the day, that is **two services**, each with its own price.
- **Omit `staffMemberIds`.** Rentals are resource-driven, not staff-driven — `serviceResources` above is what satisfies the appointment-resource requirement. Never add a staff resource to get past `MISSING_APPOINTMENT_RESOURCES`; that reintroduces staff-based availability and produces a service that is no longer a rental in behaviour.
- **Omit `category`.** Rental services don't use categories at all (STEP 3).
- **`onlineBooking: { "enabled": true }` is required** — V2 rejects the create without it even though it reads as optional.
- **`defaultCapacity`** is required; use `1` (one customer rents a given resource at a time; parallel capacity comes from having more *resources*, not higher capacity).
- **`payment.options` — at least one of `online`/`inPerson` must be `true`**, even for free services. `NO_FEE` must pair with `online: false, inPerson: true`.
- **Price is per unit** — per hour for `HOUR`, per day for `DAY`. Wix multiplies it out at booking time (hourly is prorated per minute: `minutes × price ÷ 60`). Do **not** pre-multiply into a whole-rental price.
- **Pricing tiers** (a rate that changes with the rental's length or dates): set `payment.rateType` to `VARIED` with the base rate in `payment.varied.defaultPrice`, then create the tiers with the Service Options and Variants API. Follow [Set up pricing tiers](https://dev.wix.com/docs/api-reference/business-solutions/rentals/sample-flows.md#set-up-pricing-tiers).
- **Additional fees** (for example a cleaning fee): `payment.additionalFees`, up to 5, each with `name`, `amount.value`, and `chargeType` `PER_RESERVATION` or `PER_UNIT`. Follow [Add additional fees](https://dev.wix.com/docs/api-reference/business-solutions/rentals/sample-flows.md#add-additional-fees). Every customer pays these; for items the customer chooses, see **Add-ons** below.
- **`locations[].type`** — use **`"BUSINESS"`**, never `"OWNER_BUSINESS"` (that enum belongs to `createBooking`'s slot location).
- **Currency** — the site's business currency wins; a EUR-locale site stores `EUR` even if you send `USD`. Not an error.
- **Imagery is opt-in** (`SEED.md` § "Entity images") — seed text-only, attach images in the pass-2 step below.

**Reading the response.** A single create returns the created service under a top-level `service`:

```json
{ "service": { "id": "<serviceId>", "name": "…", "type": "APPOINTMENT",
               "appId": "ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e",
               "mainSlug": { "name": "<url-slug>", "custom": false },
               "schedule": { "id": "<scheduleId>", "availabilityConstraints": { "durationRange": { … } } } } }
```

Keep each service's **`service.id`** and **`service.mainSlug.name`** (the frontend links by slug; if absent, derive it: lowercase, non-alphanumerics → hyphens). A failed create returns a normal error — retry that one service **once** with the same body; don't loop, and don't re-create ones that already succeeded.

**Verify the range actually landed.** `durationRange` is a newer field and a silently-dropped range yields a service that looks fine and books as a fixed slot. Re-read one created service (`GET https://www.wixapis.com/bookings/v2/services/<serviceId>`) and confirm `schedule.availabilityConstraints.durationRange.unitType` is populated before moving on.

### Add-ons (only when the request wants optional extras)

An **add-on** is something the customer can choose to add to a rental, for example a projector, catering, or bike helmets. The Rentals dashboard calls them **Extras**; the API name is always add-ons. For a charge every customer pays, such as a cleaning fee, use `payment.additionalFees` (STEP 4) instead.

**1 · Create each add-on.** Keep each returned `addOn.id`.

```bash
curl -X POST 'https://www.wixapis.com/addons/v1/add-ons' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "addOn": {
      "name": "Projector",
      "price": { "value": "10.00", "currency": "USD" },
      "maxQuantity": 2,
      "chargeUnit": "PER_HOUR",
      "appId": "ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e"
    }
  }'
```

- **`chargeUnit` sets how the price is charged:** `ONCE` (price × quantity), `PER_HOUR` (price × hours × quantity), or `PER_DAY` (price × days × quantity; nights, for an overnight service). Without it the add-on is charged once.
- **⚠️ Match the unit to the service:** `PER_HOUR` only for `HOUR` services, `PER_DAY` only for `DAY` services, `ONCE` for both. **A mismatch doesn't fail when you add it to the service**, but booking it fails with `ADD_ON_NOT_AVAILABLE_FOR_SERVICE_SETUP`. For the same item on hourly and daily services, create 2 add-ons.
- **⚠️ Set `appId` to the Wix Rentals app id**, so the add-on belongs to Rentals and not to Wix Bookings. Once set, it can't be changed or cleared.
- **⚠️ Send `maxQuantity`, never `durationInMinutes`.** One of the 2 is required, but the customer already picks a rental's length, so an add-on can't extend it (`DURATION_ADD_ON_NOT_SUPPORTED_WITH_DURATION_RANGE`). Use `1` for an add-on that is either taken or not.
- `price.value` is the price of 1 unit of 1 item. Don't multiply it by hours or days.

**2 · Put them on the service in a group.** Customers can only choose add-ons that are in one of the service's groups.

```bash
curl -X POST 'https://www.wixapis.com/bookings/v2/services/add-on-groups/create' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "serviceId": "<SERVICE_ID_FROM_STEP_4>",
    "addOnGroup": {
      "name": "Equipment",
      "prompt": "Add what you need for your meeting",
      "maxNumberOfAddOns": 2,
      "addOnIds": ["<ADD_ON_ID>"]
    }
  }'
```

- A group belongs to 1 service. To offer the same add-ons on another service, create a group there with the same `addOnIds`.
- Max **3** groups per service and **7** add-ons per group, shown in the order of `addOnIds`.
- `maxNumberOfAddOns` limits how many *different* add-ons the customer picks from the group. Omit it for no limit.
- `ADD_ON_APP_MISMATCH` means the add-on's `appId` isn't the service's `appId`.

Docs: <https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/add-ons/create-add-on.md> · <https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/create-add-on-group.md>

### STEP 5: Resource attributes (only when the request wants filterable properties)

Attributes are typed custom properties on a resource — `Capacity` (number), `Has projector` (boolean), `Bed type` (string) — used to describe resources on the site and to filter the catalog. Skip this step entirely unless the request calls for it.

> **⚠️ The attributes API is the one surface here that really does live under `/_api/`.** Unlike Services V2 (where the `_api` form in the schema header is wrong and the public form is correct), the attributes reference's own examples call `https://www.wixapis.com/_api/attributes/v1/...`. Use the paths exactly as written below — don't "correct" them to a public form.

**1 · Define each attribute once per site.** Keep each returned `attributeDefinition.id`.

```bash
curl -X POST 'https://www.wixapis.com/_api/attributes/v1/attribute-definitions' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "attributeDefinition": {
      "name": "Capacity",
      "valueType": "NUMBER",
      "numberConfig": { "min": 1, "max": 20 },
      "defaultValue": { "numberDefault": 2 },
      "visibility": true
    }
  }'
```

**2 · Set values per resource.** The **resource id** is the `{entityId}` path segment. Each entry is matched by `attributeDefinitionId`, so only the listed attributes are created or updated.

```bash
curl -X POST 'https://www.wixapis.com/_api/attributes/v1/attribute-values/<RESOURCE_ID_FROM_STEP_2>/bulk-upsert' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "values": [ { "attributeDefinitionId": "<ATTRIBUTE_DEFINITION_ID>", "numberData": 4 } ],
    "returnEntity": true
  }'
```

The value key is typed — `numberData` for `NUMBER`, and the string/boolean equivalents for those `valueType`s; check the reference for the exact key rather than guessing.

**3 · Reading them back for display** — filter to attributes whose `attributeDefinition.visibility` is `true`. **⚠️ The API does not enforce visibility server-side**, so an unfiltered render leaks attributes the merchant marked hidden.

References: <https://dev.wix.com/docs/api-reference/business-solutions/bookings/resources/attributes/attribute-definition/create-attribute-definition.md> and <https://dev.wix.com/docs/api-reference/business-solutions/bookings/resources/attributes/attribute-value/bulk-upsert-attribute-values.md>

### Attach images (imagery ON only — skip otherwise)

Identical to the bookings flow, because it is the same Services V2 entity. Obtain the image per `references/IMAGE_GENERATION.md`, then `PATCH https://www.wixapis.com/bookings/v2/services/<serviceId>` writing under **`media.mainMedia`** and **`media.coverMedia`**, each `{ "image": { "id", "url", "width", "height" } }`, echoing the current `revision`.

**⚠️ Writing the image under `media.image` returns `HTTP 200` but silently drops it** — confirm by re-querying the service and checking `media.mainMedia` is populated. Never block on image failure; leave the service text-only. Full shape and caveats: `setup-bookings.md` § "Attach images".

---

## Conclusion

Following these steps **in order** sets up a Wix Rentals site:

- A **resource type** exists, and it **contains resources** — without resources the service's availability is permanently empty.
- Every service carries the **Wix Rentals `appId`** (`ff5d6eb1-65e4-4f9a-8b14-64d34c12cc2e`), set at create time because it is **immutable** afterwards.
- Every service carries **`serviceResources`** naming the resource type (with `resourceIds` only to limit it to specific resources), plus **`primaryResourceType`**, so availability comes from the resources rather than from staff.
- Every service carries **`form.id`** = the Rentals default booking form constant, so it uses the rentals form rather than the standard Bookings one.
- Every service carries a **`durationRange`** with a single `unitType` and its matching `hourOptions`/`dayOptions` — never alongside `sessionDurations`.
- **No category** is set — rental services don't use categories, and the bookings visibility rule doesn't apply to them. They are surfaced by the `appId`-filtered catalog read.
- Resources are seeded **24/7** (no working-hours schedule), because rental resources have no working hours.
- IDs kept for the coding handoff: `resourceTypeIds[]`, `resourceIds[]`, `serviceIds[]`, service `slug`s (`mainSlug.name`), and any `attributeDefinitionIds[]`.
