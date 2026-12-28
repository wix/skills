---
name: wix-headless-kit-cold-start
description: "Builds a new Wix site or puts the user's own site online, from a prompt, and keeps changing it afterwards. Fully agentic, start to finish. The pages are code in any web technology, and Wix runs the backend. Covers every step: connecting to Wix (with the Wix plugin or connector, the whole build goes through its tools; otherwise the Wix CLI, or no Wix login), creating the site, adding its content, writing the pages, and putting them live on Wix hosting or on another host. Use when the user wants a site on Wix or wants their site online, or asks for Wix Headless. Business features include a store, bookings, rentals, events and tickets, a restaurant, a blog, a CMS, forms, members, a portfolio, pricing plans, online courses, donations, an FAQ and many more."
---

# Wix Headless Kit: cold start

This page tells you how to build the site, step by step. Read this page in full. Read each skill
page that this page names in full. A fetch that makes a summary removes the calls. Do not use one.

**When the site is done.** A site with a business solution is done when three things are true:
its content is in Wix (step 4), its pages read that content through the modules (step 5), and a
visitor's read returns it (the check in step 5). An upload that succeeds does not make the site
done. Do not reply to the user before the check passes, except to ask for something that only the
user can give. A site made of the user's own files, with no solution, is done when its files are live.

## 1. Find and use the Wix Plugin and tools

The Wix plugin connects you to Wix. It has the Wix tools (the Wix MCP, signed in as the user) and
the skills that this page names. You do not install anything.

1. **Look at your tool list.** If it has `WixREADME`, `ExecuteWixAPI`, `UploadHeadlessWebsiteFiles`
   and the documentation search tools, you have the plugin. These tools are signed in as the user.
2. **If you have the plugin, use it.** Its tools are your way to Wix. Read its skills from the
   place where your client serves them: its skill tool, its skills list, or the plugin folder on
   the disk. List the skills, and read one skill per call. Do not trust a catalog shown at the
   start; it can leave skills out.
   Do not install anything. Do not sign in again.
3. **If you do not have the plugin, find it.** Search the plugin directory of your client for the
   Wix plugin. Use the plugin commands or tools of your client, if it has them. Tell the user the
   name that the directory shows and how to install the plugin there. Ask the user to install it
   and connect it. Then continue with this page.
4. **If your client does not take plugins, get the two parts separately.** Add the Wix MCP server
   (the Wix connector) in the settings of the client. This gives the tools and the login. Get the
   skills as "Where the skills are" says. Then the build is the same.
5. **If the machine has no plugin and no connector, but the Wix CLI runs on it and reaches Wix,**
   use "The Wix CLI route" at the end of this page.
6. **If you have none of these,** publish the pages with
   `https://www.wix.com/skills/wix-manage/references/sites/publish-without-a-wix-account.md`. It
   needs no Wix login, and it gives the user a link to keep the site. When a plugin, a connector
   or the CLI is available, continue the build on that site.

## 2. Choose how to make the pages

**Who serves the site.** Wix hosts the site, unless something else serves it: the platform you run
in, the user's own server, or another hosting service. When another host serves it, the build
below is the same, with the pages written by hand on the modules (step 5). Skip the two checks:
nothing is uploaded to Wix.

Steps 1 to 4 of the build are the same for every route. Step 5, the pages, has two routes: the
Astro build of `wix-headless-kit`, server-rendered pages from the shipped templates, and pages
written by hand on the modules. Decide the route now, before anything else, with two checks. The
checks are commands; their output decides, not what the environment says about its network.

**No shell.** An agent with no shell fails the build check: it skips both checks and writes the
pages by hand on the modules (step 5), uploaded as text ("Step 5: the upload").

**The build check: `wix-headless-kit` runs on this machine.** Run these in one shell call:

```bash
node -v
timeout 25 npm ping
ls {SKILL_ROOT}/install/setup.mjs 2>/dev/null || CI=1 npx -y skills@latest add wix/skills --skill wix-headless-kit --skill wix-docs --skill wix-manage --yes
```

