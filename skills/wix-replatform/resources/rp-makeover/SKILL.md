---
name: rp-makeover
description: After an import that put products on the Wix site, offer the store makeover or start the one the user already asked for, show its report, build it as its own site branch when asked, and change it on request.
---

# The store makeover after an import

A makeover is a new design for the store, made by the `store-makeover` skill from the store's address and the products
now on the Wix site. It ends with a report the user can open. The import is finished either way.

## What the user asked for

When the user says something about a new design, save it. Do this only for the user's own words, never on your own:

```bash
node scripts/orchestration-state.js decide --project-dir <projectDir> --key makeover --value <value> --source user
```

| The user says | Value |
| --- | --- |
| nothing about design | save nothing |
| "import, then suggest a makeover" | `ask` |
| "import, and show me a new design", "redesign it" | `yes` |
| "import with a copy branch and a makeover branch" | `branch` |
| "no" to the question, or "no makeover" up front | `no` |

A choice made before the project exists needs `orchestration-state.js init --project-dir <projectDir>` first.

**A makeover branch needs a Studio 2 site.** For a Harmony or Headless site, say so before the import starts: the user gets
the import, and the new design as a report (save `yes`). For a copy branch and a makeover branch, run the quick import with
`--site-type studio2`, not `--branches`: the copy is the site's first design, and the makeover branch is added when its design
is ready.

## When the import has ended

Quick import: `quick-run`'s result holds the answer as `makeover`. Any other import: after the Migration review recap,
run `node scripts/makeover-offer.js <projectDir>`. Report the import's own result first, then act on `next`:

| `next` | Do |
| --- | --- |
| `ask` | Only when you have a tool that makes images; without one, say nothing about a makeover. Ask `question` word for word. In a 1-click run make it the last line of the summary and end the turn; nothing waits for an answer. On yes, save `yes` and start. On no, save `no` and say nothing more. |
| `start` | The user already asked: do not ask again. Start now. |
| `branch` | The design is ready and the user asked for its branch: do not ask. Build or update it (`branch` says which), as below. |
| `none` | Say nothing about a makeover, except for `already_made` (give the link to `report`) and `no_store_address` (offer it only if the user can give the address of the live store). |

For `start` without a tool that makes images, tell the user why it cannot run here.

**Start:** run the command in `start`, then follow the `store-makeover` skill, installed next to this one. It asks for
nothing the import already knows.

**Show the report.** As soon as the makeover finishes, send the link to its `report.html` in a message of its own, as a
link that opens. A link that also opens on other devices follows the `store-makeover` skill, "When the prototype is ready":
it asks first, except for a quick import with a copy branch and a makeover branch. Then stop, unless the choice is `branch`: go straight on to "The makeover branch", without waiting for
an answer.

**After a restart:** the route holds `makeover` until the design the user asked for, and its branch, are made. For `next`:
`start`, run its `start`; it continues a makeover, or a change to one, that stopped halfway. For `branch`, go on below. `busy` means another agent is on it: leave it.
In a run started with `replatform`, nobody is there to ask: name the report file and skip the offer of a link.

A failed or blocked import starts no makeover. The saved choice stays for the next run.

## The makeover branch

Only for the choice `branch`, or when the user asks for the branch after seeing the report (save `branch`, then run
`makeover-offer.js` again). `<design>` is `<projectDir>/makeover/5-site/prototype`, never the report's copy, which holds
only some of the products.

1. When the user also asked for a copy of the existing store, finish it first, through its read-back. A makeover that
   failed its checks gets no branch: give the user the problems, and the copy.
2. `node scripts/site-branches.js add --project-dir <projectDir> --design <design>` prints the branch's `index`.
3. `site-branches.js create --project-dir <projectDir>`. Show a Wix error as it is and stop; the report and the copy stay
   valid.
4. `site-branches.js prepare --project-dir <projectDir> --index <index> --design <design>`, then follow
   `wix-studio2-editor`'s COPY-FROM-DESIGN.md on the folder it prints, through read-back and `report`.
5. `site-branches.js finish --project-dir <projectDir>`. Give the user both designs with their editor links. When it prints
   `originalCopied: false`, say that the site's own pages are not a copy of the store. Nothing is published.

**Updating a branch already built** (`branch` is `update`): a change made by hand in the editor is overwritten on the pages
and shared parts (header, footer) written again, so tell the user before you start. Run step 4's `prepare`: its `designState.changedFiles` names what
changed. Capture the design again and write again only the pages those files change (a shared style or script can change
every page), on the same branch; then steps 4 and 5 to the end. Never create a second branch for it.

## Changes and later requests

- A change to a finished makeover ("make the header darker"): the `store-makeover` skill, "Changes". When its
  branch is built, show the updated report, then update the branch. A change asked for while the branch is being built waits
  until that build has finished: two writers never work on one branch.
- A direct request for a makeover always works, also after a "no": save `yes`, run `makeover-offer.js` again and start.
