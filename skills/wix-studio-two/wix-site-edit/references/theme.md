# Theme / brand

Site Style lives in `packages/site-app/src/global/themes/theme.css`. Determining that brand is a first design step, not a cleanup after `.class` paint.

Grep `theme.css` for the tokens you need before choosing colors, type, radii, or button/box chrome; the file is too large to read whole.

- If it already holds a custom brand (palette, type, button, box, or line tokens that are not the export default), connect instances to those tokens with `var(--wst-…)`.
- Do not invent a second palette, a parallel font, or page-local hex that fights a custom brand.
- Do not restyle the page as if Theme were the export default.
- If Theme is the export default and the design has a brand, update `theme.css` first (`:root` and Theme’s existing mobile `@media`), then connect instances.
- On an existing site, change only the tokens the request needs.
- Do not paint the design’s brand only onto component rules.

## Theme file contract

`theme.css` holds only `:root` custom properties other than `--preset…`, such as the `--wst-*` palette, type, button, box and line tokens, and the Theme globals already in the export: `@custom-media`, `@mixin --{name}`, the `--spx()` preamble (`@layer spx-preamble`), the layout preamble (`@layer layout-preamble`, which sets `--in-front-z-index`), and the SPX contexts: desktop's in the top-level `:root`, each other breakpoint's in its own `@media (--name)`.

- Do not put component rules (`.class`) or layout properties (`grid-*`, `display`, padding, margin) in `theme.css`.
- The save rejects either of those as masterPage style: `jsxOrphanedCssComponent` — *theme carries masterPage style: a theme carries only :root tokens and global styles.* (themeContract)
- Keep every SPX context the export wrote, with its values: a `:root` with only `--spx-ref-width` and `--spx-resolver-type`, its other theme.css values (`--wst-*`) in a separate `:root`.

Right:

```css
/* theme.css — a breakpoint's SPX context. */
@media (--variants-mqxfr2bo1) {
    :root {
        --spx-ref-width: 390;
        --spx-resolver-type: scale;
    }
}
```

Wrong (the save rejects it): a `--wst-*` value, such as `--wst-heading-1-font`, added to that SPX context's `:root`.

## Two layers

- Palette tokens (`--wst-base-*`, `--wst-shade-*`, `--wst-accent-*`) on `:root` hold raw colors.
- Semantic tokens (`--wst-heading-1-color`, `--wst-primary-background-color`) and type tokens (`--wst-heading-1-font`, `--wst-paragraph-2-font`) alias those primitives.
- Group tokens (`--wst-button-primary-*`, `--wst-box-primary-*`, `--wst-box-secondary-*`) hold every field a component group needs (fill, border, radius, padding, shadow, font).
- Declare each type token (`--wst-heading-*-font`, `--wst-paragraph-*-font`) twice: the desktop value in `:root`, and the mobile value in Theme’s existing mobile `@media`, in its own `:root` beside that breakpoint’s SPX context `:root`.
- `--spx()` inside a type token divides by the `--spx-ref-width` of the instance that applies `font: var(--wst-*-font)`, which is the breakpoint canvas in that page’s `layout.css`, not `:root`.
- Write Theme mobile `--spx(N)` with N as the size in that mobile canvas’s pixels (the same N the editor shows on mobile).
- Do not write `--spx(N * D / W)` — page mobile rules already set `--spx-ref-width` to W, so that formula renders about `D / W` times too large (for example paragraph 3 `--spx(53)` with ref 390 is ~68px at 500px wide).
- Changing a font — family, weight, or size — always updates both declarations in `theme.css`.
- Write a family the design reuses globally on every type token that body, headings, or buttons will connect to, not only Heading 1/2 while paragraphs keep the export default, and do not copy it onto page component rules.
- A one-off family stays a `.class` override.
- The family at the end of a `--wst-*-font` shorthand is one Wix font id (for example `palatino linotype` or `wix-madefor-display-v2`), with no CSS fallback list, no quotes, and no generic `serif` / `sans-serif`.
- A stack such as `Palatino, "Palatino Linotype", Georgia, serif` fails the editor `fontFamily` format (`must match format "font-family"`) once for each token that uses it.

