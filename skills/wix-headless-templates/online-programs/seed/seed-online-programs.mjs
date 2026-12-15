// Online Programs seed — a BUILD-TIME script, never shipped in the app. Run from the project root
// (where wix.config.json lives) with a content file:
//
//   node <SKILL_ROOT>/templates/online-programs/seed/seed-online-programs.mjs programs.json
//
// It mints its own site token via the Wix CLI, installs the Wix Online Programs app if needed, and
// creates each program with its sections and steps (Programs V3: one create call per program,
// section and step — there is no bulk create), then publishes it. Prints a JSON result to stdout.
//
// Content shape (see SEED.md):
//   { "programs": [{ "title", "description"?, "slug"?,
//                    "selfPaced"?: true (default) | false + "startDate": "YYYY-MM-DD", "durationInDays"?,
//                    "accessType"?: "PUBLIC" (default) | "PRIVATE",
//                    "hideFutureSteps"?, "resolveStepsInOrder"?, "maxParticipants"?,
//                    "image"?: { "url" } | { "prompt" } | { "path" } | { "mediaId" },
//                    "planIds"?: ["<pricing plan id>"],  // sell it through these plans (see below)
//                    "freePreviewSteps"?: 1,  // with planIds: the first N steps are a free preview for members
//                    "publish"?: true (default),
//                    "sections": [{ "title", "delayInDays"?: 0,
//                                   "steps": [{ "title", "type"?: "ARTICLE" (default) | "VIDEO" | "QUIZ",
//                                               "paragraphs"?: ["…"],   // the step body, one paragraph each
//                                               "videoUrl"?: "https://…mp4" | "videoMediaId"?: "<media id>",
//                                               "quiz"?: { "passingGrade"?, "attempts"?,
//                                                          "questions": [{ "question", "options"?: ["…"],
//                                                                          "answer"?: "…" | ["…"] }] } }] }] }] }
//
// Seeding is ADDITIVE and IDEMPOTENT BY TITLE — it never deletes or overwrites: a program whose
// title already exists on the site is left as it is and reported under `existing`. A QUIZ step is a
// quiz definition (Create Quiz) and then the step that points to it. When Create Quiz fails, the
// seed skips that step with a warning and goes on: a site that had Online Programs before the
// Quizzes app became its dependency, or one made from an Online Programs site template, answers
// 400 INVALID_QUIZ until the Quizzes app is installed. No one-time price: a headless member pays for a program through a
// pricing plan (Prepare Payment with a one-time price answers NO_PAID_PLAN_CONNECTED), so a sold
// program names `planIds` — plans the pricing-plans seed created — and this seed connects them
// through the Benefit Programs API with Online Programs as the provider. Unexpected shapes →
// read the live API reference; every call below carries a docs: line with its reference page.
import { seedSiteId } from "../../shared/seed/site-context.mjs";
import { wixToken } from "../../shared/seed/wix-cli.mjs";
import { isMain } from "../../shared/seed/main.mjs";
import { resolveItemImages } from "../../shared/seed/images.mjs";
import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";

const API = "https://www.wixapis.com";
const OP = "/online-programs/v3";
const QUIZZES = "/online-programs/v1/quizzes"; // the Quiz API is v1, not under OP
export const ONLINE_PROGRAMS_APP_ID = "2936472a-a1ed-4ae5-9f71-614313a9f4e7"; // also the benefit providerAppId
const PP_NAMESPACE = "@wix/pricing-plans"; // literal, with the @ and the slash, in every benefit call
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeCtx({ cwd = process.cwd() } = {}) {
  // The content site: the config's site, or the parent on a migration preview (site-context.mjs stops
  // a seed there unless --allow-parent is passed after the user confirmed).
  const siteId = seedSiteId({ cwd, argv: process.argv });
  const token = wixToken(siteId, cwd);
  return { token, siteId, cwd };
}

