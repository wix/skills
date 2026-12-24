# eCom on a static site

The pages are HTML files at the root of the site. They import the eCom layer from `/js/wix/`: the
catalog reads, the cart, and three stores that hold the state and the rules of buying. Nothing on
the screen ships; every element is yours, in the design of the site. This file shows how to drive
the layer. The skeletons show the calls and the fields and leave the markup to you.

The catalog is a CMS collection with the Catalog plugin (default id `Catalog`): each data item is
one thing for sale, with one price. Variants, options and categories are the `storefront` solution.

## The layer

`/js/wix/ecom-catalog.js`: `fetchItems({ collectionId, limit, skip, sort })` (a page of items and
`hasNext`; `sort` is `"name"`, `"priceAsc"`, `"priceDesc"` or `"newest"`), `fetchItem(id,
collectionId)` (null when the id resolves to nothing). `/js/wix/ecom-cart.js` holds the cart calls
and `fetchOrderReceipt`; the pages reach them through the stores.

Three stores: `createCatalogStore({ collectionId, sort, limit })` in
`/js/wix/ecom-catalog-store.js` for a listing, the cart store in `/js/wix/ecom-cart-store.js` (one
cart per visitor, so the module is the store: `subscribeCart`, `getCartState` and the actions), and
`createReceiptStore()` in `/js/wix/ecom-receipt-store.js` for the thank-you page. Money comes
formatted: an item's `price`, a line's `unitPrice` and `linePrice`, the cart's `subtotal`,
`discount`, `fees`, `taxes` and `total`, the receipt's `total`.

Every `.js` opens with its declarations: the state fields and the actions, with a comment on
each. Read the declarations of the store you are about to use.

## The pattern

Create the store, subscribe a render function, render once, start where the store has a
`start()`. A store calls the listener on every change and not on subscribe, so the first render is
yours. Controls call the store's actions; delegate from the surface's root and read what to do
from the element, so a re-render keeps the listeners.

```js
import { createCatalogStore } from "/js/wix/ecom-catalog-store.js";

var store = createCatalogStore();
function render(s) {
  // read s, write your markup into the page
}
store.subscribe(render);
render(store.getState());
store.start();
```

The visitor token persists in `localStorage` on its own, and the cart with it; never mint one in a
page.

## The catalog page

`shop.html` on `createCatalogStore()`. The state: `items` (null while the first load is in flight:
a loading state, not an empty one), `hasNext`, `loadingMore`, `error`; `loadMore()` appends the
next page. An item carries `id`, `collectionId`, `name`, `description`, `price` (formatted),
`imageUrl` ("" when none), `sku`, `availableQuantity` (null when the catalog does not track stock)
and `inStock`. A card shows the image when present, the name, the price, a link to the item page
and an add control that reads "Sold out" when `inStock` is false.

```js
function render(s) {
  if (s.items === null) { grid.textContent = "Loading…"; return; }
  if (s.error && !s.items.length) { grid.textContent = s.error; return; }
  var html = "";
  s.items.forEach(function (item) {
    html += '<article><a href="/item.html?id=' + encodeURIComponent(item.id) + '">'
      + (item.imageUrl ? '<img src="' + esc(item.imageUrl) + '" alt="' + esc(item.name) + '">' : "")
      + "<h3>" + esc(item.name) + "</h3></a><p>" + esc(item.price) + "</p>"
      + '<button data-add="' + esc(item.id) + '"' + (item.inStock ? "" : " disabled") + ">"
      + (item.inStock ? "Add to cart" : "Sold out") + "</button></article>";
  });
  grid.innerHTML = html || "Nothing for sale yet.";
  more.hidden = !s.hasNext;
}
```

`esc` escapes `&`, `<`, `>` and `"` in anything that came from the API. `imgAttrs(url, sizes,
ratio)` in `/js/wix/media.js` gives a sized `src` and `srcset` for an item image.

## Adding to the cart

`addItem(itemId, quantity, collectionId)` from the cart store. The cart state: `cart` (null until
the first read finished), `busy`, `pendingItemId` (the item whose add is in flight), `error` (the
last refusal in buyer copy: out of stock, not enough left). An add rejects when Wix refuses it;
catch the rejection and show `error` by the control. For a catalog other than `Catalog`, pass its
id as the third argument.

```js
import { subscribeCart, getCartState, addItem } from "/js/wix/ecom-cart-store.js";

grid.addEventListener("click", function (e) {
  var b = e.target.closest("[data-add]");
  if (b) addItem(b.dataset.add, 1).catch(function () {});
});
subscribeCart(function (s) {
  count.textContent = s.cart ? s.cart.itemCount : "";
  // mark the control of s.pendingItemId as "Adding…"; show s.error by the last control used
});
```

`subscribeCart` starts the first cart read, so the header's count works on every page that
subscribes.

## The item page

`item.html?id=…` reads the id and calls `fetchItem(id)`. Null is the not-found state, with nothing
else on the page. Otherwise the page shows the image, `name`, `price`, `description`, a
"Only N left" line when `availableQuantity` is a small number, and the add control; it sets
`document.title` from `name`.

## The cart page

`cart.html` on the cart store. A cart carries `lines`, `itemCount`, `subtotal`, `discount` ("" when
none), `fees`, `taxes`, `pricesIncludeTax`, `total` (before delivery), `coupon` (`{ id, code }` or
null). A line carries `lineItemId`, `itemId` ("" on a server-priced line), `name`, `quantity`,
`unitPrice`, `linePrice`, `availableQuantity`, `imageUrl`, `descriptionLines` and `available`
(false when the catalog no longer sells it: the checkout refuses the cart until it is removed).

