// eCom seed: a BUILD-TIME script, never shipped in the app. Run from the project root (where
// wix.config.json lives) with a plan file:
//
//   node <SKILL_ROOT>/templates/ecom/seed/seed-ecom.mjs plan.json
//
// It mints its own site token via the Wix CLI, sets the site currency when the plan names one,
// installs Wix CMS and the eCom platform (cart, checkout, orders) if needed, creates the catalog
// collection, adds the Catalog plugin to it, resolves the items' images in one parallel wave,
// inserts the items and verifies they read back. Prints a JSON result to stdout.
//
// Plan shape (see SEED.md):
//   { "currency"?: "USD", "collectionId"?: "Catalog", "displayName"?: "Catalog",
//     "items": [{ "name", "price" (number, 0 or more), "description"?, "quantity"? (whole number; on every item or on none),
//                 "sku"?, "imageMediaId"? | "imageUrl"? | "imagePath"? | "imagePrompt"? }] }
//
// Seeding is ADDITIVE and idempotent: an existing collection is used as it is, an item whose name
// the collection already holds is left as it is, nothing is deleted or overwritten. Every call
// below carries a docs: line with its reference page.
import { setSiteCurrency } from "../../shared/seed/site.mjs";
import { resolveItemImages } from "../../shared/seed/images.mjs";
import { seedSiteId } from "../../shared/seed/site-context.mjs";
import { wixToken } from "../../shared/seed/wix-cli.mjs";
import { isMain } from "../../shared/seed/main.mjs";
import { readFileSync } from "node:fs";

const API = "https://www.wixapis.com";
export const WIX_DATA_APP_ID = "e593b0bd-b783-45b8-97c2-873d42aacaf4"; // Wix CMS: the catalog's home and the catalogReference appId
export const ECOM_PLATFORM_APP_ID = "1380b703-ce81-ff05-f115-39571d94dfcd"; // cart, checkout and orders
export const DEFAULT_COLLECTION = "Catalog";
// The field keys the shipped data layer reads (app/wix/ecom/ecom-core.ts FIELDS) and the plugin maps.
const FIELDS = [
  { key: "title", displayName: "Name", type: "TEXT" },
  { key: "price", displayName: "Price", type: "NUMBER" },
  { key: "description", displayName: "Description", type: "TEXT" },
  { key: "image", displayName: "Image", type: "IMAGE" },
  { key: "quantity", displayName: "Quantity", type: "NUMBER" },
  { key: "sku", displayName: "SKU", type: "TEXT" },
];
const CATALOG_OPTIONS = { nameFieldKey: "title", priceFieldKey: "price", descriptionFieldKey: "description", imageFieldKey: "image", skuFieldKey: "sku" };
const QUANTITY_OPTION = { quantityFieldKey: "quantity" };

// Stock is tracked for the whole collection or not at all. Once the plugin maps a quantity field,
// Wix sells an item only up to its quantity, and an item with no quantity counts as 0: sold out.
// So the plan gives a quantity on every item (tracked) or on none (unlimited).
export function tracksQuantity(items) {
  const withQuantity = items.filter((item) => item.quantity != null).length;
  if (withQuantity && withQuantity !== items.length) {
    throw new Error("give \"quantity\" on every item or on none: in a catalog that tracks stock, an item without a quantity is sold out");
  }
  return withQuantity > 0;
}

export function makeCtx({ cwd = process.cwd() } = {}) {
  // The content site: the config's site, or the parent on a migration preview (site-context.mjs stops
  // a seed there unless --allow-parent is passed after the user confirmed).
  const siteId = seedSiteId({ cwd, argv: process.argv });
  const token = wixToken(siteId, cwd);
  return { token, siteId };
}

async function req(ctx, path, { method = "POST", body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${ctx.token}`, "wix-site-id": ctx.siteId, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json).slice(0, 400)}`);
    e.status = res.status;
    throw e;
  }
  return json;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A new site's Wix Data backend can fail its first calls while it provisions (403, 400 WDE0117,
// 5xx). The same body is sent once more after 3 s, then the error stands.
async function reqRetryOnce(ctx, path, opts) {
  try {
    return await req(ctx, path, opts);
  } catch (e) {
    const m = String(e.message);
    if (/-> (403|5\d\d):/.test(m) || m.includes("WDE0117")) {
      await sleep(3000);
      return req(ctx, path, opts);
    }
    throw e;
  }
}

