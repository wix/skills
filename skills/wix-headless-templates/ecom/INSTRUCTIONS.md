# eCom — playbook

Selling without Wix Stores: a catalog kept in a CMS collection, the visitor's cart, Wix's hosted
checkout, and the order on the thank-you page. On Astro, also lines whose price the site's server
sets (a quote, a configured product, a fee beside an item). The machinery ships as files; **the
presentation is yours**: the catalog grid and card, the item page, the cart, the home page, the brand.

The catalog is a CMS collection with the **Catalog plugin**: each data item is one sellable item, and
Wix reads its name, price, image and quantity from the collection at every cart call. A cart line
references it by the Wix CMS app id, the item id and the collection id. The cart is the eCom Cart V2
current cart; in V2 the cart is the checkout, so the cart's id is the id the redirect session takes.
The site needs two apps, Wix CMS and the eCom platform (cart, checkout, orders); it needs neither
Wix Stores nor Wix Bookings. The seed installs both and creates the collection.

What this solution has and what it leaves to `storefront`: one price per item, an optional quantity,
one image, a description, a SKU. No variants, options, categories, sale prices, subscriptions or
digital files. A brief that needs those is a `storefront` brief.

## The file map (deployed into `src/`)

**On Astro and React the shipped files are tested and work as they are.** This table and the
contracts below are what you need to use them. Read a file when something is off or the brief wants
a behaviour it does not offer, then change or extend it. On `lib`, `static` and a port the
components do not deploy; each wiring section names the files to read first.

| file | what it is |
|---|---|
| `wix/config.ts` · `wix/sdk.ts` | shared auth seam (deploy configures it) |
| `wix/media.ts` | `imgAttrs(url, sizes, ratio)`: every `<img>` attribute for a DTO image |
| `wix/ecom/types.ts` | the DTOs (`CatalogItem`, `Cart`, `CartLine`, `OrderReceipt`, `CheckoutPaths`) |
| `wix/ecom/ecom-core.ts` | the rules, shared with the REST layer: the catalog reference, request bodies, DTO mappers, buyer copy for refusals |
| `wix/ecom/ecom-catalog.ts` | `fetchItems(query)`, `fetchItem(id, collectionId?)`, `siteCurrency()` |
| `wix/ecom/ecom-cart.ts` | `fetchCart`, `addToCart`, `updateQuantity`, `removeLine`, `applyCoupon`, `removeCoupon`, `checkoutUrl`, `checkoutUrlForCart(cartId)`, `fetchOrderReceipt(orderId)` |
| `wix/ecom/ecom-catalog-store.ts` · `ecom-cart-store.ts` · `ecom-receipt-store.ts` | the listing, cart and receipt state machines, framework-free; the hooks bind them to React, every other stack uses them directly |
| `hooks/ecom/useCatalog.ts` · `useCart.ts` · `useOrderReceipt.ts` | React bindings of the stores |
| `components/ecom/AddToCartButton.tsx` | one item's add control: "Sold out" at zero stock, "Adding…" in flight, Wix's refusal under the button. **Wire as-is** (`client:load`) |
| `components/ecom/CartLink.tsx` | the header's cart link with the live count. **Wire as-is** (`client:load`) |
| `components/ecom/CartView.tsx` | **REFERENCE** cart: lines with a stepper capped at the stock, remove, coupon, the estimate's totals, checkout. Redesign the markup on the same `useCart()` |
| `components/ecom/OrderReceipt.tsx` | the thank-you island: the order's facts when the order could be read, a plain thank-you otherwise. **Wire as-is** (`client:only="react"`) |
| `styles/global.css` | the design system: Tailwind v4 and the `@theme` tokens |

Astro stack additionally gets:

