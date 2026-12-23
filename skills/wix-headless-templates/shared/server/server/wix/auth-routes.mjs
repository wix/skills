const CALLBACK_PATH = "/api/auth/callback";
const PROMPTS = ["login", "none"];
const IDP_CONNECTION_IDS = {
  google: "0e6a50f5-b523-4e29-990d-f37fa2ffdd69",
  facebook: "3ecad13f-52c3-483d-911f-31dbcf2a6d23",
};
const CONNECTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Member login and logout, matching the @wix/astro auth routes.
 *
 * - `GET /api/auth/login?returnToUrl=/account&idp=google&prompt=login`
 * - `GET /api/auth/callback` receives the Wix redirect.
 * - `POST /api/auth/logout?returnToUrl=/` from a same-origin form.
 *
 * @type {import("../routes.mjs").Route[]}
 */
export const authRoutes = [
  { path: "/api/auth/login", method: "GET", handler: login },
  { path: CALLBACK_PATH, method: "GET", handler: callback },
  { path: "/api/auth/logout", method: "POST", handler: logout },
];

/** @param {import("../routes.mjs").RouteContext} context */
async function login({ url, session }) {
  const returnToUrl = url.searchParams.get("returnToUrl") ?? "/";
  const idp = url.searchParams.get("idp") ?? undefined;
  const prompt = url.searchParams.get("prompt") ?? "login";

  const invalidParam = findInvalidLoginParam({ returnToUrl, idp, prompt }, url);
  if (invalidParam) {
    return textResponse(`Invalid ${invalidParam} query parameter.`, 400);
  }

  const loginUrl = await session.startLogin({
    redirectUri: new URL(CALLBACK_PATH, url).href,
    returnToUrl,
    prompt,
    idpConnectionId: IDP_CONNECTION_IDS[idp] ?? idp,
  });

  return Response.redirect(loginUrl, 303);
}

/** @param {import("../routes.mjs").RouteContext} context */
async function callback({ url, session }) {
  const returnToUrl = await session.finishLogin(url.searchParams);
  if (!returnToUrl || !isSafeReturnPath(returnToUrl, url)) {
    return textResponse("Login expired, please try again.", 400);
  }

  return Response.redirect(new URL(returnToUrl, url), 303);
}

/** @param {import("../routes.mjs").RouteContext} context */
async function logout({ request, url, session }) {
  if (isCrossOrigin(request, url)) {
    return textResponse("Forbidden.", 403);
  }

  const returnToUrl = url.searchParams.get("returnToUrl") ?? "/";
  if (!isSafeReturnPath(returnToUrl, url)) {
    return textResponse("Invalid returnToUrl query parameter.", 400);
  }

  const logoutUrl = await session.logout(new URL(returnToUrl, url).href);

  return Response.redirect(logoutUrl, 303);
}

/**
 * @param {{returnToUrl: string, idp?: string, prompt: string}} params
 * @param {URL} url
 * @returns {string | null} The name of the first invalid parameter.
 */
function findInvalidLoginParam({ returnToUrl, idp, prompt }, url) {
  if (!isSafeReturnPath(returnToUrl, url)) {
    return "returnToUrl";
  }

  if (idp && !isKnownIdp(idp)) {
    return "idp";
  }

  if (!PROMPTS.includes(prompt)) {
    return "prompt";
  }

  return null;
}

/** @param {string} idp A social provider name or a custom SSO connection ID. */
function isKnownIdp(idp) {
  return Object.hasOwn(IDP_CONNECTION_IDS, idp) || CONNECTION_ID.test(idp);
}

/**
 * Only same-origin paths, so login and logout cannot redirect to another site.
 * @param {string} returnToUrl
 * @param {URL} url Public request URL.
 */
function isSafeReturnPath(returnToUrl, url) {
  if (!returnToUrl.startsWith("/")) {
    return false;
  }

  return URL.parse(returnToUrl, url)?.origin === url.origin;
}

/**
 * @param {Request} request
 * @param {URL} url Public request URL.
 */
function isCrossOrigin(request, url) {
  const origin = request.headers.get("Origin");
  const isOtherOrigin = origin !== null && origin !== url.origin;
  const isCrossSite = request.headers.get("Sec-Fetch-Site") === "cross-site";

  return isOtherOrigin || isCrossSite;
}

/** @param {string} body @param {number} status */
function textResponse(body, status) {
  return new Response(body, { status });
}
