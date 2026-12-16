# Supplement

Use these notes for required lines, accepted syntax and verification limits.

## Required lines

Write these lines in `layout.css` and `style.css`; the examples leave them out.

- `--spx-ref-width` (the bundle's own canvas per breakpoint) and `--spx-resolver-type: scale`, in a desktop and a mobile rule of every element you add: an element with no mobile rule loses its layout on every breakpoint.
- `grid-template-rows`, with one `auto` per row in use; a [vertical section](layout.md#vertical-sections)'s canvas has its band rows.
- `min-width: 0px` and `height: auto` on a container child.
- `min-width: --spx(0)` on a BoxContainer’s InternalContainer; `min-height: 0px` on a BoxContainer that holds a row Stack.
- `width: 100%` and `min-height: 0px` on a Section’s InternalContainer.
- Stack `order` in JSX order.
- In a one-column grid: each child’s `grid-row` / `grid-column` in JSX order.
- Every Background’s layout rule, on every breakpoint.
- The Page's rows, and the `grid-row` of its header, each Section in JSX order, and its footer.
- The rest of a theme slot a rule uses:
  - WRichText: `font`, `color`, `letter-spacing`, `text-decoration` of that heading or paragraph slot.
  - Button: the 17 slot fields plus the label's rule.
  - Card (`--boxShadow: var(--wst-box-primary-box-shadow)` or `box-secondary` on a box’s InternalContainer): the 17 border and shadow fields, plus the fill on its Background.
  - Background with `--backgroundColor`: `--backgroundImage: none` and `--backgroundColorOpacity`, as [Background fill](theme.md#background-fill) says.
- A `;` at the end of the theme's mobile block.
- For a new Menu, its hamburger panels’ rules and `--preset`, copied from the exported header Menu.

For a Button with no theme slot and no padding, write its padding, radius and label paint, or use a slot.

## Server rejections the converter accepts

The converter accepts each of these and the save rejects it.

- **Empty box:** a BoxContainer whose InternalContainer has no children (a Background does not count) fails the save with HTTP 500. For a divider or a colored strip, use a border on a neighbouring element.
- **Inner-part rules deeper than two levels:** see [selectors](style.md#selectors).
- **A breakpoint with no SPX context, or a component rule, in `theme.css`:** see [Theme file contract](theme.md#theme-file-contract).
- **Property outside a component’s allowlist:** see [Allowlist](style.md#allowlist).

## Images

- Write an Image as `displayMode={"fill"}` (or `"fit"`) plus the [Image data](components.md#write-the-instance).
- Set `width` and `height` to the real pixels of the image that URL serves. A resizing URL (for example `?w=1600`) serves that size.

## Component attributes

- Pass the bare attributes the component’s contract lists. Do not also put a key inside a `data` carrier (`jsxReservedKeyOverride`: “appears both as a direct attr and inside the data carrier”), and do not mix a `{ type: '<Type>.Data', id, data }` wrapper with bare attributes.
- Keep a `data` prop the export wrote (for example the `Page` tag’s `data`) as it is; do not split it into bare attributes.
- Do not pass `data-*` or `aria-*` attributes, or HTML attributes such as `title`, `hidden` or `tabindex`; an `on*` prop takes only a [`callback`](bindings.md) binding. The converter rejects them (`jsxUnknownAttribute`).
- Put accessibility in the component’s `a11y` prop when its contract lists one (Button does).

## CSS files

- Do not use `@import` in `layout.css` or `style.css`, including a wrapper's `defaults.css` or `presets/*.css` (the export's `_generated/` folder carries those imports); the converter rejects it (`jsxUnknownCssImport` or `jsxInvalidCss`).
- Write `:root` only in `theme.css`. A `:root` rule in a page, header or footer `style.css` is rejected (`jsxInvalidCss`).

## Bindings

Authoring and preserving bindings: [Bindings and context](bindings.md).

## Known limits

- A row Stack inside a column Stack is drawn as a column in preview, though it saves correctly. Report it if you see it.
- The export’s own build check S2-STACK-001 rejects a `max-content` Stack child, which the save accepts; that build error alone does not block the save.
- Use any catalog component the design calls for; run `yarn lint` and `yarn tsc` ([validate](../playbooks/save-and-verify.md#validate-local-files)), and report the import result.
- Mobile auto-arrangement: [responsive](responsive.md#mobile-auto-arrangement).
- An animation whose `key` is a Section plays on Wix but not in the local preview, which wraps only components in `<interact-element>`; an animation on a component inside the Section plays in both.
- `className` conditions (state classes, `wix-visibility-*`) on an inner element (`elementProps`) apply on Wix but not in the local preview; on a component's own `className` they apply in both.
- An inner element's preset deeper than one level (`--preset-navbar-item-icon`) applies on Wix but not in the local preview.