| file | what it is |
|---|---|
| `layouts/SiteLayout.astro` | site chrome, **yours to brand** (keep the `seo-tags` slot, the global.css import and `CartLink`). If another solution is also deployed its layout won: add the Shop link and `CartLink` there |
| `pages/catalog/index.astro` | SSR catalog. **Keep the frontmatter**; the card markup is yours |
| `pages/catalog/[id].astro` | SSR item page, keyed by the data item's id, a real 404 on an unknown id. **Keep the frontmatter** |
| `pages/catalog/cart.astro` | the cart page. **Keep the route**: the hosted checkout returns here when the buyer leaves it |
| `pages/catalog/thank-you.astro` | the hosted checkout's return after an order (`?orderId=`). **Keep the route** |
| `wix/ecom/custom-pricing.ts` | **yours to write**: the prices the site sets in code, one function per kind of purchase |
| `pages/api/ecom/custom-checkout.ts` | the endpoint that turns a priced request into a cart, with the project's own app permission. **Keep as-is** |
| `wix/ecom/custom-checkout.ts` | `customCheckoutUrl(kind, input)`: the browser side of a server-priced purchase |

## The contracts

```ts
// CatalogItem: { id, collectionId, name, description, price /* "$18.50" */, priceAmount,
//   imageUrl /* "" when none */, sku, availableQuantity /* null = stock not tracked */, inStock }

// fetchItems({ collectionId?, limit? /* 1-100, default 50 */, skip?, sort? /* "name" | "priceAsc" | "priceDesc" | "newest" */ })
//   → { items: CatalogItem[], hasNext }
// fetchItem(id, collectionId?) → CatalogItem | null

// useCatalog({ initialItems?, initialHasNext?, ...query }) →
//   { items: CatalogItem[]|null /* null = loading */, hasNext, loadingMore, error, loadMore() }

// Cart: { id, lines: CartLine[], itemCount, subtotal, discount, fees, taxes, pricesIncludeTax,
//   total /* before delivery */, coupon: { id, code }|null, currency }
// CartLine: { lineItemId /* what update and remove take */, itemId /* "" on a custom line */, name,
//   quantity, unitPrice, linePrice, availableQuantity /* null = not tracked */, imageUrl,
//   descriptionLines, available /* false = checkout refuses the cart */, custom }

// useCart() → { cart: Cart|null /* null = first read in flight */, busy, pendingItemId, error, itemCount,
//   addItem(itemId, quantity?, collectionId?), updateQuantity(lineItemId, quantity /* 0 removes */),
//   removeLine(lineItemId), applyCoupon(code), removeCoupon(), checkout({ paths? }?), refresh() }
//   Every action rejects with buyer copy and sets `error`; render `error`, catch the rejection.

// useOrderReceipt(orderId?) → { orderId /* "" on a direct visit */, loading, receipt: OrderReceipt|null }
// OrderReceipt: { orderNumber, buyerFirstName, total, paid /* true only when the order says PAID */,
//   lines: [{ name, quantity, price }] }
```

The default collection is `Catalog`. A site with several catalogs passes `collectionId` to the reads
and to `addItem`; one cart holds lines from all of them.

**Stock.** A catalog tracks stock for all of its items or for none (the seed decides, from the plan).
In a catalog that tracks stock, Wix refuses an add or a quantity over what is left, and an order
lowers the item's quantity in the collection. `availableQuantity` is the item's number;
`inStock` is false at 0. The cart has the last word: bind the add control's error.

## Server-priced lines (Astro only)

A visitor's token may add catalog items only. A line with a price set at request time (a custom
item) needs admin permission, so it is created by the site's server:

