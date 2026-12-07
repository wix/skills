---
name: "Pricing Plans Bookings Integration"
description: "Sells a Bookings service through a Pricing Plan, start to finish: creates the plan itself (a one-time session package, a recurring membership or unlimited access) and links it to the service, so customers can pay with the plan when booking."
---
# Link a Pricing Plan to a Bookings service

One guide to sell a Bookings service through a Pricing Plan: a package (for example 10 sessions), a membership, or unlimited access. It settles what the request leaves out, creates the plan, links it to the service, checks the link and reports back.

**The flow, in order:** create the plan, read its program definition (Create Plan already created it), create the pool definition, create the item that points at the service. The service then lists the plan by itself.

**Every request body and every response path below is verified. Send it as shown and read the fields named in each step; you do not need to look up the schema.** Values in angle brackets, such as `<PLAN_NAME>`, `<PRICE>` and `<SESSION_COUNT>`, are filled in from the user's request or from an earlier response.

## Before you start

Both apps must be on the site: Wix Bookings (`13d21c63-b5ec-5912-8397-c3a5ddb27a97`) and Wix Pricing Plans (`1522827f-c56c-a5c9-2ac9-00f9e6ae12d3`). Check the site's apps, and read the services list (next section), before any write.

## Fill in what the user didn't say

Use the user's value wherever they gave one. These fields are harmless to default and easy to change later, so fill them in and list each one you chose when you report back:

| Field | Default |
|---|---|
| plan `name` and the variant `name` | `<service name> <count>-session package`, `<service name> membership` or `<service name> unlimited` |
| `visibility`, `status`, `buyable`, `buyerCanCancel` | as in the Step 1 body |
| pool `displayName` and benefit `displayName` | as in the Step 3 body |

## Always ask

These decide what customers pay and get, so never choose them yourself, also under instructions to work autonomously, to choose reasonable defaults, to "go ahead" or not to ask: an instruction to proceed on assumptions covers the fields above, never these. Asking is then the complete, correct result.

- **An app is missing.** Bookings or Pricing Plans is not installed (a Pricing Plans call returns `428 APP_NOT_INSTALLED`; a Bookings read on a site without Bookings returns an empty list, not an error). Ask whether to install it. After a yes, install it with [Install Wix Apps](../app-installation/install-wix-apps.md) (app ids in "Before you start"), then continue here.
- **The service is not settled.** The request names none, several fit the name, or none does. List the names the site has and ask which one, or whether to create a new one. After a yes to creating, create it with [Create and Update Booking Services](../bookings/create-and-update-booking-services.md), then continue here.
- **The price is missing.**
- **The session count is missing**, and the user did not say unlimited.
- **The period is missing or under 7 days.** That is how long customers have to use a package's sessions, or how often a membership renews. If the user asks for less than 7 days, say so and ask whether 7 is fine.

Put every missing item in one question, end your turn on it, and make no write in that turn (no install, and no created service, plan, pool definition or item). Reply in this shape: "No changes made. I need: <the missing items, one per line>. Reply with them and I will set it up."

When the request settles all of these, it is the confirmation: make the writes, then report back.

## Find the booking service's id

The user gives a service name; Step 4 needs its id. Look it up first.

`POST https://www.wixapis.com/bookings/v2/services/query`

```json
{ "query": { "paging": { "limit": 100 } } }
```

Match the user's service name to `services[].name`, ignoring case, and keep its `id`: it is the item's `externalId` in Step 4. A site with more than 100 services needs more pages: repeat with `"offset": 100`, `200` and so on inside `paging`. If several services fit the name, or none does, see "Always ask".

## Step 1: Create the plan

`POST https://www.wixapis.com/pricing-plans/v3/plans`

A package of `<SESSION_COUNT>` sessions, paid once, valid for the period the user gave (the body shows one month). For plan fields beyond this body, such as a free trial or several pricing variants, see [Create and Update Pricing Plans](create-and-update-pricing-plans.md):

