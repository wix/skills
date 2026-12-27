---
name: "Test Purchases and Payments"
description: "Turns on checkout test mode so the user can try a full purchase on their Wix site, headless or not, without a real payment, also before the site has a premium plan or a payment method, and cleans up the test orders. Use when the user wants to test their checkout or payments, or place a test order."
---
# Test Purchases and Payments

In test mode, checkout shows a test payment in place of the real payment methods, and the purchase creates a test order. No money moves. The site needs no premium plan and no connected payment method for it, so don't send the user to upgrade or connect one first: those are for real payments. It works for store products, restaurant orders and one-time donations, not for bookings, subscriptions or gift cards. It does not check that the real payment provider charges cards.

1. **Check the site and turn it on, in one script.** Run this with site scope. It needs no other read first: it looks for the Wix Members Area app itself, because the owner-only value does nothing on a site without one.

   ```javascript
   async function () {
     const everyVisitor = false; // true only after the user's yes, see step 2
     const { data } = await wix.request({ scope: "site", method: "GET", url: "https://www.wixapis.com/apps-installer-service/v1/app-instances" });
     const hasMemberArea = (data.appInstances || []).some((a) => a.appDefId === "14cc59bc-f0b7-15b8-e1c7-89ce41d0e0c9" && a.enabled);
     if (!hasMemberArea && !everyVisitor) return { hasMemberArea, changed: false };
     const testMode = hasMemberArea ? "ENABLED_TO_OWNER_AND_COLLABORATORS" : "ENABLED_TO_ALL";
     const res = await wix.request({
       scope: "site", method: "PATCH", url: "https://www.wixapis.com/ecom/v1/checkout-settings",
       body: { checkoutSettings: { checkoutFields: { testMode } }, fieldMask: { paths: ["checkoutFields.testMode"] } },
     });
     return { hasMemberArea, changed: true, testMode: res.data.checkoutSettings.checkoutFields.testMode };
   }
   ```

2. **Read the result.** `testMode` is the saved value ([reference](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/settings/checkout-settings/update-checkout-settings)).
   - `ENABLED_TO_OWNER_AND_COLLABORATORS`: it is on for the owner and collaborators. Customers still pay as usual.
   - `changed: false`: there is no member area, such as on a headless site, so test mode has to be on for every visitor. Every checkout then places a test order, and it turns off after 30 minutes. Tell the user this, and after their yes run the script with `everyVisitor = true`. When they already agreed to that, start with `true`.
3. **Tell the user how to buy.** Open the live site, publishing it first if it is a draft (for the owner-only value, sign in to it as the owner or a collaborator), add an item, check out and pay with the test payment. If checkout shows a real payment method, stop: that purchase would be charged.
4. **Clean up when they are done.** Test orders reduce stock until they are canceled. Find them with `POST https://www.wixapis.com/ecom/v1/orders/search` and `{ "search": { "filter": { "demo": true, "status": "APPROVED" } } }`. After the user's yes, cancel each one by its `orders[].id`, and never an order whose `demo` is not `true`: `POST https://www.wixapis.com/ecom/v1/orders/<id>/cancel` with `{ "restockAllItems": true }`. Then set `testMode` to `DISABLED` with the PATCH in step 1.