The check passes when `node -v` prints 22.12 or higher (the requirement of Astro and of the hosting
adapter; this route does not run the Wix CLI), `npm ping` prints `PONG`, and `setup.mjs` is on the
disk: in the plugin folder, or installed into the project folder. The installer puts the skills in
`.agents/skills/`, and `{SKILL_ROOT}` is then `.agents/skills/wix-headless-kit`. `timeout` is a
Linux command; elsewhere run `npm ping` and give it 25 seconds. Without `npx`, get the kit as
"Where the skills are" says.

**The upload check: a build can reach the upload tool.** One of these must be true:

- Your client passes `attachments` as files. A client that shows `attachments` as a local path
  replaces it with a download URL when the call is made. The description of `attachments` in the
  upload tool names the clients that do this.
- Your shell reaches Amazon S3, where the presigned upload URLs of the upload tool are. Run
  `curl -sI -m 25 https://s3.amazonaws.com`. S3 answers with a status line and the header
  `x-amz-request-id`. Use a timeout of 25 seconds or more. A proxy can rewrite the status and
  drop the headers; when a status line
  comes back without `x-amz-request-id`, the first upload call settles it: `{ siteId, prepare: true, size }`
  returns a URL, and `curl -sI` of that URL answers with `x-amz-request-id`.

If both checks pass, make the pages with the Astro build of `wix-headless-kit` ("The Astro build"
below). If one fails, write the pages by hand on the modules (step 5 below).

**The user brought the pages.** When the user has the site's files (HTML, CSS and JavaScript, or a
static build), those files are the pages: skip both checks and do the build below with them. A site
that needs no solution takes steps 2, 5 and 6: create the site, upload the files as they are, and
close. A site that needs one takes every step, and "Pages that already hold the content" says how
its pages change. The upload calls are in
`https://www.wix.com/skills/wix-manage/references/sites/upload-static-site.md`.

## 3. The build, through the Wix tools

Every call runs as the site owner through `ExecuteWixAPI`. This tool carries the login of the user.
Files go to the Wix hosting of the site through `UploadHeadlessWebsiteFiles`.

The reference for each step is the code of `wix-headless-kit`. Read it online with `ReadFullDocsArticle` from
`https://www.wix.com/skills/{skill}/{path}`. In this page:

- `{SKILL_ROOT}` is `wix-headless-kit`
- `{TEMPLATES}` is `headless-templates`
- `{MANAGE}` is `wix-manage`
- `{DOCS}` is `wix-docs`

A folder URL lists the files in the folder. For example,
`https://www.wix.com/skills/headless-templates/blog/rest/` names the five files there. Read the
folder listing first. Then read the files by the names that the listing gives. Do not use a file
name that you supply yourself. The online copy is the current release. A copy that your client
serves, or that is on the disk, is the release it came with ("Where the skills are"). Read the
file. Then make the same calls that the file makes.

### How to read a reference file

One file per script. A script that calls the docs tool calls it once and returns its `text`,
nothing else: a script that returns several files returns more than one result carries, and a
file loses lines. Every reference file fits in one result on its own. If a file arrives cut short,
or with a gap, read it again in parts until you have every line. An `ExecuteWixAPI` script can `fetch()` any
`https://www.wix.com/skills/...` URL and return the lines you name, for example
`text.split("\n").slice(100, 220)`. Each part is one call of the size you choose. Return one file
per result.

The manifest of a skill, `https://www.wix.com/skills/<skill>.manifest.json`, gives the size of each
file. The `_content` URL of a folder returns all its files in one result. Use `_content` for a
folder under 30K bytes. For a bigger folder, read the files one by one.

### The steps

A complete site has the whole solution: the apps installed (step 3), the content created (step 4),
pages that read that content through the modules (step 5), and a visitor's read that returns the
content (the check in step 5). A site with the app installed and its content written into the pages
is not complete. The owner cannot change that content in the dashboard, and the pages do not show
what the owner adds there.

The upload comes after the content: step 4 is before step 5. Do not give the user a link before
the check in step 5 passes. In every message that gives the user a link, say which pages read from
the site and which pages are static.

Do the six steps in this order. For each step: what you do, the call, and the reference.

**Step 1: choose the solutions.**
- Find the business in the brief. Choose the solutions it needs from "Step 1: the solutions"
  below. `{solution}` is the template folder, the first word of each line there.
