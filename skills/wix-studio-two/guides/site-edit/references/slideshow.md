# Slideshow

Write a Slideshow (`wixEditorElements.Slideshow`) with the base preset and an arrow icon, and place its arrows and dots with custom enum properties on the instance. It shows one slide at a time, with arrows and dots to move between them.

## Arrows

- Set `--preset: base` on the instance's rule, `.<class> { --preset: base; }`. The preset hides the arrows' text labels.
- Give the arrows one icon, pointing to the next slide; the preset mirrors it for the previous button:
  ```jsx
  elementProps={{ navigationButtons: { elementProps: { animatedIcon: { svg: svg(…) } } } }}
  ```
  with the `svg(…)` value written as [vector art data](components.md#write-the-instance). With no icon, the Slideshow draws no arrows.
- Style the arrows on `.<class> .button.slideshow-navigation-buttons`, a Button ([inner parts](components.md#inner-parts)).

## Dots

- Style the dots on `.<class> .slideshow-pagination` with `--dot-width`, `--dot-height`, `--dot-gap`, `--dot-bg-color`, `--dot-border`, `--dot-border-radius` and `--dot-shadow`.

## Motion

Set these props on every Slideshow you add, instead of relying on the defaults:

- `transitionType`: `slide`, `cross-fade`, `in-out` or `none`, and `transitionDuration` in seconds.
- `autoplay`, and with it `autoplayDelay` in seconds (at least 0.5).
- `pauseButtonVisibility`: `never`, `always` or `onHover`. Unless it's `never`, the published site shows the button even with autoplay off.

When the design doesn't say, write `transitionType="slide"`, `transitionDuration={0.5}`, `autoplay={false}` and `pauseButtonVisibility="never"`. Leave `transitionDirection` out: it's the direction the slides move, not the site's text direction. Its default, `rtl`, moves them right to left, the usual motion for "next"; `ltr` reverses it.

## Place and hide

Place the dots and arrows with these properties on `.<class>`:

| Property | Values | Places |
| --- | --- | --- |
| `--slide-indicators-position-horizontal` | `top` (default), `bottom` | the dots, when the arrows are separated |
| `--navigation-buttons-arrangement` | `separated` (default), `together` | the arrows: one on each side, or both in one group |
| `--navigation-buttons-position-separated-horizontal` | `top`, `center` (default), `bottom` | separated arrows: how high they sit |
| `--navigation-buttons-position-together-horizontal` | `top` (default), `bottom` | grouped arrows: above or below |
| `--navigation-buttons-alignment` | `start`, `center` (default), `end` | grouped arrows: left, middle or right |
| `--pause-button-position` | `top-start`, `top-end`, `bottom-start`, `bottom-end` (default) | the pause button, with autoplay: set a corner the grouped arrows don't use, such as `bottom-start` for arrows at the bottom right |

Grouped arrows put the dots at the opposite edge: arrows at the bottom, dots at the top. Arrows and dots can share an edge only when the arrows are separated.

For example, both arrows at the bottom right, over the bottom of the slides, and the dots at the top (when the design puts them below the slides instead, see [Arrows below or above the slides](#arrows-below-or-above-the-slides)):

```css
.slides1 {
  --navigation-buttons-arrangement: together;
  --navigation-buttons-position-together-horizontal: bottom;
  --navigation-buttons-alignment: end;
}
```

- Write each value as plain text, never with `var()`.
- Give a Slideshow you add an `id` equal to its `className`, so the local preview places its arrows and dots. Don't fix them when the preview shows them in a strip below the slides: it skips the Slideshow's `--display: grid`, and the editor places them as written.
- The table is for the default horizontal Slideshow. For a vertical one (`--orientation: vertical`), find the other keys and their values as [Allowlist](style.md#allowlist) says.
- Hide the dots with `display: none` on `.<class> .slideshow-pagination`, and the arrows on `.<class> .button.slideshow-navigation-buttons`. A `display: none` in the desktop rule also hides them on tablet and mobile: to show them on a narrower breakpoint, set `display: flex` in that breakpoint's rule.
- With autoplay off, keep the arrows or the dots at every breakpoint, even when the design shows neither: a Slideshow can't be swiped.

## Arrows below or above the slides

The Slideshow can't place its arrows outside the slides: arrows at the bottom sit on top of the slide content. When the design shows the arrows below or above the slides, keep an empty row for them inside every slide. Arrows the design puts over the slides, such as one on each side, need nothing more.

1. Measure the arrows' row in the design, at each breakpoint: from the bottom of the slide content to the bottom of the arrows, so it holds both the gap and the arrows.
2. In `layout.css`, give the Slideshow and each slide's InternalContainer a `min-height` of the slide content plus that row, so longer text grows the slide instead of being cut off.
3. Give each slide's InternalContainer an empty last grid row of that height, and place the content in the rows above it.
4. Place the arrows at the bottom, as the design has them, with the properties in [Place and hide](#place-and-hide).

```css
/* layout.css, for a design with 460px of slide content and an arrows' row of 60px (a 20px gap, then 40px arrows) */
.slides1 {
    min-height: --spx(520); /* content + arrows' row */
}
.slides1-slide0 { /* and every other slide's InternalContainer */
    min-height: --spx(520); /* the same height */
    @origami-target internal-container-content-wrapper {
        display: grid;
        grid-template-columns: minmax(0px, 1fr); /* the slide's own columns */
        grid-template-rows: minmax(0px, 1fr) --spx(60); /* content rows, then the arrows' row */
    }
}
```

For arrows above the slides, measure from the top of the arrows to the top of the slide content, put the empty row first and place the arrows at the top. Don't move the content with `align-self` instead: the Slideshow centres slide content and ignores it.
