// The browser side of a server-priced purchase: ask this site's endpoint for a cart of the lines
// its server priced, then for that cart's hosted checkout. The cart is its own, apart from the
// visitor's current cart, and goes straight to checkout.
import { checkoutUrlForCart, type CheckoutOptions } from "./ecom-cart";

/**
 * The hosted checkout URL for one server-priced purchase. `kind` names a function of
 * custom-pricing.ts; `input` is the buyer's choices. Navigate the full document to the result.
 * Throws the endpoint's message when it refuses the input.
 */
export async function customCheckoutUrl(kind: string, input: unknown, options: CheckoutOptions = {}): Promise<string> {
  const res = await fetch("/api/ecom/custom-checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, input }),
  });
  const data = (await res.json().catch(() => ({}))) as { cartId?: string; error?: string };
  if (!res.ok || !data.cartId) throw new Error(data.error || "Checkout couldn't start.");
  return checkoutUrlForCart(data.cartId, options);
}
