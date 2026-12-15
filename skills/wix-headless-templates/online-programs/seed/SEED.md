# Online Programs — seeding

Seed by **running `seed-online-programs.mjs` with a content file** — don't hand-write the REST
calls. The script mints its own site token via the Wix CLI (logged-in session +
`wix.config.json` required), installs the Online Programs app if needed, and creates everything in
the right order: each program as a draft, its sections, its steps, the plan connections, then the
publish.

```bash
# from the project root (where wix.config.json lives):
node <SKILL_ROOT>/templates/online-programs/seed/seed-online-programs.mjs programs.json
```

To size what the site already has first (titles, status, pace, section and step counts):

```bash
node <SKILL_ROOT>/templates/online-programs/seed/read-site.mjs
```

`programs.json` is plain data — write it from the brief. **Default to 1–2 programs** with real
lessons: a course ("8-week yoga course") is one program with one section per week; a challenge
("21-day challenge") is one program with short daily steps. Each step gets 1–3 short paragraphs of
real text — the participant page shows them.

```json
{
  "programs": [
    { "title": "8-Week Yoga Foundations", "slug": "yoga-foundations",
      "description": "Eight weeks of short, guided lessons. A new week opens every seven days.",
      "image": { "prompt": "calm sunlit yoga studio with mats and plants, photographic" },
      "planIds": ["<plan id from the pricing-plans seed>"],
      "sections": [
        { "title": "Week 1: Breath and posture", "delayInDays": 0, "steps": [
          { "title": "Welcome", "paragraphs": ["Find a quiet space and a mat."] },
          { "title": "Lesson 1: Mountain pose", "type": "VIDEO",
            "videoUrl": "https://…/lesson-1.mp4", "paragraphs": ["Hold the pose for five breaths."] } ] },
        { "title": "Week 2: Standing flow", "delayInDays": 7, "steps": [
          { "title": "Lesson 2: Warrior one", "paragraphs": ["Step back and bend the front knee."] } ] }
      ] },
    { "title": "21-Day Mindful Challenge", "slug": "mindful-challenge", "resolveStepsInOrder": true,
      "sections": [ { "title": "Days 1–3", "steps": [
        { "title": "Day 1: Notice your breath", "paragraphs": ["Sit for three minutes."] },
        { "title": "Day 2: Body scan", "paragraphs": ["Move your attention from feet to head."] } ] } ] }
  ]
}
```

- `slug` — the program page address (`/programs/<slug>`). Omit it and the program id is the slug.
- `selfPaced` — `true` by default: each participant starts when they join, and a section opens
  `delayInDays` after that day. `false` makes a scheduled program and needs `startDate`
  (`"YYYY-MM-DD"`, not in the past — publish answers `428 INVALID_START_DATE`) and usually
  `durationInDays`; its sections open `delayInDays` after the start date for everyone.
- `accessType` — `"PUBLIC"` (default: members join at once) or `"PRIVATE"` (the owner approves
  each join). Don't seed `"SECRET"` — it is hidden from the listing.
- `hideFutureSteps`, `resolveStepsInOrder` — the program's step rules; the participant page shows
  locked steps from them. A challenge usually wants `resolveStepsInOrder: true`.
