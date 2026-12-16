---
name: origami-component-usage
description: Use whenever importing, rendering, or styling any UI component in a .tsx/.jsx file — a page/screen file or another component's file — including setting its props, adding CSS overrides, or applying a preset/theme. Resolve the type by its `{module}.{Name}` line in `packages/site-app/component-catalog.md` first, then read `packages/site-app/llm-context/{module}/{Name}.md` and the wrapper `@origami-wrappers/{module}/{name}`. Do not guess from memory or other node_modules.
---

Resolve the type, then read its contract, then write the instance. Do not guess props, CSS, or presets from memory, from `node_modules`, or from a previous page. Do not look in `src/origamiComponents` or `wix-origami-components/`.

The inventory is `packages/site-app/component-catalog.md`, one `{module}.{Name}` line per component. The importable component is the wrapper `@origami-wrappers/{module}/{name}`: the `{name}` folder of its app's wrapper package, where `{name}` is `{Name}` lowercased (`wixEditorElements.WRichText` → `@origami-wrappers/wixEditorElements/wrichtext`). The readable contract is `packages/site-app/llm-context/{module}/{Name}.md`. Do not invent a wrapper by hand.

After this dump: JSX trees (Section, BoxContainer + InternalContainer, Button / WRichText) in [components](../wix-site-edit/references/components.md), layout in [layout](../wix-site-edit/references/layout.md), paint in [style](../wix-site-edit/references/style.md), import behavior in [Save and verify](../wix-site-edit/playbooks/save-and-verify.md).

## 1. Catalog — pick the component

Choosing what to build? Read `packages/site-app/component-catalog.md`, which lists every component the site has by kind, with its name and purpose, and pick the one whose purpose fits the content. Then look up that name here.

For the ids the wrapper fetch needs, open `packages/site-app/site-component-catalog.json`. Top-level keys are modules (`wixEditorElements`, `wixSystemElements`, `wixGalleriesElements`, …). Each module has `appDefId`, `revision` and `entries`, which keeps components and context providers apart: `entries.components.{Name}` and `entries.contextProviders.{Name}`, each with `componentId`, `version`, and `description`. Render only a `components` entry; a `contextProviders` entry is a context provider (with its `hook`, when it has one), and an `entries.functionLibraries` entry a set of functions; neither is a component to render. To bind a prop to them, read [bindings](../wix-site-edit/references/bindings.md).

```sh
NAME=Button   # replace with the component you're looking up
CATALOG="packages/site-app/site-component-catalog.json"
python3 -c "
import json,sys
name=sys.argv[1]
c=json.load(open(sys.argv[2]))
for module, body in c.items():
    row=body.get('entries',{}).get('components',{}).get(name)
    if row:
        print(module)
        print(body['appDefId'])
        print(body['revision'])
        print(row['componentId'])
        print(row['version'])
        print(row.get('description',''))
        break
else:
    sys.exit(1)
" "$NAME" "$CATALOG"
```

- **Found.** Remember `{module}`, `{appDefId}`, `{revision}`, `{componentId}`, `{version}`. Continue to step 2.
- **Found in `companionApp`.** The site's own component, with no wrapper: read its `llm-context/companionApp/{Name}.md`, skip the wrapper steps (2's wrapper rows, 3 and 4's wrapper import), and import it as [components](../wix-site-edit/references/components.md) (Find the component) says.
- **Not found.** `Page`, `PopupRoot`, `Section`, `Header`, `HeaderSection`, `Footer`, and `FooterSection` are layout shells, not catalog rows: import each the way the export does, for example `import { Page } from '@wix/origami-system-components/Page'`. Any other missing name is not on this site: follow the Missing component step of the Decision order in [wix-site-edit](../wix-site-edit/SKILL.md), and do not invent the type.

## 2. Contract and wrapper — in this order

Paths (replace `{module}` / `{Name}` from the catalog row):

| What | Path |
| --- | --- |
| LLM contract (props, CSS allowlist, presets, ref elements) | `packages/site-app/llm-context/{module}/{Name}.md` |
| Importable wrapper | `@origami-wrappers/{module}/{name}` (`{name}` is `{Name}` lowercased) |
| Wrapper files, after `yarn install` | `node_modules/@origami-wrappers/{module}/{name}/` at the workspace root |
| Wrapper entry | `…/index.ts` |
| Definition / CSS | `…/definition.ts`, `…/defaults.css` |

**Read `llm-context/{module}/{Name}.md` first** when that file exists. It is the dump: Props, CSS Defaults, Presets (`PRESET_NAMES`), Ref Elements (`REF_ELEMENTS`).

**Then confirm the wrapper package is installed.** Import it from `@origami-wrappers/{module}/{name}`. Do not edit generated files (`// @generated — do not edit by hand`). Do not read `baseComp/` unless the definition or defaults are blocked.