- If the brief needs no solution (a landing page, a game), do steps 2, 5 and 6 only.
- Reference: `{TEMPLATES}/{solution}/static.md`; `{SKILL_ROOT}/guides/capabilities.md` when two
  solutions fit, or the brief names a Wix product that the list does not.
- Read `{TEMPLATES}/{solution}/api-run.md` now. It has the call for steps 3 and 4 written out,
  the names that the pages import, and the visitor read for the check.

**Step 2: create the site.**
- Create the site, with its solutions installed.
- Call: the provision call, with the body in "Step 2: the provision call" below. Change only the
  name and the solutions. It returns `metaSiteId` and the OAuth client `appId`.

**Step 3: install the other apps.**
- Install each other app that the solutions need. On a site that already exists, install each app
  it needs.
- Call: `POST /apps-installer-service/v1/app-instance/install` with
  `{ tenant: { tenantType: "SITE", id: siteId }, appInstance: { appDefId, enabled: true } }` and
  `scope: "site"`. You can repeat this call safely. The function in `api-run.md` makes this call
  for a solution that the provision call does not install.
- Reference: the `install…App` function at the top of
  `{TEMPLATES}/{solution}/seed/seed-{solution}.mjs`.
  `{MANAGE}/references/app-installation/install-wix-apps.md` shows the same call for any app.

**Step 4: set the region, then create the content.**
- Set the region settings that the brief gives. Then create the content: the content in the brief,
  or placeholder content that you write if the brief gives none.
- Copy the function in `api-run.md` and change only the plan at the top.
- Give a picture to every item that the pages show with one. The plan takes it as a URL, or as
  the id of a file in the Media Manager of the site; `api-run.md` names the fields.
- Calls, first the region settings: the Update Business Region call from the recipe (currency, time
  zone), and the region `PATCH` for a place. Then the calls of the seed script, in its order, with
  its bodies, through `ExecuteWixAPI` with `scope: "site"` and `siteId`. Create. Do not delete.
  Report what the site already had.
- Reference: `seed-{solution}.mjs` and the modules it imports from its folder;
  `{TEMPLATES}/{solution}/seed/SEED.md` (the plan and its fields);
  `{MANAGE}/references/site-properties/change-payment-currency-site-properties.md` (currency, time
  zone, region).

**Step 5: write the pages, upload them, install the modules.**
- Write the pages on the modules of the solutions. Upload the pages. Then install the modules next
  to them. On another host, the pages and the modules go into its project.
- Calls: the pages import the published browser modules of the solutions (`client.ts`, `rest/*.ts`
  and the cores, already built). The pages use what the module functions return.
  `UploadHeadlessWebsiteFiles` with the pages, then one `ExecuteWixAPI` call that copies the
  modules into the site ("Step 5: the modules" below). On another host: no upload, and its origins
  go on the OAuth app of the site ("Step 5: another host" below). The design of the pages is the
  design job of the solution.
- Reference, the functions and their arguments: the `{TEMPLATES}/{solution}/rest/` folder, its
  listing first, then its files. The modules export the same functions. If a file imports a
  function and exports it again, the function is written in the file it imports from.
- Reference, what the functions return: `{TEMPLATES}/{solution}/app/wix/{solution}/types.ts`.
- Reference, the design: `{TEMPLATES}/shared/DESIGN.md` and `{TEMPLATES}/shared/CONTENT.md`, the
  design floor and the copy floor of every site, and `{TEMPLATES}/{solution}/static.md`, the whole
  playbook for pages on the modules in one file. Read the three. For a call that these files do
  not cover: `{DOCS}`.
- Read one file per call, and read it whole. A call that prints several files, or a long file
  with other output, is cut in the middle and the end of the file is lost.

**Step 6: close.**
- Start with the status of the build, one line each: the number of items that you created in Wix
  for each solution; the pages that read them; the visitor check, as passed, failed or not run. If
  a number is 0, or the check did not pass, the site is not done. Go back to that step. Do not
  send the message. A site with no solution has no counts and no check: give the links.
- Give the live URL and the dashboard URL, each on its own line. On another host, the live URL
  is the address that host serves; give the origins on the allow-list of the OAuth app with it.
- Say what you wrote as placeholder content.
- Say which pages read from the site through the modules and which pages are static. If a step did
  not complete, name the step.
