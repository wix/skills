// React binding of the quiz store (wix/online-programs/quiz-store.ts): a QUIZ step's questions, the
// member's answers, one graded attempt per submit, and completing the step on a pass.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createQuizStore, type QuizState, type QuizStore, type QuizStoreOptions } from "../../wix/online-programs/quiz-store";

export type UseQuizOptions = QuizStoreOptions;

export interface UseQuiz extends QuizState {
  setAnswer(target: string, value: string | string[]): void;
  submit(): Promise<boolean>;
}

/** The options are read once, on mount — another quiz is another mount (key it by the step id). */
export function useQuiz(options: UseQuizOptions): UseQuiz {
  const ref = useRef<QuizStore | null>(null);
  if (!ref.current) ref.current = createQuizStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, setAnswer: store.setAnswer, submit: store.submit };
}
