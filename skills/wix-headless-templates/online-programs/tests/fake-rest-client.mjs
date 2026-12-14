// In-memory stand-in for shared/rest/client.ts, so contract.test.mjs runs the REST twin and the stores
// without Wix (Node's type stripping can't load client.ts). respond(fn) sets the answer per request —
// fn(method, path, body, query) returns the JSON or throws a WixApiError; requests records each call.
export const requests = [];

export class WixApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details ?? (code ? { applicationError: { code } } : undefined);
  }
}

let answer = () => null;

export function respond(fn) {
  answer = fn;
  requests.length = 0;
}

export async function wixRequest(path, { method = 'POST', body, query } = {}) {
  requests.push({ method, path, body, query });
  return structuredClone(await answer(method, path, body, query));
}
