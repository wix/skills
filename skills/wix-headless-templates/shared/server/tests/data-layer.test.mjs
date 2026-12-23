// The seam the shipped data layer runs on in the server, and the document options a site uses.
// Run: node --test tests/*.test.mjs   (Node 24)
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearSiteMetadataCache, renderPage } from "../server/document.mjs";
import { WixApiError, clearTokens, loadTokens, setTokens, wixRequest } from "../server/wix/client.mjs";
import { runWithSession } from "../server/wix/context.mjs";
import { Session } from "../server/wix/session.mjs";

const ENV = { WIX_CLIENT_ID: "test" };

/** A Wix that mints a visitor and answers API calls with `answer(url, init)`. */
function wix(answer = () => Response.json({ ok: true })) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: new URL(url), init });
    if (new URL(url).pathname === "/oauth2/token") {
      return Response.json({ access_token: `access-${calls.length}`, refresh_token: "refresh", expires_in: 3600 });
    }
    return answer(new URL(url), init);
  };
  return { calls, fetcher };
}

async function openSession(fetcher, cookies = new Map()) {
  return Session.open(new Request("https://site.test/"), ENV, fetcher, cookies);
}

test("the data layer calls Wix as the session of the request being handled", async () => {
  const first = wix();
  const second = wix();
  const [a, b] = await Promise.all([openSession(first.fetcher), openSession(second.fetcher)]);

  // Two requests in flight at once keep their own identity across awaits.
  await Promise.all([
    runWithSession(a, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await wixRequest("/stores/v3/products/query", { body: { query: {} } });
    }),
    runWithSession(b, () => wixRequest("/stores/v3/products/query", { method: "GET", query: { fields: ["A", "B"] } })),
  ]);

  const callA = first.calls.at(-1);
  const callB = second.calls.at(-1);
  assert.equal(callA.init.headers.get("Authorization"), "access-1");
  assert.equal(callA.init.method, "POST");
  assert.equal(callB.init.method, "GET");
  assert.deepEqual(callB.url.searchParams.getAll("fields"), ["A", "B"]);
  assert.equal(first.calls.length, 2);
  assert.equal(second.calls.length, 2);
});

test("outside a route handler the data layer has no session and says so", () => {
  assert.throws(() => wixRequest("/stores/v3/products/query"), /No request session/);
});

test("a failed call throws WixApiError with the status, code and details Wix sent", async () => {
  const { fetcher } = wix(() =>
    Response.json({ message: "Entity not found", details: { applicationError: { code: "NOT_FOUND" } } }, { status: 404 }),
  );
  const session = await openSession(fetcher);

  await assert.rejects(
    runWithSession(session, () => wixRequest("/stores/v3/products/slug/none", { method: "GET" })),
    (error) =>
      error instanceof WixApiError &&
      error.status === 404 &&
      error.code === "NOT_FOUND" &&
      error.message === "Entity not found" &&
      error.details.applicationError.code === "NOT_FOUND",
  );
});

test("a login on the server adopts the member's tokens for the request and the cookie; clearing starts a visitor", async () => {
  const { calls, fetcher } = wix();
  const cookies = new Map();
  const session = await openSession(fetcher, cookies);

  await runWithSession(session, async () => {
    assert.equal(loadTokens().role, "visitor");
    setTokens({ accessToken: "member-access", refreshToken: "member-refresh", expiresAt: Date.now() + 3_600_000, role: "member" });
    assert.equal(session.role, "member");
    await wixRequest("/members/v1/members/my", { method: "GET" });
    assert.equal(calls.at(-1).init.headers.get("Authorization"), "member-access");
    assert.match(decodeURIComponent(cookies.get("wixSession")), /"role":"member"/);

    clearTokens();
    await wixRequest("/ecom/v2/carts/current", { method: "GET" });
    assert.equal(session.role, "visitor");
    assert.notEqual(calls.at(-1).init.headers.get("Authorization"), "member-access");
  });
});

