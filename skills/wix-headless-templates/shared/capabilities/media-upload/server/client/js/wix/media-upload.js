// Browser half of the optional Media Upload capability on a server site: the twin of
// app/wix/media-upload/client.ts. The browser supplies the bytes and names a policy. It cannot
// choose a destination or make a privileged Wix call: the route /api/wix/media-upload on the
// server (server/wix/media-upload.mjs) checks the caller and the file against the policy.
//
// Declarations:
//   uploadMedia(policyId: string, file: File | Blob, fileName?: string): Promise<{ id: string, url?: string, uploadUrl: string }>
//     Uploads one file under the named policy. `id` and `url` are the Wix Media reference to
//     store in the field the upload is for. Throws an Error with the status when the route
//     refuses (401 not a member, 404 unknown policy, 413 too large, 415 type not allowed) or
//     the upload fails.

/**
 * @param {string} policyId
 * @param {File | Blob} file
 * @param {string} [fileName]
 * @returns {Promise<{id: string, url?: string, uploadUrl: string}>}
 */
export async function uploadMedia(policyId, file, fileName) {
  const mimeType = file.type;
  const ticket = await fetch("/api/wix/media-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      policyId,
      fileName: fileName ?? (typeof File !== "undefined" && file instanceof File ? file.name : "upload"),
      mimeType,
      sizeInBytes: file.size,
    }),
  });
  if (!ticket.ok) throw new Error(`Upload could not be authorized (${ticket.status})`);
  const { uploadUrl } = await ticket.json();

  const uploaded = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": mimeType },
    body: file,
  });
  const payload = await uploaded.json().catch(() => null);
  const media = payload?.file ?? payload;
  if (!uploaded.ok || !media?.id) throw new Error(`Upload failed (${uploaded.status})`);

  return { id: media.id, url: media.url, uploadUrl };
}
