---
name: "How to Setup Wix Payments"
description: Configures Wix Payments as the payment provider. Covers eligibility checking, business verification, bank account setup, and payment method configuration (cards, PayPal, Apple Pay).
---
# How to Set Up Wix Payments

This recipe covers the setup flow needed before creating payment links or collecting payments.

If your recipe list also has the recipe named "Connect a Payment Provider or Payment Method", it connects Wix Payments on any site, and this recipe is for a user who gives, or asks to set up, the account holder's name and a business description.

## Step 1: Gather the required inputs, then confirm them

Connecting Wix Payments needs:

1. First name and last name of the account holder: the person the Wix Payments account and the Terms of Service acceptance are recorded under
2. Product/service description: a short, meaningful description of what the business sells
3. The site's country
4. Terms acceptance: https://support.wix.com/en/article/wix-payments-terms-of-service

Don't ask the user for a detail you already know: fill in every value you have, and ask only for what you could not find. Read `GET https://www.wixapis.com/site-properties/v4/properties` once; its `properties` give the country and the business details below.

- **Country:** `properties.locale.country` (a two-letter code, the format Step 2 and the connect call use).
- **Product/service description:** draft one short sentence from `properties.description`, `properties.businessName` and `properties.categories.primary`, and from any products or services of the site this conversation has already shown. `siteDisplayName` is the site's name in the dashboard, not a description: don't use it as one. If none of these say what the business sells, ask.
- **First and last name:** use a name your environment already gives you for the signed-in user (for example in your instructions, or in a user, session or dynamic context it adds to the conversation), or one the user gave in this conversation. This recipe has no Wix API that returns it. Don't derive a name from an email address, the business name or the site name. If you have no name, ask. If the signed-in user may not be the person the account should be under (for example, they are not the business owner), ask whose name to use.

If the country is not on Step 2's list, skip the rest of this step and follow Step 2. Otherwise, in one message, list all four items with the values you found already filled in, and ask the user to reply confirming or correcting them and stating that they accept the Terms of Service. Don't call connect before that confirmation, with one exception: when the user's own message already gives the account holder's name, accepts the Terms of Service, and asks you to go ahead without asking again, that message is their confirmation. Then fill in the country and the product description from the sources above without asking, connect, and list every value you used in your answer. If no source gives a usable description, ask for it even then, before connecting; never invent one.

## Step 2: Check country support

Wix Payments self-serve connect is currently supported for these countries: `US, CA, GB, ES, AT, BE, FI, DE, IT, NL, PT, CH, LT`.

If the site's country is not on this list, stop here — do not call connect. Tell the user self-serve connect isn't available yet for their country, and point them to the dashboard instead (Settings → Accept Payments).

## Step 3: Connect Wix Payments account

Call:

- `POST https://www.wixapis.com/payments/v1/wix-payments-account/connect`

```json
{
  "account": {
    "firstName": "<USER_FIRST_NAME>",
    "lastName": "<USER_LAST_NAME>",
    "tosAccepted": true,
    "productDescription": "<PRODUCT_DESCRIPTION>",
    "country": "<COUNTRY_CODE verified in Step 2>"
  }
}
```

## Step 4: Handle common setup blockers

### Location-related failure

If setup fails due to location details, update the business location and retry:

- `PUT https://www.wixapis.com/locations/v1/locations/{locationId}`
- Reference: [Update Location](https://dev.wix.com/docs/api-reference/business-management/locations/update-location)

### Already connected

If the account is already connected, the API returns `HTTP 500` with a body like:

```json
{
  "message": "payments already connected",
  "details": { "applicationError": { "code": "INTERNAL_ERROR" } }
}
```

Match on the `message` text, not on the `code` alone — `INTERNAL_ERROR` is a generic code reused for unrelated failures too. This message means the site already has a payment account; it doesn't say which one, and no public Wix API this recipe can use lists a site's connected payment providers. The endpoint also returns it when that account is manual (offline) payments or another provider, so it doesn't prove Wix Payments is connected. On this match:

- Don't say Wix Payments is connected, or already connected.
- If your recipe list has the recipe named "Connect a Payment Provider or Payment Method", open it and connect Wix Payments with it instead: it connects Wix Payments on a site that already has a payment account. Its consent sentence (prohibited products, Terms of Service and service fees) is wider than Step 1's terms acceptance: unless the user's own message already confirmed all three and said go ahead, ask for it in that recipe's words before its connect call.
- Otherwise, tell the user the site already has a payment account, so Wix Payments couldn't be connected from here, and that they can check which providers are connected, and connect Wix Payments, in the dashboard under **Settings → Accept Payments**.
- Don't retry the call.

### Unsupported country

If `account.country` isn't one of the countries listed in Step 2, expect an `INVALID_ARGUMENT`-style `HTTP 400` error. Step 2's own check should make hitting this rare — don't retry the call with a different country value; tell the user the same thing Step 2 would have.

## Step 5: Complete dashboard onboarding

Connecting the account is not always the final step. To receive payments, the site owner may still need to complete Wix Payments onboarding in the site dashboard.

Connecting Wix Payments and being able to accept real checkout payments are two separate gates: the site may also need a premium eCommerce plan (Settings → Plans). Mention this even after a successful connect.

## Important Notes

1. Never invent identity or business details: each value either comes from a source named in Step 1 or from the user. The user confirms every value before connect, except in Step 1's exception, where their own message gives the name, the terms acceptance and the go-ahead.
2. Always obtain explicit user consent before calling connect (in Step 1's exception, the user's message is that consent) — this creates a real Wix Payments account and records a legally-binding Terms of Service acceptance under the name provided.
3. Use the exact values the user confirmed, with any corrections they made.
4. Verify readiness by testing a real payment flow (for example, create payment link) after setup.