/**
 * A local image path, only when it resolves (symlinks too) to a file inside the project folder;
 * else null. The seed uploads the file to the site, so a content file must not reach files
 * outside the project. Copy a user's photo into the project first.
 */
export function projectImagePath(path, cwd = process.cwd()) {
  if (typeof path !== "string" || !path) return null;
  try {
    const root = realpathSync(cwd);
    const real = realpathSync(resolve(root, path));
    return real.startsWith(root + sep) ? real : null;
  } catch {
    return null; // missing file: the image is skipped like any failed image
  }
}

async function req(ctx, path, { method = "POST", body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${ctx.token}`,
      "wix-site-id": ctx.siteId,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
    err.code = json?.details?.applicationError?.code; // e.g. INVALID_QUIZ
    throw err;
  }
  return json;
}

// docs: https://dev.wix.com/docs/api-reference/app-management/apps/app-instances/install-app.md
export async function installOnlineProgramsApp(ctx) {
  try {
    await req(ctx, "/apps-installer-service/v1/app-instance/install", { body: {
      tenant: { tenantType: "SITE", id: ctx.siteId },
      appInstance: { appDefId: ONLINE_PROGRAMS_APP_ID, enabled: true },
    } });
  } catch {
    /* already installed is fine */
  }
}

/** A step body: Ricos rich content, sent as a JSON STRING in description.details (one paragraph node per entry). */
export function ricosDetails(paragraphs) {
  const nodes = paragraphs.map((text) => ({
    type: "PARAGRAPH",
    id: randomUUID().slice(0, 8),
    nodes: [{ type: "TEXT", id: "", nodes: [], textData: { text, decorations: [] } }],
    paragraphData: { textStyle: { textAlignment: "AUTO" } },
  }));
  return JSON.stringify({ nodes, metadata: { version: 1 } });
}

/** Seed input → the Create Program body. Programs are created as DRAFT. */
export function buildProgram(p, image) {
  const selfPaced = p.selfPaced !== false;
  if (!selfPaced && !p.startDate) throw new Error(`"${p.title}": a scheduled program (selfPaced false) needs startDate "YYYY-MM-DD"`);
  return {
    description: {
      title: p.title,
      ...(p.description ? { details: p.description } : {}),
      ...(image?.id ? { image: { id: image.id, ...(p.title ? { altText: p.title } : {}) } } : {}),
    },
    timeline: selfPaced
      ? { selfPaced: true }
      : { selfPaced: false, startDate: p.startDate, ...(p.durationInDays ? { durationInDays: p.durationInDays } : {}) },
    restrictions: {
      accessType: p.accessType || "PUBLIC",
      ...(p.hideFutureSteps != null ? { hideFutureSteps: !!p.hideFutureSteps } : {}),
      ...(p.resolveStepsInOrder != null ? { resolveStepsInOrder: !!p.resolveStepsInOrder } : {}),
      ...(p.maxParticipants ? { maxParticipants: p.maxParticipants } : {}),
    },
    ...(p.slug ? { seo: { slug: p.slug } } : {}),
  };
}

/** A seed step's type: `type` when set, else QUIZ for a `quiz`, VIDEO for a video, else ARTICLE. */
export function stepTypeOf(s) {
  return s.type || (s.quiz ? "QUIZ" : s.videoUrl || s.videoMediaId ? "VIDEO" : "ARTICLE");
}

/** Seed step → the Create Step body. A VIDEO step references a Media Manager video file by id, a QUIZ step a quiz by id. */
export function buildStep(sectionId, s, videoId, quizId) {
  const type = stepTypeOf(s);
  const paragraphs = s.paragraphs ?? (s.text ? [s.text] : []);
  return {
    sectionId,
    stepType: type,
    description: { title: s.title, ...(paragraphs.length ? { details: ricosDetails(paragraphs) } : {}) },
    ...(type === "VIDEO" && videoId ? { videoOptions: { video: { id: videoId } } } : {}),
    // The dashboard reads the passing grade from the step: send it on both records.
    ...(type === "QUIZ" && quizId
      ? { quizOptions: { id: quizId, ...(s.quiz?.passingGrade != null ? { passingGrade: s.quiz.passingGrade } : {}) } }
      : {}),
  };
}

/**
 * Seed quiz → the Create Quiz body. Each question: `options` + an `answer` string is single choice,
 * `options` + an `answer` array is multiple choice, no `options` + an `answer` is short text, neither
 * is long text (not graded). Throws on what Create Quiz rejects as INVALID_QUIZ, so the cause is clear.
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/quizzes/create-quiz.md
 */
export function buildQuiz(title, quiz) {
  const questions = quiz?.questions ?? [];
  if (!questions.length) throw new Error("a quiz needs at least one question");
  const fields = questions.map((q, i) => {
    if (!q?.question) throw new Error(`question ${i + 1} has no text`);
    const base = { id: randomUUID(), target: `q${i + 1}`, question: q.question };
    const { options, answer } = q;
    if (options) {
      if (!Array.isArray(options) || !options.length) throw new Error(`question ${i + 1}: options must be a non-empty list`);
      if (new Set(options).size !== options.length) throw new Error(`question ${i + 1}: options must be unique`);
      const answers = answer == null ? [] : Array.isArray(answer) ? answer : [answer];
      const missing = answers.filter((a) => !options.includes(a));
      if (missing.length) throw new Error(`question ${i + 1}: answer "${missing[0]}" is not one of the options`);
      return Array.isArray(answer)
        ? { ...base, multiChoice: { options, rightAnswer: answer } }
        : { ...base, singleChoice: { options, ...(answer != null ? { rightAnswer: answer } : {}) } };
    }
    if (answer != null && answer !== "") return { ...base, shortText: { rightAnswer: String(answer) } };
    return { ...base, longText: {} };
  });
  return {
    settings: {
      title,
      ...(quiz.passingGrade != null ? { passingGrade: quiz.passingGrade } : {}),
      ...(quiz.attempts != null ? { attempts: quiz.attempts } : {}),
    },
    fields,
  };
}

/**
 * The quiz refusals the seed skips with a warning: the definition (checked here, or INVALID_QUIZ from
 * Wix, also the answer on a site without the Quizzes app) or the site's quiz step limit. Any other
 * failure (auth, timeout, 5xx) is thrown: the program stays an incomplete draft.
 */
export const isQuizRefusal = (e) => !!e?.quizInput || e?.code === "INVALID_QUIZ" || e?.code === "QUIZ_SITE_LIMIT_REACHED";

/** Create a quiz definition; its id goes to the QUIZ step. */
export async function createQuiz(ctx, title, quiz) {
  let body;
  try {
    body = buildQuiz(title, quiz);
  } catch (e) {
    e.quizInput = true;
    throw e;
  }
  const r = await req(ctx, QUIZZES, { body: { quiz: body } });
  return r.quiz.id;
}

// The site's programs by title, every status (an owner token sees drafts too).
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/query-programs.md
export async function existingProgramsByTitle(ctx) {
  const byTitle = new Map();
  let offset = 0;
  for (;;) {
    const r = await req(ctx, `${OP}/programs/query`, { body: { query: { paging: { limit: 100, offset } } } });
    const page = r.programs ?? [];
    for (const p of page) if (p.description?.title) byTitle.set(p.description.title, p);
    // hasNext (else total), not the page's length: Wix may return fewer rows than the limit asked for.
    offset += page.length;
    const more = r.pagingMetadata?.hasNext ?? offset < (r.pagingMetadata?.total ?? 0);
    if (!page.length || !more) return byTitle;
  }
}

// A video for a VIDEO step: an existing Media Manager id, or a public https URL imported into the
// Media Manager (processing runs on; the step references the id at once).
// docs: https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/import-file.md
async function videoFor(ctx, step) {
  if (step.videoMediaId) return step.videoMediaId;
  if (!step.videoUrl) return null;
  const name = `${step.title}`.replace(/[^\w.-]+/g, "-").slice(0, 60) + ".mp4";
  const r = await req(ctx, "/site-media/v1/files/import", {
    body: { mimeType: "video/mp4", displayName: name, private: false, url: step.videoUrl },
  });
  return r.file?.id ?? null;
}

/**
 * Create one program as a DRAFT: program → sections in order → steps in order (publishing is separate).
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/create-program.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/sections/create-section.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/steps/create-step.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/quizzes/sample-flows.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/publish-program.md
 */
export async function createProgram(ctx, p, image) {
  const r = await req(ctx, `${OP}/programs`, { body: { program: buildProgram(p, image) } });
  const programId = r.program.id;
  const out = { id: programId, title: p.title, sections: [], warnings: [] };
  try {
    await addContent(ctx, programId, p, out);
  } catch (e) {
    e.programId = programId; // the draft exists: the caller reports it
    throw e;
  }
  out.status = "DRAFT";
  out.slug = r.program?.seo?.slug ?? null;
  return out;
}

async function addContent(ctx, programId, p, out) {
  for (const sec of p.sections ?? []) {
    const s = await req(ctx, `${OP}/sections`, {
      body: { section: { programId, description: { title: sec.title }, delayInDays: sec.delayInDays ?? 0 } },
    });
    const sectionId = s.section.id;
    const stepIds = [];
    for (const step of sec.steps ?? []) {
      let quizId = null;
      if (stepTypeOf(step) === "QUIZ") {
        try {
          quizId = await createQuiz(ctx, step.title, step.quiz);
        } catch (e) {
          if (!isQuizRefusal(e)) throw e;
          out.warnings.push(
            `quiz "${step.title}" skipped: ${e.message.slice(0, 200)}. On a site without the Quizzes app ` +
              "(Online Programs installed before it became a dependency, or a site made from an Online Programs template), add the quiz in the dashboard",
          );
          continue;
        }
      }
      let videoId = null;
      try {
        videoId = await videoFor(ctx, step);
      } catch (e) {
        out.warnings.push(`video for "${step.title}": ${e.message.slice(0, 200)}`);
      }
      const body = buildStep(sectionId, step, videoId, quizId);
      if (body.stepType === "VIDEO" && !videoId) {
        out.warnings.push(`"${step.title}" has no video — created as an ARTICLE step`);
        body.stepType = "ARTICLE";
      }
      let st;
      try {
        st = await req(ctx, `${OP}/steps`, { body: { step: body } });
      } catch (e) {
        if (!quizId || !isQuizRefusal(e)) throw e;
        // The quiz exists but its step was refused (for example QUIZ_SITE_LIMIT_REACHED): skip it like a failed quiz.
        out.warnings.push(`quiz "${step.title}" skipped: its step was refused (${e.message.slice(0, 200)}); quiz ${quizId} is not attached`);
        continue;
      }
      stepIds.push(st.step.id);
    }
    out.sections.push({ id: sectionId, title: sec.title, stepIds });
  }
}

/** Publish a draft program. A scheduled program whose start date has passed answers 428 INVALID_START_DATE. */
export async function publishProgram(ctx, programId) {
  const pub = await req(ctx, `${OP}/programs/${programId}/publish`, { body: {} });
  return { status: pub.program?.status, slug: pub.program?.seo?.slug ?? null };
}

// ---- selling a program through a pricing plan (Benefit Programs) ----------------------------------

// The plan's program definition: the Pricing Plans app creates it with the plan; read it, never create
// it. Provisioning is async — retry ONCE after a short backoff.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/program-definitions/introduction.md
async function programDefinitionOf(ctx, planId) {
  const path = `/benefit-programs/v1/program-definitions/by-namespace-and-external-id?externalId=${planId}&namespace=${encodeURIComponent(PP_NAMESPACE)}`;
  try {
    const r = await req(ctx, path, { method: "GET" });
    if (r.programDefinition?.id) return r.programDefinition.id;
  } catch {
    /* fall through to the single retry */
  }
  await sleep(1000);
  return (await req(ctx, path, { method: "GET" })).programDefinition?.id;
}

/**
 * The item set of the plan's Online Programs pool, when the plan already has one (a program was
 * connected to it before): the next program joins that pool. Creating the pool again does not
 * fail, it makes a second pool on the plan.
 * docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/query-pool-definitions.md
 */
export async function planItemSetId(ctx, programDefinitionId) {
  const r = await req(ctx, "/benefit-programs/v1/pool-definitions/query", {
    body: { query: { filter: { programDefinitionIds: { $hasSome: [programDefinitionId] } }, cursorPaging: { limit: 100 } } },
  });
  for (const pool of r.poolDefinitions ?? []) {
    const benefit = (pool.details?.benefits ?? []).find((b) => b.providerAppId === ONLINE_PROGRAMS_APP_ID && b.itemSetId);
    if (benefit) return benefit.itemSetId;
  }
  return null;
}

/**
 * Connect programs to a plan: ONE pool definition on the plan with one benefit whose provider is
 * Online Programs (price "0" = unlimited), reused when the plan has it, then one benefit item per
 * program (externalId = the program id). The program shows the plan a few seconds later; a member's
 * join then answers PAYMENT_PENDING and Prepare Payment (PAID_PLANS) lists the plan.
 * docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/pool-definitions/create-pool-definition.md
 * docs: https://dev.wix.com/docs/api-reference/business-solutions/benefit-programs/items/bulk-create-items.md
 */
export async function connectPlan(ctx, planId, programs) {
  const programDefinitionId = await programDefinitionOf(ctx, planId);
  if (!programDefinitionId) throw new Error(`no program definition for plan ${planId} — is it a Pricing Plans plan id on this site?`);
  const existingSet = await planItemSetId(ctx, programDefinitionId);
  const pool = existingSet ? null : await req(ctx, "/benefit-programs/v1/pool-definitions", {
    body: {
      cascade: "IMMEDIATELY",
      poolDefinition: {
        namespace: PP_NAMESPACE,
        displayName: "Online Programs benefit",
        programDefinitionIds: [programDefinitionId],
        details: { benefits: [{ benefitKey: randomUUID(), providerAppId: ONLINE_PROGRAMS_APP_ID, price: "0", displayName: "Program access" }] },
      },
    },
  });
  const itemSetId = existingSet ?? pool.poolDefinition?.details?.benefits?.[0]?.itemSetId;
  if (!itemSetId) throw new Error(`plan ${planId}: the pool definition returned no itemSetId`);
  const r = await req(ctx, "/benefit-programs/v1/bulk/items/create", {
    body: {
      items: programs.map((p) => ({
        namespace: PP_NAMESPACE,
        category: "",
        providerAppId: ONLINE_PROGRAMS_APP_ID,
        itemSetId,
        externalId: p.id,
        displayName: p.title,
      })),
      returnEntity: true,
    },
  });
  // Connected = a result with success: true for that program. A missing result counts as failed:
  // a program published without its plan connection lets any member join free.
  const results = r.results ?? [];
  const failed = programs
    .map((p, i) => {
      const x = results.find((res, j) => (res.itemMetadata?.originalIndex ?? j) === i);
      return x?.itemMetadata?.success === true ? null : { programId: p.id, error: x?.itemMetadata?.error?.description ?? "no confirmed result" };
    })
    .filter(Boolean);
  return { planId, programIds: programs.map((p) => p.id), ...(failed.length ? { failed } : {}) };
}

// ---- free preview (Freemium) -----------------------------------------------------------------------

/**
 * The paywall divider's destination that leaves the first `n` steps (outline order) free, or null
 * when Wix's default already does (the divider starts right after the first step) or every step
 * would be free. `sections` is createProgram's `out.sections` ({ id, stepIds }).
 */
export function previewDestination(sections, n) {
  const steps = sections.flatMap((s) => s.stepIds.map((stepId) => ({ sectionId: s.id, stepId })));
  if (!(n > 1) || n >= steps.length) return null;
  const last = steps[n - 1];
  return { withinSection: { sectionId: last.sectionId, placement: "AFTER_STEP", afterStepId: last.stepId } };
}

/**
 * Turn on the free preview of a program sold through a plan (connected first): a logged-in member
 * reads the first `n` steps before joining. The plan connection reaches Online Programs a moment
 * later (until then Enable answers 428 FREEMIUM_REQUIRES_PAID_ACCESS), and Wix creates the paywall
 * divider a moment after Enable: both retry. The divider moves only when `n` is not the default of 1. Resolves to the
 * number of free steps it set (1 when `n` would leave no paid step).
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/enable-program-freemium.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/paywall-dividers/get-paywall-divider-by-program-id.md
 * docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/paywall-dividers/move-paywall-divider.md
 */
export async function enableFreePreview(ctx, created, n) {
  for (let i = 0; ; i++) {
    try {
      await req(ctx, `${OP}/programs/${created.id}/enable-freemium`, { body: {} });
      break;
    } catch (e) {
      if (e.code !== "FREEMIUM_REQUIRES_PAID_ACCESS" || i >= 9) throw e;
      await sleep(3000);
    }
  }
  const destination = previewDestination(created.sections, n);
  if (!destination) return 1;
  let divider = null;
  for (let i = 0; i < 10 && !divider; i++) {
    try {
      divider = (await req(ctx, `${OP}/paywall-dividers/program-id/${created.id}`, { method: "GET" })).paywallDivider;
    } catch (e) {
      if (!e.message.includes("-> 404")) throw e;
      await sleep(1500);
    }
  }
  if (!divider) throw new Error("the paywall divider was not created yet: set the free steps in the dashboard");
  await req(ctx, `${OP}/paywall-dividers/${divider.id}/move`, { body: { destination, revision: divider.revision } });
  return n;
}

/** ONE-CALL seed: install → skip titles that exist → images (one parallel wave) → create each program → connect plans → free previews → publish. */
export async function setupOnlinePrograms(ctx, { programs = [] } = {}) {
  await installOnlineProgramsApp(ctx);
  const existing = await existingProgramsByTitle(ctx);
  const todo = programs.filter((p) => !existing.has(p.title));
  const imageWarnings = new Map();
  const images = await resolveItemImages(
    ctx,
    // Only the image source fields the shared helper reads; a local path only inside the project.
    todo.map((p) => {
      if (!p.image) return null;
      const path = p.image.path ? projectImagePath(p.image.path, ctx.cwd) : undefined;
      if (p.image.path && !path) imageWarnings.set(p.title, `image "${p.image.path}" skipped: use a file inside the project folder`);
      return { mediaId: p.image.mediaId, url: p.image.url, path: path ?? undefined, prompt: p.image.prompt, displayName: p.image.displayName ?? `${p.title}.png`, width: 1376, height: 768 };
    }),
  );
  const created = [];
  const failed = [];
  for (let i = 0; i < todo.length; i++) {
    try {
      created.push(await createProgram(ctx, todo[i], images[i]));
      if (imageWarnings.has(todo[i].title)) created[i].warnings.push(imageWarnings.get(todo[i].title));
    } catch (e) {
      // With `e.programId` the program exists as a partial draft: it stays a draft, never
      // published, and a rerun skips its title. Without one nothing was created: a rerun retries it.
      if (e.programId) {
        created.push({ id: e.programId, title: todo[i].title, status: "DRAFT", incomplete: true, sections: [], warnings: [`not finished: ${e.message.slice(0, 300)}`] });
      } else {
        failed.push({ title: todo[i].title, error: e.message.slice(0, 300) });
        created.push(null);
      }
    }
  }
  // Plans after programs: group the new programs by plan, one pool definition per plan.
  const byPlan = new Map();
  todo.forEach((p, i) => {
    if (!created[i] || created[i].incomplete) return;
    (p.planIds ?? []).forEach((planId) => byPlan.set(planId, [...(byPlan.get(planId) ?? []), created[i]]));
  });
  const plansConnected = [];
  const notSold = new Set();
  for (const [planId, list] of byPlan) {
    try {
      const r = await connectPlan(ctx, planId, list);
      plansConnected.push(r);
      for (const f of r.failed ?? []) notSold.add(f.programId);
    } catch (e) {
      plansConnected.push({ planId, programIds: list.map((p) => p.id), error: e.message.slice(0, 300) });
      list.forEach((p) => notSold.add(p.id));
    }
  }
  // The free preview needs a price or a plan: only a program whose plan is connected gets it.
  const previewFailed = new Set();
  for (let i = 0; i < todo.length; i++) {
    const n = todo[i].freePreviewSteps;
    if (!n || !created[i] || created[i].incomplete) continue;
    if (!todo[i].planIds?.length || notSold.has(created[i].id)) {
      created[i].warnings.push("no free preview: it needs a connected plan (planIds)");
      continue;
    }
    if (todo[i].selfPaced === false) {
      created[i].warnings.push("no free preview: Wix offers it on a self-paced program only");
      continue;
    }
    if (created[i].sections.reduce((k, s) => k + s.stepIds.length, 0) < 2) {
      // With one step, Wix puts the paywall divider after it: the whole program would be free.
      created[i].warnings.push("no free preview: it needs two steps or more");
      continue;
    }
    try {
      created[i].freePreviewSteps = await enableFreePreview(ctx, created[i], n);
      if (created[i].freePreviewSteps !== n) created[i].warnings.push(`free preview: ${n} steps would leave no paid step, so only the first step is free`);
    } catch (e) {
      created[i].warnings.push(`free preview: ${e.message.slice(0, 300)}`);
      previewFailed.add(created[i].id);
    }
  }
  // Publish last: a program sold through a plan is connected before it goes live. One whose plan
  // connection failed stays a draft: published, it would let any member join for free. So does one
  // whose free preview failed: published, it would open more or fewer steps than asked.
  for (let i = 0; i < todo.length; i++) {
    if (todo[i].publish === false || !created[i] || created[i].incomplete) continue;
    if (notSold.has(created[i].id)) {
      created[i].warnings.push("kept as a draft: its plan connection failed (see plansConnected); connect the plan, then publish");
      continue;
    }
    if (previewFailed.has(created[i].id)) {
      created[i].warnings.push("kept as a draft: its free preview failed; set the free steps in the dashboard, then publish");
      continue;
    }
    try {
      Object.assign(created[i], await publishProgram(ctx, created[i].id));
    } catch (e) {
      created[i].warnings.push(`publish: ${e.message.slice(0, 300)}`);
    }
  }
  return {
    created: created.filter(Boolean),
    ...(failed.length ? { failed } : {}),
    plansConnected,
    existing: programs
      .filter((p) => existing.has(p.title))
      .map((p) => ({ id: existing.get(p.title).id, title: p.title, status: existing.get(p.title).status, slug: existing.get(p.title).seo?.slug ?? null })),
  };
}

// ---- CLI entry ----------------------------------------------------------------------------------

if (isMain(import.meta.url)) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node seed-online-programs.mjs <programs.json>   (run from the project root)");
    process.exit(1);
  }
  const input = JSON.parse(readFileSync(path, "utf8"));
  const ctx = makeCtx();
  setupOnlinePrograms(ctx, input)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      if (result.failed?.length) process.exitCode = 1; // a program was not created: see `failed`
    })
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
