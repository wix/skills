---
name: "Manage Store Categories (Catalog V3)"
description: "Organizes a Wix Store's products into categories with the Catalog V3 Categories API. Covers listing the category tree and finding a category by name; creating categories and subcategories; renaming a category or changing its description or URL slug; hiding or showing it; reordering it or moving it under another parent; deleting it; and adding products to a category, removing them, listing what a category holds, or moving all of a category's products to another category. Use when the user wants to see, set up, reorganize or clean up their store categories, or asks which products are in a category."
---

# Manage Store Categories (Catalog V3)

> These calls need the Wix Stores app on the site (`appDefId` `215238eb-22a5-4c36-9e7b-e7c08025e04e`); if the API reports that Wix Stores is missing, check the site's apps. [List Installed Apps](../app-installation/list-installed-apps.md) shows what the site has; [Install Wix Apps](../app-installation/install-wix-apps.md) adds it by that id.

Wix Stores categories form one tree per site, up to 4 levels deep and up to 1,000 categories. A product can be in any number of categories.

This recipe is for Catalog V3 stores. When the site's catalog version is not known, call `GET https://www.wixapis.com/stores/v3/provision/version`: continue only when `catalogVersion` is `V3_CATALOG`. For `V1_CATALOG`, the store groups products in collections, not categories, and none of the calls below work: tell the user so, and give them the dashboard link to their products from [Stores Dashboard Navigation](stores-dashboard-navigation.md).

Every [Categories API](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/categories/introduction) call (`/categories/v1/...`) needs the store's tree reference. The Stores calls (`/stores/v3/...`) and the async-jobs call in step 5 do not take it.

- In a request body: `"treeReference": { "appNamespace": "@wix/stores" }` at the top level, beside `category`. Inside `category` it is ignored and the call returns `400 treeReference must not be empty`.
- In a GET or DELETE URL: the query parameter `?treeReference.appNamespace=@wix/stores`.

Every call in this recipe is complete and was run as written on a live store: send it as shown, without looking up its docs page or method schema first. Look up a schema only for a field this recipe does not show.

A product is referenced as an item: `{ "catalogItemId": "<product id>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e" }`. The `appId` is Wix Stores and is the same for every product.

**Confirmation.** Treat a request to delete categories as a read-only preview until the user explicitly confirms the deletion and its effects. This applies to empty categories too. Follow step 4.

Get explicit confirmation in these other cases:
- Several categories match the name the user gave. List the matches with their parents and ask which one they mean.
- You decide which products go where (for example, "sort my products into categories"). Show the plan by category and apply it after the user agrees.

For creates, updates, visibility changes (hide or show), moves, and product assignments with clear targets, the request itself is confirmation.

## Step 1: Read the category tree

