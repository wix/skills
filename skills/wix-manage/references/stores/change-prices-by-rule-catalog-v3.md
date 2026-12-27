---
name: "Change Prices by Rule (Catalog V3)"
description: Changes the prices of many existing Catalog V3 products by one rule, once, from the original prices. Covers raising or lowering prices by a percentage, adding a margin or import costs, a different factor above a price limit, prices that end in .99, finishing a price change that stopped partway, replacing one rule with another, putting old prices back, and what to do when nobody recorded the old prices. Use when the user wants a price change calculated from current or earlier prices, for a group of products or the whole store. To set one product to a given price, use Update Product with Options.
---
**RECIPE**: Business Recipe - Changing the Prices of Many Products by a Rule (Catalog V3)

**The next call after this recipe is the preview script below, also when the site context says Catalog V1.** That context can be wrong. The script asks the store itself, and it saves nothing. Until it has answered, don't search for V1 methods, open another recipe, or look up a method or a schema: everything the script calls is in it. If it returns `V1_CATALOG`, stop, explain that the store uses Catalog V1, and share its Products list link from [Stores Dashboard Navigation](stores-dashboard-navigation.md#catalog-pages-wix-stores).

Use this for "raise everything by 20%", "add import costs and my margin", "end every price in .99", "put the original prices back", or for finishing or replacing such a change. A price rule starts from a price, and a saved price does not show whether the rule already reached it. A second run on the prices in the store applies the rule twice, and the price it replaced is gone. So decide first which prices the rule starts from:

| The user wants | Calculate from |
|---|---|
| A first rule | The prices in the store. Record them before the first write |
| To finish or retry a change that stopped partway | The recorded prices, never the prices in the store. If the change started in another conversation, or the user gives the old prices, put them in `before` ahead of the preview |
| Another rule in place of the last one, a correction, or rounding for a change just made | The recorded prices, with everything that still applies in one rule. Set `before` to them and `replacedRule` to the rule that was saved. Without `replacedRule`, the script does not recognize the prices that rule left in the store, and skips them |
| A further change on top ("now 10% more") | The prices in the store, as a new first rule. If it could also mean "10% instead", ask |
| The old prices back | The recorded prices, or a list the user kept from before the change, in `before`, with `newPrice = old => old.toFixed(2)` and `replacedRule` set to the rule that was saved. If nobody knows that rule, use `(old, now) => now`, which overwrites whatever price is there. Without old prices, see below |

Compare a limit such as "products up to $50" with the price the rule starts from, per variant, and in the store's currency.

**Old prices that nobody recorded.** An export or a list made after the change holds the changed prices. Read the prices in the store first: if the list has the same ones, tell the user that it holds the prices the store has now and not the old ones. "They already match" is not an answer to "put the old prices back". Save nothing, and don't divide by the factors you think were applied. Ask for a list from before the change: an older export, the import file or the supplier's list.

**Preview and save in two separate executions, also when the user already said to go ahead.** A script that reads and saves in one execution loses the old prices when it times out, and then nobody can finish or undo the change.

1. **Preview.** Run the script below with your scope and rule. It returns `before`, the old prices, `recordedAt`, and what will change.
2. If the user has not approved the rule yet, show a few old and new prices, the number of products and what can't change, ask, and end the turn.
3. **Save.** Run the same script again, with the save block in place of its last `return`.

One of two settings stops the rule from reaching a price twice:

| The change | Preview | Save |
|---|---|---|
| A first rule | Both stay `null` | Only `recordedAt`, from the preview. Don't copy `before`: the store still has the old prices |
| Finishes, replaces or undoes a change that may already have been saved | `before`, from the earlier preview or from the user. When it replaces or undoes a rule, also `replacedRule`. `recordedAt` stays `null` | The same settings |

### Preview

