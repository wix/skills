---
name: editor-react-component
description: Build a component when no line of `packages/site-app/component-catalog.md` names `{Name}` (and the type is not Page / PopupRoot / Section / Header / HeaderSection / Footer / FooterSection), when the user asks for a custom component, or to change a `companionApp` component. Use for a missing component or behavior on this exported site, or inside a Wix CLI app. Read the wix-app skill's references. If the catalog has the type under any module but `companionApp` and its wrapper is missing, fetch the wrapper — do not use this skill.
---

# Editor React component

The docs and scripts are in the `wix-app` skill of [wix/skills](https://github.com/wix/skills/tree/main/skills/wix-app). If that skill is installed, read its local files. If not, read them from `https://raw.githubusercontent.com/wix/skills/main/skills/wix-app/<path>`.

In those files, `<SKILL_ROOT>` is that `wix-app` directory (it contains `scripts/` and `references/`). Links such as `editor-react-component/ACCESSIBILITY.md` resolve under `references/`.

## Which path

- **Wix CLI app.** If the project has `wix.config.json`, follow `references/EDITOR_REACT_COMPONENT.md` as written. Scaffold with `npx wix generate` only when the component folder does not exist. Do not edit `*.generated.ts`. Finish with `npx wix build && npx wix generate manifest`.
- **This exported site.** There is no `wix.config.json` at the root (its `wix.config.mjs` only adds the `wix origami` commands). The component is site code: it goes in `packages/site-code` (`@site/site-code`), which `wix origami import-site` uploads. Do not put it in `packages/site-app`: the import only turns `@site/site-code/<Name>` imports into components (`companionApp.<Name>`).

## This exported site

0. Confirm no `<module>.{Name}` line is in `packages/site-app/component-catalog.md`. A `companionApp` line is this site's own component: to change it, edit its files under `packages/site-code/src/extensions/site/components/` and keep its `id`, registration and import, skip steps 2 and 4, and go on from step 3. A line of any other module: stop and fetch the wrapper ([origami-component-usage](../origami-component-usage/SKILL.md)). If there is no `packages/site-code/package.json`, get it as [Site code](../wix-site-edit/SKILL.md#site-code) says; when an import of this site has said "code import is not enabled for this site", stop and tell the user this site does not accept code imports.

1. Read only the matching rows in `references/EDITOR_REACT_COMPONENT.md`. The reference policy in that file still applies: read the required and triggered docs, and do not expand scope.
2. Generate it from `packages/site-code`, signed in to the Wix CLI:

   ```bash
   yarn wix generate --params '{"extensionType":"EDITOR_REACT_COMPONENT","name":"my-component","description":"What it shows."}'
   ```

   It writes `src/extensions/site/components/my-component/` (the component, its props, styles, preview, `my-component.extension.ts` with type `companionApp.MyComponent`, and `my-component.generated.ts`, which you do not edit) and registers it in `src/extensions.ts`. Replace the sample's props and markup with the component's own, and rename the sample's `title` prop, an HTML attribute name the import refuses ([component attributes](../wix-site-edit/references/supplement.md#component-attributes)).
3. Declare every package it imports in the `dependencies` of `packages/site-code/package.json` and run `yarn install` from the workspace root.
4. Import it from `@site/site-code/<Name>` in `packages/site-app/src/pages/<page>/structure.jsx`, the way the page imports existing site-code components, and place it inside a Section ([pinned elements](../wix-site-edit/references/layout.md#pinned) aside), with a `className` and only the props that differ from its defaults. Style its parts in `style.css` with [inner-part selectors](../wix-site-edit/references/style.md#selectors).

   Prefer a separate component for each piece that neither the catalog nor boxes, text and images can provide, each placed on its own in the Section, with the rest of the section in catalog elements, so the user can move and edit every part in the Editor. Build a whole section as one component only when its parts can't work apart.
5. After the component is written, run the scanner from the wix-app skill (skip it, and say so, if the skill is not installed):

   ```bash
   node <SKILL_ROOT>/scripts/scan-a11y-review.cjs packages/site-code/src/extensions/site/components/<component-name>
   ```

   Then follow `references/editor-react-component/ACCESSIBILITY.md`. If the scanner cannot load the component, say so and still apply that guide.
6. Validate with `yarn build` from the workspace root. Do not run `npx wix build` or `npx wix generate manifest` here: `wix origami import-site` generates the manifest before it uploads the code. When the import stops at `wix build` or `wix generate manifest`, fix the component with `references/editor-react-component/MANIFEST-ERRORS.md` and import again.

## Context providers and function libraries

The same folder takes the other site code a page binds to; each has its own guide, generated the same way:

- [Context provider](references/context-provider.md): a React context that gives data to the components inside its tag.
- [Function library](references/function-library.md): functions that turn a value into the one a prop needs.
