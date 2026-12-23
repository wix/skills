// The site's public OAuth client ID, as the shipped data layer imports it. The server reads it
// from its environment (WIX_CLIENT_ID), so entry.mjs sets it on each request.

/** @type {string} */
export let WIX_CLIENT_ID = "";

/** @param {string} clientId */
export function setWixClientId(clientId) {
  WIX_CLIENT_ID = clientId;
}
