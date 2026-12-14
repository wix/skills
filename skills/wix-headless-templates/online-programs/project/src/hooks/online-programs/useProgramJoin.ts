// React binding of the program store (wix/online-programs/program-store.ts): the join state of one
// program for the current session, and the join / checkout actions. The session is the `members`
// vertical's `useMember()` result (`{ loggedIn, loading }`) — this vertical does not ship it, so the
// caller passes it:
//   const session = useMember(); const { join, loading, busy, error, apply, checkout } = useProgramJoin(program.id, session);
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createProgramStore, type MemberSession, type ProgramJoinState, type ProgramStore } from "../../wix/online-programs/program-store";
import type { CheckoutOptions, ParticipationClient } from "../../wix/online-programs/participation";
import type { JoinState } from "../../wix/online-programs/types";

export type { MemberSession };

export interface UseProgramJoin extends ProgramJoinState {
  /** Join as the current member. */
  apply(): Promise<JoinState | null>;
  /** Go to the Wix-hosted checkout of a plan that grants the program. */
  checkout(planId: string, options?: CheckoutOptions): Promise<void>;
}

/** `programId` is read once, on mount — another program is another mount. */
export function useProgramJoin(programId: string, session: MemberSession, { client }: { client?: ParticipationClient } = {}): UseProgramJoin {
  const ref = useRef<ProgramStore | null>(null);
  if (!ref.current) ref.current = createProgramStore({ programId, client });
  const store = ref.current;
  useEffect(() => {
    store.check(session);
  }, [store, session.loggedIn, session.loading]);
  useEffect(() => () => store.stop(), [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, apply: store.join, checkout: store.checkout };
}
