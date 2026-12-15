// React binding of the preview store (wix/online-programs/preview-store.ts): the free preview of a
// program for a logged-in member who has not joined — open a step marked `preview` and read its body.
// Mount it only for a member (not a visitor) and only when `program.freePreview` is true.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPreviewStore, type PreviewState, type PreviewStore, type PreviewStoreOptions } from "../../wix/online-programs/preview-store";

export type UseFreePreviewOptions = PreviewStoreOptions;

export interface UseFreePreview extends PreviewState {
  open(stepId: string): Promise<boolean>;
}

/** The options are read once, on mount — another program is another mount. */
export function useFreePreview(options: UseFreePreviewOptions): UseFreePreview {
  const ref = useRef<PreviewStore | null>(null);
  if (!ref.current) ref.current = createPreviewStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, open: store.open };
}
