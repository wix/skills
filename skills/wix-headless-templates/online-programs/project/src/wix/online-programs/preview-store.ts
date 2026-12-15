// The free preview as a framework-free store — the logic behind useFreePreview, usable from React
// (the hook wraps it with useSyncExternalStore), from a static page or Vue/Svelte, or as the
// specification for a port. State, subscribe/getState, start/stop, emit after every change.
//
// A program with Freemium on (`program.freePreview`) marks the steps before its paywall divider
// `preview` in the outline. A logged-in member who has not joined can read those steps: the first
// `open()` starts their preview (Create Preview Member, once; safe to repeat), then loads the step's
// body. A step outside the preview is a normal state: `open()` returns false and loads nothing; the
// member gets it by joining (the join panel's "Join" or "Get a plan to join"). A preview has no
// participant, so there is no completion and no progress here.
import { fetchStepContent, startPreview, type ParticipationClient } from "./participation";
import { errorCode, previewErrorMessage } from "./participation-core";
import type { ProgramDetail, StepContent } from "./types";

export interface PreviewStoreOptions {
  program: Pick<ProgramDetail, "id" | "sections">;
  /** Modules bound to the member's client — needed on a manual-client stack (see participation.ts). */
  client?: ParticipationClient;
}

export interface PreviewState {
  /** The opened step's body (null when none is open). */
  current: StepContent | null;
  /** The step id a read is in flight for. */
  pendingId: string | null;
  error: string | null;
}

export interface PreviewStore {
  getState(): PreviewState;
  subscribe(listener: (state: PreviewState) => void): () => void;
  start(): void;
  /** Load a preview step's body. False (and nothing loaded) when the step is not in the free preview. */
  open(stepId: string): Promise<boolean>;
  stop(): void;
}

/** True when the step is in the program's free preview. */
export function isPreviewStep(program: Pick<ProgramDetail, "sections">, stepId: string): boolean {
  return program.sections.some((s) => s.steps.some((st) => st.id === stepId && st.preview));
}

export function createPreviewStore({ program, client }: PreviewStoreOptions): PreviewStore {
  let state: PreviewState = { current: null, pendingId: null, error: null };
  let stopped = true;
  let started: Promise<void> | null = null;
  // The latest open() wins: an earlier lesson's late answer must not replace the one picked last.
  let openSeq = 0;
  const listeners = new Set<() => void>();

  function setState(patch: Partial<PreviewState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("preview-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      stopped = false;
    },
    async open(stepId) {
      if (stopped || !isPreviewStep(program, stepId)) return false;
      const mine = ++openSeq;
      setState({ pendingId: stepId, error: null });
      try {
        // One preview record per member and program: start it once, retry after a failure.
        if (!started) started = startPreview(program.id, client).catch((e) => { started = null; throw e; });
        await started;
        const current = await fetchStepContent(stepId, client);
        if (stopped || mine !== openSeq) return false;
        setState({ current, pendingId: null });
        return true;
      } catch (e) {
        if (!stopped && mine === openSeq) setState({ pendingId: null, error: previewErrorMessage(errorCode(e)) });
        return false;
      }
    },
    stop() {
      stopped = true;
    },
  };
}
