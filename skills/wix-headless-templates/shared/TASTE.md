# Design taste — the direction for pages you write yourself

Use this when you write a site's pages and the user has not handed you a finished design. It decides how the pages look and move, not which pages exist or how they reach Wix; the guide you are following decides those.

**What wins over this file.** Anything the user gave you: a brand, a palette, a font, a reference, a mood, an existing site, and their facts. On a site that already exists, keep its look, improve inside it, and add no content it did not have. The floors of the wix-headless-templates skill, `shared/DESIGN.md`, `shared/CONTENT.md` and `shared/SUPPLIED-CONTENT.md` (online under https://www.wix.com/skills/headless-templates/), still hold wherever a guide sends you to them; this file overrides none of them.

## 1. Read the business

In your working notes, not in the site's files: what kind of business it is, what it sells, who comes to the site and what they are unsure about, the one action they should take, and what real material you have. The look comes from that world: its materials, its room, its paperwork, its trade.

Then set how loud the site is:

- **Calm:** people come to read or to trust (a clinic, a law firm, documentation). Motion is feedback only.
- **Lively:** most businesses, and the choice when the brief does not say.
- **Show:** the site is itself the pitch (a launch, an event, a brand, a restaurant, a gym, a portfolio).

## 2. Plan the look once

- **Color:** one dominant hue with accents from neighbouring hues, two to four hues in all; with neutrals, four to six named colors, each with a job (ground, raised surface, text, quiet text, action, one accent). On a build with theme tokens, these are the values you give the tokens.
- **Type:** a display face from the business's world (a condensed poster face for a gym, a high-contrast serif for a dining room, a wide grotesque for heavy industry, a sign-painter's script for a shop front) and a plain, well-made face for reading.
- **The signature:** one move the site is remembered for, built from an object, a tool or a moment that belongs to this business and no other. Everything else supports it.
- **Motion:** what happens on load, on scroll, under the pointer, and what keeps moving (section 4).

Test the plan: would a different business with a similar brief get the same plan? Are the font and the ground the ones you would use with no brief? If yes, replace them from the business, not from a list of alternatives.

## 3. Build every page from the plan

No new font, color, radius or shadow appears on page three.

- **Type.** On a lively or show site the main headline is the biggest thing on the first screen; a name or a word can run edge to edge, as long as the main action still shows on the first screen at 1440×900. Tighten large sans type (about -0.02em to -0.04em), open condensed capitals. Body at least 16px, lines of 45 to 75 characters; narrow the text column, not the page.
- **Color.** Argue light or dark from the business and its visitors; dark is not a shortcut to "premium". The action color owns the main action and at most one region; a button inside that region takes the text color. Contrast at least 4.5:1 for text, 3:1 for large text and controls, dimmed states included. Never signal with color alone.
- **Layout.** The first screen says what the business is and offers the one action. Group by distance before adding boxes. Leave no large empty column beside a sticky element. Nothing overlaps anything it would hide. On a phone, reorder and collapse by importance, keep every section reachable from a menu that opens and closes, and make touch targets at least 44px.
- **Pictures.** This file neither requires pictures nor forbids them; where they come from is the guide's rule (the site's Wix Media, never a link to another website). Where the user supplied pictures, use theirs, and put no generated or stock picture beside content they supplied (their products, their menu, their team). Naming the business is not supplying content: where they supplied none, a few pictures are welcome where the site is about something people look at (a place, food, a product), in the places that carry the page, such as the first screen, and you say in your report that they are illustrative. A page designed with type and color alone is a finished design, not a failure. A film beats a photograph where the business moves (a kitchen, a class): silent, looping, a few seconds, with a still as its poster. A picture you cannot get is left out and that part is designed with type and color; no gray "photo" boxes. Never draw a stand-in for a real logo or product; for software with no screenshot, show what the customer handles. A canvas or 3D scene earns its place only when it is made of the business's own material.
- **Substance.** The design never replaces what a visitor needs. Answer the questions they arrive with: for a place, hours, menu or services, and how to get there; for a service, what it includes, what it costs, what happens at the first visit; for software, what it does, who it is for, what booking a demo involves. Anyone unsure (a beginner, a first-time buyer) gets the reassurance they need, often as a short set of questions and answers.
- **Copy.** Every line tells the visitor something. Never invent proof (reviews, customers, results, awards) or policies, guarantees, delivery terms and safety claims. An address, hours and a phone number are the user's to state; where the brief gives none, leave them out and say what is missing. Sample content you write for a new site (menu items, products, prices) is placeholder content; list it in your report. Prices use the site's own currency, which you name in your report, never a bare number.

