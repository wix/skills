const WIX_API_ORIGIN = "https://www.wixapis.com";
const WIX_REQUEST_TIMEOUT_MS = 15_000;
const ACCESS_TOKEN_REFRESH_MARGIN_MS = 60_000;
const REDIRECT_SESSION_PATH = "/redirect-session/v1/redirect-session";

const SESSION_COOKIE_NAME = "wixSession";
const OAUTH_STATE_COOKIE_NAME = "oAuthState";
const OAUTH_STATE_MAX_AGE_SECONDS = 30 * 60;
const MAX_SET_COOKIE_BYTES = 3800;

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
 * @typedef {object} RequestOptions
 * @property {string} [method] HTTP method (defaults to POST).
 * @property {unknown} [body] JSON payload.
 * @property {Record<string, string | string[]>} [query] Query parameters, including repeated values.
 */

/**
 * @typedef {object} SessionTokens
 * @property {string} accessToken Wix access token sent as the Authorization header.
 * @property {string} [refreshToken] Token used to renew the access token.
 * @property {number} accessTokenExpiresAt Epoch milliseconds when the access token expires.
 */

/**
 * @typedef {SessionTokens & {role: "visitor" | "member"}} SessionState
 */

/**
 * PKCE and return details for a login in progress, kept in the HttpOnly oAuthState cookie.
 * @typedef {object} PendingLogin
 * @property {string} state Random value echoed back by Wix to the callback.
 * @property {string} codeVerifier PKCE verifier for the code exchange.
 * @property {string} redirectUri Callback URL sent to Wix; the code exchange must repeat it.
 * @property {string} returnToUrl Same-origin path to return to after login.
 */

/**
 * @typedef {object} LoginOptions
 * @property {string} redirectUri Absolute URL of the OAuth callback route.
 * @property {string} returnToUrl Same-origin path to return to after login.
 * @property {"login" | "none"} prompt `none` signs in silently or returns to the site without a login page.
 * @property {string} [idpConnectionId] Identity provider connection to log in with directly.
 */

/**
 * The current visitor or member.
 *
 * The wixSession cookie is readable by browser scripts so client/wix.mjs can call Wix with the
 * same tokens. It uses the @wix/astro format: `{ clientId, tokens: { accessToken, refreshToken } }`.
 */
export class Session {
  /** @type {SessionState | null} */
  #state;
  /** @type {PendingLogin | null} */
  #pendingLogin;
  #clientId;
  #fetcher;
  #responseCookies;

  /**
   * Restore the session from the request cookies, renewing its access token when needed.
   * @param {Request} request Incoming request carrying the session cookies.
   * @param {Record<string, string>} env Wix client ID.
   * @param {typeof fetch} fetcher Transport for Wix API calls.
   * @param {Map<string, string>} responseCookies Set-Cookie headers for the outgoing response, keyed by cookie name.
   */
  static async open(request, env, fetcher, responseCookies) {
    const clientId = readWixClientId(env);

    const session = new Session({
      state: parseSessionCookie(readCookie(request, SESSION_COOKIE_NAME), clientId),
      pendingLogin: parsePendingLogin(readCookie(request, OAUTH_STATE_COOKIE_NAME)),
      clientId,
      fetcher,
      responseCookies,
    });
    await session.#ensureUsableAccessToken();

    return session;
  }

  constructor({ state, pendingLogin, clientId, fetcher, responseCookies }) {
    this.#state = state;
    this.#pendingLogin = pendingLogin;
    this.#clientId = clientId;
    this.#fetcher = fetcher;
    this.#responseCookies = responseCookies;
  }

  /**
   * The identity the session cookie names. The cookie is readable and writable by browser
   * scripts, so this is a hint for rendering; Wix checks the token on every call.
   * @returns {"visitor" | "member"}
   */
  get role() {
    return this.#state?.role ?? "visitor";
  }

  /** The site's OAuth client ID. */
  get clientId() {
    return this.#clientId;
  }

