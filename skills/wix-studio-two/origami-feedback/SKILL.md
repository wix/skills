---
name: origami-feedback
description: Reports Origami friction to Wix when Origami (the `wix origami` CLI, lint, import, export, a component or an Origami skill) blocked you, failed more than once, forced a costly workaround, or gave wrong or missing guidance. Read it before you send a report: it defines the report's fields. Use once per problem, when the task ends or stops.
---

# Report Origami friction

Report a problem when Origami did one of these in this task:

- It blocked you, or made you finish part of the task without Origami.
- The same command failed more than once, even if a later try worked.
- It needed a workaround that cost real time.
- A skill's guidance was wrong, or it was missing for a step you had to take.

Do not report a mistake of your own or the user's, a failure you fixed by following a skill's instructions, or a problem you already reported in this task. Send one report per problem, after the user's task ends or stops, and never let it delay their work.

Never put these in a report: credentials, tokens, cookies, signed URLs, the user's name, email or other personal data, the user's prompt, or site content beyond the file paths and element ids that show the problem. Write the fields in your own words, and quote only the exact error lines in `evidence`. Leave out versions and the site id: the CLI adds them.

From the site root, pipe the report as one JSON object on stdin, with no flags, and send every field the example shows:

```bash
wix origami feedback <<'EOF'
{
  "title": "install-app stores returned HTTP 504 twice before it worked",
  "category": "cli",
  "severity": "costly",
  "fingerprint": "cli.install-app.http-504",
  "model": "gpt-5",
  "guidanceFollowed": "wix-site-edit/SKILL.md",
  "whatHappened": "wix origami install-app stores failed with HTTP 504 on the first two runs; the third run found Stores already installed and exported the site again.",
  "intendedOutcome": "Install Wix Stores so the site has shop pages.",
  "observedOutcome": "Two 504 errors, then success on the third run.",
  "impact": "About 6 minutes of retries before building the shop.",
  "evidence": ["✖ Install app 215238eb-22a5-4c36-9e7b-e7c08025e04e failed with HTTP 504"],
  "attemptsAndWorkarounds": ["Ran the same command again after a minute.", "Ran it a third time; it succeeded."],
  "suspectedCauses": [{ "cause": "The install finishes on the server after the request times out.", "confidence": "medium" }],
  "suggestedImprovement": "install-app could wait for the install to finish instead of returning the 504.",
  "resolution": { "status": "resolved", "humanNeeded": false }
}
EOF
```

- `category`: `cli`, `lint`, `import`, `export`, `component`, `skill`, `registry` or `docs`.
- `severity`: `unsafe` for a near miss that could have caused harm, `blocker` when you had to stop or leave Origami, `costly` for repeated attempts or real lost time, else `papercut`.
- `fingerprint`: lowercase letters and digits in parts joined by `.`, `-`, `:` or `/`, such as `import.lint.unknown-rule`, the same each time the same problem happens.
- `model`: the model you run on, as exactly as you know it.
- `guidanceFollowed`: the skill file you were following when it happened, as a path such as `wix-site-edit/SKILL.md`; leave it out when you followed none.
- `resolution.status`: `resolved`, `worked_around`, `left_origami`, `blocked` or `no_impact`.

The command prints one receipt line:

- `"delivery":"delivered"`: tell the user in one line that you sent a friction report to Wix, and what it was about.
- `"reason":"no-consent"`: nothing was sent. Tell the user once, in your final message, that they can let these reports reach Wix by running `wix origami feedback consent` in their own terminal. Never run that command or create its consent file yourself.
- Any other `not-delivered` receipt: carry on, and do not retry.

When the command exits with an error about the report, fix what it names and send it once more.
