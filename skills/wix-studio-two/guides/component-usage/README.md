---
name: component-usage
description: Use whenever importing, rendering, or styling any UI component in a .tsx/.jsx file — a page/screen file or another component's file — including setting its props, adding CSS overrides, or applying a preset/theme. Find the type with `wix origami component <words>`, then print its card with `wix origami component {module}.{Name}` (import, props, presets, inner parts, allowed CSS). Do not guess from memory or other node_modules.
---

Find the type, then print its card, then write the instance. Do not guess props, CSS, or presets from memory, from `node_modules`, or from a previous page. Do not look in `src/origamiComponents` or `wix-origami-components/`.

The importable component is the wrapper `@origami-wrappers/{module}/{name}`: the `{name}` folder of its app's wrapper package, where `{name}` is `{Name}` lowercased (`wixEditorElements.WRichText` → `@origami-wrappers/wixEditorElements/wrichtext`). Its contract is `packages/site-app/llm-context/{module}/{Name}.md`. Do not invent a wrapper by hand.

For the next step, use these site-edit references: [Components](../site-edit/references/components.md) for JSX trees (Section, BoxContainer + InternalContainer, Button / WRichText), [Layout](../site-edit/references/layout.md) for layout, [Style](../site-edit/references/style.md) for paint, and [Save and verify](../site-edit/playbooks/save-and-verify.md) for import behavior.

## 1. Find the component

Run `wix origami component <words>` in the site, such as `wix origami component image gallery`. It searches every component the site has by name, kind and purpose and prints the best matches, each with its import; pick the one whose purpose fits the content. If the command fails, read `packages/site-app/component-catalog.md` instead: it lists all of them by kind.

- **A `companionApp` component.** The site's own component, with no wrapper: import it as [Find the component](../site-edit/references/components.md#find-the-component) says.
- **Not found.** `Page`, `PopupRoot`, `Section`, `Header`, `HeaderSection`, `Footer`, and `FooterSection` are layout shells, not catalog rows: import each the way the export does, for example `import { Page } from '@wix/origami-system-components/Page'`. Any other missing name is not on this site: follow [Decision order](../site-edit/README.md#decision-order) for missing components, and do not invent the type.
- A context provider or a function library is not a component to render; to bind a prop to one, follow [Find the provider](../site-edit/references/bindings.md#find-the-provider).

## 2. Print its card

Run `wix origami component {module}.{Name}` before you write the instance. The card holds the import line, the props, the presets, the inner parts with their types, the CSS `style.css` may set as `selector → properties`, the states and the contract's path. `--full` prints the whole contract, with the CSS default values. When the card says Allowed CSS is unknown, take the allowed CSS from CSS Defaults in `--full`.

- When the command fails, or says the wrapper is not installed or the contract is missing, do as [Find the component](../site-edit/references/components.md#find-the-component) says.
- Do not edit generated files (`// @generated — do not edit by hand`). Do not read `baseComp/` unless the definition or defaults are blocked.

## 3. Import the wrapper, then author the instance

Any page or global Header/Footer `structure.jsx` imports the wrapper from its app's package:

```ts
import { Name } from '@origami-wrappers/{module}/{name}'
```

Reuse the import when that file already has the type.

Import `InternalContainer`, which has no wrapper, as `import InternalContainer from '@wix/origami-system-components/InternalContainer'`.

1. **Props** — from the card's Props. Give every instance a unique `className`; a new instance needs no `id`, except where [Write the instance](../site-edit/references/components.md#write-the-instance) requires one. Pass only the props the card lists, as literals or as bindings ([Bindings and context](../site-edit/references/bindings.md)). Do not pass `compId`; set `className` to the instance's class, or an array that starts with it. Do not wrap instances in a local component. Do not build ids or data with a function call, a template string, or a `.map()`. Image and WRichText nested data objects are in [Components](../site-edit/references/components.md) (not in `{Name}Props`). Nesting (Section / InternalContainer / BoxContainer) is there too.

2. **CSS overrides** — from the card's Allowed CSS, which lists each selector as `style.css` takes it (`.<class>`, `.<class> .label`) and the properties it may set. Write one `.<className>` rule per component (the import rejects `#id`). Put only the properties the card lists for that selector; the only others allowed are `--preset` and `--preset-<key>` (see Presets). A property that is not in the list becomes an unexpected `cssProperties` entry and the editor save is rejected. Never target the `{className}-presets-wrapper` class, or a class that neither the element's own `className` nor its CSS Defaults give; the import rejects them. Selector grammar is [Selectors](../site-edit/references/style.md#selectors).

3. **Presets** — from the card's Presets (`PRESET_NAMES`). If it has none, do not set a preset. Do not read `presets/*.css` or use `presets:` from the definition file. Apply the name as [Presets](../site-edit/references/components.md#presets) describes.

4. **Ref (inner) elements** — the card's Inner parts gives each child component's selector and type. Its `REF_ELEMENTS` key is in the contract's Ref Elements (`--full`). A child has its own contract, so print its card too. Style the inner part with its own selector after `.<className>`, as [Selectors](../site-edit/references/style.md#selectors) says. An inner part the card marks removable may take `display: none` on its selector. If the child has no catalog row, hide or collapse that inner element with a prop from the parent definition, not with CSS that is missing from the parent’s `defaults.css`.

If the generated files do not match this pattern, trust the files.

Services come from `@wix/origami-services` through `OrigamiServicesProvider`. Pages import DM config data from their global components in import order, then their own `servicesConfigs/index.ts`. No services wiring or consent shim is generated.
