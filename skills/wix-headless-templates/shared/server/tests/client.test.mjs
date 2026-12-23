import assert from "node:assert/strict";
import { test } from "node:test";

const browserCookies = new Map();
const wixCalls = [];

// A minimal browser: document.cookie behaves like a cookie jar and fetch goes to a fake Wix.
globalThis.document = {
  get cookie() {
    return [...browserCookies].map(([name, value]) => `${name}=${value}`).join("; ");
  },
  set cookie(header) {
    const [pair] = header.split(";");
    const separator = pair.indexOf("=");
    browserCookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  },
};

globalThis.fetch = async (url, options) => {
  wixCalls.push({ url, options });

  if (url.pathname === "/oauth2/token") {
    return Response.json({ access_token: "fresh-access", expires_in: 3600 });
  }

  if (url.pathname === "/application-error") {
    const details = { applicationError: { code: "OUT_OF_STOCK" } };

    return Response.json({ message: "Out of stock", details }, { status: 428 });
  }

  if (url.pathname === "/empty-error") {
    return new Response(null, { status: 404 });
  }

  return Response.json({ authorization: options.headers.Authorization });
};

const { wixRequest, WixApiError } = await import("../client/js/wix/client.js");

/** @param {number} expiresInSeconds */
function setSessionCookie(expiresInSeconds) {
  const session = {
    clientId: "test",
    tokens: {
      accessToken: {
        value: "page-access",
        expiresAt: Math.floor(Date.now() / 1000) + expiresInSeconds,
      },
      refreshToken: { value: "refresh", role: "member" },
    },
  };

  browserCookies.set("wixSession", encodeURIComponent(JSON.stringify(session)));
}

function readSessionCookie() {
  return JSON.parse(decodeURIComponent(browserCookies.get("wixSession")));
}

test("wixRequest calls Wix with the access token from the session cookie", async () => {
  setSessionCookie(3600);
  wixCalls.length = 0;

  const result = await wixRequest("/stores/v3/products/query", {
    query: { fields: ["a", "b"] },
  });

  assert.deepEqual(result, { authorization: "page-access" });
  assert.equal(
    wixCalls[0].url.href,
    "https://www.wixapis.com/stores/v3/products/query?fields=a&fields=b",
  );
});

test("an expiring token is refreshed once for concurrent calls and written back", async () => {
  setSessionCookie(10);
  wixCalls.length = 0;

  const results = await Promise.all([
    wixRequest("/first"),
    wixRequest("/second"),
  ]);

  assert.deepEqual(results, [
    { authorization: "fresh-access" },
    { authorization: "fresh-access" },
  ]);

  const tokenCalls = wixCalls.filter(({ url }) => url.pathname === "/oauth2/token");

  assert.equal(tokenCalls.length, 1);
  assert.deepEqual(JSON.parse(tokenCalls[0].options.body), {
    clientId: "test",
    grantType: "refresh_token",
    refreshToken: "refresh",
  });

  const { tokens } = readSessionCookie();

  assert.equal(tokens.accessToken.value, "fresh-access");
  assert.deepEqual(tokens.refreshToken, { value: "refresh", role: "member" });
});

test("wixRequest rejects paths outside the Wix API", async () => {
  setSessionCookie(3600);

  await assert.rejects(wixRequest("https://evil.test/steal"), /Wix API-relative/);
});

test("failed calls throw WixApiError with the status, code and details Wix sent", async () => {
  setSessionCookie(3600);

  await assert.rejects(wixRequest("/application-error"), (error) => {
    assert.ok(error instanceof WixApiError);
    assert.equal(error.message, "Out of stock");
    assert.equal(error.status, 428);
    assert.equal(error.code, "OUT_OF_STOCK");
    assert.deepEqual(error.details, { applicationError: { code: "OUT_OF_STOCK" } });

    return true;
  });

  await assert.rejects(wixRequest("/empty-error", { method: "GET" }), {
    name: "WixApiError",
    message: "GET /empty-error failed (404).",
    status: 404,
  });
});