1. Write the pricing in `src/wix/ecom/custom-pricing.ts`: `QUOTES.<kind>(input)` validates the
   buyer's choices and returns `{ lines: [{ name, price, quantity?, description?, itemType? }],
   catalog?: [{ itemId, quantity?, collectionId? }] }`, or `null` to refuse. The function computes
   every price; the input never carries one.
2. In the browser: `location.href = await customCheckoutUrl("<kind>", input)`.

The endpoint creates a cart of its own (apart from the visitor's current cart) and the buyer goes
straight to the hosted checkout. `catalog` puts catalog items in the same cart at their catalog
price, with stock enforced. The file's header has a worked example. On `static`, `react` and `lib`
there is no server of the site's own: this part does not ship there.

## What you build

1. **The catalog grid and card** (`pages/catalog/index.astro`): image, name, price, the shipped
   `AddToCartButton`; an honest empty state.
2. **The item page** (`pages/catalog/[id].astro`): image, name, price, description, low-stock line,
   the add control.
3. **The cart** (`CartView.tsx` is the reference): redesign it on `useCart()`.
4. **The home page**: hero, a featured strip (`fetchItems({ limit: 3, sort: "newest" })` in
   frontmatter), brand story.

Plus the theme (`@theme` block) and the chrome (`SiteLayout`).

### Wiring — Astro (default)

1. Set the `@theme` tokens; brand `SiteLayout.astro` (keep `CartLink`).
2. Restyle the card markup, the item page and the cart; write `pages/index.astro`.
3. When the brief has server-priced purchases, write `custom-pricing.ts` and the form that calls
   `customCheckoutUrl`.

### Wiring — another JS framework (`--stack lib`)

`deploy.mjs ecom --stack lib` puts the data layer and the three stores in `src/wix/`. Bind the
stores with the framework's external-store primitive: `createCatalogStore(options)` per listing
(`start()` when mounted, `stop()` when unmounted), the cart store's module functions
(`subscribeCart`, `getCartState`, `addItem`, `updateLineQuantity`, `removeCartLine`,
`applyCartCoupon`, `goToCheckout`), `createReceiptStore()` on the thank-you page. Read
`components/ecom/CartView.tsx` and `AddToCartButton.tsx` under `templates/ecom/app/` for the
states to render. Routes `/catalog`, `/catalog/:id`, `/catalog/cart`, `/catalog/thank-you`, or pass
your own through `paths`.

### Wiring — static site (`--stack static`)

Read `static.md` in this folder: the whole playbook for that stack.

### Wiring — React SPA

Import `./styles/global.css` once at the app entry. `/catalog` on `useCatalog()`, `/catalog/:id` on
`fetchItem(id)` (null is the not-found state), `/catalog/cart` on `<CartView />`,
`/catalog/thank-you` on `<OrderReceipt />`. On Wix hosting a clean route answers 404 when loaded
directly: use hash routes or one HTML file per route, and pass the return files through `paths`.

## Rules

- A cart line is added through `addItem` / `addToCart`: the reference needs the collection id, and
  an add without it answers "not found in the Catalog".
- Checkout goes through `checkout()` / `checkoutUrl()`: the page builds no checkout URL, creates no
  order and marks nothing paid.
- Prices and totals are display-only, as the layer formats them. Totals come from the cart
  estimate; delivery resolves at the hosted checkout.
- Landing on the thank-you route with `?orderId=` is the success redirect; the cart route is where
  an abandoned checkout returns. The thank-you page shows order facts only when the order could be
  read, and "paid" only when the order says so (an offline payment is received, not paid).
- A server-priced line gets its price from `custom-pricing.ts`, never from the request.
- Live data or an honest empty state; no mock items or prices.
- Browsing and buying need no login.
- Call every hook before any conditional return.

## Out of scope

Variants, options, categories and collections filters, sale prices, subscriptions, digital
downloads, back-in-stock (all `storefront`); an order history page (member-only reads: deploy
`members` beside this); editing the catalog from the site (the dashboard's CMS, or
`templates/shared/CUSTOM_OPERATIONS.md`).

## Point the user to their dashboard

`{siteId}` is `siteId` in `wix.config.json`.

| page | `https://manage.wix.com/dashboard/{siteId}/` + |
|---|---|
| The catalog: add, price and stock items | `wix-cms/data/Catalog` (the last segment is the collection id) |
| Orders | `ecom-platform/orders-list` |
| Accept payments | `wix-cashier/payments` |
| Upgrade the plan | full URL: `https://www.wix.com/upgrade/website?metaSiteId={siteId}` |

**Taking real orders needs a plan that accepts payments and a connected payment method.** Until
then the cart, the totals and the redirect to the hosted checkout all work, and the hosted checkout
tells the buyer the site cannot accept payments. A manual (offline) payment method is enough for an
order to be placed; the order then reads approved and not paid.

## Seeding

Per `seed/SEED.md`: a plain-data `plan.json` into `seed-ecom.mjs` from the project root. Seed the
items the brief names; a frontend-only request never reseeds.
