// Participant rules — transport-agnostic, imported by BOTH transports: ./participation.ts (the SDK)
// and the REST twin in templates/online-programs/rest/participation.ts (fetch). What a join
// application MEANS for the page, which join errors are states, which steps are open, locked or
// hidden, how a step body renders, and how progress reads all live HERE, once.
//
// The API does not lock steps: a participant can read and complete any step of a program they
// joined, on any day. The locks are the program's rules, and every Wix page applies them on the
// client; so does this file, with the same rules:
// - Self-paced: a section opens `delayInDays` after the participant's start date
//   (`enrollmentInfo.startDate`, else the day they joined).
// - Scheduled: a section opens `delayInDays` after the program's `timeline.startDate`.
// - `resolveStepsInOrder` (self-paced): only the first open, not completed step is available; the
//   later ones are locked until it is completed.
// - `hideFutureSteps`: the steps a rule above holds back are hidden, not only locked.
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/join-applications/introduction.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/participants/introduction.md
import { richContentToHtml, richContentToText } from "../rich-content";
import { rawId, type ImgSrc, type Raw } from "./programs-core";
import type {
  JoinState,
  MyProgram,
  ParticipantSection,
  ParticipantStep,
  ProgramDetail,
  Progress,
  StepContent,
  StepType,
} from "./types";

// ---- join ------------------------------------------------------------------------------------------

/** The Prepare Payment body for a program sold through a pricing plan. */
export const PAID_PLANS_PAYMENT = { paymentType: "PAID_PLANS" } as const;

const PAID = ["NO_PAYMENT_REQUIRED", "PAYMENT_SUCCESSFUL"];
const UNPAID = ["PAYMENT_PENDING", "PAYMENT_IN_PROGRESS", "PAYMENT_FAILED", "PAYMENT_CANCELED"];

const state = (status: JoinState["status"], app: Raw | null, extra: Partial<JoinState> = {}): JoinState => ({
  status,
  joinApplicationId: app ? rawId(app) || null : null,
  participantId: app?.participantId ?? null,
  planIds: [],
  message: "",
  ...extra,
});

/** The plans a pricing-plan program is sold through, from a join application after Prepare Payment. */
export function paidPlanIds(app: Raw | null | undefined): string[] {
  return ((app?.paymentInfo?.paidPlanIds ?? []) as unknown[]).filter((id): id is string => typeof id === "string" && !!id);
}

/** True when the member applied but has not paid: the transport runs Prepare Payment next. */
export function needsPayment(app: Raw | null | undefined): boolean {
  return !!app && app.status === "APPROVED" && UNPAID.includes(app.paymentStatus) && !paidPlanIds(app).length;
}

/**
 * The member's join application (Get Current Join Application; null when they have none, a 404)
 * → the page's join state. `loggedIn` false → `visitor`, with no call made.
 * Statuses: APPROVED + NO_PAYMENT_REQUIRED or PAYMENT_SUCCESSFUL = joined; APPROVED + PAYMENT_PENDING /
 * PAYMENT_IN_PROGRESS / PAYMENT_FAILED / PAYMENT_CANCELED = checkout (the plans come from Prepare Payment);
 * APPROVAL_PENDING or PENDING_OWNER_APPROVAL = awaiting approval; INVITED = by invitation;
 * DECLINED / CANCELLED = declined; SUSPENDED (the plan that granted it expired; a new payment
 * resumes it) = checkout with the plans the application lists, never a new Join.
 */
export function joinStateFrom(app: Raw | null | undefined, loggedIn: boolean): JoinState {
  if (!loggedIn) return state("visitor", null, { message: "Log in to join this program." });
  if (!app) return state("can-join", null);
  const { status, paymentStatus } = app;
  if (status === "SUSPENDED") {
    const planIds = paidPlanIds(app);
    return planIds.length
      ? state("checkout", app, { planIds, message: "Your plan for this program has ended. Get it again to continue." })
      : state("unavailable", app, { message: "Your access to this program has ended. Please contact the site owner." });
  }
  if (status === "APPROVED" && PAID.includes(paymentStatus)) return state("joined", app);
  if (status === "APPROVED" && UNPAID.includes(paymentStatus)) {
    return state("checkout", app, { planIds: paidPlanIds(app), message: "Get a plan that includes this program to start." });
  }
  if (status === "APPROVAL_PENDING" || paymentStatus === "PENDING_OWNER_APPROVAL") {
    return state("awaiting-approval", app, { message: "Your request to join was sent. You can start once it is approved." });
  }
  if (status === "INVITED") return state("invite-only", app, { message: "This program is by invitation. Use the link in your invitation email." });
  if (status === "DECLINED" || status === "CANCELLED") return state("declined", app, { message: "This request to join is closed." });
  return state("can-join", app);
}

