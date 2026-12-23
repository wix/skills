// The Wix checkout inside an iframe on the site's own page, warmed up while the visitor is still
// choosing and opened on the click — one for the page, shared by every flow that ends in the Wix
// checkout (a store cart, a booking, a rental, a restaurant order, a donation) and by the SDK
// transport and its REST twin. The stores call this; pages do not. Copy as-is.
//
// The checkout embeds only when it is served from this page's host (a site on Wix hosting, or on
// a domain connected to it): the buyer's session reaches the iframe there. Anywhere else, and
// whenever the iframe cannot show the checkout, the buyer goes to the full-page checkout.
// docs: https://www.npmjs.com/package/@wix/headless-embedded-checkout
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md

export interface EmbeddedCheckoutSdk {
  preload(): void;
  open(checkoutId: string): void;
  reset(): void;
  destroy(): void;
}

/** What a flow tells the checkout: where an order returns, and what to run when the buyer closes it. */
export interface CheckoutFlow {
  /** The page an order returns to, with `?orderId=`. Default: the site's thank-you page. */
  thankYouUrl?: string;
  /** Called when the checkout closes. */
  onClosed?: () => void;
}

interface RedirectSessionResult {
  redirectSession?: { fullUrl?: string };
}

export interface EmbeddedCheckoutHostOptions {
  /** `createEmbeddedCheckout` of @wix/headless-embedded-checkout. */
  create: (options: {
    container: HTMLElement;
    wixClient: { redirects: { createRedirectSession: (request: Record<string, unknown>) => Promise<RedirectSessionResult> } };
    returnUrls: { continueShoppingUrl: string; cartPageUrl: string; thankYouPageUrl: string };
    onClose?: () => void;
  }) => EmbeddedCheckoutSdk;
  /** Create Redirect Session on this transport. */
  createRedirectSession: (request: Record<string, unknown>) => Promise<RedirectSessionResult>;
  /** The site's thank-you page on this stack, where an order returns with `?orderId=`; a function is read at each use. */
  thankYouPath: string | (() => string);
}

export interface EmbeddedCheckoutHost {
  /** Mount the hidden iframe and start the warm-up. Browser only; a second call for the same thank-you page does nothing. */
  warm(flow?: CheckoutFlow): void;
  /** Open the checkout for a checkout id (a cart's id is one). False while the checkout does not embed here: redirect instead. */
  open(checkoutId: string, flow?: CheckoutFlow): boolean;
  /** The site's thank-you page, where an order returns from the embedded and the full-page checkout alike. */
  thankYouUrl(): string;
  /** Call after every change to a cart the checkout has shown, so the next open shows the changed cart. */
  cartChanged(): void;
}

const CONTAINER_ID = "wix-checkout";
const STYLE_ID = "wix-checkout-style";
// Full screen and laid out while hidden: the iframe warms up only when it has a box, and the
// payment dialogs it draws need the whole viewport.
const STYLE =
  `#${CONTAINER_ID}{position:fixed;inset:0;z-index:2147483000;background:#fff;opacity:0;pointer-events:none}` +
  `#${CONTAINER_ID}[data-checkout-open="true"]{opacity:1;pointer-events:auto}`;

function onThisHost(url: string | undefined): boolean {
  try {
    return new URL(url ?? "").host === window.location.host;
  } catch {
    return false;
  }
}

export function embeddedCheckoutHost(options: EmbeddedCheckoutHostOptions): EmbeddedCheckoutHost {
  let checkout: EmbeddedCheckoutSdk | null = null;
  /** The thank-you page the mounted checkout returns to; another one needs a new checkout. */
  let returnsTo: string | null = null;
  /** The id the iframe has loaded: a change to that cart needs a reset before the next open. */
  let shownId: string | null = null;
  let closed: (() => void) | undefined;
  /** True once a warm-up session came back on this page's host. */
  let embeds = false;

  const siteThankYouUrl = () => `${typeof window !== "undefined" ? window.location.origin : ""}${typeof options.thankYouPath === "function" ? options.thankYouPath() : options.thankYouPath}`;

  // A warm-up session on another host is refused: the iframe stays empty and open() answers false.
  async function createRedirectSession(request: Record<string, unknown>): Promise<RedirectSessionResult> {
    const result = await options.createRedirectSession(request);
    if ("ecomCheckoutPreload" in request) {
      embeds = onThisHost(result?.redirectSession?.fullUrl);
      if (!embeds) throw new Error("The checkout is served from another host.");
    }
    return result;
  }

  function mount(thankYouUrl: string): void {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    // The return URLs are fixed when the checkout is created: a flow with another thank-you page
    // replaces the checkout and warms the new one up.
    checkout?.destroy();
    document.getElementById(CONTAINER_ID)?.remove();
    const container = document.createElement("div");
    container.id = CONTAINER_ID;
    document.body.appendChild(container);
    embeds = false;
    shownId = null;
    returnsTo = thankYouUrl;
    checkout = options.create({
      container,
      wixClient: { redirects: { createRedirectSession } },
      returnUrls: {
        continueShoppingUrl: `${window.location.origin}/`,
        // The page the buyer is on: the checkout's link back to the cart closes the iframe here.
        cartPageUrl: window.location.href,
        thankYouPageUrl: `${thankYouUrl}${thankYouUrl.includes("?") ? "&" : "?"}orderId={orderId}`,
      },
      onClose: () => closed?.(),
    });
    checkout.preload();
  }

  return {
    warm(flow = {}) {
      if (typeof window === "undefined") return;
      const thankYouUrl = flow.thankYouUrl ?? siteThankYouUrl();
      if (flow.onClosed) closed = flow.onClosed;
      if (!checkout || returnsTo !== thankYouUrl) mount(thankYouUrl);
    },
    open(checkoutId, flow = {}) {
      if (typeof window === "undefined") return false;
      const thankYouUrl = flow.thankYouUrl ?? siteThankYouUrl();
      // Warmed up for another flow's thank-you page (or not at all): warm up for this one and
      // let this click take the full-page checkout.
      if (!checkout || returnsTo !== thankYouUrl) {
        if (flow.onClosed) closed = flow.onClosed;
        mount(thankYouUrl);
        return false;
      }
      if (!embeds) return false;
      if (flow.onClosed) closed = flow.onClosed;
      checkout.open(checkoutId);
      shownId = checkoutId;
      return true;
    },
    thankYouUrl: siteThankYouUrl,
    cartChanged() {
      if (!checkout || !shownId) return;
      shownId = null;
      checkout.reset();
    },
  };
}
