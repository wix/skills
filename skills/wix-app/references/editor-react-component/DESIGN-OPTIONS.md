# Design Options

Use this before writing a component's CSS. `VISUAL-QUALITY.md` is the floor
every component meets; this is the design built on it. In a themed component
the palette here is theme tokens (`BRANDED-COMPONENTS.md`). You see token
names, not their values: an accent may be black, pale or the card's own
color. Moves that work with any value are safe: a fill pair, scale, depth,
layout, an accent on a large area. An accent on small text or as a tint is a
gamble: use one only alongside a safe move, so the design holds if the
gamble fails. An accent as an edge (a border, outline or hard offset shadow)
fails either way: thin it may vanish, thick it may be a heavy black frame.
An unthemed component, or a part whose subject has its own colors, uses its
own.

## How to Design

A request that sets the look (plain, a mood, a palette, a reference) is the
design; supplied code, designs or images follow `USER-SOURCES.md`. Otherwise
the design is yours, and a design left unchosen drifts to the same safe look
for every subject. Owners remove a glow in seconds but rarely add one.

1. **Plan before you build.** Design the component before writing code.
   Aim for the best component of its kind, not just one that works. Write
   the plan as the note atop the `.module.css`:

   ```css
   /* Purpose: what this site's visitors do with it, and what the best
        examples of this kind do well.
      Feel: how it should look and feel for this subject and site, and what
        makes it high-end.
      Design moves: what leads and what sets it apart; the moves for this
        subject (from Options) and the part each goes on.
      Interaction: how it answers each action, and how it behaves in each
        state and at each size.
      Editing: what the owner will want to change: the parts they style, the
        content and behavior they set, the layout they vary. */
   ```

   Lead with what matters most (a featured plan, a key number, the newest
   item); for peers (features, team members, equal steps) the title leads. Include the parts an expert would ship for this subject,
   from data the component has. Flat, or no color past text and background,
   only when the request asks for plain. If the request leaves a real product
   choice open, pick what fits best and say so in the reply.
2. **Check the note** against Generic Tells. Where it lands on one, change
   that choice.
3. **Build what the note says**, each option on the part it names.
4. **Review** the build against the plan (Review Pass) and fix what fails.

## Options

Combine several; one alone, like a shadow on every card, reads as a template. Tune each (angle, corner, stops, strength) to the subject, and vary
them from the components already in the project (their plan notes say what
they used).

- **Color:** accents, graphics colors, shades and the secondary background,
  not just the button, on decoration with no text on it: a band, a tile
  behind a photo or icon, a ring, a glow, a gradient stop. Text stays on a
  readable pair (`BRANDED-COMPONENTS.md` Color Roles). Two roles can share a
  value (an accent and the text, a card fill and the page), so spread color
  over two or more accents and set cards apart from the page by depth or a
  fill pair, not by an edge.
- **Data color:** color that carries meaning (a temperature, a rise or a
  fall, a level) follows it, in or outside the theme: cool to warm for
  temperature, one color for up and another for down. Use literal colors on
  a part with no text on it (a bar, a dot, a scale), so the panel can edit
  them.
- **Surface:** solid fills; linear, radial or conic gradients; layers in one
  `background`. Light is optional; when planned, it goes on the lead (a
  featured card, the main panel), not only a small mark, with the rest plain.
  A lit panel layers an accent fading to `transparent` over its fill:
  `background: radial-gradient(circle at 0 0, var(wst-accent-1-color),
  transparent 55%), var(wst-button-primary-background-color)`; the light is a
  different token from the fill, and text uses the fill's pair. A preset's
  `background-image` token is usually `none`, not the planned light. A small
  tile or ring takes a solid fill or two palette colors. Glass: a faint
  neutral fill over a photo or gradient, with `backdrop-filter: blur()`.
- **Depth:** a soft shadow uses a neutral color with alpha: a tight drop plus a wide blur, such as
  `0 1px 2px rgb(0 0 0 / 8%), 0 16px 40px -12px rgb(0 0 0 / 18%)`, deeper on
  the lead. A theme token is solid, so in `box-shadow` it gives a hard offset,
  an edge. Colored light is a glow: its own part behind the lead, an accent fading to
  `transparent`, with a declared `opacity` for its strength. Also
  an inner shadow and layers: a card over an offset panel in a fill, a photo
  or badge breaking past its card's edge.
