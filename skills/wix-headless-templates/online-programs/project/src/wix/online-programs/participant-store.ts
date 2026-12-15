// The participant flow as a framework-free store — the logic behind useParticipant, usable from React
// (the hook wraps it with useSyncExternalStore), from a static page or Vue/Svelte, or as the
// specification for a port. State, subscribe/getState, start/stop, emit after every change.
//
// Given a joined participant (`join.participantId` from the program store) and the program's outline,
// it loads the participant's start day, progress and completed steps, and applies the program's lock
// rules (participation-core `participantSections`): each step is available, completed, locked or
// hidden. A locked step is a normal state: `open()` returns false for it and loads nothing.
//
// `open(stepId)` loads the step's body (Ricos → sanitized HTML). `complete(stepId)` marks it done: the
// step turns `completed` at once (from the call's success), the later locks re-apply, and progress is
// re-read a moment later — Wix computes it asynchronously, so an immediate re-read can be stale.
// A QUIZ step completes the same way, with the passing submission's id (./quiz-store.ts passes it).
import {
  completeStep,
  fetchCompletedStepIds,
  fetchParticipant,
  fetchStepContent,
  type ParticipationClient,
} from "./participation";
import { canOpen, participantSections, today } from "./participation-core";
import type { ParticipantSection, ProgramDetail, Progress, StepContent } from "./types";

export interface ParticipantStoreOptions {
  program: Pick<ProgramDetail, "selfPaced" | "startDate" | "resolveStepsInOrder" | "hideFutureSteps" | "sections">;
  participantId: string;
  /** Modules bound to the member's client — needed on a manual-client stack (see participation.ts). */
  client?: ParticipationClient;
  /** Milliseconds before progress is re-read after a completion (default 2500). */
  progressDelayMs?: number;
  /** "YYYY-MM-DD" today — for tests; default the real day (UTC). */
  todayDay?: string;
}

export interface ParticipantState {
  /** null until the first load settles. */
  sections: ParticipantSection[] | null;
  progress: Progress | null;
  /** The opened step's body (null when none is open). */
  current: StepContent | null;
  /** The step id a read or a completion is in flight for. */
  pendingId: string | null;
  error: string | null;
}

export interface ParticipantStore {
  getState(): ParticipantState;
  subscribe(listener: (state: ParticipantState) => void): () => void;
  start(): void;
  /** Load a step's body. False (and nothing loaded) when the step is locked or hidden. */
  open(stepId: string): Promise<boolean>;
  /** Mark a step completed (a quiz step: with its passing submission's id). False when it is locked, the call failed or Wix graded the quiz FAILED. */
  complete(stepId: string, quizSubmissionId?: string): Promise<boolean>;
  stop(): void;
}

export function createParticipantStore({ program, participantId, client, progressDelayMs = 2500, todayDay }: ParticipantStoreOptions): ParticipantStore {
  let state: ParticipantState = { sections: null, progress: null, current: null, pendingId: null, error: null };
  let started = false;
  let startDay = "";
  let timeZone = "";
  const done = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The latest open() wins: an earlier lesson's late answer must not replace the one picked last.
  let openSeq = 0;
  const listeners = new Set<() => void>();
  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  function setState(patch: Partial<ParticipantState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }
  const sections = (): ParticipantSection[] =>
    participantSections({ program, startDay, completedStepIds: done, todayDay: todayDay ?? today(new Date(), timeZone || undefined) });

  function refreshProgress(): void {
    fetchParticipant(participantId, client)
      .then((p) => { if (started) setState({ progress: p.progress }); })
      .catch(() => { /* keep the last progress; the steps already show the completion */ });
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("participant-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      Promise.all([fetchParticipant(participantId, client), fetchCompletedStepIds(participantId, client)])
        .then(([p, ids]) => {
          if (!started) return;
          startDay = p.startDay;
          timeZone = p.timeZone;
          ids.forEach((id) => done.add(id));
          setState({ sections: sections(), progress: p.progress });
        })
        .catch((e) => { if (started) setState({ sections: [], error: message(e) }); });
    },
    async open(stepId) {
      if (!state.sections || !canOpen(state.sections, stepId)) return false;
      const mine = ++openSeq;
      setState({ pendingId: stepId, error: null });
      try {
        const current = await fetchStepContent(stepId, client);
        if (!started || mine !== openSeq) return false;
        setState({ current, pendingId: null });
        return true;
      } catch (e) {
        if (started && mine === openSeq) setState({ pendingId: null, error: message(e) });
        return false;
      }
    },
    async complete(stepId, quizSubmissionId) {
      if (!state.sections || !canOpen(state.sections, stepId)) return false;
      setState({ pendingId: stepId, error: null });
      try {
        if ((await completeStep(participantId, stepId, client, quizSubmissionId)) === "FAILED") {
          if (started) setState({ pendingId: null });
          return false;
        }
        done.add(stepId);
        if (!started) return true;
        setState({ sections: sections(), pendingId: null });
        if (timer) clearTimeout(timer);
        timer = setTimeout(refreshProgress, progressDelayMs);
        return true;
      } catch (e) {
        if (started) setState({ pendingId: null, error: message(e) });
        return false;
      }
    },
    stop() {
      started = false;
      if (timer) clearTimeout(timer);
    },
  };
}
