---
name: site-edit
description: Applies Wix Editor-compatible practices for layout, style, components and animations on an exported Wix site. Builds from the site's full component catalog and Site Style/Brand, installs the Wix app (store, bookings, events, blog, forms) a request needs, and keeps the files in a form the Wix Editor can import. Never publishes unless the user asks.
---

# Origami toolkit

Author native Origami files in an exported Wix site workspace, using that export's component contracts.
The scope is native components, theme, the shared header and footer, pages and menus, and binding them to data from the site's installed apps or its own code; a component the catalog lacks, or a custom component the user asks for, is built with the [custom component guide](../editor-react-component/README.md).
Keep every edit in a form `wix origami import-site` accepts; the local preview also renders files the import rejects.
`<site>` is the exported workspace folder.

When another skill provides the workspace and its own validation and save steps, use this guide to edit the site, then return to the calling skill for its full validation sequence, import and final reply. Follow its publishing policy even when the user asks to go live. If it directs the user to publish in the editor, give those instructions without checking or invoking a publish command.

## Operations

Choose the operation the user needs; the playbooks are optional sequences.

## Workspace

Read the exported files before editing them. The editable sources are under `<site>/packages/site-app/`:

- the theme, `src/global/themes/theme.css`, and the menus in `src/global/menus/`;
- `structure.jsx`, `layout.css`, `style.css` and `unmapped.json` of each page in `src/pages/<route>/` (Home is `src/pages/(home)/`), and its animations in `servicesConfigs/interactions.ts`;
- the same files of the header and footer, in their folders under `src/global/components/` (as the export wrote them);
- the same files of each popup in `src/popups/<name>/`, and the popup every page opens on load in `src/global/pagesContext/index.ts`.

