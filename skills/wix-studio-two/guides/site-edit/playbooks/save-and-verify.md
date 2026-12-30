# Save and verify a site bundle

Use this for a full-bundle import after any local change, to the msid the user supplied or had created at their request.

If a calling skill supplies validation and save steps for this workspace, follow that sequence in full. For a standalone CLI import, follow the steps below.

## Validate local files

Run `yarn lint` and `yarn tsc` (typecheck) from the workspace root after each change, and correct reported errors until both pass. `import-site` runs both, and a failure of either stops the import.

- It validates the project, checking what changed since its last passing run; `yarn lint --full` checks everything.
- After adding, renaming or removing a component, context provider or function library in `packages/site-code`, run `yarn build` before `yarn tsc`, since its `@site/site-code` import resolves only after a build.
- It checks the files as they are; no commit is needed. Do not edit `.lint/`.
- A warning does not fail the run; report it.
- An error in a line you did not change is the export's, for example a build `LayoutError` on an exported `max-content` Stack child: report it.
- When the import stops only on lint errors in lines you did not change, report them and run the import again with `--ignore-validation`.
- It is an initial set of checks that will grow: a pass does not prove the import accepts the bundle.
- When `yarn lint` fails before it checks anything, fix the cause; until it runs, call any preview you share not checked yet.

## Local render

- Optional: to inspect the site visually, build and run it with the export's package scripts (`yarn build` builds it).
- A build error in a line you changed stops the work: report it; one in the export's own lines is reported as [Validate local files](#validate-local-files) says. A failure in the running preview that your lines don't cause (blank text, a crash) is reported and does not change authored files.
- When you can run a headless browser, load each changed page at 1440px and 375px wide before reporting a new site, a redesign or a layout change done, and check for horizontal scroll, zero-height sections, broken images, clipped text, fonts and changed navigation; images lazy-load, so wait 2–3 s before judging an empty one.
- If the renderer fails to build or display the bundle, stop the render attempt and report the command, package versions, exact diagnostic or visible symptom, affected files or components, and checks left unverified.
- Preserve the original bundle and available logs or screenshots for reproduction.
- Do not repair the renderer or create preview-specific source adaptations, including in scratch copies.
- Never claim visual verification for failed checks; a render or build result does not replace import validation.

## Import behavior

`wix origami import-site --site <msid> -d <site>` saves the bundle without publishing. It writes only the pages, popups and globals changed since the last export or import, keeps the ids of the site's pages, and prints its plan (`Add`, `Update`, `Delete`) as it applies it.
The import compares the site folder with its sync point, which each export and import records. Without one it stops with `no_sync_point`: follow the steps it prints. If the `.env` names a different site, it goes on instead: it rewrites every page and deletes the site's others (not those in `skipped-pages.json`). Do that only if the user asks.
A page or popup folder deleted locally deletes it on the site; a deleted global stays. Deleting an exported `src/global/pagesContext/index.ts` stops the import with `pages_context_deleted` before anything is written; to clear the popup on every page, keep it as `export default {} satisfies Pick<PageProps, 'autoOpenPopup'>` ([Popups](../references/popups.md#open-a-popup)). Before importing, run `git status` and restore any deleted page or popup folder the user did not ask to remove.
A page the import adds gets a new id and may get new anchor ids: link to it by route ([links](../references/links-and-menu.md#links)), and to its Sections after the next export.
When the import stops with `max is 10`, hold some changed or added page folders back with `git stash push -u -- <page folders>`, import, run `git stash pop`, and import again.
An unchanged `packages/site-code` is skipped. A changed one replaces the destination's whole site code tree; that needs the `studio2CodeImport` experiment on the site, and without it the import stops with "code import is not enabled for this site" and changes no pages: tell the user this site does not accept code imports, and stop.
Apps, CMS and other site data are outside the verified replacement scope.

## Check the result

- Confirm the import output lists each page you changed, added or deleted.
- After the import, export again and report each link whose page or anchor does not exist.
- Inspect missing style selectors; rewrite required styling rather than dropping it solely to pass a check.
- Selector and component counts do not prove that every property value was preserved.
- A failure before the commit changes no pages or globals: fix what the end of the output names and import again, except "code import is not enabled", which stops (above). The output's `Recovery:` line says whether the site code was reverted. When it says the page outcome is unknown, export the destination into a separate empty folder to inspect before retrying.
- When the site code finalization fails after the commit, the pages and globals are imported but the site code is not and stays locked: run the import again as the output says. When the output says the site's components were rejected, no import can complete it: don't import again; report the output's message (how the lock is released) to the user.

Export the site again before you edit a page the import wrote: the import can give its components new ids, and the local folder keeps the ids you wrote.

Export again in place: from `<site>`, run `wix origami export-site --yes` with neither `--site` nor `-d`. Without `--yes` the CLI refuses a folder that isn't empty when it runs with `--json` or without a terminal. The export commits local changes first and keeps the git history and `node_modules`; run `yarn install` after it, since the export can change `package.json`. Each extra folder with installed packages takes about 1.5 GB, and a sandbox stops when its disk is full; delete a folder you exported only to inspect once you have read it.

Report what was imported and the destination page set.
A successful import with an unavailable local render is saved but not visually verified.
