// The cart, the hosted checkout and the order read (Wix eCom Cart V2) over the SDK. Rules and
// mappers are in ./ecom-core (shared with the REST twin in templates/ecom/rest/); this file is the
// transport only. The cart is the visitor's current cart; in Cart V2 the cart is the checkout, so
// its id is the id the redirect session takes. Failures throw buyer copy (cartErrorMessage).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/add-line-items-to-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/estimate-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/get-order.md
import { currentCartV2, orders as ordersModule } from "@wix/ecom";
import { redirects as redirectsModule } from "@wix/redirects";
import { wixModule } from "../sdk";
import { imgSrc } from "../media";
import { fetchItemsById } from "./ecom-catalog";
import {
  DEFAULT_COLLECTION, EMPTY_TOTALS, addBody, assertAdded, assertCheckoutable, cartErrorMessage, linesMissingImages,
  rawId, redirectBody, redirectUrl, summaryTotals, toCart, toReceipt, type Raw,
} from "./ecom-core";
import type { Cart, CheckoutPaths, OrderReceipt } from "./types";

const cartApi = wixModule(currentCartV2);
const ordersApi = wixModule(ordersModule);
const redirects = wixModule(redirectsModule);

export interface CheckoutOptions {
  /** The site's public https origin (default: window.location.origin; call from the browser). */
  origin?: string;
  /** Where the hosted checkout returns to; the defaults are the Astro routes. */
  paths?: CheckoutPaths;
}

async function loud<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (e) {
    throw new Error(cartErrorMessage(e));
  }
}

// A line whose image the cart did not return takes its item's image from the collection.
async function fillLineImages(cart: Cart, raws: Raw[]): Promise<void> {
  for (const [collectionId, byItem] of linesMissingImages(cart, raws)) {
    try {
      for (const item of await fetchItemsById([...byItem.keys()], collectionId)) {
        for (const i of byItem.get(item.id) ?? []) cart.lines[i].imageUrl = item.imageUrl;
      }
    } catch {
      /* the cart is correct without images */
    }
  }
}

async function readCart(raw: Raw | null): Promise<Cart> {
  // Estimate only a cart with lines: the endpoint answers 404 on an empty one.
  if (!raw?.lineItems?.length) return toCart(raw, EMPTY_TOTALS, imgSrc);
  let totals = EMPTY_TOTALS;
  try {
    totals = summaryTotals(await cartApi.estimateCurrentCart({ calculateTax: true, calculateAdditionalFees: true }), raw);
  } catch {
    /* the cart is valid without the estimate */
  }
  const cart = toCart(raw, totals, imgSrc);
  await fillLineImages(cart, raw.lineItems as Raw[]);
  return cart;
}

/** The visitor's current cart; an empty Cart (not an error) before the first add. */
export async function fetchCart(): Promise<Cart> {
  try {
    const { cart } = await cartApi.getCurrentCart();
    return readCart(cart as Raw);
  } catch {
    return toCart(null, EMPTY_TOTALS, imgSrc);
  }
}

/** Add a catalog item to the current cart. Wix refuses a quantity over the item's stock. */
export async function addToCart(itemId: string, quantity = 1, collectionId: string = DEFAULT_COLLECTION): Promise<Cart> {
  return loud(async () => {
    const { cart } = await cartApi.addLineItemsToCurrentCart(addBody(itemId, quantity, collectionId) as any);
    assertAdded(cart as Raw, itemId);
    return readCart(cart as Raw);
  });
}

/** Change a line's quantity. `lineItemId` is CartLine.lineItemId, never the item id. */
export async function updateQuantity(lineItemId: string, quantity: number): Promise<Cart> {
  return loud(async () => {
    const { cart } = await cartApi.updateLineItemsInCurrentCart({ lineItems: [{ lineItemId, quantity: { newQuantity: quantity } }] });
    return readCart(cart as Raw);
  });
}

/** Remove a line by CartLine.lineItemId. */
export async function removeLine(lineItemId: string): Promise<Cart> {
  return loud(async () => {
    const { cart } = await cartApi.removeLineItemsFromCurrentCart([lineItemId]);
    return readCart(cart as Raw);
  });
}

/** Apply a coupon code (one per cart); throws buyer copy for a code that is unknown, expired or not applicable. */
export async function applyCoupon(code: string): Promise<Cart> {
  return loud(async () => {
    const { cart } = await cartApi.addCouponToCurrentCart({ code: code.trim() });
    return readCart(cart as Raw);
  });
}

/** Remove the applied coupon (nothing happens when none is applied). */
export async function removeCoupon(): Promise<Cart> {
  return loud(async () => {
    const current = (await cartApi.getCurrentCart()).cart as Raw;
    const couponId = rawId((current?.coupons ?? [])[0]);
    if (!couponId) return readCart(current);
    const { cart } = await cartApi.removeCouponFromCurrentCart(couponId);
    return readCart(cart as Raw);
  });
}

const siteOrigin = (origin?: string): string => origin ?? (typeof window !== "undefined" ? window.location.origin : "");

/** The hosted checkout URL of a cart by id (the current cart, or one a server created). Navigate the full document to it. */
export async function checkoutUrlForCart(cartId: string, { origin, paths }: CheckoutOptions = {}): Promise<string> {
  return redirectUrl(await redirects.createRedirectSession(redirectBody(cartId, siteOrigin(origin), paths) as any));
}

/** The hosted checkout URL of the current cart. Throws buyer copy on an empty cart or an unavailable line. */
export async function checkoutUrl(options: CheckoutOptions = {}): Promise<string> {
  let raw: Raw | null = null;
  try {
    raw = (await cartApi.getCurrentCart()).cart as Raw;
  } catch {
    /* no cart yet */
  }
  assertCheckoutable(raw);
  return checkoutUrlForCart(rawId(raw), options);
}

/** The order behind a completed checkout, for the thank-you page; null when it cannot be read. */
export async function fetchOrderReceipt(orderId: string): Promise<OrderReceipt | null> {
  if (!orderId) return null;
  try {
    const order: Raw = await ordersApi.getOrder(orderId);
    return order ? toReceipt(order) : null;
  } catch {
    return null;
  }
}
