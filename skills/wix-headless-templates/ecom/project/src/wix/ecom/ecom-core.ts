// eCom rules and DTO mapping, transport-agnostic: imported by the SDK transports beside this file
// and by the REST twin in templates/ecom/rest/. Type-only imports, so it stands alone when stripped.
// Raw entities may carry `_id` (SDK) or `id` (REST).
//
// The catalog is a CMS collection with the Catalog plugin: each data item is a sellable item, and
// Wix reads its name, price, image and quantity from the collection at every cart call. A cart line
// references it by the Wix CMS app id, the item id and the collection id.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/collection-management/data-collections/add-catalog-plugin.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/introduction.md
import type { Cart, CartAmount, CartLine, CatalogItem, CatalogQuery, CheckoutPaths, OrderReceipt } from "./types";

export type Raw = Record<string, any>;
export type ImgSrc = (value: any, width: number, height: number) => string;

/** The Wix CMS app: the `appId` of every catalogReference to a catalog collection's item. */
export const CMS_CATALOG_APP_ID = "e593b0bd-b783-45b8-97c2-873d42aacaf4";
/** The collection the seed creates when the plan names none. */
export const DEFAULT_COLLECTION = "Catalog";
/** The field keys of a catalog collection, as the seed creates it and the Catalog plugin maps it. */
export const FIELDS = { name: "title", price: "price", description: "description", image: "image", quantity: "quantity", sku: "sku" } as const;
export const DEFAULT_LIMIT = 50;

export const rawId = (raw: Raw | undefined | null): string => raw?._id ?? raw?.id ?? "";

// ---- money ------------------------------------------------------------------------------------------

