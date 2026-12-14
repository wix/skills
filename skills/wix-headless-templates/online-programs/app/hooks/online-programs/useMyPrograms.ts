// React binding of the my-programs store (wix/online-programs/my-programs-store.ts): the current
// member's programs with progress. A visitor gets `rows: []` and no call. Pass the members session.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createMyProgramsStore, type MyProgramsState, type MyProgramsStore } from "../../wix/online-programs/my-programs-store";
import type { MemberSession } from "../../wix/online-programs/program-store";
import type { ParticipationClient } from "../../wix/online-programs/participation";

export type UseMyPrograms = MyProgramsState;

export function useMyPrograms(session: MemberSession, { client }: { client?: ParticipationClient } = {}): UseMyPrograms {
  const ref = useRef<MyProgramsStore | null>(null);
  if (!ref.current) ref.current = createMyProgramsStore({ client });
  const store = ref.current;
  useEffect(() => {
    store.check(session);
  }, [store, session.loggedIn, session.loading]);
  useEffect(() => () => store.stop(), [store]);
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
