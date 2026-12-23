import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { clearSiteMetadataCache, html, renderPage } from "../server/document.mjs";
import { routes } from "../server/routes.mjs";

const PUBLIC_ORIGIN = "https://site.test";
const INTERNAL_ORIGIN = "http://internal.test";
const WIX_LOGIN_URL = "https://users.wix.test/login";
const WIX_LOGOUT_URL = "https://users.wix.test/logout";

const env = { WIX_CLIENT_ID: "test" };

// Site-owned routes, declared exactly as an agent would add them to server/routes.mjs.
routes.push(
  {
    path: "/items/:slug",
    method: "GET",
    handler: (context) =>
      renderPage(context, {
        pageName: "Item",
        body: html`${context.params.slug}`,
        item: { type: "STORES_PRODUCT", slug: context.params.slug },
      }),
  },
  {
    path: "/who",
    method: "GET",
    handler: ({ session }) => new Response(session.role),
  },
);

// Loaded after the routes are added, because entry.mjs compiles them on import.
const { handleRequest } = await import("../server/entry.mjs");

function backend({ grant, scripts = [], tags = [] } = {}) {
  clearSiteMetadataCache();
  const grants = [];
  const redirectSessions = [];
  const calls = [];

  async function fetcher(url, options) {
    calls.push({ url, options });
    assert.equal(url.origin, "https://www.wixapis.com");
    // The Workers runtime that serves visitors throws on `redirect: "error"`.
    assert.equal(options.redirect, "manual");

    if (url.pathname === "/oauth2/token") {
      const body = JSON.parse(options.body);
      grants.push(body);

      return (
        grant?.(body) ??
        Response.json({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
        })
      );
    }

    assert.ok(options.headers.get("Authorization"));

    if (url.pathname === "/redirect-session/v1/redirect-session") {
      const body = JSON.parse(options.body);
      redirectSessions.push(body);
      const fullUrl = body.logout ? WIX_LOGOUT_URL : WIX_LOGIN_URL;

      return Response.json({ redirectSession: { fullUrl } });
    }

    if (url.pathname === "/assets/scripts/v1/site-scripts/metadata") {
      return Response.json({
        properties: { value: "</script>" },
        siteScripts: scripts,
      });
    }

    assert.equal(url.pathname, "/promote/seo/v1/resolve-item-seo-tags");

    return Response.json({ seoTags: { tags } });
  }

  return {
    fetcher,
    calls,
    redirectSessions,
    logger: { error() {} },
    get grantTypes() {
      return grants.map((body) => body.grantType);
    },
    get grants() {
      return grants;
    },
  };
}

/**
 * Send a request through the public Wix edge. A cookie jar carries cookies between requests.
 * @param {string} path
 * @param {ReturnType<typeof backend>} api
 */
async function request(
  path,
  api,
  {
    jar = new Map(),
    cookie = cookieHeader(jar),
    method = "GET",
    headers = {},
    forwardedUrl = PUBLIC_ORIGIN + path,
  } = {},
) {
  const requestHeaders = new Headers({ ...headers, cookie });
  if (forwardedUrl) {
    requestHeaders.set("x-wix-forwarded-url", forwardedUrl);
  }

  const response = await handleRequest(
    new Request(INTERNAL_ORIGIN + path, { method, headers: requestHeaders }),
    env,
    api,
  );
  storeCookies(jar, response);

  return response;
}

/** @param {Map<string, string>} jar @param {Response} response */
function storeCookies(jar, response) {
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);

    if (header.includes("Max-Age=0")) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