The actions: `updateLineQuantity(lineItemId, quantity)` (0 removes), `removeCartLine(lineItemId)`,
`applyCartCoupon(code)`, `removeCartCoupon()`, `goToCheckout({ paths })`. Disable the plus at
`availableQuantity`, and every control while `busy`. `paths` names where the hosted checkout
returns: `thankYou` after an order (Wix appends `?orderId=`) and `cart` when the buyer leaves it,
both files of this site.

```js
import { subscribeCart, getCartState, updateLineQuantity, removeCartLine, applyCartCoupon, goToCheckout } from "/js/wix/ecom-cart-store.js";

box.addEventListener("click", function (e) {
  var b = e.target.closest("button");
  if (!b) return;
  var done = function () {};
  if (b.dataset.qty) updateLineQuantity(b.dataset.line, Number(b.dataset.qty)).catch(done);
  else if ("remove" in b.dataset) removeCartLine(b.dataset.line).catch(done);
  else if ("coupon" in b.dataset) applyCartCoupon(couponInput.value).catch(done);
  else if ("checkout" in b.dataset) goToCheckout({ paths: { thankYou: "/thank-you.html", cart: "/cart.html" } }).catch(done);
});
function render(s) {
  if (s.cart === null) { box.textContent = "Loading…"; return; }
  if (!s.cart.lines.length) { box.innerHTML = 'Your cart is empty. <a href="/shop.html">Shop</a>'; return; }
  // the lines with their steppers, the coupon field, s.cart.subtotal and s.cart.total, the
  // checkout button; s.error by the control that caused it
}
subscribeCart(render);
render(getCartState());
```

Render the coupon input once; a render touches its value and the rows, not the input.

## The thank-you page

`thank-you.html` is where the hosted checkout returns after an order, with `?orderId=` appended.
`createReceiptStore()` reads the id from the URL; the state: `orderId` ("" on a direct visit),
`loading`, `receipt` (null when there was no id or the order could not be read). A receipt carries
`orderNumber`, `buyerFirstName`, `total` (formatted), `paid` (true only when the order says so; an
offline payment reads as received, not paid) and `lines` (`name`, `quantity`, `price`). Three
states: loading, a receipt with its facts, and a plain thank-you without order facts.

```js
import { createReceiptStore } from "/js/wix/ecom-receipt-store.js";

var store = createReceiptStore();
store.subscribe(function (s) {
  if (s.loading) { box.textContent = "One moment…"; return; }
  var r = s.receipt;
  box.innerHTML = r
    ? "<h1>Thank you" + (r.buyerFirstName ? ", " + esc(r.buyerFirstName) : "") + ".</h1><p>Order " + esc(r.orderNumber) + " · " + esc(r.total) + (r.paid ? " · paid" : "") + "</p>"
    : "<h1>Thank you for your order.</h1><p>A confirmation is on its way to your email.</p>";
});
store.start();
```

## Pages and routes

Wix static hosting serves files. Make every page a file in the root and link to the file:
`/shop.html`, `/item.html?id=…`, `/cart.html`, `/thank-you.html`. A link to a folder gives the
visitor a 404 page. Every page declares its charset in the head; the host sends none. The `paths`
given to `goToCheckout` point at these files, so the hosted checkout returns to them. Keep each
page's script small; a page's code travels as text in the upload call.

## Rules

- A line is added through `addItem`: the cart reference needs the collection id as well as the
  item id.
- Checkout goes through `goToCheckout`. The page never builds a checkout URL, creates an order or
  marks anything paid.
- Prices and totals are display-only, as the layer formats them; the totals come from Wix's
  estimate, and delivery resolves at the hosted checkout.
- A price the site computes at request time (a quote, a made-to-order configuration) needs a
  server of the site's own with admin permission: a visitor's token may add catalog items only.
  That part ships on the Astro stack; on a static site everything sold is a catalog item.
- The thank-you page reads the order when it can and shows a plain thank-you otherwise.
- Live data or an honest empty state; no mock items or prices.
- Browsing and buying need no login; the visitor session is already there.
- Every control on the page has a rule in the stylesheet; the checkout button is the cart's one
  primary action.

## Verify before the close

As one visitor: read the catalog, add one item, read the cart's total, and ask for the checkout
(`checkoutUrl({ origin, paths })` in `/js/wix/ecom-cart.js` returns the URL without navigating). A
checkout URL is proof of the handoff, not of an order. Report the API check, the hosted checkout
and the payment separately.

## The owner's links

`https://manage.wix.com/dashboard/{siteId}/` followed by `wix-cms/data/Catalog` (the catalog: add,
price and stock items; the last segment is the collection id), `ecom-platform/orders-list`
(orders), `wix-cashier/payments` (connect a payment method); the plan upgrade is
`https://www.wix.com/upgrade/website?metaSiteId={siteId}`. Real orders need a plan that accepts
payments and a connected payment method. Until then the hosted checkout tells the buyer the site
cannot accept payments yet. Give the links in the close.

## Seeding

Per `seed/SEED.md` and `seed/seed-ecom.mjs`: a plain-data plan. It installs what the site needs,
creates the collection with the Catalog plugin, attaches an image to each item and inserts the
items. Seed the items the brief names. Read what the site already holds first; an item that was
there before the seed is named in the close with the dashboard link, and nothing on the site is
deleted.