- Give the result of the check.
- Give the steps for the owner, with their links.
- Give the site id and the `appId` for a later run.

### Step 1: the solutions

One line per solution: what it is for, and where a brief that looks like it goes instead.

- `storefront`: an online store on Wix Stores. Products with options and variants, categories,
  stock, pre-order, subscriptions, cart, checkout.
- `ecom`: a few things for sale, one price each, with no options or variants. The items are a
  CMS collection that the owner edits as a table; cart and checkout, without Wix Stores. In the
  Astro build, also a price that the site computes (a quote, a made-to-order item). Options,
  variants or categories: `storefront`.
- `bookings`: appointments and classes. Services, time slots, staff, booking, payment.
- `rentals`: rooms, vehicles or gear rented by the hour or the day, for a length that the
  customer picks.
- `events`: an events list, event pages, free RSVP, ticket sales.
- `restaurants`: a menu with photos, online orders, table reservations.
- `blog`: a post feed, categories and tags, post pages.
- `cms`: content in collections (a directory, recipes, listings), with a list page and a page
  per item. Nothing is sold. Items that are sold: `ecom`.
- `forms`: a form that a visitor fills in: contact, signup, application, survey.
- `members`: accounts with login and sign-up, pages for members only, an account page.
- `portfolio`: collections of projects, a page per project with a media gallery.
- `pricing-plans`: membership and subscription plans: a pricing page, plan pages, purchase.
- `online-programs`: online courses, challenges and coaching programs, with lessons step by
  step and progress.
- `donations`: campaign pages, progress to a goal, one-time and recurring giving.
- `faq`: questions in categories, search, answers that open.

A brief can need several solutions; choose each one. `{SKILL_ROOT}/SKILL.md`, section
"Verticals", has the same list with the playbook of each solution.

### Step 2: the provision call

Send this body. Change only the name, the solutions and `agent`.

`seedOptions` is a list inside `newMetasite`. It has one entry per solution. Set `businessSolution`
to one of `STORES`, `BLOG`, `BOOKINGS`, `EVENTS`, `PORTFOLIO`, `PRICING_PLANS`. If the site needs
none of these, leave `seedOptions` out. A solution with no value in this list has no entry here:
its apps are installed in step 3. `ecom` is one of these; `STORES` is the value of `storefront`
only.

`agent` names what is building the site, three parts joined by `/`: the client product as its vendor
writes it, lowercase; the surface, one of `chat`, `work`, `web`, `cli`, `desktop`, `ide`, `app`; the
model as the client's selector shows it. `chatgpt/work/gpt-6.1`, `claude-code/cli/opus-5.5`. A part
you cannot tell is `unknown`.

**Caution:** the call accepts any other shape, installs nothing, and gives no error.

```javascript
async function run() {
  return wix.request({ scope: 'account', method: 'POST',
    url: 'https://www.wixapis.com/headless-business-setup/v1/headless-business/provision',
    body: {
      origin: 'agent',
      agent: 'chatgpt/work/gpt-6.1',
      newMetasite: {
        namingStrategy: { metaSiteName: 'The Light Journal' },
        seedOptions: [{ businessSolution: 'BLOG', clearTemplateContent: true, seedDemoContent: false }]
      },
      synchronousSteps: ['SET_METASITE_NAME', 'CONFIGURE_HEADLESS_APP']
    }
  });
}
// result.data: { metaSiteId, appId }
```

The new site has a hosting address, and `GetSiteContext` shows it as "Published". It serves nothing
until the upload in step 5: the address answers 404. Do not give the user a URL before step 6.
When another host serves the site, this address stays empty. Do not give it to the user.

### A site that already exists

The provision call is the only call that creates a headless site. Do not use it on a site that
exists. First read the site. Its dynamic context names its apps: use `GetSiteContext`, or
`POST /_api/dynamic-context/v1/dynamic-context/markdown` with `{ siteId }`. A site with no files also
shows a URL and "Published"; the URL answers 404 until the first upload. Then follow
`{SKILL_ROOT}/guides/existing-site.md`. Seed a site that exists only if the user asks for it.

### Pages that already hold the content

