# Bindings and context

Bind a prop to data instead of a fixed value when the user asks for live content, a list that follows a collection, or data the site's code gives.
A binding reads a **context** that a **provider** tag supplies, or calls a function from a **function library**.

## Find the provider

- `site-component-catalog.json` lists each app's providers under `entries.contextProviders`, with the `hook` that reads the context, and its function libraries under `entries.functionLibraries` (both are only there, not in `component-catalog.md`). Bind to one the catalog lists, or to one built in `packages/site-code`. For site-code providers and libraries, use the [context provider guide](../../editor-react-component/references/context-provider.md) and [function library guide](../../editor-react-component/references/function-library.md).
- Import them as the generator writes them:

  | What | Import |
  | --- | --- |
  | A provider or library in `packages/site-code` | `import MyContext from '@site/site-code/myContext'`, `import { useMyContext } from '@site/site-code/myContext'`, `import { formatText } from '@site/site-code/myFunctions'` |
  | Any other provider or library, from its wrapper folder (the name lowercased) | `import { CmsProvider_Items, useCmsContext } from '@origami-wrappers/companionApp/cmsprovider_items'`, `import { textToRichText } from '@origami-wrappers/viewer_core_services/datatypeconversions'` |

- The site's collections are the `companionApp` module's `CmsProvider_<collection>` (and `CmsPageProvider_<collection>` for a dynamic page); their hook is `useCmsContext`. Every CMS provider shares that hook name, so the folder it is imported from says which collection it reads.
- The CMS context value: `items` (the collection's items), `currentItem` (a dynamic page's item, from `CmsPageProvider_<collection>`; inside a Repeater, read the entry through `renderItem`'s parameter, as [Repeater](repeater.md) says), `pagination` (`isLoading`, `loadMore`) and `emptyState`. A field is `<item>.fields.<fieldKey>.value`, `<fieldKey>` being the collection's field key (`title`, `image1`, …); an image field's value has the shape of the Image component's `image` prop, so it binds whole.
- Bind only keys the value's type lists: `<Provider>Value` in `node_modules/@origami-wrappers/<module>/<provider>/<Provider>.tsx`, or the provider's own type in `packages/site-code`:

  ```ts
  export type CmsProvider_ItemsValue = {
    items?: Array<{ fields: { title: { value?: string }; image: { value?: Image } } }>
    pagination?: { loadMore?: () => Promise<void>; isLoading?: boolean }
  }
  ```

  A value typed `{}` has no key, and `tsc` refuses every path on it; a value typed `any` takes any path, so take its keys from an export page that binds the same provider, the user, or the site's CMS, and do not invent them.
- A page can bind several providers; import a second provider's shared hook under its own local name (`useCmsContext as useCmsContext_1`), the way the export writes it.
- `WixCMS.CmsTemplateProvider$<Collection>` (hook `useCmsTemplate`) are the editor's design-time templates, showing no items in a preview; prefer the companion provider.
- An installed app's providers (Stores, Bookings, Events, Blog) bind the way the export's own pages bind them: copy the provider tags, hooks and keys from a page that uses them, such as the category and product pages. A tag can supply other contexts; its own value type can be empty.
- The export holds no Stores category ids (`CategoryByIdContextProvider`'s `categoryId`): list them in a Node script with `createClient({ modules: { categories }, auth: OAuthStrategy({ clientId }) }).categories.queryCategories({ treeReference: { appNamespace: '@wix/stores' } }).eq('visible', true).find()` (one page of results: follow `next()` while `hasNext()`), importing `createClient` and `OAuthStrategy` from `@wix/sdk`, `* as categories` from `@wix/auto_sdk_categories_categories`, and taking `clientId` from `VITE_WIX_CLIENT_ID` in `packages/site-app/.env`.

## No collection yet

When the site has no collection for the content, ask the user before creating one, then create it from the site root, with its items when there are any:

```bash
wix origami create-collection --id Testimonials --field quote:TEXT --field author:TEXT --items testimonials.json
```

The first `--field` is the display field. `--items` is a JSON file with an array of items to insert, each an object of field values. Anyone can read the collection; only admins can change it.

Then export the site again into the site folder: its `site-component-catalog.json` lists `companionApp.CmsProvider_<Collection>`, with hook `useCmsContext`, to bind to.

## The recipe

```jsx
import { ctx, fn, is, all, callback, textEnum, Remove } from '@wix/origami-runtime'
import { CmsProvider_Items, useCmsContext } from '@origami-wrappers/companionApp/cmsprovider_items'
import { media } from '@wix/sdk'
```

1. **Attach the provider.** Wrap exactly one element, the Page, Section or container that holds every bound element, in the provider tag; to give the value to two elements, wrap a container around them or give each its own tag. The tag takes the provider's own `data` props and no `id`, `className` or layout rule, and the element inside it keeps its place in the page tree.
2. **Bind a prop.** Write the builder as the whole value of a data prop or of an `elementProps` entry key: `heading={ctx('currentItem.fields.title.value', { from: useCmsContext, placeholder: 'Item' })}` on a dynamic page. `from` is the provider's hook; `placeholder` is the static value shown when the path has no value. When the `ctx()` sits inside `fn()`, the `fn()` takes it as its last argument: `fn(textToRichText, ctx('text', { from: useMyContext }), textEnum('p'), { placeholder: { id: 'dataItem-<id>', type: 'Builder.RichText', html: '<p>…</p>' } })`. A called context method keeps it in `ctx()`'s options, and the method gets no extra argument: `href={ctx('currentItem.getPageLink', { from: useCmsContext, placeholder: { href: '/x' } })(item.link)}`. An image placeholder keeps the `url: media.getCroppedImageUrl(…)` the export writes. Bind each prop once. A bound element has no `type` attribute, like any element ([write the instance](components.md#write-the-instance)).
3. **Transform a value.** `fn(imported, ctx(…), …)` calls a library function: `textToRichText` for a WRichText, `numberToText` for a number in a text prop, or a site-code function. Its arguments are bindings, entry fields, plain values, or typed values from `@wix/origami-runtime` (`textEnum('p')`, `email(…)`, `phone(…)`, `webUrl(…)`). A function's result has the type of the prop it fills: for a rich-text prop, the function returns text and `textToRichText` turns it into rich text, `richText={fn(textToRichText, fn(withYear, '© {year}'), textEnum('p'))}`; a site-code function that declares `richText` as its parameter and return type and is bound straight to `richText` fails the import ("property types do not match"). `is(ctx(…), value)` compares to a string or a boolean; `all(a, b)` is their AND.
4. **Show or remove by data.** `<Remove when={is(ctx('pagination.isLoading', { from: useCmsContext }), true)}>` around exactly one element removes it when the condition holds. `className={['<id>', {'wix-visibility-hidden': ctx('<boolean path>', { from: useCmsContext })}]}` hides it in place (`is(ctx(…), value)` when it compares a value) (`'wix-visibility-collapsed'` collapses it).
5. **Bind an event.** A context value that is a function binds an `on*` prop through `callback`, as an attribute, the way the export writes it: `onClick={callback(ctx('select', { from: useMyContext }), 'my-value')}`. Bound arguments follow the target, and the function receives them first, then the component's own.
6. **Repeat a list or a collection:** [Repeater](repeater.md).
7. Run `yarn lint` and `yarn tsc` ([validate](../playbooks/save-and-verify.md#validate-local-files)); the `bindings` rule reports a builder in the wrong place, a key bound twice, and a hook or function that is not imported. In `yarn dev` the items come from the site's Wix Data.

## Preserve existing bindings

- Keep exported builder calls, `className` arrays and their imports exactly as exported, placeholders included. To change a bound prop's static text, change its `placeholder`; write a plain literal only when the user asks to remove the binding.
- Keep a provider tag around what the export put in it, and a `<Remove when={…}>` with its condition; the local preview renders both the same way.
- When you delete a bound element, delete its `unmapped.json` entry too ([unmapped.json](components.md#unmappedjson)). Do not copy a bound element into a page outside its provider.

## What fails

| Symptom | Cause | Fix |
| --- | --- | --- |
| Import: "The context you try to bind to is not attached on the container or any of its ancestors" | A `ctx(…, { from: useX })` with no provider of `useX` around the element | Wrap the holding Section or container in the provider |
| Import: "`<MyContext>` wraps exactly one component element" | A provider tag around two or more elements | [Attach the provider](#the-recipe) |
| Import: "Import Origami global assets failed with HTTP 500" | A `ctx()` binding in the shared header, or a binding in the shared header or footer outside its provider tag | Bind that value on the page instead |
| `yarn lint` (`bindings`): an `on*` attribute such as `onLoadMore`, or an array or object `placeholder` | A lint false positive; the export writes these forms and the import accepts them | Keep them |
| Import refuses the page with the `type` error in [write the instance](components.md#write-the-instance) | A `type` attribute on an element | Remove it |
| Import: HTTP 500 on a bound page; export: `Missing user code component` | The provider's app is not installed on the site, or neither the catalog nor `packages/site-code` has the provider | Bind only to providers the catalog or `packages/site-code` lists |
| `yarn build` fails in `wix-import-media-validation` with "Cannot read properties of undefined (reading 'type')" | An Image whose `image` prop is a `ctx(…)` binding; the local build expects an object literal | Known local-build limit; the import accepts the binding, so report it and import |
