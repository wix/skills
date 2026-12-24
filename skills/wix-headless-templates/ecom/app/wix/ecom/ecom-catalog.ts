// The catalog over the SDK: the items of a catalog collection (a CMS collection with the Catalog
// plugin) as CatalogItem DTOs. Rules and mappers are in ./ecom-core (shared with the REST twin in
// templates/ecom/rest/); this file is the transport only. The reads run as the visitor: the
// collection's read permission is ANYONE (the seed sets it).
// docs: https://dev.wix.com/docs/sdk/business-solutions/data/items/query.md
// docs: https://dev.wix.com/docs/sdk/business-solutions/data/items/get.md
import { items as itemsModule } from "@wix/data";
import { wixFetch, wixModule } from "../sdk";
import { imgSrc } from "../media";
import { DEFAULT_COLLECTION, catalogSort, pageLimit, toItem, type Raw } from "./ecom-core";
import type { CatalogItem, CatalogPage, CatalogQuery } from "./types";

const items = wixModule(itemsModule);

// A collection's price is a bare number: the currency is the site's, read once from the eCommerce
// settings; "" when refused, and prices then render as bare numbers. A plain authenticated fetch:
// the SDK module's call is refused by CORS when it runs in a browser.
// GET /ecom/v1/ecommerce-settings?fields=BUSINESS_INFO → { ecommerceSettings: { businessInfo: { currency } } }
let siteCurrencyPromise: Promise<string> | null = null;
export function siteCurrency(): Promise<string> {
  siteCurrencyPromise ??= wixFetch("/ecom/v1/ecommerce-settings?fields=BUSINESS_INFO")
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((res: Raw) => String(res?.ecommerceSettings?.businessInfo?.currency ?? ""))
    .catch(() => { siteCurrencyPromise = null; return ""; });
  return siteCurrencyPromise;
}

/** One page of a catalog collection, sorted by name unless `sort` says otherwise. */
export async function fetchItems(query: CatalogQuery = {}): Promise<CatalogPage> {
  const collectionId = query.collectionId ?? DEFAULT_COLLECTION;
  const s = catalogSort(query.sort);
  let q = items.query(collectionId);
  q = s.descending ? q.descending(s.field) : q.ascending(s.field);
  const [res, currency] = await Promise.all([q.limit(pageLimit(query.limit)).skip(Math.max(0, query.skip ?? 0)).find(), siteCurrency()]);
  return { items: ((res.items ?? []) as Raw[]).map((raw) => toItem(raw, collectionId, currency, imgSrc)), hasNext: res.hasNext() };
}

/** One item by id; null when the collection has none with that id. */
export async function fetchItem(itemId: string, collectionId: string = DEFAULT_COLLECTION): Promise<CatalogItem | null> {
  if (!itemId) return null;
  const [raw, currency] = await Promise.all([items.get(collectionId, itemId).catch(() => null), siteCurrency()]);
  return raw ? toItem(raw as Raw, collectionId, currency, imgSrc) : null;
}

/** The items with these ids, in no particular order (a cart's line images). */
export async function fetchItemsById(ids: string[], collectionId: string = DEFAULT_COLLECTION): Promise<CatalogItem[]> {
  if (!ids.length) return [];
  const [res, currency] = await Promise.all([items.query(collectionId).hasSome("_id", ids).limit(Math.min(100, ids.length)).find(), siteCurrency()]);
  return ((res.items ?? []) as Raw[]).map((raw) => toItem(raw, collectionId, currency, imgSrc));
}