## Fonts

- Run `wix origami search-font -f <words>` (for example `-f serif`, `-f "dm sans"`, `-f hebrew`) to print exact Wix font ids and their weights.
- Font ids are not always the family name: DM Sans is `dm-sans`.
- Choose any weight the font lists. Weights 400–600 have been seen to render; that is an observation, not a limit.

## Button font

- Keep `--wst-button-<slot>-font` pointing at a paragraph token (`var(--wst-paragraph-2-font)`, as exported), or restate it in the theme’s mobile block.
- A button font with its own `--spx()` size only in `:root` renders about 3× too small on mobile.

## Type quartet

Connecting a text instance to a type style requires all four fields, same index:

```css
font: var(--wst-heading-1-font);
color: var(--wst-heading-1-color);
letter-spacing: var(--wst-heading-1-letter-spacing);
text-decoration-line: var(--wst-heading-1-text-decoration);
```

- Use the same four fields for `--wst-paragraph-*`.
- Put tracking that belongs to the type on `--wst-heading-1-letter-spacing`; the instance only references the variable.
- Do not write a repeating type style as `font: --spx(...)` on a page `.class`; it has no Theme mobile variant.

## Group styles

- Palette, type, button, box, and line tokens in `theme.css` are already grouped; register a reused look there the same way as a reused color: change the tokens, then connect every instance through `var(--wst-…)`.
- Do not invent a group (`--wst-button-4`, `--wst-box-tertiary`, a page-local `@mixin`).
- If a slot in that group is unused on the site, retarget it.
- If every slot is in use, change the slot that already means that role.
- A true one-off stays a `.class` override.
- Do not copy a hex or `--spx()` onto many component rules when a group token already holds that value.
- Wire Button, Box, text, and Line properties on an instance with [theme connection on a page instance](style.md#theme-connection-on-a-page-instance).

## Group mixins

`@mixin --button-primary`, `--box-primary`, `--box-primary-background`, `--system-line-1`, … live in Theme and document how a slot maps onto instance properties. `--box-primary` is InternalContainer chrome, and `--box-primary-background` is the matching Background fill.

## Background fill

Paint the fill on the Background in its InternalContainer’s `backgroundLayer` ([components](components.md)).

A Section / Header / Footer canvas connects `--backgroundColor` to the Theme palette color (`var(--wst-base-1-color)` or whichever `--wst-*-color` that fill uses), `--backgroundImage: none` when there is no media, and `--backgroundColorOpacity` to the box group opacity:

```css
.comp-section-bg {
    --spx-ref-width: 1280;
    --spx-resolver-type: scale;
    --backgroundColor: var(--wst-base-1-color);
    --backgroundImage: none;
    --backgroundColorOpacity: var(--wst-box-primary-background-color-opacity);
}
```

- A nested box fill uses all three `--wst-box-primary-background-*` or `--wst-box-secondary-background-*`.
- Give a one-off color a literal opacity: `--backgroundColor: #f4efe6; --backgroundImage: none; --backgroundColorOpacity: 1;`.

## Background photo

For a photo behind a section or box, set the Background's `image` with the data fields of an [`Image`](components.md#write-the-instance), and `fittingType` (`fill`, `tile` or `original_size`) in place of `displayMode`:

```jsx
<Background className="hero-bg" fittingType="fill" focalPoint={{ x: 50, y: 50 }} image={{ name: 'hero.jpg', uri: '<media id>', width: 1920, height: 1080, alt: '', type: 'Builder.Image' }} />
```

```css
.hero-bg {
    --backgroundColor: var(--wst-base-2-color);
    --backgroundImage: none;
    --backgroundColorOpacity: 1;
    --backgroundMediaOpacity: 1;
}
```

- The Background keeps its [layout](layout.md#background-layout) rule.
