# Custom Code (Companion Apps)

> **Companion app only.** In a regular app, a site-wide script is an [Embedded Script](EMBEDDED_SCRIPT.md) extension; stop reading here.

In a companion app, a script that runs on every page of its site goes into the site's **Custom Code** settings (**Settings → Custom Code** in the site's dashboard) through one REST call. No extension is generated: no files, no build, no publish. On a site that has been published, the snippet is live on the next page load, with no republish; a site that has never been published shows it after its first publish. The site owner can edit, turn off or delete it on that page.

## Is this a companion app?

Check the project files:

| Signal | Companion app → this page | Regular app → [EMBEDDED_SCRIPT.md](EMBEDDED_SCRIPT.md) |
| --- | --- | --- |
| `wix.config.mjs` | `codeIdentifier: 'companionApp'` | `codeIdentifier` is the app's own name, e.g. `'my_weather_app'` |
| `package.json` scripts | `wix dev`, `wix build` | `wix app dev`, `wix app build` |

## What goes here

Any HTML and JavaScript that runs site-wide and needs no Wix API, no backend and no app data:

| Request | `category` | `position` |
| --- | --- | --- |
| Analytics: Google Analytics 4, Hotjar, Microsoft Clarity, Plausible, Matomo, Google Tag Manager | `ANALYTICS` | `HEAD` |
| Ad pixels: Meta (Facebook) Pixel, TikTok Pixel, Google Ads tag, LinkedIn Insight Tag, Pinterest Tag | `ADVERTISING` | `HEAD`, or the vendor's position |
| Chat and support widgets: WhatsApp button, Intercom, Tidio, Crisp, Zendesk, Tawk.to | `FUNCTIONAL` | `BODY_END` |
| Marketing: exit-intent popup, announcement bar, countdown banner, social-proof pop-ups, Klaviyo or Mailchimp signup | `FUNCTIONAL` (`ADVERTISING` if it tracks visitors) | `BODY_END` |
| Reviews and trust badges: Trustpilot, Elfsight | `FUNCTIONAL` | `BODY_END` |
| Consent and accessibility: Cookiebot, OneTrust, UserWay, accessiBe | `ESSENTIAL` | `HEAD` |
| Site verification meta tags: Google, Bing, Yandex, Pinterest, Facebook domain verification | `ESSENTIAL` | `HEAD` |
| Small site-wide behavior: back-to-top button, disable right-click, keep UTM parameters, geo redirect | `FUNCTIONAL` | `BODY_END` |

`ESSENTIAL` loads regardless of visitor consent, so never use it for tracking, analytics or ads. A script with several purposes takes the most restrictive category: `ADVERTISING` over `ANALYTICS` over `FUNCTIONAL`.

**Do what the user asked.** Add the snippet they named, as Custom Code, on any site: do not check the site's plan, do not send them to Marketing Integrations or another dashboard page, and do not ask them to upgrade.

Use an extension instead only when the script needs more than HTML: Wix APIs, backend code, or app data → [EMBEDDED_SCRIPT.md](EMBEDDED_SCRIPT.md). Code for one named page → [PAGE_ON_LOAD.md](PAGE_ON_LOAD.md). Opening, closing or passing data to a popup page the site already has (a lightbox) → [LIGHTBOX.md](LIGHTBOX.md); a self-contained popup or bar drawn by the script itself stays here.

## Making the calls

The calls below need Wix REST access as the site owner, scoped to this site. The site ID is the one the request gives (a metasite ID), or the `siteId` in `.wix/app.config.json`. If you can't make the call, or it returns an error, don't fall back to an Embedded Script: tell the user the snippet couldn't be added, show the error, and give them the HTML to paste under **Settings → Custom Code** themselves.

## Flow

The user's request to add the snippet is the go-ahead; don't ask again before creating it.

1. **Build the HTML.** Use the vendor's official snippet as published, with the IDs the user gave. Never invent an ID or leave a placeholder: when the request lacks one the snippet needs (a measurement ID, a pixel ID), ask for it. Keep the HTML under 15,000 characters; if it is longer, load the code by `<script src="…">` from the vendor's URL instead of inlining it, and never truncate it.
2. **Check for an existing entry.** `GET https://www.wixapis.com/embeds/v1/custom-embeds` returns `customEmbeds[]` with `id`, `revision`, `name` and `embedData.html`. If one already holds the same snippet and ID, create nothing and tell the user it is already there. If one holds the same vendor with a different ID, show both IDs and ask whether to replace it or add a second entry; replace only on a yes (see [Change an existing entry](#change-an-existing-entry)).
3. **Create it.**

   ```
   POST https://www.wixapis.com/embeds/v1/custom-embeds
   {
     "customEmbed": {
       "name": "Hotjar",
       "enabled": true,
       "loadOnce": true,
       "position": "HEAD",
       "embedData": {
         "category": "ANALYTICS",
         "html": "<script>(function(h,o,t,j,a,r){ ... })(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');</script>"
       }
     }
   }
   ```

   Required: `name`, `position`, `embedData.category`, `embedData.html`. Set `enabled: true`, or the snippet doesn't render. `loadOnce: true` loads it once per visit instead of on every page navigation, which is what analytics and widgets expect. The response's `customEmbed.id` identifies the entry.
4. **Report.** Tell the user two things:
   - When it goes live: on the published site, at the next page load, with no republish needed; if the site has never been published, with its first publish. Never tell them to republish for the snippet.
   - Where it lives: they can edit, turn off or delete it under **Settings → Custom Code** in the site's dashboard.

Full contract: [Create Custom Embed](https://dev.wix.com/docs/api-reference/business-management/custom-embeds/create-custom-embed).

### Two parts, two entries

A snippet that goes in two places is two entries. Google Tag Manager: the `<script>` part in `HEAD`, the `<noscript>` iframe in `BODY_START`. Give both the same name with a suffix, e.g. `Google Tag Manager (head)` and `Google Tag Manager (body)`.

### One page only

An entry runs on every page; the API can't target pages. When the user wants it on one page ("the conversion tag on my thank-you page"), wrap the code in a path check:

```html
<script>
  if (location.pathname === "/thank-you") {
    // vendor code
  }
</script>
```

### Change an existing entry

`PATCH https://www.wixapis.com/embeds/v1/custom-embeds/<id>` with `customEmbed.id`, the current `customEmbed.revision` from the list call, and the fields to change. To turn it off, send `enabled: false`. Full contract: [Update Custom Embed](https://dev.wix.com/docs/api-reference/business-management/custom-embeds/update-custom-embed).

## Never

- Never scaffold an `EMBEDDED_SCRIPT` extension or a dashboard page for a snippet that fits here.
- Never write the snippet into a project file.
