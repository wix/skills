// POST /api/ecom/custom-checkout  { kind, input }  → { cartId }
//
// Creates a cart of server-priced lines (custom items). A visitor may not add a custom item: the
// call needs Manage eCommerce admin permission, so this endpoint makes it with the project's own
// app permission (auth.elevate). The browser never sends a price: the request names a kind and
// the buyer's choices, and src/wix/ecom/custom-pricing.ts computes the lines. The cart is created
// with open access, so the visitor who opens it owns it; the browser then asks for its hosted
// checkout (src/wix/ecom/custom-checkout.ts).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/create-cart.md
import type { APIRoute } from "astro";
import { auth } from "@wix/essentials";
import { cartV2 } from "@wix/ecom";
import { cartIdOf, customCartBody, type Raw } from "../../../wix/ecom/ecom-core";
import { QUOTES } from "../../../wix/ecom/custom-pricing";

const elevatedCreateCart = auth.elevate(cartV2.createCart);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const POST: APIRoute = async ({ request }) => {
  let body: { kind?: unknown; input?: unknown };
  try {
    body = (await request.json()) as { kind?: unknown; input?: unknown };
  } catch {
    return json({ error: "Expected JSON" }, 400);
  }
  const quote = typeof body.kind === "string" && Object.hasOwn(QUOTES, body.kind) ? QUOTES[body.kind] : null;
  if (!quote) return json({ error: "Unknown kind" }, 404);

  let cart: Raw;
  try {
    const priced = await quote(body.input);
    if (!priced) return json({ error: "This request can't be priced" }, 422);
    cart = customCartBody(priced.lines, priced.catalog);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "This request can't be priced" }, 422);
  }

  try {
    return json({ cartId: cartIdOf(await elevatedCreateCart(cart as any)) });
  } catch (e) {
    console.error("custom-checkout: create cart failed", e);
    return json({ error: "The cart couldn't be created" }, 502);
  }
};