/**
 * A join call's error code → the state it means, or null when the error is a real failure (rethrow).
 * - PREMIUM_PLAN_REQUIRED (428): the site has no Premium plan, so it cannot add participants, even
 *   to a free program. A site-owner task, not the member's: show a neutral line.
 * - NO_PAID_PLAN_CONNECTED (404, from Prepare Payment PAID_PLANS): the program has a one-time price,
 *   and no headless checkout pays it; or it is priced but no plan is connected.
 */
export function joinErrorState(code: string | undefined, app: Raw | null = null): JoinState | null {
  if (code === "PREMIUM_PLAN_REQUIRED") return state("unavailable", app, { message: "Joining is not open yet. Please check back soon." });
  if (code === "NO_PAID_PLAN_CONNECTED") return state("not-for-sale", app, { message: "This program is not open for online sign-up yet." });
  return null;
}

/** The error code a transport error carries: REST `details.applicationError.code`, the SDK's `details.applicationError.code`, or `code`. */
export function errorCode(e: unknown): string | undefined {
  const err = e as Raw;
  return err?.details?.applicationError?.code ?? err?.code ?? err?.response?.data?.details?.applicationError?.code;
}

// ---- free preview ----------------------------------------------------------------------------------

/**
 * Create Preview Member's error that means the member can already read the free preview: a record
 * exists (409 ALREADY_EXISTS). 428 ALREADY_ENROLLED (a participant, for example one whose plan
 * ended) is not a preview: the panel offers the plan again.
 */
export function previewReady(code: string | undefined): boolean {
  return code === "ALREADY_EXISTS";
}

/** The line a failed free-preview read shows. PREMIUM_PLAN_REQUIRED: the site has no Premium plan (a site-owner task). */
export function previewErrorMessage(code: string | undefined): string {
  if (code === "PREMIUM_PLAN_REQUIRED") return "The free preview is not open yet. Please check back soon.";
  if (code === "ALREADY_ENROLLED") return "You are already in this program. Get a plan to continue.";
  return "We could not open this lesson. Please try again.";
}

// ---- dates -----------------------------------------------------------------------------------------

/** "YYYY-MM-DD" + n days → "YYYY-MM-DD" (calendar arithmetic in UTC: no zone shift). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The calendar day of `now` as "YYYY-MM-DD" in `timeZone` (an IANA name such as the participant's
 * `enrollmentInfo.timeZone`); UTC when none is given or the name is unknown. Injected in tests.
 * Unlock days are site-local dates, so they compare with the day in the same zone.
 */
export function today(now: Date = new Date(), timeZone?: string): string {
  if (timeZone) {
    try {
      // en-CA formats as YYYY-MM-DD.
      return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    } catch {
      /* unknown zone: UTC below */
    }
  }
  return now.toISOString().slice(0, 10);
}

/** The participant's enrollment time zone (`enrollmentInfo.timeZone`, e.g. "America/New_York"); "" when absent. */
export function participantTimeZone(participant: Raw | null | undefined): string {
  const tz = participant?.enrollmentInfo?.timeZone;
  return typeof tz === "string" ? tz : "";
}

/** The participant's start day: `enrollmentInfo.startDate`, else the day they joined (`createdDate`, in their zone). "" when neither. */
export function participantStartDay(participant: Raw | null | undefined): string {
  const start = participant?.enrollmentInfo?.startDate;
  if (typeof start === "string" && start) return start.slice(0, 10);
  const created = participant?.createdDate ?? participant?._createdDate;
  if (!created) return "";
  const d = new Date(created);
  return Number.isNaN(d.getTime()) ? "" : today(d, participantTimeZone(participant) || undefined);
}

// ---- locks -----------------------------------------------------------------------------------------

export interface StepRulesInput {
  program: Pick<ProgramDetail, "selfPaced" | "startDate" | "resolveStepsInOrder" | "hideFutureSteps" | "sections">;
  /** The participant's start day ("YYYY-MM-DD"), for a self-paced program. */
  startDay: string;
  /** Ids of the steps this participant completed. */
  completedStepIds: Iterable<string>;
  /** "YYYY-MM-DD"; default today (UTC). Pass the day in the participant's zone (`today(now, timeZone)`). */
  todayDay?: string;
}

/**
 * The outline as this participant sees it: each step `available`, `completed`, `locked` (with the
 * day it opens, or "order") or `hidden`. A locked step is a normal state: render its title with the
 * lock and the date, never an error. Both restrictions apply in both timeline modes, as the API
 * defines them: `hideFutureSteps` hides a step until it becomes available, `resolveStepsInOrder`
 * opens one step at a time.
 */