/** A number in a currency, in the visitor's locale; the bare number when the currency is unknown. */
export function formatAmount(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "";
  if (!currency) return String(amount);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** Cart V2 money is { amount, convertedAmount } with no formatted string; the currency is the cart's. */
export function formatMoney(money: Raw | null | undefined, currency: string | null | undefined): string {
  const value = money?.convertedAmount ?? money?.amount;
  if (value == null || value === "") return "";
  return formatAmount(Number(value), currency);
}

const amountOf = (money: Raw | null | undefined): number => {
  const n = Number(money?.convertedAmount ?? money?.amount);
  return Number.isFinite(n) ? n : 0;
};

/** A TranslatableString in the buyer's language, else the merchant's. */
const translated = (t: Raw | string | null | undefined): string => (typeof t === "string" ? t : t?.translated ?? t?.original ?? "");

// ---- the catalog --------------------------------------------------------------------------------------

/** The sort of a catalog read as a field and a direction. */
export function catalogSort(sort: CatalogQuery["sort"] = "name"): { field: string; descending: boolean } {
  if (sort === "priceAsc") return { field: FIELDS.price, descending: false };
  if (sort === "priceDesc") return { field: FIELDS.price, descending: true };
  if (sort === "newest") return { field: "_createdDate", descending: true };
  return { field: FIELDS.name, descending: false };
}

export const pageLimit = (limit: number | undefined): number => Math.min(100, Math.max(1, Math.floor(limit ?? DEFAULT_LIMIT)));

/** POST /wix-data/v2/items/query body for one page of a catalog collection. */
export function catalogQueryBody({ collectionId = DEFAULT_COLLECTION, limit, skip = 0, sort }: CatalogQuery = {}): Raw {
  const s = catalogSort(sort);
  return {
    dataCollectionId: collectionId,
    query: { sort: [{ fieldName: s.field, order: s.descending ? "DESC" : "ASC" }], paging: { limit: pageLimit(limit), offset: Math.max(0, skip) } },
  };
}

/** POST /wix-data/v2/items/query body for the items with these ids (a cart's line images). */
export function itemsByIdBody(collectionId: string, ids: string[]): Raw {
  return { dataCollectionId: collectionId, query: { filter: { _id: { $in: ids } }, paging: { limit: Math.min(100, ids.length) } } };
}

/** A data item's `data` (REST) or the item itself (SDK) as a CatalogItem. */
export function toItem(raw: Raw, collectionId: string, currency: string, imgSrc: ImgSrc): CatalogItem {
  const price = Number(raw?.[FIELDS.price]);
  const quantity = raw?.[FIELDS.quantity];
  const tracked = typeof quantity === "number" && Number.isFinite(quantity);
  return {
    id: rawId(raw),
    collectionId,
    name: String(raw?.[FIELDS.name] ?? ""),
    description: String(raw?.[FIELDS.description] ?? ""),
    price: formatAmount(Number.isFinite(price) ? price : null, currency),
    priceAmount: Number.isFinite(price) ? price : 0,
    imageUrl: imgSrc(raw?.[FIELDS.image], 800, 800),
    sku: String(raw?.[FIELDS.sku] ?? ""),
    availableQuantity: tracked ? Math.max(0, quantity) : null,
    inStock: !tracked || quantity > 0,
  };
}

// ---- the cart -----------------------------------------------------------------------------------------

/**
 * The reference of a catalog collection's item. `options.collectionId` is required: without it the
 * add answers 400 "not found in the Catalog".
 */
export function catalogReference(itemId: string, collectionId: string = DEFAULT_COLLECTION): Raw {
  if (!itemId) throw new Error("An item id is needed to add to the cart.");
  return { appId: CMS_CATALOG_APP_ID, catalogItemId: itemId, options: { collectionId } };
}

/** The body of an add: { catalogItems: [{ quantity, catalogReference }] }. */
export function addBody(itemId: string, quantity = 1, collectionId: string = DEFAULT_COLLECTION): Raw {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("The quantity must be a whole number, 1 or more.");
  return { catalogItems: [{ quantity, catalogReference: catalogReference(itemId, collectionId) }] };
}

const refOf = (line: Raw): Raw | undefined => line?.source?.catalogReference ?? line?.catalogReference;

/** The collection a catalog line came from; "" on a custom line. */
export const lineCollectionId = (line: Raw): string => String(refOf(line)?.options?.collectionId ?? "");
export const lineItemId = (line: Raw): string => (refOf(line)?.appId === CMS_CATALOG_APP_ID ? String(refOf(line)?.catalogItemId ?? "") : "");

export function toLine(raw: Raw, currency: string, imgSrc: ImgSrc): CartLine {
  const available = raw.quantityInfo?.availableQuantity;
  return {
    lineItemId: rawId(raw),
    itemId: lineItemId(raw),
    name: translated(raw.name),
    quantity: raw.quantityInfo?.confirmedQuantity ?? raw.quantityInfo?.requestedQuantity ?? raw.quantity ?? 0,
    unitPrice: formatMoney(raw.pricing?.unitPrice ?? raw.pricing?.price, currency),
    linePrice: formatMoney(raw.pricing?.totalPrice, currency),
    availableQuantity: typeof available === "number" ? available : null,
    imageUrl: imgSrc(raw.attributes?.image, 300, 300),
    descriptionLines: ((raw.attributes?.descriptionLines ?? []) as Raw[])
      .map((d) => {
        const label = translated(d.name), value = translated(d.plainText) || translated(d.colorInfo);
        return label && value ? `${label}: ${value}` : value || label;
      })
      .filter(Boolean),
    available: !raw.status || raw.status === "IN_STOCK",
    custom: raw.customLineItem === true || !refOf(raw)?.catalogItemId,
  };
}

/** The estimate's totals, formatted; every field "" or [] until an estimate ran. */
export interface CartTotals {
  subtotal: string;
  discount: string;
  fees: CartAmount[];
  taxes: CartAmount[];
  pricesIncludeTax: boolean;
  total: string;
}

export const EMPTY_TOTALS: CartTotals = { subtotal: "", discount: "", fees: [], taxes: [], pricesIncludeTax: false, total: "" };

export const cartCurrency = (raw: Raw | null | undefined): string => raw?.customerInfo?.currencyCode ?? raw?.businessInfo?.currencyCode ?? raw?.currency ?? "";

/** The totals of a cart estimate (`summary.priceSummary`, named fees and taxes). */
export function summaryTotals(estimate: Raw | null | undefined, raw: Raw | null): CartTotals {
  const s: Raw = estimate?.summary ?? {};
  const currency = cartCurrency(raw) || cartCurrency(estimate?.cart);
  const ps: Raw = s.priceSummary ?? {};
  const named = (list: Raw[] | undefined, key: string): CartAmount[] =>
    (list ?? []).filter((x) => x && amountOf(x[key]) > 0).map((x) => ({ name: translated(x.name) || translated(x.translatedName), amount: formatMoney(x[key], currency) }));
  return {
    subtotal: formatMoney(ps.subtotal, currency),
    discount: amountOf(ps.discount) > 0 ? formatMoney(ps.discount, currency) : "",
    fees: named(s.additionalFees, "price"),
    taxes: named(s.taxSummary?.taxes, "amount"),
    pricesIncludeTax: s.taxSummary?.pricesIncludeTax === true,
    total: formatMoney(ps.total, currency),
  };
}

export function toCart(raw: Raw | null, totals: CartTotals, imgSrc: ImgSrc): Cart {
  const currency = cartCurrency(raw);
  const lines = ((raw?.lineItems ?? []) as Raw[]).map((l) => toLine(l, currency, imgSrc));
  const coupon: Raw | undefined = (raw?.coupons ?? [])[0];
  return {
    id: rawId(raw),
    lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: totals.subtotal,
    discount: totals.discount,
    fees: totals.fees,
    taxes: totals.taxes,
    pricesIncludeTax: totals.pricesIncludeTax || raw?.taxInfo?.pricesIncludeTax === true,
    total: totals.total,
    coupon: coupon && rawId(coupon) ? { id: rawId(coupon), code: coupon.code ?? "" } : null,
    currency,
  };
}

/** Lines without an image, grouped by their collection: what the transports join from the catalog. */
export function linesMissingImages(cart: Cart, raws: Raw[]): Map<string, Map<string, number[]>> {
  const wanted = new Map<string, Map<string, number[]>>();
  raws.forEach((raw, i) => {
    const line = cart.lines[i];
    const collectionId = lineCollectionId(raw);
    if (!line || line.imageUrl || !line.itemId || !collectionId) return;
    const byItem = wanted.get(collectionId) ?? new Map<string, number[]>();
    byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), i]);
    wanted.set(collectionId, byItem);
  });
  return wanted;
}

