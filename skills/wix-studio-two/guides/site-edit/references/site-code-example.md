# Site code example

A one page section that uses all of the site code together:
- a context provider ([context provider guide](../../editor-react-component/references/context-provider.md)) gives a title and a list,
- a custom component ([custom component guide](../../editor-react-component/README.md)) shows them,
- a function library ([function library guide](../../editor-react-component/references/function-library.md)) formats each entry,
- and a repeater (./repeater.md) renders the list.

## The site code

Generate the three from `packages/site-code`, then change each as its guide says:

```bash
yarn wix generate --params '{"extensionType":"CONTEXT_PROVIDER","name":"my-context"}'
yarn wix generate --params '{"extensionType":"FUNCTION_LIBRARY","name":"my-functions"}'
yarn wix generate --params '{"extensionType":"EDITOR_REACT_COMPONENT","name":"my-component","description":"Shows a text."}'
```

| Folder in `packages/site-code/src/extensions/site/` | Gives the page, once changed |
| --- | --- |
| `contexts/my-context/` | `MyContext` and `useMyContext`, a value `{ title: string; items: Array<{ title: string }> }` (`items` declared as `arrayItems`) |
| `function-libraries/my-functions/` | `formatText(text)` |
| `components/my-component/` | `MyComponent`, with a `description` prop |

The generator registers each in `packages/site-code/src/extensions.ts`.

## The page

In `structure.jsx`, inside a Section's InternalContainer:

```jsx
import MyComponent from '@site/site-code/MyComponent'
import MyContext from '@site/site-code/myContext'
import { useMyContext } from '@site/site-code/myContext'
import { formatText } from '@site/site-code/myFunctions'
import { BoxContainer } from '@origami-wrappers/wixEditorElements/boxcontainer'
import { Repeater } from '@origami-wrappers/wixEditorElements/repeater'
import InternalContainer from '@wix/origami-system-components/InternalContainer'
import { ctx, fn } from '@wix/origami-runtime'

<MyContext>
    <BoxContainer className="comp-demo-group" children={
        <InternalContainer className="comp-demo-group-ic">
            <MyComponent className="comp-demo-title" description={ctx('title', { from: useMyContext })} />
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
        </InternalContainer>
    } />
</MyContext>
```

- One BoxContainer holds the title and the Repeater, so one provider tag ([attach the provider](bindings.md#the-recipe)) gives both the same instance.
- `comp-demo-group`, `comp-demo-group-ic`, `comp-demo-title`, `comp-demo-list`, `comp-demo-item` and `comp-demo-item-text` each have a `layout.css` rule ([Repeater](repeater.md)).
- Run `yarn build`, then `yarn lint` and `yarn tsc` ([validate](../playbooks/save-and-verify.md#validate-local-files)); `wix origami import-site` then uploads the site code and the page in one run. The page then shows the provider's title and one formatted line for each entry of its list.