export function participantSections({ program, startDay, completedStepIds, todayDay = today() }: StepRulesInput): ParticipantSection[] {
  const done = new Set(completedStepIds);
  const base = program.selfPaced ? startDay : program.startDate;
  let firstOpenSeen = false;
  return program.sections.map((section) => {
    const opensOn = base ? addDays(base, section.delayInDays) : "";
    const dateLocked = !!opensOn && opensOn > todayDay;
    const steps: ParticipantStep[] = section.steps.map((step) => {
      if (done.has(step.id)) return { ...step, access: "completed", opensOn: "", lockReason: "" };
      if (dateLocked) {
        return { ...step, access: program.hideFutureSteps ? "hidden" : "locked", opensOn, lockReason: "date" };
      }
      if (program.resolveStepsInOrder) {
        if (firstOpenSeen) {
          return { ...step, access: program.hideFutureSteps ? "hidden" : "locked", opensOn: "", lockReason: "order" };
        }
        firstOpenSeen = true;
      }
      return { ...step, access: "available", opensOn: "", lockReason: "" };
    });
    return { id: section.id, title: section.title, delayInDays: section.delayInDays, steps };
  });
}

/** True when the participant may open and complete this step now. */
export function canOpen(sections: ParticipantSection[], stepId: string): boolean {
  for (const s of sections) for (const st of s.steps) if (st.id === stepId) return st.access === "available" || st.access === "completed";
  return false;
}

// ---- step body -------------------------------------------------------------------------------------

/** A step's `description.details`: a Ricos JSON string on both transports. null when absent or not JSON. */
export function stepRichContent(raw: Raw): Raw | null {
  const details = raw?.description?.details;
  if (!details) return null;
  if (typeof details === "object") return details as Raw;
  try {
    return JSON.parse(String(details)) as Raw;
  } catch {
    return null;
  }
}

/** A VIDEO step's playable URL: the video's `url`, else its first resolution; "" when Wix sent none. */
// A step stores only the Media Manager file id of its video: Get Step returns
// `videoOptions.video { id, url: "", resolutions: [] }` (seen live, also after the file was READY),
// and only to a participant (a visitor's read has no video). The file's public URL is the Media
// Manager's `file.url` form, https://video.wixstatic.com/video/<id>/file — it serves the mp4.
const MEDIA_FILE_ID = /^[A-Za-z0-9]+_[A-Za-z0-9]+$/;

/** The step's playable video URL ("" when none, or when it is a Wix Video app video that has no public URL). */
export function stepVideoUrl(raw: Raw): string {
  const video = raw?.videoOptions?.video;
  if (typeof video === "string") return /^https:\/\//.test(video) ? video : "";
  const url = video?.url || video?.resolutions?.[0]?.url || "";
  if (typeof url === "string" && /^https:\/\//.test(url)) return url;
  const id = video?.id ?? video?._id;
  return typeof id === "string" && MEDIA_FILE_ID.test(id) ? `https://video.wixstatic.com/video/${id}/file` : "";
}

/** Get Step (EXTENDED, as a participant) → the step body. A visitor's read has no `details`; the body is then "". */
export function toStepContent(raw: Raw, imgSrc: ImgSrc): StepContent {
  const rc = stepRichContent(raw);
  const type = raw?.stepType as StepType;
  return {
    id: rawId(raw),
    title: raw?.description?.title ?? "",
    type: type === "VIDEO" || type === "QUIZ" ? type : "ARTICLE",
    html: rc ? richContentToHtml(rc, imgSrc) : "",
    text: rc ? richContentToText(rc) : "",
    videoUrl: stepVideoUrl(raw),
    quizId: type === "QUIZ" ? rawId(raw?.quizOptions) : "",
  };
}

// ---- progress --------------------------------------------------------------------------------------

/** Get Participant with fields=PROGRESS → progress. Wix updates it a moment after a step is completed. */
export function toProgress(participant: Raw | null | undefined): Progress {
  const p: Raw = participant?.progress ?? {};
  return {
    completed: Number(p.totalStepsCompleted ?? 0) || 0,
    available: Number(p.totalStepsAvailable ?? 0) || 0,
    percent: Number(p.completionPercentage ?? 0) || 0,
    status: participant?.progressStatus ?? "NOT_STARTED",
  };
}

/** Query Participants as the member (their own rows only) → "My programs". */
export function toMyPrograms(participants: Raw[]): MyProgram[] {
  return participants.map((p) => ({
    participantId: rawId(p),
    programId: p.programId ?? "",
    enrollmentStatus: p.enrollmentStatus ?? "",
    progress: toProgress(p),
  }));
}

/** The resolved steps a participant completed → their step ids. */
export function completedIds(resolvedSteps: Raw[]): string[] {
  return resolvedSteps.filter((r) => r?.status === "COMPLETED").map((r) => r.programStepId).filter(Boolean);
}

/** The Upsert Resolved Step body. A quiz step needs the passing submission's id: Wix grades the step from it. */
export function resolveStepBody(participantId: string, stepId: string, quizSubmissionId?: string): Raw {
  if (!participantId || !stepId) throw new Error("A participant id and a step id are required.");
  return { resolvedStep: { participantId, programStepId: stepId, ...(quizSubmissionId ? { quizSubmissionId } : {}) } };
}
