// A program page's join state as a framework-free store — the logic behind useProgramJoin, usable
// from React (the hook wraps it with useSyncExternalStore), from a static page or Vue/Svelte, or as
// the specification for a port. State, subscribe/getState, check/stop, emit after every change.
//
// It does not know who is logged in — that is the `members` vertical's session (its store's
// `{ loggedIn, loading }`), handed in through `check(session)`. The rules: while the session is still
// loading, so is the join state; a visitor is `visitor` and NO call is made (the join calls are
// member-only); a member gets one read, re-run only when the session flips. Every JoinStatus is a
// normal state to render (see types.ts); only a failed call sets `error`.
//
// Actions: `join()` applies as the member (free → `joined`; sold through a plan → `checkout`);
// `checkout(planId)` sends the FULL document to the Wix-hosted plan checkout. One store per program
// page: createProgramStore({ programId }).
import { fetchJoinState, joinProgram, startPlanCheckout, type CheckoutOptions, type ParticipationClient } from "./participation";
import type { JoinState } from "./types";

/** The slice of the members session this store reads — the members store's `{ loggedIn, loading }` fits as-is. */
export interface MemberSession {
  loggedIn: boolean;
  /** True until the session read settles — the join state stays `loading` too. */
  loading: boolean;
}

export interface ProgramStoreOptions {
  programId: string;
  /** Modules bound to the member's client — needed on a manual-client stack (see participation.ts). */
  client?: ParticipationClient;
}

export interface ProgramJoinState {
  /** null until the session and the read settle. */
  join: JoinState | null;
  /** True while the session or a read is unsettled — render a neutral state, not the join button. */
  loading: boolean;
  /** True while join() or checkout() runs — disable the button. */
  busy: boolean;
  /** The failed call's message (null when none). */
  error: string | null;
}

export interface ProgramStore {
  getState(): ProgramJoinState;
  subscribe(listener: (state: ProgramJoinState) => void): () => void;
  /** Feed the current session; call again whenever it changes. */
  check(session: MemberSession): void;
  /** Apply to join as the current member. Resolves to the new join state. */
  join(): Promise<JoinState | null>;
  /** Start the Wix-hosted checkout for one of the plans in `join.planIds`; the browser leaves the page. */
  checkout(planId: string, options?: CheckoutOptions): Promise<void>;
  stop(): void;
}

export function createProgramStore({ programId, client }: ProgramStoreOptions): ProgramStore {
  let state: ProgramJoinState = { join: null, loading: true, busy: false, error: null };
  let stopped = false;
  let readFor: boolean | null = null;
  let loggedIn = false;
  // Each read or join is tagged; a result whose tag is no longer current (the session changed,
  // or stop() ran) is dropped, so a member's late answer never lands on a visitor's panel.
  let seq = 0;
  let inFlight = false;
  const listeners = new Set<() => void>();
  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  function setState(patch: Partial<ProgramJoinState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("program-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check(session) {
      stopped = false;
      if (session.loading) {
        if (!state.loading) setState({ loading: true });
        return;
      }
      if (readFor === session.loggedIn) {
        // The session refreshed to the same state: the answer we hold still applies.
        if (state.loading && !inFlight) setState({ loading: false });
        return;
      }
      readFor = loggedIn = session.loggedIn;
      const mine = ++seq;
      inFlight = true;
      setState({ join: null, loading: true, busy: false, error: null });
      fetchJoinState(programId, session.loggedIn, client)
        .then((join) => { if (!stopped && mine === seq) { inFlight = false; setState({ join, loading: false }); } })
        .catch((e) => { if (!stopped && mine === seq) { inFlight = false; setState({ loading: false, error: message(e) }); } });
    },
    async join() {
      if (!loggedIn || state.busy) return state.join;
      const mine = seq;
      setState({ busy: true, error: null });
      try {
        const join = await joinProgram(programId, client);
        if (!stopped && mine === seq) setState({ join, busy: false });
        return join;
      } catch (e) {
        if (!stopped && mine === seq) setState({ busy: false, error: message(e) });
        return null;
      }
    },
    async checkout(planId, options) {
      setState({ busy: true, error: null });
      try {
        window.location.href = await startPlanCheckout(planId, options);
        // stays busy — the browser is leaving for the hosted checkout
      } catch (e) {
        setState({ busy: false, error: message(e) });
      }
    },
    stop() {
      stopped = true;
      inFlight = false;
      readFor = null;
    },
  };
}
