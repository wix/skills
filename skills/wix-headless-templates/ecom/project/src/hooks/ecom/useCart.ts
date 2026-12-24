// React binding of the cart store (wix/ecom/ecom-cart-store.ts). Works in any React root: several
// Astro islands on one page share the same store, and so does a SPA.
import { useSyncExternalStore } from "react";
import {
  addItem,
  applyCartCoupon,
  getCartState,
  goToCheckout,
  refreshCart,
  removeCartCoupon,
  removeCartLine,
  subscribeCart,
  updateLineQuantity,
  type CartState,
} from "../../wix/ecom/ecom-cart-store";
import type { CheckoutOptions } from "../../wix/ecom/ecom-cart";

const SERVER_STATE = getCartState();

export interface UseCart extends CartState {
  /** Sum of line quantities; 0 before the first read. */
  itemCount: number;
  addItem: (itemId: string, quantity?: number, collectionId?: string) => Promise<void>;
  updateQuantity: (lineItemId: string, quantity: number) => Promise<void>;
  removeLine: (lineItemId: string) => Promise<void>;
  applyCoupon: (code: string) => Promise<void>;
  removeCoupon: () => Promise<void>;
  checkout: (options?: CheckoutOptions) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useCart(): UseCart {
  const state = useSyncExternalStore(subscribeCart, getCartState, () => SERVER_STATE);
  return {
    ...state,
    itemCount: state.cart?.itemCount ?? 0,
    addItem,
    updateQuantity: updateLineQuantity,
    removeLine: removeCartLine,
    applyCoupon: applyCartCoupon,
    removeCoupon: removeCartCoupon,
    checkout: goToCheckout,
    refresh: refreshCart,
  };
}
