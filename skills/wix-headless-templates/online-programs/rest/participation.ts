// The participant side over REST — the twin of app/wix/online-programs/participation.ts. Same
// exports, same DTOs; the rules come from participation-core (the SAME file the SDK transport uses).
// Every call here except the checkout is a MEMBER call: it runs with whatever token ./client.js
// holds — a member's after the members vertical's rest/auth.ts login (`loggedInHint()` true) — and
// a visitor's join is refused (403). The stores check the session first and never call for a visitor.
// The trailing `client` parameter of each function exists for the SDK twin's signature; REST ignores it.
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/join-applications/introduction.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/join-applications/payment-flows.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/resolved-steps/upsert-resolved-step.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/participants/get-participant.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/quiz-submissions/create-quiz-submission.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/preview-members/create-preview-member.md
import { wixRequest } from "../../shared/rest/client.js";
import { imgSrc } from "../../shared/rest/media.js";
import {
  completedIds,
  errorCode,
  joinErrorState,
  joinStateFrom,
  needsPayment,
  PAID_PLANS_PAYMENT,
  participantStartDay,
  participantTimeZone,
  previewReady,
  resolveStepBody,
  toMyPrograms,
  toProgress,
  toStepContent,
} from "../app/wix/online-programs/participation-core.js";
import { isNotFound, type Raw } from "../app/wix/online-programs/programs-core.js";
import { quizSubmissionBody, toQuiz, toQuizResult } from "../app/wix/online-programs/quiz-core.js";
import type { JoinState, MyProgram, Progress, Quiz, QuizAnswers, QuizResult, StepContent } from "../app/wix/online-programs/types.js";

const JA = "/online-programs/participants/v3/join-applications";

/** REST runs on the token in client.js; this is the SDK twin's injectable member client, unused here. */
export type ParticipationClient = unknown;

export interface ParticipantInfo {
  progress: Progress;
  /** "YYYY-MM-DD" the participant started (the lock rules count from it). */
  startDay: string;
  /** The participant's enrollment time zone (IANA); "" when Wix sent none. "Today" for the locks is in it. */
  timeZone: string;
  enrollmentStatus: string;
}

export interface CheckoutOptions {
  /** Where a finished, abandoned or interrupted checkout returns (default: the current page). */
  postFlowUrl?: string;
  /** Success-only return URL; omit to show Wix's own thank-you page first. */
  thankYouPageUrl?: string;
}

/**
 * The join application → JoinState. When it is unpaid, Prepare Payment (PAID_PLANS) reads the plans
 * that sell it; a one-time price answers 404 NO_PAID_PLAN_CONNECTED, which is the `not-for-sale` state.
 * POST /online-programs/participants/v3/join-applications/<id>/prepare-payment  { paymentType: "PAID_PLANS" }
 */
async function settle(app: Raw): Promise<JoinState> {
  if (!needsPayment(app)) return joinStateFrom(app, true);
  try {
    const res = await wixRequest<Raw>(`${JA}/${encodeURIComponent(app.id)}/prepare-payment`, { body: PAID_PLANS_PAYMENT });
    return joinStateFrom(res?.joinApplication ?? app, true);
  } catch (e) {
    const s = joinErrorState(errorCode(e), app);
    if (s) return s;
    throw e;
  }
}

/**
 * Where the current member stands with the program. `loggedIn` false → `visitor`, no call.
 * GET /online-programs/participants/v3/join-applications/current/<programId>  (404 = not applied yet)
 */
