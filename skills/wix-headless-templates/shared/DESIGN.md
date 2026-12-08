# Design floor: every solution, every surface you author

**A fallback, not an override.** These rules fill the gap when the user gave no design
direction. The moment the brief specifies a palette, a mood, a reference, their intent wins.
Two exceptions hold regardless: the contrast floor below, and the anti-genericism intent:
derive the look from *this* brand even when the user supplied the inputs.

The floor is the same however the pages are made: the shipped Astro project, pages written by
hand on the modules, a site that another host serves. Pages the user brought keep their look.

## The tokens

The look is a set of named values, defined once, that every surface reads: the colors
(background, foreground, primary, secondary, muted text, border, error), the corner radii and
the fonts. Where they live depends on how the pages are made:

- **The shipped project:** the `@theme` block of `styles/global.css`. Its comments name each
  token. The control radius is `--radius-control` (the class `rounded-control`) and the error
  color is `--color-destructive` (`text-destructive`).
- **Pages written by hand:** custom properties in the one stylesheet the pages share.

Choosing the values:

- **Polarity is argued from the business.** Light is not "cheap" (wellness and food usually
  read better light), and dark is not the default for "premium".
- **Palette:** one dominant hue and accents from adjacent hues (an arc of about 30°), two to
  four colors in all.
- **Contrast:** every background and foreground pair you set meets WCAG 4.5:1, or 3:1 for text
  of 24px and larger.
- **Type:** body copy is never below 16px, with a line height of 1.5.

## The surfaces

- **Full-bleed, not boxed.** Don't wrap pages in a narrow centered column around everything.
  Design for the viewport; use peripheral space intentionally.
- **One primary CTA per page**, worded to the page's actual action ("Add to Cart",
  "Book a Table", "Reserve Your Spot"), never "Submit" / "Click here" / "Learn more" as the
  hero action.
- **Icons render bare on the surface:** no circle, square or pill shell behind nav or card
  glyphs.
- **A card that shows a thing is a link to that thing.** A featured product, dish, service,
  post or event on the home page leads to its own page, or to its place on the listing when the
  solution has no item pages (an anchor on the menu page for a dish). A card with a title, image
  and price and nothing to click is a dead end, not a design choice.
- **Corner shape is a token, never set per element.** Buttons, chips, labels and steppers read
  one control radius: `9999px` is the pill, `0` is square. Cards and fields read the radius
  scale. Controls you write read the same tokens as the ones that ship, so they move together;
  shipped markup is restyled through the tokens, not patched. Only genuine circles (avatars,
  swatches, dots) are fully round.
- **Error text reads the error color token**, never a color picked on the spot. Set it with the
  palette so it keeps 4.5:1 on the background.
- **No emojis** in UI copy, headings, or empty states (unless the brief itself asks for
  them).
- **Vary the look across projects.** Repeating the same palette or layout on unrelated brands
  is a failure mode, not a shortcut: two sites with the same solution and different briefs
  should look nothing alike.

This constrains the *how*, not the *what*: the brief and the solution decide what the pages
are, and the playbook of the solution decides which surfaces exist (`INSTRUCTIONS.md` for the
shipped project, `static.md` for pages written by hand).