If the markdown is missing but the wrapper exists, dump the wrapper:

```sh
MODULE=wixEditorElements   # from the catalog
NAME=Button
ROOT="node_modules/@origami-wrappers/$MODULE/$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]')"

find "$ROOT" -maxdepth 1 \( -name 'definition.ts' -o -name 'defaults.css' -o -name 'index.ts' -o -name '*.tsx' \) \
  | sort \
  | while IFS= read -r f; do echo "--- $f ---"; cat "$f"; done
```

If the catalog has the type but its app's wrapper package is not a dependency of `packages/site-app/package.json` (or the llm-context file is missing), **fetch it** (step 3). If it is a dependency but its folder is missing, run `yarn install`.

## 3. Fetch a missing wrapper or llm-context

Use the catalog row. Do not invent ids.

```sh
APP_ID=appDefId_from_catalog
COMP_ID=componentId_from_catalog
VERSION=version_from_catalog
MODULE=module_from_catalog
NAME=Button

BASE="https://dev.wix.com/_api/component-wrapper-server/v1"

# LLM markdown → packages/site-app/llm-context/{module}/{Name}.md
curl --fail -sS "$BASE/component-llm-context/$APP_ID/$COMP_ID?version=$VERSION"
```

- Wrapper: every wrapper of an app is one package. When `packages/site-app/package.json` has no `@origami-wrappers/{module}` dependency, add the app's tarball to `dependencies`, then run `yarn up @wix/origami-runtime` at the workspace root, which installs it and moves the runtime to the version the wrappers need. It needs no login.
  ```json
  "@origami-wrappers/{module}": "https://viewer-apps.parastorage.com/_api/component-wrapper-server/v1/app/{appDefId}/components.tgz?revision={revision}"
  ```
  `{revision}` is the module's `revision` in the catalog. The package always holds the app's latest components; the revision gives each set of component versions its own URL, so yarn and the CDN never answer a stale package for it.
  When the package is installed but has no `{name}/` folder, the type has no wrapper: do not use it.
- LLM response: `{ "llmContext": "markdown" }`. Write `packages/site-app/llm-context/{module}/{Name}.md`. Auth is the Wix CLI session (`wix login`). A 401 means login, then retry.
- Do not hand-write wrapper source to skip the fetch.

Export already added the wrapper package of every catalog app. Fetch only what is missing.

## 4. Import the wrapper, then author the instance

Any page or global Header/Footer `structure.jsx` imports the wrapper from its app's package:

```ts
import { Name } from '@origami-wrappers/{module}/{name}'
```

Reuse the import when that file already has the type.

Import `InternalContainer`, which has no wrapper, as `import InternalContainer from '@wix/origami-system-components/InternalContainer'`.

1. **Props** — from `{Name}Props` in the llm-context / `definition.ts`. Give every instance a unique `className`; a new instance needs no `id`, except where [components](../wix-site-edit/references/components.md) says. Pass only props that file lists, as literals or as bindings ([bindings](../wix-site-edit/references/bindings.md)). Do not pass `compId` or `role`; set `className` to the instance's class, or an array that starts with it. Do not wrap instances in a local component. Do not build ids or data with a function call, a template string, or a `.map()`. Image and WRichText nested data objects are in [components](../wix-site-edit/references/components.md) (not in `{Name}Props`). Nesting (Section / InternalContainer / BoxContainer) is there too.

2. **CSS overrides** — from the commented list in CSS Defaults / `defaults.css`. Write one `.<className>` rule per component (the import rejects `#id`). Put only properties from that list onto that component. A property that is not in the list becomes an unexpected `cssProperties` entry and the editor save is rejected. Never target the `{className}-presets-wrapper` class, or a class that neither the element's own `className` nor its CSS Defaults give; the import rejects them. Selector grammar is [style](../wix-site-edit/references/style.md).

3. **Presets** — from `PRESET_NAMES` in the llm-context / `index.ts` / `.tsx`. If that array is empty, do not set a preset. Do not read `presets/*.css` or use `presets:` from the definition file. Apply the name as [components](../wix-site-edit/references/components.md) (Presets) describes.

4. **Ref (inner) elements** — `elements: { animatedIcon: prop.element<AnimatedIconProps>() }` means the child has its own contract. Recurse this skill for `{Child}` (catalog → llm-context → wrapper). Style the inner part with its own selector after `.<className>`, as [style](../wix-site-edit/references/style.md) (Selectors) says. If the child has no catalog row, hide or collapse that inner element with a prop from the parent definition, not with CSS that is missing from the parent’s `defaults.css`.

If the generated files do not match this pattern, trust the files.

Services come from `@wix/origami-services` through `OrigamiServicesProvider`. Pages import DM config data from their global components in import order, then their own `servicesConfigs/index.ts`. No services wiring or consent shim is generated.