`POST https://www.wixapis.com/categories/v1/categories/query`

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/categories/query' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "treeReference": { "appNamespace": "@wix/stores" },
  "returnNonVisibleCategories": true,
  "fields": ["BREADCRUMBS_INFO"],
  "query": { "cursorPaging": { "limit": 1000 } }
}'
```

Without `"returnNonVisibleCategories": true`, hidden categories (and the subcategories of a hidden category) are left out. The response's `categories[]` is a flat list. A row with no `parentCategory.id` is top-level. For example, `{ "parentCategory": { "index": 1 } }` is a top-level row. Check the ID even when the `parentCategory` object is present. A child points to its parent's `id` through `parentCategory.id`.

| Field | What it holds |
|---|---|
| `id`, `revision` | `id` for every change; the current `revision` for Update Category and Update Category Visibility |
| `name` | The category's own name; a subcategory's name does not include its parent's |
| `parentCategory.id` | The parent's ID; missing for a top-level category |
| `parentCategory.index` | Position among its siblings, from 1 |
| `visible` | Whether site visitors see it |
| `itemCounter` | Products directly in this category, not counting its subcategories. It follows a change late (seconds, once over a minute), so count with list-items (step 5) right after products were added or removed |
| `slug` | The category page's URL path |
| `breadcrumbsInfo.breadcrumbs[]` | Ancestors from the top level down, each with `categoryId` and `categoryName` (only with `BREADCRUMBS_INFO`) |

Use the same tree read to resolve all named categories and their IDs. To show the tree, group the categories by `parentCategory.id` and order each group by `parentCategory.index`. When you list categories for the user, mark each hidden one (`visible: false`) in the answer, for example "Sale (hidden)": the user cannot tell from a name alone that visitors do not see it.

**Find a category by name.** Filter on `name`, with the other fields of the request above unchanged:

```json
"query": { "filter": { "name": "Dresses" } }
```

`name` matching ignores case for `$eq` and `$startsWith`. `$contains` returns `400`. Names are not unique: two categories can have the same name, under the same parent or different ones. When the user names a subcategory by its path ("Pipes/Brass"), find the parent by name, then filter on `"parentCategory.id": "<parent id>"` and match the child's `name`, or read the path from `breadcrumbsInfo`.

**Paging.** A store has at most 1,000 categories, so one request with `limit: 1000` returns all of them. With a smaller limit, while `pagingMetadata.hasNext` is `true`, send `"query": { "cursorPaging": { "limit": <same limit>, "cursor": "<pagingMetadata.cursors.next>" } }` with the same `treeReference` and `returnNonVisibleCategories`. A cursor sent together with a `filter` or `sort` returns `400 INVALID_CURSOR`.

**All Products.** Every store has a system category named "All Products" that holds every product. `GET https://www.wixapis.com/stores/v3/all-products-category` returns its ID in `categoryId`. Leave it out of every change in this recipe, and do not count it as one of the user's categories.

## Step 2: Create a category

Use this step when the user asks to create a category. A request to put an existing category under another is a move (step 4).

The API does not stop a duplicate: Create Category with a name that already exists under the same parent makes a second category with that name and a slug such as `shoes-1`. "Create a Shoes category" does not mean that no Shoes category exists. So, for every category the request names, the parents included, do these in this order before any create call:

1. For one category, query by name as in step 1, including hidden categories. For a parent and child, use the complete tree from step 1 and resolve the path from the top level down.
2. Match each category by name and its intended parent's ID. Reuse the matching category's ID. At the top level, match rows with no `parentCategory.id`.
3. Send Create Category only after a successful, complete lookup shows the category is missing under its intended parent. If the lookup fails, resolve the read error before creating anything.

**Example.** For "create Clothing with a Jackets subcategory", find the existing top-level Clothing in `categories[]`. Check the same list for Jackets with `parentCategory.id` equal to the Clothing ID. If that child is missing, make one Create Category request for Jackets with that parent ID.

Keep track of which categories you created and which already existed, and say so in the answer ("Clothing already existed. I created Jackets under it."), never "created" for one that existed.

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/categories' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "category": { "name": "<CATEGORY_NAME>" },
  "treeReference": { "appNamespace": "@wix/stores" }
}'
```

- **Subcategory:** add `"parentCategory": { "id": "<parent id>" }` to `category`. Without it, the category is created at the top level.
- **Description:** add `"description": "<plain text, up to 600 characters>"`. It is returned only when the request has `"fields": ["DESCRIPTION"]`.
- **Hidden from the start:** add `"visible": false`. Under a hidden parent, always send `"visible": false`: `"visible": true` returns `428 PARENT_CATEGORY_HIDDEN`, and a category created without `visible` reports `visible: true` although its parent hides it.

The response returns the new `category` with its `id` and `revision`. For a subcategory, the response also has `parentCategory.id`. A successful response confirms the creation. The new category is last among its siblings; to place it elsewhere, move it (step 4).

## Step 3: Rename, describe or change the slug

`PATCH https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>`

Send the `id`, the current `revision` from step 1 and only the fields that change. Fields you leave out keep their values.

```bash
curl -X PATCH 'https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "category": { "id": "<CATEGORY_ID>", "revision": "<CURRENT_REVISION>", "name": "Beauty" },
  "treeReference": { "appNamespace": "@wix/stores" }
}'
```

- A rename keeps the old `slug`, so the category page's URL still shows the old name. Send `"slug": "beauty"` in the same request when the user wants the URL to match.
- A `revision` that is not current returns `409 INVALID_REVISION`: read the category again and resend.
- This call cannot hide, show or move a category. A `visible` or `parentCategory` sent here is ignored: the call returns `200` and increases `revision`, but the value does not change. Use step 4.

## Step 4: Hide, show, reorder, move or delete

**Hide or show:** `PATCH https://www.wixapis.com/categories/v1/categories/visibility`

