// The quiz of an opened QUIZ step as a framework-free store — the logic behind useQuiz, usable from
// React, from a static page or Vue/Svelte. State, subscribe/getState, start/stop, emit after every change.
//
// `start()` loads the questions (no answer key). `setAnswer(target, value)` records an answer.
// `submit()` sends one attempt; Wix grades it. On a pass it completes the step through `complete`
// (the participant store's `complete(stepId, submissionId)`), which re-applies the locks, so the next
// in-order step opens. A failed attempt shows the grade and the attempts left; the member can change
// the answers and submit again. When the step save fails after a pass, `submit()` retries only the
// save, never the attempt (an attempt is not idempotent: it uses one of the member's attempts). Wix
// has no call that lists a member's submissions, so with `participantId` that pass is kept outside the
// store (in memory, and in sessionStorage where there is one) from the grade until the save succeeds:
// a new store for the same participant and quiz — the member opened another step and came back, or
// reloaded — starts with it and offers the save, even when the questions can't load.
import { fetchQuiz, submitQuiz, type ParticipationClient } from "./participation";
import { errorCode } from "./participation-core";
import { missingAnswers, NO_ATTEMPTS_LEFT } from "./quiz-core";
import type { Quiz, QuizAnswers, QuizResult } from "./types";

export interface QuizStoreOptions {
  /** The step's `quizId` (StepContent). */
  quizId: string;
  /** Complete the step with the passing submission's id; true when it is saved. */
  complete(submissionId: string): Promise<boolean>;
  /** The participant's id: keeps a pass whose save failed for a later store (see above). */
  participantId?: string;
  /** Modules bound to the member's client — needed on a manual-client stack (see participation.ts). */
  client?: ParticipationClient;
}

export interface QuizState {
  /** null until the questions load. `quiz.supported` false → show the "open it in the Wix app" note. */
  quiz: Quiz | null;
  answers: QuizAnswers;
  /** The last graded attempt. */
  result: QuizResult | null;
  /** True once a pass completed the step. */
  completed: boolean;
  /** Wix refused the attempt: the member has none left. */
  noAttemptsLeft: boolean;
  busy: boolean;
  error: string | null;
}

export interface QuizStore {
  getState(): QuizState;
  subscribe(listener: (state: QuizState) => void): () => void;
  start(): void;
  setAnswer(target: string, value: string | string[]): void;
  /** Send one attempt (or, after a pass whose save failed, retry the save). True when the step is completed. */
  submit(): Promise<boolean>;
  stop(): void;
}

// Passes not saved yet, by participant and quiz.
const unsaved = new Map<string, QuizResult>();
const KEY = (key: string): string => `wix-op-quiz-pass:${key}`;
function session(): Storage | null {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}
function rememberPass(key: string, result: QuizResult): void {
  unsaved.set(key, result);
  try { session()?.setItem(KEY(key), JSON.stringify(result)); } catch { /* storage full or blocked: memory still has it */ }
}
function forgetPass(key: string): void {
  unsaved.delete(key);
  try { session()?.removeItem(KEY(key)); } catch { /* nothing to do */ }
}
function unsavedPass(key: string): QuizResult | null {
  const kept = unsaved.get(key);
  if (kept) return kept;
  try {
    const raw = session()?.getItem(KEY(key));
    const parsed = raw ? (JSON.parse(raw) as QuizResult) : null;
    return parsed?.passed && parsed.submissionId ? parsed : null;
  } catch { return null; }
}

export function createQuizStore({ quizId, complete, client, participantId }: QuizStoreOptions): QuizStore {
  const passKey = participantId && quizId ? `${participantId}:${quizId}` : null;
  let state: QuizState = { quiz: null, answers: {}, result: null, completed: false, noAttemptsLeft: false, busy: false, error: null };
  let started = false;
  const listeners = new Set<() => void>();
  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  function setState(patch: Partial<QuizState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }
  async function save(result: QuizResult): Promise<boolean> {
    if (passKey) rememberPass(passKey, result); // before the save: a reload while it runs keeps the pass
    const completed = await complete(result.submissionId).catch(() => false);
    if (completed && passKey) forgetPass(passKey);
    if (started) setState({ completed, busy: false, error: completed ? null : "You passed, but the step wasn't saved. Try again." });
    return completed;
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("quiz-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      if (!quizId) {
        setState({ quiz: { id: "", title: "", questions: [], supported: false } });
        return;
      }
      const pass = passKey ? unsavedPass(passKey) : null;
      if (pass) setState({ result: pass, error: "You passed, but the step wasn't saved. Try again." });
      fetchQuiz(quizId, client)
        .then((quiz) => { if (started) setState({ quiz }); })
        // A restored pass keeps its message: the save doesn't need the questions.
        .catch((e) => { if (started) setState({ quiz: { id: quizId, title: "", questions: [], supported: false }, error: state.result?.passed ? state.error : message(e) }); });
    },
    setAnswer(target, value) {
      setState({ answers: { ...state.answers, [target]: value }, error: null });
    },
    async submit() {
      const { quiz, result } = state;
      if (state.busy || state.completed) return state.completed;
      // The save needs only the submission: it works even when the questions didn't load.
      if (result?.passed) {
        setState({ busy: true, error: null });
        return save(result);
      }
      if (!quiz?.supported || state.noAttemptsLeft) return false;
      if (missingAnswers(quiz, state.answers).length) {
        setState({ error: "Answer every question." });
        return false;
      }
      setState({ busy: true, error: null });
      let graded: QuizResult;
      try {
        graded = await submitQuiz(quiz, state.answers, client);
      } catch (e) {
        if (started) {
          if (errorCode(e) === NO_ATTEMPTS_LEFT) setState({ busy: false, noAttemptsLeft: true });
          else setState({ busy: false, error: message(e) });
        }
        return false;
      }
      if (!graded.passed) {
        if (started) setState({ result: graded, busy: false, noAttemptsLeft: graded.remainingAttempts === 0 });
        return false;
      }
      // Save a pass even if the member left the quiz while Wix graded it: the attempt is already used.
      if (started) setState({ result: graded });
      return save(graded);
    },
    stop() {
      started = false;
    },
  };
}
