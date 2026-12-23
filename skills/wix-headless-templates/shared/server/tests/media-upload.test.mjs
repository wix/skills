// The media-upload capability's route on a server site (shared/capabilities/media-upload/server):
// who it admits, what it refuses, and that the one privileged call is made as the app and only
// after every check. The route is laid beside the runtime, as an install lays it.
// Run: node --test tests/*.test.mjs   (Node 24)
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const runtime = fileURLToPath(new URL("../server/", import.meta.url));
const capability = fileURLToPath(new URL("../../capabilities/media-upload/server/server/", import.meta.url));
const site = mkdtempSync(join(tmpdir(), "media-upload-test-"));
cpSync(runtime, join(site, "server"), { recursive: true });
cpSync(capability, join(site, "server"), { recursive: true });
writeFileSync(
  join(site, "server/wix/media-upload-policies.generated.mjs"),
  `export const mediaUploadPolicies = ${JSON.stringify([
    { id: "member-art", accept: ["image/png"], maxBytes: 1000 },
    { id: "public-file", accept: ["application/pdf"], maxBytes: 5000, audience: "visitors" },
  ])};\n`,
);
const load = (path) => import(pathToFileURL(join(site, path)).href);
const { mediaUpload, mediaUploadRoute, MEDIA_UPLOAD_PATH } = await load("server/wix/media-upload.mjs");
const { runWithSession } = await load("server/wix/context.mjs");
const { Session } = await load("server/wix/session.mjs");

after(() => rmSync(site, { recursive: true, force: true }));

const ENV = { WIX_CLIENT_ID: "client", WIX_CLIENT_SECRET: "secret" };
const ORIGIN = "https://site.test";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Wix for the app's two calls; `calls` records them. */
function appWix({ token = { access_token: "app-token", expires_in: 14400 }, upload = { uploadUrl: "https://upload.test/put" } } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    if (String(url).endsWith("/oauth2/token")) return token ? Response.json(token) : new Response("no", { status: 401 });
    return upload ? Response.json(upload) : new Response("no", { status: 403 });
  };
  return calls;
}

/** The route, called as a visitor (`member` null) or as a member, with the given JSON body. */
async function post(body, { member = null, origin = ORIGIN, env = ENV } = {}) {
  const sessionCalls = [];
  const fetcher = async (url, init) => {
    const { pathname } = new URL(url);
    sessionCalls.push(pathname);
    if (pathname === "/oauth2/token") return Response.json({ access_token: "visitor", refresh_token: "r", expires_in: 3600 });
    if (pathname === "/members/v1/members/my") {
      return member ? Response.json({ member }) : Response.json({ message: "Missing site member id" }, { status: 403 });
    }
    throw new Error(`unexpected ${pathname}`);
  };
  const request = new Request(`${ORIGIN}${MEDIA_UPLOAD_PATH}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const session = await Session.open(request, env, fetcher, new Map());
  const response = await runWithSession(session, () =>
    mediaUpload({ request, url: new URL(request.url), params: {}, session, env }),
  );
  return { status: response.status, body: await response.json(), sessionCalls };
}

const PNG = { policyId: "member-art", fileName: "a.png", mimeType: "image/png", sizeInBytes: 10 };
const PDF = { policyId: "public-file", fileName: "a.pdf", mimeType: "application/pdf", sizeInBytes: 10 };

test("the route is a POST at the address the browser helper calls", () => {
  assert.deepEqual({ path: mediaUploadRoute.path, method: mediaUploadRoute.method }, { path: "/api/wix/media-upload", method: "POST" });
  assert.equal(mediaUploadRoute.handler, mediaUpload);
});

test("a members policy answers 401 to a visitor and makes no call as the app", async () => {
  const calls = appWix();
  const result = await post(PNG);
  assert.equal(result.status, 401);
  assert.ok(result.sessionCalls.includes("/members/v1/members/my"));
  assert.equal(calls.length, 0);
});

test("a member gets an upload URL: one token request with the client credentials, one upload-URL call as the app", async () => {
  const calls = appWix();
  const result = await post(PNG, { member: { id: "m1" } });
  assert.deepEqual(result, { status: 200, body: { uploadUrl: "https://upload.test/put" }, sessionCalls: result.sessionCalls });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://www.wixapis.com/oauth2/token");
  assert.deepEqual(calls[0].body, { grant_type: "client_credentials", client_id: "client", client_secret: "secret" });
  assert.equal(calls[1].url, "https://www.wixapis.com/site-media/v1/files/generate-upload-url");
  assert.equal(calls[1].init.headers.Authorization, "app-token");
  // Only the type and the name go to Wix: no destination, label or privacy choice from the request.
  assert.deepEqual(calls[1].body, { mimeType: "image/png", fileName: "a.png" });

  // The app's token is kept: a second upload asks Wix for no new one.
  await post({ ...PNG, folderId: "x", parentFolderId: "y" }, { member: { id: "m1" } });
  assert.equal(calls.filter((call) => call.url.endsWith("/oauth2/token")).length, 1);
  assert.deepEqual(calls.at(-1).body, { mimeType: "image/png", fileName: "a.png" });
});

test("a visitors policy admits a visitor without a member read", async () => {
  appWix();
  const result = await post(PDF);
  assert.equal(result.status, 200);
  assert.ok(!result.sessionCalls.includes("/members/v1/members/my"));
});

test("the policy's checks answer before anything runs as the app", async () => {
  const calls = appWix();
  const member = { id: "m1" };
  assert.equal((await post({ ...PNG, policyId: "nope" }, { member })).status, 404);
  assert.equal((await post({ ...PNG, mimeType: "image/gif" }, { member })).status, 415);
  assert.equal((await post({ ...PNG, sizeInBytes: 1001 }, { member })).status, 413);
  assert.equal((await post({ ...PNG, sizeInBytes: 0 }, { member })).status, 413);
  assert.equal((await post({ ...PNG, sizeInBytes: "10" }, { member })).status, 400);
  assert.equal((await post("not json", { member })).status, 400);
  assert.equal((await post(PDF, { origin: "https://other.test" })).status, 403);
  assert.equal(calls.length, 0);
});

test("a refusal by Wix answers 502 with no detail, and a missing secret never reaches Wix", async () => {
  appWix({ upload: null });
  const refused = await post(PDF);
  assert.deepEqual({ status: refused.status, body: refused.body }, { status: 502, body: { error: "The upload could not be started" } });

  // The refused token was dropped, so this request asks for one and finds no secret to ask with.
  const calls = appWix();
  const noSecret = await post(PDF, { env: { WIX_CLIENT_ID: "client" } });
  assert.equal(noSecret.status, 502);
  assert.equal(calls.length, 0);
});
