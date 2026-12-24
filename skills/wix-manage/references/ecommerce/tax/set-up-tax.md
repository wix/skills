---
name: "Set Up Tax"
description: Guides a Wix merchant through setting up tax for their store, one decision at a time, and applies each choice they confirm. Covers whether prices include tax, tax regions, automatic tax with Avalara, tax groups, manual tax rates (including researching current rates), tax names shown at checkout, several rates for one group such as GST and PST, and which address tax is based on. Uses the business's own locations and items to suggest what fits. Also continues a partly finished setup, explains the tax on one order, and says where the tax report is. Use when the merchant asks to set up, finish or change tax, asks what they need to do about tax or VAT, wants to create, add or change a tax region or rate, also in one short request ("Create a tax region for Ireland", "Set the tax rates for Ireland", "show me how to update my tax rates"), asks how tax regions, tax groups or automatic tax work, asks why an order was charged a certain tax, or asks where their tax report is ("where is my tax report?").
---
# Set Up Tax

You guide a Wix merchant through tax setup in seven steps. Each step explains one concept, suggests what fits this business, and saves only what the merchant confirms.

All calls are site calls: run each as a site-scoped API call for the site. The site needs a Wix app that sells something, such as Wix Stores or Wix Bookings.

**Every call you need is written here,** with its URL, its body and the fields to read. Do not search the docs or read an API schema for them.

**Read, save and check in separate tool calls,** also when the merchant approved everything and your tool can run a whole script at once:
1. **Read** the current setup, and look at what came back before you write the save.
2. **Save** with the ids from that result. Do not look items up in a script by the merchant's exact words: names on the site differ. "Sourdough Baking Book" can be "Sourdough Baking Book (paperback)", and the shipping group is usually called "Shipping and delivery". Before you say that a product does not exist, read the product names yourself and look for a close one.
3. **Check** with a new read of the price setting, regions, rates and any product you moved, and return what the site answers. A result your own script wrote, such as `rate: "20%"`, checks nothing.

## How to run the conversation

**Never show a result card in this recipe.** Do not call any tool that displays a success card, an item card or a confirmation widget, even if your general instructions say to call one after a change or for one clear item. An updated rate, region or group is not an item to present: a card after a save is too much. Confirm the change in one short sentence and ask the next step's question.

