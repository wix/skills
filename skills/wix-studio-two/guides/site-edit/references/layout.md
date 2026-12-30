# Layout guide

Each bundle's `layout.css` (see [Workspace](../README.md#workspace)). Component nesting: [components](components.md#nesting). Breakpoints: [responsive](responsive.md).

Design the layout for every breakpoint already used on the page. Place builder components only after the layout is in place.

Write the design's sizes, padding and placement, and the [required lines](supplement.md#required-lines).

Sizes that should scale with the canvas (padding, margin, heights, font sizes on instances) use `--spx(N)` with **N a literal number**. Do not pass `calc()` or `var()` into `--spx()` — the build fails on a non-literal argument.

Write every length with its unit, zero included (`0px` or `--spx(0)`), as the export does; the import rejects a bare number.

Replace every `snake_case` placeholder in these examples with this page's value. Never leave a placeholder.

Omit `--item-layout-type`, `--container-layout-type` and `--height-type`; CSS, parent layout and JSX slots determine layout types.

## Selectors

A `layout.css` rule's selector is one element's `.class`, as in [style](style.md#selectors), with no selector list, no inner part or other descendant, no state and no other class; the import refuses the rest (`Unsupported layout selector`, `State-conditioned layout`).

Write an InternalContainer's container lines (`display`, the `grid-*`, `flex-*` and `align-*` lines, gaps, `justify-content`, padding and `--content-max-width`) in `@origami-target internal-container-content-wrapper { … }` and its `overflow-*` lines in `@origami-target internal-container-overflow-wrapper`, as the export does; on the `.class`, the preview misplaces the first and the save drops the second.

## Section canvas

The Section is a Page grid item. Its InternalContainer is the canvas: a Grid with `display: grid`, never a Stack and never `display: flex`.

When you add a Section, add an `auto` track on the Page (`grid-template-rows`) and place the Section in that row. A typical Home is Header / Section / Footer → three `auto` rows; a second Section is a fourth `auto` row. Do not reuse the Header or Footer row.

```css
.section_id {
    --spx-ref-width: 1280; /* canvas_ref_width: copy from this page’s layout.css */
    --spx-resolver-type: scale;
    width: auto;
    height: auto;
    min-width: 0px;
    min-height: --spx(0); /* section_min_height: literal */
    grid-row: 2 / 3; /* section_grid_row: Header is 1 / 2; Footer moves down one track */
    grid-column: 1 / 2;
    align-self: stretch;
    justify-self: stretch;
    position: relative;
}
.section_inner_id {
    --spx-ref-width: 1280; /* same canvas_ref_width */
    --spx-resolver-type: scale;
    width: 100%;
    min-height: 0px;
    @origami-target internal-container-content-wrapper {
        display: grid;
        grid-template-columns: minmax(0px, 1fr);
        grid-template-rows: 1fr; /* section_rows: one per band, see Vertical sections */
        padding-top: --spx(0); /* padding_top */
        padding-bottom: --spx(0); /* padding_bottom */
        padding-left: --spx(0); /* padding_inline */
        padding-right: --spx(0); /* padding_inline */
        --content-max-width: var(--contentMaxWidth, 99999999999px);
    }
}
```

Replace the `--spx(0)` comments with this design’s literal numbers. Keep the InternalContainer’s `min-height: 0px` at every breakpoint: the editor can’t change it.

A BoxContainer that is the only child of this canvas is a Grid item: it sets `grid-row`, `grid-column` and a `%` width.

## Vertical sections

A section whose content only runs vertically opens in the editor as an auto grid. Write it as the editor does:

- One column, `minmax(0px, 1fr)`, and a row per horizontal band of content: `min-content` for each band but the last, which is `1fr` (`min-content min-content 1fr`; one band is `1fr`). Keep `%` and `max-content` out of these rows, or the editor never rearranges them.
- Put each element directly on the canvas, in its band's `grid-row` and `grid-column: 1 / 2`. Elements side by side share a row, kept apart by their margins. Wrap elements in a BoxContainer only for a unit of its own, such as a card or a row of buttons.
- Place each element with `align-self: start`, `justify-self` toward its nearer edge, a `%` width, or `max-content` for a row Stack's box, `height: auto`, and margins in `--spx()`: `margin-top` from its row's top, `margin-bottom` to the next row or, on the last row, to the section's bottom, and a side margin from that edge.

## Cells

When a Grid of two or more columns can be drawn over a section without its lines cutting any element, put a cell in each of those grid areas. Give a header or footer cells only when that Grid also has two or more rows. Use as few cells as the grouping allows, keeping related elements in one cell. Otherwise keep a free canvas.

Cells belong to a Section, HeaderSection or FooterSection: BoxContainers that are direct children of its InternalContainer, each stretched over one grid area. A BoxContainer's own Grid has none.

- Put every element in a cell, even where the design shows no box.
- Cover every track exactly once with the cells; a cell may span tracks (`grid-column: 1 / 3`).
- Merge an empty area into a neighbour's span: an [empty box](supplement.md#server-rejections-the-converter-accepts) fails the save.
- Write the canvas's `row-gap` and `column-gap` in `--spx()` or `px`.
- Make a cell's InternalContainer a Grid; put any Stack on the InternalContainer of a BoxContainer inside it.
- Write exactly these lines on a cell, with its own `grid-row` and `grid-column` and no margin, or the section imports as a plain grid.

```css
.cell_id {
    --spx-ref-width: 1280; /* canvas_ref_width */
    --spx-resolver-type: scale;
    width: auto;
    height: auto;
    min-width: 0px;
    min-height: 0px;
    max-width: 99999px;
    max-height: 99999px;
    grid-row: 1 / 2;
    grid-column: 1 / 2;
    align-self: stretch;
    justify-self: stretch;
    position: relative;
}
```

Restate the tracks and cell rules on every breakpoint, still covering the grid; on mobile, use one column, a row per cell.

## BoxContainer

A BoxContainer width cannot be `auto`, except on a [cell](#cells). Prefer `%`. Use `px`, `--spx()` (Scale px*), `vw`, `vh`, `calc()`, or `max-content` only when the design needs that unit. `max-content` is the hug-content unit, not `auto`.

Put container and stack width on the BoxContainer. Do not set `width` or `height` on its InternalContainer. A BoxContainer’s InternalContainer sets only `min-width: --spx(0)` as its size, for a Grid and for a Stack.

A leaf BoxContainer that is not a **row** Stack item is `%` by default: `width` as `%`, `height: auto`, `min-width: 0px`.

## Grid vs Stack

Choose from how the siblings relate, not from whether they happen to run left-to-right.

**Stack** when two or more siblings are one group along a **single axis**: they sit next to each other, close, in sequence. That axis may be a row or a column. Put the Stack on a nested InternalContainer inside a BoxContainer (`display: flex`, `flex-direction` matching the axis).

**Grid** when placement is **two-dimensional** (rows and columns), when items occupy independent cells on a canvas, or when there is a **single** child.

Do not use a Grid of one-column tracks only because the group is vertical, except on a [vertical section](#vertical-sections)'s canvas. Do not skip a Stack because the group is not a horizontal row.

Placement of a hugging item (`width: max-content` or a sized box smaller than its cell) is `justify-self` / `align-self` on that item. `text-align` only aligns glyphs inside the text box; it does not move that box in the parent Grid or Stack.

## Grid

Every Grid container sets `display: grid`, `grid-template-columns` and `grid-template-rows` in the same rule on every breakpoint.

Write each column; the import refuses `repeat()` (`schemaValidationError`), though lint passes it.

## Stack

Do not put a Stack on a BoxContainer, a Section, or a Section’s direct InternalContainer.

Every Stack container sets `display: flex` and `flex-direction` (`row` or `column`) in the same rule on every breakpoint. Do not set `grid-template-columns`, `grid-template-rows`, or `display: grid` on a Stack.

Spacing is `margin-right` (row) or `margin-bottom` (column) on every child except the last. Write that margin on each child `.class`; do not use `:not(:last-child)`. The last child has no spacing margin. Do not set CSS `gap`, `row-gap`, or `column-gap`, and do not fake the group with a one-track Grid and `gap`.

A Stack cannot use `justify-content: space-around`, `space-between`, or `space-evenly`.

A Stack’s BoxContainer cannot use `align-self: stretch` or `justify-self: stretch`. Use `start`, `end`, or `center`.

A **row** Stack’s BoxContainer follows its content: `width: max-content`, `height: auto`, `min-height: 0px`. In a Grid it takes `grid-row`, `grid-column`, `align-self: start` and `justify-self: start`; in a Stack it follows the Stack-child rules. Its InternalContainer has no `width` or `height`: it sets `min-width: --spx(0)`, `display: flex`, `flex-direction: row` and its padding, in the InternalContainer’s own rule. A **column** Stack’s BoxContainer may use `%`.

If a later breakpoint wraps a **row** Stack to `flex-direction: column`, that breakpoint’s BoxContainer may use `%` width.

```css
.comp-stack-box {
    --spx-ref-width: 1280; /* page desktop canvas; copy from that page’s layout.css */
    --spx-resolver-type: scale;
    width: max-content;
    height: auto;
    min-height: 0px;
    grid-row: 1 / 2;
    grid-column: 1 / 2;
    align-self: start;
    justify-self: start;
    position: relative;
}
.comp-stack {
    --spx-ref-width: 1280;
    --spx-resolver-type: scale;
    min-width: --spx(0);
    @origami-target internal-container-content-wrapper {
        display: flex;
        flex-direction: row;
        padding-top: --spx(0);
        padding-bottom: --spx(0);
        padding-left: --spx(0);
        padding-right: --spx(0);
    }
}
.comp-stack-child-a {
    --spx-ref-width: 1280; /* same desktop canvas as the Stack */
    --spx-resolver-type: scale;
    align-self: start; /* schema: start | end | center | stretch | content — not flex-start */
    order: 1; /* this child’s index along flex-direction; next sibling is 2, then 3 */
    width: --spx(210);
    height: auto;
    margin-right: --spx(12); /* row: margin-right; column: margin-bottom; omit on the last child */
    position: relative;
}
```

## Stack children

Every Stack child sets `align-self` and its **own sequential `order`**. Do not put `order: 1` on every sibling. Count from `flex-direction` — `row` starts at flex-start (`order: 1`, then `2`, `3`); `row-reverse` starts at that direction’s start (the opposite edge).

`align-self` must be a schema value: `start`, `end`, `center`, `stretch`, or `content`. Do not write `flex-start` or `flex-end`; the save rejects them (`schemaValidationError` on `itemLayout.alignSelf`) and may report the whole item layout as the wrong `type` (for example MultiColumnsItemLayout).

Stack children do not set `grid-row` or `grid-column`.

When a width follows the content, write `width: max-content`. Do not write that as `--spx()`, `px`, or `calc()`; those import as a fixed scaled length (`max(0.5px, …)`), not `max-content`.

- Prefer `--spx()`, `px`, or `max-content` for a Stack child’s width.
- Use `--spx()`, `px`, `vw`, `vh`, `%`, `calc()`, or `max-content` for a Stack child’s width, in a row or a column Stack.
- Use `--spx()`, `px`, `vw`, `vh`, or `%` for a Stack child’s margins, in a row or a column Stack.
- Never use `calc()` for a Stack child’s margin.
- Never use `auto`, `fr`, `min-content`, or `fit-content` for a Stack child’s width or margin.
- Center a child with `align-self`, not `margin: auto`.

## Background layout

Write the Background's layout on its own `.class`, not on the Section or InternalContainer.

```css
.comp-section-bg {
    --spx-ref-width: 1280; /* that page’s desktop canvas */
    --spx-resolver-type: scale;
    width: auto;
    height: auto;
    align-self: stretch;
    justify-self: stretch;
    grid-row: 1 / -1;
    grid-column: 1 / -1;
    position: relative;
}
```

Restate the Background's layout on every breakpoint, with that breakpoint's `--spx-ref-width`, `align-self: stretch`, `justify-self: stretch`, `grid-row` and `grid-column`.
A canvas that must cover every parent track uses `grid-row: 1 / -1` and `grid-column: 1 / -1`; a parent with one track may use `1 / 2`.
Paint in `style.css` does not supply layout, and `height: auto` without stretch can collapse the fill.
Local preview does not prove imported layout behavior.

## Exported layout lines

- Keep the `scroll-snap-type`, `scroll-snap-align`, `scroll-behavior` and `container-type` lines the export writes in `layout.css`; they are saved layout.
- An empty Grid track list is written `none` (`grid-template-rows: none`); keep it.
- The export fails with `jsxInvalidCoreExport` on a layout it cannot write: a Flex, Organizer or MultiColumns layout, `contain`, a `fixed` or `margins` field on the component's own layout (an element's `position` and margins export), a system variable or formula value, or a layout that changes by state. Report the page and the error; there is no bundle to edit.

## Pinned

- Pin an element to the screen in the `Page`'s `viewportLayer={[…]}`, with its offset as `align-self`, `justify-self` and margins in `layout.css` and no `position` (`jsxInvalidPinnedToScreen`).
- Keep an element pinned inside a section in its `InternalContainer`'s `pinnedLayer={[…]}`, not among the container's children.
- Keep a `position: sticky` and its `top` as the export wrote them.

Do not fake a pin with overlay CSS on a normal Grid/Stack child. Do not use a pin to fill the parent canvas.