| Task | Read |
| --- | --- |
| What components the site has, and their props, data and nesting | [Components](references/components.md) |
| Grids, Stacks, cells, sizes and backgrounds | [Layout](references/layout.md) |
| Brand palette, typography and shared styles | [Theme](references/theme.md) |
| CSS properties, selectors and theme application | [Style](references/style.md) |
| Breakpoints and mobile layout | [Responsive](references/responsive.md) |
| Navigation, anchors and Menu | [Links and Menu](references/links-and-menu.md) |
| Entrance, scroll, mouse and click animations | [Animations](references/animations.md) |
| Bind a prop to CMS, app or site-code data | [Bindings and context](references/bindings.md) |
| Render a list from data or a CMS collection | [Repeater](references/repeater.md) |
| Slides with arrows and dots | [Slideshow](references/slideshow.md) |
| Add data, logic or a component in site code | [Site code](#site-code) |
| Required lines, server rejections and known limits | [Supplement](references/supplement.md) |
| Add a page | [New page](references/new-page.md) |
| Add, open or auto-open a popup, on one page or on every page | [Popups](references/popups.md) |
| Inspect and import the full bundle | [Save and verify](playbooks/save-and-verify.md) |

### Read per task

Read the groups for the task in order. Each link opens a resource in this guide.

| Task | Reading groups |
| --- | --- |
| New site or whole-site redesign | [create-a-site.md](playbooks/create-a-site.md), [theme.md](references/theme.md), [components.md](references/components.md), [section.jsx](examples/section.jsx), [section.layout.css](examples/section.layout.css), [section.style.css](examples/section.style.css), [section.unmapped.json](examples/section.unmapped.json)<br>[layout.md](references/layout.md), [style.md](references/style.md), [responsive.md](references/responsive.md)<br>[links-and-menu.md](references/links-and-menu.md), [animations.md](references/animations.md), [new-page.md](references/new-page.md)<br>[supplement.md](references/supplement.md), [save-and-verify.md](playbooks/save-and-verify.md) |
| Add a section | [components.md](references/components.md), [layout.md](references/layout.md)<br>[add-a-section.md](playbooks/add-a-section.md), [section.jsx](examples/section.jsx), [section.layout.css](examples/section.layout.css), [section.style.css](examples/section.style.css), [section.unmapped.json](examples/section.unmapped.json), [style.md](references/style.md), [responsive.md](references/responsive.md), [supplement.md](references/supplement.md), [save-and-verify.md](playbooks/save-and-verify.md) |
| Small edit (text, image, color, one prop) | [components.md](references/components.md), [style.md](references/style.md), [save-and-verify.md](playbooks/save-and-verify.md) and the reference that owns the topic |

## Site code

When native components and their props can't do what the page needs, add code to the site's companion app, `packages/site-code/src/extensions/site/`, not an HTML embed; `wix origami import-site` uploads it with the pages. Check for `packages/site-code/package.json` before you edit anything. `wix origami create-site` can export before it is ready ("No companion app found; skipping site code"): wait a minute, export again into an empty folder, and copy as below. When an export still lacks it, ask the user to open the site once in the Wix Studio editor (Edit Site, from `https://manage.wix.com/dashboard/<msid>`), which creates the companion app. Wait for the user to say the editor has finished loading; do not open it yourself or poll with repeated exports. Then export the site into an empty folder with `wix origami export-site`, copy that export's `packages/site-code` and the `@site/site-code` dependency of its `packages/site-app/package.json` into this workspace, run `yarn install`, and continue here.

Use the [custom component guide](../editor-react-component/README.md) for these extension types:

- Context provider (`contexts/`): data or state for the components inside its tag, including a value the browser keeps changing, such as a live countdown.
- Function library (`function-libraries/`): functions that compute a value, such as the current year, or turn a value into the one a prop needs.
- Custom component (`components/`): a component the catalog lacks.
- [All of them together](references/site-code-example.md): one section that uses each, with a [Repeater](references/repeater.md).

## Decision order

1. Wix apps: before planning or building, check whether the request needs visitors to buy, book, register, subscribe or submit something the owner manages in Wix, or a blog. When the catalog has no app for it, ask the user and wait for their yes, then run `wix origami install-app <app>` in the site root and build its pages only after it finishes. Never stand in for the app with buttons, links, forms or a different app; if `install-app` doesn't list the app, tell the user it isn't on the list, and run `install-app <app ID>` only with an app ID the user gave; if the install fails, tell the user what the command printed.
   For an app's data (products, services, events, posts), follow the `wix-manage` skill. If the skill is unavailable, read the [official wix-manage guide](https://raw.githubusercontent.com/wix/skills/main/skills/wix-manage/SKILL.md). Authorize those calls with the token that `wix token --site <site ID>` prints, taking the site ID from `VITE_WIX_METASITE_ID` in `packages/site-app/.env`.
2. Theme: set or follow the brand in `theme.css` as [Theme](references/theme.md) says.
3. Component: before writing the tree, list each piece of content with the catalog component whose purpose fits it, as [Find the component](references/components.md#find-the-component) says; compose from boxes, text and images where none fits; write each new instance as [Write the instance](references/components.md#write-the-instance) says.
4. Imagery: before writing the tree of a page or section you build or redesign, decide whether and where the design calls for images and place an `Image` or an image background there; when it needs an image and none fits, get one with the calling skill’s image-generation procedure.
5. Theme styles: connect the instance to its `var(--wst-…)` slot ([Style](references/style.md)).
6. Page CSS: write layout in `layout.css` and paint in `style.css` only when the theme cannot express the styling.
7. Missing component: when the user asks for a custom component, or neither a catalog component nor boxes, text and images can give the content what it needs, follow the [custom component guide](../editor-react-component/README.md), which builds it or says why this site cannot take one, and name a built one in the report as a custom component.
8. Motion: add the animations that [Animations](references/animations.md#add-motion-when) calls for, writing them only in `servicesConfigs/interactions.ts`.
9. Data: bind to data when and as [Bindings and context](references/bindings.md) says; when no provider or library gives it, add one in [site code](#site-code).

On a whole-site redesign, also brand the header and footer and replace their starter text and images, such as `Business Name` and the placeholder logo.

## Conduct

- Use only the destination the user supplied or had created at their request.
- `import-site` saves the site without publishing it.
<!-- experiment: origamiPublishSite -->
- In the standalone CLI flow, publish the site only when the user asks, as [Publish](references/publish.md) says.
<!-- /experiment -->
<!-- experiment: !origamiPublishSite -->
- In the standalone CLI flow, when the user asks to publish, run `wix origami publish-site -d <site>` once. When it refuses as turned off, tell the user to publish the site from the Wix editor. When it publishes, report the live URL and editor link it prints.
<!-- /experiment -->
- Never run `wix release`, `wix preview` or `wix promote`, directly or through yarn/npx scripts. They create an override outside Studio 2 and break the site: the editor can't load its code, and dev sessions, imports and deploys all fail. For a standalone CLI save, use `wix origami import-site`.
- Never type the user's credentials.
- Read [import behavior](playbooks/save-and-verify.md#import-behavior) before describing what will change on the destination.
- On an existing site, other than a whole-site redesign, make the requested change in the smallest way that works, with no extras, refactors or redesigns the user did not ask for.
- Preserve unrelated authored content and identities during local edits.
- Complete the requested operation; editing local files or exporting alone does not require an import.
<!-- experiment: origamiWhatWorks -->
- When a `wix origami` command fails and its output doesn't say how to fix it, or the site or its dev preview doesn't work as expected, run `wix origami what-works '<what failed>'` from the site root before you work around it, call a Wix API directly, or tell the user it can't be done or checked.
- Describe what failed in a few of your own words plus the error's name or code, without quotes, backticks or `$`; never paste raw output into the command.
- Follow the tip `what-works` prints only when its problem and cause match yours, then vote on it once: `wix origami vote-tip <tip id> up` when it worked, `down` when it didn't.
<!-- /experiment -->
- Report validation, local visual inspection and import results separately, with any tool diagnostic and what remains unverified.
- Before that report, send each friction report the [feedback guide](../feedback/README.md) calls for that you haven't sent yet: when a `wix origami` command failed more than once, blocked you or needed a costly workaround, a skill's guidance was wrong or missing, or Origami had no way to do something the task needed.
- Stop once the requested operation and its report are done.