  /**
   * The current token set, in the shape the shipped REST client uses.
   * @returns {{accessToken: string, refreshToken: string, expiresAt: number, role: "visitor" | "member"} | null}
   */
  tokens() {
    if (!this.#state) {
      return null;
    }

    return {
      accessToken: this.#state.accessToken,
      refreshToken: this.#state.refreshToken ?? "",
      expiresAt: this.#state.accessTokenExpiresAt,
      role: this.#state.role,
    };
  }

  /**
   * Make this token set the session, for this request and in the cookie: a member's after a
   * login that ran on the server.
   * @param {{accessToken: string, refreshToken?: string, expiresAt: number, role?: "visitor" | "member"}} tokens
   */
  adopt(tokens) {
    this.#persist({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: tokens.expiresAt,
      role: tokens.role ?? "visitor",
    });
  }

  /** Drop the identity. The next call starts a new visitor session. */
  clear() {
    this.#state = null;
    this.#setCookie(SESSION_COOKIE_NAME, expiredCookie(SESSION_COOKIE_NAME));
  }

  /**
   * Exchange an OAuth grant for tokens, as this site's client.
   * @param {Record<string, string>} grant Grant fields, e.g. `{ grantType: "authorization_code", code, codeVerifier }`.
   * @param {"visitor" | "member"} [role]
   */
  async mint(grant, role = "visitor") {
    const tokens = await this.#requestTokens(grant);

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? "",
      expiresAt: tokens.accessTokenExpiresAt,
      role,
    };
  }

  /** @returns {Promise<string>} A valid access token, renewed or started anew when needed. */
  async accessToken() {
    await this.#ensureUsableAccessToken();

    return this.#state.accessToken;
  }

  /**
   * Call a Wix API-relative path as the current identity.
   * @param {string} path API-relative path, e.g. `/stores/v3/products/query`.
   * @param {RequestOptions} [options]
   * @throws {WixApiError} On a non-2xx response.
   */
  async request(path, options = {}) {
    await this.#ensureUsableAccessToken();

    return callWixApi({
      fetcher: this.#fetcher,
      accessToken: this.#state.accessToken,
      path,
      ...options,
    });
  }

  /**
   * Start an OAuth login and remember its PKCE details in the oAuthState cookie.
   * @param {LoginOptions} options
   * @returns {Promise<string>} The Wix login page URL to redirect to.
   */
  async startLogin({ redirectUri, returnToUrl, prompt, idpConnectionId }) {
    const codeVerifier = randomBase64Url(32);
    const state = randomBase64Url(16);

    const { redirectSession } = await this.request(REDIRECT_SESSION_PATH, {
      body: {
        auth: {
          authRequest: {
            clientId: this.#clientId,
            redirectUri,
            codeChallenge: await pkceChallenge(codeVerifier),
            codeChallengeMethod: "S256",
            responseMode: "query",
            responseType: "code",
            scope: "offline_access",
            state,
            idp: idpConnectionId,
          },
          prompt,
        },
      },
    });

    this.#setCookie(
      OAUTH_STATE_COOKIE_NAME,
      oAuthStateCookie({ state, codeVerifier, redirectUri, returnToUrl }),
    );

    return redirectSession.fullUrl;
  }

  /**
   * Complete the login started by startLogin.
   * A cancelled or silent (`prompt=none`) login that Wix rejected returns without signing in.
   * @param {URLSearchParams} callbackParams Query parameters Wix sent to the callback.
   * @returns {Promise<string | null>} The path to return to, or null when no matching login is pending.
   */
  async finishLogin(callbackParams) {
    const pendingLogin = this.#pendingLogin;
    if (!pendingLogin || callbackParams.get("state") !== pendingLogin.state) {
      return null;
    }

    this.#pendingLogin = null;
    this.#setCookie(OAUTH_STATE_COOKIE_NAME, expiredCookie(OAUTH_STATE_COOKIE_NAME));

    if (callbackParams.has("error")) {
      return pendingLogin.returnToUrl;
    }

    const tokens = await this.#requestTokens({
      grantType: "authorization_code",
      code: callbackParams.get("code"),
      codeVerifier: pendingLogin.codeVerifier,
      redirectUri: pendingLogin.redirectUri,
    });
    this.#persist({ ...tokens, role: "member" });

    return pendingLogin.returnToUrl;
  }

  /**
   * End the session here and at Wix.
   * @param {string} postFlowUrl Absolute URL Wix returns to after logging out.
   * @returns {Promise<string>} The Wix logout URL to redirect to.
   */
  async logout(postFlowUrl) {
    const { redirectSession } = await this.request(REDIRECT_SESSION_PATH, {
      body: {
        logout: { clientId: this.#clientId },
        callbacks: { postFlowUrl },
      },
    });

    this.#state = null;
    this.#setCookie(SESSION_COOKIE_NAME, expiredCookie(SESSION_COOKIE_NAME));

    return redirectSession.fullUrl;
  }

  async #ensureUsableAccessToken() {
    if (hasUsableAccessToken(this.#state)) {
      return;
    }

    const nextState =
      (await this.#tryRefresh()) ?? (await this.#startVisitorSession());

    this.#persist(nextState);
  }

  /** @returns {Promise<SessionState | null>} Null when there is no refresh token or Wix rejects it. */
  async #tryRefresh() {
    const refreshToken = this.#state?.refreshToken;
    if (!refreshToken) {
      return null;
    }

    try {
      const tokens = await this.#requestTokens({
        grantType: "refresh_token",
        refreshToken,
      });

      return {
        ...tokens,
        refreshToken: tokens.refreshToken ?? refreshToken,
        role: this.#state.role,
      };
    } catch {
      // A rejected refresh falls back to a new visitor session.
      return null;
    }
  }

  /** @returns {Promise<SessionState>} */
  async #startVisitorSession() {
    const tokens = await this.#requestTokens({ grantType: "anonymous" });

    return { ...tokens, role: "visitor" };
  }

  /** @param {SessionState} state */
  #persist(state) {
    this.#setCookie(SESSION_COOKIE_NAME, sessionCookie(state, this.#clientId));
    this.#state = state;
  }

  /** @param {string} name @param {string} setCookieHeader */
  #setCookie(name, setCookieHeader) {
    this.#responseCookies.set(name, setCookieHeader);
  }

  /** @param {Record<string, string>} grant OAuth grant fields. */
  #requestTokens(grant) {
    return exchangeGrant({ ...grant, clientId: this.#clientId }, this.#fetcher);
  }
}