```bash
curl -X PATCH 'https://www.wixapis.com/categories/v1/categories/visibility' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "categoryId": "<CATEGORY_ID>",
  "revision": "<CURRENT_REVISION>",
  "visible": false,
  "treeReference": { "appNamespace": "@wix/stores" }
}'
```

Hiding a category also hides all its subcategories, and increases their `revision`. Showing it again does not show its subcategories: they stay hidden, and after the hide nothing records which of them were visible before. So:

- **When you hide a category**, read the whole tree first (step 1 without a `name` filter; a query filtered on the name returns only that category), take the visible categories below it (children, and their children), hide it, and name them in the answer: "Hiding <name> also hid its subcategories <names>. Showing <name> again does not show them; each one has to be shown again."
- **To show a category whose subcategories are hidden**, show the category, then list its hidden subcategories and ask which ones to show. Read the tree again and show each one the user picks, with its new `revision`. When the user asked to show the category "with everything in it", show all of them without asking.

Showing a subcategory while its parent is hidden returns `428 PARENT_CATEGORY_HIDDEN`. Hidden categories keep their products.

**Reorder or move:** `POST https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>/move`

For "put Sneakers under Shoes", move the existing Sneakers category. Use one tree read (step 1) to find the two IDs, then send one Move Category request with the existing Sneakers ID in the URL and the Shoes ID in `parentCategoryId`. For other moves or reorders, use the same lookup for the source and any destination parent.

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>/move' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "treeReference": { "appNamespace": "@wix/stores" },
  "parentCategoryId": "<PARENT_ID>",
  "position": "FIRST"
}'
```

- `position` is required (without it the call returns `400`): `FIRST`, `LAST`, or `AFTER` with `"moveAfterCategoryId": "<sibling id>"` (a category under the same target parent).
- `parentCategoryId` is the parent the category ends up under. To reorder a category within its current parent, send that parent's ID. To place it at the top level, leave `parentCategoryId` out; leaving it out for a subcategory moves the subcategory to the top level.
- The response holds `categoriesAfterMove`, the sibling IDs in their new order. A read in the next few seconds can still show the old parent; trust the response.
- A move that would go deeper than 4 levels returns `428 CATEGORY_DEPTH_LIMIT_EXCEEDED`.

**Delete categories.** Deleting a category also deletes its subcategories. Its products stay in the store and in their other categories. Choose the flow from the user's message before sending any requests.

1. **Deletion and effects awaiting confirmation.** Run only the read-only checks below. List the categories and subcategories that would be deleted and how many products would stay in the store. End the turn with a direct confirmation question and wait for a reply. For example, "Deleting Accessories will also delete Belts. One product will stay in your store. Should I delete Accessories and Belts?"
2. **User already confirmed the deletion and its effects.** Use this flow after the user approves a preview or explicitly confirms the named categories and acknowledges their known effects in the request. A plain request such as "Delete Accessories" starts with the read-only preview. In one operation, run the checks below, verify that the current effects are within what the user approved, then send the DELETE requests and read back the result. If the effects differ, stop before any DELETE and ask the user to confirm the updated effects.

**Read-only checks.** Use the complete tree from step 1, including hidden categories. Resolve the targets by ID and collect descendants by following `parentCategory.id`. Count distinct products with list-items (step 5), using `includeItemsFromSubcategories: true` and reading all pages. A parent check covers its descendants. If a required read fails, stop before any DELETE and explain what could not be verified. If the user wants to keep subcategories, agree on where to move them before deleting. Products can be moved to other categories first (step 5).

**Send a confirmed delete.** Use `DELETE https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>?treeReference.appNamespace=@wix/stores`. The response is `{}`.

**Deleting multiple categories.** In the same operation, await each DELETE before sending the next. A successful parent delete covers its approved descendants. After the last request, re-read the whole tree using step 1, including hidden categories and every page. Compare it with the original target IDs and report which remain. If the read fails, report that the remaining categories could not be verified.

## Step 5: Products in categories

**Which products are in a category:** `POST https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>/list-items`

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/categories/<CATEGORY_ID>/list-items' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "treeReference": { "appNamespace": "@wix/stores" },
  "cursorPaging": { "limit": 100 }
}'
```

