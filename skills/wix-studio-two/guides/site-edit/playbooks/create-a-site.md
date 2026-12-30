# Create a site

Use this when the user wants a new Wix site, including from a folder that holds no exported site.

1. Use the exported workspace if the calling skill already supplied one. Otherwise install the CLI, sign in, and get the site into a local folder with the calling skill’s setup procedure.
2. Install the Wix apps the request needs before planning ([Wix apps](../README.md#decision-order)).
3. Read the exported theme and list each piece of content with its component ([Component](../README.md#decision-order)).
4. Plan the sections, decide whether and where each shows images ([Imagery](../README.md#decision-order)), and declare [anchors](../references/links-and-menu.md#links) for linked ones. Also plan what a visitor to this kind of site expects that the user did not list or rule out, such as a call to action.
5. Choose each section's [cells](../references/layout.md#cells) or free canvas, and each group's Grid or Stack, with [layout](../references/layout.md) before writing the tree.
6. Author the [theme](../references/theme.md) and pages for [desktop and mobile](../references/responsive.md), using the [section examples](../README.md#read-per-task) for syntax only.
7. Brand the header and footer in `src/global/components/Header_<id>/` and `Footer_<id>/` with the site's name or logo, [Menu](../references/links-and-menu.md#menu), contact and © line, replacing every starter text and image, such as `Business Name` and the placeholder logo.
8. For a planned image that nothing you have fits, get one with the calling skill’s image-generation procedure.
9. Add the [animations](../references/animations.md#where-they-live) in `servicesConfigs/interactions.ts` beside each page's `structure.jsx`.
10. Write the design decisions and the [required lines](../references/supplement.md#required-lines).
11. If a calling skill provides validation and save steps, return to that sequence now. For a standalone CLI site, run `yarn lint` and `yarn tsc` ([validate](save-and-verify.md#validate-local-files)) once the linked sections exist.
12. Save the site with [save and verify](save-and-verify.md) before your final answer, since building a site includes saving it.
