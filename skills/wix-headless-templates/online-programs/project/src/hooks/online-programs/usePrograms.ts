// React binding of the programs store (wix/online-programs/programs-store.ts) — the listing logic
// lives there, framework-free; this hook subscribes to one instance per mounted listing.
// SSR-friendly: pass server-fetched programs as `initialPrograms` and no client fetch happens.
// Astro islands and React SPAs use this; a static page, Vue or Svelte uses the store directly.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createProgramsStore, type ProgramsState, type ProgramsStore, type ProgramsStoreOptions } from "../../wix/online-programs/programs-store";

export type UseProgramsOptions = ProgramsStoreOptions;
export type UsePrograms = ProgramsState;

export function usePrograms(options: UseProgramsOptions = {}): UsePrograms {
  const ref = useRef<ProgramsStore | null>(null);
  if (!ref.current) ref.current = createProgramsStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
