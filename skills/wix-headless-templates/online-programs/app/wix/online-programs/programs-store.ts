// The programs listing as a framework-free store — the logic behind usePrograms, usable from React
// (usePrograms wraps it with useSyncExternalStore), from a static page or Vue/Svelte (subscribe and
// render), or as the specification for a port. State, subscribe/getState, start/stop, emit after
// every change.
//
// SSR-friendly: seed with `initialPrograms` and they render at once with no client fetch; without a
// seed `start()` fetches the published programs. A failed load leaves `programs: []` with the message
// in `error`, so the surface renders its empty state and the message, never a skeleton forever.
// One store per mounted listing: createProgramsStore(), not a singleton. It imports the data layer by
// names the REST twin exports identically, so the same file runs over the SDK in Astro and over REST
// on a static page.
import { fetchPrograms } from "./programs";
import type { ProgramSummary } from "./types";

export interface ProgramsStoreOptions {
  initialPrograms?: ProgramSummary[];
}

export interface ProgramsState {
  /** null while the first load is in flight — render skeletons, not an empty state. */
  programs: ProgramSummary[] | null;
  error: string | null;
}

export interface ProgramsStore {
  getState(): ProgramsState;
  subscribe(listener: (state: ProgramsState) => void): () => void;
  /** Fetch the programs when no `initialPrograms` were given. Call once when mounted (a browser). */
  start(): void;
  /** Stop reacting; drop a late response. */
  stop(): void;
}

export function createProgramsStore({ initialPrograms }: ProgramsStoreOptions = {}): ProgramsStore {
  let state: ProgramsState = { programs: initialPrograms ?? null, error: null };
  let started = false;
  const listeners = new Set<() => void>();

  function setState(patch: Partial<ProgramsState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("programs-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      if (initialPrograms) return;
      fetchPrograms()
        .then((programs) => { if (started) setState({ programs }); })
        .catch((e) => { if (started) setState({ programs: [], error: e instanceof Error ? e.message : String(e) }); });
    },
    stop() {
      started = false;
    },
  };
}