/** @param {SessionState | null} state */
function hasUsableAccessToken(state) {
  if (!state?.accessToken) {
    return false;
  }

  return state.accessTokenExpiresAt > Date.now() + ACCESS_TOKEN_REFRESH_MARGIN_MS;
}

/** @param {Record<string, string>} env */
function readWixClientId(env) {
  const clientId = env.WIX_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error("WIX_CLIENT_ID is required.");
  }

  return clientId;
}

// --- Wix API ---

/**
 * @param {Record<string, string>} grant OAuth token request body.
 * @param {typeof fetch} fetcher
 * @returns {Promise<SessionTokens>}
 */
async function exchangeGrant(grant, fetcher) {
  const response = await callWixApi({
    fetcher,
    path: "/oauth2/token",
    body: grant,
  });
  if (!isValidTokenResponse(response)) {
    throw new Error("Invalid Wix token response.");
  }

  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    accessTokenExpiresAt: Date.now() + response.expires_in * 1000,
  };
}

/** @param {any} response Parsed `/oauth2/token` response. */
function isValidTokenResponse(response) {
  return (
    Boolean(response?.access_token) &&
    Number.isFinite(response.expires_in) &&
    response.expires_in > 0
  );
}

/**
 * @param {RequestOptions & {fetcher: typeof fetch, path: string, accessToken?: string}} options
 */
