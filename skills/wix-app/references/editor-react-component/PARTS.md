# Named Parts and Root Election

Use this reference to choose the component root and decide which inner elements
receive independent editor controls.

## Elect the Root First

The root is always the component's editor element. It carries the unprefixed
`'<component-name>'` global class and receives top-level `id`, `className`,
`direction`, and `a11y`. It never has an `elementProps` entry.

- If the component reduces to one meaningful control, link, media surface, or
  list, make that semantic element the root.
- Add a wrapper root only when it lays out multiple sibling parts, owns
  sizing/scrolling/clipping, or hosts a root-level prop-triggered state.
- Do not add a wrapper solely to hold root props or position decoration.
- If an inner part name stutters (`confetti-button-button`), the real semantic
  element probably should have been the root.

## Identify Named Inner Parts

A named inner part is an element whose styling or data/content a site owner
would plausibly control independently in the editor. It receives:

- one prefixed global class: `'<component-name>-<part-name>'`
- one CSS Module class
- one matching `elementProps` entry, keyed by the camelCase of its global class
  and spread onto the element. Declare `a11y` on the entry only when the part
  reads `ariaLabel`, and destructure it out before spreading (see
  `ACCESSIBILITY.md`)

Apply this filter to every candidate:

- A state or variant (`selected`, `active`, `checked`, `disabled`) is not a
  separate part. Implement it as a prefixed design-state modifier on the
  affected part.
- An inner element that carries a design-state class is a named part, even if it
  would be a layout wrapper or parent-owned child: give it a global base class
  and an `elementProps` entry. The root keeps its own rules.
- A hidden and shown version of the same element is one part, not two.
- A grouping or layout-only wrapper is not a part. A wrapper that isn't
  visually transparent is no longer layout-only — promote it to a named part.
- A decoration or control piece with its own visible styling (an accent
  bar, a glow layer, an icon tile or ring, a slider grip, a frame, a large
  mark) is a named part: parts keep their gradients, shadows and borders, and
  the owner can design or remove it. Otherwise it paints from its part, as
  below.
- The manifest drops a non-part's own colors, borders and shadows, and every
  pseudo-element rule. In new CSS, a non-part or pseudo-element paints only
  `currentColor` from a text part or button, or a `--*-color` declared only on
  the root or on the one part that uses it, each used whole in one color
  longhand (`color`, `background-color`, `fill`, `stroke`,
  `border-bottom-color`; never a shorthand or `border-block-*`) so it gets a
  color picker (photo scrims and `forced-colors` rules aside); ported user code
  keeps its own. Item dividers are a border on the item part, not on wrappers.
  A part's own border names its width, style and a literal or `wst-…` color
  in one `border-*` shorthand, never `currentColor` or a separate
  `border-*-color`, so the owner can recolor it; never a `color-mix()`
  color, which the panel can't recolor yet.
  A non-part takes its font from its part too; a decoration with its own font
  or size, like a large quote mark, is a named `span` part.
- A part gets text settings for text placed directly in it (a `button` for
  any text inside it); `h1`–`h6`, `p`, `span`, `li`, `a` and `label` always
  have them. Fill, border, padding and radius need a box tag such as `div`,
  `section`, `summary` or `li`, or an explicit block, flex or inline-flex
  `display` on any other part. Put each visible text, including a counter,
  directly in its own part, never in an unnamed `p` or `span` inside one, and
  give a filled badge or link-button such a `display`. Slots and rich text stay
  as they are.
- A static child whose styling and data are fully owned by its parent is not a
  part. For example, an image whose source and appearance both belong to its
  carousel slide can remain module-class-only.
- An inner interactive element (`button`, `summary`, `a`, `input`, and
  equivalent semantic controls) is a named part because it has an independent
  interaction and styling surface.
- Positional duplicates such as previous/next buttons are one part when they
  share the same semantic editor surface and the same nearest containing part
  (the root counts). Distinguish position with data or a module-only helper
  class, not separate part names.
- A part name belongs to one place in the part tree. The manifest nests each
  part under the nearest part that contains it, and manifest generation or the
  save fails (see `MANIFEST-ERRORS.md`) when one global class
  lands in two places: beside a parent part and inside it, at two depths, or
  inside two different parents. Give a copy inside another part its own name,
  prefixed with that part (`tour-card-summary` inside `tour-card`, not a second
  `tour-summary`), and give it its own `elementProps` key and state classes. A
  helper or sub-component that builds the class from a fixed name does not
  change this; pass the prefixed name in. Repeated list items are one place,
  so every item reuses the same part names.

## Keep Every Part Mounted

The manifest is generated from a single server-side render of the component
with mock props. Effects do not run and `useState` keeps its initial value, so
markup that is not mounted in that render, and the CSS that styles it, never
reaches the manifest. The source is not changed afterwards: write it so every
part is mounted regardless of state.

- Mount every phase (loading, error, empty, question, result) and hide the
  inactive ones with the `hidden` attribute. Never write
  `phase === 'x' && <Part />`. Give a `hidden` element no author `display`
  rule: it would override `hidden`.
- While data is missing, render one static placeholder item inside a hidden
  wrapper so the item parts exist. It is never visible.
- Render an optional item part (a badge, a tag, an icon) in every item and hide
  it with `hidden` when its value is empty, on a transparent wrapper if the
  part sets a `display`: the manifest keeps only the last repeated item's
  children and may render mock props, so a conditional part disappears.
- Mutually exclusive messages (loading, error, empty) are one part whose text
  switches by phase, not several parts with the same name.
- A modifier toggled by state (`correct`, `incorrect`) is a design state; see
  `DESIGN-STATES.md`.

```tsx
const item = current ?? placeholderItem; // placeholder shows only while hidden

<div hidden={phase !== 'question'}>
  <h3
    {...elementProps?.quizQuestion}
    className={clsx('quiz-question', styles.question, elementProps?.quizQuestion?.className)}
  >
    {item.question}
  </h3>
</div>
```

After generating the manifest, confirm that its `elements` include every
intended named part, that no `selector` appears at more than one path in the
tree (the root's included), and that each `elementProps.<key>` read in code
equals the camelCase of that part's global class.

## Sanity Check

For each candidate, ask:

> Would the controls for this element be a strict subset of its parent's controls?

If yes, remove the part, unless it carries a state class or its own paint (a
decoration part). Then check the root in reverse: if it has one child part
and no independent surface, remove the wrapper and promote the child.

## Checklist

- [ ] The root is the component's best semantic element.
- [ ] The root has no `elementProps` entry or duplicate prefixed part class.
- [ ] Each inner part offers independent data or styling control.
- [ ] Every named inner part has global/module classes and `elementProps` wiring.
- [ ] Each part name sits in one place in the part tree; a copy inside another
      part has its own name.
- [ ] States and positional variants are not extra parts. A wrapper is a part
      only if it has its own surface or carries a state class; a decoration
      with visible styling is one.
