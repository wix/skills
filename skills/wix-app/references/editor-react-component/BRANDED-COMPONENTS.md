# Branded / Themed Components

Theme new components only when the request or host rules ask. Edits preserve
existing styling, `theme/` imports, color settings and manifest metadata. Keep
layout, scale, shape and imagery. `VISUAL-QUALITY.md` applies.

## Styling Scope

- Requested colors/fonts win only on the named elements; theme the rest.
  "Red buttons" get a red fill and keep the theme button.
- Unless theming is requested, supplied code keeps its palette, and so does
  a component whose subject needs a look of its own (below).
- Edits keep existing styling unless asked to change it.
- Brik tool imports keep the stylesheet the `wix-brik` skill writes.

## Theme and Character

The theme wires the component into the site: its type, colors, buttons and
surfaces, so the component changes with the site. It doesn't give the
component a character. The look and feel are the component's own: layout,
scale, shape, depth, imagery, motion, interaction and how it uses the palette.
Theme tokens poured into a flat box read as generated, because that box looks
the same whatever the subject.

Make design decisions that belong to the subject. When the request or subject
needs a look the theme can't give, like neon, a game or colors that carry
meaning, the palette and mood can be the component's own too, in literal
colors, or only on the part that needs them (a flag, a rise or a fall); font
families stay the theme's unless they clash. Only a basic action, like a
submit or a call to action,
keeps the theme button; any other control can take the component's look.

## Tokens by Role

| Part | Use | Never |
| --- | --- | --- |
| Section title (full-width section) | `heading-1..3` | — |
| Item title | a `heading-4..6` level that fits its scale | — |
| Body copy | `paragraph-1` | heading tokens |
| Meta, caption, eyebrow, hint | `paragraph-2` / `paragraph-3` | — |
| Primary action | complete `button-primary-*` set | — |
| Secondary action | complete `button-secondary-*` / `button-tertiary-*` set | — |
| Play/pause overlay | a bare icon in readable `--icon-color` | `button-*`, the action color |
| Card or panel surface | `box-primary-*`, or `box-secondary-*` with its border; depth from the design (`DESIGN-OPTIONS.md`) | the page background on both page and card |
| Divider between sections | `system-line-1/2-*` | — |
| Error, success, alert, disabled | `system-*-color` | — |

**Typography follows content role, not element tag.** An item title that
also toggles content keeps its title role. Preserve semantics, keyboard
behavior, focus and a 44px target.

A conventional action (a call to action, a submit) uses one button variant's
complete tokens, so it matches the site's buttons; a control designed for this
component (a toggle, a tile, a dial, a card that acts as a button) may have
its own look. Keep padding px; map sides and
corners to logical CSS for RTL.

## Color Roles

- **Root:** usually a surface the design picks for this subject, in a theme
  or own color. Leave it transparent only when its content sits on its own
  cards or panels: the page behind it is unknown.
- **Fills:** buttons and selected/open fills keep their theme background/ink
  pair. Never put text over an arbitrary accent or its tint. Focus uses
  readable ink; selection also has a label, icon or shape cue. `box-*` paint
  as themed. Derived tints may decorate non-text areas; photos take a
  scrim under text. Check contrast on the rendered surface.
- `accent-1..4`, `graphics-1/2` and `shade-*` may fill shapes, icons and
  decoration; short text only alongside a safe move (`DESIGN-OPTIONS.md`).

## Token Rules

Import tokens from `@wix/react-component-schema/theme-variables.module.css`
with `@value`; consume with `var()`.

- Never `var(--wst-*)`, a `var()` fallback or `@import`: use the `@value` alias.
- Import every token you use, `color-mix()` included.
- A box or button's `-background-image` and `-background-color` go in one
  `background`, image first; split into longhands, the theme's gradient is lost.
- Headings and body copy keep their role's full theme style: `font`, `color`,
  `letter-spacing` and `text-decoration-line` (token `-text-decoration`), each
  set on the part itself rather than inherited. Start from the role's `font`
  token, not a wrapper's; weight, style and size may change on top of it
  (bold, italic, a large figure) for emphasis or scale, and the family stays
  the theme's unless the look needs its own. Overrides detach a part from its
  theme style; use them where they show.
- Other text (a label, eyebrow, price, number, badge or caption) is a design
  choice: keep the theme styles that suit it, such as its role's font, and
  change the rest (color, weight, case, size), or give it its own.
- Inside a filled box/button, text uses its contrasting theme ink.
- Never pair `wst-links-and-actions-color` with `wst-base-2-color` as button
  colors.

**Text:** `wst-heading-1..6-` and `wst-paragraph-1..3-` `font`, `-color`, `-letter-spacing`, `-text-decoration`

**Surfaces:** `wst-primary-background-color`, `wst-secondary-background-color`, `wst-base-1/2-color`, `wst-shade-1/2/3-color`

