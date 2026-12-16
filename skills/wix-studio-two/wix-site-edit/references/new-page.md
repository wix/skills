# New page

A page is an item folder, `packages/site-app/src/pages/<slug>/`, holding `version`, `structure.jsx`, `layout.css`, `style.css`, and `unmapped.json`, plus a `_generated/` folder the dev server routes to. Routes come from these folders, so there is no manifest to edit. Do not create the folder or its `_generated/` files by hand. Add the page with `wjsx-add-page`, which writes both.

A router page, `pages/<prefix>/[<slug>]/`, also holds `route.json`. Copy it from an exported router page; the import refuses a new router page without it.

1. Write a page item to a JSON file outside `packages/site-app/src` (for example `new-page.json` at the workspace root):

   ```json
   {
     "version": "<the contents of an existing page's version file>",
     "metadata": { "targetPath": "pages/<slug>", "internalPaths": { "servicesConfigsPath": "servicesConfigs/index" } },
     "nodes": {
       "structure": { "type": "File", "format": "jsx", "content": "<structure.jsx source>" },
       "layout": { "type": "File", "format": "css", "content": "<layout.css source>" },
       "style": { "type": "File", "format": "css", "content": "<style.css source>" },
       "unmapped": { "type": "File", "format": "json", "content": "<unmapped.json source>" },
       "servicesConfigs": { "type": "Folder", "nodes": { "index": { "type": "File", "format": "ts", "content": "export default {}\n" } } }
     }
   }
   ```

   - `<slug>` is a lowercase URL segment. Only the home page uses a folder in parentheses, such as `(home)`.
   - Make `pages/<parent>` a page, with its own `version` and files, before you add a sub-page `pages/<parent>/<slug>`: the import refuses pages in a folder that only groups them. A router page's prefix folder, `pages/<prefix>` above `pages/<prefix>/[<slug>]`, stays a plain folder. Give the home page no sub-pages.
   - Start every file from an existing page, so the Header and Footer imports, the Page props (`header`, `footer` and `backgroundLayer` included), and the canvas widths match the site. In `structure.jsx`, give the `Page` a new `id`, with a `className` equal to it, and set `data.id`, `data.title`, and `data.pageUriSEO` for the new page. In `layout.css`, keep the source Page's rules, one per breakpoint (the base rule and one in each breakpoint's `@media`), and change only their selector to the new `.class`: they are the layout the Header, the Sections, and the Footer sit on, and without them the import refuses the page. Set their `grid-template-rows` for the new Sections ([layout](layout.md)). Then replace the Sections ([components](components.md)). Keep the other `layout.css` rules only for classes that are still in the JSX ([style](style.md)).
   - In `unmapped.json`, remove every `unmapped.components` entry, since those belong to the source page's ids.

2. Run from the workspace root:

   ```bash
   npx -y -p @wix/origami-site-generator wjsx-add-page --site-dir packages/site-app --file new-page.json
   ```

   `--site-dir` and `--file` are required. Pass `--force` only to replace a page that already has that folder. Delete `new-page.json` afterwards.

3. `style.css` does not import `theme.css`; the page's `_generated/` file already loads it.

4. The dev server reads routes at startup, so restart it. Then finish the page with [components](components.md), [layout](layout.md), [style](style.md), and [theme](theme.md). `wix origami import-site` sends every page folder, including the new one.
