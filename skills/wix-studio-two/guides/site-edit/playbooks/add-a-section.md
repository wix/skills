# Add a section to a page

Use this for a local edit in an exported site workspace.

1. When the section needs a Wix app the site lacks, install it first ([Wix apps](../README.md#decision-order)). [Find the components](../references/components.md#find-the-component) that fit the section's content, and, when the section needs an image and none fits, get one with the calling skill’s image-generation procedure.
2. Add the Section in the requested position with [components](../references/components.md#nesting).
3. Declare its [anchor](../references/links-and-menu.md#links) if anything links to it.
4. Choose [cells](../references/layout.md#cells) or a free canvas, Grid or Stack, size and place the content, and add the Section's Page row with [layout](../references/layout.md).
5. Author its [responsive layout](../references/responsive.md) and connect [theme styles](../references/style.md).
6. Add the [required lines](../references/supplement.md#required-lines). If a calling skill manages validation and saving, return to its steps. Otherwise run `yarn lint` and `yarn tsc` ([validate](save-and-verify.md#validate-local-files)).
7. Optionally, inspect the change in the [local render](save-and-verify.md#local-render).
8. If the user asked to save to Wix, follow [save and verify](save-and-verify.md); the import sends the whole bundle, not only this Section.
