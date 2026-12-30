# Publish the site

`import-site` saves the site without publishing it. Publish only when the user asks to publish, or to make the change live, and only the destination the user supplied or had created at their request.

Use the steps below for standalone CLI publishing. When a calling skill owns publishing, return to its instructions before checking any command.

## Check the command

Run `wix origami publish-site --help` first. When it is an unknown command, or the command says it is turned off, this CLI can't publish the site: tell the user to publish it from the Wix editor, and stop.

## Publish

Import every local change first ([import behavior](../playbooks/save-and-verify.md#import-behavior)), then run `wix origami publish-site -d <site>`. It publishes the main branch of the site the folder was exported from; `--site <msid>` names another one.

- It refuses while local changes are not imported, and lists them. Import them and publish again. Use `--without-local-changes` only when the user asks to publish the site as it is on Wix, leaving those changes out, and say which changes were left out, or as the site-branch case below needs.
- It refuses a folder exported from a site branch: Wix publishes only the main branch. Follow the commands it prints: `import-site --branch <main>`, then `publish-site --branch <main> --without-local-changes`. Here the flag is needed because the folder can't be checked against the main branch, and it leaves nothing out once that import succeeded.
- It refuses a folder with no sync point (`git rev-parse --verify refs/origami/synced/<msid>` fails), since its local changes can't be told apart. `import-site` refuses it too, unless `packages/site-app/.env` names a different site: follow the steps it prints to export the site again and import the changes, then publish. `--without-local-changes` also passes this check and publishes the site as it is on Wix: use it only when the user asks, as above.

Report the site's live URL and editor link that the command prints, and any local changes it left out.
When it says the site has no domain yet, offer the user domain suggestions: call the Wix MCP's `GetSuggestedDomains` with the siteId it prints.