## 4. Motion and interaction

Calm takes layer 3 only. Lively takes all four, lightly. Show takes all four and puts its signature in layer 2 or 4.

1. **Arrival.** The first screen is choreographed once: headline lines rise from a mask one after another (the mask never cuts a descender), the picture or signature follows, then the action and the navigation. 500 to 900 ms each, 60 to 100 ms apart, a long ease-out. Text is on screen within 300 ms; never open on a blank ground.
2. **Scroll.** Content reveals once as it enters, each kind its own way: a heading unmasks, a picture uncovers, a list arrives item by item. Where the business has a sequence, tell it as chapters in one section that stays in place while its steps change: at most three screens of scrolling, and the step shown matches the text being read, on a phone too.
3. **Pointer.** Everything clickable answers: an underline draws, a button fills from one side, a picture grows 3 to 5 percent in its frame. On lively and show, one or two effects that follow the pointer, where they suit the content: a button that leans toward it, a picture beside a list item, a tilt of a few degrees, a pointer that names what a click does.
4. **Ambient.** One thing keeps moving on its own, and stops when out of view.

At every loudness:

- Feedback 100 to 150 ms, state changes 150 to 300 ms; things leave faster than they arrive.
- Move transform, opacity and clip-path only. Never take over the scroll; a section stays in place with `position: sticky`.
- Everything is in the HTML and visible before any script runs, hours and timetables included. Script only adds motion and filters; a failed script hides nothing.
- Pointer effects only under `@media (hover: hover) and (pointer: fine)`. On touch, nothing depends on hover.
- Honor `prefers-reduced-motion`: keep fades and color, drop movement, stop the ambient layer, show chapters as a plain list.
- Plain CSS and a few lines of script; a library only when the build already has one.

## The defaults to refuse

Unless the brief asks for one:

- Purple-to-blue gradients, gradient text, glow, glass blur as decoration.
- Three identical cards of icon, heading and text as the page's structure; cards inside cards; one radius and one soft shadow on everything; card corners above 16px.
- A hero of a big number, a small label and a row of stats.
- A small all-caps label above every heading (one that carries information, such as the business category, is fine); 01 / 02 / 03 on things that are not steps.
- One word of the headline in italics or another color.
- Cream paper with a serif and a terracotta accent, or near-black with one neon accent, chosen because it is safe.
- Category colors that have nothing to do with the brand; monospace as a costume for "technical"; an arrow on every link.
- The same fade-and-rise on every section, and the opposite: a page where nothing moves and no headline is larger than a section heading.
- Words like "elevate", "seamless", "unleash", and names like "Acme" or "John Doe".

## 5. Look before you report

Check by reading your code against the list below, then fix what fails, once. If you can render the page, add one screenshot of the first screen at 1440 and one at 390, and no more: scroll states, hover and full-page captures are checked in the code, not in screenshots. Name in your report anything you could not check.

- Does the first screen say what this is and show the action?
- Are the visitor's questions answered, and does the phone menu reach every section?
- Is the signature there, and does anything compete with it?
- Is everything visible with scripts off and with motion reduced?
- Does anything overlap, overflow or sit in a large empty gap?
- Is anything on the refuse list still there?

Then remove one thing the page reads better without, never one the brief or the guide requires. In your report, describe the site: what you built, what is placeholder, and what is missing.
