// In-memory stand-in for wix/events/registration.ts, so seating-contract.test.mjs runs the stores
// without Wix. reset() sets what the "API" returns; calls records what the stores sent.
let state = {};
export const calls = { definitions: [], summary: [], seatCheckout: [], ticketCheckout: [] };

export function reset({ definitions, summary, toTiers }) {
  state = { definitions, summary, toTiers, fail: null };
  for (const k of Object.keys(calls)) calls[k] = [];
}

/** The next seat checkout fails with this Wix code; the summary then reads `summaryAfter`. */
export function failNextCheckout(code, summaryAfter) {
  state.fail = { code, summaryAfter };
}

/** Lets the stores' pending loads finish. */
export async function settled() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

export async function fetchTicketTiers(event) {
  calls.definitions.push(event.id);
  return state.toTiers(state.definitions, event);
}

export async function fetchTicketDefinitions(event) {
  calls.definitions.push(event.id);
  return state.definitions;
}

export async function fetchSeatingSummary(externalId) {
  calls.summary.push(externalId);
  return state.summary?.plan ? state.summary : null;
}

export async function startSeatCheckout(event, tickets, paths) {
  calls.seatCheckout.push({ event, tickets, paths });
  if (state.fail) {
    const { code, summaryAfter } = state.fail;
    state.fail = null;
    if (summaryAfter) state.summary = summaryAfter;
    throw Object.assign(new Error(code), { code });
  }
  return { kind: "redirect", url: "https://checkout.example.test" };
}

export async function startTicketCheckout(event, selections) {
  calls.ticketCheckout.push({ event, selections });
  return { kind: "redirect", url: "https://checkout.example.test" };
}

export async function submitRsvp() {
  return { kind: "rsvpConfirmed", status: "YES" };
}
