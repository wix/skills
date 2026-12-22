---
name: "Bookings Staff Setup"
description: "Creates staff members and configures custom working hours using Staff API + Calendar Events API. Critical two-step process: create staff → assign schedule → create working hours events."
---
# Technical Step-by-Step Instructions: Setting Up Wix Bookings Staff Members with Custom Working Hours (Real-World, API-First)

## Description

Below are the recommended steps to successfully set up Wix Bookings staff members and configure their custom working schedules on Wix, with real-world troubleshooting and fixes for common API issues.

---

## Prerequisites

- **Wix Bookings app installed** (App ID: `13d21c63-b5ec-5912-8397-c3a5ddb27a97`)

> **Note:** If you receive errors from Bookings APIs, the Wix Bookings app may not be installed on the site. Use [List Installed Apps](../app-installation/list-installed-apps.md) to verify, and [Install Wix Apps](../app-installation/install-wix-apps.md) to install it if missing.

---

## Overview

A Wix Bookings staff member setup involves multiple interconnected steps that must be executed in the correct sequence. This recipe covers the complete workflow from foundation setup to custom working hours configuration.

### 🚨 CRITICAL: Default Hours Are Linked, Not Copied

A new staff member follows the business's default hours. While `resource.usesDefaultWorkingHours` is `true`, their working-hours schedule **is** the business schedule (`resource.workingHoursSchedules[0].shared` is `true`), so:

