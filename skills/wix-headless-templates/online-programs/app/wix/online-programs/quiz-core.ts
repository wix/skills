// Quiz rules — transport-agnostic, imported by BOTH transports (./participation.ts and the REST twin)
// and by ./quiz-store.ts. A member can't read Get Quiz (it answers 403), so the questions come from the
// quiz's Wix Forms form: the quiz id is the form id, and Get Form returns the questions without the
// answer key. Wix's own program page reads them the same way. Create Quiz Submission grades the
// answers; Upsert Resolved Step with the submission id completes the step.
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/quiz-submissions/create-quiz-submission.md
import { rawId, type Raw } from "./programs-core";
import type { Quiz, QuizAnswers, QuizQuestion, QuizQuestionKind, QuizResult } from "./types";

/** The application error code of a submission refused because the member has no attempts left. */
export const NO_ATTEMPTS_LEFT = "ATTEMPTS_LIMIT_EXCEEDED";

// The form field identifiers of the question kinds these pages show.
const KINDS: Record<string, QuizQuestionKind> = {
  QUIZ_SINGLE_CHOICE: "single",
  QUIZ_MULTI_CHOICE: "multi",
  QUIZ_SHORT_TEXT: "short",
  QUIZ_LONG_TEXT: "long",
};

/** The component options of a form field (radio group, checkbox group, text input…): the one with a label. */
function componentOptions(field: Raw): Raw {
  const o: Raw = field?.inputOptions ?? {};
  const typed: Raw = o.arrayOptions ?? o.stringOptions ?? {};
  return Object.values(typed).find((v): v is Raw => !!v && typeof v === "object" && "label" in v) ?? {};
}

/** Get Form (the quiz's form) → the quiz. Questions in display order (the form's layout, not the array order). */
export function toQuiz(form: Raw): Quiz {
  const order = new Map<string, number>();
  for (const step of (form?.steps ?? []) as Raw[]) {
    // The large layout, else the one the form has (a form can carry only a smaller one).
    const layout = step?.layout ?? {};
    const items = [...((layout.large?.items ?? layout.medium?.items ?? layout.small?.items ?? []) as Raw[])].sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || (a.column ?? 0) - (b.column ?? 0));
    for (const it of items) if (it?.fieldId && !order.has(it.fieldId)) order.set(it.fieldId, order.size);
  }
  const place = (f: Raw): number => order.get(f.id) ?? Number.MAX_SAFE_INTEGER;
  const inputs = ((form?.formFields ?? []) as Raw[])
    .filter((f) => f?.fieldType === "INPUT" && !f.hidden && f.inputOptions?.target)
    .sort((a, b) => place(a) - place(b));
  const questions: QuizQuestion[] = [];
  let supported = inputs.length > 0;
  for (const f of inputs) {
    const kind = KINDS[f.identifier];
    if (!kind) {
      supported = false;
      continue;
    }
    const c = componentOptions(f);
    questions.push({
      target: f.inputOptions.target,
      question: String(c.label ?? ""),
      kind,
      // Submit the option's stored value, else its label (a Forms-edited quiz can store both).
      options: kind === "single" || kind === "multi"
        ? ((c.options ?? []) as Raw[]).map((op) => ({ label: String(op.label ?? op.value ?? ""), value: String(op.value ?? op.label ?? "") }))
        : [],
      required: f.inputOptions.required === true,
    });
  }
  return { id: rawId(form), title: String(form?.properties?.name ?? form?.name ?? ""), questions, supported };
}

/** The targets of the required questions with no answer yet. */
export function missingAnswers(quiz: Quiz, answers: QuizAnswers): string[] {
  return quiz.questions
    .filter((q) => {
      const a = answers[q.target];
      return q.required && (Array.isArray(a) ? a.length === 0 : !String(a ?? "").trim());
    })
    .map((q) => q.target);
}

/** The Create Quiz Submission body: each answered question under its target. */
export function quizSubmissionBody(quiz: Quiz, answers: QuizAnswers): Raw {
  const out: Raw = {};
  for (const q of quiz.questions) {
    const a = answers[q.target];
    if (a == null || (Array.isArray(a) ? a.length === 0 : a === "")) continue;
    out[q.target] = { value: q.kind === "multi" ? (Array.isArray(a) ? a : [a]) : Array.isArray(a) ? a[0] : a };
  }
  return { quizSubmission: { quizId: quiz.id, answers: out } };
}

/** A created submission (REST `quizSubmission`, or the SDK's) → the result. */
export function toQuizResult(raw: Raw): QuizResult {
  const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
  return {
    submissionId: rawId(raw),
    passed: raw?.evaluationStatus === "COMPLETED",
    earnedGrade: num(raw?.earnedGrade),
    passingGrade: num(raw?.passingGrade),
    remainingAttempts: num(raw?.remainingAttemptCount),
  };
}