```javascript
async function () {
  // Replace with the products the user asked for. This one is only an example.
  const inScope = product => product.name.startsWith("Import ");
  // The whole rule: a price in, a price out. "Add 95%" is x 1.95, not x 0.95.
  // Here: add 30%, and above 250 add 95% first. Then end in .99.
  const newPrice = old => (Math.floor(old * (old > 250 ? 1.95 * 1.3 : 1.3) + 1e-6) + 0.99).toFixed(2);
  // A product updated after this time is not changed again.
  const recordedAt = null;
  // Old prices that the store no longer has: { variantId: price }, or from the user by name,
  // { "Import Mug": "8.00", "Import Boots / Small": "40.00" }.
  const before = null;
  // When this rule replaces one that was already saved: that rule, such as old => (old * 1.5).toFixed(2).
  const replacedRule = null;

  const start = Date.now();
  const url = "https://www.wixapis.com/stores/v3";
  const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
  const send = async (method, path, body) => (await wix.request({ method, url: url + path, body })).data;
  const fields = ["VARIANT_OPTION_CHOICE_NAMES", "MERCHANT_DATA", "PRODUCT_CHOICES_MEDIA_REFERENCES",
    "PRODUCT_CHOICES_DISPLAY_IMAGE"].map(field => "fields=" + field).join("&");
  const readAll = async ids => {
    const products = [];
    for (let i = 0; i < ids.length; i += 20) {
      const group = await Promise.all(ids.slice(i, i + 20).map(id => send("GET", `/products/${id}?${fields}`)));
      products.push(...group.map(data => data.product));
    }
    return products;
  };

  const { catalogVersion } = await send("GET", "/provision/version");
  if (catalogVersion !== "V3_CATALOG") return { catalogVersion, reason: "This flow is for Catalog V3 only" };
  const ids = [];
  let cursorPaging = { limit: 100 };
  while (cursorPaging) {
    const page = await send("POST", "/products/query", { fields: [], query: { cursorPaging } });
    ids.push(...page.products.filter(inScope).map(product => product.id));
    cursorPaging = page.pagingMetadata?.hasNext ? { limit: 100, cursor: page.pagingMetadata.cursors.next } : null;
  }

  // Every new price is fixed here, before the first write.
  const products = await readAll(ids), plan = [], leftAlone = [], updatedSince = [];
  let alreadyRight = 0;
  for (const product of products) {
    const changes = [];
    product.variantsInfo.variants.forEach(({ id, price, choices = [] }) => {
      const now = price.actualPrice.amount;
      const name = [product.name, ...choices.map(choice => choice.optionChoiceNames.choiceName)].join(" / ");
      const old = before ? before[id] ?? before[name] : now;
      const skip = reason => leftAlone.push({ name, now, reason });
      if (old === undefined) return skip("no recorded price");
      const target = newPrice(Number(old));
      if (before) {
        if (same(now, target)) return alreadyRight++;
        const known = same(now, old) || (replacedRule && same(now, replacedRule(Number(old), now)));
        if (!known) return skip("the price is neither the recorded nor the new one");
      } else if (recordedAt && Date.parse(product.updatedDate) > recordedAt) return updatedSince.push({ id, name, now });
      const was = price.compareAtPrice?.amount;
      if (was !== undefined && Number(was) < Number(target)) return skip(`new price ${target} is above the "was" price ${was}`);
      changes.push({ id, name, old, target });
    });
    if (changes.length) plan.push({ product, changes });
  }
  const summary = { productsInScope: ids.length, pricesToChange: plan.flatMap(p => p.changes).length, alreadyRight, leftAlone, updatedSince };
  return {
    ...summary,
    examples: plan.flatMap(p => p.changes).slice(0, 10),
    recordedAt: Math.max(0, ...products.map(product => Date.parse(product.updatedDate))),
    before: before ?? Object.fromEntries(products.flatMap(p => p.variantsInfo.variants.map(v => [v.id, v.price.actualPrice.amount])))
  };
}
```

### Save

Put this in place of the last `return` of the preview. It saves with [Bulk Update Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-update-products).

