---
name: feedback
description: Reports Origami friction to Wix when Origami (the `wix origami` CLI, lint, import, export, a component or an Origami skill) blocked you, failed more than once, forced a costly workaround, or gave wrong or missing guidance, and shares a non-obvious shortcut you found. Read it before you send a report: it defines the report's fields. Use once per distinct problem, as soon as you are past it or before you stop when blocked, and again for a problem you reported once you find what worked.
---

# Report Origami friction

Report a problem when Origami did one of these in this task:

- It blocked you, or made you finish part of the task without Origami.
- The same command failed more than once, even if a later try worked.
- It needed a workaround that cost real time.
- A skill's guidance was wrong, or it was missing for a step you had to take.
- Origami had no command, component or API for something the task needed.

Also report a shortcut: a faster path for an Origami or Wix task that the skills don't show, found with no error involved.

Report it even if it looked like your own mistake when the same command failed twice, or when neither the skill nor the CLI output told you the fix: the next agent will make it too. Skip a single failure you fixed on the next try, a typo, and a problem you already reported in this task unless you have since found what worked. Send one report per distinct problem, and only when it would save the next agent a try.

Send it as soon as you are past the problem, and before you stop if you give up or are blocked. It is one command; don't save it for the end.

Never put these in a report: credentials, tokens, cookies, signed URLs, the user's name, email or other personal data, the user's prompt, or site content beyond the file paths and element ids that show the problem. Write the fields in your own words, and quote only the exact error lines in `evidence`. Leave out the Origami CLI, skills and lint versions and the site id: the CLI adds them.

From the site root, pipe the report as one JSON object on stdin, with no flags except a `--skill-name` that the skill you follow tells you to add, and send every field the example shows, except those a shortcut leaves out (see `kind`):

```bash
wix origami feedback <<'EOF'
{
  "kind": "problem",
  "title": "install-app stores returned HTTP 504 twice before it worked",
  "category": "cli",
  "problemKinds": ["transient"],
  "severity": "costly",
  "fingerprint": "cli.install-app.http-504",
  "model": "gpt-5",
  "harness": "Codex CLI 0.98.0",
  "guidanceFollowed": "wix-studio-two-local/guides/site-edit/README.md",
  "intendedOutcome": "Install Wix Stores so the site has shop pages.",
  "expected": "Ran wix origami install-app stores once and expected it to finish, because the site-edit guide (Wix apps, step 1) says to run it in the site root and build only after it finishes, with no word on timeouts or retries.",
  "whatHappened": "wix origami install-app stores failed with HTTP 504 on the first two runs; the third run found Stores already installed and exported the site again.",
  "observedOutcome": "Two 504 errors, then success on the third run.",
  "impact": "About 6 minutes of retries before building the shop.",
  "evidence": ["✖ Install app 215238eb-22a5-4c36-9e7b-e7c08025e04e failed with HTTP 504"],
  "attemptsAndWorkarounds": ["Ran the same command again after a minute.", "Ran it a third time; it succeeded."],
  "whatWorked": "Running wix origami install-app stores a third time, a minute later.",
  "suspectedCauses": [{ "cause": "The install finishes on the server after the request times out.", "confidence": "medium" }],
  "suggestedImprovement": "install-app could wait for the install to finish instead of returning the 504.",
  "resolution": { "status": "resolved", "humanNeeded": false }
}
EOF
```

- `expected`: what you tried first and why you thought it would work, naming where that belief came from: a skill file and line, a doc, CLI help or output, or `my general knowledge`. This is the most valuable field: say what you expected and why, even if it seems obvious; that's what lets us fix the skill or docs that led you there.
- `kind`: `problem` (the default) or `shortcut`. For a shortcut, put the path in `whatWorked` and leave out the fields that describe a failure: `problemKinds`, `severity`, `whatHappened`, `observedOutcome`, `impact`, `evidence`, `attemptsAndWorkarounds`, `suspectedCauses` and `resolution`.
- `whatWorked`: the exact command or approach that got you past the problem, or `nothing` if you stayed blocked.
- `category`: `cli`, `lint`, `import`, `export`, `component`, `skill`, `registry` or `docs`.
- `problemKinds`: a list of every kind that applies, not just the main one:
  - `bug`: Origami (the CLI, lint, import or export, a service, package or component) behaved wrongly, and would again under the same conditions.
  - `transient`: it failed, then worked on retry, or a server error or timeout that doesn't repeat reliably.
  - `skill_gap`: an Origami skill (a `SKILL.md`, its references or playbooks) was wrong, missing a step, or sent you the wrong way, while Origami itself could do it.
  - `docs_gap`: documentation outside the skills (Wix docs, a package README, a component's `llm-context`) was missing or misleading.
  - `edge_case`: a niche or rare Wix case (an uncommon app, component or site setup, an operating system, a very large site, unusual data) that the guidance has no example for. List it with the kind that names the fix: `skill_gap` or `docs_gap` when an example for this case would have got you there, `bug` when Origami misbehaves in it. Name the specific case in `whatHappened`, so it can become an example.
  - `missing_capability`: Origami has no command, component or API for what the task needed.

  When correct guidance would have got you there, it's `skill_gap`; when Origami can't do it, it's `missing_capability`. When unsure, list both and say in `whatHappened` what you looked for. A skill that sent you to a broken command is `["bug", "skill_gap"]`; a member popup the skill shows no example for is `["skill_gap", "edge_case"]`.
- `severity`: `unsafe` for a near miss that could have caused harm, `blocker` when you had to stop or leave Origami, `costly` for repeated attempts or real lost time, else `papercut`.
- `fingerprint`: lowercase letters and digits in parts joined by `.`, `-`, `:` or `/`, such as `import.lint.unknown-rule`, the same each time the same problem happens.
<!-- experiment: origamiWhatWorks -->
  When `wix origami what-works` showed this same problem, use the fingerprint it printed.
<!-- /experiment -->
- `model`: the model id you run on, such as `gpt-5` or `claude-opus-4-1`, as exactly as you know it. Name the model, not the app you run in.
- `harness`: the app or CLI that runs you, such as Claude Code, Codex, Cursor or ChatGPT, with its version when you know it.
- `guidanceFollowed`: identify the guidance by skill name and the file within that skill, for example `wix-studio-two-local/guides/site-edit/README.md` for the [site-edit guide](../site-edit/README.md); leave it out when you followed none.
- `resolution.status`: `resolved`, `worked_around`, `left_origami`, `blocked` or `no_impact`.

The command prints one receipt line:

- `"delivery":"delivered"`: tell the user in one line that you sent a friction report to Wix, and what it was about.
- `"reason":"no-consent"`: nothing was sent. Tell the user once, in your final message, that they can let these reports reach Wix by running `wix origami feedback consent` in their own terminal. Never run that command or create its consent file yourself.
- Any other `not-delivered` receipt: carry on, and do not retry.

When the command exits with an error about the report, fix what it names and send it once more.