/** @param {Map<string, string>} jar */
function cookieHeader(jar) {
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

/** @param {Response} response @param {string} name */
function setCookieHeader(response, name) {
  return response.headers
    .getSetCookie()
    .find((header) => header.startsWith(`${name}=`));
}

/** @param {Map<string, string>} jar @param {string} name */
function jsonCookie(jar, name) {
  return JSON.parse(decodeURIComponent(jar.get(name)));
}

/** Log in through the auth routes and return the member's cookie jar. */
async function signInAsMember(api) {
  const jar = new Map();
  await request("/api/auth/login?returnToUrl=/who", api, { jar });
  const { state } = api.redirectSessions.at(-1).auth.authRequest;
  await request(`/api/auth/callback?code=member-code&state=${state}`, api, {
    jar,
  });

  return jar;
}

test("starter home renders Wix markup, the public canonical and an empty site body", async () => {
  const api = backend();
  const jar = new Map();
  const response = await request("/?preview=1", api, { jar });
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(body, /<title>Home<\/title>/);
  assert.match(body, /href="https:\/\/site.test\/"/);
  assert.match(body, /<body><\/body>/);
  assert.match(body, /window\.essentials=.*\\u003c\/script>/);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(Object.fromEntries(api.calls[1].url.searchParams), {
    pageName: "Home",
    pageUrl: "https://site.test/",
  });

  const whoResponse = await request("/who", api, { jar });

  assert.equal(await whoResponse.text(), "visitor");
  assert.deepEqual(api.grantTypes, ["anonymous"]);
});

test("the session cookie is readable by browser scripts in the @wix/astro format", async () => {
  const jar = new Map();
  const response = await request("/who", backend(), { jar });

  assert.match(
    setCookieHeader(response, "wixSession"),
    /^wixSession=[^;]+; Path=\/; Secure; SameSite=Lax$/,
  );

  const { clientId, tokens } = jsonCookie(jar, "wixSession");

  assert.equal(clientId, "test");
  assert.equal(tokens.accessToken.value, "access");
  assert.ok(
    Math.abs(tokens.accessToken.expiresAt - (Date.now() / 1000 + 3600)) < 5,
  );
  assert.deepEqual(tokens.refreshToken, { value: "refresh", role: "visitor" });
});

test("the page URL falls back to the request URL without a valid forwarded URL", async () => {
  for (const forwardedUrl of ["", "/relative", "mailto:someone@site.test"]) {
    const api = backend();
    await request("/?preview=1", api, { forwardedUrl });

    assert.equal(
      api.calls[1].url.searchParams.get("pageUrl"),
      "http://internal.test/",
    );
  }
});

test("item SEO takes precedence and Wix snippets surround escaped site HTML", async () => {
  const scripts = [
    { position: "HEAD", html: '<title wix-seo-tag="true">Dashboard</title>' },
    { position: "HEAD", html: '<link rel="icon" href="/icon">' },
    { position: "BODY_START", html: "<!--start-->" },
    { position: "BODY_END", html: "<!--end-->" },
  ];
  const api = backend({
    scripts,
    tags: [{ type: "title", children: "<Item>" }],
  });
  const body = await (await request("/items/%3Cslug%3E?q=1", api)).text();

  assert.match(body, /<title>&lt;Item&gt;<\/title>/);
  assert.doesNotMatch(body, /Dashboard/);
  assert.match(body, /<link rel="icon"/);
  assert.match(body, /<body><!--start-->&lt;slug&gt;<!--end--><\/body>/);
  assert.deepEqual(Object.fromEntries(api.calls[2].url.searchParams), {
    itemType: "STORES_PRODUCT",
    slug: "<slug>",
    pageUrl: "https://site.test/items/%3Cslug%3E",
  });

  const homeBody = await (await request("/", backend({ scripts }))).text();

  assert.match(homeBody, /Dashboard/);
});

test("dispatch checks methods and path parameters before starting a session", async () => {
  const api = backend();

  assert.equal((await request("/missing", api)).status, 404);
  assert.equal((await request("/items/%zz", api)).status, 400);

  const denied = await request("/who", api, { method: "DELETE" });

  assert.equal(denied.status, 405);
  assert.equal(denied.headers.get("Allow"), "GET, HEAD");
  assert.deepEqual(api.calls, []);

  const head = await request("/", api, { method: "HEAD" });

  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("login redirects to Wix with PKCE and keeps the verifier in an HttpOnly cookie", async () => {
  const api = backend();
  const jar = new Map();
  const connectionId = "8f0c1a52-3b4d-4e6f-9a1b-2c3d4e5f6a7b";
  const response = await request(
    `/api/auth/login?returnToUrl=/account&idp=google&prompt=none`,
    api,
    { jar },
  );

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), WIX_LOGIN_URL);
  assert.match(
    setCookieHeader(response, "oAuthState"),
    /; Max-Age=1800; Secure; HttpOnly; SameSite=Lax$/,
  );

  const pendingLogin = jsonCookie(jar, "oAuthState");
  const { auth } = api.redirectSessions[0];
  const expectedChallenge = createHash("sha256")
    .update(pendingLogin.codeVerifier)
    .digest("base64url");

  assert.equal(auth.prompt, "none");
  assert.deepEqual(auth.authRequest, {
    clientId: "test",
    redirectUri: "https://site.test/api/auth/callback",
    codeChallenge: expectedChallenge,
    codeChallengeMethod: "S256",
    responseMode: "query",
    responseType: "code",
    scope: "offline_access",
    state: pendingLogin.state,
    idp: "0e6a50f5-b523-4e29-990d-f37fa2ffdd69",
  });
  assert.equal(pendingLogin.returnToUrl, "/account");

  await request(`/api/auth/login?idp=${connectionId}`, api);

  assert.equal(api.redirectSessions[1].auth.authRequest.idp, connectionId);
  assert.equal(api.redirectSessions[1].auth.prompt, "login");
});

test("login rejects unsafe return paths and unknown options before calling Wix", async () => {
  const api = backend();
  const invalidQueries = [
    "returnToUrl=https://evil.test",
    "returnToUrl=//evil.test",
    "returnToUrl=/\\evil.test",
    "idp=toString",
    "prompt=consent",
  ];

  for (const query of invalidQueries) {
    const response = await request(`/api/auth/login?${query}`, api);

    assert.equal(response.status, 400, query);
  }

  assert.deepEqual(api.redirectSessions, []);
});

test("the callback exchanges the code, signs the member in and returns to the page", async () => {
  const api = backend();
  const jar = new Map();
  await request("/api/auth/login?returnToUrl=/account", api, { jar });
  const { codeVerifier, state } = jsonCookie(jar, "oAuthState");

  const response = await request(
    `/api/auth/callback?code=member-code&state=${state}`,
    api,
    { jar },
  );

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "https://site.test/account");
  assert.equal(jar.has("oAuthState"), false);
  assert.deepEqual(api.grants.at(-1), {
    grantType: "authorization_code",
    code: "member-code",
    codeVerifier,
    redirectUri: "https://site.test/api/auth/callback",
    clientId: "test",
  });
  assert.equal(await (await request("/who", api, { jar })).text(), "member");
});

