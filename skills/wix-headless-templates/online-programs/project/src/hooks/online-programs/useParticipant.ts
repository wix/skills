// React binding of the participant store (wix/online-programs/participant-store.ts): the steps of a
// joined program with their access (available / completed / locked / hidden), the opened step's
// body, completing a step, and progress. Mount it only once the join state is `joined` (it needs
// `join.participantId`).
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createParticipantStore, type ParticipantState, type ParticipantStore, type ParticipantStoreOptions } from "../../wix/online-programs/participant-store";

export type UseParticipantOptions = ParticipantStoreOptions;

export interface UseParticipant extends ParticipantState {
  open(stepId: string): Promise<boolean>;
  complete(stepId: string, quizSubmissionId?: string): Promise<boolean>;
}

/** The options are read once, on mount — another participant is another mount. */
export function useParticipant(options: UseParticipantOptions): UseParticipant {
  const ref = useRef<ParticipantStore | null>(null);
  if (!ref.current) ref.current = createParticipantStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, open: store.open, complete: store.complete };
}
