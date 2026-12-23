// Server half of the optional Media Upload capability on a server site: the twin of the Astro
// endpoint app-astro/pages/api/wix/media-upload.ts. A route answers the browser helper
// (/js/wix/media-upload.js) with a Wix Media upload URL for one file under one named policy.
//
// Generating an upload URL needs the Manage Media Manager permission, which no visitor or member
// has. So the route checks the caller and the file against the policy first, and only then makes
// that one call as the site's app, with a token from the client-credentials grant
// (WIX_CLIENT_ID and WIX_CLIENT_SECRET in the server's environment). The browser chooses the
// policy by name and supplies the bytes; it never chooses a destination and never sees the token.
//
// Add the route to the site's routes:
//
//   import { mediaUploadRoute } from "./wix/media-upload.mjs";
//   export const routes = [mediaUploadRoute, …];
//
// docs: https://dev.wix.com/docs/go-headless/authentication/admin/make-admin-api-calls-with-client-credentials.md
// docs: https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/generate-file-upload-url.md
// docs: https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members/get-my-member.md
import { wixRequest } from "./client.mjs";
import { mediaUploadPolicies } from "./media-upload-policies.generated.mjs";

const WIX_API_ORIGIN = "https://www.wixapis.com";
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * @typedef {object} MediaUploadPolicy
 * @property {string} id The name the browser asks for.
 * @property {string[]} accept The MIME types the policy takes.
 * @property {number} maxBytes The largest file, in bytes.
 * @property {"members" | "visitors"} [audience] Who may use it. `members` (the default) admits
 *   a logged-in member only; `visitors` admits anyone.
 */

/** The address the browser helper posts to. */
export const MEDIA_UPLOAD_PATH = "/api/wix/media-upload";

/** @type {import("../routes.mjs").Route} */
export const mediaUploadRoute = { path: MEDIA_UPLOAD_PATH, method: "POST", handler: mediaUpload };

// The app's token is the site's, the same for every request, so one copy serves the process.
/** @type {{value: string, expiresAt: number} | null} */
let appToken = null;

/**
 * Answers `{ uploadUrl }` for a file the policy admits; the reasons it does not are statuses:
 * 400 a malformed request, 401 a members policy and no member, 403 another origin, 404 an
 * unknown policy, 413 too large, 415 a type the policy does not take, 502 Wix refused.
 * @param {import("../routes.mjs").RouteContext} context
 */
export async function mediaUpload({ request, url, env }) {
  const origin = request.headers.get("Origin");
  if ((origin !== null && origin !== url.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return json({ error: "Forbidden" }, 403);
  }

  const body = await request.json().catch(() => null);
  if (
    typeof body?.policyId !== "string" ||
    typeof body.fileName !== "string" ||
    typeof body.mimeType !== "string" ||
    !Number.isSafeInteger(body.sizeInBytes)
  ) {
    return json({ error: "Invalid upload request" }, 400);
  }

  /** @type {MediaUploadPolicy | undefined} */
  const policy = mediaUploadPolicies.find((candidate) => candidate.id === body.policyId);
  if (!policy) {
    return json({ error: "Unknown upload policy" }, 404);
  }
  // Before anything runs as the app: a members policy admits only a caller Wix names as a member.
  if (policy.audience !== "visitors" && !(await callerIsMember())) {
    return json({ error: "Log in to upload" }, 401);
  }
  if (!policy.accept.includes(body.mimeType)) {
    return json({ error: "File type is not allowed" }, 415);
  }
  if (body.sizeInBytes < 1 || body.sizeInBytes > policy.maxBytes) {
    return json({ error: "File exceeds this policy's size limit" }, 413);
  }

  // The destination is fixed here. A folder, labels or a privacy setting become policy fields
  // when a product needs them; they are never read from the request.
  try {
    const uploadUrl = await generateUploadUrl(env, body.mimeType, body.fileName.slice(0, 255));
    return json({ uploadUrl });
  } catch {
    return json({ error: "The upload could not be started" }, 502);
  }
}

/** Whether Wix answers the request's session with a member. A cookie alone proves nothing. */
async function callerIsMember() {
  try {
    const response = await wixRequest("/members/v1/members/my", { method: "GET", query: { fieldsets: ["FULL"] } });
    return Boolean(response?.member?.id ?? response?.member?._id);
  } catch {
    return false;
  }
}

/**
 * POST /site-media/v1/files/generate-upload-url  { mimeType, fileName }  → { uploadUrl }
 * @param {Record<string, string>} env
 * @param {string} mimeType
 * @param {string} fileName
 */
async function generateUploadUrl(env, mimeType, fileName) {
  const response = await fetch(`${WIX_API_ORIGIN}/site-media/v1/files/generate-upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: await appAccessToken(env) },
    body: JSON.stringify({ mimeType, fileName }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const result = response.ok ? await response.json().catch(() => null) : null;
  if (typeof result?.uploadUrl !== "string") {
    // A refused token is dropped, so the next request asks for a new one.
    if (response.status === 401 || response.status === 403) appToken = null;
    throw new Error(`Generate File Upload URL failed (${response.status}).`);
  }

  return result.uploadUrl;
}

/**
 * The app's access token, from the client-credentials grant, kept until shortly before it expires.
 * POST /oauth2/token  { grant_type: "client_credentials", client_id, client_secret }  → { access_token, expires_in }
 * @param {Record<string, string>} env
 */
async function appAccessToken(env) {
  if (appToken && appToken.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now()) {
    return appToken.value;
  }
  if (!env?.WIX_CLIENT_ID || !env.WIX_CLIENT_SECRET) {
    throw new Error("WIX_CLIENT_ID and WIX_CLIENT_SECRET are required.");
  }

  const response = await fetch(`${WIX_API_ORIGIN}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: env.WIX_CLIENT_ID,
      client_secret: env.WIX_CLIENT_SECRET,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const result = response.ok ? await response.json().catch(() => null) : null;
  if (typeof result?.access_token !== "string" || !(result.expires_in > 0)) {
    throw new Error(`The app token request failed (${response.status}).`);
  }
  appToken = { value: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 };

  return appToken.value;
}

/** @param {unknown} body @param {number} [status] */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