export async function fetchJoinState(programId: string, loggedIn: boolean, _client?: ParticipationClient): Promise<JoinState> {
  if (!loggedIn) return joinStateFrom(null, false);
  let app: Raw | null = null;
  try {
    app = (await wixRequest<Raw>(`${JA}/current/${encodeURIComponent(programId)}`, { method: "GET" }))?.joinApplication ?? null;
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
  return app ? settle(app) : joinStateFrom(null, true);
}

/**
 * Join as the current member. A free PUBLIC program → `joined` at once; PRIVATE → `awaiting-approval`;
 * sold through a plan → `checkout` with the plan ids; a site without Premium → `unavailable`.
 * POST /online-programs/participants/v3/join-applications  { joinApplication: { programId } }
 */
export async function joinProgram(programId: string, _client?: ParticipationClient): Promise<JoinState> {
  let app: Raw;
  try {
    app = (await wixRequest<Raw>(JA, { body: { joinApplication: { programId } } }))?.joinApplication;
  } catch (e) {
    const s = joinErrorState(errorCode(e));
    if (s) return s;
    throw e;
  }
  return settle(app);
}

/**
 * The Wix-hosted checkout for a plan that grants the program; resolves to the URL to send the FULL
 * document to. Never hand-build a checkout URL.
 * POST /headless/v1/redirect-session  { paidPlansCheckout: { planId }, callbacks: { postFlowUrl, thankYouPageUrl? } }
 */
export async function startPlanCheckout(planId: string, { postFlowUrl, thankYouPageUrl }: CheckoutOptions = {}): Promise<string> {
  if (!planId) throw new Error("A plan id is required to start checkout.");
  const here = typeof window !== "undefined" ? window.location.href : undefined;
  const res = await wixRequest<Raw>("/headless/v1/redirect-session", {
    body: { paidPlansCheckout: { planId }, callbacks: { postFlowUrl: postFlowUrl ?? here, ...(thankYouPageUrl ? { thankYouPageUrl } : {}) } },
  });
  const url = res?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start. Please try again.");
  return url;
}

/**
 * The participant's progress and start day.
 * GET /online-programs/v3/participants/<participantId>?fields=PROGRESS
 */
export async function fetchParticipant(participantId: string, _client?: ParticipationClient): Promise<ParticipantInfo> {
  const res = await wixRequest<Raw>(`/online-programs/v3/participants/${encodeURIComponent(participantId)}`, { method: "GET", query: { fields: "PROGRESS" } });
  const p: Raw = res?.participant ?? {};
  return { progress: toProgress(p), startDay: participantStartDay(p), timeZone: participantTimeZone(p), enrollmentStatus: p.enrollmentStatus ?? "" };
}

/**
 * The ids of the steps the participant completed.
 * POST /online-programs/participants/v3/resolved-steps/query  { query: { filter: { participantId }, cursorPaging: { limit: 100 } } }
 */
export async function fetchCompletedStepIds(participantId: string, _client?: ParticipationClient): Promise<string[]> {
  // Every page: a lock computed from the first page only would close a lesson already done. The
  // next page sends the cursor alone (Wix answers 400 INVALID_CURSOR to a cursor with a filter).
  const all: Raw[] = [];
  let query: Raw = { filter: { participantId }, cursorPaging: { limit: 100 } };
  for (let page = 0; page < 50; page++) {
    const res = await wixRequest<Raw>("/online-programs/participants/v3/resolved-steps/query", { body: { query } });
    all.push(...((res?.resolvedSteps ?? []) as Raw[]));
    const next = res?.pagingMetadata?.cursors?.next;
    if (!next || !(res?.resolvedSteps ?? []).length) break;
    query = { cursorPaging: { limit: 100, cursor: next } };
  }
  return completedIds(all);
}

/**
 * Start the current member's free preview of a program (Freemium on): Wix then serves the body of
 * each step in the preview to this member (`fetchStepContent`). Safe to repeat.
 * POST /online-programs/participants/v3/preview-members  { previewMember: { programId } }
 *   (409 ALREADY_EXISTS: started before, so ready; 428 ALREADY_ENROLLED, a participant, rejects: not a preview)
 */
export async function startPreview(programId: string, _client?: ParticipationClient): Promise<void> {
  try {
    await wixRequest<Raw>("/online-programs/participants/v3/preview-members", { body: { previewMember: { programId } } });
  } catch (e) {
    if (!previewReady(errorCode(e))) throw e;
  }
}

/**
 * One step's body, as a participant (a visitor or a member who has not joined gets the title only).
 * GET /online-programs/v3/steps/<stepId>?descriptionFieldSet=EXTENDED
 */
export async function fetchStepContent(stepId: string, _client?: ParticipationClient): Promise<StepContent> {
  const res = await wixRequest<Raw>(`/online-programs/v3/steps/${encodeURIComponent(stepId)}`, { method: "GET", query: { descriptionFieldSet: "EXTENDED" } });
  return toStepContent(res?.step ?? {}, imgSrc);
}

/**
 * Mark a step completed; a quiz step with the id of the member's passing submission. Resolves to the
 * resolved step's status (COMPLETED, or FAILED for a quiz below its passing grade). The same pair
 * updates the same record: a repeat is safe.
 * POST /online-programs/participants/v3/resolved-steps/upsert/participant/<participantId>/step/<stepId>  { resolvedStep: { participantId, programStepId, quizSubmissionId? } }
 */
export async function completeStep(participantId: string, stepId: string, _client?: ParticipationClient, quizSubmissionId?: string): Promise<string> {
  const res = await wixRequest<Raw>(
    `/online-programs/participants/v3/resolved-steps/upsert/participant/${encodeURIComponent(participantId)}/step/${encodeURIComponent(stepId)}`,
    { body: resolveStepBody(participantId, stepId, quizSubmissionId) },
  );
  return res?.resolvedStep?.status ?? "";
}

/**
 * A quiz step's questions, from the quiz's Wix Forms form (the quiz id is the form id; a member can't
 * read Get Quiz). No answer key comes back.
 * GET /form-schema-service/v4/forms/<quizId>
 */
export async function fetchQuiz(quizId: string, _client?: ParticipationClient): Promise<Quiz> {
  const res = await wixRequest<Raw>(`/form-schema-service/v4/forms/${encodeURIComponent(quizId)}`, { method: "GET" });
  return toQuiz(res?.form ?? {});
}

/**
 * Submit the member's answers; Wix grades them. Not idempotent: each call is one attempt, so never
 * retry it on its own. No attempts left → 428 with the code ATTEMPTS_LIMIT_EXCEEDED.
 * POST /online-programs/v1/quiz-submissions  { quizSubmission: { quizId, answers: { <target>: { value } } } }
 */
export async function submitQuiz(quiz: Quiz, answers: QuizAnswers, _client?: ParticipationClient): Promise<QuizResult> {
  const res = await wixRequest<Raw>("/online-programs/v1/quiz-submissions", { body: quizSubmissionBody(quiz, answers) });
  return toQuizResult(res?.quizSubmission ?? {});
}

/**
 * The current member's programs with progress (Query Participants returns the caller's own rows),
 * every page. POST /online-programs/v3/participants/query  { query: { paging: { limit: 50, offset } }, fields: ["PROGRESS"] }
 */
export async function fetchMyPrograms(_client?: ParticipationClient): Promise<MyProgram[]> {
  const all: Raw[] = [];
  for (let page = 0; page < 20; page++) {
    const res = await wixRequest<Raw>("/online-programs/v3/participants/query", {
      body: { query: { paging: { limit: 50, offset: page * 50 } }, fields: ["PROGRESS"] },
    });
    const rows = (res?.participants ?? []) as Raw[];
    all.push(...rows);
    if (!res?.pagingMetadata?.hasNext || !rows.length) break;
  }
  return toMyPrograms(all);
}
