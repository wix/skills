// The upload policies of this site, read by ./media-upload.mjs. `deploy.mjs --stack server`
// writes this file from plan.capabilities.mediaUpload; on a site set up through the Wix MCP it
// starts empty and the site's policies are written here. Data only: the route owns the checks.
//
// One entry per kind of upload the site takes:
//   { id: "gallery-artwork", accept: ["image/png", "image/jpeg"], maxBytes: 5242880, audience: "members" }
// `audience` is "members" (the default: a logged-in member only) or "visitors" (anyone).
/** @type {import("./media-upload.mjs").MediaUploadPolicy[]} */
export const mediaUploadPolicies = [];