- **Blend:** a photo in `multiply` or `luminosity` blend on a wrapper filled
  with a palette color takes on that color; `screen` lights it. Give the root
  `isolation: isolate`; keep blend off text.
- **Shape:** a different radius per corner, pills, circles, arches, dividers,
  offset or asymmetric grids, a featured item that spans.
- **Type:** a role per text (display, heading, body, label) with clear steps
  between them, a display-size number or heading (a display figure may go
  past the token sizes, `BRANDED-COMPONENTS.md` Token Rules), letter spacing
  and case.
  A component as wide as a section titles itself like the site's sections
  (`heading-1..3`), not like a card.
- **Imagery:** icons in tiles or rings, photos in masks or rings, default
  images (`DEFAULT-IMAGES.md`), a small mark leading each item of a list.
- **Data:** show values, not only print them: a value within a range as a
  bar or scale, a series as a chart or sparkline, a condition or category as
  an icon (`VISUAL-QUALITY.md`), the current or next item as the lead.
- **Motion:** use it where it helps, from hover and focus on interactive
  parts (`DESIGN-STATES.md`) to motion that is the component itself (a
  carousel, a flip countdown, a reveal). Revealed content comes from props,
  opens by tap and keyboard too, and is an editor state (`DESIGN-STATES.md`
  §6). Content stays readable
  without it, and reduced motion drops the movement.

## Generic Tells

These appear whatever the subject, so visitors read them as a template. Each
is fine as one move in a design; it is a tell when it is the whole design:

- Little or no palette color: only background and text tokens, or color on
  the button alone.
- The same filled card with a hairline border, repeated for every item.
- Nothing shows the eye where to start: no lead item, or for peers no title
  that leads.
- A colored stripe on a card's edge, of any width.
- A line under every row.
- A text-only section: no number, mark, icon, image or badge.
- Values printed as text where a bar, scale, chart or icon would show them.
- The same moves as another component in the project: read their plan
  notes atop each `.module.css`; you remember nothing from earlier runs.

## Keep It Editable

The owner restyles the design in the Design panel, so where a style lives
decides whether they can change it:

- A decoration with its own paint (a glow, band, tile, ring or large mark) is
  a named part (`PARTS.md`); a non-part's colors, borders and shadows are
  dropped.
- Write each style as one declaration on its part's own rule. A gradient goes
  in the `background` shorthand with its color layer last; split into
  `background-color` and `background-image`, the editor drops the gradient.
- A photo part (`img`, `video`) has no fill; a tile behind it is its wrapper.
- A lead item is a design state (`DESIGN-STATES.md`): each part that changes
  in it carries its own `<part>--featured` class from the data, styled on its
  own rule. A plain `.featured` class has no control and pins the item's look.
  A list of items gets the flag even when the request names no featured one;
  for peers it starts off.
- A part's `opacity` and `backdrop-filter` get a control only when declared
  in the extension (`EDITOR-EXTENSION-CONFIGURATION.md`).

## Review Pass

After `validate`, open `<name>--defaults.png` and
`<name>--narrow-320-x-auto.png` in the newest
`/tmp/codegen-site-component-check/run-*/<name>/` if there. Their colors
are stand-ins: judge layout, scale and spacing. Then read the CSS next to
the note. Fix every no, or say why the request justifies it:

- Is every move in the note in the CSS, on the part it names, and is
  nothing in the CSS a move the note did not plan?
- Does it land on any Generic Tell? Check the rules, not your memory of
  them: a border, outline or hard offset shadow in an accent token is a
  stripe or frame whose weight you cannot see; a bottom border on a
  repeated item is a line under every row.
- Does the palette reach past text, background and the button?
- Does the eye land on the lead first (for peers, the title)? Is it set
  apart by something that shows on any theme: a different fill pair, a
  gradient from an accent, scale, not a thicker or colored edge?
- Is there light or depth where the note planned it? Is a planned gradient
  written out, not left to a theme token?
- Does color that carries meaning (a rise or fall, a temperature) follow it?
- Is there a clear step in scale?
- Is the spacing on a rhythm: one gap between like items, larger between
  groups?
- Are the controls quiet: filters, arrows and secondary actions smaller and
  calmer than the content and its main action?
- Do the interactive parts answer hover and focus with more than a color swap?
- Is the design specific to this subject, not one that would fit any?

Add a `Review:` line to the note naming each design change you made and the
question that caught it (not layout fixes), or, when nothing failed, the
check that came closest; repeat it in the final reply. A line that restates
the plan shows no review ran, and the safe draft ships.