- `image` — `{ "url" }`, `{ "prompt" }` (AI, 16:9), `{ "path" }` (a file inside the project folder: copy the user's photo there first; any other path is skipped with a warning) or `{ "mediaId" }`; a failed image
  leaves the program without one and never fails the seed.
- Steps — `"ARTICLE"` (default) with `paragraphs`, or `"VIDEO"` with `videoUrl` (a public https
  `.mp4`, imported into the Media Manager) or `videoMediaId` (a video already in the site's Media
  Manager). A VIDEO step can carry `paragraphs` too. A video that can't be imported makes the step an
  ARTICLE and lists a warning. **Only use a video URL the user supplied** — never invent one.
  `"QUIZ"` with `quiz` (see below).
- `planIds` — sell the program through these pricing plans (see below). Omit for a free program.
- `freePreviewSteps` — with `planIds`, on a self-paced program: the first N steps are a free preview
  (see below). Omit for none.
- `publish` — `true` by default. A draft is not shown on the site.

**Quizzes — only when the brief asks for one.** A step with `quiz` is a quiz step: the seed creates
the quiz definition, then the step that points to it.

```json
{ "title": "Week 2 check", "type": "QUIZ",
  "quiz": { "passingGrade": 70, "attempts": 3, "questions": [
    { "question": "Which foot steps back in warrior one?", "options": ["Front", "Back"], "answer": "Back" },
    { "question": "Name the pose with both feet together.", "answer": "Mountain" } ] } }
```

Each question: `options` with an `answer` string is single choice, `options` with an `answer` list
is multiple choice, an `answer` without `options` is short text, and a question with neither is a
long-text answer (not graded). The `answer` must be one of the `options`. `passingGrade` (0–100) and
`attempts` are optional.

The member takes the quiz on the program page. In a program with `resolveStepsInOrder`, the steps
after a quiz open once the member passes it, so a quiz can sit anywhere in the program. Give
`attempts` enough room to fail once (or leave it out): a member with no attempts left can't pass.

A quiz that Wix refuses (`INVALID_QUIZ`, or the site's quiz step limit) is skipped with a warning,
and the rest of the program is still created. Any other failure leaves the program an incomplete
draft, like a failed lesson. A site
that had Online Programs before the Quizzes app became its dependency, or a site made from an Online
Programs site template, answers `400 INVALID_QUIZ` until the Quizzes app is installed: tell the
user to add the quiz in the dashboard (link below).

**No one-time price.** A headless member pays for a program only through a pricing plan: a program
with a one-time `price` and no plan answers `NO_PAID_PLAN_CONNECTED` at checkout, and the page shows
"not open for online sign-up". Sell it through a plan instead.

## Selling a program through a pricing plan

Seed the plans first with the `pricing-plans` seed (one plan per offer — "Yoga course, one-time
$49" is a `"one-time"` plan with `billingCycle: null`), then pass their ids as `planIds`. The seed
connects each plan through the Benefit Programs API (the plan's program definition → a pool
definition with Online Programs as the provider → one item per program) **before** it publishes.
A member's join then answers `PAYMENT_PENDING`, the program page shows "Get a plan to join", and
the button opens the Wix-hosted plan checkout. The result lists `plansConnected` per plan, with an
`error` when a connection failed (the program is created and stays a draft, see below). A plan
that already has programs connected takes the new one into the same pool.

## A free preview ("try the first lesson free")

When the brief lets people try a sold program before they pay, set `freePreviewSteps` on that
program (1 = the first step, Wix's default). Don't copy lessons into extra free programs. The seed
turns on Freemium after the plan is connected, and moves the paywall divider when N is more than 1.
On the site, a logged-in member who has not joined opens those steps from the program page
(`PreviewView`); the other steps stay locked behind "Get a plan to join". A visitor sees the outline
only: the preview needs a member. The result shows `freePreviewSteps` on the program, or a
warning when it was not set (no connected plan, a scheduled program, fewer than two steps, or a
failed call).

## The site needs Premium for members to join

On a site without a Premium plan, a member's join answers `428 PREMIUM_PLAN_REQUIRED` — for a free
program too. The page shows "Joining is not open yet. Please check back soon." That is not a
code failure: tell the user to upgrade (link below). Visitors still see the list, the program page
and its outline.

**Seeding is additive and idempotent by title — never delete or overwrite existing content.** A
program whose title already exists is reported under `existing` (with its `status`) and left
alone; to change one, edit it in the dashboard.

**A program the seed could not finish stays a draft.** Three cases, each with a line in the
program's `warnings`: a section or step call failed (`incomplete: true`; the rest of the batch
still runs), its plan connection failed (see `plansConnected`; published, any member could
join free), or its free preview failed (the free steps are not set). A rerun skips the title, so tell the user what is missing and give the program's
dashboard link: they finish it there (content, Settings → Enrollment & payment) and publish.

A program that failed before Wix created it is listed under `failed` (not `created`), and the
command exits with code 1. Fix the input (the error says what) and rerun: the seed retries it.

## Supplied content

The general rules are in `templates/shared/SUPPLIED-CONTENT.md`. For online programs, each course
or challenge the user lists is one program; its weeks, modules or days are sections, in order; its
lessons are steps with the user's own text as `paragraphs`. A lesson with a video the user supplied
(a public mp4 URL) is a `VIDEO` step with that `videoUrl`. A price becomes a pricing plan (above),
never a program `price`.

## Dashboard

`https://manage.wix.com/dashboard/{siteId}/challenges` — the programs; `…/challenges/{programId}`
— one program (content, quizzes, participants, Settings → Enrollment & payment for plans). Premium:
`https://www.wix.com/upgrade/website?metaSiteId={siteId}`.