The products are in `items[]`, with `catalogItemId` (the product ID). The response has no `hasNext`: while `pagingMetadata.cursors.next` is present, send the same request with `"cursorPaging": { "limit": 100, "cursor": "<pagingMetadata.cursors.next>" }`. To get the names, send up to 100 IDs to Query Products (`POST https://www.wixapis.com/stores/v3/products/query` with `{ "query": { "filter": { "id": { "$in": ["<product id>"] } }, "cursorPaging": { "limit": 100 } } }`; the names are in `products[].name`). `"includeItemsFromSubcategories": true` adds the products of subcategories, and lists a product once for each category it is in, so remove duplicate IDs.

**Which categories a product is in:** `POST https://www.wixapis.com/categories/v1/categories/list-categories-for-items` with `{ "items": [<up to 100 items>], "treeReference": { "appNamespace": "@wix/stores" } }`. Each entry of `categoriesForItems[]` has the `item`, `directCategoryIds` (this includes All Products) and `indirectCategoryIds` (ancestors of those categories).

**Add products to one category:** `POST https://www.wixapis.com/categories/v1/bulk/categories/<CATEGORY_ID>/add-items`

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/bulk/categories/<CATEGORY_ID>/add-items' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "items": [
    { "catalogItemId": "<product id>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e" },
    { "catalogItemId": "<product id>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e" }
  ],
  "treeReference": { "appNamespace": "@wix/stores" }
}'
```

Send up to 100 items per request. To add one product to several categories, use `POST https://www.wixapis.com/categories/v1/bulk/categories/add-item` with `{ "item": { "catalogItemId": "<product id>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e" }, "categoryIds": ["<category id>", "<category id>"], "treeReference": { "appNamespace": "@wix/stores" } }`. To find a product's ID by its name, search for it:

```bash
curl -X POST 'https://www.wixapis.com/stores/v3/products/search' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{ "search": { "search": { "expression": "Baseball Cap", "fields": ["name"], "fuzzy": false } } }'
```

The products are in `products[]`, with `id` and `name`; the search ignores case and also matches part of a name, so pick the product whose `name` matches the user's wording, and ask when several do. For other ways to find products, see [Find Products](find-products-query-and-search-catalog-v3.md).

**Remove products from one category:** `POST https://www.wixapis.com/categories/v1/bulk/categories/<CATEGORY_ID>/remove-items`, with the same body as add-items and up to 100 items. The products stay in the store.

The bulk calls return `200` even when some items fail. Read `bulkActionMetadata.totalSuccesses` and `totalFailures`. Each entry of `results[]` names its product in `itemMetadata.item.catalogItemId`, with `itemMetadata.success` and, for a failure, `itemMetadata.error.code`; match results to products on that ID, not on their order. A response with `totalFailures: 0` proves the change: do not list the category again to confirm it, unless the user asked for the new contents. `ALREADY_EXISTS` (on add) and `ITEM_NOT_IN_CATEGORY` (on remove) mean the product was already in the requested state: count it as done, not as an error.

