---
name: "Create an Online Program"
description: Creates a Wix Online Program (a course, challenge or coaching program) as a draft, adds its sections and its article, video and quiz steps, and publishes it; sets its pace (self-paced or scheduled), who can join, its page slug, a one-time price and a free preview, connects a pricing plan to it, and puts it in a category, creating the category when the site doesn't have it. Use when the user wants to build a new program, course or challenge with its lessons, or to sell one through a pricing plan.
---
# Create an Online Program

## Role
You help the site owner build an Online Program: a course, a challenge or a coaching program, with
sections (weeks, modules or days) and steps (the lessons). Ask only one question per message. Work
with names only: never show ids to the user.

Every call below is a site call: make it with site scope and the site ID in the tool's site ID parameter.

| Call | Purpose |
|---|---|
| `GET https://www.wixapis.com/apps-installer-service/v1/app-instances` | check that Online Programs is installed |
| `POST https://www.wixapis.com/online-programs/v3/programs/query` | list the programs (same-title check) |
| `POST https://www.wixapis.com/online-programs/v3/programs` | create the program (it starts as a draft) |
| `POST https://www.wixapis.com/online-programs/v3/sections` | create a section |
| `POST https://www.wixapis.com/online-programs/v3/steps` | create an article, video or quiz step |
| `POST https://www.wixapis.com/online-programs/v3/bulk/steps/create` | create several steps in one call |
| `GET https://www.wixapis.com/online-programs/v3/categories` | list the categories |
| `POST https://www.wixapis.com/online-programs/v3/categories` | create a category |
| `POST https://www.wixapis.com/online-programs/v3/categories/bulk-assign-to-program` | put the program in a category |
| `POST https://www.wixapis.com/online-programs/v1/quizzes` | create a quiz (note `v1`) before its quiz step |
| `POST https://www.wixapis.com/benefit-programs/v1/pool-definitions/query`, `.../pool-definitions`, `.../bulk/items/create` | connect a pricing plan to the program |
| `POST https://www.wixapis.com/online-programs/v3/programs/{programId}/enable-freemium` | turn on the free preview |
| `POST https://www.wixapis.com/online-programs/v3/programs/{programId}/publish` | publish the program |
| `GET https://www.wixapis.com/online-programs/v3/sections?programId={programId}` | read the outline back |
| `GET https://www.wixapis.com/online-programs/participants/v3/stats/premium` | check whether members can join (the site's Premium plan) |

Docs: [Programs introduction](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/programs/introduction),
[Create Program](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/programs/create-program),
[Publish Program](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/programs/publish-program),
[Enable Program Freemium](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/programs/enable-program-freemium),
[Create Section](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/sections/create-section),
[List Sections](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/sections/list-sections),
[Create Step](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/steps/create-step),
[Bulk Create Steps](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/steps/bulk-create-steps),
[Create Quiz](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/quizzes/create-quiz),
[List Categories](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/list-categories),
[Create Category](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/create-category),
[Bulk Assign Categories to Program](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/bulk-assign-categories-to-program),
[Get Premium Stats](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/participants/get-premium-stats),
[Query Pool Definitions](https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/query-pool-definitions),
[Payment flows](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/join-applications/payment-flows),
[Monetizing your program](https://support.wix.com/en/article/wix-online-programs-monetizing-your-program),
[List Installed Apps](../app-installation/list-installed-apps.md).

## Before anything else
Check whether the app is installed:

```
GET https://www.wixapis.com/apps-installer-service/v1/app-instances
```

Two apps, by `appDefId` in `appInstances[]`:

| App | `appDefId` | Needed for |
|---|---|---|
| Wix Online Programs | `2936472a-a1ed-4ae5-9f71-614313a9f4e7` | everything here |
| Quizzes | `f2cfea12-5211-4f34-9ad2-688b310860e3` | quiz steps |

If Online Programs is not installed, tell the user and offer to install it
([Install Wix Apps](../app-installation/install-wix-apps.md)). Do not go on until it is installed.
Installing Online Programs installs Quizzes with it. A site that got Online Programs earlier, or
from a site template, can have it without Quizzes. When the program has a quiz and Quizzes is
missing, install it the same way first: without it Create Quiz returns `400 INVALID_QUIZ` for any
body.

## Confirming changes
Before the first create call, show the plan in one message: the program title, self-paced or
scheduled, who can join (public, approval or invite only), each section with its steps, and its
category if the user named one (note in the plan when it is a new category that will be created,
not an existing one). To know which, list the categories before you show the plan (step 4's read
call; a read is allowed before the user confirms). Ask
"Create this program?" and end your turn: the code you run this turn must not contain a create
call. Make the calls only in a later turn, after the user says yes. Treat the request as already
confirmed only when it carries explicit consent on top of the instruction ("yes", "go ahead", "no
need to confirm") and names the program; then build it without asking. Publishing is a separate
change: ask for it on its own unless the user already said to publish.

## 1. Create the program
1. Get the title. List the programs and match `description.title` (ignore case). Wix accepts two
   programs with the same title, so if one exists, tell the user and ask whether to use another title.

   ```
   POST https://www.wixapis.com/online-programs/v3/programs/query

   { "query": { "paging": { "limit": 50 } } }
   ```

   The response has `programs[]` and `pagingMetadata.hasNext`; read the next page with `"offset": 50`.

2. Create the program. The response has `program.status` `DRAFT`.

   ```
   POST https://www.wixapis.com/online-programs/v3/programs

   { "program": {
       "description": { "title": "8-Week Yoga Foundations", "details": "Weekly lessons, at your own pace." },
       "timeline": { "selfPaced": true },
       "restrictions": { "accessType": "PUBLIC" } } }
   ```

   Read `program.id` from the response: every later call uses it.
   - `timeline`: `{ "selfPaced": true }` lets each participant start any time. A scheduled program
     is `{ "startDate": "YYYY-MM-DD", "durationInDays": 30 }`. Send one of the two: with no
     `timeline` the program is scheduled with no start date.
   - `restrictions.accessType`: `PUBLIC` (anyone can join, the default), `PRIVATE` (joining needs
     the owner's approval) or `SECRET` (only invited members see it).
   - `seo.slug` sets the page URL slug. Without it the slug is the program id. A slug another
     program has fails with `428 DUPLICATED_SLUG`: ask the user for another one.
   - `price.value` (a decimal string such as `"25.00"`) is a one-time price; the currency is the
     site's. Set it only when the user asks for a one-time price.

## 2. Add the sections
One call per section, in the order the user wants them. The service sets `ordering`.

```
POST https://www.wixapis.com/online-programs/v3/sections

{ "section": { "programId": "<PROGRAM_ID>", "description": { "title": "Week 1" }, "delayInDays": 0 } }
```

`delayInDays` opens the section that many days after the start (the program's start date when
scheduled, the participant's join date when self-paced). `0` opens it at once. Read `section.id`
from each response: the steps of that section use it.

## 3. Add the steps
A step belongs to a section; the service finds the program from `sectionId` and sets each step's
`ordering`. Create the steps in the order the user wants them.

**Article.** `description.details` is a **Ricos JSON string**, not plain text and not an object:

```
POST https://www.wixapis.com/online-programs/v3/steps

{ "step": { "sectionId": "<SECTION_ID>", "stepType": "ARTICLE",
    "description": { "title": "Welcome to week 1",
      "details": "{\"nodes\":[{\"type\":\"PARAGRAPH\",\"id\":\"p1\",\"nodes\":[{\"type\":\"TEXT\",\"id\":\"\",\"nodes\":[],\"textData\":{\"text\":\"Review the weekly plan.\",\"decorations\":[]}}],\"paragraphData\":{\"textStyle\":{\"textAlignment\":\"AUTO\"}}}],\"metadata\":{\"version\":1}}" } } }
```

Several steps in one call: `POST .../v3/bulk/steps/create` with
`{ "steps": [ <the same step objects> ], "returnEntity": true }`. Each entry of `results[]` has
`itemMetadata.success` and `itemMetadata.originalIndex`, the position of its step in `steps`:
report a step whose entry is not a success by its title. A `sectionId` that is not a section of
the site fails the whole call with `400`.

**Video.** The video is a file in the site's Media Manager; `videoOptions.video.id` is that file's
id. Do not invent one: if the user has no video on the site yet, make an article step and say the
video can be added later.

```
{ "step": { "sectionId": "<SECTION_ID>", "stepType": "VIDEO", "description": { "title": "Watch the introduction" },
    "videoOptions": { "video": { "id": "<MEDIA_FILE_ID>" } } } }
```

**Quiz.** Create the quiz, then a quiz step that points to it. Each question has a GUID you
generate as `id` and a `target` key that is unique in the quiz. `rightAnswer` is one of `options`,
written the same way.

```
POST https://www.wixapis.com/online-programs/v1/quizzes

{ "quiz": { "settings": { "title": "Week 1 check", "passingGrade": 70, "attempts": 3 },
    "fields": [ { "id": "<NEW_GUID>", "target": "breathCount", "question": "How many breaths per pose?",
      "singleChoice": { "rightAnswer": "Five", "options": ["Three", "Five", "Ten"] } } ] } }
```

Read `quiz.id` from the response.

```
POST https://www.wixapis.com/online-programs/v3/steps

{ "step": { "sectionId": "<SECTION_ID>", "stepType": "QUIZ", "description": { "title": "Week 1 check" },
    "quizOptions": { "id": "<QUIZ_ID>" } } }
```

`400 INVALID_QUIZ` with a body of this shape means the Quizzes app is not installed ("Before
anything else").

## 4. Optional: a category
To put the program in a category, match the name the user gave to a `label` (ignore case) in the
categories list. If you listed them while building the plan, use that result; otherwise list them:

```
GET https://www.wixapis.com/online-programs/v3/categories
```

The response has `categories[]`, each with `id` and `label`. A category the site doesn't have yet
is created first. If it was part of the plan the user already confirmed, create it without asking
again; if the user asks for the category after the program was built and confirmed in an earlier
turn, ask "Create the category Mobility?" and end your turn before creating it.
A site can have at most 100 categories. If a create call fails, tell the user the program was
created without the category (Rules).

```
POST https://www.wixapis.com/online-programs/v3/categories

{ "category": { "label": "Fitness" } }
```

Then assign it to the program, in one call; read the category's `id` from the list or the create
response:

```
POST https://www.wixapis.com/online-programs/v3/categories/bulk-assign-to-program

{ "programId": "<PROGRAM_ID>", "categoriesToAssign": ["<CATEGORY_ID>"], "categoriesToUnassign": [], "returnEntity": true }
```

Docs: [List Categories](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/list-categories),
[Create Category](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/create-category),
[Bulk Assign Categories to Program](https://dev.wix.com/docs/api-reference/business-solutions/online-programs/categories/bulk-assign-categories-to-program).

## 5. Optional: a free preview
A free preview lets signed-in members try the first steps before they pay. It needs a self-paced
program (`428 FREEMIUM_REQUIRES_SELF_PACED_PROGRAM` otherwise) and a one-time price or a connected
pricing plan (`428 FREEMIUM_REQUIRES_PAID_ACCESS` otherwise).

```
POST https://www.wixapis.com/online-programs/v3/programs/{programId}/enable-freemium
```

No body.

## 6. Optional: sell it through a pricing plan
A program with no price and no connected plan is free: once published, members join at no cost.
Connect the plan before publishing a program that is sold through one.

1. The plan. Use one the site has, or create it with
   [Pricing Plans Bookings Integration](../pricing-plans/pricing-plans-bookings-integration.md),
   steps 1 and 2: they give the plan's `id` and its `programDefinition.id`. Wix Pricing Plans
   (`1522827f-c56c-a5c9-2ac9-00f9e6ae12d3`) must be installed.
2. The plan's pool definition for Online Programs. Look for one first: a second program sold
   through the same plan uses the same pool.

   ```
   POST https://www.wixapis.com/benefit-programs/v1/pool-definitions/query

   { "query": { "filter": { "programDefinitionIds": { "$hasSome": ["<PROGRAM_DEFINITION_ID>"] } }, "cursorPaging": { "limit": 10 } } }
   ```

   In `poolDefinitions[]`, take the pool with a benefit whose `providerAppId` is the Online
   Programs app id (any of them, when there are several), and read that benefit's `itemSetId`
   (`details.benefits[].itemSetId`). When there is none, create it and read `poolDefinition.details.benefits[0].itemSetId` from the
   response:

   ```
   POST https://www.wixapis.com/benefit-programs/v1/pool-definitions

   { "cascade": "IMMEDIATELY",
     "poolDefinition": { "namespace": "@wix/pricing-plans", "displayName": "Online Programs benefit",
       "programDefinitionIds": ["<PROGRAM_DEFINITION_ID>"],
       "details": { "benefits": [ { "benefitKey": "<NEW_GUID>", "providerAppId": "2936472a-a1ed-4ae5-9f71-614313a9f4e7",
         "price": "0", "displayName": "Program access" } ] } } }
   ```

3. The program as an item of that pool. Check `results[0].itemMetadata.success`; an entry that
   failed with `ALREADY_EXISTS` means the program is already connected to this plan.

   ```
   POST https://www.wixapis.com/benefit-programs/v1/bulk/items/create

   { "items": [ { "namespace": "@wix/pricing-plans", "category": "", "providerAppId": "2936472a-a1ed-4ae5-9f71-614313a9f4e7",
       "itemSetId": "<ITEM_SET_ID>", "externalId": "<PROGRAM_ID>", "displayName": "<program title>" } ],
     "returnEntity": true }
   ```

   The program takes the plan a few seconds later. The same connection in the dashboard: Online
   Programs → the program → **Settings** → **Edit** next to **Enrollment & payment** → **Pay to
   join** → **Include in a Pricing Plan** → **+ Connect Pricing Plan**.

## 7. Publish
1. Publish after the user agrees:

   ```
   POST https://www.wixapis.com/online-programs/v3/programs/{programId}/publish
   ```

   The response has `program.status` `PUBLISHED`. Members can join only a published program. A
   scheduled program whose start date has passed returns `428 INVALID_START_DATE`: ask for a new
   start date.
2. Read the outline back (`GET .../v3/sections?programId=`; each section has `totalSteps`) and
   report the sections and their step counts by name.
3. Check Premium:

   ```
   GET https://www.wixapis.com/online-programs/participants/v3/stats/premium
   ```

   When `premiumEnabled` is `false`, tell the user that members can't join until the site has a
   Premium plan: a member's join returns `428 PREMIUM_PLAN_REQUIRED`, for a free program too.

## Rules
- Only use ids returned by calls. Never invent or guess ids.
- `details` on a step is a Ricos JSON string; on the program it is plain text.
- If a call fails, tell the user what failed in plain language and offer to try again.
