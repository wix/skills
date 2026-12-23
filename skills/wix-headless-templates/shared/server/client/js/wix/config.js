// The site's public OAuth client ID, as the shipped data layer imports it. On a server site the
// server knows it (WIX_CLIENT_ID in its environment) and writes it into the wixSession cookie with
// the session, so nothing is written into this file per site.
function sessionClientId() {
  const cookie = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("wixSession="));

  try {
    return JSON.parse(decodeURIComponent(cookie?.slice("wixSession=".length) ?? "")).clientId ?? "";
  } catch {
    return "";
  }
}

/** @type {string} Empty on a page the server did not render. */
export const WIX_CLIENT_ID = sessionClientId();
