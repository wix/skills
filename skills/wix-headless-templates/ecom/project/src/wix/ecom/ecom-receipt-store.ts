// The thank-you page's order read as a framework-free store: the logic behind useOrderReceipt.
// Landing on the thank-you URL with an order id is Wix's success redirect. The order may not be
// readable with the visitor's token, so `receipt` null with `loading` false is a normal outcome:
// the page thanks the buyer without order facts. One store per page: createReceiptStore(orderId).
import { fetchOrderReceipt } from "./ecom-cart";
import { orderIdFromSearch } from "./ecom-core";
import type { OrderReceipt } from "./types";

export interface ReceiptState {
  /** The order id from the URL ("" on a direct visit). */
  orderId: string;
  /** True while the order read is in flight. */
  loading: boolean;
  /** The order's facts; null when there was no order id or the order could not be read. */
  receipt: OrderReceipt | null;
}

export interface ReceiptStore {
  getState(): ReceiptState;
  subscribe(listener: (state: ReceiptState) => void): () => void;
  /** Read the order once (a browser). */
  start(): void;
  stop(): void;
}

/** `orderId` omitted: read from the current URL (`?orderId=` or `?orderid=`). */
export function createReceiptStore(orderId?: string): ReceiptStore {
  const id = orderId ?? (typeof window !== "undefined" ? orderIdFromSearch(window.location.search) : "");
  let state: ReceiptState = { orderId: id, loading: !!id, receipt: null };
  let started = false;
  const listeners = new Set<() => void>();

  function setState(patch: Partial<ReceiptState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      const listener = (): void => { try { fn(state); } catch (e) { console.error("ecom-receipt-store listener failed", e); } };
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      if (!id) return;
      fetchOrderReceipt(id).then((receipt) => { if (started) setState({ receipt, loading: false }); });
    },
    stop() {
      started = false;
    },
  };
}
