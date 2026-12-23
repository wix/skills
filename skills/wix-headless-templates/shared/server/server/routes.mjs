import { renderPage } from "./document.mjs";

/**
 * @typedef {object} RouteContext
 * @property {Request} request Incoming Web Request, including headers and body.
 * @property {URL} url Public request URL as the visitor sees it, including query parameters.
 * @property {Record<string, string>} params Decoded path parameters, keyed by name.
 * @property {import("./wix/session.mjs").Session} session Current Wix visitor or member.
 * @property {Record<string, string>} env The server's environment: WIX_CLIENT_ID and, for a
 *   privileged call, WIX_CLIENT_SECRET. Never sent to the browser.
 */

/**
 * A page or endpoint. GET routes also answer HEAD.
 * @typedef {object} Route
 * @property {string} path URLPattern pathname, e.g. `/items/:slug`.
 * @property {string} method HTTP method.
 * @property {(context: RouteContext) => Response | Promise<Response>} handler
 */

/**
 * Wix answers these paths on the site's address itself, so a route under them is never reached:
 * `/checkout`, `/_api`, `/__ecom`, `/__auth` and everything below them. Name a checkout endpoint
 * `/cart/checkout`, not `/checkout`.
 *
 * An optional `export function notFound(context)` renders the site's own 404 page.
 */

/** @type {Route[]} Public pages also belong in client/_wix/pages.json. */
export const routes = [
  {
    path: "/",
    method: "GET",
    handler: (context) => renderPage(context, { pageName: "Home", body: "" }),
  },
];