test("renderPage takes the site's head, language, status and a description Wix did not set", async () => {
  clearSiteMetadataCache();
  const session = { request: async () => ({ siteScripts: [], properties: {} }) };
  const response = await renderPage(
    { url: new URL("https://site.test/shop?sort=name"), session },
    {
      pageName: "Shop",
      title: "Shop",
      description: 'Mugs & "bowls"',
      head: '<link rel="stylesheet" href="/styles.css">',
      lang: "he",
      status: 404,
      body: "<main></main>",
    },
  );
  const html = await response.text();

  assert.equal(response.status, 404);
  assert.match(html, /<html lang="he">/);
  assert.match(html, /<meta name="description" content="Mugs &amp; &quot;bowls&quot;">/);
  assert.match(html, /<link rel="stylesheet" href="\/styles\.css">\n<\/head>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/site\.test\/shop">/);
});

test("the owner's description from Wix wins over the page's own", async () => {
  clearSiteMetadataCache();
  const session = {
    request: async () => ({
      siteScripts: [{ position: "HEAD", html: '<meta wix-seo-tag="true" name="description" content="From the dashboard">' }],
    }),
  };
  const html = await (
    await renderPage({ url: new URL("https://site.test/"), session }, { pageName: "Home", description: "From the page", body: "" })
  ).text();

  assert.match(html, /From the dashboard/);
  assert.doesNotMatch(html, /From the page/);
});

test("ownTags writes the item's title and description in place of the ones Wix resolves for the page name", async () => {
  clearSiteMetadataCache();
  const session = {
    request: async () => ({
      siteScripts: [
        { position: "HEAD", html: '<title wix-seo-tag="true">Plan | Site</title>' },
        { position: "HEAD", html: '<link wix-seo-tag="true" rel="canonical" href="https://site.test/plans/gold">' },
        { position: "HEAD", html: '<meta wix-seo-tag="true" property="og:title" content="Plan | Site">' },
        { position: "HEAD", html: '<meta wix-seo-tag="true" property="og:site_name" content="Site">' },
      ],
    }),
  };
  const render = async (page) =>
    (await renderPage({ url: new URL("https://site.test/plans/gold"), session }, { pageName: "Plan", body: "", ...page })).text();

  const html = await render({ title: 'Gold & "more"', description: "Every class.", ownTags: true });
  assert.match(html, /<title>Gold &amp; &quot;more&quot;<\/title>/);
  assert.match(html, /<meta name="description" content="Every class\.">/);
  assert.match(html, /<meta property="og:title" content="Gold &amp; &quot;more&quot;">/);
  assert.match(html, /<meta property="og:description" content="Every class\.">/);
  assert.doesNotMatch(html, /Plan \| Site/);
  // The rest of Wix's tags stay, once.
  assert.equal(html.match(/rel="canonical"/g).length, 1);
  assert.match(html, /og:site_name" content="Site"/);

  // Without the option the page's title is only a fallback, and Wix's stands.
  assert.match(await render({ title: "Gold" }), /<title wix-seo-tag="true">Plan \| Site<\/title>/);
  // An item with a Wix SEO type keeps Wix's item tags: the option does not apply.
  assert.match(await render({ title: "Gold", ownTags: true, item: { type: "STORES_PRODUCT", slug: "gold" } }), /Plan \| Site/);
});

test("ownTags writes the page's social image in place of the one Wix resolves", async () => {
  clearSiteMetadataCache();
  const session = {
    request: async () => ({
      siteScripts: [
        { position: "HEAD", html: '<meta wix-seo-tag="true" property="og:image" content="https://static.test/site.jpg">' },
        { position: "HEAD", html: '<meta wix-seo-tag="true" property="og:image:width" content="1200">' },
        { position: "HEAD", html: '<meta wix-seo-tag="true" property="og:site_name" content="Site">' },
      ],
    }),
  };
  const html = await (
    await renderPage(
      { url: new URL("https://site.test/plans/gold"), session },
      { pageName: "Plan", title: "Gold", ownTags: true, image: "https://static.test/gold.jpg?a=1&b=2", body: "" },
    )
  ).text();

  assert.match(html, /<meta property="og:image" content="https:\/\/static\.test\/gold\.jpg\?a=1&amp;b=2">/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/static\.test\/gold\.jpg\?a=1&amp;b=2">/);
  assert.doesNotMatch(html, /site\.jpg|og:image:width/);
  assert.match(html, /og:site_name" content="Site"/);
});

test("an item page takes its meta description from Wix's og:description when the page passes none", async () => {
  clearSiteMetadataCache();
  const itemTags = [
    { type: "title", children: "Mug | Site" },
    { type: "meta", props: { property: "og:description", content: 'Stoneware & "speckled" glaze' } },
    { type: "meta", props: { property: "og:image", content: "https://static.test/mug.jpg" } },
  ];
  const session = {
    request: async (path) => (path.includes("resolve-item-seo-tags") ? { seoTags: { tags: itemTags } } : { siteScripts: [] }),
  };
  const render = async (page) =>
    (
      await renderPage(
        { url: new URL("https://site.test/products/mug"), session },
        { pageName: "Product", item: { type: "STORES_PRODUCT", slug: "mug" }, body: "", ...page },
      )
    ).text();

  const html = await render({});
  assert.match(html, /<meta name="description" content="Stoneware &amp; &quot;speckled&quot; glaze">/);
  assert.equal(html.match(/name="description"/g).length, 1);
  // The page's own description wins over the one taken from the social tag.
  const own = await render({ description: "From the route" });
  assert.match(own, /<meta name="description" content="From the route">/);
  assert.equal(own.match(/name="description"/g).length, 1);
});
