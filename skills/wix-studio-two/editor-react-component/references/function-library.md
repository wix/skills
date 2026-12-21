# Function library

A function library is a set of plain functions in the site's companion app. A prop calls one with `fn()` to turn a value, such as a context value or a Repeater entry's field, into the value the prop needs.
Use one when a prop needs a value computed, formatted or converted, and no installed library does it: `site-component-catalog.json` lists the installed ones under `entries.functionLibraries` (for example `viewer_core_services.dataTypeConversions`, with `textToRichText` and `numberToText`), and their names and signatures are in `node_modules/@origami-wrappers/<module>/<library>/definition.ts` (`<library>` lowercased).

## Generate it

Without `packages/site-code/package.json`, get it as [Site code](../../wix-site-edit/SKILL.md#site-code) says. Then, from `packages/site-code`, signed in to the Wix CLI:

```bash
yarn wix generate --params '{"extensionType":"FUNCTION_LIBRARY","name":"my-functions"}'
```

It writes `src/extensions/site/function-libraries/my-functions/` and registers it in `src/extensions.ts`:

- `my-functions.extension.ts`: the registration, with type `companionApp.myFunctions`. `functions` describes each function: its `parameters` (an `optional` one last) and `returns`, each with a `dataType`.
- `my-functions.ts`: one named export for each key of `functions`. The sample is `formatPrice(amount, currencySymbol = '$')`.

Read both, then make them yours:

1. Replace the sample with your functions, in `my-functions.ts` and in `functions` together.

A page imports it from `@site/site-code/<name>`, `<name>` being the part of `type` after `companionApp.` ([Bindings and context](../../wix-site-edit/references/bindings.md#find-the-provider)).

## Use it on a page

Import each function by name, and pass it to `fn()` with its arguments:

```jsx
import MyComponent from '@site/site-code/MyComponent'
import MyContext from '@site/site-code/myContext'
import { useMyContext } from '@site/site-code/myContext'
import { formatPrice } from '@site/site-code/myFunctions'
import { ctx, fn } from '@wix/origami-runtime'

<MyContext>
    <MyComponent className="comp-demo" description={fn(formatPrice, ctx('count', { from: useMyContext }))} />
</MyContext>
```

Where to import an installed library from, what a function returns for a rich-text prop, and the rest of `fn()`: [Bindings and context](../../wix-site-edit/references/bindings.md).
