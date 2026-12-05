// In-memory stand-in for shared/rest/client.ts, so seating-contract.test.mjs runs the REST twin
// without Wix (Node's type stripping can't load client.ts), and the static stack's built files as
// their js/wix/client.js. respond() sets the answer per request; requests records "METHOD path".
export const requests = [];

/** The error class the built modules import beside wixRequest. */
export class WixApiError extends Error {}
let answer = () => null;

export function respond(fn) {
  answer = fn;
  requests.length = 0;
}

export async function wixRequest(path, { method = 'POST', body } = {}) {
  requests.push(`${method} ${path}`);
  return structuredClone(answer(path, body));
}
