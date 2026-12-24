# Online programs on a static site

The pages are HTML files at the root of the site. They import the online-programs layer from
`/js/wix/`: the program reads, the member calls (join, checkout, a lesson's body, completing it,
progress, a quiz, a free preview) and six stores that hold the state and the rules. Nothing on the screen ships; every
element is yours, in the design of the site. This file shows how to drive the layer. The skeletons
show the calls and the fields and leave the markup to you.

Install it with the members layer: `deploy.mjs members online-programs --stack static`. Joining and
the lessons are member calls; the members login replaces the visitor token with the member's, so
they run as the member with no extra wiring.

## The layer

`/js/wix/programs.js`: `fetchPrograms()`, `fetchProgramBySlug(slug)` (null when the slug resolves to
nothing), `fetchProgramById(id)`, `fetchProgramsByIds(ids)`. A program summary carries `id`, `slug`,
`title`, `description`, `imageUrl` (https, 16:9, "" when none), `selfPaced`, `startLabel` ("Start any
time" / "Starts Jan 12, 2027"), `durationInDays` (null when none), `stepCount`, `sectionCount`,
`price` (formatted one-time price, "" when none), `access`. The detail adds `sections` — each with
`title`, `delayInDays` and `steps` (`id`, `title`, `type`: `ARTICLE`, `VIDEO` or `QUIZ`, `preview`) — plus
`resolveStepsInOrder`, `hideFutureSteps` and `freePreview`. These reads are public: a visitor gets titles only.

`/js/wix/participation.js`: the member calls; the pages reach them through the stores.

Six stores:

- `createProgramsStore()` in `/js/wix/programs-store.js` — the listing: state `programs` (null while
  loading, `[]` when none or the load failed) and `error`; `start()` loads.
- `createProgramStore({ programId })` in `/js/wix/program-store.js` — the join: state `join`,
  `loading`, `busy`, `error`; `check({ loggedIn, loading })` takes the member session (a visitor
  gets no call); `join()` applies; `checkout(planId)` sends the whole document to the Wix-hosted plan
  checkout. `join.status` is one of `visitor`, `can-join`, `joined`, `awaiting-approval`, `checkout`
  (with `join.planIds`), `not-for-sale`, `invite-only`, `declined`, `unavailable`; every one but
  `joined`, `can-join` and `checkout` is a line to show (`join.message`), not an error.
- `createParticipantStore({ program, participantId })` in `/js/wix/participant-store.js` — the
  lessons, once `join.status` is `joined` (`participantId` is `join.participantId`): state
  `sections` (each step with `access`: `available`, `completed`, `locked` or `hidden`; a locked step
  has `opensOn` "YYYY-MM-DD" or `lockReason` "order"), `progress` (`completed`, `available`,
  `percent`), `current` (the open lesson: `title`, `type`, `html` sanitized, `videoUrl` https mp4 or
  "", `quizId` on a `QUIZ` step), `pendingId`, `error`; `start()`, `open(stepId)`,
  `complete(stepId)` — both refuse a locked step and return false.
- `createQuizStore({ quizId, complete, participantId })` in `/js/wix/quiz-store.js` — the quiz of an open `QUIZ`
  step: state `quiz` (null while loading; `title`, `questions`, `supported`), `answers`, `result`
  (`passed`, `earnedGrade`, `passingGrade`, `remainingAttempts`), `completed`, `noAttemptsLeft`,
  `busy`, `error`; `start()`, `setAnswer(target, value)`, `submit()`. See "The lessons".
- `createPreviewStore({ program })` in `/js/wix/preview-store.js` — the free preview, for a member
  who has not joined a program with `freePreview` (the steps with `preview: true` are free): state
  `current` (as above), `pendingId`, `error`; `start()`, `open(stepId)` — false for a step that is
  not `preview`; the member gets those by joining. Read-only: no completion, no progress.
- `createMyProgramsStore()` in `/js/wix/my-programs-store.js` — the member's programs: state `rows`
  (each with `program`, `progress`), `error`; `check(session)`.

A store owns the rules; a page reads the state, calls the actions, and computes nothing of its own.
Every `.js` opens with its declarations — read those of the store you use.

## The pattern

One shape for every store: create it, subscribe a render function, render once, start or check.
A store calls the listener on every change and not on subscribe, so the first render is yours.
Delegate clicks from the surface's root and read what to do from the element.

```js
import { createProgramsStore } from "/js/wix/programs-store.js";

var programs = createProgramsStore();
function render() {
  var s = programs.getState();
  if (s.programs === null) { listEl.textContent = "Loading…"; return; }
  if (s.error) { listEl.textContent = "The programs could not load. Please try again."; return; }
  // per program: imageUrl (when set), startLabel, title, description, stepCount, price (when set),
  // a link to "/program.html?slug=" + encodeURIComponent(p.slug)
}
programs.subscribe(render);
render();
programs.start();
```

`esc` escapes `&`, `<`, `>` and `"` in anything that came from the site. The visitor token persists
in `localStorage` on its own; never mint one in a page.

## The program page

`program.html?slug=…` resolves the slug with `fetchProgramBySlug`; null shows only the not-found
state. In the first screen: image, title, description, start line, step count, and the join panel.
Then the outline (section titles, step titles — public). Set `document.title` and the meta
description from `title` and `description`.

```js
import { fetchProgramBySlug } from "/js/wix/programs.js";
import { createProgramStore } from "/js/wix/program-store.js";
import { createParticipantStore } from "/js/wix/participant-store.js";
import { subscribeMember, getMemberState } from "/js/wix/member-store.js";

var program = await fetchProgramBySlug(new URLSearchParams(location.search).get("slug")).catch(function () { return undefined; });
// null: no such program, show the not-found state. undefined: the read failed, show a retry line.
// Either way stop here: nothing below runs without a program. showMissing is yours, like the markup.
if (!program) { showMissing(program === null); throw new Error("no program"); }
var joinStore = createProgramStore({ programId: program.id });
var lessons = null;

function render() {
  var m = getMemberState(), j = joinStore.getState();
  if (m.loading || j.loading) { panelEl.innerHTML = '<p aria-hidden="true"></p>'; return; }
  if (!j.join) { panelEl.innerHTML = j.error ? '<p role="alert">' + esc(j.error) + "</p>" : ""; return; }
  var join = j.join;
  // A sign-out, or another member: the lessons of the member before are dropped.
  if (lessons && join.status !== "joined") { lessons.stop(); lessons = null; renderLessons(); }
  if (join.status === "joined") {
    if (!lessons) {
      lessons = createParticipantStore({ program: program, participantId: join.participantId });
      lessons.subscribe(renderLessons);
      lessons.start();
    }
    panelEl.innerHTML = "";
    return renderLessons();
  }
  if (join.status === "visitor") panelEl.innerHTML = '<a href="/login.html?returnTo=' + encodeURIComponent(location.pathname + location.search) + '">Log in to join</a>';
  else if (join.status === "can-join") panelEl.innerHTML = '<button data-act="join"' + (j.busy ? " disabled" : "") + ">" + (j.busy ? "Joining…" : "Join") + "</button>";
  else if (join.status === "checkout" && join.planIds.length) panelEl.innerHTML = '<button data-act="checkout" data-plan="' + join.planIds[0] + '"' + (j.busy ? " disabled" : "") + ">" + (j.busy ? "Redirecting…" : "Get a plan to join") + "</button>";
  if (join.message && join.status !== "visitor") panelEl.insertAdjacentHTML("beforeend", "<p>" + esc(join.message) + "</p>");
  if (j.error) panelEl.insertAdjacentHTML("beforeend", '<p role="alert">' + esc(j.error) + "</p>");
}
subscribeMember(function (m) { joinStore.check({ loggedIn: m.loggedIn, loading: m.loading }); render(); });
joinStore.subscribe(render);
joinStore.check({ loggedIn: getMemberState().loggedIn, loading: getMemberState().loading });
render();
panelEl.addEventListener("click", function (e) {
  var b = e.target.closest("button[data-act]");
  if (!b) return;
  if (b.dataset.act === "join") joinStore.join();
  if (b.dataset.act === "checkout") joinStore.checkout(b.dataset.plan);
});
```

## The lessons

`renderLessons` reads the participant store: `sections === null` is the loading state; `progress`
as "2 of 4 steps done" and a bar from `percent`; per step — `available` a button that calls
`lessons.open(step.id)`, `completed` the same with a done mark, `locked` the title with "Opens " +
the day (`opensOn`) or "Finish the earlier steps first" (`lockReason === "order"`), `hidden` nothing.
The open lesson (`current`): its title, a `<video controls>` for `videoUrl` when set, `html` inserted
as it is (the core sanitized it), and a "Mark as complete" button calling `lessons.complete(current.id)`
while the step is not `completed` and is not a `QUIZ` (disabled while `pendingId` is its id). Progress updates about 2.5 s after a completion — Wix computes it.

A `QUIZ` step has no button: it renders the quiz from `createQuizStore({ quizId: current.quizId,
complete: (id) => lessons.complete(current.id, id), participantId: join.participantId })` (`quiz-store.js`; subscribe, `start()`, one
store per opened quiz step, `stop()` when another step opens). `quiz === null` is the loading state;
`quiz.supported` false → the note "This step is a quiz. Open it in the Wix app to take it." Otherwise
each question (`question`) by `kind`: `single` radio buttons, `multi` checkboxes (options' `label`
shown, `value` passed), `short` a text input, `long` a textarea, each calling `setAnswer(target,
value)` (multi: the array of checked values); a Submit button calling `submit()`, disabled while
`busy`. A failed `result`: "Not passed yet", `earnedGrade`/`passingGrade` and `remainingAttempts`
left; `noAttemptsLeft`: no Submit, "You have no attempts left"; `error` as an alert; a passed
`result` not yet `completed` (its save failed, maybe before the member left the step; also when
`quiz.supported` is false): "Save my result" calling `submit()`, which saves without a new attempt; `completed`:
"You passed". Opening an already `completed` quiz step shows "You completed this quiz" instead.

## The checkout

A program sold through a plan shows `can-join` until the member first clicks Join: the join
answers `checkout` with the plan ids, and the page then shows the plan button.

`checkout(planId)` creates a Wix redirect session for the plan (`paidPlansCheckout`) and leaves the
page; the hosted flow handles login, the order and payment, then returns to the page. Returning is
not a success: the page reads the join state again when it loads and shows the lessons only when it
is `joined`.

## Pages and routes

Wix static hosting serves files. Make every page a file in the root and link to the file:
`/programs.html`, `/program.html?slug=…`, `/my-programs.html` when the brief has an account area,
`/login.html` from the members layer. A link to a folder gives the visitor a 404 page. Keep each
page's script in a file of its own and small.

## The page manifest

On Wix static hosting, `_wix/pages.json`, uploaded with the pages, lists the public pages. The
program entry carries the Online Programs mapping: Wix's sitemap lists each program at this page.
Copy it as it is:

```json
[
  { "path": "/", "static": true },
  { "path": "/programs.html", "static": true },
  { "path": "/program.html?slug=[slug]", "static": false, "appDefId": "2936472a-a1ed-4ae5-9f71-614313a9f4e7", "pageIdentifier": "wix.online_programs.sub_pages.online_program", "identifiers": { "slug": "ONLINE_PROGRAMS.PROGRAM.SLUG" } }
]
```

`static` is true for a fixed address and false for one with a parameter, written in brackets. A site
has one such file, and Wix adds no entries to a site that has it: every public page has an entry,
and an item page of another Wix Business Solution has the entry its own `static.md` gives. Leave out
the login page and the pages of a member's account. Keep the file in step with the pages.

## Rules

- Join, checkout, unlock and complete only through the stores. Never build a checkout URL, never
  mark a step done yourself, never compute progress.
- A sold program is sold through a pricing plan; a program with only a one-time price is
  `not-for-sale` here (SEED.md).
- Every join status is a normal state with its own line; a locked lesson shows when it opens, never
  its body.
- A visitor makes no member call; the stores skip them already.
- The site needs Premium for members to join: `unavailable` means the owner must upgrade — say it
  in the close, it is not a code failure.
- Live data or an honest empty state; no Wix ids or technical words in visible text.
- On Wix static hosting, the site has `_wix/pages.json` with the program entry.

## The owner's links

`https://manage.wix.com/dashboard/{siteId}/challenges` (the programs; `/challenges/{programId}` for
one: content, quizzes, participants, Settings → Enrollment & payment), `…/pricing-plans` (the plans
that sell programs), `…/wix-cashier/payments` (connect a payment method), and the upgrade
`https://www.wix.com/upgrade/website?metaSiteId={siteId}`.

Give these links in the close, each as a full URL. Members join only on a Premium site, and a plan
sells only with a connected payment method: say both, never that students can already join and pay.
A lesson the user supplied no video for is an article: say the videos are not on the site yet and
that the owner adds them in the program's content (`/challenges/{programId}`).

## Seeding

Per `seed/SEED.md` and `seed/seed-online-programs.mjs`: programs, sections, article and video
lessons, quiz steps when the brief asks for them, plan connections. The seed output carries the
slugs the pages link to.
