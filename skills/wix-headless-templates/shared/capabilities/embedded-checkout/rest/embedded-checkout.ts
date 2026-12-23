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

// A site without that page returns an order to its home page.
let thankYouPath = "/";
const thankYouPageChecked: Promise<void> =
  typeof window === "undefined"
    ? Promise.resolve()
    : fetch(THANK_YOU_PATH, { method: "HEAD" })
        .then((response) => {
          if (response.ok) thankYouPath = THANK_YOU_PATH;
        })
        .catch(() => {});

const host = embeddedCheckoutHost({
  create: createEmbeddedCheckout as unknown as EmbeddedCheckoutHostOptions["create"],
  createRedirectSession: (request) => wixRequest("/headless/v1/redirect-session", { body: request }),
  thankYouPath: () => thankYouPath,
});

export const warmCheckout: typeof host.warm = (flow) => {
  void thankYouPageChecked.then(() => host.warm(flow));
};
export const openCheckout = host.open;
export const checkoutCartChanged = host.cartChanged;
export const checkoutThankYouUrl = host.thankYouUrl;
