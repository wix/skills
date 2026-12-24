// React binding of the receipt store (wix/ecom/ecom-receipt-store.ts): the thank-you page's order
// read. Reads `?orderId=` from the browser URL when no id is passed, so mount the island that uses
// it client:only. `receipt` null once `loading` is false is a normal outcome.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createReceiptStore, type ReceiptState, type ReceiptStore } from "../../wix/ecom/ecom-receipt-store";

export function useOrderReceipt(orderId?: string): ReceiptState {
  const ref = useRef<ReceiptStore | null>(null);
  if (!ref.current) ref.current = createReceiptStore(orderId);
  const store = ref.current;
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
