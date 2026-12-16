---
name: "Code Automations"
description: "Build new automations as Code Automations by default, recognize a Code Automation in classic query results without editing it, and create, update, test and switch one on or off through the Code Automations profile APIs."
---

# Code Automations

A **Code Automation** is an automation whose logic is TypeScript code instead of a graph of builder
steps. New automations are Code Automations by default (§2). This guide says how to recognize one that
already exists and which APIs create and change it. The rest of this skill covers classic (graph)
automations, which you build only when the user asks for one.

## 1. What a Code Automation is

A Code Automation has a trigger, like any automation, and one **Run Code** step that runs the
author's code with the trigger's payload. The code can call Wix APIs, loop, transform data, branch
on API results and call connected providers. It is stored as an ordinary automation in the
Automations service:

- one `APP_DEFINED` action with `appDefinedInfo.appId: "139ef4fa-c108-8f9a-c7be-d5f492a2c939"` and
  `appDefinedInfo.actionKey: "wix_automations-run_code"`; its `inputMapping` holds only a `codeId`
  that points to the stored code;
- optionally a `RATE_LIMIT` root action whose single post-action is that Run Code step.

The code and the trigger configuration are **not** in the automation object. They are edited only
through the Code Automations profile APIs (§4), which typecheck and compile them before saving.

## 2. Code Automations are the default

**Build every new automation as a Code Automation**, through the profile APIs in §4. That includes
requests a classic automation could also express.

**Build a classic automation only when the user asks for one** (a "regular", "classic", "builder" or
"no-code" automation, or one they want to edit step by step in the dashboard builder), **or when another
recipe that sent you here prescribes its classic steps** (its trigger, delays and actions). Then follow
the classic workflow in this skill's entry guide. If the user asks for a classic automation but the
request needs code (a loop over items found at run time, several dependent API calls, a Wix API with
no catalog action), say so and offer a Code Automation; never replace a run-time lookup with a fixed
list of today's matches.

**An existing automation keeps its type.** Change a classic automation with the classic recipes, and a
Code Automation through §4. A classic automation becomes a Code Automation only when the user asks; a
Code Automation is never rebuilt as a classic one (§3).

A rule that selects items by a pattern ("every product whose name contains Sale") means the items that
match when the automation runs, later ones included, unless the user names the items or accepts a
fixed list; when that's unclear, ask.

## 3. A Code Automation in a classic automations query

Query Automations and Get Automation return Code Automations together with classic ones. Treat an
automation as a Code Automation when **any** action in `configuration.actions` has the Run Code
`appId` and `actionKey` from §1, wherever it sits in the graph.

For a Code Automation found this way:

- **Do not** change it with Update Automation: no step, trigger, filter, name or status edits, and
  no `inputMapping` changes. The classic API cannot see its code, so an edit there either breaks it
  or does nothing the user asked for.
- **Do not** convert it to a classic automation, rebuild it as one, or create a classic copy "to
  edit instead". Its logic lives in code that the graph cannot express.
- **Do not** copy its Run Code step into another automation, and never create a Run Code step with
  Create or Update Automation. A `codeId` points to code that only the profiles write.
- **Do** list it (name, ID) when the user asks what automations the site has, say it is a Code
  Automation, and read its status with Activation Status (§4), not from the classic result.
- **Do** route every change, and every status change, to the profile APIs in §4. Decide the type
  from the Get before any write: never put a classic Update Automation and a profile call in the
  same script.
- **If it has other steps** besides the Run Code step and an optional root `RATE_LIMIT`, the
  profile APIs can't open it either (an `UPDATE` session refuses it). Change nothing; tell the
  user it can only be changed in the Wix dashboard.

## 4. Build or change a Code Automation: the profile APIs

Two profile APIs offer the same workspace and workflow with different file tools. Use the Shell and
Patch Profile when your harness gives you a shell tool, and the File Tools Profile otherwise; keep the
one you chose for the whole session. The profile names in the URLs below are fixed API paths, not a
statement about which agent calls them:

