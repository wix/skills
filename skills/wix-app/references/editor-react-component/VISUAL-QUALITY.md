# Visual Quality

Use this reference for a component's default look: hierarchy, spacing, and
foreground/background contrast.

**Visual intent.** When the request specifies how the component should look —
mood, palette, layout style, or a reference — follow that direction; for code,
a design, or images the user supplies, follow `USER-SOURCES.md`. Otherwise choose a look for the subject, any style, and carry it through deliberately.

## Design Concept

Before writing CSS, decide in one sentence how the component should feel for
its subject. When themed, `BRANDED-COMPONENTS.md` says what the theme supplies.

### Quality Floor

Every component:

- Choices are designed controls, never bare browser inputs: unless a native
  dropdown is requested, style choices and fields to fit the design. A
  requested native control still takes the field role, spacing and focus treatment of the
  component's styling.
- Give the eye a clear place to start. A title is optional.
- Several components in one request: build each to this guide, one at a time,
  in its own folder with no shared helper files.
- A new component's defaults look finished: real names, figures and at least
  three items from the request's subject, never an empty list or "Item 1".
  Testimonials, reviews and team members get sample ones too: placeholder
  copy the owner replaces, not fake reviews. An empty view is a state, not
  the default. Edits keep the existing copy.
- Themed actions and colors follow `BRANDED-COMPONENTS.md`. Never derive a
  text-bearing fill from an arbitrary accent or its tint: its lightness is
  unknown. Selection shows by more than color: a label, icon or shape.
- Numbers that change in place use `font-variant-numeric: tabular-nums`, so
  they don't jitter.
- An icon that carries meaning for the subject (a service, feature or contact
  icon) is a `VectorArt` prop per `VECTOR-ART.md`, never inline SVG.
- Previous/next arrows are inline SVG in `currentColor`, not text characters.
  Their button keeps its `aria-label` (`ACCESSIBILITY.md`) and also holds a
  visually hidden, `aria-hidden` copy of it: a button with text gets the color
  setting that recolors the arrow (`--icon-*` there would move to the root,
  since previous/next render twice).
- A decorative text mark (a quote mark, an ornament, a symbol) is not text.
  It is an `aria-hidden` named `span` part (`PARTS.md`) whose font and size
  are chosen for its role, theme or not, with `line-height: 1` and no fixed
  height. Headings and body start from their theme token.
- Cards and open layouts are both choices; insets share a card's edges.
- Scale type and spacing to the composition and its width. `@container`
  styles only descendants: put the frame, padding and grid on an inner element.
- When the root carries the component's background or card, its padding and
  the frame sit on the root, so the owner can edit them; a container query then
  measures the width inside that padding. Otherwise both stay on
  the inner element.
- Text on a filled panel, muted details included, uses that panel's text
  color; a chip or avatar there inverts the pair instead of tinting it.

### Composition

These rules describe the initial width; reflow at narrow widths per
`OVERFLOW.md`.

- Form fields keep visible labels.
- A default action (a card's call to action, a form's submit) always renders
  at full strength: an `<a>` when it has a link, else a native `<button>` in
  the same style. An empty link never fades it or swaps it for a `<span>`; an
  action that is really unavailable renders a native `<button disabled>`, even
  when it has a link, since `<a>` ignores `disabled` (`DISABLED-INVALID.md`).
- A new component's `initialSize.width` fits the composition: a lone button 160–280px, a card
  or quote 340–420px, a form 400–520px, tabs, a list or an accordion
  560–720px, a grid, schedule or slider 980px or wider. Never keep the
  scaffold's 250px for anything with rows or fields.
- Make a grid's last row look intended.
- A single card or form uses its space deliberately; never invent a value or
  panel to fill it.
- A carousel's play/pause overlays the track's viewport
  (`ANIMATED-COMPONENTS.md`).
- Default copy matches the default images (`COMPONENT-CONTRACT.md` says what
  each pool image shows); text on a photo sits on a scrim that sets its contrast.
- Headings and labels fit their column without breaking inside a word;
  headings use `text-wrap: balance` and step down in a narrow column, and
  segments that do not fit stack. In a selectable row, move the price or
  secondary detail below the name before fixed padding and controls squeeze
  the copy. A page with no sideways scroll can still have an unusable layout.

### Interaction

Interaction and motion are open to any component and make it feel crafted,
where a hover color is the generated default. Anything that responds to the
visitor is an option, chosen for the subject and combined freely: content that
turns, lifts, unfolds, slides, layers, or follows the pointer or a drag. So it
works for everyone and stays editable, revealed content comes from props, opens
by tap and keyboard too, and is an editor state (`DESIGN-STATES.md` §6).
`transform` and `opacity` animate smoothest; honor `prefers-reduced-motion`.

### Surface and Depth

Surfaces and depth are open too: linear, radial or conic gradients and
layered backgrounds, soft or layered shadows, a glow as its own part, frosted
glass with `backdrop-filter`, blend modes on photos, and shapes such as pills,
arches or uneven corners. Two details keep them intact:

- A gradient goes in the `background` shorthand with its color layer last;
  split into `background-color` and `background-image`, the gradient is lost.
- A soft shadow uses a neutral color with alpha, such as
  `0 1px 2px rgb(0 0 0 / 8%), 0 16px 40px -12px rgb(0 0 0 / 18%)`; a theme
  color token is solid, so in `box-shadow` it gives a hard offset.

## Default Visual Quality

Create a clear hierarchy with techniques that fit the component, such as a defined surface, depth, type scale or weight, spacing, color,
imagery, motion or interaction states. Keep these minimums unless the request
or existing design provides better values:

- 16px or larger body text and 14px or larger labels
- at least 8px inside controls and 16px inside containers
- some separation when a card, panel, or control sits on a same-color surface:
  a fill, depth, a line, space or layout
- touch targets at least 44 by 44px and visible keyboard focus states

Theme tokens do not waive these minimums or contrast.

### Foreground and Background Ownership

Give text a surface it reads on: the root's, a card's, or a scrim on a photo. A root stays transparent only when its content has its own surfaces, or for an inline control meant to blend in.

- On a transparent themed root, the host page sets the background, so each text part sets a theme color (its role's, or an accent for short text), never a literal or inherited one. A component that owns its palette uses its own colors.
- Set the background and main text/icon color together on the same element. Any secondary text (captions, hints, icons) must still be readable against that same background.
- If an interactive state changes the background, set the foreground color in that state too. Don't assume a color inherited from a parent or from a previous state will still look right on the new background.
- In every default and interactive state, meet WCAG AA contrast: 4.5:1 for body text and 3:1 for large text and UI controls.

An owned palette may use any colors; the contrast relationship is the
contract, not the exact colors.

## Checklist

- [ ] Visual containers have deliberate hierarchy rather than bare scaffolding.
- [ ] The patterns fit the content, and the Quality Floor holds.
- [ ] Every explicit foreground has a known contrasting background; transparent
      themed components use theme colors.
