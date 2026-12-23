import * as site from "./routes.mjs";
import { authRoutes } from "./wix/auth-routes.mjs";
import { setWixClientId } from "./wix/config.mjs";
import { runWithSession } from "./wix/context.mjs";
import { Session } from "./wix/session.mjs";

const { routes } = site;

const FORWARDED_URL_HEADER = "x-wix-forwarded-url";
const DEFAULT_RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};

/**
 * @typedef {import("./routes.mjs").Route} Route
 * @typedef {{route: Route, pattern: URLPattern}} CompiledRoute
 * @typedef {{route: Route, pathGroups: Record<string, string>}} PathMatch
 */

/** @type {CompiledRoute[]} Built-in auth routes, then site pages and endpoints, matched in order. */
const compiledRoutes = [...authRoutes, ...routes].map((route) => ({
  route,
  pattern: new URLPattern({ pathname: route.path }),
}));

/**
 * @param {Request} request Incoming HTTP request.
 * @param {Record<string, string>} env Wix client ID and client secret.
 * @param {{fetcher?: typeof fetch, logger?: Pick<Console, "error">}} options Transport and logger overrides for tests.
 */
export async function handleRequest(
  request,
  env = {},
  { fetcher = fetch, logger = console } = {},
) {
  const responseCookies = new Map();
  const response = await routeRequest({
    request,
    env,
    fetcher,
    responseCookies,
  }).catch((error) => internalError(error, logger));

  return finalizeResponse(response, request.method, responseCookies);
}

export default { fetch: handleRequest };

async function routeRequest({ request, env, fetcher, responseCookies }) {
  const url = publicRequestUrl(request);
  const pathMatches = matchPath(url);
  if (pathMatches.length === 0) {
    // A site's own not-found page, when routes.mjs exports one, renders with a session like any page.
    if (typeof site.notFound !== "function" || !["GET", "HEAD"].includes(request.method)) {
      return textResponse("Page not found.", 404);
    }

    const session = await Session.open(request, env, fetcher, responseCookies);
    setWixClientId(session.clientId);
    const page = await runWithSession(session, () =>
      site.notFound({ request, url, params: {}, session, env }),
    );

    return new Response(page.body, { status: 404, headers: page.headers });
  }

  const match = pathMatches.find(({ route }) =>
    methodsHandledBy(route).includes(request.method),
  );
  if (!match) {
    return methodNotAllowed(pathMatches);
  }

  const params = decodePathParams(match.pathGroups);
  if (!params) {
    return textResponse("Invalid URL parameter.", 400);
  }

  const session = await Session.open(request, env, fetcher, responseCookies);
  setWixClientId(session.clientId);

  // The shipped data layer (server/wix/*.mjs) reads the session from here, so a handler calls
  // `fetchProductBySlug(slug)` and the call runs as this request's visitor or member.
  return runWithSession(session, () =>
    match.route.handler({ request, url, params, session, env }),
  );
}

/**
 * The request URL as the visitor sees it.
 *
 * On Wix hosting the request arrives over an internal HTTP hop, so its URL has the wrong
 * scheme and host. The Wix edge sets `x-wix-forwarded-url` to the original public URL and
 * overwrites any client-supplied value. Local development has no edge and keeps the request URL.
 * @param {Request} request
 */
function publicRequestUrl(request) {
  const requestUrl = new URL(request.url);
  const forwardedUrl = URL.parse(request.headers.get(FORWARDED_URL_HEADER) ?? "");
  if (!isHttpUrl(forwardedUrl)) {
    return requestUrl;
  }

  return new URL(requestUrl.pathname + requestUrl.search, forwardedUrl.origin);
}

/** @param {URL | null} url */
function isHttpUrl(url) {
  return url?.protocol === "https:" || url?.protocol === "http:";
}

/**
 * @param {URL} url
 * @returns {PathMatch[]} Every route whose path matches, regardless of method.
 */
function matchPath(url) {
  return compiledRoutes.flatMap(({ route, pattern }) => {
    const match = pattern.exec(url);

    return match ? [{ route, pathGroups: match.pathname.groups }] : [];
  });
}

/**
 * A GET route also answers HEAD; finalizeResponse drops the body.
 * @param {Route} route
 */
function methodsHandledBy(route) {
  return route.method === "GET" ? ["GET", "HEAD"] : [route.method];
}

/**
 * @param {Record<string, string>} pathGroups Raw URL segments.
 * @returns {Record<string, string> | null} Null when a segment is not valid percent-encoding.
 */
function decodePathParams(pathGroups) {
  try {
    return Object.fromEntries(
      Object.entries(pathGroups).map(([name, value]) => [
        name,
        decodeURIComponent(value),
      ]),
    );
  } catch {
    return null;
  }
}

/** @param {PathMatch[]} pathMatches Routes that matched the path but not the method. */
function methodNotAllowed(pathMatches) {
  const methods = new Set(
    pathMatches.flatMap(({ route }) => methodsHandledBy(route)),
  );

  return textResponse("Method not allowed.", 405, {
    Allow: [...methods].join(", "),
  });
}

/** @param {unknown} error @param {Pick<Console, "error">} logger */
function internalError(error, logger) {
  logger.error({ event: "request_failed", error: error?.name ?? "Error" });

  return textResponse("Unable to complete this request.", 500);
}

/** @param {string} body @param {number} status @param {HeadersInit} [headers] */
function textResponse(body, status, headers = {}) {
  return new Response(body, { status, headers });
}

/**
 * @param {Response} response Handler or error response.
 * @param {string} method Request method; HEAD responses drop the body.
 * @param {Map<string, string>} responseCookies Set-Cookie headers written by the session, keyed by cookie name.
 */
function finalizeResponse(response, method, responseCookies) {
  const body = method === "HEAD" ? null : response.body;
  const finalResponse = new Response(body, response);

  for (const [name, value] of Object.entries(DEFAULT_RESPONSE_HEADERS)) {
    finalResponse.headers.set(name, value);
  }

  for (const cookie of responseCookies.values()) {
    finalResponse.headers.append("Set-Cookie", cookie);
  }

  return finalResponse;
}
