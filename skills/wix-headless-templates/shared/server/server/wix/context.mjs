import { AsyncLocalStorage } from "node:async_hooks";

/** @type {AsyncLocalStorage<import("./session.mjs").Session>} */
const requestSession = new AsyncLocalStorage();

/**
 * Run a route handler with its session as the one the data layer calls Wix with.
 * @template T
 * @param {import("./session.mjs").Session} session
 * @param {() => T} handler
 * @returns {T}
 */
export function runWithSession(session, handler) {
  return requestSession.run(session, handler);
}

/**
 * The session of the request being handled.
 * @returns {import("./session.mjs").Session}
 * @throws When called outside a route handler, where no visitor or member is known.
 */
export function currentSession() {
  const session = requestSession.getStore();
  if (!session) {
    throw new Error(
      "No request session. The Wix data layer runs inside a route handler: call it from the handler, not at module load.",
    );
  }

  return session;
}
