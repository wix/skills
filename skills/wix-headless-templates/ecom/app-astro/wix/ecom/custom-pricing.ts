// SERVER ONLY. The prices this site sets in code: one function per kind of server-priced purchase
// (a quote, a configured product, a fee beside a catalog item). The endpoint in
// pages/api/ecom/custom-checkout.ts calls the function named by the request's `kind` with the
// request's `input`, and builds the cart from what it returns.
//
// A function validates its input and computes every price itself. It never takes a price, a name
// or a total from the input: the input is the buyer's choice (a size, a text, a catalog item id),
// not the bill. Return null to refuse the input.
//
//   export const QUOTES: Quotes = {
//     engraving(input) {
//       const { itemId, text } = input as { itemId?: unknown; text?: unknown };
//       if (typeof itemId !== "string" || typeof text !== "string" || !text.trim() || text.length > 40) return null;
//       return {
//         lines: [{ name: "Engraving", price: 7, description: { label: "Text", value: text.trim() } }],
//         catalog: [{ itemId }],
//       };
//     },
//   };
import type { CatalogLine, CustomLine } from "./ecom-core";

export interface CustomQuote {
  /** The server-priced lines. */
  lines: CustomLine[];
  /** Catalog items to put in the same cart, at their catalog price. */
  catalog?: CatalogLine[];
}

export type Quotes = Record<string, (input: unknown) => CustomQuote | null | Promise<CustomQuote | null>>;

/** Empty until the site defines a kind: the endpoint answers 404 for every request. */
export const QUOTES: Quotes = {};
