# Animations

Entrance, loop, scroll, mouse and click or hover effects on a page's components. They are Wix interactions: the
Editor edits them in its Animations panel, and the viewer plays them with `@wix/interact` and the presets of
`@wix/wix-motion-presets`.

## Where they live

Each page, header and footer keeps its interactions in one file beside `structure.jsx`:
`servicesConfigs/interactions.ts`. `structure.jsx`, the CSS files and `unmapped.json` carry nothing about them:
write scroll, hover and tilt motion in `interactions.ts`, not in CSS.
`servicesConfigs/index.ts` must import that file for the local preview to play it; the import reads only
`interactions.ts`.

- A page the export wrote with animations already has both files: add your interactions to the `interactions` array
  and keep the ones there. In a file whose config holds `entries`, that array is in the `reactions` entry
  ([section experiences](#a-page-with-section-experiences)).
- A page without animations has no `interactions.ts`: create it, and in `servicesConfigs/index.ts` add its import and the
  `'@wix/site-service-interactions'` key beside the entries the file already has, as below.

## Add motion when

On a site or page you build, give each content section one entrance, on its heading or image, unless the user
asked for none. On an existing page, add motion only when the request asks for it. An exported page has none unless
its author added some. Leave the header, footer and Menu still.

## The two files

`servicesConfigs/interactions.ts`, a FadeIn entrance on the component `comp-title` when it scrolls into view:

```ts
import type {IInteractionsServiceConfig} from '@wix/site-service-interactions'

export const interactions: IInteractionsServiceConfig = {
    effects: {},
    interactions: [
        {
            trigger: 'viewEnter',
            key: 'comp-title',
            selector: '.comp-title',
            params: {
                threshold: 0.15
            },
            effects: [
                {
                    key: 'comp-title',
                    selector: '.comp-title',
                    effectId: 'effects-title-in',
                    fill: 'backwards',
                    delay: 200,
                    duration: 1200,
                    namedEffect: {
                        type: 'FadeIn'
                    }
                }
            ]
        }
    ]
}
```

`servicesConfigs/index.ts`, with the import and key added (keep any other entries):

```ts
import {interactions} from './interactions'

export default {
    '@wix/site-service-interactions': interactions
}
```

The import parses `interactions.ts` without running it, so a file without `entries` is exactly that shape: the one
type import, then one `export const interactions` whose value is a literal of objects, arrays, strings, numbers,
booleans and `null`. No variable, function call, spread, template string or `satisfies`, and no second statement.
What you write keeps to that in either form. A [page with section experiences](#a-page-with-section-experiences) also
holds the export's section constants and the expressions that reference them, which you keep as they are.

- `key` is a component id of this page's `structure.jsx`, and `selector` is `.<key>`, on the interaction and on each
  of its effects. An effect with a different `key` plays on that component (a click on `comp-btn` fading in `comp-card`).
- One interaction per trigger per component; `effectId` is any id no other effect of the site uses, such as
  `effects-<component>-<what>`. The import keeps it; the save can still rename it with a new component's id, so
  export again before the next edit.
- Times are milliseconds. `fill: 'backwards'` keeps an entrance hidden until it plays.
- The config has no `version`.

## A page with section experiences

A section can carry an experience: a section animation made in the Editor, with controls of its own. The export
writes the `interactions.ts` of a page with one in the `entries` form, with an entry for each experience. Before the
config, a constant holds the elements and controls an entry references; an entry that references none has no
constant:

```ts
import type {IInteractionsServiceConfig} from '@wix/site-service-interactions'
import type {ExperienceConstant} from '@wix/origami-runtime'

const hero = {
    elements: {self: 'comp-hero', title: 'comp-title'},
    controls: {speed: {label: 'Speed', controlType: 'range', value: 800}}
} satisfies ExperienceConstant

export const interactions: IInteractionsServiceConfig = {
    entries: [
        {namespace: 'reactions', interact: {effects: {}, interactions: []}},
        {
            namespace: 'comp-hero',
            interact: {
                interactions: [
                    {
                        key: hero.elements.self,
                        trigger: 'viewEnter',
                        effects: [{key: hero.elements.title, duration: hero.controls.speed.value, namedEffect: {type: 'FadeIn'}}]
                    }
                ]
            }
        }
    ]
}
```

- Write your interactions in the `reactions` entry's `interact`, with the same `effects` and `interactions` as a file
  without `entries`. When the file has no `reactions` entry, add one as the first entry.
- Keep each section constant, every `@wix/origami-runtime` import and every other entry as the export wrote them:
  `import type {ExperienceConstant}`, and `import {bind}` when a value goes through `bind(…)`. The import reads their
  references, such as `hero.elements.title`, `hero.controls.speed.value` and `bind(hero.controls.speed, …)`, back into
  the section's experience. Don't write a constant, a reference or `bind()` yourself.

## Vocabulary

| Trigger | Plays | Effect shape |
| --- | --- | --- |
| `viewEnter` | once, when the component scrolls into view; `params: {threshold}` 0–1 is how much of it | a time effect: `duration`, optional `delay`, `fill`, `easing` (a `@wix/motion` name, such as `quadOut`), `iterations` |
| `viewEnter` + effect `triggerType: 'state'` | while the component is in view (a loop: add `iterations: 0`, and give the interaction no `params`) | a time effect |
| `viewProgress` | scrubbed by the scroll position | a scrub effect: no `duration`; `rangeStart` and `rangeEnd` as `{name: 'cover', offset: {value: 0, unit: 'percentage'}}` (`cover`, `contain`, `entry`, `exit`), `fill: 'both'` |
| `pointerMove` | follows the pointer; `params: {hitArea: 'root'}` or `'self'` | a scrub effect, optionally `centeredToTarget`, `transitionDuration` |
| `click`, `hover` (an export writes them as `activate`, `interest`) | alternates on each click or hover | a time effect, or a [state toggle](#toggle-a-state) |
| `animationEnd` | when another animation ends: `params: {effectId}` ([chain](#after-another-animation)) | a time effect |

`duration` decides the kind: a preset effect with one plays on its trigger, and one without is scrubbed by the scroll
or the pointer. An entrance that leaves it out is saved as a scroll effect and plays nothing on `viewEnter`.

`namedEffect.type` is one preset of `@wix/wix-motion-presets`, the package the interactions service plays presets
with; its other fields are that preset's parameters, typed per preset in its `dist/types/types.d.ts`
(`find node_modules -path '*/@wix/wix-motion-presets/dist/types/types.d.ts'`; it is installed under
`@wix/site-service-interactions`, and `@wix/motion-presets` is a different package). Read the type before writing
one: a field without `?` is required, such as `direction` on `FloatIn` and `speed` on `ParallaxScroll`. A length is
`{value: 40, type: 'px'}`.

Give a preset whose type lists `power?` a `power` (`'soft'`, `'medium'` or `'hard'`) and none of its amount fields
(`initialTranslate`, `scale`, `intensity`, …): the import needs exactly one of the two, and
`must match exactly one schema in oneOf` means it got none or both.

| Family | Presets |
| --- | --- |
| Entrance (`viewEnter`) | `FadeIn`, `FloatIn`, `SlideIn`, `RevealIn`, `FlipIn`, `FoldIn`, `ArcIn`, `BounceIn`, `ShuttersIn`; also `ExpandIn`, `DropIn`, `SpinIn`, `PunchIn`, `GlideIn`, `GlitchIn`, `TurnIn`, `CircleIn`, `WinkIn`, `TiltIn`, `ShapeIn`, `GrowIn`, `BlurIn`, `CurveIn` |
| Loop and emphasis (`viewEnter` with `triggerType: 'state'`, `click`, `hover`) | `Breathe`, `Pulse`, `Spin`, `Poke`, `Flash`, `Swing`, `Flip`, `Rubber`, `Fold`, `Jello`, `Wiggle`, `Bounce`, `Cross`, `DVD` |
| Scroll (`viewProgress`) | `ParallaxScroll`, `FadeScroll`, `MoveScroll`, `PanScroll`, `GrowScroll`, `ShrinkScroll`, `BlurScroll`, `RevealScroll`, `SlideScroll`, `SpinScroll`, `Spin3dScroll`, `TiltScroll`, `TurnScroll`, `FlipScroll`, `ArcScroll`, `ShapeScroll`, `ShuttersScroll`, `SkewPanScroll`, `StretchScroll` |
| Mouse (`pointerMove`) | `TrackMouse`, `Track3DMouse`, `Tilt3DMouse`, `SwivelMouse`, `BlobMouse`, `ScaleMouse`, `AiryMouse`, `BlurMouse`, `SkewMouse` |
| Background (`viewProgress`, on a Background) | `BgParallax`, `BgZoom`, `BgPan`, `BgFade`, `BgReveal`, `BgRotate`, `BgSkew`, `BgCloseUp`, `BgFadeBack`, `BgPullBack`, `BgFake3D`, `ImageParallax` |

Use a name from the table: any other stops the import (`namedEffect type 'FadeInUp' is no Core animation preset`).

Give a Section only a Scroll, Click or Hover effect, since the Editor offers it no others. Its Scroll is a preset
from the Background row, and its Click or Hover plays the effect on a child.

## Toggle a state

A click or hover can turn a component's state on or off instead of playing a preset. The effect's `effectId` is the
id of an `effects` entry you name, such as `variants-open`, which holds the state's look as a `transition` with
`duration` and `styleProperties`, and `stateAction` is `toggle`, `add`, `remove` or `clear`. Without that entry the
import drops the effect without an error. Give each component its own `effects` entry, and write a state's `transform`,
`filter` and `z-index` in the forms lint names (`interactions-state-values`).

```ts
    effects: {
        'variants-open': {
            transition: {duration: 300, styleProperties: [{name: 'opacity', value: '0.5'}]}
        }
    },
    interactions: [
        {
            trigger: 'activate',
            key: 'comp-button',
            selector: '.comp-button',
            effects: [
                {
                    key: 'comp-card',
                    selector: '.comp-card',
                    effectId: 'variants-open',
                    stateAction: 'toggle'
                }
            ]
        }
    ]
```

## After another animation

To play an effect when another one ends, wait on the first effect's `effectId`. The wait fires
when any animation on that component ends, so give it only this one:

```ts
    interactions: [
        {
            trigger: 'viewEnter',
            key: 'comp-card',
            selector: '.comp-card',
            effects: [
                {
                    key: 'comp-card',
                    selector: '.comp-card',
                    effectId: 'effects-card-in',
                    duration: 500,
                    namedEffect: {
                        type: 'FadeIn'
                    }
                }
            ]
        },
        {
            trigger: 'animationEnd',
            key: 'comp-card',
            selector: '.comp-card',
            params: {
                effectId: 'effects-card-in'
            },
            effects: [
                {
                    key: 'comp-badge',
                    selector: '.comp-badge',
                    duration: 800,
                    namedEffect: {
                        type: 'Flash'
                    }
                }
            ]
        }
    ]
```

## Breakpoints

To change an effect on mobile, declare the page's mobile breakpoint as a condition and add a second effect with the
same `effectId` after the desktop one. The condition's key is the [breakpoint id](responsive.md#breakpoints), and
its predicate is exactly that breakpoint's range.

```ts
    conditions: {
        'variants-mqxfr2bo1': {
            type: 'media',
            predicate: '(max-width:1023px)'
        }
    },
```

```ts
                {
                    key: 'comp-title',
                    selector: '.comp-title',
                    effectId: 'effects-title-in',
                    duration: 600,
                    namedEffect: {
                        type: 'FadeIn'
                    },
                    conditions: ['variants-mqxfr2bo1']
                }
```

## Verify

The import drops some effects without an error, so after an import, export the site again and read the page's
`interactions.ts` back: every effect you wrote is there. In the local preview the component plays inside an
`<interact-element>`; a Section's own effect is a [known limit](supplement.md#known-limits) there.