**Brand:** `wst-accent-1/2/3/4-color`, `wst-links-and-actions-color`, `wst-graphics-1/2-color`

**Buttons** (`primary`, `secondary`, `tertiary`): `wst-button-<variant>-font`, `-color`, `-background-color`, `-background-image`, `-border-<side>-color/width/style`, `-border-<corner>-radius`, `-box-shadow`, `-text-transform`, `-letter-spacing`

**Boxes** (`primary`, `secondary`): `wst-box-<variant>-background-color`, `-background-image`, `-border-<side>-color/width/style`, `-border-<corner>-radius`, `-box-shadow`

**Lines:** `wst-system-line-1/2-color`, `wst-system-line-1/2-width`

**Status:** `wst-system-success/error/alert/disabled-color`

## Example

Use theme tokens directly. Keep named-part styling controls; no universal color-picker preset or extension overrides but the play/pause trim.

```css
@value wst-box-primary-background-color, wst-box-primary-background-image, wst-box-primary-box-shadow, wst-box-primary-border-top-left-radius, wst-box-primary-border-top-right-radius, wst-box-primary-border-bottom-right-radius, wst-box-primary-border-bottom-left-radius, wst-heading-6-font, wst-heading-6-color, wst-heading-6-letter-spacing, wst-heading-6-text-decoration, wst-paragraph-2-font, wst-paragraph-2-color, wst-paragraph-2-letter-spacing, wst-paragraph-2-text-decoration, wst-button-secondary-font, wst-button-secondary-color, wst-button-secondary-background-color, wst-button-secondary-background-image, wst-button-secondary-box-shadow, wst-button-secondary-text-transform, wst-button-secondary-letter-spacing, wst-button-secondary-border-top-width, wst-button-secondary-border-right-width, wst-button-secondary-border-bottom-width, wst-button-secondary-border-left-width, wst-button-secondary-border-top-style, wst-button-secondary-border-right-style, wst-button-secondary-border-bottom-style, wst-button-secondary-border-left-style, wst-button-secondary-border-top-color, wst-button-secondary-border-right-color, wst-button-secondary-border-bottom-color, wst-button-secondary-border-left-color, wst-button-secondary-border-top-left-radius, wst-button-secondary-border-top-right-radius, wst-button-secondary-border-bottom-right-radius, wst-button-secondary-border-bottom-left-radius from "@wix/react-component-schema/theme-variables.module.css";

.card {
  background: var(wst-box-primary-background-image) var(wst-box-primary-background-color);
  border-start-start-radius: var(wst-box-primary-border-top-left-radius);
  border-start-end-radius: var(wst-box-primary-border-top-right-radius);
  border-end-end-radius: var(wst-box-primary-border-bottom-right-radius);
  border-end-start-radius: var(wst-box-primary-border-bottom-left-radius);
  box-shadow: var(wst-box-primary-box-shadow);
}
.title   { font: var(wst-heading-6-font); color: var(wst-heading-6-color); letter-spacing: var(wst-heading-6-letter-spacing); text-decoration-line: var(wst-heading-6-text-decoration); }
.index, .meta { font: var(wst-paragraph-2-font); color: var(wst-paragraph-2-color); letter-spacing: var(wst-paragraph-2-letter-spacing); text-decoration-line: var(wst-paragraph-2-text-decoration); }
.control {
  font: var(wst-button-secondary-font);
  color: var(wst-button-secondary-color);
  background: var(wst-button-secondary-background-image) var(wst-button-secondary-background-color);
  box-shadow: var(wst-button-secondary-box-shadow);
  text-transform: var(wst-button-secondary-text-transform);
  letter-spacing: var(wst-button-secondary-letter-spacing);
  border-block-start: var(wst-button-secondary-border-top-width) var(wst-button-secondary-border-top-style) var(wst-button-secondary-border-top-color);
  border-block-end: var(wst-button-secondary-border-bottom-width) var(wst-button-secondary-border-bottom-style) var(wst-button-secondary-border-bottom-color);
  border-inline-start: var(wst-button-secondary-border-left-width) var(wst-button-secondary-border-left-style) var(wst-button-secondary-border-left-color);
  border-inline-end: var(wst-button-secondary-border-right-width) var(wst-button-secondary-border-right-style) var(wst-button-secondary-border-right-color);
  border-start-start-radius: var(wst-button-secondary-border-top-left-radius);
  border-start-end-radius: var(wst-button-secondary-border-top-right-radius);
  border-end-end-radius: var(wst-button-secondary-border-bottom-right-radius);
  border-end-start-radius: var(wst-button-secondary-border-bottom-left-radius);
  min-inline-size: 44px;
  min-block-size: 44px;
  padding: 8px 16px;
}
```

## Checklist

- [ ] Conventional actions use a complete button variant; interactive item titles keep title styling.
- [ ] Headings and body keep their theme style; other text reads on its surface.
- [ ] Theme fill/ink pairs stay together; all states retain readable text and cues.
