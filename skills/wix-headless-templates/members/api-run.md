# Members: the calls of a build through the Wix tools

For steps 3 to 5 of the cold start (`wix-headless-cold-start/headless-kit.md`): the call that
installs the app, and what the pages import.

## Step 3: install the app

One `ExecuteWixAPI` function with `siteId` and `scope: 'site'`.

```javascript
async function run() {
  await wix.request({ scope: 'site', method: 'POST',
    url: 'https://www.wixapis.com/apps-installer-service/v1/app-instance/install',
    body: { tenant: { tenantType: 'SITE', id: siteId }, appInstance: { appDefId: '14cc59bc-f0b7-15b8-e1c7-89ce41d0e0c9', enabled: true } } });
  return { installed: true };
}
```

## Step 4: nothing to create

Members register on the site. Do not create a member.

## Step 5: what the pages import

- The session, as functions in `/js/wix/member-store.js`: `subscribeMember(fn)`,
  `getMemberState()`, and the actions `login(email, password)`,
  `register(email, password, { firstName, lastName })`, `verifyEmail(code)`, `logout(returnTo)`.
- The read: `fetchCurrentMember()` in `/js/wix/members.js`. It is null for a visitor.

A name that a module does not export stops the whole page. `static.md` shows how to use each one.

## Step 5: the check

A visitor has no member to read. Count this solution as `0 members, by design` in the status of
step 6, and say that the owner can test the sign-up on the live site.

## Read the site

For a site that exists (`wix-headless-kit/guides/existing-site.md`): what its members area holds, before
the design. It makes the requests of `seed/read-site.mjs` and returns the same summary, with the
requests it made in `calls`. One `ExecuteWixAPI` function. Change only `siteId` and `limit` at
the top.

```javascript
async function run() {
  const siteId = 'META_SITE_ID';
  const limit = 12;

  const calls = [];
  const call = async ({ method = 'POST', path, body, docs }) => {
    const entry = { method, path: path.split('?')[0], docs };
    calls.push(entry);
    try {
      const res = await wix.request({ scope: 'site', siteId, method, url: 'https://www.wixapis.com' + path, body });
      entry.status = res.status;
      return res.data;
    } catch (e) {
      entry.error = String(e.message).slice(0, 200);
      throw e;
    }
  };
  const tryCall = async (opts) => { try { return await call(opts); } catch (e) { return null; } };
  const installed = async (appId) => {
    const r = await tryCall({ method: 'GET', path: '/apps-installer-service/v1/app-instances' });
    return r ? (r.appInstances ?? []).some((a) => a.appDefId === appId || a.appId === appId) : null;
  };
  const api = { call, tryCall, installed };

  // From here to the end of `read`: seed/read-site.mjs, as it is written there.
  const MEMBERS_AREA_APP_ID = "14cc59bc-f0b7-15b8-e1c7-89ce41d0e0c9";
  const D = "https://dev.wix.com/docs/api-reference/crm/members-contacts/members/member-management/members";
  const read = async (api, { limit }) => {
    const r = await api.call({ method: "GET", path: "/members/v1/members?fieldsets=PUBLIC&paging.limit=1", docs: `${D}/list-members` });
    return { memberCount: r.metadata?.total ?? r.pagingMetadata?.total ?? null };
  };

  const out = { installed: await installed(MEMBERS_AREA_APP_ID) };
  if (out.installed === false) return { ...out, scope: 'the app is not installed on this site: nothing to read', calls };
  try {
    Object.assign(out, await read(api, { limit }));
  } catch (e) {
    out.error = String(e.message).slice(0, 300);
  }
  return { ...out, calls };
}
```

A list here is one page, and a count is the whole site. The pages read everything live, so this
is for the design: how much there is and what it is like.
