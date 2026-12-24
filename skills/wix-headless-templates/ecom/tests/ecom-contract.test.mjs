// Local contracts only; no Wix requests. Node >=22.12:
// node --experimental-strip-types --test skills/wix-headless-templates/ecom/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as source from '../app/wix/ecom/ecom-core.ts';
import * as project from '../project/src/wix/ecom/ecom-core.ts';
import { buildItem, tracksQuantity } from '../seed/seed-ecom.mjs';

const CMS = 'e593b0bd-b783-45b8-97c2-873d42aacaf4';
const img = (v) => (v ? `img:${v.url ?? v}` : '');

for (const [name, api] of Object.entries({ source, project })) {
  test(`${name}: a catalog reference carries the CMS app id and the collection id`, () => {
    assert.deepEqual(api.addBody('item-1', 2, 'Prints'), {
      catalogItems: [{ quantity: 2, catalogReference: { appId: CMS, catalogItemId: 'item-1', options: { collectionId: 'Prints' } } }],
    });
    assert.equal(api.addBody('item-1').catalogItems[0].catalogReference.options.collectionId, 'Catalog');
    assert.throws(() => api.addBody('', 1), /item id/);
    for (const q of [0, -1, 1.5, NaN]) assert.throws(() => api.addBody('item-1', q), /whole number/);
  });

  test(`${name}: the catalog query sorts and pages within the API's limits`, () => {
    assert.deepEqual(api.catalogQueryBody(), { dataCollectionId: 'Catalog', query: { sort: [{ fieldName: 'title', order: 'ASC' }], paging: { limit: 50, offset: 0 } } });
    assert.deepEqual(api.catalogQueryBody({ collectionId: 'Prints', sort: 'priceDesc', limit: 500, skip: 20 }).query, { sort: [{ fieldName: 'price', order: 'DESC' }], paging: { limit: 100, offset: 20 } });
    assert.deepEqual(api.itemsByIdBody('Prints', ['a', 'b']), { dataCollectionId: 'Prints', query: { filter: { _id: { $in: ['a', 'b'] } }, paging: { limit: 2 } } });
  });

  test(`${name}: an item maps to a display-ready DTO; stock is known only when the item carries a quantity`, () => {
    const tracked = api.toItem({ _id: 'i1', title: 'Mug', price: 14.5, quantity: 0, image: 'm.png', sku: 'M-1' }, 'Catalog', 'USD', img);
    assert.equal(tracked.id, 'i1');
    assert.equal(tracked.collectionId, 'Catalog');
    assert.match(tracked.price, /14\.50/);
    assert.equal(tracked.priceAmount, 14.5);
    assert.equal(tracked.imageUrl, 'img:m.png');
    assert.equal(tracked.availableQuantity, 0);
    assert.equal(tracked.inStock, false);
    const untracked = api.toItem({ id: 'i2', title: 'Print', price: 30 }, 'Prints', '', img);
    assert.equal(untracked.id, 'i2');
    assert.equal(untracked.availableQuantity, null);
    assert.equal(untracked.inStock, true);
    assert.equal(untracked.price, '30');
    assert.equal(untracked.imageUrl, '');
  });

  test(`${name}: a cart maps catalog lines and server-priced lines, with the estimate's totals`, () => {
    const raw = {
      id: 'cart-1', businessInfo: { currencyCode: 'USD' },
      lineItems: [
        { id: 'l1', name: { original: 'Mug' }, status: 'IN_STOCK', quantityInfo: { confirmedQuantity: 2, availableQuantity: 2 },
          pricing: { unitPrice: { amount: '14.50' }, totalPrice: { amount: '29.00' } },
          source: { catalogReference: { appId: CMS, catalogItemId: 'i1', options: { collectionId: 'Catalog' } } } },
        { id: 'l2', name: { original: 'Engraving' }, customLineItem: true, quantityInfo: { confirmedQuantity: 1 },
          pricing: { unitPrice: { amount: '7.00' }, totalPrice: { amount: '7.00' } },
          attributes: { descriptionLines: [{ name: { original: 'Text' }, plainText: { original: 'For Dana' } }] } },
      ],
    };
    const totals = api.summaryTotals({ summary: { priceSummary: { subtotal: { amount: '36.00' }, total: { amount: '36.00' } } } }, raw);
    const cart = api.toCart(raw, totals, img);
    assert.equal(cart.id, 'cart-1');
    assert.equal(cart.itemCount, 3);
    assert.match(cart.total, /36\.00/);
    assert.deepEqual(cart.lines.map((l) => [l.lineItemId, l.itemId, l.custom, l.available, l.availableQuantity]), [['l1', 'i1', false, true, 2], ['l2', '', true, true, null]]);
    assert.deepEqual(cart.lines[1].descriptionLines, ['Text: For Dana']);
    assert.deepEqual([...api.linesMissingImages(cart, raw.lineItems)].map(([c, m]) => [c, [...m.keys()]]), [['Catalog', ['i1']]]);
    assert.equal(api.toCart(null, api.EMPTY_TOTALS, img).lines.length, 0);
  });

  test(`${name}: refusals are buyer copy, and an unavailable line stops the checkout`, () => {
    assert.equal(api.cartErrorMessage({ details: { applicationError: { code: 'INSUFFICIENT_INVENTORY' } }, message: 'raw' }), 'There are not enough of this item left.');
    assert.equal(api.cartErrorMessage(new Error('The requested quantity exceeds the available quantity for one or more line items')), 'There are not enough of this item left.');
    assert.equal(api.cartErrorMessage(new Error('Something specific')), 'Something specific');
    assert.throws(() => api.assertAdded({ lineItems: [] }, 'i1'), /couldn't be added/);
    assert.throws(() => api.assertAdded({ lineItems: [{ status: 'OUT_OF_STOCK', source: { catalogReference: { catalogItemId: 'i1' } } }] }, 'i1'), /out of stock/);
    assert.throws(() => api.assertCheckoutable(null), /empty/);
    assert.throws(() => api.assertCheckoutable({ id: 'c', lineItems: [{ name: { original: 'Mug' }, status: 'REMOVED_FROM_CATALOG' }] }), /no longer available: Mug/);
    assert.doesNotThrow(() => api.assertCheckoutable({ id: 'c', lineItems: [{ status: 'IN_STOCK' }] }));
  });

  test(`${name}: the cart id is the checkout id, with separate return paths`, () => {
    assert.deepEqual(api.redirectBody('cart-1', 'https://shop.example.test'), {
      ecomCheckout: { checkoutId: 'cart-1' },
      callbacks: { postFlowUrl: 'https://shop.example.test/catalog/cart', thankYouPageUrl: 'https://shop.example.test/catalog/thank-you' },
    });
    assert.deepEqual(api.redirectBody('cart-1', 'https://shop.example.test/', { thankYou: 'thank-you.html', cart: '/cart.html' }).callbacks,
      { postFlowUrl: 'https://shop.example.test/cart.html', thankYouPageUrl: 'https://shop.example.test/thank-you.html' });
    assert.throws(() => api.redirectBody('', 'https://shop.example.test'), /no id/);
    assert.throws(() => api.redirectUrl({}), /no redirect URL/);
    assert.equal(api.orderIdFromSearch('?orderid=o1'), 'o1');
  });

  test(`${name}: a receipt says paid only when the order does`, () => {
    const order = { number: '10018', currency: 'USD', paymentStatus: 'NOT_PAID', billingInfo: { contactDetails: { firstName: 'Dana' } },
      priceSummary: { total: { amount: '26.50' } }, lineItems: [{ productName: { original: 'Mug' }, quantity: 2, totalPriceAfterTax: { amount: '29.00' } }] };
    const receipt = api.toReceipt(order);
    assert.equal(receipt.orderNumber, '10018');
    assert.equal(receipt.buyerFirstName, 'Dana');
    assert.equal(receipt.paid, false);
    assert.equal(receipt.lines[0].quantity, 2);
    assert.equal(api.toReceipt({ ...order, paymentStatus: 'PAID' }).paid, true);
    assert.equal(api.toReceipt({ number: '0' }).orderNumber, '');
  });

  test(`${name}: a server-priced cart takes its prices from the server's lines and is open to the visitor`, () => {
    const body = api.customCartBody([{ name: 'Engraving', price: 7, description: { label: 'Text', value: 'For Dana' } }], [{ itemId: 'i1' }]);
    assert.deepEqual(body.cart, { source: { channelType: 'WEB' }, customerInfo: { openAccess: true } });
    assert.deepEqual(body.customItems, [{
      name: { original: 'Engraving' }, quantityInfo: { requestedQuantity: 1 }, pricing: { price: { amount: '7.00' } },
      attributes: { itemType: { preset: 'SERVICE' }, descriptionLines: [{ name: { original: 'Text' }, plainText: { original: 'For Dana' } }] },
    }]);
    assert.deepEqual(body.catalogItems, [{ quantity: 1, catalogReference: { appId: CMS, catalogItemId: 'i1', options: { collectionId: 'Catalog' } } }]);
    assert.equal('catalogItems' in api.customCartBody([{ name: 'Quote', price: '120.5' }]), false);
    assert.throws(() => api.customCartBody([]), /at least one line/);
    for (const price of [-1, NaN, 'abc', Infinity]) assert.throws(() => api.customCartBody([{ name: 'X', price }]), /price/);
    assert.throws(() => api.customCartBody([{ name: '', price: 1 }]), /name/);
    assert.throws(() => api.customCartBody([{ name: 'X', price: 1, quantity: 0 }]), /quantity/);
    assert.equal(api.cartIdOf({ cart: { id: 'c1' } }), 'c1');
    assert.equal(api.cartIdOf({ _id: 'c1' }), 'c1');
    assert.throws(() => api.cartIdOf({}), /no cart id/);
  });
}

test('source and composed project build the same bodies', () => {
  assert.deepEqual(source.addBody('i1', 3, 'Prints'), project.addBody('i1', 3, 'Prints'));
  assert.deepEqual(source.customCartBody([{ name: 'Q', price: 5 }]), project.customCartBody([{ name: 'Q', price: 5 }]));
});

test('seed: an item row holds the fields the data layer reads', () => {
  assert.deepEqual(buildItem({ name: ' Mug ', price: '14.5', quantity: 2, sku: 'M-1', description: 'Enamel' }, { url: 'https://static.wixstatic.com/media/x.png' }),
    { title: 'Mug', price: 14.5, description: 'Enamel', quantity: 2, sku: 'M-1', image: 'https://static.wixstatic.com/media/x.png' });
  assert.deepEqual(buildItem({ name: 'Free', price: 0 }), { title: 'Free', price: 0 });
  assert.throws(() => buildItem({ price: 1 }), /name/);
  for (const price of [undefined, '', 'abc', -1]) assert.throws(() => buildItem({ name: 'X', price }), /price/);
  assert.throws(() => buildItem({ name: 'X', price: 1, quantity: 1.5 }), /quantity/);
});

test('seed: stock is tracked for every item of a plan or for none', () => {
  assert.equal(tracksQuantity([{ quantity: 1 }, { quantity: 0 }]), true);
  assert.equal(tracksQuantity([{}, {}]), false);
  assert.throws(() => tracksQuantity([{ quantity: 1 }, {}]), /every item or on none/);
});