The pages can exist before the solution: pages that you uploaded earlier, or pages that the user
gave. If they show content that a solution owns (posts, products, services, events, dishes, plans,
projects), a request for the solution is a request to move that content into Wix. In step 4,
create it on the site from the text and the pictures of the pages. In step 5, rewrite those pages
to read it through the modules, and remove the copy from the HTML. Text that no solution owns (a
hero, an about section) stays in the pages.

### Step 4: the content

Set the region settings first:

- the currency, if the brief gives a price with its unit;
- the time zone and the region, if the brief names a place.

A new site starts with default settings. These are not the settings of the business. If you change
a setting after you create the content, the change takes minutes to reach the content.

A new install finishes its provisioning in the background. Each seed script waits for what its
app needs. Run its calls in its order, with its waits.

`wix.request` returns `{ status, data }`. The response body is `data`. A write that succeeds does
not tell you the shape of a visitor's read. A create body and a query response are different
objects. The shape of the read is in the `*-core.ts` file of the solution.

### Step 5: the pages

The pages read their content from the site. Do not write the content into the pages. The pages call
the modules of the solution and show what the modules return. Each field that a page shows (a name,
an amount, a date, a count, a body of text) is a field of a shape in the `types.ts` of the
solution. Do not show a field of a raw Wix response. Do not make a Wix call from a page. The
modules are the code of `wix-headless-kit`. Do not port the cores.

Do not repeat a value from the modules in the text around it (a price, a currency, a list of
options). Show the field, or keep the text general. Then a change by the owner reaches every line.
A field can be empty (an image, a description, a price on request). Design an empty state for it in
each place where it appears.

A page that shows one item also takes its controls from the modules, not only its values. This is
true for every type of item: a product, a service, a rental, an event, a plan, a campaign, a menu
dish, a form, a post, a project, a collection item. Some controls depend on a setting of the item:
a choice of amounts, a frequency, a goal, a date, a ticket type, a price, a custom field. Show such
a control only if the modules return its setting. Decide this when the page loads, not when you
write the page. Do not build the controls from the content that you made in step 4. The owner
changes the settings in the dashboard, and the page follows on the next load.

Import only the names in a module's declarations. `api-run.md` of the solution lists the ones that
the pages use. A name that a module does not export stops the whole page.

### Step 5: the design

The modules carry the data. The pages are the design job. Two files hold its floor, and you read
both before you write a page, on every route:

- `{TEMPLATES}/shared/DESIGN.md`: the tokens of the look (color, contrast, type, corner shape) and
  the rules of every surface.
- `{TEMPLATES}/shared/CONTENT.md`: the copy on the pages, and where pictures come from.

They are the same two files for pages written by hand, for the Astro build and for a site on
another host. The playbook of the solution adds what is specific to it: `static.md` for pages
written by hand, `INSTRUCTIONS.md` for the Astro build. What the user gave (a design, a brand, the
copy) wins over both files, except the rules that each file says always hold.

Set the picture of an item in the plan in step 4. Wix stores it with the item, and the pages
read it from the modules. Do not write it into the HTML of a page. Put every other picture on a
page (a hero, a banner) in the Wix Media of the site with `UploadImageToWixSite`. Do not link to a
picture on another website. If the user gave no pictures, generate them or choose them yourself,
and tell the user that they are placeholders. `UploadImageToWixSite` returns the id of the file
for the plan.

### Step 5: the tags for search engines

Search engines read the HTML of a page. Give every page a `<title>` and a
`<meta name="description">` of its own, one `<h1>`, `alt` text on each picture and the Open Graph
tags. A page that shows one item sets its tags from the item when it loads. Do not upload a
`robots.txt` or a `sitemap.xml`. Wix serves its own; on another host, they are the host's. On Wix
static hosting, `_wix/pages.json` lists the pages of the site for that sitemap; `static.md` of each
solution gives its entries ("The page manifest"). On the Astro build, the pages at a fixed address
and the item pages with a Wix SEO item type take their title, description and social tags from Wix.
The full list is in `{SKILL_ROOT}/guides/seo.md`.

### Step 5: the modules

The pages import the modules from the `js/wix/` folder of the site. Use an absolute path. Then a
page in a subfolder imports the same files:

```html
<script type="module">
  import { … } from "/js/wix/<rest file>.js";   // e.g. /js/wix/posts.js
</script>
```

