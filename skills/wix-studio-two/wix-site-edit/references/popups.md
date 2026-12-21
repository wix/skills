# Popups

A popup is an item folder, `packages/site-app/src/popups/<name>/`, with the files of a page: `version`, `structure.jsx`, `layout.css`, `style.css`, `unmapped.json` and `servicesConfigs/`. The folder name is the popup's only name: links, `autoOpenPopup` and `src/global/pagesContext/index.ts` name the popup by it. A popup has no URL of its own, no Header and no Footer, and sits directly in `src/popups/`, never inside another popup.

## Structure

- A popup's root is `<PopupRoot>` from `@wix/origami-system-components/PopupRoot`, never `<Page>`. Context providers such as `<CmsProvider_…>` can wrap it: keep them above `<PopupRoot>`. When a popup's `structure.jsx` has `<Page>` where `<PopupRoot>` should be, or an exported popup has no `_generated/index.jsx` (`yarn dev` warns that it left the popup out, `yarn build` stops with `POPUP_NOT_GENERATED`), export the site again in place (`wix origami export-site --yes` from `<site>`) before you edit it.
- The `PopupContainer` (`wixSystemElements.PopupContainer`) inside it draws the overlay and the popup box, and closes the popup on its ✕ button and on an overlay click. Keep it, and put the popup's content in the container of its `children`. Do not add a `<dialog>`, a close handler or a scroll lock.
- `data.title` of the `PopupRoot` is the popup's name for screen readers.
- Never put `autoOpenPopup` on `<PopupRoot>`, or as a key inside the `data={…}` of `<PopupRoot>` or `<Page>`: the import refuses both.

## Open a popup

- **From a link:** the Popup row of [Links](links-and-menu.md#links). A link to a popup on the same page opens it without leaving the page.
- **When one page loads:** set `autoOpenPopup` on that page's `<Page>`:

  ```jsx
  <Page id="c1dmp" autoOpenPopup={{ pageUriSEO: 'newsletter', delay: 2 }} …>
  ```

  `pageUriSEO` is the popup's folder name. `delay` is a number of seconds; leave it out to open at once. The import drops any other key. A page has at most one `autoOpenPopup`.
- **When any page loads:** set it in `src/global/pagesContext/index.ts`, the props every page gets, and on no page:

  ```ts
  import type {PageProps} from '@wix/origami-system-components/Page'

  export default {
      autoOpenPopup: {pageUriSEO: 'newsletter', delay: 2}
  } satisfies Pick<PageProps, 'autoOpenPopup'>
  ```

  For no popup on every page, write `export default {} satisfies Pick<PageProps, 'autoOpenPopup'>`. Keep the file data only: one object literal of literals, with no variables, calls, spreads, conditions, `as const` or imported values, and `}` and `satisfies` on one line. Never delete `src/global/pagesContext/` ([Import behavior](../playbooks/save-and-verify.md#import-behavior) says what the import does with a deleted one). When the site has no `src/global/pagesContext/` folder, export the site again in place (`wix origami export-site --yes` from `<site>`) before you add a popup on every page.
- An auto-opened popup opens on every breakpoint, once per visit: a later page that would open it again doesn't, and a reload counts as a new visit. The visit is kept in the browser's session storage, so when the browser blocks session storage, every page that auto-opens the popup opens it again.

### Every page, all but some, or one

While `src/global/pagesContext/index.ts` auto-opens a popup, no page can set its own `autoOpenPopup`, and no page can opt out. To leave a page out, or to open another popup on one page, change both in the same import:

1. Copy the file's `autoOpenPopup` onto the `<Page>` of each page that keeps it.
2. Set or leave out `autoOpenPopup` on each page that differs.
3. Write `export default {} satisfies Pick<PageProps, 'autoOpenPopup'>` in `src/global/pagesContext/index.ts`.

To go from per-page to every page, remove `autoOpenPopup` from every page and set it in the file. After a move to per-page, a page you add opens no popup until you set its own `autoOpenPopup`.

`yarn lint` (`workspace/pages-context`) reports a file that isn't data only, an `autoOpenPopup` that names no popup in `src/popups/` or has a `delay` that isn't a number, and a page that sets one while the file does.

## Add a popup

Copy an existing popup folder, `_generated/` and `servicesConfigs/` included, to `src/popups/<name>/` and rename its generated files, as in steps 1 and 2 of [New page](new-page.md), with these differences. The dev server picks up the new popup by itself: do not restart it.

- `<name>` is groups of lowercase letters and digits joined by single hyphens (`summer-sale-2026`, not `-sale` or `sale--2026`). The generated component name follows the same rule as for a page, with the prefix `Popup` instead of `Page` for a name that is empty or starts with a digit.
- Start from an existing popup in `src/popups/`, not from a page. When the export has none, ask the user to add a popup in the Wix editor, then export the site again in place (`wix origami export-site --yes` from `<site>`).
- In `structure.jsx`, give the `PopupRoot` a new `id`, with a `className` equal to it, and set `data.id` to it and `data.title`. In `layout.css`, keep the source popup's root rules and change only their selector to the new `.id`. Then replace the content of the `PopupContainer`.
- In `unmapped.json`, empty the top-level `components` object (`"components": {}`) and keep `export`, as for a page: the source popup's ids are gone once you replace its content, and the import rejects entries with no matching element.

The import adds popups before pages and `src/global/pagesContext`, so a link or an `autoOpenPopup` can name a popup added in the same import. To see a popup locally, open any page with `?popup=<name>` in the URL.

## Rename or delete a popup

- Renaming the folder renames the popup on the site. Change every link and `autoOpenPopup` that names the old name.
- Before you delete a popup folder, which deletes the popup on the site, remove every link and `autoOpenPopup` that names it.
