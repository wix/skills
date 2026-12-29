---
name: "Test Purchases and Payments"
description: "Turns checkout test mode on or off, so the user can try a full purchase on their Wix site, headless or not, without a real payment, also before the site has a premium plan or a payment method, and cleans up the test orders. Use when the user wants to test their checkout or payments, on a computer or a phone, place a test order, or turn test mode off."
---
# Test Purchases and Payments

In test mode, checkout shows a test payment in place of the real payment methods, and the purchase creates a test order. No money moves. The site needs no premium plan and no connected payment method for it, so don't send the user to upgrade or connect one first: those are for real payments. It works for store products, restaurant orders and one-time donations, not for bookings, subscriptions or gift cards. It does not check that the real payment provider charges cards.

Turn it on for the user: don't answer with manual steps only, and don't say you can't help because you can't use their phone or browser. Their request to test is the approval for test mode for the owner and collaborators, which changes nothing for customers, so turn that on in the same turn. Test mode for every visitor needs the user's yes first.

1. **Check the site and turn it on, in one script.** Run this with site scope. It needs no other read first: it reads the current test mode, and looks for the Wix Members Area app because the owner-only value does nothing on a site without one.

   ```javascript
   async function () {
     const everyVisitor = false; // true only when the user asked for every visitor or agreed to it, see step 2
     const url = "https://www.wixapis.com/ecom/v1/checkout-settings";
     const [settings, apps] = await Promise.all([
       wix.request({ scope: "site", method: "GET", url }),
       wix.request({ scope: "site", method: "GET", url: "https://www.wixapis.com/apps-installer-service/v1/app-instances" }),
     ]);
     const before = settings.data.checkoutSettings.checkoutFields?.testMode || "DISABLED";
     const hasMemberArea = (apps.data.appInstances || []).some((a) => a.appDefId === "14cc59bc-f0b7-15b8-e1c7-89ce41d0e0c9" && a.enabled !== false);
     const testMode = everyVisitor ? "ENABLED_TO_ALL" : "ENABLED_TO_OWNER_AND_COLLABORATORS";
     const alreadyOn = before === "ENABLED_TO_ALL" || (before === testMode && hasMemberArea);
     if (alreadyOn || (!hasMemberArea && !everyVisitor)) return { before, hasMemberArea, alreadyOn, changed: false };
     const res = await wix.request({
       scope: "site", method: "PATCH", url,
       body: { checkoutSettings: { checkoutFields: { testMode } }, fieldMask: { paths: ["checkoutFields.testMode"] } },
     });
     return { before, hasMemberArea, changed: true, testMode: res.data.checkoutSettings.checkoutFields?.testMode };
   }
   ```

2. **Read the result.** `testMode` is the saved value ([reference](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/settings/checkout-settings/update-checkout-settings)).
   - `changed: true` with `ENABLED_TO_OWNER_AND_COLLABORATORS`: it is on for the owner and collaborators. Say that customers still pay as usual.
   - `changed: true` with `ENABLED_TO_ALL`: it is on for every visitor, and turns off after 30 minutes.
   - `alreadyOn: true`: test mode was already on and nothing was changed. `before` says for whom: with `ENABLED_TO_ALL`, tell the user that every visitor's checkout places test orders, and that it may end soon: it turns off 30 minutes after it was first turned on, and setting it again does not restart the 30 minutes.
   - `alreadyOn: false`: there is no member area, such as on a headless site, so test mode has to be on for every visitor. Every checkout then places a test order, and it turns off after 30 minutes. Tell the user this, and after their yes run the script with `everyVisitor = true`. When they already agreed to that, start with `true`. When `before` is `ENABLED_TO_OWNER_AND_COLLABORATORS`, say that owner-only test mode is already saved but has no effect without a member area.
   - An error, or any other saved value: say that test mode could not be turned on, and why.
3. **Tell the user how to buy.** Open the live site on the computer or phone (for the owner-only value, sign in to it as the owner or a collaborator), add an item, check out and pay with the test payment. If checkout shows a real payment method, stop: that purchase would be charged. If the site is still a draft, say that it has to be published first and offer to do it: publishing makes the site public, so never do it unasked. Turning test mode on is all the setup there is, so don't look up products or other settings. Test orders send the usual order emails and are left out of sales reports. Tell the user that they reduce stock, and offer to cancel them and turn test mode off when the user is done.
4. **Clean up when they are done, or turn test mode off when they ask.** Test orders reduce stock until they are canceled. Owner-only test mode never turns off by itself, so until then the owner's own purchases stay test orders. The requests below are complete, so don't look them up.
   - **Turning test mode off:** their request is the approval. Do it in the same turn, whether or not there are test orders to cancel, with `PATCH https://www.wixapis.com/ecom/v1/checkout-settings` and `{ "checkoutSettings": { "checkoutFields": { "testMode": "DISABLED" } }, "fieldMask": { "paths": ["checkoutFields.testMode"] } }`. Then offer to cancel the test orders.
   - **Canceling test orders takes two turns, also when they already said to cancel them all:** find and list the orders, end your turn on the question, and cancel only after they answer. Never put the search and a cancel in the same script or the same turn: some of these orders can be from real shoppers, and the user has not seen which ones they are.
   - **Find them.** An order is a test order only when its `demo` is `true`. Never pick one by its total, buyer or date, and never cancel any other order here. Run this with site scope, it only reads:

     ```javascript
     async function () {
       const found = await wix.request({
         scope: "site", method: "POST", url: "https://www.wixapis.com/ecom/v1/orders/search",
         body: { search: { filter: { demo: true, status: "APPROVED" }, cursorPaging: { limit: 100 } } },
       });
       return {
         testOrders: (found.data.orders || []).map((o) => ({
           id: o.id, number: o.number, createdDate: o.createdDate, total: o.priceSummary?.total?.formattedAmount,
           buyer: o.buyerInfo?.email, items: (o.lineItems || []).map((i) => `${i.quantity} x ${i.productName?.original}`),
         })),
         hasMore: Boolean(found.data.metadata?.hasNext),
       };
     }
     ```

   - **List them and ask.** Give each one by number, date, items and buyer. A shopper who checked out while test mode was on for every visitor placed a test order too, and expects to receive it. Ask the user to look for buyers they don't recognize, and offer to email those buyers that the order is canceled. With no test orders, say that there are none to cancel.
   - **After their yes,** cancel each approved order by its `id`: `POST https://www.wixapis.com/ecom/v1/orders/<id>/cancel` with `{ "restockAllItems": true, "sendOrderCanceledEmail": false }`, and `true` for the email only for the buyers the user chose to email. An order is canceled when the response has `order.status` `CANCELED`; name any that failed. The search can still return a canceled order as `APPROVED` for a few seconds, so don't cancel it again. When `hasMore` was `true`, search again and ask about the orders that are left, without the ones you just canceled.