Wix static hosting serves files. It does not serve a folder, and it does not serve the
`index.html` of a folder at the path of the folder. Make every page a file in the root, for
example `shop.html` and `product.html`, and link to the file: `/shop.html`, not `/shop/` and not
`/shop`. A link to a folder gives the visitor a 404 page.

Each module file has the name of the `rest/` file or store it was built from. It exports the same
functions. It starts with its declarations: what it exports, the arguments, and what each function
returns. The files of every solution on the site share the one folder. This is the layout that
`INSTRUCTIONS.md` of the solution describes for a static site.

**On Wix hosting,** upload the pages first, with `UploadHeadlessWebsiteFiles`. Then make one
`ExecuteWixAPI` call with the `siteId` of the site. This call copies the modules of the solutions
and the shared client into the site, as the templates build them. It writes the `appId` of the
site as the client id:

```javascript
async function run() {
  return wix.headless.modules.install({
    siteId,
    clientId: '<appId from step 2>',
    solutions: ['blog']                                // the template folders, as in step 1
  });
}
// { entrypoints: ['/js/wix/client.js', '/js/wix/posts.js', …], files: { added, replaced, unchanged }, … }
// The modules carry data and state and render nothing. Every control on a page is yours to write on the
// stores; static.md of the solution shows how to drive them.
```

The call keeps the pages. It returns the entry points and the file counts. The modules do not pass
through your reply. If `wix.headless.modules` is missing, use this script. It does the same steps:

```javascript
async function run() {
  const solutions = ['blog'];                          // the template folders, as in step 1
  const appId = '<appId from step 2>';
  const files = [];
  for (const name of ['shared', ...solutions]) {
    const res = await fetch('https://www.wix.com/skills/wix-headless-templates/static/' + name + '.json');
    if (!res.ok) throw new Error('no modules for ' + name);
    for (const [path, content] of Object.entries((await res.json()).files)) files.push({ path, content });
  }
  files.push({ path: 'js/wix/config.js', content: `export const WIX_CLIENT_ID = "${appId}";\n` });
  const result = await wix.headless.files.patch({ siteId, files });
  return { copied: files.length, result };
}
```

**On another host,** the modules go into its project, with your own tools. Fetch
`https://www.wix.com/skills/wix-headless-templates/static/shared.json` and the `.json` of each
solution from the same folder. Each has `files`, a map from a path to its content. Write each file
at its path, so that the host serves it under `/js/wix/`. Write `js/wix/config.js` with the `appId`
of the site, as the script above does. The paths of the pages follow the rules of the host: the
file rule above is for Wix static hosting.

### Step 5: the check

The site is done when a visitor's response shows the fields that the pages show. A successful
upload is not enough. Write one `ExecuteWixAPI` script that reads as a visitor:

1. Mint the token in the way that `client.ts` does.
2. Send the calls that the page functions make, with `fetch()` and that token. Take the bodies from
   the `.ts` file that holds each function.

`api-run.md` of the solution has this script written out.

**Caution:** `wix.request` always sends the owner token. It does not matter which token you give
it. A check through `wix.request` reads what the owner sees, not what a visitor sees.

The check passes when the read returns the content that step 4 created, by name. An empty 200
response right after the seed can come from the new-install window, or from the query. Read again.
Then compare your query with the file of `wix-headless-kit`. Read the site files back with
`wix.headless.files.list`; on another host, look in its project. The modules must be next to the
pages. No page holds, in its HTML, a copy of the content that step 4 created.

### Step 5: the upload

`UploadHeadlessWebsiteFiles` takes the `siteId` and the files. It creates no site. It returns the
live URL, the dashboard and the list of files on the site. The full recipe is
`{MANAGE}/references/sites/upload-static-site.md`. In short:

- **The first upload** sends the whole site, with an `index.html` in the root.
- **A later upload** sends only the files that changed, each one complete. The tool keeps the other
  files. `deletePaths` removes files. `replaceAll: true` keeps only the files you send.
- **As files:** if your client passes `attachments` as files, send the pages as one zip
  attachment. The limit is 10 MB per call.
- **As text:** otherwise send the pages in the `files` text format, one or two files per call,
  because a call that you write has a size limit.
