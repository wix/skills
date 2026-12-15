// REFERENCE quiz of a QUIZ step: the questions (single choice, multiple choice, short and long text),
// Submit, the grade and the attempts left; a pass completes the step. A quiz with another kind of
// question, or one that can't load, keeps the note to take it in the Wix app.
import { useQuiz } from "../../hooks/online-programs/useQuiz";
import type { ParticipationClient } from "../../wix/online-programs/participation";
import type { QuizResult } from "../../wix/online-programs/types";

export interface QuizStepProps {
  quizId: string;
  /** The step is already completed (an earlier pass). */
  completed: boolean;
  /** Complete the step with the passing submission's id — useParticipant's `complete(stepId, submissionId)`. */
  complete(submissionId: string): Promise<boolean>;
  /** The participant's id: a pass whose save failed is offered again when the member comes back. */
  participantId?: string;
  client?: ParticipationClient;
}

const NOTE = "This step is a quiz. Open it in the Wix app to take it.";

function grade(r: QuizResult): string {
  return r.earnedGrade == null ? "" : r.passingGrade == null ? ` Your grade: ${r.earnedGrade}%.` : ` Your grade: ${r.earnedGrade}% (${r.passingGrade}% to pass).`;
}

export default function QuizStep({ quizId, completed, complete, participantId, client }: QuizStepProps) {
  const { quiz, answers, result, completed: passed, noAttemptsLeft, busy, error, setAnswer, submit } = useQuiz({ quizId, complete, participantId, client });
  const button = "justify-self-start rounded-control bg-primary px-6 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50";

  if (result?.passed && passed) return <p className="mt-4 text-sm font-semibold">You passed.{grade(result)}</p>;
  if (completed) return <p className="mt-4 text-sm text-muted-foreground">You completed this quiz.</p>;
  // A pass whose save failed: only the save is left (the questions may not have loaded).
  if (result?.passed && (!quiz || !quiz.supported)) {
    return (
      <div className="mt-4 grid gap-3">
        <p className="text-sm font-semibold">You passed.{grade(result)}</p>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void submit()} className={button}>{busy ? "Saving…" : "Save my result"}</button>
      </div>
    );
  }
  if (!quiz) return <div className="mt-4 h-24 animate-pulse rounded-lg bg-secondary" aria-busy="true" />;
  if (!quiz.supported) return <p className="mt-4 text-sm text-muted-foreground">{NOTE}</p>;

  const input = "mt-2 w-full rounded-control border border-border bg-background px-3 py-2 text-sm";
  return (
    <form
      className="mt-4 grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {quiz.questions.map((q) => {
        const value = answers[q.target];
        return (
          <fieldset key={q.target} disabled={busy || noAttemptsLeft}>
            <legend className="text-sm font-semibold">{q.question}</legend>
            {q.kind === "single" &&
              q.options.map((o) => (
                <label key={o.value} className="mt-2 flex items-center gap-2 text-sm">
                  <input type="radio" name={q.target} checked={value === o.value} onChange={() => setAnswer(q.target, o.value)} />
                  {o.label}
                </label>
              ))}
            {q.kind === "multi" &&
              q.options.map((o) => {
                const picked = Array.isArray(value) ? value : [];
                return (
                  <label key={o.value} className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={picked.includes(o.value)}
                      onChange={(e) => setAnswer(q.target, e.target.checked ? [...picked, o.value] : picked.filter((v) => v !== o.value))}
                    />
                    {o.label}
                  </label>
                );
              })}
            {q.kind === "short" && <input aria-label={q.question} className={input} value={typeof value === "string" ? value : ""} onChange={(e) => setAnswer(q.target, e.target.value)} />}
            {q.kind === "long" && <textarea aria-label={q.question} className={input} rows={4} value={typeof value === "string" ? value : ""} onChange={(e) => setAnswer(q.target, e.target.value)} />}
          </fieldset>
        );
      })}
      {result && !result.passed && (
        <p className="text-sm" role="status">
          Not passed yet.{grade(result)}
          {result.remainingAttempts != null && !noAttemptsLeft && ` ${result.remainingAttempts} ${result.remainingAttempts === 1 ? "attempt" : "attempts"} left.`}
        </p>
      )}
      {noAttemptsLeft && <p className="text-sm text-destructive" role="alert">You have no attempts left for this quiz.</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {!noAttemptsLeft && (
        <button type="submit" disabled={busy} className={button}>
          {busy ? "Submitting…" : result?.passed ? "Save my result" : "Submit"}
        </button>
      )}
    </form>
  );
}
