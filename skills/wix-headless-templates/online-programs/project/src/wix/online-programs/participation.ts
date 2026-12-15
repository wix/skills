// The participant side over the SDK: the join state, joining, the plan checkout, a step's body,
// completing a step, progress and "My programs". The rules live in ./participation-core (shared with
// the REST twin); this file is the transport only. Copy as-is.
//
// Every call except the checkout is a MEMBER call. The session comes from the `members` vertical
// (custom login), which this vertical does not ship, so the client is injectable:
//   default — the shared seam (../sdk `wixModule`). On managed Astro that is ambient auth, which runs
//             as the member once the members vertical's login has written the wixSession cookie (its
//             client.ts does), in islands and in frontmatter alike.
//   manual client (React SPA, lib) — the shared seam holds a VISITOR token; pass modules bound to the
//             member's client instead, e.g. from templates/members' client.ts strategy:
//             `createClient({ auth: membersAuth, modules: { joinApplications, participants, resolvedSteps, steps, programs, quizSubmissions, previewMembers } })`.
// A visitor's join is refused (403): the stores check the session first and never call for a visitor.
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/join-applications/introduction.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/join-applications/payment-flows.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/resolved-steps/upsert-resolved-step.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/participants/get-participant.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/quiz-submissions/create-quiz-submission.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/preview-members/create-preview-member.md
import {
  joinApplications as joinApplicationsModule,
  participants as participantsModule,
  resolvedSteps as resolvedStepsModule,
  steps as stepsModule,
  programs as programsModule,
  quizSubmissions as quizSubmissionsModule,
  previewMembers as previewMembersModule,
} from "@wix/online-programs";
import { redirects as redirectsModule } from "@wix/redirects";
import { wixFetch, wixModule } from "../sdk";
import { imgSrc } from "../media";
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
  toMyPrograms,
  toProgress,
  toStepContent,
} from "./participation-core";
import { isNotFound, rawId, type Raw } from "./programs-core";
import { quizSubmissionBody, toQuiz, toQuizResult } from "./quiz-core";
import type { JoinState, MyProgram, Progress, Quiz, QuizAnswers, QuizResult, StepContent } from "./types";

/** The SDK modules the member calls go through; pass ones bound to the member's client on a manual-client stack. */
export interface ParticipationClient {
  joinApplications: typeof joinApplicationsModule;
  participants: typeof participantsModule;
  resolvedSteps: typeof resolvedStepsModule;
  steps: typeof stepsModule;
  /** Optional: "My programs" names each row with it, so a SECRET program the member joined resolves. */
  programs?: typeof programsModule;
  /** Taking a quiz step submits through it; a client without it can't submit a quiz (never the visitor's instead). */
  quizSubmissions?: typeof quizSubmissionsModule;
  /** Reading a program's free preview starts through it; a client without it can't (never the visitor's instead). */
  previewMembers?: typeof previewMembersModule;
}

const shared: ParticipationClient = {
  joinApplications: wixModule(joinApplicationsModule),
  participants: wixModule(participantsModule),
  resolvedSteps: wixModule(resolvedStepsModule),
  steps: wixModule(stepsModule),
  quizSubmissions: wixModule(quizSubmissionsModule),
  previewMembers: wixModule(previewMembersModule),
};
const redirects = wixModule(redirectsModule);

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

/** An unpaid application → Prepare Payment (PAID_PLANS) for its plans; NO_PAID_PLAN_CONNECTED is `not-for-sale`. */
async function settle(app: Raw, client: ParticipationClient): Promise<JoinState> {
  if (!needsPayment(app)) return joinStateFrom(app, true);
  try {
    const res = (await client.joinApplications.preparePayment(rawId(app), PAID_PLANS_PAYMENT.paymentType)) as Raw;
    return joinStateFrom(res?.joinApplication ?? app, true);
  } catch (e) {
    const s = joinErrorState(errorCode(e), app);
    if (s) return s;
    throw e;
  }
}

