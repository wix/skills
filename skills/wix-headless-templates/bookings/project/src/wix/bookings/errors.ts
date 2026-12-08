// A server page's answer to a bookings read that threw. The readers never catch: an error propagates
// as the read threw it, and the page's catch hands it here. Copy as-is.
import { isInvalidFilter, isNotFound } from "./services-core";

/** 404 when the read threw because the item doesn't exist; 400 when Wix rejected the URL's filter; else 500, logged. */
export function readFailureResponse(e: unknown, what: string): Response {
  if (isNotFound(e)) return new Response(null, { status: 404 });
  if (isInvalidFilter(e)) return new Response(null, { status: 400 });
  console.error(`${what} failed to load`, e);
  return new Response(null, { status: 500 });
}
