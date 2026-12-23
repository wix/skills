// The embedded checkout over the SDK — the transport only; the rules live in
// ./embedded-checkout-core (shared with the REST twin in capabilities/embedded-checkout/rest/).
// Copy as-is.
import { createEmbeddedCheckout } from "@wix/headless-embedded-checkout";
import { createClient } from "@wix/sdk";
import { redirects as redirectsModule } from "@wix/redirects";
import { WIX_CLIENT_ID } from "../config";
import { wixAuth, wixModule } from "../sdk";
import { embeddedCheckoutHost, type CheckoutFlow, type EmbeddedCheckoutHostOptions } from "./embedded-checkout-core";

export type { CheckoutFlow } from "./embedded-checkout-core";

// The site's thank-you page, where an order returns with `?orderId=`: the shipped page on Astro;
// the home page with a manual client, whose routes are the app's own.
const THANK_YOU_PATH = WIX_CLIENT_ID === null ? "/thank-you" : "/";

const redirects = wixModule(redirectsModule);

const host = embeddedCheckoutHost({
  create: createEmbeddedCheckout as unknown as EmbeddedCheckoutHostOptions["create"],
  createRedirectSession: (request) => redirects.createRedirectSession(request as never),
  thankYouPath: THANK_YOU_PATH,
});

// The embedded checkout asks Payments about the site's express methods through the Wix context.
// Ambient auth provides it; a manual client is set as the context here, on the shared auth.
let contextSet = false;
function setWixContext(): void {
  const auth = wixAuth();
  if (contextSet || !auth) return;
  contextSet = true;
  createClient({ auth }).enableContext("global");
}

export function warmCheckout(flow?: CheckoutFlow): void {
  if (typeof window === "undefined") return;
  setWixContext();
  host.warm(flow);
}

export function openCheckout(checkoutId: string, flow?: CheckoutFlow): boolean {
  if (typeof window === "undefined") return false;
  setWixContext();
  return host.open(checkoutId, flow);
}

export const checkoutCartChanged = host.cartChanged;
export const checkoutThankYouUrl = host.thankYouUrl;