**Move all products of one category to another** ("move everything in Pipes to the Brass subcategory"). Do these in this order:

1. Resolve the source and destination IDs from one tree read (step 1). List the source category's products with list-items, every page, and keep their IDs.
2. Add those products to the target category with add-items, up to 100 per request.
3. Then remove from the source category, with remove-items (up to 100 per request), only the products whose add succeeded or returned `ALREADY_EXISTS`. A product whose add failed with any other code stays in the source category, so it is not lost. Removing first can lose products when an add fails.
4. Report how many products moved, and name each product that did not move with its error code. To check, list the items of both categories.

**Large categories.** For a source category with more than 1,000 products (`itemCounter` above 1000, or more than 10 pages of list-items), the by-filter methods do the same move in two calls. Do these in this order:

1. Add the products to the target category by filter:

   ```bash
   curl -X POST 'https://www.wixapis.com/stores/v3/bulk/products/add-to-categories-by-filter' \
   -H 'Content-Type: application/json' \
   -H 'Authorization: <AUTH>' \
   -d '{
     "categoryIds": ["<TARGET_CATEGORY_ID>"],
     "filter": { "directCategoriesInfo.categories": { "$matchItems": [{ "id": "<SOURCE_CATEGORY_ID>" }] } }
   }'
   ```

   Write the filter key as one dotted string, `"directCategoriesInfo.categories"`, as above. A nested object (`{ "directCategoriesInfo": { "categories": ... } }`) is accepted here with a `jobId`, but the job stays `INITIALIZED` and never runs.
2. The response holds a `jobId`. Read the job with `GET https://www.wixapis.com/async-jobs/v1/async-jobs/<jobId>` every second or two until `job.status` is `FINISHED` (or `FAILED`); it usually takes a few seconds. A job still `INITIALIZED` after 15 seconds has an invalid filter: stop, and check the filter with Search Products (below), which returns `400` for it. `job.counts.successCount` is the number of products added. Failures with the code `ALREADY_EXISTS` in `job.counts.errorByCodeCount` were already in the target.
3. Only after the job is `FINISHED` and `job.counts.errorByCodeCount` holds no code other than `ALREADY_EXISTS`, remove the products from the source category with `POST https://www.wixapis.com/stores/v3/bulk/products/remove-from-categories-by-filter` and the same filter, with `"categoryIds": ["<SOURCE_CATEGORY_ID>"]`. Read its job the same way. Removing first would leave the add filter with no products to match.
4. List the target's items. A product added to the source in the last few seconds can be missed by the add but caught by the remove; add any such product to the target with add-items.

   When the add job is `FAILED`, remove nothing and tell the user. When it holds another error code, do not remove by filter: list the items of both categories, remove from the source with remove-items only the source's products that are now in the target, and name the rest in the answer.

The filter is a Search Products filter; `categoryIds` takes up to 5 categories. The by-filter methods and Search Products read a search index that shows a category change a few seconds late, so they can miss a product added to the source category in the last few seconds. To find products by category in Search Products (`POST https://www.wixapis.com/stores/v3/products/search`), use the same filter: `{ "search": { "filter": { "directCategoriesInfo.categories": { "$matchItems": [{ "id": "<category id>" }] } } } }`; `allCategoriesInfo.categories` with the same shape also matches the products of its subcategories.

**Sort products into categories** ("organize my products by type"): read the products with [Find Products](find-products-query-and-search-catalog-v3.md) and the tree (step 1), propose which product goes in which category, and ask the user. After the user agrees, create the missing categories (step 2), then add the products with one add-items request per category.

To give the user a link to the categories page in the dashboard, see [Stores Dashboard Navigation](stores-dashboard-navigation.md). For the order of products inside a category, see [Set Arranged Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/categories/set-arranged-items).
