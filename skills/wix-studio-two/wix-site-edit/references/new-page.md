# New page

A page is an item folder, `packages/site-app/src/pages/<slug>/`, holding `version`, `structure.jsx`, `layout.css`, `style.css`, and `unmapped.json`, plus a `servicesConfigs/index.ts` file and a `_generated/` folder the dev server routes to. Routes come from these folders, so there is no manifest to edit.

A page is the copy of an existing page, renamed. The rule against editing `_generated/` ([components](components.md)) does not apply to this step: a new page has no `_generated/` yet, so you copy the source page's and rename it. Do not write it from scratch. The renames in step 2 are the only edits `_generated/` needs; make no others there. The page's own files are edited in step 3.

A router page, `pages/<prefix>/[<slug>]/`, also holds `route.json`. Copy it from an exported router page; the import refuses a new router page without it.

1. Pick a source page under `packages/site-app/src/pages/` (prefer a non-home page; the home page is fine when it is the only one) and copy its whole folder, `_generated/` and `servicesConfigs/` included, to `pages/<slug>/`:

   ```bash
   cp -R "packages/site-app/src/pages/<source>" "packages/site-app/src/pages/<slug>"
   ```

   - `<slug>` is a lowercase URL segment. Only the home page uses a folder in parentheses, such as `(home)`.
   - Make `pages/<parent>` a page, with its own `version` and files, before you add a sub-page `pages/<parent>/<slug>`: the import refuses pages in a folder that only groups them. A router page's prefix folder, `pages/<prefix>` above `pages/<prefix>/[<slug>]`, stays a plain folder. An exported router page stays under its prefix: never rename or move its prefix folder (`blog-1` in `pages/blog-1/[builder-blog]`), since the site's router serves that prefix and the import refuses the page under another one. Its `[<slug>]` folder can be renamed. A new router page, copied with its `route.json`, may use a new prefix: the import adds a router there, unless a page already uses that prefix as its URL. Avoid sub-pages of the home page: if you add one, `pages/(home)` needs its own `version` and files like any parent.
   - Keep `version` as it is: it must match the source page's.

2. Rename the generated files for the new page. `<Name>` is the slug with each run of non-alphanumeric characters removed and the next letter capitalized (`about-us` becomes `AboutUs`, `[slug]` becomes `Slug`). If the result is empty or starts with a digit, prefix it with `Page`; `index` becomes `PageIndex`.

   - Rename `_generated/<Old>.jsx` to `_generated/<Name>.jsx` and `_generated/<Old>.css` to `_generated/<Name>.css`.
   - In `_generated/<Name>.jsx`, rename the component (`function <Name>()`), its `import './<Name>.css'`, and every other use of the old name. Leave the other imports alone.
   - In `_generated/index.jsx`, point the entry at the renamed module: change `./<Old>.jsx` to `./<Name>.jsx` (`export { default } from './<Name>.jsx'`). If the file instead imports the component, rename the import and its use (`import <Name> from './<Name>.jsx'`, `Page: <Name>`).
   - Leave `_generated/<Name>.css` as it is, unless the page imports different component styles from the source's.

3. Edit the page's own files:

   - In `structure.jsx`, give the `Page` a new `id`, with a `className` equal to it, and set `data.id` and `data.title` for the new page. Keep the Header and Footer imports, and the Page props (`header`, `footer` and `backgroundLayer` included).
   - In `layout.css`, keep the source Page's rules, one per breakpoint (the base rule and one in each breakpoint's `@media`), and change only their selector to the new `.class`: they are the layout the Header, the Sections, and the Footer sit on, and without them the import refuses the page. Set their `grid-template-rows` for the new Sections ([layout](layout.md)). Then replace the Sections ([components](components.md)). Keep the other `layout.css` rules only for classes that are still in the JSX ([style](style.md)).
   - In `unmapped.json`, empty the top-level `components` object (`"components": {}`), since its entries are keyed by the source page's ids. Keep the top-level `export` key as it is.
   - `servicesConfigs/index.ts` can stay as copied, or be `export default {}` for a page with no services.

4. `style.css` does not import `theme.css`; the page's `_generated/` file already loads it.

5. The dev server picks up the new page automatically. Wait for the preview to update. Then finish the page with [components](components.md), [layout](layout.md), [style](style.md), and [theme](theme.md). `wix origami import-site` sends every page folder, including the new one.
