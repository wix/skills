// The auth seam of the shipped data layer on the server: the same exports as the browser's
// client.js, with every call sent through the session of the request being handled. A route
// handler calls a data-layer function (`fetchProductBySlug(slug)`), and the function calls Wix as
// that request's visitor or member. One process serves every visitor, so nothing here holds a
// token of its own.
import { currentSession } from "./context.mjs";
import { WixApiError } from "./session.mjs";

export { WixApiError };

export const WIX_API_BASE = "https://www.wixapis.com";

/**
 * @typedef {object} Tokens
 * @property {string} accessToken
 * @property {string} refreshToken
 * @property {number} expiresAt Epoch milliseconds.
 * @property {"visitor" | "member"} [role]
 */

/**
 * Call a Wix API-relative path as the current visitor or member.
 * @param {string} path API-relative path, e.g. `/stores/v3/products/query`.
 * @param {{method?: string, body?: unknown, query?: Record<string, string | readonly string[]>}} [options]
 * @returns {Promise<any>} The parsed JSON response, or null for an empty one.
 * @throws {WixApiError} On a non-2xx response, including 404.
 */
export function wixRequest(path, options = {}) {
  return currentSession().request(path, options);
}

/** @returns {Tokens | null} The token set of the current request's session. */
export function loadTokens() {
  return currentSession().tokens();
}

/**
 * Adopt a token set, a member's after a login: the rest of this request and the session cookie
 * carry it.
 * @param {Tokens} tokens
 */
export function setTokens(tokens) {
  currentSession().adopt(tokens);
}

/** Drop the current identity. The next call starts a new visitor session. */
export function clearTokens() {
  currentSession().clear();
}

/**
 * Exchange an OAuth grant for tokens as this site's client.
 * @param {Record<string, string>} body Grant fields.
 * @param {"visitor" | "member"} [role]
 * @returns {Promise<Tokens>}
 */
export function mintTokens(body, role = "visitor") {
  return currentSession().mint(body, role);
}

/** @returns {Promise<string>} A valid access token of the current session. */
export function accessToken() {
  return currentSession().accessToken();
}