// ---- plan → item data -------------------------------------------------------------------------------

export function buildItem(item, file) {
  const name = String(item.name ?? "").trim();
  if (!name) throw new Error("every item needs a name");
  const price = Number(item.price);
  if (item.price == null || item.price === "" || !Number.isFinite(price) || price < 0) throw new Error(`"${name}": price must be a number, 0 or more`);
  if (item.quantity != null && (!Number.isInteger(item.quantity) || item.quantity < 0)) throw new Error(`"${name}": quantity must be a whole number, 0 or more`);
  return {
    title: name,
    price,
    ...(item.description ? { description: String(item.description) } : {}),
    ...(item.quantity != null ? { quantity: item.quantity } : {}),
    ...(item.sku ? { sku: String(item.sku) } : {}),
    ...(file?.url ? { image: file.url } : {}),
  };
}

// ---- operations ------------------------------------------------------------------------------------

// Installing an app that is already installed returns 200. The eCom platform installs on its own:
// a site needs no Stores or Bookings for a cart.
// docs: https://dev.wix.com/docs/api-reference/articles/work-with-wix-apis/platform/about-apps-created-by-wix.md
export async function installApp(ctx, appDefId) {
  try {
    await req(ctx, "/apps-installer-service/v1/app-instance/install", { body: { tenant: { tenantType: "SITE", id: ctx.siteId }, appInstance: { appDefId, enabled: true } } });
    return true;
  } catch (e) {
    return `not installed (${String(e.message).slice(0, 160)})`;
  }
}

// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/collection-management/data-collections/get-data-collection.md
export async function getCollection(ctx, id) {
  try {
    return (await reqRetryOnce(ctx, `/wix-data/v2/collections/${encodeURIComponent(id)}`, { method: "GET" })).collection ?? null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// Read permission ANYONE: the catalog is public, and a visitor's query of a collection without it
// returns no items. Writes stay with the owner.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/collection-management/data-collections/create-data-collection.md
export async function createCatalogCollection(ctx, { id = DEFAULT_COLLECTION, displayName } = {}) {
  const existing = await getCollection(ctx, id);
  if (existing) return { collection: existing, created: false };
  const r = await reqRetryOnce(ctx, "/wix-data/v2/collections", { body: { collection: {
    id,
    displayName: displayName ?? id,
    fields: FIELDS,
    permissions: { insert: "ADMIN", update: "ADMIN", remove: "ADMIN", read: "ANYONE" },
  } } });
  return { collection: r.collection ?? { id }, created: true };
}

const hasCatalogPlugin = (collection) => (collection?.plugins ?? []).some((p) => p.type === "CATALOG");

// The plugin is what makes the collection's items sellable: Wix reads name, price, image and
// quantity from the mapped fields at every cart call. The call fails on a collection that has it.
// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/collection-management/data-collections/add-catalog-plugin.md
export async function addCatalogPlugin(ctx, collection, { trackQuantity = false } = {}) {
  if (hasCatalogPlugin(collection)) return "already";
  const keys = new Set((collection.fields ?? []).map((f) => f.key));
  const missing = [CATALOG_OPTIONS.nameFieldKey, CATALOG_OPTIONS.priceFieldKey].filter((k) => keys.size && !keys.has(k));
  if (missing.length) throw new Error(`collection "${collection.id}" exists without the field(s) ${missing.join(", ")}: the catalog needs "title" (TEXT) and "price" (NUMBER). Use another collectionId.`);
  const catalogOptions = Object.fromEntries(Object.entries({ ...CATALOG_OPTIONS, ...(trackQuantity ? QUANTITY_OPTION : {}) }).filter(([, key]) => !keys.size || keys.has(key)));
  await req(ctx, "/wix-data/v2/collections/add-catalog-plugin", { body: { dataCollectionId: collection.id, catalogOptions } });
  return "added";
}

// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/query-data-items.md
export async function existingItems(ctx, dataCollectionId) {
  const out = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await reqRetryOnce(ctx, "/wix-data/v2/items/query", { body: { dataCollectionId, query: { paging: { limit: 100, offset } } } });
    const page = r.dataItems ?? [];
    out.push(...page.map((d) => ({ id: d.id ?? d.data?._id, name: d.data?.title ?? "" })));
    if (page.length < 100) break;
  }
  return out;
}

// docs: https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/bulk-insert-data-items.md
export async function insertItems(ctx, dataCollectionId, rows) {
  if (!rows.length) return { ids: [], failures: 0 };
  const r = await reqRetryOnce(ctx, "/wix-data/v2/bulk/items/insert", { body: { dataCollectionId, dataItems: rows.map((data) => ({ data })), returnEntity: true } });
  const results = [...(r.results ?? [])].sort((a, b) => (a.itemMetadata?.originalIndex ?? 0) - (b.itemMetadata?.originalIndex ?? 0));
  return { ids: results.map((x) => x.dataItem?.id ?? x.itemMetadata?.id ?? null), failures: r.bulkActionMetadata?.totalFailures ?? 0 };
}

/**
 * ONE-CALL seed: site currency (if named), the two apps, the collection and its Catalog plugin,
 * the images in one wave, the items, a read back.
 */
export async function setupEcom(ctx, { items = [], currency, collectionId = DEFAULT_COLLECTION, displayName } = {}) {
  if (!items.length) throw new Error("plan.items is empty: nothing to seed");
  for (const item of items) buildItem(item); // every refusal before the first write
  const trackQuantity = tracksQuantity(items);
  // Before any priced content: a collection's price is a bare number in the site currency.
  if (currency) await setSiteCurrency(ctx, currency);
  const installed = { cms: await installApp(ctx, WIX_DATA_APP_ID), ecom: await installApp(ctx, ECOM_PLATFORM_APP_ID) };
  const { collection, created } = await createCatalogCollection(ctx, { id: collectionId, displayName });
  const plugin = await addCatalogPlugin(ctx, collection, { trackQuantity });
  // An existing catalog keeps its own rule; the plan must agree with it, or its new items would be
  // sold out (tracked, no quantity) or their quantities ignored (not tracked).
  const tracked = plugin === "already" ? Boolean((collection.plugins ?? []).find((p) => p.type === "CATALOG")?.catalogOptions?.quantityFieldKey) : trackQuantity;
  if (tracked !== trackQuantity) {
    throw new Error(`collection "${collectionId}" ${tracked ? "tracks stock: give \"quantity\" on every item" : "does not track stock: leave \"quantity\" out, or use another collectionId"}`);
  }

  const before = created ? [] : await existingItems(ctx, collectionId);
  const held = new Set(before.map((x) => x.name));
  const fresh = items.filter((item) => !held.has(String(item.name).trim()));
  const files = await resolveItemImages(ctx, fresh.map((item) => ({
    mediaId: item.imageMediaId,
    url: item.imageUrl,
    path: item.imagePath,
    prompt: item.imagePrompt,
    displayName: `${String(item.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item"}.png`,
  })));
  const inserted = await insertItems(ctx, collectionId, fresh.map((item, i) => buildItem(item, files[i])));

  // A 200 on insert does not prove the items are stored: read them back.
  let after = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    after = await existingItems(ctx, collectionId);
    if (after.length >= before.length + fresh.length - inserted.failures) break;
    await sleep(1000 * (attempt + 1));
  }
  const wantedImages = fresh.filter((item) => item.imageMediaId || item.imageUrl || item.imagePath || item.imagePrompt).length;
  return {
    installed,
    collection: { id: collectionId, created, catalogPlugin: plugin, tracksQuantity: tracked },
    items: items.map((item) => {
      const name = String(item.name).trim();
      return { id: after.find((x) => x.name === name)?.id ?? null, name, created: !held.has(name) };
    }),
    itemsInCollection: after.length,
    ...(inserted.failures ? { insertFailures: inserted.failures } : {}),
    imagesAttached: files.filter(Boolean).length,
    ...(wantedImages > files.filter(Boolean).length ? { imagesFailed: wantedImages - files.filter(Boolean).length } : {}),
    preexisting: before.filter((x) => !items.some((item) => String(item.name).trim() === x.name)).map((x) => x.name),
    notes: ["Taking real orders needs a plan that accepts payments and a connected payment method in the dashboard; until then the hosted checkout tells the buyer the site cannot accept payments."],
  };
}

// ---- CLI entry ----------------------------------------------------------------------------------

if (isMain(import.meta.url)) {
  const planPath = process.argv[2];
  if (!planPath) {
    console.error("usage: node seed-ecom.mjs <plan.json>   (run from the project root)");
    process.exit(1);
  }
  const plan = JSON.parse(readFileSync(planPath, "utf8"));
  setupEcom(makeCtx(), plan)
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
