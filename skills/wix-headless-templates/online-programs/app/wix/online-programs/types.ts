// Online Programs DTOs — the serializable shapes every hook, component, and page consumes.
// Plain JSON: safe as Astro island props or across server/client boundaries. Images are resolved
// https URLs; a one-time price is a ready formatted string; dates are "YYYY-MM-DD" plus a label.

/** Online Programs V3 step types. A QUIZ step is listed in the outline; this solution does not run quizzes. */
export type StepType = "ARTICLE" | "VIDEO" | "QUIZ";

/** Who can join (`restrictions.accessType`): anyone, after the owner approves, or invited members only. */
export type ProgramAccess = "PUBLIC" | "PRIVATE" | "SECRET";

/** A program as a listing tile needs it. */
export interface ProgramSummary {
  id: string;
  /** The page slug (`seo.slug`). Without a custom slug it is the program id. */
  slug: string;
  title: string;
  /** Plain-text description (the program's `description.details` is plain text, not Ricos). */
  description: string;
  /** Resolved https URL ("" when the program has no image). */
  imageUrl: string;
  /** True: each participant starts on the day they join. False: everyone starts on `startDate`. */
  selfPaced: boolean;
  /** Scheduled programs only: "YYYY-MM-DD" ("" when self-paced or not set). */
  startDate: string;
  /** "Start any time" (self-paced), "Starts Jan 12, 2027" (scheduled), "" when a scheduled program has no date. */
  startLabel: string;
  /** Scheduled programs only: length in days (null when self-paced or open-ended). */
  durationInDays: number | null;
  stepCount: number;
  sectionCount: number;
  /**
   * A one-time price, formatted in its currency ("$49.00"); "" when the program has none. A program
   * sold through a pricing plan carries no price here: the plan shows only when a member joins.
   */
  price: string;
  access: ProgramAccess;
}

/** A step as the outline shows it: no body (a visitor never gets one). */
export interface OutlineStep {
  id: string;
  sectionId: string;
  title: string;
  type: StepType;
  /** In the program's free preview (Freemium on, the step before the paywall divider): a member can read it before joining. */
  preview: boolean;
}

/** A section (a week, a module, a day) with its steps in order. */
export interface OutlineSection {
  id: string;
  title: string;
  /** Days after the start before the section opens (0 = at once). */
  delayInDays: number;
  steps: OutlineStep[];
}

/** A program as its page needs it. */
export interface ProgramDetail extends ProgramSummary {
  /** The rules the participant flow applies (`restrictions`). */
  resolveStepsInOrder: boolean;
  hideFutureSteps: boolean;
  /** Freemium is on: the steps marked `preview` are free to read for a logged-in member (./preview-store). */
  freePreview: boolean;
  sections: OutlineSection[];
}

/**
 * Where the current visitor or member stands with one program. Every value is a normal state the
 * page renders, not an error:
 * - `visitor`: not logged in; joining needs a member.
 * - `can-join`: a member with no application yet.
 * - `joined`: a participant; the steps open (subject to their locks).
 * - `awaiting-approval`: a PRIVATE program; the owner has not approved yet.
 * - `checkout`: the program is sold through a pricing plan; `planIds` are the plans that grant it.
 * - `not-for-sale`: the program has a one-time price, which no headless checkout pays; or no plan is connected.
 * - `invite-only`: a SECRET program the member was not invited to.
 * - `declined`: the owner declined the application, or it was cancelled.
 * - `unavailable`: the site cannot add participants (no Premium plan) or the program is full or closed.
 */
export type JoinStatus =
  | "visitor"
  | "can-join"
  | "joined"
  | "awaiting-approval"
  | "checkout"
  | "not-for-sale"
  | "invite-only"
  | "declined"
  | "unavailable";

export interface JoinState {
  status: JoinStatus;
  /** The member's join application (null when none). */
  joinApplicationId: string | null;
  /** The participant id once joined; the step calls need it. */
  participantId: string | null;
  /** `checkout` only: the pricing plans that grant the program. */
  planIds: string[];
  /** A short visitor-facing line for the states that need one ("" otherwise). */
  message: string;
}

/** A participant's progress (Get Participant with `fields=PROGRESS`). */
export interface Progress {
  completed: number;
  available: number;
  /** 0–100, as Wix computes it (66.7). */
  percent: number;
  /** NOT_STARTED, IN_PROGRESS, COMPLETED, FAILED, or another Wix value as-is. */
  status: string;
}

/**
 * One step from the participant's side:
 * - `available`: open now.
 * - `completed`: resolved by this participant.
 * - `locked`: visible, not open yet: its section opens later (`opensOn`), or an earlier step must be completed first.
 * - `hidden`: the program hides future steps; render a placeholder, not the title.
 */
export type StepAccess = "available" | "completed" | "locked" | "hidden";

export interface ParticipantStep extends OutlineStep {
  access: StepAccess;
  /** "YYYY-MM-DD" the step opens on, when a date locks it ("" otherwise). */
  opensOn: string;
  /** Why it is locked: "date" or "order" ("" when not locked). */
  lockReason: "" | "date" | "order";
}

export interface ParticipantSection extends Omit<OutlineSection, "steps"> {
  steps: ParticipantStep[];
}

/** The body of one step, for a participant. */
export interface StepContent {
  id: string;
  title: string;
  type: StepType;
  /** Sanitized HTML of the step's Ricos body ("" when the step has none). Safe to set as innerHTML. */
  html: string;
  /** Plain text of the same body. */
  text: string;
  /** VIDEO steps: the video's playable https URL ("" when not given). */
  videoUrl: string;
  /** QUIZ steps: the quiz id, which is also the id of the quiz's Wix Forms form ("" otherwise). */
  quizId: string;
}

/** A question kind these pages can show. A quiz with any other kind (numeric, file upload…) is not supported here. */
export type QuizQuestionKind = "single" | "multi" | "short" | "long";

export interface QuizQuestion {
  /** The key the answer is submitted under. */
  target: string;
  question: string;
  kind: QuizQuestionKind;
  /** single / multi: the choices; `value` is what is submitted, `label` what is shown. */
  options: { label: string; value: string }[];
  required: boolean;
}

/** A quiz as a member can take it: the questions only, never the answer key. */
export interface Quiz {
  id: string;
  title: string;
  questions: QuizQuestion[];
  /** False when the quiz has no questions or a kind these pages can't show: show the "open it in the Wix app" note. */
  supported: boolean;
}

/** Answers by question `target`: a string, or the selected values of a multiple-choice question. */
export type QuizAnswers = Record<string, string | string[]>;

/** One graded attempt. */
export interface QuizResult {
  submissionId: string;
  passed: boolean;
  /** Percent of correct answers (null when the quiz has no passing grade). */
  earnedGrade: number | null;
  passingGrade: number | null;
  /** Attempts left after this one (null = no limit). */
  remainingAttempts: number | null;
}

/** One program the current member takes part in ("My programs"). */
export interface MyProgram {
  participantId: string;
  programId: string;
  /** JOINED, SUSPENDED, LEFT, REMOVED, or another Wix value as-is. */
  enrollmentStatus: string;
  progress: Progress;
}

/** A "My programs" row: the program as a tile plus this member's progress in it. */
export interface MyProgramRow extends MyProgram {
  program: ProgramSummary;
}
