// The auth seam of the shipped data layer in the browser of a server site: the same exports as the
// static client (shared/rest/client.ts), so every module in js/wix/ runs on it unchanged. The
// difference is where the tokens live. The server starts the session and keeps it in the
// wixSession cookie, which this module reads, renews and, after an in-page login, replaces. Server
// and browser are one visitor or member with one cart. A page the server rendered always carries
// the cookie; this module never starts a visitor of its own.

const WIX_API_ORIGIN = "https://www.wixapis.com";
const SESSION_COOKIE_NAME = "wixSession";
const ACCESS_TOKEN_REFRESH_MARGIN_SECONDS = 60;

/** @type {Promise<SessionCookie> | null} Shared by concurrent calls so the token refreshes once. */
let refreshInFlight = null;

/**
 * The wixSession cookie written by the server, in the @wix/astro format.
 * @typedef {object} SessionCookie
 * @property {string} clientId Wix OAuth client ID.
 * @property {{accessToken: {value: string, expiresAt: number}, refreshToken: {value: string, role: string}}} tokens
 */

/**
 * @typedef {object} RequestOptions
 * @property {string} [method] HTTP method (defaults to POST).
 * @property {unknown} [body] JSON payload.
 * @property {Record<string, string | string[]>} [query] Query parameters, including repeated values.
 */

/** A non-2xx Wix response, including 404. Callers that treat 404 as "not found" catch it. */
export class WixApiError extends Error {
  /**
   * @param {string} message Wix's message, or the method, path and status.
   * @param {number} status HTTP status.
   * @param {string} [code] `details.applicationError.code`, for callers that map error codes.
   * @param {Record<string, any>} [details] The response's `details` as Wix sent them.
   */
  constructor(message, status, code, details) {
    super(message);
    this.name = "WixApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Call a Wix API-relative path from the browser as the current visitor or member.
 * @param {string} path API-relative path, e.g. `/stores/v3/products/query`.
 * @param {RequestOptions} [options]
 * @returns {Promise<any>} The parsed JSON response, or null for an empty response.
 * @throws {WixApiError} On a non-2xx response.
 */
export async function wixRequest(path, { method = "POST", body, query } = {}) {
  const url = buildWixApiUrl(path, query);
  const accessToken = await getAccessToken();

  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: accessToken },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await toWixApiError(response, method, url);
  }

  const text = await response.text();

  return text ? JSON.parse(text) : null;
}

/**
 * @param {Response} response A non-2xx Wix response.
 * @param {string} method
 * @param {URL} url
 */
async function toWixApiError(response, method, url) {
  const errorBody = await response.json().catch(() => null);
  const fallbackMessage = `${method} ${url.pathname} failed (${response.status}).`;

  return new WixApiError(
    errorBody?.message || fallbackMessage,
    response.status,
    errorBody?.details?.applicationError?.code,
    errorBody?.details,
  );
}

/** Wix's API origin, as the static client exports it. */
export const WIX_API_BASE = WIX_API_ORIGIN;

/**
 * The session's token set in the shape the data layer uses, or null when the page has no session.
 * @returns {{accessToken: string, refreshToken: string, expiresAt: number, role: "visitor" | "member"} | null}
 */
export function loadTokens() {
  const session = readSessionCookie();
  if (!session?.tokens?.accessToken) {
    return null;
  }

  const { accessToken, refreshToken } = session.tokens;

  return {
    accessToken: accessToken.value,
    refreshToken: refreshToken?.value ?? "",
    expiresAt: accessToken.expiresAt * 1000,
    role: refreshToken?.role === "member" ? "member" : "visitor",
  };
}

/**
 * Adopt a token set, a member's after an in-page login: this page's next call and the server's
 * next render run as that identity.
 * @param {{accessToken: string, refreshToken: string, expiresAt: number, role?: "visitor" | "member"}} tokens
 */
export function setTokens(tokens) {
  writeSessionCookie({
    clientId: requireSession().clientId,
    tokens: {
      accessToken: { value: tokens.accessToken, expiresAt: Math.floor(tokens.expiresAt / 1000) },
      refreshToken: { value: tokens.refreshToken ?? "", role: tokens.role ?? "visitor" },
    },
  });
}

/** Drop the current identity (logout): the next call, here or on the server, starts a new visitor. */
export function clearTokens() {
  setTokens({ accessToken: "", refreshToken: "", expiresAt: 0, role: "visitor" });
}