```json
{
  "plan": {
    "name": "<PLAN_NAME>",
    "visibility": "PUBLIC",
    "status": "ACTIVE",
    "buyable": true,
    "buyerCanCancel": true,
    "pricingVariants": [
      {
        "id": "<a fresh UUID you generate>",
        "name": "<PLAN_NAME>",
        "pricingStrategies": [{ "flatRate": { "amount": "<PRICE>" } }],
        "billingTerms": {
          "startType": "ON_PURCHASE",
          "billingCycle": { "period": "MONTH", "count": 1 },
          "endType": "CYCLES_COMPLETED",
          "cyclesCompletedDetails": { "billingCycleCount": 1 }
        }
      }
    ]
  }
}
```

A membership that renews until cancelled uses the same body with these `billingTerms` (`billingCycle` is how often it renews, as the user asked):

```json
{
  "startType": "ON_PURCHASE",
  "billingCycle": { "period": "MONTH", "count": 1 },
  "endType": "UNTIL_CANCELLED"
}
```

- `pricingVariants[].id` is a GUID you generate. Leaving it out returns `400 ... is not a valid GUID`.
- The amount is a decimal string. In `billingCycle`, `period` is `DAY`, `WEEK`, `MONTH` or `YEAR` and `count` is how many of them. A billing cycle must be at least 7 days; `{ "period": "DAY", "count": 7 }` is the shortest.
- A site currency must be set, or Create Plan returns `404 CURRENCY_MISSING`.

Read `plan.id` from the response.

## Step 2: Read the program definition (do not create it)

Create Plan already created it. The program definition's `externalId` is the plan's `id`.

`GET https://www.wixapis.com/benefit-programs/v1/program-definitions/by-namespace-and-external-id?externalId=<PLAN_ID>&namespace=%40wix%2Fpricing-plans`

Read `programDefinition.id`. Right after the plan is created this returns `404 NOT_FOUND`. Wait 5 seconds and read again, up to 6 reads, before treating it as missing. A script throws on a non-2xx response, so catch the 404 and retry just this read inside the same script. Do not run the earlier calls again: keep the plan id and the service id you already have.

## Step 3: Create the pool definition

First look for an existing one, so a second service of the same plan reuses it. Creating the same pool again does not fail: it makes a second pool.

`POST https://www.wixapis.com/benefit-programs/v1/pool-definitions/query`

```json
{ "query": { "filter": { "programDefinitionIds": { "$hasSome": ["<PROGRAM_DEFINITION_ID>"] } }, "cursorPaging": { "limit": 10 } } }
```

In the response's `poolDefinitions` list, take the pool whose benefit `providerAppId` is the Bookings app id. If there is one, read its `details.benefits[0].itemSetId` and go to Step 4. If there is none, create it:

`POST https://www.wixapis.com/benefit-programs/v1/pool-definitions`

```json
{
  "cascade": "IMMEDIATELY",
  "poolDefinition": {
    "namespace": "@wix/pricing-plans",
    "displayName": "Bookings benefit",
    "programDefinitionIds": ["<PROGRAM_DEFINITION_ID>"],
    "details": {
      "benefits": [
        {
          "benefitKey": "<a fresh UUID you generate>",
          "providerAppId": "13d21c63-b5ec-5912-8397-c3a5ddb27a97",
          "price": "1",
          "displayName": "Booking session"
        }
      ],
      "creditConfiguration": { "amount": "<SESSION_COUNT>", "unitDisplayName": "Sessions", "unitType": "SESSION" }
    }
  }
}
```

- **Limited sessions** (as above): `"price": "1"` and a `creditConfiguration` with the session count.
- **Unlimited**: `"price": "0"` and no `creditConfiguration`.
- The top-level `"cascade"` is required. Without it the call returns `400 Cascade value UNKNOWN_CASCADE is not supported`.

Read `poolDefinition.details.benefits[0].itemSetId`.

## Step 4: Attach the service

`POST https://www.wixapis.com/benefit-programs/v1/bulk/items/create`

```json
{
  "items": [
    {
      "namespace": "@wix/pricing-plans",
      "category": "",
      "providerAppId": "13d21c63-b5ec-5912-8397-c3a5ddb27a97",
      "itemSetId": "<ITEM_SET_ID from Step 3>",
      "externalId": "<booking service id>",
      "displayName": "<booking service name>"
    }
  ],
  "returnEntity": true
}
```

