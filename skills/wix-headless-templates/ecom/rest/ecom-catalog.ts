// The catalog over REST: the twin of app/wix/ecom/ecom-catalog.ts. Same exports, same DTOs; the
// rules and mappers come from ecom-core (the same file the SDK transport uses). The reads run with
// the visitor token: the collection's read permission is ANYONE (the seed sets it).
// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/query-data-items.md
// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/get-data-item.md
import { WixApiError, wixRequest } from "../../shared/rest/client.js";
import { imgSrc } from "../../shared/rest/media.js";
import { DEFAULT_COLLECTION, catalogQueryBody, itemsByIdBody, pageLimit, toItem, type Raw } from "../app/wix/ecom/ecom-core.js";
import type { CatalogItem, CatalogPage, CatalogQuery } from "../app/wix/ecom/types.js";

// A collection's price is a bare number: the currency is the site's, read once.
// GET /ecom/v1/ecommerce-settings?fields=BUSINESS_INFO → { ecommerceSettings: { businessInfo: { currency } } }
let siteCurrencyPromise: Promise<string> | null = null;
export function siteCurrency(): Promise<string> {
  siteCurrencyPromise ??= wixRequest<Raw>("/ecom/v1/ecommerce-settings", { method: "GET", query: { fields: ["BUSINESS_INFO"] } })
    .then((res) => String(res?.ecommerceSettings?.businessInfo?.currency ?? ""))
    .catch(() => { siteCurrencyPromise = null; return ""; });
  return siteCurrencyPromise;
}

/**
 * One page of a catalog collection, sorted by name unless `sort` says otherwise.
 * POST /wix-data/v2/items/query  { dataCollectionId, query: { sort: [{ fieldName, order }], paging: { limit, offset } } }
 * → { dataItems: [{ id, data: { _id, title, price, … } }], pagingMetadata: { count, offset, hasNext? } }
 */
export async function fetchItems(query: CatalogQuery = {}): Promise<CatalogPage> {
  const collectionId = query.collectionId ?? DEFAULT_COLLECTION;
  const [res, currency] = await Promise.all([wixRequest<Raw>("/wix-data/v2/items/query", { body: catalogQueryBody(query) }), siteCurrency()]);
  const rows = (res?.dataItems ?? []) as Raw[];
  const hasNext = typeof res?.pagingMetadata?.hasNext === "boolean" ? res.pagingMetadata.hasNext : rows.length === pageLimit(query.limit);
  return { items: rows.map((d) => toItem(d.data ?? {}, collectionId, currency, imgSrc)), hasNext };
}

/**
 * One item by id; null when the collection has none with that id (404).
 * GET /wix-data/v2/items/{id}?dataCollectionId=…  → { dataItem: { data } }
 */
export async function fetchItem(itemId: string, collectionId: string = DEFAULT_COLLECTION): Promise<CatalogItem | null> {
  if (!itemId) return null;
  try {
    const [res, currency] = await Promise.all([
      wixRequest<Raw>(`/wix-data/v2/items/${encodeURIComponent(itemId)}`, { method: "GET", query: { dataCollectionId: collectionId } }),
      siteCurrency(),
    ]);
    return res?.dataItem?.data ? toItem(res.dataItem.data, collectionId, currency, imgSrc) : null;
  } catch (e) {
    if (e instanceof WixApiError && e.status === 404) return null;
    throw e;
  }
}

/**
 * The items with these ids, in no particular order (a cart's line images).
 * POST /wix-data/v2/items/query  { dataCollectionId, query: { filter: { _id: { $in: [...] } }, paging: { limit } } }
 */
export async function fetchItemsById(ids: string[], collectionId: string = DEFAULT_COLLECTION): Promise<CatalogItem[]> {
  if (!ids.length) return [];
  const [res, currency] = await Promise.all([wixRequest<Raw>("/wix-data/v2/items/query", { body: itemsByIdBody(collectionId, ids) }), siteCurrency()]);
  return ((res?.dataItems ?? []) as Raw[]).map((d) => toItem(d.data ?? {}, collectionId, currency, imgSrc));
}