/** The application error code of an SDK or REST failure, if any. */
export function errorCode(err: unknown): string | undefined {
  const e = err as Raw | null | undefined;
  const code = e?.details?.applicationError?.code ?? e?.code;
  return typeof code === "string" ? code : undefined;
}

// Buyer copy for the codes a catalog cart meets; anything else keeps the API's message.
const CART_ERRORS: Record<string, string> = {
  ITEM_NOT_FOUND_IN_CATALOG: "This item is no longer available.",
  INVALID_CATALOG_REFERENCE: "This item is no longer available.",
  INSUFFICIENT_INVENTORY: "There are not enough of this item left.",
  APP_NOT_INSTALLED: "This site is not set up to sell yet.",
  ERROR_COUPON_DOES_NOT_EXIST: "That code doesn't exist. Check it and try again.",
  ERROR_COUPON_EXPIRED: "That code has expired.",
  ERROR_COUPON_NOT_APPLICABLE: "That code doesn't apply to this cart.",
};

/** A buyer-facing message for a failed cart call. */
export function cartErrorMessage(err: unknown, fallback = "Something went wrong with your cart. Please try again."): string {
  const code = errorCode(err);
  if (code && CART_ERRORS[code]) return CART_ERRORS[code];
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (/exceeds the available quantity/i.test(message)) return CART_ERRORS.INSUFFICIENT_INVENTORY;
  return message || fallback;
}

/** Read the add's result: a line that is missing or not IN_STOCK is a refusal. */
export function assertAdded(cart: Raw | null | undefined, itemId: string): void {
  const line = ((cart?.lineItems ?? []) as Raw[]).find((l) => refOf(l)?.catalogItemId === itemId);
  if (line?.status && line.status !== "IN_STOCK") throw new Error(`This item isn't available right now (${String(line.status).toLowerCase().replace(/_/g, " ")}).`);
  if (!line) throw new Error("The item couldn't be added.");
}

/** Refuse checkout for an empty cart or a line the catalog no longer sells: say which. */
export function assertCheckoutable(raw: Raw | null): void {
  const lines: Raw[] = raw?.lineItems ?? [];
  if (!lines.length) throw new Error("Your cart is empty.");
  const unavailable = lines.filter((l) => l.status && l.status !== "IN_STOCK");
  if (unavailable.length) throw new Error(`Some items are no longer available: ${unavailable.map((l) => translated(l.name)).filter(Boolean).join(", ")}.`);
  if (!rawId(raw)) throw new Error("Checkout couldn't start: the cart has no id.");
}

// ---- the hosted checkout --------------------------------------------------------------------------------

