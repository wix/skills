# attach: the calls for a site that exists, through the Wix tools

`attach.mjs` sets a site that exists up for a new frontend, with the Wix CLI's login. This is the
same setup for a run with no CLI login (the plugin route): one `ExecuteWixAPI` function. It
returns the `appId` that `setup.mjs --site <siteId> --app <appId>` takes
(`guides/existing-site.md`).

## The site's app, as an OAuth client

Change only `siteId` and `origins` at the top.

```javascript
async function run() {
  const siteId = 'META_SITE_ID';
  // Only for a frontend that another host serves: its origins, such as 'https://shop.example.com'.
  const origins = [];

  const call = (method, url, body) => wix.request({ scope: 'site', siteId, method, url, body });
  const app = await call('POST', 'https://manage.wix.com/_api/companion-apps/v1/companion-apps/get-or-create', {});
  const appId = app.data.companionApp.id;
  const oauthUrl = `https://www.wixapis.com/oauth-app/v1/oauth-apps/${appId}`;
  const update = async (oAuthApp, paths) =>
    (await call('PATCH', oauthUrl, { oAuthApp: { id: appId, ...oAuthApp }, mask: { paths } })).data.oAuthApp;

  let current = null;
  try {
    current = (await call('GET', oauthUrl)).data.oAuthApp;
  } catch (e) {
    if (!String(e.message).includes('(404)')) throw e;
  }
  if (current) {
    const have = current.allowedRedirectDomains ?? [];
    const merged = [...new Set([...have, ...origins])];
    if (merged.length > have.length) current = await update({ allowedRedirectDomains: merged }, ['allowedRedirectDomains']);
    return { appId, client: 'ready', allowedRedirectDomains: current.allowedRedirectDomains ?? [] };
  }
  const urls = await call('GET', 'https://www.wixapis.com/urls-server/v2/published-site-urls');
  const own = (urls.data.urls ?? []).map((u) => new URL(u.url).origin);
  const allowedRedirectDomains = [...new Set([...own, 'http://localhost:4321', ...origins])];
  const made = await update({ allowedRedirectDomains, origin: 'agent' }, ['allowedRedirectDomains', 'origin']);
  return { appId, client: 'created', allowedRedirectDomains: made.allowedRedirectDomains };
}
```

The `appId` is the id of the site's project and also the frontend's client id (`WIX_CLIENT_ID`).
The first request alone does not make it a client. A site that was never a headless site (one
built in Wix's editor, for example) gets an app that is not an OAuth client: Wix refuses a visitor
token for it, and the released pages show no content. So the function reads the OAuth app:

- `client: 'ready'`: the app is an OAuth client already. Nothing changes, except that `origins`
  you gave are added to its allow-list.
- `client: 'created'`: there was none, and the function made it, with the site's own addresses,
  the local one and `origins` on its allow-list.

A flow that opens on Wix (checkout, a booking payment, a plan purchase, a member login) returns
only to an origin on that list. Run the function again with a new origin before the site is
served from it.

What `attach.mjs` does and this function leaves out: the site's Wix hosting and its environment.
On this route `UploadHeadlessWebsiteFiles` does both at the release.