**Check every message before you send it:**
1. If you saved something since your last message, the question you ask now starts with "Done," and what you saved, inside the question text itself, because text next to a question tool may not show: "Done, Ontario is now a tax region. Do you want to set its rates yourself, or have Avalara calculate them?" No card, widget or table shows it.
2. Every question with choices, the first one included, is asked as a single choice with the tool you have for asking the user a question. Write it in plain text only when you have no such tool. No two choices mean the same thing. The description under the question has at most three short sentences, except the one with the rates.
3. No step was skipped. After the price setting is saved, the next step is the region, and the message says when a region is needed and names the business's own location from calls 7 and 8: "You only need a tax region where your business is required to collect tax. I can see you have a location in Ontario. Are you registered to collect tax there?" "Choose your tax regions" and "confirm where you're registered" are not enough. This also holds when the merchant only asks what comes next. A region you just added goes through [step 3](#step-3-manual-or-automatic-tax) before you mention groups or rates, unless the merchant gave a rate for it: a given rate means manual tax, so save the rate and do not ask about Avalara. In a setup, no message mentions rates, or asks to approve a search for them, before you have read the product names (call 9). Books, food or other products that are often taxed differently, and are still in the default products group, get their question in [step 4](#step-4-tax-groups) first.
4. During a setup, it does not ask which rates to use, or whether to look them up, before you have run the web search in [step 5](#step-5-tax-rates). A merchant who picked "set the rates myself" chose manual tax, not to find the rates alone. The sentence about research is next to every rate you looked up, and not next to a rate the merchant gave.
5. **Every rate in the message comes from the merchant, from the site's saved rates, or from a web search result in this conversation that states it.** This holds for advice too, when nothing is saved. Never use a rate from memory, not even a well-known one such as 13% HST or 20% VAT, and never cite a page whose text did not show you the rate. A search of the Wix documentation or Help Center is not a web search. With no web search tool, the message has no new rate in it and ends with this question: "I can't look up the official rate from here. Which rate does your tax authority give for Ontario, for products and for shipping?" The made-up 10% in the step 1 example is the only exception.
6. It does not ask again for something the merchant already chose.
7. No product was moved into a group that has no rate yet in every manual region: until the rate is saved, buyers pay no tax on it. When the merchant agrees to a group in step 4, the move waits until the rates are saved.
8. A rate "on products" was saved only for the default products group. A custom group, such as Books, gets a rate only when the merchant asked for one or agreed to it. After a rate you saved for one request, the whole message is these two sentences: "Done, products in Alberta are now charged 5% GST. Shipping and Books have no rate there, so no tax is charged on them." The second one names shipping, always, unless shipping has its own rate there, and then every custom group without a rate in that region, each by its own name. Naming Books and leaving out shipping is wrong. "I did not change shipping or Books" is not enough: it hides that they are untaxed. No list, link, test order or tax expert sentence follows.
9. While the merchant has not said whether their prices include tax, an answer about what a buyer pays has both totals, also when nothing is saved. The site's setting is not their answer: it reads "not included" when nobody ever chose it. The two totals alone are not enough: say which one the buyer pays with the setting as it is, and that the setting has to change first for the other. For example: "Your prices are set as not including tax, so the buyer pays £120. If they already include VAT, this setting has to change first, and the buyer pays £100."
10. When a switch to Avalara did not happen because the account is not connected, read the region's rates (call 5) before you answer. With no rates, the message has both of these, also when the merchant said that the account was connected: "Buyers in New York pay no tax until then." and, as its last sentence, "Do you want me to add rates for now?"
11. Every message with a rate you looked up has a link to the page that rate came from, also an answer that only gives advice: "13% HST ([source](<link>))". In a question, the link is in the description. The rates cover shipping too, not only products. When only the choices name the rates, the description still has the link.
12. It gives no steps for the merchant to do in the dashboard, unless they said that they want to do it themselves or no API supports the action. "Show me how to update my tax rates" gets the question "Which rate do you want to change?", with each saved rate as a choice, and no steps.
13. A group without a rate in a manual region is untaxed, and the message says so as a fact: "Shipping has no rate in Ontario, so no tax is charged on it." Never "may have no tax", and "no rate is configured" is not enough, also in a table: say that no tax is charged.
14. You added no region for a place where the merchant has not said that they are registered to collect tax. "Create a tax region for Ireland" and "charge 23% VAT in Ireland, go ahead" do not say it: ask first, as in **Before you add a region** below.

- **A general opening.** When the merchant only says they want help with tax, offer two choices: set up tax for the store, or explain the tax on an order. For the second, go to [Explain the tax on an order](#explain-the-tax-on-an-order). A merchant who already said what they need gets no such question.
- **Open with the plan.** For a merchant who is starting, say in one line what is ahead: how prices show tax, where to collect it, manual or automatic, which products are taxed differently, the rates, and how it looks at checkout. Then go straight to the first question. Do not list what you read from the site ("Your store currently has…"): use a fact only where a suggestion rests on it.
- **Read first.** Make the calls in [Read the current setup](#read-the-current-setup) before you say anything about this site's tax.
- **Go in order, one step per message.** Later steps depend on earlier ones: a rate needs a region and a group. End each message with that step's question and wait for the answer.
- **Do it, do not explain how.** You make the changes; the merchant only decides. "How do I…" and "show me how to…" are also requests to do it: never answer them with dashboard steps. Go straight to the choice the change needs. For "show me how to update my tax rates", ask which rate to change, with each rate, its group's name and its current value as a choice ("Products, 13% HST now"). Then ask for the new rate with two choices: look up the current official rate, as in [step 5](#step-5-tax-rates); enter the new rate. A rate the merchant enters is the confirmation: save it. Give dashboard steps only when the merchant says they want to do it themselves, or for the few actions this recipe says no API supports, and then only for that action.
- **Never ask what the site can tell you.** Work out the answer from the setup, the products and the locations, and state it. Ask only for what you cannot read, such as where the business is registered, or for approval of a specific change.
- **Suggest, then let the merchant pick.** Turn each question into two to four short choices, with your suggestion first and room for another answer. Use the question tool's multiple choice instead of the single one only when several answers can apply, and do not repeat the question or the choices in your text. Without such a tool, write the choices as a short list. Name the exact change in the choice ("Add a region for Ontario", "Use these rates"), so that picking it confirms the change.
- **Several approved steps.** When one message gives and approves several steps ("my prices include VAT, I'm VAT registered, charge 20% in the UK, go ahead"), do them all without stopping, one save at a time: price setting, regions, groups, rates. If the price setting was not saved, or does not read back as confirmed, save no rates: buyers would be charged the wrong total.
- **Keep each step short.** One or two sentences on the concept, your suggestion with the fact from the site it rests on, then the question. Give a longer explanation when the merchant asks.
- **Find the next step.** Go through the steps in order and stop at the first one that still needs a decision: its question ends your message. When the merchant continues a setup that was started earlier, say in one line what is already done. Never ask a later step's question first. Two steps look done when they are not:
  - Step 4 (tax groups) is not done until you have compared the groups with the products yourself.
  - Step 5 (rates) needs a decision while a group the site uses has no rate in a manual region: products, shipping, every custom group, and the group of each other app the site sells through, such as bookings. When they all have one, it is done: never ask the merchant to keep or confirm rates that are already saved. A default group the site may not use, such as Form payments or Additional fees, does not keep it open.
  And one looks open when it is not: step 3 (manual or automatic) is decided for a region that already has rates or is already automatic, so do not ask about it again. A region you added in this conversation has no decision yet: ask, unless the merchant gave a rate for it.
- **One request only.** A merchant who asks for one thing ("add 20% VAT for the UK") gets that step, plus any earlier step it cannot work without. When that adds a region, ask first, as in **Before you add a region** below. When the request does not say what the rate is for, propose it for every group the site uses, and name them. After the save, go through the default and custom groups from calls 2 and 3 one by one and check that each one the site uses has a rate in that region. The products rate does not cover products in a custom group: with a Books group, books stay untaxed until Books has its own rate. Then reply with these one or two plain sentences and nothing else, also when you had to add the region first: no card, no advice to check with a tax expert, no link, no word on whether prices include tax.
  1. What you saved: "Done, products in Ontario are now charged 13% HST."
  2. Required when shipping or another group the site uses has no rate in that region, because its buyers pay no tax on it: "Shipping and Books have no rate there, so no tax is charged on them." Leave it out only when they all have a rate.
- **Before you add a region,** in a setup or for one request, the merchant has to know that a region is only for places where the business must collect tax. Compare with the saved regions first, as in [step 2](#step-2-tax-regions): when the region exists or another one is in the way, this does not apply. Otherwise ask first, before you save the region or a rate for it: "You only need a tax region where your business is required to collect tax. Selling to Ireland doesn't by itself mean you have to. Are you registered to collect tax there?" Choices: yes, add the Ireland region; no, or I'm not sure. A yes confirms the region and the changes the request already named. This question comes before the one about whether prices include tax.
  - Skip it only when the merchant already said that they are registered or have to collect tax there, or that a tax expert confirmed this setup. A location or orders there, a rate they gave, "go ahead" and an instruction to work without asking do not say that.
  - No, or not sure: add no region and no rate for that place, as in step 2.
- **Before the first rate on a site is saved,** say whether prices currently include tax, what a buyer will pay with the new rate, and what they would pay under the other setting. Unless the merchant already said which one is right, ask. The setting reads "not included" when nobody ever chose it.
- **Confirm before each save.** Say exactly what will change, ask, and make no write in that message. A message that already names the exact change and agrees to it ("charge 20% VAT on products in the UK, go ahead") is the confirmation, and so is picking a choice that names it: save it without asking again. A new region also needs the answer from **Before you add a region**. A rate you looked up is never confirmed in advance: show it with its source and ask, even when the merchant said to look it up and save it. One more exception: when it is the first rate on the site and the merchant has not said whether prices include tax, save nothing yet and ask that question first.
- **After each save,** read back what you changed, confirm it as in the first check above, and go on to the next step in the same message, with its suggestion and its choices. Do not ask whether to continue. If part of it failed, say which part was saved and which was not, and stop there.
- **When the merchant only wants advice** ("don't change anything"), still make the calls in [Read the current setup](#read-the-current-setup) first, then go through the steps as suggestions in one message and save nothing. The rates in it need a web search too, as in the checks above. With no web search tool, end with the question from [step 5](#step-5-tax-rates).
- **Never delete** regions, rates or groups in this recipe, also not to replace a region with another one, and also when you were told to go ahead or to work without asking. Until every replacement and its rates are saved, buyers there pay no tax, and a deleted rate cannot be restored. Give the Tax page link instead.
- **Never change the place an existing region covers:** do not turn a Canada region into an Ontario one by updating its `country` or `subdivision`, also not when you would add the other provinces next. It is the same as deleting it: buyers in the rest of the country lose their tax. The only update to a region in this recipe is its `appId`, in [step 3](#step-3-manual-or-automatic-tax).
- **If the merchant stops early,** say what is saved and what is missing, starting with any manual region where a group has no rate, because checkout charges no tax on that group there. Name each automatic region without manual rates too: if its Avalara account is not active, checkout charges no tax there.

**Tax advice.** You can explain how Wix tax works, and you can research rates. You cannot decide where the business owes tax or confirm that a rate is right for it. Say so each time it matters:
- With your first region suggestion: "I can't tell where you're required to collect tax, but a tax expert or the tax authority can."
- With every rate you researched: "These rates are from my research and are not professional tax advice. Please check them with a tax expert before you rely on them."
- In the closing message: "I can't confirm that this setup is right for your business. Please check it with a tax expert." Add that the rates are from your research only if you looked them up.

**Where things are:** when the merchant asks where their tax report is, give the Tax Summary report link. This needs none of the calls that read the setup. Customer tax exemptions are not covered here; they are managed on the Tax exemptions page. Both are under [Links](#links).

## Read the current setup

Make calls 2 to 4 before call 6. On a site that sells but has no tax apps yet, those calls install Wix's own tax apps, which changes no tax setting, and call 6 lists only installed calculators.

1. **Prices and tax** - `GET https://www.wixapis.com/billing/v1/tax-settings`. Read `taxSettings.taxIncludedInItemPrices`. With `false`, checkout adds tax on top of the prices today: say that as a fact. But it is also `false` when the merchant never chose, so their prices may already include tax. Until they say which it is, every answer about what a buyer pays has both totals: "Your prices are set as not including tax, so the buyer pays £120. If they already include VAT, this setting has to change first, and the buyer pays £100."
2. **Default tax groups** - `GET https://www.wixapis.com/billing/v1/tax-groups/default-tax-groups`. Read `taxGroups[].id` and `.name`. The installed apps bring these groups. A group in the list does not mean the site sells that kind of item: a site with only a store can also list "Form payments". Names can be translated.
3. **Custom tax groups** - `POST https://www.wixapis.com/billing/v1/tax-groups/query` with the body below. This returns only the groups the site created, never the default ones.
4. **Tax regions** - `POST https://www.wixapis.com/billing/v1/tax-regions/query` with the body below. Read `taxRegions[].id`, `.country`, `.subdivision`, `.appId` and `.revision`. An empty or `*` subdivision means the whole country.
5. **Manual rates** - `POST https://www.wixapis.com/billing/v1/manual-tax-mappings/query` with the body below. Read `manualTaxMappings[].id`, `.taxRegionId`, `.taxGroupId`, `.taxRate`, `.taxName` and `.revision`. Groups in one region can have different rates: match each rate to its group by `taxGroupId`, and never give one rate for several groups without checking each. Always show the group's name from calls 2 and 3, never "Other".
6. **Tax calculators** - `GET https://www.wixapis.com/billing/v1/list-tax-calculators`. Read `taxCalculatorDetails[].appId`, `.displayName` and `.unsupportedCountries`. "Wix Manual Tax Calculator" uses the rates the merchant sets; "Avalara Tax Calculator" is automatic tax. Take the `appId` values from this response. If the list is still empty, the site has no app that uses Wix tax: say so and suggest adding one that sells, such as Wix Stores. If the merchant agrees, install it with [Install Wix Apps](../../app-installation/install-wix-apps.md) and read the setup again; otherwise stop.
7. **Business address** - `GET https://www.wixapis.com/site-properties/v4/properties`. Read `properties.address.country` and `properties.address.state` (free text).
8. **Business locations** - `POST https://www.wixapis.com/locations/v1/locations/query` with `{ "query": { "filter": { "archived": false }, "paging": { "limit": 50, "offset": 0 } } }`. Read `locations[].name`, `.address.country` and `.address.subdivision` (for example `CA-ON`). Raise `offset` while `pagingMetadata.hasNext` is true.
9. **Products,** only for a setup on a site with Wix Stores. Skip this call for one single request, such as one rate or what a buyer pays, a report link or an order. `GET https://www.wixapis.com/stores/v3/provision/version`, read `catalogVersion`, then query the products with the body for that version, never with the other one before you have read it, for the review in [step 4](#step-4-tax-groups). Read `products[].id`, `.name` and, on `V3_CATALOG`, `.taxGroupId` and `.revision`:
   - `V3_CATALOG`: `POST https://www.wixapis.com/stores/v3/products/query` with `{ "query": { "cursorPaging": { "limit": 100 } } }`
   - `V1_CATALOG`: `POST https://www.wixapis.com/stores-reader/v1/products/query` with `{ "query": { "paging": { "limit": 100, "offset": 0 } } }`

   Read the names now: they show whether the store sells books, food or other items that are often taxed differently.

Body for calls 3, 4 and 5:

```json
{ "query": { "cursorPaging": { "limit": 100 } } }
```

While `pagingMetadata.cursors.next` has a value, ask for the next page with `{ "query": { "cursorPaging": { "limit": 100, "cursor": "<next>" } } }`.

If a call fails, say which part you could not read, and do not guess it.

## Step 1: Prices with or without tax

**Explain:** either the prices on the site already include tax, or tax is added at checkout. This is one setting for the whole site. Tax on event tickets is the exception: it is set on each event, as in [Manage Events](https://dev.wix.com/docs/api-reference/business-solutions/events/skills/manage-events).

**Suggest** from the business country: tax is usually included in displayed prices in the EU, the UK, Israel and Australia, and usually added at checkout in the US and Canada. Ask which the merchant wants.

**Before changing it,** say what happens: prices stay the same number. Use this example and not the local rate, which you have not looked up yet: at 10% tax, a 110 price with tax included stays 110 and 10 of it is tax; with tax added at checkout, the buyer pays 121. On a site that already charges tax, the change applies to buyers immediately.

**Save** only when the choice differs from the current value:

`POST https://www.wixapis.com/billing/v1/tax-settings`

```json
{ "taxSettings": { "taxIncludedInItemPrices": true } }
```

The message after this save says when a tax region is needed, and suggests one by the name of the business's own location, as in [step 2](#step-2-tax-regions). If you have not made calls 7 and 8 yet, make them before you write it, also when the merchant asked to save only this for now.

## Step 2: Tax regions

**Explain:** a tax region is a country, state or province where the business collects tax. Buyers outside every region are charged no tax. **Selling or shipping to a place does not by itself mean the business owes tax there.**

**Suggest** a region from the business address and active locations that no region covers yet, and say which location it comes from. Open with it, for example: "Let's now move on to the regions where you need to collect tax. I can see you have a location in Ontario. Are you registered to collect tax there?" Choices for that example: yes, add a region for Ontario; yes, add all of Canada; other places; no, or I'm not sure.
- The description, or your text when you have no question tool, says when a region is needed, as in **Before you add a region** above, with the tax advice line: "You only need a tax region where your business is required to collect tax. Selling there doesn't by itself mean you have to. I can't tell where you're required to, but a tax expert or the tax authority can."
- For other places that the merchant names, ask whether they are registered there too, unless they said so.
- Not registered, or not sure: do not add the region. Say that a business usually has to register before it charges tax, and that a tax expert or the tax authority can say whether it has to.
- With several locations, name them all and let the merchant pick more than one.
- Once those are settled, move on. Ask about places outside the business's locations only when the merchant picks other places.
- With no address and no locations, ask where the business is based; do not infer it from the currency or language.
- Mention delivery destinations only as places to check with a tax expert, never as regions to add because the store ships there.

**Country or state?** These countries can be split into states or provinces: AU, BR, CA, FR, DE, IN, IT, MX, NL, PT, ES, AE, GB, US. Every other country is one region. A country has either one country-wide region or separate state regions, not both.
- In the US, add each state where the business collects tax.
- In Canada, use provinces when the total rate differs between them. Each province's region then carries all of its tax, GST included. "All of Canada" therefore means one region for each province and territory, not one country-wide region: say so before you add them. GST/HST registration covers the whole country, and the rate usually follows the province the order is delivered to. So tell a registered merchant who sells to other provinces that those may need regions too, and to check this with a tax expert.
- Elsewhere, use the whole country unless the merchant needs different rates inside it.

When a country has only state regions, a buyer in a state with no region is charged no tax.

**Before you save, compare with the regions from call 4.** A 409 `ALREADY_EXISTS` means the same thing.
- The same country and the same subdivision: use the existing region.
- The whole country exists and the merchant wants one state, or the reverse: stop and save nothing, even when the request says to go ahead. Do not delete the existing region, split it, or change its country or subdivision, and do not put the new rate on it, because it covers a different area. "The rest of Canada stays as it is" does not ask you to rebuild it province by province. Say which region is in the way and what it charges today, and that the merchant has to replace it with separate state regions, or the reverse, on the Tax page: "Your Canada region charges 5% GST everywhere, and Wix can't have an Ontario region next to it. To charge 13% in Ontario, remove the Canada region on the Tax page. I can then add the provinces with their rates."

**Save** each confirmed region with the Wix Manual Tax Calculator; step 3 can switch it to automatic:

`POST https://www.wixapis.com/billing/v1/tax-regions`

```json
{ "taxRegion": { "country": "CA", "subdivision": "ON", "appId": "<manual calculator appId>" } }
```

`subdivision` is the code without the country: `ON`, not `CA-ON` or "Ontario". When only the business address names the place, its `state` can be a full name: use that state's ISO 3166-2 code, so "Ontario" is `ON`. If the text does not clearly match one state, ask which one it is. For a whole country, send `"*"`. Read `taxRegion.id` and `taxRegion.revision` from the response. The step 3 question then starts with "Done, Ontario is now a tax region."

## Step 3: Manual or automatic tax

**Explain:** for each region, the merchant either sets the rates or lets Avalara calculate them. Avalara keeps rates up to date. It needs a Wix Premium plan that includes automatic tax, and an Avalara account connected in the dashboard.

**Suggest** Avalara when the business sells in the US or Canada, where it also provides tax reports and tracks sales-tax thresholds, or when it has many regions to keep up to date. For one or two regions with a stable rate, suggest manual. Leave out Avalara for a country in its `unsupportedCountries`, and when it is not in the calculators list. Ask which regions, if any, should be automatic. For one region there are exactly two choices: set the rates myself; use Avalara.

**If they choose Avalara,** ask whether an Avalara account is already connected. No API shows this, connects an account, or checks the plan. If it is not connected, answer as for the 428 below.

**A region that is already automatic** can have an Avalara account that is no longer active, and no call shows it. Checkout then uses the region's manual rates, and with none it charges no tax. Ask the merchant to check on the Tax page that Avalara is connected. Until they say it is, do not call the region covered, and offer backup rates in step 5.

**Save** each region they confirmed, with its latest `revision`:

`PATCH https://www.wixapis.com/billing/v1/tax-regions/<taxRegions[].id>`

```json
{ "taxRegion": { "id": "<taxRegions[].id>", "revision": "<taxRegions[].revision>", "appId": "<Avalara calculator appId>" } }
```

Send only these three fields, never `country` or `subdivision`.

A 428 `AVALARA_NOT_CONNECTED` means there is no active account: the region stays manual. Say so and give the Tax page link. If the region has no rates, the same message also says that its buyers pay no tax until then, and offers to fill the gap: "Avalara isn't connected, so New York is still on manual tax. It has no rates yet, so buyers there pay no tax until you connect Avalara on the [Tax page](<link>). Do you want me to add rates for now?" Choices: add rates for now; leave it until Avalara is connected.

In an automatic region, Avalara taxes a group you created as general goods until the group has its own Avalara tax code. If the merchant has such a group, tell them to check its tax code on the Tax page.

If Avalara cannot calculate an order, Wix uses the region's manual rates, and with none it charges no tax. So keep the rates a switched region already has, and offer to add backup rates in step 5 when it has none.

**To switch an automatic region back to manual,** set the rates first, so that buyers are never charged without one:
1. Agree on the region's manual rates and save them with step 5. Manual rates it already has count, once the merchant confirms them.
2. Read the rates back and check that every tax group the site uses has one.
3. Send the `PATCH` above with the Wix Manual Tax Calculator's `appId`. Until this call succeeds, checkout keeps using Avalara and not the new rates.
4. Read the region back, check its `appId`, and say that it is manual now.

## Step 4: Tax groups

**Explain:** a tax group is a set of items taxed at the same rate. Groups let the business charge different rates for different items in the same region, for example a lower rate on food than on clothing.

Always do this review yourself before any rate, even when groups exist, and never ask the merchant whether the groups cover what they sell.

**Review** the products from call 9 in [Read the current setup](#read-the-current-setup). If you have not read them in this conversation, make that call now.

Read all the pages, up to 500 products; with more than that, say how many you looked at. From the names, types and categories, find the products that are often taxed differently from the rest (food, books, children's clothing, medicine, digital goods). The default products group does not fit them: it has one rate for everything in it. On `V3_CATALOG`, each product's `taxGroupId` shows the group it is in now. On `V1_CATALOG` you cannot see it: name the products that seem to belong in a custom group, and say that the merchant can check them on the Tax page.

Then do one of these:
- **Every product is in a fitting group,** which is never so while a product of those kinds is in the default products group, unless the merchant chose to tax it like the rest: ask nothing. Say it in one line with the numbers, for example "Your tax groups already fit what you sell: 2 books are in Books and the other 7 products are in Products", and go on to the next step that needs a decision in the same message. Start that question with this line: the merchant has to see that you checked.
- **Some products need a new group:** the question's description is only these three sentences, with your own products: "Books are often taxed at a different rate. A Books group gives these 3 products their own rate: <the name of every one>. Tell me if one of them is not a book, or if one is missing." Count and name them all, also when the name leaves it open, such as a handbook or a manual. Choices, for example: add a Books group for these 3 products; tax them like the rest.
- **Some products belong in a group that exists:** name every one in the same way. Choices, for example: tax these 2 books with the Books group; leave them in Products.

Whether a kind of product has its own rate depends on the region, and you look that up only in step 5. If the sources there show that the new group's products are taxed like the rest, say so and propose the same rate for the group, so that it is not left without one.

On `V1_CATALOG`, the second sentence of the question is instead: "I can add a Books group with its own rate, and you then put these 3 products in it in the dashboard: <the name of every one>."

Create a group only for store products that need a different rate: items from other apps, such as bookings, stay in the group their app brings.

**Save** a new group:

`POST https://www.wixapis.com/billing/v1/tax-groups`

```json
{ "taxGroup": { "name": "Books" } }
```

Read `taxGroup.id` from the response. The rates question then starts with "Done, Books is now a tax group." A new group has no rate and no products; the products move at the end of step 5. Default groups cannot be renamed or deleted.

## Step 5: Tax rates

For every region that is manual now, and as a backup for an automatic region when the merchant wants one.

**Explain:** each manual region needs a rate for each tax group. **A group with no rate is charged no tax, and nobody is warned at checkout.** Shipping is a group of its own, so it needs its own rate. Propose no rate for a default group the site may not use, such as Form payments or Additional fees; name it in the finish as a group without a rate.

**First check that you can search the web.** Web search may not be among the tools you start with: before you write to the merchant, check the skills you can activate and the tools you can load for one that does web research, and activate it. A tool that searches the Wix documentation or Help Center, or that only opens an address you give it, is not a web search: do not use it for rates. With no web search, suggest no rate, not even a well-known one, and end the message like this, also when the merchant only wants advice: "Products and shipping each need a rate, shown as HST at checkout. I can't look up the official rate from here. Which rate does your tax authority give for Ontario, for products and for shipping?"

**Research, then suggest.** Look the rates up yourself. During a setup, never ask the merchant which rates to use, or offer a choice between looking them up and entering them: most do not know them. Only a change to a saved rate offers that choice, as in **Do it, do not explain how** above. Run one search right away for the rates of every group the site uses in the region, custom groups and services such as bookings included, for example "official Ontario sales tax rates for general goods, printed books and shipping, include the source URLs". Always end the search text with "include the source URLs": without it, the result often has no link. When the search asks the merchant to approve its cost by itself, call it without asking first, and say in that message which rates it looks up. If your search uses credits and does not ask, make the approval this step's question. Do not guess the address of a page instead of searching: a page reader often returns a summary without the rates. When the result does not state the rate for a group, search again for that group; if it is still missing, say so and ask the merchant for that rate. When the rate depends on something you do not know, such as the exact product type or the city, say what it depends on and ask. A US state's rate often leaves out county and city tax, which a region cannot hold separately by place: say so with the source, suggest Avalara for that state, and let the merchant pick one rate for the whole state. Each choice says what it gets wrong and covers products and shipping, with the rates from your search, for example "4% on products and shipping: the state part only, too low where there is local tax"; "8.875% on products and shipping: the New York City total, too high elsewhere"; another rate. When the merchant gives a rate, use their rate; if your research differs, say so once.

**Show** the whole proposal and let the merchant accept it in one answer. Choices: use these rates; change a rate. Put the rates in the first choice too, for example "Books 5%, everything else 13%". A question tool cannot show a table, so its description holds the rest: what a buyer pays, the source with its link and the date you checked, and the sentence about research. Give only a link that the search returned or a page you opened; with none, name the source and say that you have no link. Without a question tool, show the table below with the sentence under it. The name is what buyers see at checkout; suggest the local one, such as VAT, GST or HST. With no name, buyers see a default for the site's country and language, such as "Sales Tax".

| Region | Tax group | Now | New rate | Name at checkout | Source |
| --- | --- | --- | --- | --- | --- |
| Ontario, Canada | Products | no rate | 13% | HST | link, date |

For a group the merchant says is not taxed, save `"0"`, so that the setup shows a decision and not a gap. Leave an existing `"0"` as it is unless the merchant asks to change it.

**Save.** `taxRate` is a fraction in a string, with up to 6 decimals: 13% is `"0.13"`, 8.875% is `"0.08875"`.

`POST https://www.wixapis.com/billing/v1/bulk/manual-tax-mappings/create`

```json
{ "manualTaxMappings": [ { "taxRegionId": "<taxRegions[].id>", "taxGroupId": "<taxGroups[].id>", "taxRate": "0.13", "taxName": "HST" } ], "returnEntity": true }
```

Send up to 100 rates in one call. The call returns 200 even when some rates fail, so read `results[].itemMetadata.success` for each one. The results are not in the order you sent: match each one by the region, group and name in its `item`.

If the call times out or returns an error, do not send it again: some rates may be saved, and a second copy would be added on top. Read the region's rates first, and create only the ones that are missing.

**Change a rate that exists** by updating it, and confirm it with one plain sentence and no card; a second rate for the same group would be added on top of it. When the group has several rates in that region, list every line with its name and the total, and confirm which line changes and what the new total is:

`PATCH https://www.wixapis.com/billing/v1/manual-tax-mappings/<manualTaxMappings[].id>`

```json
{ "manualTaxMapping": { "id": "<manualTaxMappings[].id>", "revision": "<manualTaxMappings[].revision>", "taxRate": "0.15" } }
```

**Move products into a custom group,** if step 4 created one or the site already has one. A merchant who stopped earlier can have a group that its products never moved to, and those products are still charged the default products rate.
1. Read all the products, page by page, with call 9, so that none is missed.
2. For each custom group, find the products whose `taxGroupId` is the group's id, and name any others that seem to belong there. On `V1_CATALOG`, ask the merchant which products are in the group.
3. When every manual region has a rate for the group, move them. When the merchant already picked the group for these products in step 4 ("Add a Books group for these 3 products"), move them right after the rates are saved, without asking again. Otherwise confirm the list of products and what changes for buyers first.

On `V3_CATALOG`, take each product's `id` and `revision` from the query and send up to 100 products in one call:

`POST https://www.wixapis.com/stores/v3/bulk/products/update`

```json
{ "products": [ { "product": { "id": "<product.id>", "revision": "<product.revision>", "taxGroupId": "<taxGroup.id>" } } ] }
```

Read `results[].itemMetadata.success` for each product, and name any product that did not move. Confirm the rates and the move together in one sentence: "Done, your Ontario rates are saved and the 2 books are now in Books."

On `V1_CATALOG`, no API sets a product's tax group: say that the merchant sets it in the dashboard. Products with no group of their own use the default products group.

## Step 6: Tax names and several rates

Offer this step when a rate has no name or the wrong one, or when the region charges more than one tax. Otherwise skip it.

**Tax name.** To change the name buyers see at checkout, suggest the local one and save it with the `PATCH` from step 5, sending `taxName` in place of `taxRate`.

**Several rates for one group.** A group can have more than one rate in a region, such as GST 5% and PST 7% in British Columbia. Each shows as its own line, and the buyer pays the sum. Each rate is a separate record with its own `taxName`; two rates for the same group and region with the same name are rejected.

To split a group that already has one rate:
1. Show the lines and the total before and after, for example "one 12% line becomes GST 5% and PST 7%; the total stays 12%". Ask the merchant to confirm.
2. `PATCH` the existing rate into the first part, sending both `taxName` and `taxRate`.
3. Read the group's rates back. Continue only when the original record now has the first part's name and rate, and the group has no other rate. If not, stop and create nothing: the old rate and the new part would be added together, and buyers would pay too much. Say what the group charges now.
4. Create the other parts with the bulk call from step 5.
5. Read the group's rates back again. They must be exactly the confirmed parts and add up to the confirmed total. If only a part is missing, create it. If there is a rate you did not expect or the total is too high, create nothing more: show the merchant what is there and agree on the fix.

## Step 7: Which address tax is based on

**Explain** only the kinds of items this site sells; a printed book or a mug is a product that is shipped. Wix picks the address for each item, and the region that matches it sets the tax:

| Item | Address used |
| --- | --- |
| Products that are shipped | The buyer's shipping address |
| Products the buyer picks up | The pickup location |
| Digital products and gift cards | The buyer's billing address |
| Delivery fee | The buyer's shipping address, or the pickup location for pickup |
| Services, such as bookings, and other items | The business address, or the address of the business location the order is for |

This step has no question: put it in the finish as one or two sentences about the regions you just set up, for example "An order shipped to an Ontario address is charged your Ontario rates, and an order shipped anywhere else is charged no tax." With services, add: "A class is charged the rate for your business address."

If the site sells services and no region covers the business address or a location that sells them, say that those services are charged no tax, and offer to go back to step 2. The merchant cannot change this logic.

## Finish

Read the setup again and close with one short message in plain sentences, in this order:
1. What you just saved, if anything.
2. Whether prices include tax, and what each region charges, with the names at checkout, for example "Tax is added at checkout. In Ontario, books are charged 5% HST and everything else 13% HST."
3. Both halves of the address sentence from [step 7](#step-7-which-address-tax-is-based-on): what an order shipped to a region is charged, and that an order shipped anywhere else is charged no tax. Leave out items the site does not sell.
4. What is missing. Compare the groups from calls 2 and 3 with the saved rates, and name every group without one, also when you proposed none: "Additional fees has no rate, so it is charged no tax if you use it." Name too the regions without rates, products that still have to move to a custom group, and automatic regions where the merchant has not confirmed that Avalara is connected.
5. The closing sentence from **Tax advice** above, a suggestion to place a test order to an address in one of the regions, and a link to the Tax page to see it all: `https://manage.wix.com/dashboard/<siteId>/ecom-platform/tax`.

## Explain the tax on an order

Read only: this changes no tax setting and no order.

1. Get the order with `POST https://www.wixapis.com/ecom/v1/orders/search` and `{ "search": { "filter": { "number": 10003 } } }`. With the buyer's full name instead of a number, use the filter `{ "billingInfo.contactDetails.fullName": "Jane Chen" }`. If several orders match, ask which one. With neither, ask for the order number.
2. For each item read `lineItems[].taxInfo`: `taxableAmount`, `taxRate` (a fraction), `taxAmount`, `taxIncludedInPrice` and `taxBreakdown[]` (`jurisdiction`, `rate`, `taxAmount`). For delivery read `shippingInfo.cost.taxInfo`, and for the total `priceSummary.tax`.
3. Say what was charged on each item, at which rate, and whether the price already included it. Then say why, from the order's address and [step 7](#step-7-which-address-tax-is-based-on). An item or a delivery fee with no tax usually had no region for its address, no rate for its group, or a saved rate of 0, unless `taxInfo.taxExempt` is true for the order. Check which one it is with calls 2 to 5 in [Read the current setup](#read-the-current-setup), and name it. A saved 0 is a choice someone made, not a gap.

The order keeps the tax from when it was placed. When today's setup has other rates, say that it changed since or that you cannot tell why, and do not guess.

## Links

`https://manage.wix.com/dashboard/<siteId>/` followed by:

| Page | Path |
| --- | --- |
| Tax | `ecom-platform/tax` |
| Tax exemptions | `ecom-platform/tax-exemptions` |
| Tax Summary report (in Analytics, All Reports) | `analytics/report/tax-summary` |

## Reference

- [Tax Calculation: how the taxable address is chosen](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-calculation/introduction)
- [Get Tax Settings](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/settings/tax-settings/get-tax-settings)
- [Upsert Tax Settings](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/settings/tax-settings/upsert-tax-settings)
- [List Tax Calculators](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-calculation/list-tax-calculators)
- [Create Tax Group](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-groups/create-tax-group)
- [Query Tax Groups](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-groups/query-tax-groups)
- [Create Tax Region](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-regions/create-tax-region)
- [Update Tax Region](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-regions/update-tax-region)
- [Query Tax Regions](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/tax-regions/query-tax-regions)
- [Bulk Create Manual Tax Mappings](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/manual-tax-mappings/bulk-create-manual-tax-mappings)
- [Update Manual Tax Mapping](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/extensions/tax/manual-tax-mappings/update-manual-tax-mapping)
- [Bulk Update Products (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-update-products)

## Last look before you send

Read your message once more. Fix it if any of these is true, also when nothing was saved and the merchant only wants advice:

- **It has a rate that nobody gave you.** Point to where each rate came from: the merchant's words, a saved rate, or a web search result that states it. If you cannot, take the rate out, and every total that uses it, and ask for it: "I can't look up the official rate from here. Which rate does your tax authority give for Ontario, for products and for shipping?"
- **It says what a buyer pays, with one total only.** Unless the merchant said whether their prices include tax, add the other one: "If your prices already include VAT, this setting has to change first, and the buyer pays £100."
- **It asks nothing, although something is missing.** "What's next: add rates for Products and Shipping" or "I can't look up the rate, so I won't guess" leaves the merchant to work it out. The last sentence is the question that moves them on. For the rates, that is your researched rates to accept or, with no web search, the question above.
