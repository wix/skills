# Editor Extension Configuration

Use this reference to edit `<component-name>.extension.ts` after scaffolding and
before the final build. Preserve the scaffold's generated editor element,
client and editor resources, merge order, and defaults wiring. Manifest
generation rewrites
`<component-name>.generated.ts`; it does not rewrite the extension file.

For a new component, complete the scaffolded installation and layout fields.
For an existing component, change only the sizing, installation, or manifest
behavior requested by the user, except when adding the play/pause button (then
also apply `ANIMATED-COMPONENTS.md` section 4) or declaring an interface (see
`COMPONENT-INTERFACES.md`). Preserve every other extension field.
Use the current scaffold's field shape and the values below. Inspect installed
`@wix/astro` or schema types only if a related typecheck or build error requires it.
Normal component setup needs no `ELEMENT_TYPE` or `DATA_TYPE` lookup: the
generated `editorElement` and props manifest supply those details.

## Contents

- [Preserve the Extension Shape](#preserve-the-extension-shape)
- [Choose Initial Height](#choose-initial-height)
- [Choose Resize Direction](#choose-resize-direction)
- [Add Opacity or a Background Effect](#add-opacity-or-a-background-effect)
- [Declare a Wix Interface](#declare-a-wix-interface)
- [Values](#values)
- [Checklist](#checklist)

## Preserve the Extension Shape

For a new component, the extension should continue to:

- import `editorElement` from `<component-name>.generated.ts`
- load `component.tsx?url` for the client and `component.preview.tsx?url` for
  the editor
- apply `defaultProps` from `<component-name>.props.ts` through
  `withEditorElementDefaults`
- add layout overrides to the editor element after applying defaults, in the
  scaffold's own shape
- for an animated component, remove the play/pause button's size controls
  where `editorElementWithDefaults` is declared (`ANIMATED-COMPONENTS.md`, section 4)

The current scaffold spreads the defaults; keep that and set `layout` beside
them. The generated element has no `layout`, so don't spread one:

```ts
editorElement: {
  ...editorElementWithDefaults,
  layout: {
    resizeDirection: LAYOUT.RESIZE_DIRECTION.horizontalAndVertical,
    contentResizeDirection: LAYOUT.CONTENT_RESIZE_DIRECTION.vertical,
  },
},
```

Never wrap the override in `deepmerge(...)` or `merge(...)`: its type loses
`selector` and `displayName`, so `tsc` fails once the manifest is generated.

For an existing component, preserve its generated export shape. Older
extensions may import and spread `manifest.editorElement` and
`manifest.resources`; do not migrate that wiring during an unrelated edit.

Preserve the generated `defaultProps` import from `./<component-name>.props`.
That file remains the single source of truth.

## Choose Initial Height

Determine from the component contract whether its own content decides its
height. Ask the user only when the requested behavior leaves this materially
ambiguous.

| Answer | Sizing type |
| --- | --- |
| Text or nested content should grow the component | `LAYOUT.SIZING_TYPE.content`; omit `pixels` |
| The component is a framed visual/control with a natural fixed height | `LAYOUT.SIZING_TYPE.pixels`; provide `pixels` |

Tiebreaker: if a designer should drag a height handle, use `pixels`; if height
should fit content, use `content`.

## Choose Resize Direction

Allow an axis only when dragging it produces a meaningful result.

For each allowed axis, implement what happens when content no longer fits.
Content height must grow after wrapping or changing items. A bounded height
needs a fitting layout or a deliberate accessible scroll region. Installation
defaults alone do not prevent overflow after resizing. Do not rely on native
container overflow controls for a custom component's internal DOM.

| Value | Use when |
| --- | --- |
| `horizontalAndVertical` | Content meaningfully fills both axes |
| `horizontal` | Height is intrinsic or intentionally rigid |
| `vertical` | Width is intrinsic or intentionally rigid |
| `aspectRatio` | Distortion would break the component's identity |
| `none` | A parent fully owns size; do not use for a top-level component |

## Add Opacity or a Background Effect

Generation gives no part an `opacity` or `backdrop-filter` control, and the
Appearance section's Opacity ignores a CSS value. When the design fades a part
or frosts what is behind it, declare that property on the part here, with the
same value its CSS rule uses. The panel then shows Fill › Opacity, reading the
value, or Effects › Apply background effect, offering only the functions you
list. `filter` and `mask` get no control this way, so leave them out.

```ts
const { blur } = CSS_PROPERTIES.FILTER_FUNCTION;
const addedControls: Record<string, CssProperties> = {
  featuredGlow: { opacity: { defaultValue: '0.6' } },
  glassPanel: { backdropFilter: { defaultValue: 'blur(12px)', backdropFilter: { filterFunctions: [blur] } } },
};
const withAdded = (parts: Record<string, ElementItem>): Record<string, ElementItem> => Object.fromEntries(Object.entries(parts).map(([key, part]) => {
  const inline = part.inlineElement;
  if (!inline) return [key, part];
  const cssProperties = addedControls[key] ? { ...inline.cssProperties, ...addedControls[key] } : inline.cssProperties;
  return [key, { ...part, inlineElement: { ...inline, cssProperties, elements: inline.elements && withAdded(inline.elements) } }];
}));
const withAddedControls = <E extends EditorElement>(element: E): E =>
  element.elements ? { ...element, elements: withAdded(element.elements) } : element;
```

Key each entry by the part's `elementProps` key and check `*.generated.ts` has
it at some depth under `elements` as an `inlineElement`; a `refElement` part
takes its controls from the component it references. Wrap the declaration:
`withAddedControls(withEditorElementDefaults(editorElement, defaultProps))`,
importing `CSS_PROPERTIES` and the types `CssProperties`, `ElementItem` and
`EditorElement` from `@wix/react-component-schema`. Another wrapper on the same
declaration goes around this one.

## Declare a Wix Interface

Only when `COMPONENT-INTERFACES.md` found an interface that fits. Put
`implementations` in the extension, never in `*.generated.ts`, which
regeneration rewrites. The public schema type omits the field, so an inline
literal inside `editorElement: {}` fails the type check. Compose the element
first:

```ts
const editorElementWithInterface = {
  ...editorElementWithDefaults,
  implementations: [
    { interfaceType: 'WixButton', fields: { text: { dataItemKey: 'label' } } },
  ],
};
```

Spread `editorElementWithInterface` where `editorElementWithDefaults` was
spread, with `layout` after it. `editorElementWithDefaults` keeps its
`withAddedControls(...)` wrapper.

## Values

Every value the scaffold uses comes from `LAYOUT` in
`@wix/react-component-schema`; do not search `node_modules` for them.

| Field | Values |
| --- | --- |
| `layout.resizeDirection` (`LAYOUT.RESIZE_DIRECTION`) | `horizontal`, `vertical`, `horizontalAndVertical`, `aspectRatio`, `none` |
| `layout.contentResizeDirection` (`LAYOUT.CONTENT_RESIZE_DIRECTION`) | `horizontal`, `vertical`, `horizontalAndVertical`, `none`: the axes along which content growth resizes the component |
| `initialSize.{width,height}.sizingType` (`LAYOUT.SIZING_TYPE`) | `content`, `pixels`, `stretched` |

Edit the scaffolded `layout`, `installation`, and `resources` fields in place;
do not reconstruct the extension from an example. For a new component, size
`initialSize.width` to the composition (`VISUAL-QUALITY.md`); the scaffold's
250px fits only a lone button.

## Checklist

- [ ] Defaults are applied to the generated editor element before layout
      overrides are spread in; no `deepmerge(...)` around the override.
- [ ] An animated component's play/pause button has no width, height,
      blend-mode, margin, or justify controls.
- [ ] A part whose CSS sets `opacity` or `backdrop-filter` declares it in
      `addedControls` with the same value.
- [ ] A declared interface is composed before it is passed; `*.generated.ts`
      is untouched.
- [ ] Client and editor resources still point to their generated entry files.
- [ ] The extension and `component.tsx` consume the same `defaultProps` source.
- [ ] Initial sizing and resize axes match component behavior.