- Changing the business hours changes the hours of every staff member who follows them.
- Assigning a staff member their own schedule removes **all** of those hours at once. Nothing is copied. To keep them, copy them yourself: see [Add or Change Hours for an Existing Staff Member](#add-or-change-hours-for-an-existing-staff-member).

Staff schedule configuration includes:
- **Default behavior**: Staff inherit business hours and are available at all business locations
- **Custom schedules**: Staff can have individual working hours different from business defaults
- **Working hours creation**: Custom hours are created as events with `"type": "WORKING_HOURS"` and recurrence rules

### Key Concepts

* **Staff Member**: An individual providing services within Wix Bookings. Each staff member has an associated resource with schedules for working hours and events.
* **Working Hours Schedule**: Defines when a staff member is available to provide services. Can be either business default hours or custom hours.
* **Event Schedule**: The actual calendar events that define specific working time blocks (WORKING_HOURS events).
* **Resource ID**: Each staff member has a `resourceId` that links them to their schedules and availability.

### Critical Workflow Requirements

The complete custom working hours setup requires understanding three distinct ID types and their relationships:
- **Staff Member ID**: Used for staff updates and schedule assignment
- **Resource ID**: Used for linking to services and events (`externalScheduleId` and `resources` array)
- **Events Schedule ID**: Used for creating working hours events (`scheduleId`)

The most common mistake is confusing which ID to use in which API call, leading to "Resource not found" or "Invalid scheduleId" errors.

### IMPORTANT NOTES

* **Two-Step Requirement**: Custom working hours requires both `assignWorkingHoursSchedule` AND creating `WORKING_HOURS` events. Only doing the first step results in staff with no actual working hours.
* **Foundation Dependencies**: Staff operations require Wix Bookings app installation and proper business schedule configuration. "Business schedule not found" errors indicate missing foundation setup.
* **Bulk Request Envelope**: `bulkCreateEvents` requires each event to be wrapped in an `event` object — `{"events": [{"event": {...}}], "returnEntity": true}`. Sending a flat `{"events": [{...}]}` fails with 400 `event must not be empty`. Pass `returnEntity: true` to get the created events back; otherwise the response contains only `itemMetadata`.
* **Minimal Event Fields**: A `WORKING_HOURS` event needs only `type`, `scheduleId`, `start.localDate`, `end.localDate`, and (for recurring hours) `recurrenceRule`. The server derives `externalScheduleId` (set to the staff member's resource ID automatically), `adjustedStart`/`adjustedEnd`, and `appId`; `resources` may stay empty on a working-hours schedule.
* **Revision Numbers**: Event updates ALWAYS require the current revision number. Fetch current event details before any update operation.
* **Time Format Precision**: All date/time fields must use precise ISO 8601 format (`YYYY-MM-DDTHH:mm:ss`) without timezone indicators.
* **Separate Events for Each Day**: Each working day requires a separate event with single-day recurrence rules. You cannot specify multiple days in one event's `recurrenceRule.days` array.

---

## Steps

### Step 0: Choose Your Strategy (CRITICAL DECISION)

Before proceeding, decide your approach based on business hour requirements:

#### Strategy A: Fix Business Hours First (Recommended)
**When to use**: All staff will have the same working hours or similar schedules
1. Configure correct business hours (see business hours recipe)
2. Create staff members (they follow the business hours automatically)
3. Only customize specific staff if needed

**Advantages**:
- Staff follow the business hours, including later changes to them
- Minimal post-creation configuration
- Consistent scheduling across staff

#### Strategy B: Create Staff First, Configure Later
**When to use**: Each staff member needs completely different schedules
1. Create staff with whatever business hours exist
2. Detach each staff from business hours
3. Configure individual custom schedules for each

**Disadvantages**:
- Requires more API calls per staff member
- Risk of forgetting to configure some staff
- Temporary period with incorrect availability

### 1. Verify Foundation Setup (Prerequisites - Optional if Already Configured)

**Note**: If your site already has Wix Bookings properly configured with business schedules, you can skip this step and go directly to Step 2.

Before creating staff members, ensure the foundation is properly configured:

**Check Wix Bookings Installation**: Query staff members (`POST https://www.wixapis.com/bookings/v1/staff-members/query`) to test if Bookings is installed. If you receive "Business schedule not found" errors, the foundation needs setup.

**Install Wix Bookings App** (if needed): Use the App Installer API with Wix Bookings app ID: `13d21c63-b5ec-5912-8397-c3a5ddb27a97`.

**Configure Business Schedule**: Default business hours live as `WORKING_HOURS` calendar events on the business schedule — set them up per the [Configure Default Business Hours](../calendar/configure-default-business-hours.md) recipe. Do **not** use the Site Properties API for this: its business-schedule fields are separate general site info and do not drive Bookings availability.

### 2. Verify Current Business Hours (CRITICAL)

Before creating any staff, query the current business hours (`POST https://www.wixapis.com/calendar/v3/events/query`) to see which hours new staff will follow:

```json
{
  "recurrenceType": ["MASTER"],
  "query": {
    "filter": {
      "scheduleId": "business-schedule-id",
      "type": "WORKING_HOURS"
    }
  }
}
```

**Document the current hours** - new staff will follow them.

### 3A. Strategy A: Configure Business Hours First

If following Strategy A, ensure business hours are set correctly BEFORE creating staff:
1. Update or replace existing business hours (follow business hours recipe)
2. Verify the final business hours configuration
3. Proceed to create staff (they'll follow these hours)

### 3B. Strategy B: Create Staff with Current Hours

If following Strategy B, staff follow the business hours until you give each one their own schedule in Step 5.

### 4. Create Staff Members

Create staff members using the Staff API (`POST https://www.wixapis.com/bookings/v1/staff-members`) with required information:
- Name (required)
- Email (optional but recommended)
- Phone (optional)
- Description/Professional bio (optional)

From this moment the staff member follows the business hours, until you assign their own schedule in Step 5.

**Save Critical IDs**:
- `staffMember.id` (in the create response) for updates and schedule assignment
- `staffMember.resourceId` (in the create response) for services and event resources
- `staffMember.resource.eventsSchedule.id` for working hours events — **NOT in the create response**. The create response contains only id/name/resourceId; fetch the staff member again with `?fields=RESOURCE_DETAILS` to get `resource.eventsSchedule.id` (and `resource.usesDefaultWorkingHours`, initially `true`). Reading `resource.eventsSchedule.id` off the create response yields `undefined` and downstream `scheduleId must not be empty` errors.

### 5. Set Up Custom Working Hours (Two-Step Process)

**Only needed if**: You want staff to have different hours than the business hours, OR you followed Strategy B. For a staff member who already works, use [Add or Change Hours for an Existing Staff Member](#add-or-change-hours-for-an-existing-staff-member) instead.

**Step 5A: Assign Custom Working Hours Schedule**

Get staff member details (`GET https://www.wixapis.com/bookings/v1/staff-members/<STAFF_MEMBER_ID>?fields=RESOURCE_DETAILS`) to extract the events schedule ID. Then call `assignWorkingHoursSchedule` (`POST https://www.wixapis.com/bookings/v1/staff-members/<STAFF_MEMBER_ID>/assign-working-hours-schedule`):

```json
{ "scheduleId": "<EVENTS_SCHEDULE_ID>" }
```

The request field is `scheduleId` (other names, e.g. `eventsScheduleId`, fail with 400 `scheduleId must not be empty`). This detaches the staff member from business default hours.

Verify the response shows `"usesDefaultWorkingHours": false`.

> **On failure, resume — don't restart.** If this call (or a later step) fails, the staff member from Step 4 already exists. Fix the failing call and continue with the same staff member ID; re-running the whole flow creates a duplicate staff member.

**Step 5B: Create WORKING_HOURS Events**

Use the Events API (`POST https://www.wixapis.com/calendar/v3/bulk/events/create`) to create one recurring event per working day. Note the request envelope: each event is wrapped in an `event` object.

```json
{
  "events": [
    {
      "event": {
        "type": "WORKING_HOURS",
        "scheduleId": "<STAFF_EVENTS_SCHEDULE_ID>",
        "start": { "localDate": "2026-09-07T09:00:00" },
        "end": { "localDate": "2026-09-07T15:00:00" },
        "recurrenceRule": { "frequency": "WEEKLY", "interval": 1, "days": ["MONDAY"] }
      }
    }
  ],
  "returnEntity": true
}
```

- `scheduleId` is the staff member's **events schedule ID** (`resource.eventsSchedule.id`).
- `externalScheduleId`, `adjustedStart`/`adjustedEnd`, and `appId` are derived by the server — you do not need to send them (`externalScheduleId` comes back set to the staff member's resource ID).
- `recurrenceRule.frequency` must be `WEEKLY` (the only supported value); `interval` is 1–4.
- `recurrenceRule.days` takes exactly one **full uppercase** day name from `MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY` — abbreviations like `MON` fail validation. One day per event, so create a separate event for each working day.
- `start`/`end` must be today or in the future for recurring events.
- For hours on **one date**, leave out `recurrenceRule`. The event above repeats every week.

### Add or Change Hours for an Existing Staff Member

1. Find the staff member: `POST https://www.wixapis.com/bookings/v1/staff-members/query`

   ```json
   { "query": { "filter": { "name": { "$eq": "Dana Levi" } } }, "fields": ["RESOURCE_DETAILS"] }
   ```

   If none or several match, ask the user which one they mean. Keep `id`, `resource.usesDefaultWorkingHours`, `resource.workingHoursSchedules[0].id` and `resource.eventsSchedule.id`.
2. Decide what the user asked for. To **add** hours, keep every current hour. To **replace** hours ("only Mondays and Wednesdays", "move Monday to 10-4"), keep only the hours the request doesn't replace.
3. Query the current hours: `POST https://www.wixapis.com/calendar/v3/events/query`

   ```json
   {
     "fromLocalDate": "<TODAY>T00:00:00",
     "recurrenceType": ["MASTER", "NONE", "EXCEPTION"],
     "query": {
       "filter": { "scheduleId": "<WORKING_HOURS_SCHEDULE_ID>", "type": "WORKING_HOURS" }
     }
   }
   ```

   `scheduleId` is `resource.workingHoursSchedules[0].id`. `MASTER` events repeat every week, `NONE` events are on one date, and `EXCEPTION` events are single dates that differ from the weekly hours. From each event read `id`, `start.localDate`, `end.localDate`, `recurrenceRule` and `location`.
4. Tell the user which hours stay, which are added and which are removed. If `usesDefaultWorkingHours` is `true`, also say that the staff member will stop following the business hours, and that `EXCEPTION` dates won't carry over if there are any. Wait for a yes, unless they already gave it.
5. If `usesDefaultWorkingHours` is `false`, they already have their own schedule. Create the new events on `resource.eventsSchedule.id` (Step 5B), and cancel the ones they replace with `POST https://www.wixapis.com/calendar/v3/bulk/events/cancel` and `{ "eventIds": ["<EVENT_ID>"] }`. Don't call `assign-working-hours-schedule`.
6. If it is `true`, create the hours to keep and the new hours on `resource.eventsSchedule.id` in one bulk create (Step 5B). A copy keeps the times, `recurrenceRule` and `location`, and a weekly copy starts on the first matching date from today. Check that `bulkActionMetadata.totalFailures` is 0, and only then call `assign-working-hours-schedule` with `resource.eventsSchedule.id` (Step 5A).
7. Run the query from step 3 with `resource.eventsSchedule.id` and check that it has every hour the user approved.

### 6. Verify Setup

Query the staff member to confirm:
- `"usesDefaultWorkingHours": false` (if you set custom hours)
- Query working hours events to verify proper creation with correct `type` and resource associations
- Test booking availability to ensure hours are applied correctly

### IMPORTANT NOTES

* **ID Relationship Critical**: Use the staff member ID for assignment and the events schedule ID for event `scheduleId`; the resource ID appears in server-derived fields (`externalScheduleId`) and in `resources` arrays when attaching this staff member to CLASS/COURSE session events
* **Foundation First**: Complete foundation setup before staff operations to avoid "Business schedule not found" errors
* **Complete Two-Step Process**: Both schedule assignment AND event creation are mandatory for custom working hours
* **Revision Management**: Always fetch current revision numbers before updating events
* **Date Format Strict**: Use precise ISO 8601 format without timezone indicators
* **Business Hours Are Shared**: Changing them changes the hours of every staff member with `usesDefaultWorkingHours: true`

### Troubleshooting Common Issues

**"Business schedule not found" Error**:
Execute systematic diagnosis: check app installation, site properties, calendar schedule, and working hours events in sequence. Fix the first failed component before proceeding.

**Staff Member Still Shows Default Hours**:
Completed assignment but missing event creation. Create `WORKING_HOURS` events using the Bulk Create Events API.

**"Invalid scheduleId" or "Resource not found" Errors**:
Using wrong ID type in API calls. Verify you're using the events schedule ID for `scheduleId` and the staff member ID for updates.

**400 "event must not be empty" on bulkCreateEvents**:
The request body is missing the per-event wrapper. Each entry in `events` must be `{"event": {...}}`, not the event fields directly.

**Event Update Fails with Revision Error**:
Get current event details first and include the revision number in update requests.

**Cannot Create Events for Past Dates**:
Use current or future dates for recurring event start dates.

**Events Not Linked to Staff Member**:
Verify the event was created on the staff member's own events schedule (`resource.eventsSchedule.id`) — the schedule is what links working-hours events to the staff member. The returned event's `externalScheduleId` should equal the staff member's resource ID (server-derived).

### Working with Existing Staff

If working with existing staff members, first retrieve their details using `queryStaffMembers` with `RESOURCE_DETAILS` fieldmask to get the necessary IDs for schedule configuration. This allows you to configure custom working hours for staff members that were created previously.

**Check Whether They Follow the Business Hours**:
- Look at `usesDefaultWorkingHours` field
- If `true`: They follow the business hours. Assigning their own schedule removes those hours, so copy them first
- If `false`: They have custom hours (may have been configured previously)

### Common Gotchas

1. **Lost Default Hours**: Assigning a staff member's own schedule without copying the business hours they followed
2. **Incomplete Custom Setup**: Only doing schedule assignment without creating events
3. **ID Confusion**: Using wrong ID types in API calls

## API Documentation References

* [Create Staff Member](https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/create-staff-member)
* [Query Staff Members](https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/query-staff-members)
* [Assign Working Hours Schedule](https://dev.wix.com/docs/api-reference/business-solutions/bookings/staff-members/staff-members/assign-working-hours-schedule)
* [Schedules and Sessions API](https://dev.wix.com/docs/api-reference/business-solutions/bookings/calendar/schedules-and-sessions/schedule-and-sessions/introduction)
* [Apps Created by Wix](https://dev.wix.com/docs/api-reference/articles/work-with-wix-apis/platform/about-apps-created-by-wix)
