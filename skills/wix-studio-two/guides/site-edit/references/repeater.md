# Repeater

A Repeater renders one template for each entry of a list. Bind its `items` to a list in a context, and write the template once, as a function of the entry.

## Repeat a list

```jsx
import MyComponent from '@site/site-code/MyComponent'
import MyContext from '@site/site-code/myContext'
import { useMyContext } from '@site/site-code/myContext'
import { formatText } from '@site/site-code/myFunctions'
import { Repeater } from '@origami-wrappers/wixEditorElements/repeater'
import InternalContainer from '@wix/origami-system-components/InternalContainer'
import { ctx, fn } from '@wix/origami-runtime'

<MyContext>
    <Repeater
        id="comp-demo-list"
        className="comp-demo-list"
        items={ctx('items', { from: useMyContext })}
        renderItem={item => (
            <InternalContainer className="comp-demo-item">
                <MyComponent className="comp-demo-item-text" description={fn(formatText, item.title)} />
            </InternalContainer>
        )}
    />
</MyContext>
```

- `renderItem` is an arrow function that returns one element and takes the entry as its first parameter. Inside it, read the entry directly (`item.title`), not through `ctx()`; here the function library's `formatText` formats it (see [function library guide](../../editor-react-component/references/function-library.md)).
- Wrap an installed app's entry in its item provider and read it with that provider's hook, the way the export's own list pages do.
- The template is one InternalContainer, a Grid and never a Stack: put a Stack on the InternalContainer of a BoxContainer inside it. Every element in it has its own `className` and `layout.css` rule, written once for all the entries.
- Give the Repeater a preset only as its contract's `PRESET_NAMES` offers ([presets](components.md#presets)).
- The list comes from a context provider (see [context provider guide](../../editor-react-component/references/context-provider.md)) whose `context.items` declares it as `arrayItems`, a CMS provider (below), or an installed app's provider ([bindings](bindings.md#find-the-provider)).

## Repeat a CMS collection

A collection's provider is `companionApp.CmsProvider_<collection>` ([find it](bindings.md#find-the-provider)). Its entries are `items`, and a field is `item.fields.<key>.value`. Bind the pagination too, and give the empty state:

```jsx
import { CmsProvider_Items } from '@origami-wrappers/companionApp/cmsprovider_items'
import { useCmsContext } from '@origami-wrappers/companionApp/cmsprovider_items'
import { Repeater } from '@origami-wrappers/wixEditorElements/repeater'
import { Image } from '@origami-wrappers/wixEditorElements/image'
import { WRichText } from '@origami-wrappers/wixEditorElements/wrichtext'
import InternalContainer from '@wix/origami-system-components/InternalContainer'
import { textToRichText } from '@origami-wrappers/viewer_core_services/datatypeconversions'
import { callback, ctx, fn, textEnum } from '@wix/origami-runtime'

<CmsProvider_Items>
    <Repeater
        id="comp-demo-list"
        className="comp-demo-list"
        items={ctx('items', { from: useCmsContext, placeholder: ['#a', '#b', '#c'] })}
        isLoading={ctx('pagination.isLoading', { from: useCmsContext })}
        onLoadMore={callback(ctx('pagination.loadMore', { from: useCmsContext }))}
        renderItem={item => (
            <InternalContainer className="comp-demo-item">
                <Image
                    id="comp-demo-item-image"
                    className="comp-demo-item-image"
                    displayMode={'fill'}
                    image={item.fields.image.value ?? { name: 'Image', uri: '11062b_….jpg', width: 1000, height: 1000, alt: 'Image', type: 'Builder.Image' }}
                />
                <WRichText
                    id="comp-demo-item-title"
                    className="comp-demo-item-title"
                    richText={fn(textToRichText, item.fields.title.value, textEnum('p'), {
                        placeholder: { id: 'dataItem-demo-item-title', type: 'Builder.RichText', html: '<p>Title</p>' },
                    })}
                />
            </InternalContainer>
        )}
        emptyStateContent={
            <InternalContainer className="comp-demo-empty">
                <WRichText className="comp-demo-empty-text" richText={{ id: 'dataItem-demo-empty', type: 'Builder.RichText', html: '<p>No items to display</p>' }} />
            </InternalContainer>
        }
    />
</CmsProvider_Items>
```

- This is the form the export writes. `placeholder: ['#a', '#b', '#c']` are the entries the editor shows before the data loads.
- The Image reads its field, and keeps the static `image` data the export stores after `??`. Write a read of the entry with stored data only as `attr={item.… ?? data}`, with the data a literal.
- A method of the entry with stored data is `fn()`'s function, its arguments next and the data last: `link={fn(item.getPageLink, { target: '_self', href: '…' }, { placeholder: { target: '_self', href: '…' } })}`. A context method keeps it as `placeholder` in `ctx()`'s options: `href={ctx('currentItem.getPageLink', { from: useProductContext, placeholder: '/fallback' })(item.link)}`. The prop shows the data when the method returns nothing or throws. Keep it as exported.
- To open each entry's own dynamic page, `pages/<prefix>/[<slug>]`, link its router prefix with the page's role from `pageRoles` in its `route.json`: `fn(item.getPageLink, { href: '/<prefix>', pageRole: '<role>' }, …)`. The import refuses a static page there, such as `/`. Import a new dynamic page first, then add the link.
- A field exists in the collection only if the provider's `<Provider>Value` type lists it ([find it](bindings.md#find-the-provider)). `yarn build` and `yarn lint` do not report a wrong key; it throws when the page renders.
- `emptyStateContent` shows when the collection has no items.
