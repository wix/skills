# Create a site

Use this when the user wants a new Wix site, including from a folder that holds no exported site.

1. Prepare the site with [Studio Two setup](../../SKILL.md#1-choose-the-site).
2. Install the Wix apps the request needs before planning ([Wix apps](../SKILL.md#decision-order)).
3. Read the exported theme and list each piece of content with its component ([Component](../SKILL.md#decision-order)).
4. Plan the sections, decide whether and where each shows images ([Imagery](../SKILL.md#decision-order)), and declare [anchors](../references/links-and-menu.md#links) for linked ones. Also plan what a visitor to this kind of site expects that the user did not list or rule out, such as a call to action.
5. Choose each section's [cells](../references/layout.md#cells) or free canvas, and each group's Grid or Stack, with [layout](../references/layout.md) before writing the tree.
6. Author the [theme](../references/theme.md) and pages for [desktop and mobile](../references/responsive.md), using `examples/section.*` for syntax only.
7. Brand the header and footer in `src/global/components/Header_<id>/` and `Footer_<id>/` with the site's name or logo, [Menu](../references/links-and-menu.md#menu), contact and © line, replacing every starter text and image, such as `Business Name` and the placeholder logo.
8. For a planned image that nothing you have fits, get one with [Generated images](../SKILL.md#generated-images).
9. Add the [animations](../references/animations.md#where-they-live) in `servicesConfigs/interactions.ts` beside each page's `structure.jsx`.
10. Write the design decisions and the [required lines](../references/supplement.md#required-lines).
11. Run `yarn lint` and `yarn tsc` ([validate](save-and-verify.md#validate-local-files)) once the linked sections exist.
12. Show the [preview](../../SKILL.md#6-preview). [Save to Wix](../../SKILL.md#7-save-to-wix-when-the-user-asks) when the user asks. For an [import under step 8](../../SKILL.md#8-import-into-another-site-or-bring-in-code-from-another-project), the import request is the ask to save. After any destination confirmation required by step 8, validate and import without waiting for a separate save request.
