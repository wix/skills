# Context provider

A context provider is a React context in the site's companion app. Its tag gives a value to the components inside it, and their props read that value with `ctx()`.
Use one when several components, or a Repeater (see [Repeater](../../site-edit/references/repeater.md)), need the same data or state.

## Generate it

Without `packages/site-code/package.json`, get it as described in [Site code](../../site-edit/README.md#site-code). Then, from `packages/site-code`, signed in to the Wix CLI:

```bash
yarn wix generate --params '{"extensionType":"CONTEXT_PROVIDER","name":"my-context"}'
```

It writes `src/extensions/site/contexts/my-context/` and registers it in `src/extensions.ts`:

- `my-context.extension.ts`: the registration, with type `companionApp.myContext`. `context.items` lists every key of the value with its `dataType`, functions included (`dataType: 'function'`, with their `parameters`). `data` lists the provider's own props (`initialCount`), and `contextSpecifier.hook` names the hook. `dataType` is one of `text`, `number`, `booleanValue`, `richText`, `image`, `link`, `textEnum`, `function`, `data` or `arrayItems`.
- `my-context.tsx`: the provider (default export) and the hook (named export). The sample is a counter, `count` with `increment`, `decrement` and `setCount`, read through `useCounterContext`.

Read both, then make them yours:

1. Replace the sample value with the one the page needs, in `my-context.tsx` and in `context.items` together: every key a page binds is in `context.items`. Rename the hook in both places (`contextSpecifier.hook` and the export), for example to `useMyContext`.

A page imports it from `@site/site-code/<name>`, `<name>` being the part of `type` after `companionApp.` (see [Find the provider](../../site-edit/references/bindings.md#find-the-provider)).

A list for a Repeater (see [Repeater](../../site-edit/references/repeater.md)) is `arrayItems`, whose `item` lists the keys of one entry:

```ts
items: {
  dataType: 'arrayItems',
  displayName: 'Items',
  arrayItems: { item: { dataType: 'data', data: { items: { title: { dataType: 'text', displayName: 'Title' } } } } },
},
```

## Use it on a page

```jsx
import MyComponent from '@site/site-code/MyComponent'
import MyContext from '@site/site-code/myContext'
import { useMyContext } from '@site/site-code/myContext'
import { numberToText } from '@origami-wrappers/viewer_core_services/datatypeconversions'
import { ctx, fn } from '@wix/origami-runtime'

<MyContext initialCount={5}>
    <MyComponent className="comp-demo" description={fn(numberToText, ctx('count', { from: useMyContext }))} />
</MyContext>
```

The tag takes the provider's `data` props (`initialCount`). How the tag sits on the page and how each prop binds: [Bindings and context](../../site-edit/references/bindings.md).
