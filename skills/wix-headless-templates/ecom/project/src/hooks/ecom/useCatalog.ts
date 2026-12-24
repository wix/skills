// React binding of the catalog store (wix/ecom/ecom-catalog-store.ts): one instance per mounted
// listing. Pass server-fetched items as `initialItems` (Astro frontmatter) and no client fetch
// happens; a SPA passes nothing.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createCatalogStore, type CatalogState, type CatalogStore, type CatalogStoreOptions } from "../../wix/ecom/ecom-catalog-store";

export interface UseCatalog extends CatalogState {
  loadMore: () => Promise<void>;
}

export function useCatalog(options: CatalogStoreOptions = {}): UseCatalog {
  const ref = useRef<CatalogStore | null>(null);
  if (!ref.current) ref.current = createCatalogStore(options);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, loadMore: store.loadMore };
}
