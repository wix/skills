// The catalog listing as a framework-free store: the logic behind useCatalog, usable from React
// (the hook wraps it with useSyncExternalStore), from a static page or Vue/Svelte (subscribe and
// render), or as the specification for a port.
//
// Seed it with `initialItems` and they render at once with no client fetch; without them `start()`
// fetches the first page. A failed load leaves `items: []` with the message in `error`. One store
// per mounted listing: createCatalogStore(), not a singleton.
import { fetchItems } from "./ecom-catalog";
import type { CatalogItem, CatalogQuery } from "./types";

export interface CatalogStoreOptions extends CatalogQuery {
  initialItems?: CatalogItem[];
  /** Whether more pages follow `initialItems`; default false. */
  initialHasNext?: boolean;
}

export interface CatalogState {
  /** null while the first load is in flight: a loading state, not an empty one. */
  items: CatalogItem[] | null;
  /** More items exist: `loadMore()` appends the next page. */
  hasNext: boolean;
  /** True while `loadMore()` is in flight. */
  loadingMore: boolean;
  error: string | null;
}

export interface CatalogStore {
  getState(): CatalogState;
  subscribe(listener: (state: CatalogState) => void): () => void;
  /** Fetch the first page when no `initialItems` were given. Call once when mounted (a browser). */
  start(): void;
  /** Append the next page; nothing happens when `hasNext` is false or a load is in flight. */
  loadMore(): Promise<void>;
  /** Stop reacting; drop a late response. */
  stop(): void;
}

export function createCatalogStore({ initialItems, initialHasNext = false, ...query }: CatalogStoreOptions = {}): CatalogStore {
  let state: CatalogState = { items: initialItems ?? null, hasNext: initialItems ? initialHasNext : false, loadingMore: false, error: null };
  let started = false;
  const listeners = new Set<() => void>();
  const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  function setState(patch: Partial<CatalogState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("ecom-catalog-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      if (initialItems) return;
      fetchItems(query)
        .then((page) => { if (started) setState({ items: page.items, hasNext: page.hasNext }); })
        .catch((e) => { if (started) setState({ items: [], error: message(e) }); });
    },
    async loadMore() {
      if (!state.hasNext || state.loadingMore || !state.items) return;
      setState({ loadingMore: true, error: null });
      try {
        const page = await fetchItems({ ...query, skip: (query.skip ?? 0) + state.items.length });
        if (started) setState({ items: [...(state.items ?? []), ...page.items], hasNext: page.hasNext, loadingMore: false });
      } catch (e) {
        if (started) setState({ loadingMore: false, error: message(e) });
      }
    },
    stop() {
      started = false;
    },
  };
}
