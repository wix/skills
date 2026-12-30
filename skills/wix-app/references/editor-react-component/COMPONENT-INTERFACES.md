# Component Interfaces

A declaration names the Wix interface a component implements and where each
interface field lives in it. The editor uses it to swap the component for
another implementer while keeping content, bindings and handlers. It is
edit-time data: no runtime change, never sent to the live site.

## When

- **New component (default).** After the extension is configured, check
  whether the finished component fits an interface. Declare one that fits;
  declare none otherwise. If the catalog cannot be read, skip the check; never
  fail the task over it.
- **A data key is added or changed.** Check in this order, and stop at the
  first that applies:
  1. No interface declared: check whether one fits now, and declare the most
     specific that fits (see Pick one).
  2. One declared: if a more specific one fits now (a child of the declared
     type), switch to it. If not, go to 3.
  3. Otherwise: map the new key to an optional field the declared interface
     offers, by type and not only by name.

  Always drop a mapping whose key no longer exists, and re-map or drop one
  whose key now has a type the field does not accept. If that leaves a required
  field without a fitting key, switch to the nearest ancestor (`ancestors` in
  the type's response) whose required fields are all still mapped, dropping
  mappings to fields it does not define, and remove `implementations` only if
  none is. If the catalog cannot be read, skip the check as above.
- **A request, or another design of a declared component, names an
  interface.** Use that one at this check. Add any required field the
  component lacks as a prop, then map it. If the definition cannot be read,
  say the swap compatibility could not be established.

`dataItemKey` must name a key in the generated manifest, so map after the
props exist.

## Read the interface

The catalog needs no auth. `-f` fails on an HTTP error and `-m 10` caps the
wait; a non-zero exit means the catalog cannot be read:

```bash
base=https://dev.wix.com/_api/editor-platform-component-interfaces-service/v1/interface-definitions
curl -sf -m 10 "$base?paging.limit=100"   # list; next page: add &paging.cursor=<pagingMetadata.cursors.next>
curl -sf -m 10 "$base/WixButton"          # one type
```

The list gives `interfaceDefinitions[]` (`type`, `description`, `extends`, own
`fields`) and the `typeTree`. One type gives `interfaceDefinition`, its
`ancestors` and the `typeTree`. A type's fields are its own plus every
ancestor's, each with `required` and `data.dataType`.

## Pick one

- A named interface: use that exact `type`.
- Otherwise shortlist by `description`, read the candidates, and take the most
  specific whose behavior the component supports and whose required fields it
  can supply. A child interface covers its ancestors. If none fits, declare
  none.
- One interface per component, on the root `editorElement` only.

## Map the fields

`fields` maps each interface field name (own and inherited) to where it lives:

```ts
implementations: [
  {
    interfaceType: 'WixButton',
    fields: {
      text: { dataItemKey: 'label' },
      link: { dataItemKey: 'link' },
      icon: { dataItemKey: 'badge' },
      onClick: { dataItemKey: 'onClick' },
    },
  },
],
```

- `dataItemKey` is a data key in the generated manifest, which comes from a
  prop in `<component-name>.props.ts`. Dots reach into nested objects, not
  into array items.
- Add `elementPath` (`.self.<part>`, prefix required) only when the key belongs
  to a declared inner element; omit it for the root.
- Map every required field, inherited ones included. The key must exist; its
  value may be empty. Then go through every optional field, own and inherited,
  and map each one the component can supply, so a swap loses as little as
  possible.
- The key's type must fit the field's type or a subtype of it (`typeTree`: a
  `richText` key fits `text`). Map a function field to a function prop whose
  leading parameters match the interface's, in order and event or type; extra
  trailing parameters are fine. Match `async` when the interface sets it, and
  declare no return type unless it accepts the interface's.
- Map content only. Leave chrome (arrows, separators) and secondary assets
  (a cover image) unmapped. A graphic the owner picks (a vector art prop such
  as `badge`) is content: map it to a vector art field that is still free,
  such as `icon`. If that field is already mapped, keep it and leave the new
  key unmapped.

An array field maps its items through `arrayItems`, keyed relative to one
item. The item interface is the field's `arrayItems.type`, and the
component's items must be objects:

```ts
items: {
  dataItemKey: 'tabs',
  arrayItems: {
    data: {
      items: {
        label: { dataItemKey: 'name' },
        content: { dataItemKey: 'content' },
      },
    },
  },
},
```

## Add and check it

Add it in `<component-name>.extension.ts` as `EDITOR-EXTENSION-CONFIGURATION.md`
shows, written as an inline array literal with plain string keys. After
`npx wix build && npx wix generate manifest`, find `implementations` under
`compData.editorReactComponent.editorElement` in the emitted manifest. Verify
each key, type, `elementPath` and item mapping against the component's data and
the definition. When save validation rejects the declaration, read the reason,
fix the extension, regenerate and save again.