/**
 * Exchange an OAuth grant for tokens as this site's client.
 * @param {Record<string, string>} body Grant fields, e.g. `{ grantType: "authorization_code", code, codeVerifier }`.
 * @param {"visitor" | "member"} [role]
 */
export async function mintTokens(body, role = "visitor") {
  const response = await fetch(new URL("/oauth2/token", WIX_API_ORIGIN), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: requireSession().clientId, ...body }),
  });
  if (!response.ok) {
    throw new Error(`Wix auth failed (${response.status}).`);
  }

  const { access_token, refresh_token, expires_in } = await response.json();

  return {
    accessToken: access_token,
    refreshToken: refresh_token ?? "",
    expiresAt: Date.now() + expires_in * 1000,
    role,
  };
}

/** A valid access token: the cookie's, renewed when it is about to expire. */
export function accessToken() {
  return getAccessToken();
}

function requireSession() {
  const session = readSessionCookie();
  if (!session?.clientId) {
    throw new Error("No Wix session. Load a server-rendered page first.");
  }

  return session;
}

async function getAccessToken() {
  const session = requireSession();

  const { accessToken: current } = session.tokens;
  if (current.value && !isExpiring(current.expiresAt)) {
    return current.value;
  }

  const refreshedSession = await refreshSession(session);

  return refreshedSession.tokens.accessToken.value;
}

/** @param {number} expiresAt Epoch seconds. */
function isExpiring(expiresAt) {
  const nowSeconds = Math.floor(Date.now() / 1000);

  return expiresAt <= nowSeconds + ACCESS_TOKEN_REFRESH_MARGIN_SECONDS;
}

/** @param {SessionCookie} session */
function refreshSession(session) {
  refreshInFlight ??= requestRefreshedSession(session).finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

/**
 * @param {SessionCookie} session
 * @returns {Promise<SessionCookie>}
 */
async function requestRefreshedSession(session) {
  const { clientId, tokens } = session;
  const grant = (body) =>
    fetch(new URL("/oauth2/token", WIX_API_ORIGIN), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, ...body }),
    });

  // A refresh keeps the identity. Without a refresh token, or when Wix rejects it, the session
  // continues as a new visitor, as the server does.
  let role = tokens.refreshToken?.role ?? "visitor";
  let response = tokens.refreshToken?.value
    ? await grant({ grantType: "refresh_token", refreshToken: tokens.refreshToken.value })
    : null;
  if (!response?.ok) {
    role = "visitor";
    response = await grant({ grantType: "anonymous" });
  }
  if (!response.ok) {
    throw new Error(`Wix token refresh failed (${response.status}). Reload the page.`);
  }

  const { access_token, refresh_token, expires_in } = await response.json();
  const refreshedSession = {
    clientId,
    tokens: {
      accessToken: {
        value: access_token,
        expiresAt: Math.floor(Date.now() / 1000) + expires_in,
      },
      refreshToken: {
        value: refresh_token ?? (role === "member" ? tokens.refreshToken.value : ""),
        role,
      },
    },
  };

  writeSessionCookie(refreshedSession);

  return refreshedSession;
}

/** @returns {SessionCookie | null} */
function readSessionCookie() {
  const prefix = `${SESSION_COOKIE_NAME}=`;
  const cookie = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  try {
    return JSON.parse(decodeURIComponent(cookie?.slice(prefix.length) ?? ""));
  } catch {
    return null;
  }
}

/** @param {SessionCookie} session Same attributes as the server so it replaces the same cookie. */
function writeSessionCookie(session) {
  const cookieValue = encodeURIComponent(JSON.stringify(session));

  document.cookie = `${SESSION_COOKIE_NAME}=${cookieValue}; Path=/; Secure; SameSite=Lax`;
}

/**
 * @param {string} path API-relative path.
 * @param {RequestOptions["query"]} [query]
 */
function buildWixApiUrl(path, query = {}) {
  const url = new URL(path, WIX_API_ORIGIN);
  if (!path.startsWith("/") || url.origin !== WIX_API_ORIGIN) {
    throw new Error("Expected a Wix API-relative path.");
  }

  for (const [name, value] of toQueryEntries(query)) {
    url.searchParams.append(name, value);
  }

  return url;
}

/** @param {RequestOptions["query"]} query Single or repeated values per name. */
function toQueryEntries(query) {
  return Object.entries(query).flatMap(([name, values]) =>
    [values]
      .flat()
      .filter((value) => value != null)
      .map((value) => [name, String(value)]),
  );
}
