// The cart, the hosted checkout and the order read (Wix eCom Cart V2) over REST: the twin of
// app/wix/ecom/ecom-cart.ts. Same exports, same DTOs; rules and mappers from ecom-core (the same
// file the SDK transport uses). Every call runs with the visitor token: the cart is the token's
// (../../shared/rest/client). In Cart V2 the cart is the checkout, so its id is the id the redirect
// session takes. Failures throw buyer copy (cartErrorMessage).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/add-line-items-to-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/estimate-current-cart.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/get-order.md
import { WixApiError, wixRequest } from "../../shared/rest/client.js";
import { imgSrc } from "../../shared/rest/media.js";
import { fetchItemsById } from "./ecom-catalog.js";
import {
  DEFAULT_COLLECTION, EMPTY_TOTALS, addBody, assertAdded, assertCheckoutable, cartErrorMessage, linesMissingImages,
  rawId, redirectBody, redirectUrl, summaryTotals, toCart, toReceipt, type Raw,
} from "../app/wix/ecom/ecom-core.js";
import type { Cart, CheckoutPaths, OrderReceipt } from "../app/wix/ecom/types.js";

const CART = "/ecom/v2/carts/current";

export interface CheckoutOptions {
  /** The site's public https origin (default: window.location.origin; call from the browser). */
  origin?: string;
  /** Where the hosted checkout returns to; a static site passes its file paths. */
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
  // POST /ecom/v2/carts/current/estimate  { calculateTax, calculateAdditionalFees }  → { cart, summary: { priceSummary, additionalFees, taxSummary } }
  if (!raw?.lineItems?.length) return toCart(raw, EMPTY_TOTALS, imgSrc);
  let totals = EMPTY_TOTALS;
  try {
    totals = summaryTotals(await wixRequest<Raw>(`${CART}/estimate`, { body: { calculateTax: true, calculateAdditionalFees: true } }), raw);
  } catch {
    /* the cart is valid without the estimate */
  }
  const cart = toCart(raw, totals, imgSrc);
  await fillLineImages(cart, raw.lineItems as Raw[]);
  return cart;
}

// GET /ecom/v2/carts/current: a 404 means the visitor has no cart yet.
async function getCurrentCartRaw(): Promise<Raw | null> {
  try {
    return (await wixRequest<Raw>(CART, { method: "GET" }))?.cart ?? null;
  } catch (e) {
    if (e instanceof WixApiError && e.status === 404) return null;
    throw e;
  }
}

/** The visitor's current cart; an empty Cart (not an error) before the first add. */
export async function fetchCart(): Promise<Cart> {
  try {
    return await readCart(await getCurrentCartRaw());
  } catch {
    return toCart(null, EMPTY_TOTALS, imgSrc);
  }
}

/**
 * Add a catalog item to the current cart. Wix refuses a quantity over the item's stock.
 * POST /ecom/v2/carts/current/add-line-items  { catalogItems: [{ quantity, catalogReference: { appId, catalogItemId, options: { collectionId } } }] }
 */
export async function addToCart(itemId: string, quantity = 1, collectionId: string = DEFAULT_COLLECTION): Promise<Cart> {
  return loud(async () => {
    const res = await wixRequest<Raw>(`${CART}/add-line-items`, { body: addBody(itemId, quantity, collectionId) });
    assertAdded(res?.cart, itemId);
    return readCart(res?.cart ?? null);
  });
}

/**
 * Change a line's quantity. `lineItemId` is CartLine.lineItemId, never the item id.
 * POST /ecom/v2/carts/current/update-line-items  { lineItems: [{ lineItemId, quantity: { newQuantity } }] }
 */
export async function updateQuantity(lineItemId: string, quantity: number): Promise<Cart> {
  return loud(async () => {
    const res = await wixRequest<Raw>(`${CART}/update-line-items`, { body: { lineItems: [{ lineItemId, quantity: { newQuantity: quantity } }] } });
    return readCart(res?.cart ?? null);
  });
}

/** Remove a line by CartLine.lineItemId.  POST /ecom/v2/carts/current/remove-line-items  { lineItemIds } */
export async function removeLine(lineItemId: string): Promise<Cart> {
  return loud(async () => {
    const res = await wixRequest<Raw>(`${CART}/remove-line-items`, { body: { lineItemIds: [lineItemId] } });
    return readCart(res?.cart ?? null);
  });
}

/**
 * Apply a coupon code (one per cart); throws buyer copy for a code that is unknown, expired or not applicable.
 * POST /ecom/v2/carts/current/add-coupon  { coupon: { code } }
 */
export async function applyCoupon(code: string): Promise<Cart> {
  return loud(async () => {
    const res = await wixRequest<Raw>(`${CART}/add-coupon`, { body: { coupon: { code: code.trim() } } });
    return readCart(res?.cart ?? null);
  });
}

/** Remove the applied coupon (nothing happens when none is applied).  POST /ecom/v2/carts/current/remove-coupon  { couponId } */
export async function removeCoupon(): Promise<Cart> {
  return loud(async () => {
    const current = await getCurrentCartRaw();
    const couponId = rawId((current?.coupons ?? [])[0]);
    if (!couponId) return readCart(current);
    const res = await wixRequest<Raw>(`${CART}/remove-coupon`, { body: { couponId } });
    return readCart(res?.cart ?? null);
  });
}

const siteOrigin = (origin?: string): string => origin ?? (typeof window !== "undefined" ? window.location.origin : "");

/**
 * The hosted checkout URL of a cart by id. Navigate the full document to it. `origin` is the
 * site's public https origin, listed on the OAuth app's allowed domains.
 * POST /headless/v1/redirect-session  { ecomCheckout: { checkoutId }, callbacks: { postFlowUrl, thankYouPageUrl } }  → { redirectSession: { fullUrl } }
 */
export async function checkoutUrlForCart(cartId: string, { origin, paths }: CheckoutOptions = {}): Promise<string> {
  return redirectUrl(await wixRequest<Raw>("/headless/v1/redirect-session", { body: redirectBody(cartId, siteOrigin(origin), paths) }));
}

/** The hosted checkout URL of the current cart. Throws buyer copy on an empty cart or an unavailable line. */
export async function checkoutUrl(options: CheckoutOptions = {}): Promise<string> {
  const raw = await getCurrentCartRaw();
  assertCheckoutable(raw);
  return checkoutUrlForCart(rawId(raw), options);
}

/**
 * The order behind a completed checkout, for the thank-you page; null when it cannot be read.
 * GET /ecom/v1/orders/{id}  → { order }
 */
export async function fetchOrderReceipt(orderId: string): Promise<OrderReceipt | null> {
  if (!orderId) return null;
  try {
    const res = await wixRequest<Raw>(`/ecom/v1/orders/${encodeURIComponent(orderId)}`, { method: "GET" });
    return res?.order ? toReceipt(res.order) : null;
  } catch {
    return null;
  }
}