/** Where the current member stands with the program. `loggedIn` false → `visitor`, no call. */
export async function fetchJoinState(programId: string, loggedIn: boolean, client: ParticipationClient = shared): Promise<JoinState> {
  if (!loggedIn) return joinStateFrom(null, false);
  let app: Raw | null = null;
  try {
    app = ((await client.joinApplications.getCurrentJoinApplication(programId)) as Raw)?.joinApplication ?? null;
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
  return app ? settle(app, client) : joinStateFrom(null, true);
}

/** Join as the current member; see the REST twin for the states each case returns. */
export async function joinProgram(programId: string, client: ParticipationClient = shared): Promise<JoinState> {
  let app: Raw;
  try {
    app = (await client.joinApplications.createJoinApplication({ programId })) as Raw;
  } catch (e) {
    const s = joinErrorState(errorCode(e));
    if (s) return s;
    throw e;
  }
  return settle(app, client);
}

/** The Wix-hosted checkout for a plan that grants the program; resolves to the URL to send the FULL document to. */
export async function startPlanCheckout(planId: string, { postFlowUrl, thankYouPageUrl }: CheckoutOptions = {}): Promise<string> {
  if (!planId) throw new Error("A plan id is required to start checkout.");
  const here = typeof window !== "undefined" ? window.location.href : undefined;
  const res = (await redirects.createRedirectSession({
    paidPlansCheckout: { planId },
    callbacks: { postFlowUrl: postFlowUrl ?? here, ...(thankYouPageUrl ? { thankYouPageUrl } : {}) },
  })) as Raw;
  const url = res?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start. Please try again.");
  return url;
}

/** The participant's progress and start day. */
export async function fetchParticipant(participantId: string, client: ParticipationClient = shared): Promise<ParticipantInfo> {
  const p = (await client.participants.getParticipant(participantId, { fields: ["PROGRESS"] })) as Raw;
  return { progress: toProgress(p), startDay: participantStartDay(p), timeZone: participantTimeZone(p), enrollmentStatus: p?.enrollmentStatus ?? "" };
}

/** The ids of the steps the participant completed. */
export async function fetchCompletedStepIds(participantId: string, client: ParticipationClient = shared): Promise<string[]> {
  // Every page: a lock computed from the first page only would close a lesson already done.
  let res = await client.resolvedSteps.queryResolvedSteps().eq("participantId", participantId).limit(100).find();
  const all: Raw[] = [...((res.items ?? []) as Raw[])];
  for (let page = 0; page < 50 && res.hasNext() && (res.items ?? []).length; page++) {
    res = await res.next();
    all.push(...((res.items ?? []) as Raw[]));
  }
  return completedIds(all);
}

/**
 * Start the current member's free preview of a program (Freemium on): Wix then serves the body of
 * each step in the preview to this member (`fetchStepContent`). Safe to repeat.
 */
export async function startPreview(programId: string, client: ParticipationClient = shared): Promise<void> {
  if (!client.previewMembers) throw new Error("This member client has no previewMembers module, so it can't open the free preview.");
  try {
    await client.previewMembers.createPreviewMember({ programId });
  } catch (e) {
    if (!previewReady(errorCode(e))) throw e;
  }
}

/** One step's body, as a participant (a visitor or a member who has not joined gets the title only). */
export async function fetchStepContent(stepId: string, client: ParticipationClient = shared): Promise<StepContent> {
  const raw = (await client.steps.getStep(stepId, { descriptionFieldSet: "EXTENDED" })) as Raw;
  return toStepContent(raw, imgSrc);
}

/**
 * Mark a step completed; a quiz step with the id of the member's passing submission. Resolves to the
 * resolved step's status (COMPLETED, or FAILED for a quiz below its passing grade). A repeat is safe
 * (the same record updates).
 */
export async function completeStep(participantId: string, stepId: string, client: ParticipationClient = shared, quizSubmissionId?: string): Promise<string> {
  if (!participantId || !stepId) throw new Error("A participant id and a step id are required.");
  const res = await client.resolvedSteps.upsertResolvedStep(
    { resolvedStepParticipantId: participantId, resolvedStepProgramStepId: stepId },
    quizSubmissionId ? { quizSubmissionId } : {},
  );
  return res?.resolvedStep?.status ?? "";
}

/**
 * A quiz step's questions, from the quiz's Wix Forms form (the quiz id is the form id; a member can't
 * read Get Quiz). Over wixFetch: the Forms SDK module is too heavy to bundle. No answer key comes back.
 */
export async function fetchQuiz(quizId: string, _client?: ParticipationClient): Promise<Quiz> {
  const r = await wixFetch(`/form-schema-service/v4/forms/${encodeURIComponent(quizId)}`, { method: "GET" });
  if (!r.ok) throw new Error(`The quiz couldn't load (${r.status}).`);
  return toQuiz(((await r.json()) as Raw)?.form ?? {});
}

/** Submit the member's answers; Wix grades them. Not idempotent: each call is one attempt, so never retry it on its own. */
export async function submitQuiz(quiz: Quiz, answers: QuizAnswers, client: ParticipationClient = shared): Promise<QuizResult> {
  // Never fall back to the shared client for a member's client: the attempt would not be the member's.
  const subs = client === shared ? shared.quizSubmissions : client.quizSubmissions;
  if (!subs) throw new Error("This client has no quizSubmissions module. Add it to the client's modules.");
  return toQuizResult((await subs.createQuizSubmission(quizSubmissionBody(quiz, answers) as Parameters<typeof subs.createQuizSubmission>[0])) as Raw);
}

/** The current member's programs with progress (Query Participants returns the caller's own rows). */
export async function fetchMyPrograms(client: ParticipationClient = shared): Promise<MyProgram[]> {
  // Every page: a member in more than 50 programs must see them all.
  let res = await client.participants.queryParticipants({ fields: ["PROGRESS"] }).limit(50).find();
  const all: Raw[] = [...((res.items ?? []) as Raw[])];
  for (let page = 0; page < 20 && res.hasNext() && (res.items ?? []).length; page++) {
    res = await res.next();
    all.push(...((res.items ?? []) as Raw[]));
  }
  return toMyPrograms(all);
}