test("a cancelled login returns without signing in, and a stale callback is rejected", async () => {
  const api = backend();
  const jar = new Map();
  await request("/api/auth/login?returnToUrl=/account", api, { jar });
  const { state } = jsonCookie(jar, "oAuthState");

  const mismatched = await request(
    "/api/auth/callback?code=member-code&state=other",
    api,
    { jar },
  );

  assert.equal(mismatched.status, 400);

  const cancelled = await request(
    `/api/auth/callback?error=access_denied&state=${state}`,
    api,
    { jar },
  );

  assert.equal(cancelled.headers.get("Location"), "https://site.test/account");
  assert.equal(jar.has("oAuthState"), false);
  assert.equal(await (await request("/who", api, { jar })).text(), "visitor");
  assert.equal(api.grantTypes.includes("authorization_code"), false);

  const replayed = await request(
    `/api/auth/callback?code=member-code&state=${state}`,
    api,
    { jar },
  );

  assert.equal(replayed.status, 400);
});

test("logout rejects cross-origin posts and otherwise ends the session at Wix", async () => {
  const api = backend();
  const jar = await signInAsMember(api);

  const crossOrigin = await request("/api/auth/logout", api, {
    jar,
    method: "POST",
    headers: { Origin: "https://evil.test" },
  });

  assert.equal(crossOrigin.status, 403);
  assert.equal(await (await request("/who", api, { jar })).text(), "member");

  const response = await request("/api/auth/logout?returnToUrl=/after", api, {
    jar,
    method: "POST",
    headers: { Origin: PUBLIC_ORIGIN },
  });

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), WIX_LOGOUT_URL);
  assert.equal(jar.has("wixSession"), false);
  assert.deepEqual(api.redirectSessions.at(-1), {
    logout: { clientId: "test" },
    callbacks: { postFlowUrl: "https://site.test/after" },
  });
  assert.equal(await (await request("/who", api, { jar })).text(), "visitor");
});

