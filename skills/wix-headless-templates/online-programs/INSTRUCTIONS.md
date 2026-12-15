# Online Programs — playbook

The online-programs machinery ships as files: program reads (list, by slug, by id), the join state
and the join, the plan checkout of a sold program, the participant flow (the steps with their lock
rules, a step's body, completing a step, progress) and "My programs", typed end to end. **The
presentation is yours**: you design and build the program card, the listing, the program page and
the lesson view on the shipped hooks and DTOs, plus the home page and the brand. You never write
join, payment, lock or progress logic.

A course ("8-week yoga course with weekly video lessons"), a challenge ("21-day challenge") or a
coaching program is one Wix Online Program: sections (weeks, modules, days) of steps (article and
video lessons). Members join; a free program at once, a sold one through a pricing plan.

**Deploy it with `members`** (`deploy.mjs members online-programs`): joining, reading a lesson and
progress are member calls, and the `members` vertical owns the login and the session. Without it
the site shows programs and outlines, and every program page says "Log in to join" with nowhere to
log in. Add `pricing-plans` when the brief sells a program (the plans are made by its seed).

## The file map (deployed into `src/`)

**On Astro and React the shipped files are tested and work as they are** — this table and the
contracts below are everything you need to use them, so don't spend the run reading their source.
Reading them is the right move when something is off or when the brief wants a behaviour they don't
offer. On `lib`, `static`, and a port the components don't deploy, and each wiring section below
opens with the files to read first. Files you edit: `SiteLayout.astro` and `styles/global.css`.
Files you **create** (skeletons below): your listing and program-page islands, the members wrapper,
and your home page.

| file | what it is |
|---|---|
| `wix/config.ts` · `wix/sdk.ts` | shared auth seam (deploy configures it — nothing to set by hand) |
| `wix/media.ts` · `wix/rich-content.ts` | `imgAttrs(url, sizes, ratio)` for every DTO image; the Ricos → sanitized HTML renderer the step body uses |
| `wix/online-programs/types.ts` | the DTOs — contracts inlined below |
| `wix/online-programs/programs.ts` | `fetchPrograms`, `fetchProgramBySlug`, `fetchProgramById`, `fetchProgramsByIds`, `fetchOutline` — visitor reads; the rules and mappers are in `programs-core.ts` (shared with the REST layer) |
| `wix/online-programs/participation.ts` | `fetchJoinState`, `joinProgram`, `startPlanCheckout`, `fetchParticipant`, `fetchCompletedStepIds`, `fetchStepContent`, `completeStep`, `fetchQuiz`, `submitQuiz`, `startPreview`, `fetchMyPrograms` — member calls (the session comes from `members`); the rules are in `participation-core.ts` and `quiz-core.ts` |
| `wix/online-programs/programs-store.ts` · `program-store.ts` · `participant-store.ts` · `quiz-store.ts` · `preview-store.ts` · `my-programs-store.ts` | the listing, join, participant, quiz, free-preview and my-programs state machines, framework-free (`getState`/`subscribe` + actions, one instance per surface); the hooks bind them to React, every other stack uses them directly |
| `hooks/online-programs/usePrograms.ts` · `useProgramJoin.ts` · `useParticipant.ts` · `useQuiz.ts` · `useFreePreview.ts` · `useMyPrograms.ts` | the React bindings — contracts below |
| `components/online-programs/JoinPanel.tsx` | the join control — neutral while unsettled, "Log in to join" for a visitor (no call), "Join" for a free program, "Get a plan to join" → Wix-hosted plan checkout for a sold one, the state's message otherwise; renders its `children(join)` once joined, and its `preview(join)` under the action for a member who has not joined — **wire as-is** |
| `components/online-programs/ParticipantView.tsx` | **REFERENCE** lesson view: progress bar, the outline with each step's access, the opened step (video + body), "Mark as complete"; a quiz step renders `QuizStep` |
| `components/online-programs/QuizStep.tsx` | **REFERENCE** quiz of a quiz step: the questions, Submit, the grade and the attempts left; a pass completes the step |
| `components/online-programs/PreviewView.tsx` | **REFERENCE** free preview: the outline, the free steps to open (video + body, no completion), the others locked until the member joins |
| `components/online-programs/ProgramView.tsx` | **REFERENCE** program-page island: `JoinPanel` → `ParticipantView`; `PreviewView` before the member joins when `program.freePreview` |
| `components/online-programs/ProgramsView.tsx` (+ `ProgramCard`) · `MyProgramsView.tsx` | **REFERENCE** listing and my-programs |
| `styles/global.css` | **the design system**: Tailwind v4 + the `@theme` tokens (shared across verticals) |

Astro stack additionally gets:

| file | what it is |
|---|---|
| `layouts/SiteLayout.astro` | site chrome — **yours to brand** (keep the `seo-tags` slot + global.css import). If another vertical is deployed too, its layout won — add a Programs nav link there |
| `pages/programs.astro` | SSR listing — **keep the frontmatter**, swap the island import to YOUR component |
| `pages/programs/[slug].astro` | SSR program page, a real 404 on an unknown slug, the public outline in the HTML — a Wix **item page**: keep `wixMetadata`, `loadSEOTagsServiceConfig` (`CHALLENGES_PAGE`) and `<SEO.Tags slot="seo-tags">`, and don't add your own title/description/og tags; swap the island to your members wrapper (below) |

## What you build — the design job

1. **The program card + listing** — image (16:9), title, the start line ("Start any time" /
   "Starts Jan 12, 2027"), step count and duration, the price line when there is one; skeletons
   while loading and an honest empty state — on `usePrograms`.
2. **The program page** — the pitch above the fold (image, title, description, what you get), the
   shipped `JoinPanel`, the public outline (section titles and step titles — already server-rendered
   in the page; restyle it), and, once joined, the lesson view.
3. **The lesson view** — your `ParticipantView`: progress, the outline with done / locked / open
   steps, the opened step (a `<video>` for `videoUrl`, the sanitized `html` body), "Mark as complete".
4. **My programs** (when the brief has an account area) — on `useMyPrograms`.
5. **The home page** — hero, a featured-programs strip (fetch in frontmatter), the story.

Plus the **theme** (`@theme` block, one edit) and the **chrome** (`SiteLayout`, one pass).

### The contracts your components consume

```ts
interface ProgramSummary {
  id: string; slug: string; title: string; description: string;
  imageUrl: string;            // https, 16:9 (PROGRAM_IMAGE_RATIO); "" when none
  selfPaced: boolean; startDate: string;   // "YYYY-MM-DD" for a scheduled program, else ""
  startLabel: string;          // "Start any time" | "Starts Jan 12, 2027"
  durationInDays: number | null; stepCount: number; sectionCount: number;
  price: string;               // "$49.00" one-time price, "" when none (sold programs go through plans)
  access: "PUBLIC" | "PRIVATE" | "SECRET";
}
interface ProgramDetail extends ProgramSummary {
  resolveStepsInOrder: boolean; hideFutureSteps: boolean;
  sections: { id: string; title: string; delayInDays: number;
              steps: { id: string; sectionId: string; title: string; type: "ARTICLE" | "VIDEO" | "QUIZ";
                       preview: boolean /* in the free preview */ }[] }[];
  freePreview: boolean;        // Freemium on: a logged-in member reads the `preview` steps before joining
}
interface JoinState {
  status: "visitor" | "can-join" | "joined" | "awaiting-approval" | "checkout"
        | "not-for-sale" | "invite-only" | "declined" | "unavailable";
  participantId: string | null;  // set when joined
  planIds: string[];             // the plans that sell it, when "checkout"
  message: string;               // the line to show for the non-action states
}
// The participant's steps: OutlineStep + access
interface ParticipantStep { id; title; type; access: "available" | "completed" | "locked" | "hidden";
  opensOn: string /* "YYYY-MM-DD" when locked by date */; lockReason: "" | "date" | "order"; }
interface StepContent { id; title; type; html: string /* sanitized */; text: string; videoUrl: string /* https mp4 or "" */; quizId: string /* QUIZ steps */; }
interface Quiz { id; title; questions: { target; question; kind: "single" | "multi" | "short" | "long"; options: { label; value }[]; required }[]; supported: boolean; }
interface QuizResult { submissionId; passed: boolean; earnedGrade: number | null; passingGrade: number | null; remainingAttempts: number | null; }
interface Progress { completed: number; available: number; percent: number; status: string; }

usePrograms({ initialPrograms? })                    // → { programs: ProgramSummary[] | null, error }
useProgramJoin(programId, session, { client? })      // → { join, loading, busy, error, apply(), checkout(planId, options?) }
useParticipant({ program, participantId, client? })  // → { sections, progress, current, pendingId, error, open(stepId), complete(stepId, quizSubmissionId?) }
useQuiz({ quizId, complete(submissionId), participantId?, client? }) // → { quiz, answers, result, completed, noAttemptsLeft, busy, error, setAnswer(target, value), submit() }
useFreePreview({ program, client? })                 // → { current, pendingId, error, open(stepId) } — a member who has not joined
useMyPrograms(session, { client? })                  // → { rows: (MyProgram & { program: ProgramSummary })[] | null, error }
// session = the members vertical's useMember(): { loggedIn, loading }
```

Rules the stores already apply — render them, don't re-implement them:

- **Locks.** Self-paced: a section opens `delayInDays` after the member joined. Scheduled: after the
  program's start date. "Today" is the day in the participant's enrollment time zone. In both modes,
  `resolveStepsInOrder`: only the first unfinished step is open; `hideFutureSteps`: a locked step is
  `hidden` (don't render it). The API itself serves every
  step's body to a participant, so the lock is a UI rule: `open()` and `complete()` refuse a locked
  step.
- **Suspended.** When the plan that granted a program expires, Wix suspends the member's
  application: the panel offers the plan checkout again (`checkout`), not a new Join.
- **Progress** is Wix's, re-read about 2.5 s after a completion (Wix computes it asynchronously);
  the completed step shows done at once.
- **Quiz steps.** The member takes the quiz on the page (`QuizStep`, on `useQuiz`): single choice,
  multiple choice, short and long text. Wix grades each submit; a fail shows the grade and the
  attempts left, a pass completes the step, so the next in-order step opens. A submit is one of the
  member's attempts: never retry it on its own (after a pass whose save failed, `submit()` retries
  only the save, also from a new store for that participant and quiz in the same browser session). The questions come from the quiz's Wix Forms form (a member can't read Get Quiz),
  with no answer key. A quiz with another kind of question (`quiz.supported` false) keeps the note to
  take it in the Wix app.
