// The cart as a module-scope store, not a React context: a context cannot span Astro islands (each
// island is its own React root), while a module singleton is shared by every island of the page
// bundle and by every script of a static page. Bind it through useCart() (hooks/), or subscribe.
import {
  addToCart as apiAdd,
  applyCoupon as apiApplyCoupon,
  checkoutUrl,
  fetchCart,
  removeCoupon as apiRemoveCoupon,
  removeLine as apiRemove,
  updateQuantity as apiUpdate,
  type CheckoutOptions,
} from "./ecom-cart";
import type { Cart } from "./types";

export interface CartState {
  /** null until the first read finished. */
  cart: Cart | null;
  /** True while any cart operation is in flight: the cart surface's flag (steppers, remove, coupon, checkout). */
  busy: boolean;
  /** The item whose add is in flight, null otherwise: what one item's add control binds to. */
  pendingItemId: string | null;
  /** The last failed operation's message, in buyer copy; a new operation clears it. */
  error: string | null;
}

let state: CartState = { cart: null, busy: false, pendingItemId: null, error: null };
const listeners = new Set<() => void>();
let loaded = false;

function setState(patch: Partial<CartState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function getCartState(): CartState {
  return state;
}

/** Subscribe to the cart. The first subscriber in a browser triggers the first read. */
export function subscribeCart(fn: (state: CartState) => void): () => void {
  const listener = (): void => { try { fn(getCartState()); } catch (e) { console.error("ecom-cart-store listener failed", e); } };
  listeners.add(listener);
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    void refreshCart();
  }
  return () => listeners.delete(listener);
}

async function run(op: () => Promise<Cart>): Promise<void> {
  setState({ busy: true, error: null });
  try {
    setState({ cart: await op(), busy: false });
  } catch (e) {
    setState({ busy: false, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** Read the cart again (after a return from the checkout, or on a page that only shows the count). */
export async function refreshCart(): Promise<void> {
  try {
    setState({ cart: await fetchCart() });
  } catch {
    /* no cart yet: the empty state stays */
  }
}

/** Add a catalog item. Rejects, with `error` set, when Wix refuses the add (out of stock, not enough left). */
export async function addItem(itemId: string, quantity = 1, collectionId?: string): Promise<void> {
  setState({ pendingItemId: itemId });
  try {
    await run(() => apiAdd(itemId, quantity, collectionId));
  } finally {
    setState({ pendingItemId: null });
  }
}

/** Change a line's quantity; 0 removes the line. */
export async function updateLineQuantity(lineItemId: string, quantity: number): Promise<void> {
  await run(() => (quantity < 1 ? apiRemove(lineItemId) : apiUpdate(lineItemId, quantity)));
}

export async function removeCartLine(lineItemId: string): Promise<void> {
  await run(() => apiRemove(lineItemId));
}

/** Apply a coupon code; rejects, with `error` set, when the code is unknown, expired or not applicable. */
export async function applyCartCoupon(code: string): Promise<void> {
  if (!code.trim()) return;
  await run(() => apiApplyCoupon(code));
}

export async function removeCartCoupon(): Promise<void> {
  await run(() => apiRemoveCoupon());
}

/** Navigate the document to the Wix-hosted checkout of the current cart. Rejects, with `error` set, when it cannot start. */
export async function goToCheckout(options: CheckoutOptions = {}): Promise<void> {
  setState({ busy: true, error: null });
  try {
    window.location.href = await checkoutUrl(options);
  } catch (e) {
    setState({ busy: false, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