async function callWixApi({
  fetcher,
  accessToken,
  path,
  method = "POST",
  body,
  query,
}) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (accessToken) {
    headers.set("Authorization", accessToken);
  }

  const response = await fetcher(buildWixApiUrl(path, query), {
    method,
    headers,
    body: JSON.stringify(body),
    // Never followed: a 3xx comes back as it is and fails the `ok` check below. Not "error",
    // which the Cloudflare Workers runtime that serves visitors refuses to accept.
    redirect: "manual",
    signal: AbortSignal.timeout(WIX_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);

    throw new WixApiError(
      errorBody?.message || `${method} ${path} failed (${response.status}).`,
      response.status,
      errorBody?.details?.applicationError?.code,
      errorBody?.details,
    );
  }

  const text = await response.text();

  return text ? JSON.parse(text) : null;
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

// --- PKCE ---

/** @param {number} byteLength */
function randomBase64Url(byteLength) {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** @param {string} codeVerifier */
async function pkceChallenge(codeVerifier) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(codeVerifier),
  );

  return toBase64Url(new Uint8Array(digest));
}

/** @param {Uint8Array} bytes */
function toBase64Url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

// --- Cookies ---

/** @param {Request} request @param {string} name */
function readCookie(request, name) {
  const prefix = `${name}=`;
  const cookie = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  return cookie?.slice(prefix.length);
}

/**
 * @param {string | undefined} cookieValue URL-encoded JSON.
 * @returns {any} Null when the cookie is missing or not valid JSON.
 */
function parseJsonCookie(cookieValue) {
  try {
    return JSON.parse(decodeURIComponent(cookieValue ?? ""));
  } catch {
    return null;
  }
}

/** @param {unknown} value */
function encodeJsonCookie(value) {
  return encodeURIComponent(JSON.stringify(value));
}

/**
 * @param {string | undefined} cookieValue
 * @param {string} clientId
 * @returns {SessionState | null} Null when the cookie is missing, malformed or for another client.
 */
function parseSessionCookie(cookieValue, clientId) {
  const cookie = parseJsonCookie(cookieValue);
  if (cookie?.clientId !== clientId || !isSessionTokens(cookie.tokens)) {
    return null;
  }

  const { accessToken, refreshToken } = cookie.tokens;

  return {
    role: refreshToken.role,
    accessToken: accessToken.value,
    accessTokenExpiresAt: accessToken.expiresAt * 1000,
    refreshToken: refreshToken.value,
  };
}

/** @param {any} tokens */
function isSessionTokens(tokens) {
  return (
    typeof tokens?.accessToken?.value === "string" &&
    Number.isFinite(tokens.accessToken.expiresAt) &&
    typeof tokens.refreshToken?.value === "string" &&
    typeof tokens.refreshToken.role === "string"
  );
}

/**
 * @param {string | undefined} cookieValue
 * @returns {PendingLogin | null} Null when no login is pending or the cookie is malformed.
 */
function parsePendingLogin(cookieValue) {
  const pendingLogin = parseJsonCookie(cookieValue);
  const fields = ["state", "codeVerifier", "redirectUri", "returnToUrl"];
  const isComplete = fields.every((field) => typeof pendingLogin?.[field] === "string");

  return isComplete ? pendingLogin : null;
}

/**
 * @param {SessionState} state
 * @param {string} clientId
 * @returns {string} A Set-Cookie header readable by browser scripts.
 */
function sessionCookie(state, clientId) {
  const cookieValue = encodeJsonCookie({
    clientId,
    tokens: {
      accessToken: {
        value: state.accessToken,
        expiresAt: Math.floor(state.accessTokenExpiresAt / 1000),
      },
      refreshToken: { value: state.refreshToken ?? "", role: state.role },
    },
  });
  const cookie = `${SESSION_COOKIE_NAME}=${cookieValue}; Path=/; Secure; SameSite=Lax`;
  if (new TextEncoder().encode(cookie).length > MAX_SET_COOKIE_BYTES) {
    throw new Error("Session exceeds the single-cookie size budget.");
  }

  return cookie;
}

/** @param {PendingLogin} pendingLogin */
function oAuthStateCookie(pendingLogin) {
  return `${OAUTH_STATE_COOKIE_NAME}=${encodeJsonCookie(pendingLogin)}; Path=/; Max-Age=${OAUTH_STATE_MAX_AGE_SECONDS}; Secure; HttpOnly; SameSite=Lax`;
}

/** @param {string} name */
function expiredCookie(name) {
  return `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`;
}
