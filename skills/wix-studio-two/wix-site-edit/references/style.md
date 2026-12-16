# Style guide

Report a CSS feature that a component’s allowlist does not cover; do not work around it with a custom component.

An extra `*.css` file imported only by the page component is local preview, and `wix origami import-site` does not send it.

## Selectors

- Select an element by its `className`, written `.class` in these guides (`className="comp-x"` is `.comp-x`); the import rejects an `#id` selector, although the local preview renders it.
- In `style.css`, write one selector per rule, with no selector lists: the element's `.class`, then only its [states](#states) and an inner part's selector. `layout.css` takes the `.class` alone ([layout](layout.md#selectors)).
- Target an inner part with its selector from the component's CSS Defaults (`defaults.css`, or `llm-context/<app>/<Name>.md`), written after `.class`: `.gallery1 .button.next-button { display: none; }`. A part inside a child component (listed there as `<selector>: a <Type>`) is that selector, then the part's selector from the child type's CSS Defaults. The import refuses `[data-ie-name="…"]` (`jsxInvalidCss`).
- Style at most two inner levels; a rule three inner parts deep that the export did not already have fails the save with HTTP 500 (deepInner).
- Every `.class` must be the `className` of an element in that bundle’s `structure.jsx`; a rule for any other class fails (`jsxOrphanedCssComponent` in `layout.css`, `jsxInvalidCss` in `style.css`).

## Allowlist

- In `style.css`, set only properties from that component’s `defaults.css` commented list in `node_modules/@origami-wrappers/{module}/{name}/defaults.css` (`{name}` is `{Name}` lowercased) (or the CSS Defaults section of `packages/site-app/llm-context/{module}/{Name}.md`), even when local preview needs another property; an unlisted property is an unexpected `cssProperties` entry and ConcurrentEditingService rejects the save (allowlist).
- Before setting a property or a custom property, check the values it takes in `node_modules/@origami-wrappers/{module}/{name}/component-contract.json`, when the wrapper has one (a child component in `refElements` has its own).
- A type with no catalog row (`Page`, `Section`, Header/Footer shells) copies its properties from an existing instance of that type on the page.
- `text-decoration` and `text-decoration-line` are both accepted wherever the component’s list has either.
- `background-image` is not on Image, and `background` is not on InternalContainer.
- `layout.css` takes the layout properties in [layout](layout.md); the allowlist does not apply there.

## Theme connection on a page instance

Connect an instance to every field of one Theme slot, same index; wiring only the fill, only the radius, or only the label color leaves it partly connected.

- Do not declare `@mixin` in a page stylesheet (mixin).
- **Button:** write `@apply --button-<slot>;` and `--preset: baseButton;` on its `.class`, and `@apply --button-<slot>-label;` on `.class .label`. The Editor shows a button without these lines as Custom Style.
- Beside an `@apply`, a `.class` takes only `--preset…` in style.css at that breakpoint, in any rule, plus a cursor image (`cursor: url("wix:image://…")`) in a separate `.class` rule with no state; lint and the import refuse any other declaration. For a Button with its own look, don't `@apply`: set its fields as the next bullets say.
- On any slotted Button that does not use `@apply`, set every field in Button's `defaults.css` from `var(--wst-button-<slot>-*)` of the same slot — `background`, the four `border-*` shorthands, the four radii, `box-shadow`, gaps, paddings, `--content-horizontal-alignment`.
- The label (`.class` and the label's selector) uses the same slot’s `font`, `color`, `letter-spacing`, and `text-decoration-line`.
- Do not set a raw hex, a copied `--spx()` radius, or a palette `color` on a button that is meant to stay on that style.
- Connect every logical border, radius, and shadow field on InternalContainer to the same `--wst-box-<slot>-*` slot.
- Copy those property names from Theme’s `--box-primary` / `--box-secondary` mixin or an exported instance connected to that slot.
- **Box fill:** connect the Background’s `--backgroundColor`, `--backgroundImage`, and `--backgroundColorOpacity` as in [Background fill](theme.md#background-fill), and do not `@apply --box-primary-background` (`jsxInvalidCss`).
- **Type:** connect the [type quartet](theme.md#type-quartet).
- **Line:** connect `--lineColor` and `--lineSize` to `--wst-system-line-<n>-color` and `--wst-system-line-<n>-width` with the same n.

## States

Use states for hover, disabled and other interactive looks the design calls for.

- The import derives each state from `style.css` and `className`; write no `states` attribute and no `state()` call.
- A pseudo-class state goes on the element that owns it: `.class:hover`, `.class:disabled`, an inner part's own `.class .label:hover`, or the component's hover over a part, `.class:hover .label`.
- A component takes only the states its CSS Defaults show: a Button only `:hover` and `:disabled`. Wix draws the keyboard focus ring itself.
- A state the component's CSS Defaults show as a class (`.button.button--selected`) is that class after `.class`: `.class.button--selected`.
- A state set by data is a name in the element's `className` array, styled as `.class.class--<name>`: `className={['s1-a', {featured: ctx('currentItem.fields.featured.value', {from: useCmsContext})}]}` on a dynamic page (in a Repeater template, `item.fields.featured.value`), with `.s1-a.s1-a--featured { … }` ([Bindings and context](bindings.md)).
- The import refuses `[data-state~="…"]` (`jsxInvalidCss`).
