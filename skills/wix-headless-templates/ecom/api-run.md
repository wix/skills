# eCom: the calls of a build through the Wix tools

For steps 3 to 5 of the cold start (`wix-headless-cold-start/headless-kit.md`): the call that
installs the apps and creates the catalog, what the pages import, and the visitor read for the
check.

## Steps 3 and 4: install the apps and create the catalog

One `ExecuteWixAPI` function with `siteId` and `scope: 'site'`. Change only the plan at the top.

```javascript
async function run() {
  const plan = {
    collectionId: 'Catalog',
    items: [
      { name: 'Oak Cutting Board', price: 48, quantity: 5, description: 'End-grain oak, oiled by hand.', sku: 'OAK-1',
        imageUrl: 'https://images.unsplash.com/photo-1606787366850-de6330128bfc?w=1200' },
      { name: 'Beeswax Polish', price: 12, quantity: 20, description: 'A tin of board polish.' }
    ]
  };

  const api = async (method, path, body) =>
    (await wix.request({ scope: 'site', method, url: `https://www.wixapis.com${path}`, body })).data;
  const id = plan.collectionId || 'Catalog';

  const withQuantity = plan.items.filter((item) => item.quantity != null).length;
  if (withQuantity && withQuantity !== plan.items.length) throw new Error('give quantity on every item or on none');
  const trackQuantity = withQuantity > 0;

  for (const appDefId of ['e593b0bd-b783-45b8-97c2-873d42aacaf4', '1380b703-ce81-ff05-f115-39571d94dfcd']) {   // Wix CMS, then the eCom platform
    await api('POST', '/apps-installer-service/v1/app-instance/install',
      { tenant: { tenantType: 'SITE', id: siteId }, appInstance: { appDefId, enabled: true } });
  }

  let collection = null;
  try { collection = (await api('GET', `/wix-data/v2/collections/${encodeURIComponent(id)}`)).collection; } catch (e) { collection = null; }
  const existed = !!collection;
  if (!collection) {
    const fields = [
      { key: 'title', displayName: 'Name', type: 'TEXT' },
      { key: 'price', displayName: 'Price', type: 'NUMBER' },
      { key: 'description', displayName: 'Description', type: 'TEXT' },
      { key: 'image', displayName: 'Image', type: 'IMAGE' },
      { key: 'quantity', displayName: 'Quantity', type: 'NUMBER' },
      { key: 'sku', displayName: 'SKU', type: 'TEXT' }
    ];
    const permissions = { insert: 'ADMIN', update: 'ADMIN', remove: 'ADMIN', read: 'ANYONE' };
    collection = (await api('POST', '/wix-data/v2/collections',
      { collection: { id, displayName: plan.displayName || id, fields, permissions } })).collection;
  }
  if (!(collection.plugins || []).some((p) => p.type === 'CATALOG')) {
    const catalogOptions = { nameFieldKey: 'title', priceFieldKey: 'price', descriptionFieldKey: 'description',
      imageFieldKey: 'image', skuFieldKey: 'sku', ...(trackQuantity ? { quantityFieldKey: 'quantity' } : {}) };
    await api('POST', '/wix-data/v2/collections/add-catalog-plugin', { dataCollectionId: id, catalogOptions });
  }

  const held = existed
    ? ((await api('POST', '/wix-data/v2/items/query', { dataCollectionId: id, query: { paging: { limit: 100 } } })).dataItems || [])
      .map((d) => d.data.title)
    : [];
  const fresh = plan.items.filter((item) => !held.includes(item.name));
  const failed = [];
  const rows = [];
  for (const item of fresh) {
    const data = { title: item.name, price: Number(item.price) };
    if (item.description) data.description = item.description;
    if (item.quantity != null) data.quantity = item.quantity;
    if (item.sku) data.sku = item.sku;
    // The image: imageUrl, or imageMediaId for a file of the site's Media Manager.
    if (item.imageMediaId) data.image = `https://static.wixstatic.com/media/${item.imageMediaId}`;
    else if (item.imageUrl) {
      try {
        data.image = (await api('POST', '/site-media/v1/files/import',
          { url: item.imageUrl, mimeType: 'image/png', displayName: `${item.name}.png` })).file.url;
      } catch (e) {
        failed.push({ image: item.name, error: String(e.message).slice(0, 200) });
      }
    }
    rows.push({ data });
  }
  const inserted = rows.length
    ? (await api('POST', '/wix-data/v2/bulk/items/insert', { dataCollectionId: id, dataItems: rows, returnEntity: true })).results || []
    : [];
  return {
    collection: { id, existed, tracksQuantity: trackQuantity },
    created: inserted.map((r) => ({ id: r.dataItem && r.dataItem.id, name: r.dataItem && r.dataItem.data.title })),
    left: held,
    failed
  };
}
```

An item takes `name`, `price` (a number in the site currency), `description`, `sku`, and `quantity`
on every item of the plan or on none: with quantities the catalog tracks stock, and an item without
one is sold out; without them every item is always available. Its image is `imageUrl`, or
`imageMediaId` for a file in the site's Media Manager. An item with a name that the collection
already has is left as it is (`left`). A collection that existed keeps its own stock rule.

## Step 5: what the pages import

- The catalog listing: `createCatalogStore({ collectionId })` in `/js/wix/ecom-catalog-store.js`.
- One item: `fetchItem(id, collectionId)` in `/js/wix/ecom-catalog.js`.
- The cart, on every page that shows it or adds to it: `subscribeCart`, `getCartState`,
  `refreshCart`, `addItem`, `updateLineQuantity`, `removeCartLine`, `applyCartCoupon`,
  `removeCartCoupon`, `goToCheckout` in `/js/wix/ecom-cart-store.js`.
- The thank-you page: `createReceiptStore(orderId)` in `/js/wix/ecom-receipt-store.js`.

A name that a module does not export stops the whole page. `static.md` shows how to use each one.

## Step 5: the visitor read

```javascript
async function run() {
  const clientId = '<appId from step 2>';
  const tokenRes = await fetch('https://www.wixapis.com/oauth2/token', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, grantType: 'anonymous' }) });
  const token = (await tokenRes.json()).access_token;
  const res = await fetch('https://www.wixapis.com/wix-data/v2/items/query', { method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataCollectionId: 'Catalog', query: { paging: { limit: 50 } } }) });
  const data = await res.json();
  return { status: res.status, names: (data.dataItems || []).map((x) => x.data.title) };
}
```

The check passes when the names are the items that step 4 created.

## Read the site

For a site that exists (`wix-headless-kit/guides/existing-site.md`): what its catalog collections holds, before
the design. It makes the requests of `seed/read-site.mjs` and returns the same summary, with the
requests it made in `calls`. One `ExecuteWixAPI` function. Change only `siteId` and `limit` at
the top.

```javascript
async function run() {
  const siteId = 'META_SITE_ID';
  const limit = 12;

  const calls = [];
  const call = async ({ method = 'POST', path, body, docs }) => {
    const entry = { method, path: path.split('?')[0], docs };
    calls.push(entry);
    try {
      const res = await wix.request({ scope: 'site', siteId, method, url: 'https://www.wixapis.com' + path, body });
      entry.status = res.status;
      return res.data;
    } catch (e) {
      entry.error = String(e.message).slice(0, 200);
      throw e;
    }
  };
  const tryCall = async (opts) => { try { return await call(opts); } catch (e) { return null; } };
  const installed = async (appId) => {
    const r = await tryCall({ method: 'GET', path: '/apps-installer-service/v1/app-instances' });
    return r ? (r.appInstances ?? []).some((a) => a.appDefId === appId || a.appId === appId) : null;
  };
  const api = { call, tryCall, installed };

  // From here to the end of `read`: seed/read-site.mjs, as it is written there.
  const WIX_DATA_APP_ID = "e593b0bd-b783-45b8-97c2-873d42aacaf4";
  const ECOM_PLATFORM_APP_ID = "1380b703-ce81-ff05-f115-39571d94dfcd";
  const D = "https://dev.wix.com/docs/api-reference/business-solutions/cms";
  const read = async (api, { limit }) => {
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
  };

  const out = { installed: await installed(WIX_DATA_APP_ID) };
  if (out.installed === false) return { ...out, scope: 'the app is not installed on this site: nothing to read', calls };
  try {
    Object.assign(out, await read(api, { limit }));
  } catch (e) {
    out.error = String(e.message).slice(0, 300);
  }
  return { ...out, calls };
}
```

A list here is one page, and a count is the whole site. The pages read everything live, so this
is for the design: how much there is and what it is like.
