// "My programs" as a framework-free store — the logic behind useMyPrograms. It reads the members
// session like the program store: a visitor gets `rows: []` and NO call; a member gets their
// participations with progress, each named with its program. One store per mounted list.
import { fetchMyPrograms, type ParticipationClient } from "./participation";
import { fetchProgramsByIds } from "./programs";
import type { MemberSession } from "./program-store";
import type { MyProgramRow } from "./types";

export interface MyProgramsState {
  /** null while the session or the read is unsettled. */
  rows: MyProgramRow[] | null;
  error: string | null;
}

export interface MyProgramsStore {
  getState(): MyProgramsState;
  subscribe(listener: (state: MyProgramsState) => void): () => void;
  check(session: MemberSession): void;
  stop(): void;
}

export function createMyProgramsStore({ client }: { client?: ParticipationClient } = {}): MyProgramsStore {
  let state: MyProgramsState = { rows: null, error: null };
  let stopped = false;
  let readFor: boolean | null = null;
  // A read's result lands only while it is the latest (a sign-out mid-read drops the member's rows).
  let seq = 0;
  const listeners = new Set<() => void>();

  function setState(patch: Partial<MyProgramsState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("my-programs-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check(session) {
      stopped = false;
      if (session.loading) return;
      if (readFor === session.loggedIn) return;
      readFor = session.loggedIn;
      if (!session.loggedIn) {
        seq++;
        setState({ rows: [], error: null });
        return;
      }
      const mine = ++seq;
      setState({ rows: null, error: null });
      fetchMyPrograms(client)
        .then(async (rows) => {
          const programs = await fetchProgramsByIds(rows.map((m) => m.programId), { client });
          const byId = new Map(programs.map((p) => [p.id, p]));
          return rows.filter((m) => byId.has(m.programId)).map((m) => ({ ...m, program: byId.get(m.programId)! }));
        })
        .then((rows) => { if (!stopped && mine === seq) setState({ rows }); })
        .catch((e) => { if (!stopped && mine === seq) setState({ rows: [], error: e instanceof Error ? e.message : String(e) }); });
    },
    stop() {
      stopped = true;
      readFor = null;
    },
  };
}