```javascript
  if (!recordedAt && !before) throw new Error("Run the preview first");
  // Same body as the price and SKU example in Update Product with Options. Change both together.
  const toPatch = ({ product, changes }) => {
    const pick = (source, keys) => Object.fromEntries(keys
      .filter(key => source[key] !== undefined)
      .map(key => [key, structuredClone(source[key])]));
    const amountOnly = value => ({ amount: value.amount });
    const options = (product.options ?? []).map(option => ({
      ...pick(option, ["id", "name", "optionRenderType"]),
      choicesSettings: { choices: option.choicesSettings.choices.map(choice =>
        pick(choice, ["choiceId", "name", "choiceType", "colorCode", "media", "displayImage"])) }
    }));
    const variants = product.variantsInfo.variants.map(variant => {
      const copy = pick(variant, ["id", "visible", "sku", "barcode", "physicalProperties"]);
      copy.choices = (variant.choices ?? []).map(choice => ({
        optionChoiceNames: pick(choice.optionChoiceNames, ["optionName", "choiceName", "renderType"])
      }));
      const change = changes.find(({ id }) => id === variant.id);
      copy.price = { actualPrice: change ? { amount: change.target } : amountOnly(variant.price.actualPrice) };
      if (variant.price.compareAtPrice) copy.price.compareAtPrice = amountOnly(variant.price.compareAtPrice);
      if (variant.revenueDetails?.cost) copy.revenueDetails = { cost: amountOnly(variant.revenueDetails.cost) };
      if (variant.digitalProperties) {
        copy.digitalProperties = variant.digitalProperties.digitalFile
          ? { digitalFile: { id: variant.digitalProperties.digitalFile.id } } : {};
      }
      if (copy.physicalProperties?.pricePerUnit) delete copy.physicalProperties.pricePerUnit.value;
      return copy;
    });
    return { id: product.id, revision: product.revision, options, variantsInfo: { variants } };
  };

  // One bad product, or too many options or variants, makes the API reject the whole request.
  // So a rejected group is halved until only the products that can't be saved are left.
  const errors = {};
  const save = async group => {
    // Start no new request late, so that the compare and the report still fit before the execution times out.
    // What is left comes back in `notSaved`: run the script again for it, and don't raise the number.
    if (Date.now() - start > 60000) return;
    try {
      await send("POST", "/bulk/products/update", { products: group.map(item => ({ product: toPatch(item) })) });
    } catch (error) {
      const message = String(error?.message ?? error);
      // Halving would only send more requests. Wait a little, then run the script again.
      if (/429|too many requests/i.test(message)) throw error;
      if (group.length === 1) return void (errors[group[0].product.id] = message);
      const half = Math.ceil(group.length / 2);
      await save(group.slice(0, half));
      await save(group.slice(half));
    }
  };
  for (let i = 0; i < plan.length; i += 100) await save(plan.slice(i, i + 100));

  const saved = new Map((await readAll(plan.map(p => p.product.id))).flatMap(p => p.variantsInfo.variants.map(v => [v.id, v.price.actualPrice.amount])));
  const notSaved = plan.flatMap(p => p.changes.filter(c => !same(saved.get(c.id), c.target))
    .map(c => ({ name: c.name, now: saved.get(c.id), target: c.target, error: errors[p.product.id] })));
  return { ...summary, savedAndCompared: summary.pricesToChange - notSaved.length, notSaved };
```

- **When a save stops, times out, fails with `429`, or returns `notSaved` items without an error**, run the same script again, with the same settings. With `recordedAt`, it changes only products that nothing has updated since the prices were recorded, and lists the others in `updatedSince`. Compare their prices with `before`. If one still has its old price, something else updated the product: run it once more with `before` set to those variants and `recordedAt` to `null`. When `before` is set, the script goes by the price and not by the update time: a finished variant counts in `alreadyRight`, and one that somebody else priced is in `leftAlone`.
- **A price above the "was" price is refused.** The script leaves that variant alone and lists it. Name it with the reason, and let the user choose between raising the "was" price, removing it, and keeping the old price. Don't change a "was" price to get past the refusal.
- Report how many prices were saved and compared, and name everything in `leftAlone` and `notSaved` with its own reason. Don't give one product's error as the reason for others.
- Tell the user that the old prices are recorded in this conversation only, and offer them as a list to keep.
- [Bulk Adjust Product Variants By Filter](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-adjust-product-variants-by-filter) takes whole percentages, can't end prices in .99, and changes the price again on every call. Don't use it to retry, finish or replace a rule.
