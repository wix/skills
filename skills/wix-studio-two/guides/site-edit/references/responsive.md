# Responsive layout

Every layout and style change must cover every breakpoint already used on that page. Read `--spx-ref-width` from that bundle’s `layout.css` and `style.css`, and each breakpoint’s width from its `@custom-media` line in `src/global/themes/theme.css`. Reuse those values. Do not ship a desktop-only rule.

Container and Background declarations required at each breakpoint: [layout](layout.md).

## Breakpoints

The primary breakpoint is the largest canvas (desktop `--spx-ref-width` on that page). A later `@media` (mobile) is an override of that same tree: change only placement, size, and Stack/Grid settings in `layout.css`, and restyle in `style.css`.

Do not add JSX elements for a smaller breakpoint unless the layout needs them or the user asked for them. Do not change content there either: text, image `uri`s, video URLs and other payload stay as on the primary breakpoint.

A page keeps its `@media` blocks when you replace the elements in them: write the new elements' rules there. Do not add other breakpoints, and keep the widths already on that page.

In pages, headers and footers, write each `@media` with a name that `src/global/themes/theme.css` declares in `@custom-media`, such as `@media (--variants-mqxfr2bo1)`, never a width range; the import refuses a width range.

A breakpoint's id, such as an `interactions.ts` condition key, is its `@custom-media` name without the leading `--`: `variants-mqxfr2bo1`.

In a narrower breakpoint rule, restate the size in the same rule as that breakpoint’s `--spx-ref-width`. A later rule that only changes the reference width leaves the wider size in place.

A mobile `--spx(N)` is in the pixels of its rule's own `--spx-ref-width`.

A breakpoint's rules serve its whole `@custom-media` range, where an `--spx(N)` grows with the viewport (about 2× at 768 px for a ref width of 390): write paddings, gaps, fixed heights and mobile type sizes that should hold in `px`; widths follow the parent in the units [Stack children](layout.md#stack-children) and [BoxContainer](layout.md#boxcontainer) allow.

Font size is a Theme type token: change it in `theme.css` ([Theme file contract](theme.md#theme-file-contract)) and keep `font: var(--wst-…-font)` on the instance.

## Hide at one breakpoint

A component can't take `display: none` (`layout.css` takes only `grid` or `flex`; `style.css` takes `none` only on a removable part). To hide one at a breakpoint, give its `layout.css` rule there `0px` `width`, `min-width`, `height` and `min-height`, `visibility: hidden`, zero margins and, on an InternalContainer, `overflow-x` and `overflow-y` `hidden` in `@origami-target internal-container-overflow-wrapper`. It stays in the tree, taking only its parent's gap. Restate its full layout, with `visibility: visible`, at each breakpoint that shows it.

## Mobile auto-arrangement

- The editor may re-arrange mobile the first time it shows the site. Report it; do not work around it.