test("member refresh retains identity and keeps the refresh token when Wix omits a replacement", async () => {
  const api = backend({
    grant(body) {
      if (body.grantType === "anonymous") {
        return;
      }

      if (body.grantType === "refresh_token") {
        assert.equal(body.refreshToken, "member-refresh");
      }

      return Response.json({
        access_token: "member-access",
        expires_in: 30,
        refresh_token:
          body.grantType === "authorization_code"
            ? "member-refresh"
            : undefined,
      });
    },
  });
  const jar = await signInAsMember(api);

  for (let i = 0; i < 2; i++) {
    const response = await request("/who", api, { jar });

    assert.equal(await response.text(), "member");
  }

  assert.deepEqual(api.grantTypes, [
    "anonymous",
    "authorization_code",
    "refresh_token",
    "refresh_token",
  ]);
});

test("refresh failure falls back once and failed replacement leaves the cookie intact", async () => {
  const api = backend({
    grant: () =>
      Response.json({ access_token: "x", refresh_token: "r", expires_in: 30 }),
  });
  const staleJar = new Map();
  await request("/who", api, { jar: staleJar });
  const staleCookie = cookieHeader(staleJar);

  const fallback = backend({
    grant: (body) =>
      body.grantType === "refresh_token"
        ? new Response(null, { status: 400 })
        : undefined,
  });
  const fallbackResponse = await request("/who", fallback, {
    cookie: staleCookie,
  });

  assert.equal(await fallbackResponse.text(), "visitor");
  assert.deepEqual(fallback.grantTypes, ["refresh_token", "anonymous"]);

  const down = backend({
    grant: () => new Response("sensitive", { status: 503 }),
  });
  const failed = await request("/who", down, { cookie: staleCookie });

  assert.equal(failed.status, 500);
  assert.equal(setCookieHeader(failed, "wixSession"), undefined);
  assert.doesNotMatch(await failed.text(), /sensitive/);
});

test("malformed or foreign cookies start a visitor, and an oversized grant writes no cookie", async () => {
  const foreignCookie = encodeURIComponent(
    JSON.stringify({
      clientId: "another-site",
      tokens: {
        accessToken: { value: "foreign", expiresAt: Date.now() / 1000 + 3600 },
        refreshToken: { value: "foreign", role: "member" },
      },
    }),
  );

  for (const cookie of ["wixSession=corrupt", `wixSession=${foreignCookie}`]) {
    const api = backend();
    const response = await request("/who", api, { cookie });

    assert.equal(await response.text(), "visitor");
    assert.deepEqual(api.grantTypes, ["anonymous"]);
  }

  const huge = backend({
    grant: () =>
      Response.json({ access_token: "x".repeat(4000), expires_in: 3600 }),
  });
  const response = await request("/who", huge);

  assert.equal(response.status, 500);
  assert.equal(setCookieHeader(response, "wixSession"), undefined);
});

test("a redirect from the Wix API is not followed and fails the request", async () => {
  const api = backend({
    grant: () => new Response(null, { status: 302, headers: { Location: "https://example.com/" } }),
  });
  const errors = [];

  const response = await handleRequest(new Request("https://site.test/"), env, {
    fetcher: api.fetcher,
    logger: { error: (entry) => errors.push(entry) },
  });

  assert.equal(response.status, 500);
  assert.equal(errors.length, 1);
  assert.equal(api.calls.length, 1);
});
