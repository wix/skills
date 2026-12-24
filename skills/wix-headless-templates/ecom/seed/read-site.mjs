// What the site sells from CMS: the collections that carry the Catalog plugin, with their items.
//   node <SKILL_ROOT>/templates/ecom/seed/read-site.mjs [--site <siteId>] [--limit <n>]
import { runReader } from "../../shared/seed/read-site.mjs";

const WIX_DATA_APP_ID = "e593b0bd-b783-45b8-97c2-873d42aacaf4";
const ECOM_PLATFORM_APP_ID = "1380b703-ce81-ff05-f115-39571d94dfcd";
const D = "https://dev.wix.com/docs/api-reference/business-solutions/cms";

await runReader({
  vertical: "ecom",
  appId: WIX_DATA_APP_ID,
  async read(api, { limit }) {
    const ecomInstalled = await api.installed(ECOM_PLATFORM_APP_ID);
    const r = await api.call({ method: "GET", path: "/wix-data/v2/collections?paging.limit=100", docs: `${D}/collection-management/data-collections/list-data-collections` });
    const catalogs = (r.collections ?? []).filter((c) => (c.plugins ?? []).some((p) => p.type === "CATALOG"));
    const pages = await Promise.all(catalogs.map((c) => api.tryCall({
      path: "/wix-data/v2/items/query",
      body: { dataCollectionId: c.id, query: { paging: { limit } }, returnTotalCount: true },
      docs: `${D}/data-items/query-data-items`,
    })));
    return {
      ecomInstalled,
      catalogCount: catalogs.length,
      catalogs: catalogs.map((c, i) => {
        const options = (c.plugins ?? []).find((p) => p.type === "CATALOG")?.catalogOptions ?? {};
        const name = options.nameFieldKey ?? "title", price = options.priceFieldKey ?? "price", quantity = options.quantityFieldKey, image = options.imageFieldKey;
        const rows = pages[i]?.dataItems ?? [];
        return {
          id: c.id,
          displayName: c.displayName ?? c.id,
          read: c.permissions?.read ?? null,
          fields: options,
          itemCount: pages[i]?.pagingMetadata?.total ?? rows.length,
          items: rows.map((d) => ({
            id: d.id ?? d.data?._id,
            name: d.data?.[name] ?? null,
            price: d.data?.[price] ?? null,
            quantity: quantity ? d.data?.[quantity] ?? null : null,
            image: image ? !!d.data?.[image] : false,
          })),
        };
      }),
    };
  },
});