- **The limit:** 20 MiB for all the files of a site. Large images and video go to Wix Media; the
  recipe shows how.
- **An Astro build is released, not uploaded as pages.** The same tool takes the zip of the
  project, as an attachment or in two calls from a shell: "The Astro build" below, and "Release a
  Wix Astro build" in the recipe. Do not upload pages over a site that was released as a build.
- **To change the site later,** follow "Change it later" in the recipe. It lists, reads and
  patches the files on the same site and URL.
- **With no Wix login,** the same pages go live through
  `{MANAGE}/references/sites/publish-without-a-wix-account.md`. It gives the user a link to keep
  the site.

### Step 5: another host

When another host serves the site, the pages and the modules are in its project ("Step 5: the
modules"), and that host puts them live. Nothing is uploaded to Wix.

Wix needs the origins of the site on the allow-list of its OAuth app. A flow that opens on Wix
(checkout, a booking payment, a plan purchase) returns to the page that started it, and only to an
origin on the list. Add each origin that serves the site, with its scheme, for example
`https://shop.example.com`: the local one while you test, and the public one. The call is
"Update an OAuth App" in `{MANAGE}/references/sites/manage-oauth-apps.md`, field
`allowedRedirectDomains`, on the app whose id is the `appId`. Send the origins that are there
with the new ones. A new public origin goes on the list before a flow can return to it; say so in
step 6.

## The Astro build

Use this route when the build check and the upload check pass. Steps 1 to 4 are the same calls.
Step 5 is different: you do not write the pages by hand, and its references, `static.md` and the
module install, belong to the hand-written route. `DESIGN.md` and `CONTENT.md` belong to both
routes ("Step 5: the design"). The Astro project of `wix-headless-kit` is
composed from the shipped, verified templates, built, and released through
`UploadHeadlessWebsiteFiles` as a server-rendered site. Its source is stored in the Code Store
repository of the site. The shipped code is copied into the project, not written again from a
reference.

Do these steps:

1. `wix-headless-kit` is on the disk from the build check (`{SKILL_ROOT}`; "Where the skills are").
2. In an empty folder, run
   `node {SKILL_ROOT}/install/setup.mjs --vertical {solution} --business-name … --site {metaSiteId} --app {appId}`.
   It places the project in the folder it runs in and names that folder in its last event. It
   copies the solution's project, writes the env file from the two ids and installs the
   dependencies in the foreground; `npm-install.log` in the project holds the install's output and
   `.install-exit` its exit code. The install is done once: do not run `npm ci` or `npm install`
   after setup. When `.install-exit` is not `0`, read the log and run
   `node {SKILL_ROOT}/install/install.mjs` in the project.
3. Seed the site as in step 4.
4. Add the brand layer on the shipped hooks. Read `{TEMPLATES}/{solution}/INSTRUCTIONS.md`,
   `{TEMPLATES}/shared/DESIGN.md` and `{TEMPLATES}/shared/CONTENT.md`, and follow the three.
5. Run `npx astro build`.
6. Make a zip of `.wix/` and `dist/` from the project root (`zip -r`, or `zipfile` in Python).
7. Upload the zip with `UploadHeadlessWebsiteFiles`: one call with the zip as an attachment where
   the client passes attachments; through S3, the release is two calls:
   `{ siteId, prepare: true, size }`, then the `curl` commands it returns, then the second call it
   names.

`{SKILL_ROOT}/SKILL.md` owns this run (`publisher: plugin`). `install/context.mjs` prints
`publisher`, `npm` and `carrier.s3`.

To change a site that was released as a build, continue from its Code Store repository
(`{SKILL_ROOT}/guides/existing-site.md`). Do not upload hand-written pages over it.

## Where the skills are

There are four skills: `wix-headless-kit`, `wix-headless-templates`, `wix-docs`, `wix-manage`.
There are three ways to get them:

1. **On the disk, from the plugin.** A client with the Wix plugin has the skills in the plugin
   folder. The skill tool names that folder when it loads a skill. The `wix-headless-kit` scripts run from there.
   `{SKILL_ROOT}` is its `wix-headless-kit` folder. There is nothing to install. A chat client that
   shows the skill text without a folder can read the skills, but cannot run them.
2. **Installed on the disk.** Use this on a machine with no plugin folder where `wix-headless-kit` must run
   (the Astro build, the CLI route). Install the skills into the project folder; repeat `--skill`
   for each skill, and `CI=1` keeps the output plain:

   ```bash
   CI=1 npx -y skills@latest add wix/skills --skill wix-headless-kit --skill wix-docs --skill wix-manage --yes
   ```

   The skills then go under `.agents/skills/`, and `{SKILL_ROOT}` is `.agents/skills/wix-headless-kit`.
   They stay with the project, and the upload leaves them out. Without `npx`, clone the repository
   outside the project folder; a clone from an earlier run is updated:

   ```bash
   git -C "$HOME/wix-skills" pull -q --ff-only 2>/dev/null || git clone --depth 1 https://github.com/wix/skills "$HOME/wix-skills"
   ```

   `{SKILL_ROOT}` is then `$HOME/wix-skills/skills/wix-headless-kit`.
3. **Read online.** Use `https://www.wix.com/skills/<skill>/<path>` (`headless-templates` for
   `wix-headless-templates`), through `ReadFullDocsArticle` of the Wix MCP, or the fetch tool of
   your client. A folder URL lists its files. Read the listing, then the files by the names it
   gives. The `_content` URL of a folder returns its files in one response, for a folder under 30K
   bytes ("How to read a reference file"). The same files are in `https://github.com/wix/skills`
   under `skills/<skill>/`. This is the current release. `node {SKILL_ROOT}/install/check.mjs` tells
   you if a disk copy is behind it.

The templates are not in the plugin folder. A clone of the repository has them beside the kit, and
the scripts use that copy. Otherwise each `wix-headless-kit` script downloads them on first use, as
a sparse clone of their folder. `node {SKILL_ROOT}/install/templates.mjs` downloads them alone.

## The Wix CLI route

Use this route on a machine with no Wix plugin or connector, where the Wix CLI runs and reaches Wix.
The CLI carries the login. `wix create` makes the site. `wix release` publishes the Astro build of
`wix-headless-kit`.

**The folder.** Work from the folder that holds the project, or that will hold it. For a new build,
use an empty folder. If the current folder holds unrelated things, make a new folder named for the
business. For a project on the disk, use its root folder. Put the files from the brief into that
folder first: extract a zip there, or download a URL and extract it there. Then everything the
brief gives, a `wix.config.json` included, is at the root. Do not interpret what is in the folder.
The skill reads the folder and knows what it is.

**Node.** This route requires Node 24.22.1 or higher. Run `node -v`. If it fails, or prints a lower
version, install or upgrade Node first. Do not work around it. macOS: `brew install node`, or
`nvm install 24 && nvm use 24`. Linux: `nvm install 24 && nvm use 24`. Windows:
`winget install OpenJS.NodeJS.LTS`.

**The skills.** Install them as "Where the skills are" says. There is no plugin, so there is no
plugin folder.

**The login.** Run the bootstrap script of the skill. It is a normal foreground command. It exits on
its own. It checks the Wix CLI and runs `wix login` (a device-code flow). It prints
one JSON event per line. Run it, and pass its events on to the user:

```bash
node .agents/skills/wix-headless-kit/install/bootstrap.mjs
```

The events, and what to do for each:

- `cli_ok`: the Wix CLI is reachable. Continue.
- `awaiting_user` (with `verificationUri`, `userCode`, `message`): the script has exited. The next
  step is for the user. Send them `message` as it is. The login continues on its own. When the user
  says they have logged in, run the script again. It then reports `logged_in`.
- `logged_in` or `success`: the login is done. Continue.
- `cli_unreachable` or `login_failed` (with `detail`): show the user the `detail`. Do not make a
  parallel setup by hand. The device-code login completes on a machine with a browser. In a sandbox
  without a browser, it does not complete. Then use "The build, through the Wix tools" above, with
  the plugin connected.

**Hand off.** Open `.agents/skills/wix-headless-kit/SKILL.md` and follow it. It finds the stack and
the operation. It owns the whole build: scaffold, deploy the shipped code, seed, brand layer,
release. Do not scaffold, install apps, or seed by hand on this route. The skill does all of that.
For a request outside the shipped verticals, build from the Wix API reference through `wix-docs`, on
the same project. SKILL.md says how.
