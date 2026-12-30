---
name: wix-headless-cold-start
description: "The fetch-and-follow entry page for Wix Headless, addressable by URL in a prompt. headless-kit.md starts a wix-headless-kit run: it installs the skill and its companions, settles the way to Wix (the Wix MCP's tools when they are connected, else the skill's bootstrap for the Wix CLI check and login), and hands off to its SKILL.md. This folder holds the page and nothing else."
---

# Wix Headless cold start

One page, `headless-kit.md`. It is given to an agent as a URL inside a prompt, for example
"build an online store using: https://www.wix.com/skills/headless-cold-start/headless-kit.md",
and does three things: install `wix-headless-kit` (shipped, verified per-solution code) and its
companions, settle the way to Wix, then open the skill's `SKILL.md`, which owns the rest of the
run. There are two ways to Wix: the Wix MCP's tools when they are in the agent's tool list (a Wix
plugin or connector: the site is provisioned and released through them, no CLI login), else the
skill's bootstrap script, `wix-headless-kit/install/bootstrap.mjs`, which checks the Wix CLI and
logs the user in.
