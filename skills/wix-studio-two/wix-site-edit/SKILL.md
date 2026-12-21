---
name: wix-site-edit
description: Applies Wix Editor-compatible practices for layout, style, components and animations on an exported Wix site, and runs its `wix origami` CLI operations (export, build check, media upload, import). Builds from the site's full component catalog and Site Style/Brand, installs the Wix app (store, bookings, events, blog, forms) a request needs, and keeps the files in a form the Wix Editor can import.
---

# Origami toolkit

Author native Origami files in an exported Wix site workspace, using that export's component contracts.
The scope is native components, theme, the shared header and footer, pages and menus, and binding them to data from the site's installed apps or its own code; a component the catalog lacks, or a custom component the user asks for, is built with the [editor-react-component](../editor-react-component/SKILL.md) skill.
Keep every edit in a form `wix origami import-site` accepts; the local preview also renders files the import rejects.
`<site>` is the exported workspace folder.

## Operations

Choose the operation the user needs; the playbooks are optional sequences.

| Need | Operation or reference |
| --- | --- |
| Choose or create a site and prepare its Dev Machine | Follow [Studio Two setup](../SKILL.md#1-choose-the-site) |
| Export a site | `wix origami export-site --site <msid> -d <site>` into an empty folder the first time, then again in place with `wix origami export-site --yes` from `<site>` ([Check the result](playbooks/save-and-verify.md#check-the-result)) |
| See what the site can render | `component-catalog.md`: every component by kind, with its name and purpose ([Browse the catalog](references/components.md#browse-the-catalog)) |
| Look up a component | its `<app>.<Name>` line in `component-catalog.md`, then `llm-context/<app>/<Name>.md` (props, CSS allowlist, presets, inner parts) ([Find the component](references/components.md#find-the-component)) |
| Find font IDs | `wix origami search-font -f <words>` prints Wix font ids and their weights |
| Validate local files | `yarn lint` and `yarn tsc` (typecheck) from the workspace root after each change; `import-site` stops if either fails; correct reported errors ([Validate local files](playbooks/save-and-verify.md#validate-local-files)) |
| Render and inspect locally, optionally | [Local render](playbooks/save-and-verify.md#local-render) |
| Generate images with AI (spends AI credits) | [Generated images](#generated-images) |
| Upload images and videos named by URL or local file | `wix origami upload-media --site <msid> -d <site>`; it rewrites each image `uri` to a Wix media id in place and writes each video whole, so run it before `yarn build` and import. Write a new video as `{ uri: '<https url or /videos/a.mp4>', hasAudio: false, sources: [], adaptiveSources: [] }`. A `wix:video://v1/<id>` uri is still processing: run it again |
| Import the full bundle | `wix origami import-site --site <msid> -d <site>`; read [import behavior and verification](playbooks/save-and-verify.md) first |

Follow an export's CLI update diagnostic before retrying.
If an export fails without detail, retry once into a separate empty folder, keeping the partial export, before investigating.

## Generated images

From `<site>`, `wix origami generate-image -p "<prompt>" [-p "<prompt>" …]` generates one image per prompt and uploads each to the Media Manager of the site in `packages/site-app/.env` (`VITE_WIX_METASITE_ID`).

1. Run it without `--yes`: it spends nothing and prints the AI credits left.
2. Generate only when the user asked for generated images or agreed to spend credits. Otherwise, use other images and offer generated ones in your final answer, with the count and the credits left. Offer the models by name, not by id: Z-Image Turbo, the default, first (under 1 credit an image), then Nano Banana Pro (higher quality, about 6 credits an image; `--model google:4@2`).
3. When you generate, rerun it with `--yes` and put each printed media id, width and height in the Image data.

When no credits are left or a prompt is listed as `Failed:`, don't stop the task or drop the images: tell the user in one line and use other images for the missing ones. Use images the user gives you, images already in the export, or the https URL of a freely licensed photo, then run `wix origami upload-media` ([Upload images](#operations)). `upload-media` rewrites each image `uri` that the component's wrapper declares in its `definition.ts` (an `Image`, a `Background`, a gallery); a component without that file keeps its URL, so give it a media id from `generate-image`.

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
| Add data, logic or a component in site code | [Site code](#site-code) |
| Required lines, server rejections and known limits | [Supplement](references/supplement.md) |
| Add a page | [New page](references/new-page.md) |
| Add, open or auto-open a popup, on one page or on every page | [Popups](references/popups.md) |
| Inspect and import the full bundle | [Save and verify](playbooks/save-and-verify.md) |

### Read per task

Read these files locally from the directory containing this guide.

| Task | Commands |
| --- | --- |
| New site or whole-site redesign, in 4 commands | `cat playbooks/create-a-site.md references/theme.md references/components.md examples/section.*`<br>`cat references/layout.md references/style.md references/responsive.md`<br>`cat references/links-and-menu.md references/animations.md references/new-page.md`<br>`cat references/supplement.md playbooks/save-and-verify.md` |
| [Add a section](playbooks/add-a-section.md), in 2 commands | `cat references/components.md references/layout.md`<br>`cat playbooks/add-a-section.md examples/section.* references/style.md references/responsive.md references/supplement.md playbooks/save-and-verify.md` |
| Small edit (text, image, color, one prop) | `cat references/components.md references/style.md playbooks/save-and-verify.md` and the reference that owns the topic |

## Site code

When native components and their props can't do what the page needs, add code to the site's companion app, `packages/site-code/src/extensions/site/`, not an HTML embed; `wix origami import-site` uploads it with the pages. Check for `packages/site-code/package.json` before you edit anything. `wix origami create-site` can export before it is ready ("No companion app found; skipping site code"): wait a minute, export again into an empty folder, and copy as below. When an export still lacks it, ask the user to open the site once in the Wix Studio editor (Edit Site, from `https://manage.wix.com/dashboard/<msid>`), which creates the companion app. Wait for the user to say the editor has finished loading; do not open it yourself or poll with repeated exports. Then export the site into an empty folder with `wix origami export-site`, copy that export's `packages/site-code` and the `@site/site-code` dependency of its `packages/site-app/package.json` into this workspace, run `yarn install`, and continue here.

- [Context provider](../editor-react-component/references/context-provider.md) (`contexts/`): data or state for the components inside its tag, including a value the browser keeps changing, such as a live countdown.
- [Function library](../editor-react-component/references/function-library.md) (`function-libraries/`): functions that compute a value, such as the current year, or turn a value into the one a prop needs.
- [Custom component](../editor-react-component/SKILL.md) (`components/`): a component the catalog lacks.
- [All of them together](references/site-code-example.md): one section that uses each, with a [Repeater](references/repeater.md).

## Decision order

1. Wix apps: before planning or building, check whether the request needs visitors to buy, book, register, subscribe or submit something the owner manages in Wix, or a blog. When the catalog has no app for it, ask the user and wait for their yes, then run `wix origami install-app <app>` in the site root and build its pages only after it finishes. Never stand in for the app with buttons, links, forms or a different app; if `install-app` doesn't list the app, tell the user it isn't on the list, and run `install-app <app ID>` only with an app ID the user gave; if the install fails, tell the user what the command printed.
   For an app's data (products, services, events, posts), follow the [wix-manage](https://github.com/wix/skills/tree/main/skills/wix-manage) skill of wix/skills: read it locally if installed, otherwise from `https://raw.githubusercontent.com/wix/skills/main/skills/wix-manage/<path>`. Authorize those calls with the token that `wix token --site <site ID>` prints, taking the site ID from `VITE_WIX_METASITE_ID` in `packages/site-app/.env`.
2. Theme: set or follow the brand in `theme.css` as [Theme](references/theme.md) says.
3. Component: before writing the tree, list each piece of content with the catalog component whose purpose fits it, as [Browse the catalog](references/components.md#browse-the-catalog) says; compose from boxes, text and images where none fits; write each new instance as [Write the instance](references/components.md#write-the-instance) says.
4. Imagery: before writing the tree of a page or section you build or redesign, decide whether and where the design calls for images and place an `Image` or an image background there; when it needs an image and none fits, get one with [Generated images](#generated-images).
5. Theme styles: connect the instance to its `var(--wst-…)` slot ([Style](references/style.md)).
6. Page CSS: write layout in `layout.css` and paint in `style.css` only when the theme cannot express the styling.
7. Missing component: when the user asks for a custom component, or neither a catalog component nor boxes, text and images can give the content what it needs, follow the [editor-react-component](../editor-react-component/SKILL.md) skill, which builds it or says why this site cannot take one, and name a built one in the report as a custom component.
8. Motion: add the animations that [Animations](references/animations.md#add-motion-when) calls for, writing them only in `servicesConfigs/interactions.ts`.
9. Data: bind to data when and as [Bindings and context](references/bindings.md) says; when no provider or library gives it, add one in [site code](#site-code).

On a whole-site redesign, also brand the header and footer and replace their starter text and images, such as `Business Name` and the placeholder logo.

## Conduct

- Use only the destination the user supplied or had created at their request.
- `import-site` saves the site without publishing it.
- Never run `wix release`, `wix preview` or `wix promote`, directly or through yarn/npx scripts. They create an override outside Studio 2 and break the site: the editor can't load its code, and dev sessions, imports and deploys all fail. To push local changes back to the site, always use `wix origami import-site`.
- Never type the user's credentials.
- Read [import behavior](playbooks/save-and-verify.md#import-behavior) before describing what will change on the destination.
- On an existing site, other than a whole-site redesign, make the requested change in the smallest way that works, with no extras, refactors or redesigns the user did not ask for.
- Preserve unrelated authored content and identities during local edits.
- Complete the requested operation; editing local files or exporting alone does not require an import.
- Report validation, local visual inspection and import results separately, with any tool diagnostic and what remains unverified.
- Before that report, send each friction report the [origami-feedback](../origami-feedback/SKILL.md) skill calls for that you haven't sent yet: when a `wix origami` command failed more than once, blocked you or needed a costly workaround, a skill's guidance was wrong or missing, or Origami had no way to do something the task needed.
- Stop once the requested operation and its report are done.