| Profile                 | Base URL                                                 | File tools                                   |
| ----------------------- | -------------------------------------------------------- | -------------------------------------------- |
| File Tools Profile      | `https://www.wixapis.com/code-node-claude-code-profile`  | Read, Ls, Glob, Grep to inspect; Write, Edit to change |
| Shell and Patch Profile | `https://www.wixapis.com/code-node-codex-profile`        | Shell (`ls`, `cat`, `rg`, `sed -n`, `wc -l` over the workspace) to inspect; Apply Patch to change |

Both use the same token and the **Set Up Automations** scope as the classic APIs
([Automations API Catalog](https://dev.wix.com/docs/api-reference/business-management/automations/skills/automations-api-catalog) §1). The URLs below are the File Tools Profile's. On the Shell and Patch
Profile, replace `code-node-claude-code-profile` with `code-node-codex-profile`; it serves every
method except Read, Ls, Glob, Grep, Write and Edit.

| Method | Request | Body |
| --- | --- | --- |
| Create Session | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/create` | `{"mode":"CREATE"}` or `{"mode":"UPDATE","updateInfo":{"automationId":"<id>"}}` |
| Read (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/read` | `{"sessionId","filePath"}` |
| Ls (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/ls` | `{"sessionId","path"}` (`path` optional) |
| Glob (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/glob` | `{"sessionId","pattern"}` |
| Grep (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/grep` | `{"sessionId","pattern"}` |
| Write (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/write` | `{"sessionId","filePath","content"}` |
| Edit (File Tools) | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/edit` | `{"sessionId","filePath","oldString","newString"}` |
| Shell (Shell and Patch) | `POST https://www.wixapis.com/code-node-codex-profile/v1/code-sessions/shell` | `{"sessionId","command"}` |
| Apply Patch (Shell and Patch) | `POST https://www.wixapis.com/code-node-codex-profile/v1/code-sessions/apply-patch` | `{"sessionId","input"}` |
| Search APIs | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/search-apis` | `{"sessionId","query"}` |
| Typecheck | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/typecheck` | `{"sessionId"}` |
| Save Draft | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/save-draft` | `{"sessionId","name","description"}` |
| Propose Test Payload | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/propose-test-payload` | `{"sessionId","payload"}` |
| Run Scratch | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/run-scratch` | `{"sessionId","payload","waitSeconds"}` |
| Activation Status | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/code-sessions/activation-status` | `{"automationId"}` |
| List Automations | `GET https://www.wixapis.com/code-node-claude-code-profile/v1/automations` | none |
| Activate | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/automations/activate` | `{"automationId"}` |
| Deactivate | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/automations/deactivate` | `{"automationId"}` |
| Publish Draft | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/automations/publish-draft` | `{"automationId"}` |
| Test Automation | `POST https://www.wixapis.com/code-node-claude-code-profile/v1/automations/test` | `{"automationId","payload"}` |
| Get Run | `GET https://www.wixapis.com/code-node-claude-code-profile/v1/runs/<runId>?automationId=<id>&waitSeconds=<0-40>` | none |

Create Session, the session methods, Activation Status and Get Run return an `output` text
written for the agent. Read it: it holds the next step, the diagnostics and the reason for a
refusal. The other methods return fields only:

- Activate and Deactivate: `activationStatus` (`ACTIVE`, `INACTIVE` or `NEVER_PUBLISHED`) and
  `hasUnpublishedChanges`; Activate also `publishedToActivate`.
- Publish Draft: `publishedAutomationId`, or `nothingToPublish: true`.
- Test Automation: `runId` and the `payload` it ran with. It doesn't say how the run ended.
- List Automations: `automations` (the IDs and names a session can open) and `pagingMetadata`.

### Create or update

The authoring loop takes many calls. When you can run a script that makes several API calls, use
three scripts instead of one call per turn:

- **Open and read:** Create Session, and in the same script read `/guides/writing-code.md`,
  `/trigger.json`, `/code.ts` and the declarations the task needs (for a new automation, also
  `/triggers/INDEX.md`). Return Create Session's `output` too, and read any further file it names
  in the next script.
- **Write and check:** write the files you change and Typecheck. Repeat only to fix diagnostics.
- **Save and report:** Save Draft as soon as Typecheck passes, then Activation Status.

Here, skip the Run Scratch steps that Create Session's `output` lists: look up the site data the
code works with (labels, products, contacts and their IDs) in `/code.ts`, when it runs. Run Scratch
stays for a read the code can't do at run time. When `/skills` is present, `/skills/INDEX.md` lists
skills that show these calls (labels: `/skills/contacts/tag-contacts/SKILL.md`). For an `UPDATE`,
change the existing `/code.ts` only as far as the request needs.

Contact labels are the exception. The workspace's contact calls assign a label by its **tag ID**,
and no call there turns a label into a tag ID; a label `key` (such as `custom.vip-T5Xt4`) passed as
a tag ID is rejected. For labels the user names, read their tag IDs before you write the code, with
the classic List Labels (`GET https://www.wixapis.com/contacts/v4/labels`: each label has a `tagId`),
and hard-code them. When a named label doesn't exist, tell the user instead of creating it. Labels
chosen by a rule when the automation runs (every label whose name starts with VIP, including labels
added later) are not named labels: find them in the code at run time, never as today's tag IDs.

1. **Create Session** once per task: `CREATE` for a new automation, `UPDATE` with the automation ID
   for an existing Code Automation. Keep the returned `sessionId` and send it on every later call.
   Calling Create Session again opens a separate, empty session.
2. Read the instructions in Create Session's `output`, then inspect `/trigger.json`, `/code.ts` and
   the Wix API declarations under `/wix` that the task needs. Use Search APIs to find candidates;
   read the declaration before writing an import. Read `/guides/writing-code.md`, and any file you are
   about to overwrite, in full (not a window or a search match) before writing. A write that needs
   another guide is refused with that guide's path: read it in full and write again.
3. Write the files you change: `/code.ts`, and `/trigger.json` only when the trigger changes. The
   file tools change only `/code.ts`, `/trigger.json` and
   `/scratch.ts`; they don't create, rename or delete files.
4. **Typecheck** and fix every diagnostic.
5. **Save Draft**. A new automation needs a `name`; on later saves omit `name` and `description`
   to keep them. Save Draft returns the `automationId`. A new automation is saved as a draft that
   doesn't run.
6. Read it back with **Activation Status** and report the ID, the name and whether it runs. A new
   draft reports `NEVER_PUBLISHED` until it is published or activated: report it as saved and not
   active. For a Code Automation's status, use Activation Status, not the classic Query or Get.
   After an `UPDATE` save, read `activationStatus` and `hasUnpublishedChanges`. If it is `ACTIVE`
   and has unpublished changes, tell the user the change is saved but the automation still runs
   the previous code until the draft is published, and offer Publish Draft. If it is `INACTIVE`,
   tell the user the change is saved and the automation is off: Publish Draft keeps it off, and
   only Activate turns it on.

### What needs the user's explicit agreement

These methods act outside the workspace. Call one only after the user has agreed to that specific
action in the conversation, never on your own initiative and never as a "verification" step:

- **Activate**, **Deactivate** and **Publish Draft** change what runs on the site. Activating a
  never-published draft also publishes it. Activating an already published automation does not
  publish its newer draft; the response says so.
- **Test Automation** runs the real code against real Wix APIs: if it sends an email, someone
  receives it. First call **Propose Test Payload**, show the user the payload, and test only after
  they approve it. Then read the returned `runId` with **Get Run** (with `waitSeconds` until it
  ends) and report how the run ended; the Test response alone doesn't show that it worked.
- **Run Scratch** runs `/scratch.ts` for real, with the same side effects. Use it without asking
  only for reads; any write or message needs the user's agreement first.

A save request ("create it", "save it") authorizes Save Draft only.