const DEFAULT_PATHS: Required<CheckoutPaths> = { thankYou: "/catalog/thank-you", cart: "/catalog/cart" };
const join = (origin: string, path: string): string => `${origin.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;

/**
 * POST /headless/v1/redirect-session body. In Cart V2 the cart is the checkout: its id is the
 * `checkoutId`. `origin` is the site's public https origin, listed on the OAuth app's allowed domains.
 */
export function redirectBody(cartId: string, origin: string, paths: CheckoutPaths = {}): Raw {
  if (!cartId) throw new Error("Checkout couldn't start: the cart has no id.");
  const p = { ...DEFAULT_PATHS, ...paths };
  return {
    ecomCheckout: { checkoutId: cartId },
    callbacks: origin ? { postFlowUrl: join(origin, p.cart), thankYouPageUrl: join(origin, p.thankYou) } : {},
  };
}

export function redirectUrl(session: Raw | null | undefined): string {
  const url = session?.redirectSession?.fullUrl;
  if (!url) throw new Error("Checkout couldn't start: no redirect URL returned.");
  return url;
}

// ---- the order ------------------------------------------------------------------------------------------

/** The order id the hosted checkout appends on return (`orderId`; some flows spell it `orderid`). */
export function orderIdFromSearch(search: string): string {
  const q = new URLSearchParams(search);
  return q.get("orderId") ?? q.get("orderid") ?? "";
}

export function toReceipt(order: Raw): OrderReceipt {
  const currency: string = order.currency ?? "";
  const contact: Raw = order.billingInfo?.contactDetails ?? order.recipientInfo?.contactDetails ?? {};
  return {
    orderNumber: order.number != null && String(order.number) !== "0" ? String(order.number) : "",
    buyerFirstName: contact.firstName ?? order.buyerInfo?.firstName ?? "",
    total: formatMoney(order.priceSummary?.total, currency),
    paid: order.paymentStatus === "PAID",
    lines: ((order.lineItems ?? []) as Raw[]).map((l) => ({
      name: translated(l.productName),
      quantity: l.quantity ?? 0,
      price: formatMoney(l.totalPriceAfterTax ?? l.totalPriceBeforeTax ?? l.price, currency),
    })),
  };
}

// ---- server-priced lines (Astro only: app-astro/pages/api/ecom/custom-checkout.ts) ---------------------

/** One line a server priced: a custom item of the cart, outside any catalog. */
export interface CustomLine {
  name: string;
  /** The unit price, as a number or a decimal string; 0 or more. */
  price: number | string;
  /** Default 1. */
  quantity?: number;
  /** A line under the name ("Engraving: For Dana"). */
  description?: { label: string; value: string };
  /** Default "SERVICE". */
  itemType?: "PHYSICAL" | "DIGITAL" | "SERVICE" | "GIFT_CARD";
}

/** A catalog item to put in the same cart as the server-priced lines. */
export interface CatalogLine {
  itemId: string;
  quantity?: number;
  collectionId?: string;
}

/**
 * POST /ecom/v2/carts body for a cart of server-priced lines, with optional catalog items beside
 * them. `openAccess` hands the cart to the first visitor who opens it: the caller creates it with
 * elevated permission and the visitor checks it out.
 */
export function customCartBody(lines: CustomLine[], catalog: CatalogLine[] = []): Raw {
  if (!lines.length && !catalog.length) throw new Error("A cart needs at least one line.");
  const customItems = lines.map((l) => {
    const price = Number(l.price);
    const quantity = l.quantity ?? 1;
    if (!l.name || l.name.length > 200) throw new Error("A custom line needs a name of 1 to 200 characters.");
    if (!Number.isFinite(price) || price < 0) throw new Error(`"${l.name}": the price must be a number, 0 or more.`);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error(`"${l.name}": the quantity must be a whole number, 1 or more.`);
    return {
      name: { original: l.name },
      quantityInfo: { requestedQuantity: quantity },
      pricing: { price: { amount: price.toFixed(2) } },
      attributes: {
        itemType: { preset: l.itemType ?? "SERVICE" },
        ...(l.description ? { descriptionLines: [{ name: { original: l.description.label }, plainText: { original: l.description.value } }] } : {}),
      },
    };
  });
  const catalogItems = catalog.map((c) => addBody(c.itemId, c.quantity ?? 1, c.collectionId).catalogItems[0]);
  return {
    cart: { source: { channelType: "WEB" }, customerInfo: { openAccess: true } },
    ...(customItems.length ? { customItems } : {}),
    ...(catalogItems.length ? { catalogItems } : {}),
  };
}

export function cartIdOf(res: Raw | null | undefined): string {
  const id = rawId(res?.cart) || rawId(res);
  if (!id) throw new Error("Checkout couldn't start: no cart id returned.");
  return id;
}
