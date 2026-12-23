// The embedded checkout over REST — the twin of app/wix/embedded-checkout/embedded-checkout.ts.
// Same exports; the rules from embedded-checkout-core (the SAME file the SDK transport uses).
// ./embedded-checkout-sdk.js is @wix/headless-embedded-checkout as one file, for a site with no
// bundler.
// POST /headless/v1/redirect-session  { ecomCheckoutPreload: {}, callbacks, preferences }
import { wixRequest } from "../../../rest/client.js";
import { embeddedCheckoutHost, type EmbeddedCheckoutHostOptions } from "../app/wix/embedded-checkout/embedded-checkout-core.js";
import { createEmbeddedCheckout } from "./embedded-checkout-sdk.js";

export type { CheckoutFlow } from "../app/wix/embedded-checkout/embedded-checkout-core.js";

/** The site's thank-you page: an order returns here with `?orderId=`. */
const THANK_YOU_PATH = "/thank-you.html";

const host = embeddedCheckoutHost({
  create: createEmbeddedCheckout as unknown as EmbeddedCheckoutHostOptions["create"],
  createRedirectSession: (request) => wixRequest("/headless/v1/redirect-session", { body: request }),
  thankYouPath: THANK_YOU_PATH,
});

export const warmCheckout = host.warm;
export const openCheckout = host.open;
export const checkoutCartChanged = host.cartChanged;
export const checkoutThankYouUrl = host.thankYouUrl;