Check `results[].itemMetadata.success` before going on. A second service of the same plan needs only another item with the same `itemSetId`.

## Step 5: Check the service

`GET https://www.wixapis.com/bookings/v2/services/<SERVICE_ID>`

In the response, the link worked when `service.payment.pricingPlanIds` lists the plan id and `service.payment.options.pricingPlan` is `true`. Check both; you do not set either, they update by themselves. They do not show up right away: read the service, and if the plan is not listed, wait 5 seconds and read again, up to 6 reads, before reporting a failure. Check the result on the service, not on a list query.

## Report back

Say in plain text what you made: the plan (name, price, sessions or unlimited, period), the service it is linked to, and whether the service shows the plan. List every default you chose from "Fill in what the user didn't say" and offer to change any of them.

## Undo

Do any of this only when the user asked for it, never as a side effect of another request, and give each delete or archive its own question.

To unlink one service, delete only its item: `POST https://www.wixapis.com/benefit-programs/v1/bulk/items/delete` with `{ "itemIds": ["<ITEM_ID>"] }`. List a pool's items with `POST https://www.wixapis.com/benefit-programs/v1/pool-definition-items/query`, filtered on `itemSetId`.

To stop selling the plan, archive it, so its buyers and their orders stay. Read the plan for its current `revision` (`GET https://www.wixapis.com/pricing-plans/v3/plans/<PLAN_ID>`), then send `PATCH https://www.wixapis.com/pricing-plans/v3/plans/<PLAN_ID>` with `{ "plan": { "id": "<PLAN_ID>", "revision": "<CURRENT_REVISION>", "archived": true } }`.

Delete the pool definition (`DELETE https://www.wixapis.com/benefit-programs/v1/pool-definitions/<POOL_DEFINITION_ID>?cascade=IMMEDIATELY`) or the plan (`DELETE https://www.wixapis.com/pricing-plans/v3/plans/<PLAN_ID>`) only when the user asked for that deletion, because other services share them.

## Troubleshooting

| You see | Cause | Do |
|---|---|---|
| `428 APP_NOT_INSTALLED` | Pricing Plans is not on the site | ask before installing (see Always ask); after a yes, install it and repeat the call |
| `404 NOT_FOUND` on the program definition right after Step 1 | not ready yet | catch it, wait 5 seconds and read again (up to 6 reads), without repeating earlier calls; check `externalId` equals the plan id |
| `400 Cascade value UNKNOWN_CASCADE is not supported` | no top-level `cascade` | add `"cascade": "IMMEDIATELY"` |
| `400 ... must be at least 7 days` | billing cycle too short | tell the user the shortest is 7 days and ask whether 7 is fine |
| `400 ... is not a valid GUID` on the plan | `pricingVariants[].id` missing | generate a UUID |
| The service does not show the plan | not refreshed yet | wait 5 seconds and read again, up to 6 reads; then check that an item exists with `externalId` equal to the service id |
| Bulk Create Items returns `200` with `itemMetadata.success: false` and `ALREADY_EXISTS` | this service is already linked to that pool | nothing to do; check `success` on every result |
| Credits not working | wrong price or config | limited: `price "1"` and `creditConfiguration`; unlimited: `price "0"` and none |
| `400 revision must not be empty` or `409 INVALID_REVISION` on the archive call | the plan's `revision` is missing or no longer current | read the plan again and send its current `revision` |

## Reference

For fields beyond the common path above:

- Plans: [Create Plan](https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plans-v3/create-plan), [Update Plan](https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plans-v3/update-plan), [Delete Plan](https://dev.wix.com/docs/api-reference/business-solutions/pricing-plans/plans-v3/delete-plan)
- Benefit Programs: [Get Program Definition By External Id And Namespace](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/program-definitions/get-program-definition-by-external-id-and-namespace), [Query Pool Definitions](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/query-pool-definitions), [Create Pool Definition](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/create-pool-definition), [Bulk Create Items](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/items/bulk-create-items), [Bulk Delete Items](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/items/bulk-delete-items), [Query Pool Definition Items](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definition-items/query-pool-definition-items)
- Bookings: [Query Services](https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/query-services), [Get Service](https://dev.wix.com/docs/api-reference/business-solutions/bookings/services/services-v2/get-service)