- **Free preview.** "Try the first lesson free" is Wix's Freemium on the sold program (seed
  `freePreviewSteps`), never a copy of the lessons in a free program. The steps before Wix's paywall
  divider are `preview`; a logged-in member who has not joined opens them (`useFreePreview`: the
  first `open()` starts the member's preview, then loads the body), and the rest stays behind "Get
  a plan to join". A visitor gets the outline only. No completion and no progress: those start when
  the member joins.

### The islands you create — skeletons

```tsx
// src/components/online-programs/ProgramPage.tsx — the members wrapper, two lines of logic.
// Mount it client:only="react" in pages/programs/[slug].astro in place of ProgramView.
import ProgramView from "./ProgramView";            // or YOUR program-page island with the same props
import { useMember } from "../../hooks/members/useMember";  // the members vertical
import type { ProgramDetail } from "../../wix/online-programs/types";

export default function ProgramPage({ program }: { program: ProgramDetail }) {
  const session = useMember();                       // hooks first
  return <ProgramView program={program} session={session} loginHref="/login?returnTo={returnTo}" />;
}
```

```tsx
// Your program-page island: JoinPanel is shipped — wrap YOUR lesson view in it.
<JoinPanel programId={program.id} session={session}>
  {(join) => <YourLessonView program={program} participantId={join.participantId!} />}
</JoinPanel>
// YourLessonView: const { sections, progress, current, pendingId, error, open, complete } = useParticipant({ program, participantId });
// sections === null → skeleton; step.access "locked" → title + (step.lockReason === "order" ? "Finish the earlier steps first" : `Opens ${formatDay(step.opensOn)}`);
// "hidden" → nothing; open(step.id) → current; current.videoUrl → <video controls src>; current.html → dangerouslySetInnerHTML (already sanitized);
// "Mark as complete" → complete(current.id), disabled while pendingId === current.id. None for a QUIZ step: render
// <QuizStep key={current.id} quizId={current.quizId} completed={step.access === "completed"} complete={(id) => complete(current.id, id)} participantId={participantId} /> (or your own on useQuiz).
```

```tsx
// src/pages/my-programs.astro (when the brief has an account area): <MyPrograms client:only="react" />,
// with a two-line wrapper like ProgramPage that passes useMember() to MyProgramsView or your own list.
```

### The reference files for stacks where the components don't deploy

On `lib`, `static`, and a port, nothing under `components/` or `hooks/` arrives. The stores do —
`wix/online-programs/programs-store.ts`, `program-store.ts`, `participant-store.ts`,
`preview-store.ts`, `my-programs-store.ts` — so you never rewrite them: create a store per surface, `subscribe`, render
from `getState()`, call its actions. Read first:

1. `components/online-programs/JoinPanel.tsx` — the join control: each state and what it shows.
2. `components/online-programs/ParticipantView.tsx` — the lesson view: the four step states, the
   body, the completion.

Under `templates/online-programs/app/`.

### Wiring — Astro (default)

1. Set the `@theme` tokens; brand `SiteLayout.astro` (or merge a Programs link into the other
   vertical's layout).
2. Write `ProgramPage.tsx` (above) and your islands under `src/components/online-programs/` (new
   names — don't overwrite the references); swap the island imports in `pages/programs.astro`
   (`client:load` with `initialPrograms`) and `pages/programs/[slug].astro` (`client:only="react"`
   with `program`). Batch the Writes.
3. Write `pages/index.astro` (home) — it exists from the scaffold; Read it before overwriting.

The members login writes the session cookie the shared SDK seam reads, so the member calls run as
the member with no extra wiring.

### Wiring — another JS framework (`--stack lib`: Vue, Svelte, Solid, plain Vite)

Read the reference files above first. `deploy.mjs members online-programs --stack lib` put the data
layer in `src/wix/`. Bind the stores with your framework's external-store primitive.
`createProgramsStore({ initialPrograms? })` per listing (`start()`/`stop()`);
`createProgramStore({ programId, client })` per program page, `check(session)` whenever the members
session changes, `join()`, `checkout(planId)`; once `join.status === "joined"`,
`createParticipantStore({ program, participantId: join.participantId, client })`, `start()`,
`open(id)`, `complete(id)`. **`client`**: the shared seam holds a VISITOR token on this stack; pass
the modules bound to the member's client (`participation.ts` header shows the `createClient` call).
Routes `/programs`, `/programs/:slug` (`fetchProgramBySlug`, null → your 404).

### Wiring — static site (`--stack static`, no bundler)

Read `static.md` in this folder: the whole playbook for this stack in one file.

### Wiring — server-rendered, another language (Flask, Laravel, Rails, …)

Run `deploy.mjs members online-programs --stack static` in the project folder anyway: `js/wix/` is
both the browser code and the readable spec. **Reads on the server:** port `js/wix/programs.ts` and
`programs-core.ts` (the same functions and DTOs as dicts, one anonymous visitor token per process)
and render the listing and the program page with its outline in your templates, so titles and
lessons are in the HTML. **Member actions in the browser:** the join, the lesson view and progress
on the stores in `js/wix/` exactly as `static.md` shows — the member's token stays in the browser.
Routes stay `/programs`, `/programs/<slug>`.

### Wiring — React SPA (Vite etc.)

Import `./styles/global.css` once at the entry. `/programs` → your listing (`usePrograms()` fetches
client-side); `/programs/:slug` → `fetchProgramBySlug(slug)` then your program page with
`session={useMember()}` and `client` = the member-bound modules (the shared seam is a visitor here).
Routes on Wix hosting: the host serves files only, so a clean route answers 404 when loaded directly —
hash routes, or one HTML file per route, decided before the first route is written (SKILL.md step 1).

## Hard rules

- **Join, pay, unlock and complete only through the shipped exports.** Never build a checkout URL,
  never mark a step done or a member joined yourself, never compute progress.
- **A sold program is sold through a pricing plan.** The checkout is `startPlanCheckout` (a Wix
  redirect session, `paidPlansCheckout`). A program with only a one-time price is `not-for-sale`
  headless — sell it through a plan (SEED.md).
- **No success theater.** Returning from checkout is not proof of payment: the page re-reads the
  join state when it loads, and shows the lessons only when it is `joined`.
- **Every join status is a normal state** — render its `message`, never an error box for
  `awaiting-approval`, `invite-only`, `not-for-sale` or `unavailable`.
- **A locked step is a normal state**: show when it opens, never its body.
- **Visitors make no member call.** The stores already skip them; don't add one.
- **Step HTML comes sanitized** from the core — insert it as is; don't parse or rebuild Ricos.
- **Item-page SEO is Wix's**: on the program page don't add your own `<title>`, description or og
  tags; the owner edits them in the dashboard.
- Theme through the `@theme` tokens; live data or an honest empty state — never mock programs or
  lessons. **Call every hook before any conditional return.**

## Members, Premium, and what a visitor sees

- A **visitor** sees the listing, the program page and the outline (titles only), and "Log in to
  join" — the login is the `members` vertical's.
- A **member** joins. The site needs **Premium**: without it every join answers
  `PREMIUM_PLAN_REQUIRED` and the panel shows "Joining is not open yet. Please check back soon." —
  tell the owner (link below); it is not a code failure.
- A **PRIVATE** program waits for the owner's approval (`awaiting-approval`); a **SECRET** one is
  not listed, and `pages/programs/[slug].astro` answers 404 for it: that route is CDN-cached and
  its frontmatter reads as the logged-in member, so it serves only what any visitor may see.
  The reference My programs view lists a joined SECRET program without a link for that reason.
- The two pages are CDN-cached (`route-rules.json`). A failed read answers 500 on both; the program page
  answers 404 only for a slug that resolves to nothing. Keep that when you swap the
  islands: an empty page from a failed read would stay in the cache.

## Point the user to their dashboard

`{siteId}` is `siteId` in `wix.config.json`.

| page | URL |
|---|---|
| Programs | `https://manage.wix.com/dashboard/{siteId}/challenges` |
| One program (content, quizzes, participants, Settings → Enrollment & payment) | `https://manage.wix.com/dashboard/{siteId}/challenges/{programId}` |
| Pricing plans (sell a program) | `https://manage.wix.com/dashboard/{siteId}/pricing-plans` |
| Upgrade — members join only on a Premium site | `https://www.wix.com/upgrade/website?metaSiteId={siteId}` |
| Accept payments — a sold program needs a connected payment method | `https://manage.wix.com/dashboard/{siteId}/wix-cashier/payments` |

Give these links in the close, each as a full URL. Members join only on a Premium site, and a plan
sells only with a connected payment method: say both, never that students can already join and pay.
A lesson the user supplied no video for is an article: say the videos are not on the site yet and
that the owner adds them in the program's content (the one-program link).

To add or edit programs after the build, the `wix-manage` skill has the owner recipes (sections and
lessons, the outline, join requests).

## Seeding

Per `seed/SEED.md` — plain-data `programs.json` into `seed-online-programs.mjs` from the project
root: programs, sections, article, video and quiz steps, plan connections, free previews; additive and idempotent
by title. Seed a quiz only when the brief asks for one (`SEED.md` has the shape and the fallback: a
site that had Online Programs before the Quizzes app became its dependency, or one made from an
Online Programs template, answers `400 INVALID_QUIZ`). Seed `pricing-plans` first when the brief
sells the program, and pass the plan ids.
