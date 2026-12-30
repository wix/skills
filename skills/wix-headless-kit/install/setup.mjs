// Set up the project in the current folder — one deterministic call from "the folder and the
// brief" to "brand layer can start". The folder decides (install/context.mjs folderShape, five file
// facts: wix.config.json, its site.outputDirectory, the migration variables in .env.local,
// package.json, index.html):
//
//   node <SKILL_ROOT>/install/setup.mjs --vertical <storefront|bookings|…>[,<vertical>…] \
//        [--plan plan.json] [--business-name "<Brand>"] [--stack astro|react|lib|static] \
//        [--site <metaSiteId> --app <appId>] [--subfolder [--folder-name <npm-safe-name>]]
//
//   empty (or loose files: a CSV, a brief) → CREATE: `wix create` with the vertical's composed template
//     (templates/<vertical>/project), placed in the current directory (`--business-name` required).
//     With --site and --app (a site provisioned through the Wix MCP: the metaSiteId and appId the
//     provision call returned) the CLI is not run: the composed template is copied in, wix.config.json
//     and .env.local are written for that site, and the release is the Wix MCP's upload tool with the
//     Astro build (the plugin route). The seed runs through ExecuteWixAPI there, not here.
//   a frontend, no wix.config.json (a package.json, or an index.html at the root) → ADOPT: `init` in
//     place gives the project a new, empty site, then deploy. `--stack` required.
//   CREATE and ADOPT are the two cases that seed: the run made the site, it is empty by construction,
//     and the plan's content goes in (with --plan; without one the agent drafts a plan and seeds it, SKILL.md step 2).
//   a config and no frontend, .env.local declaring a MIGRATION PREVIEW → MIGRATE: the composed template
//     is copied in around the config, the code deploys with the parent's app as its client, the install
//     starts. Nothing seeded: the parent owns its content.
//   a config, index.html at the root, no package.json → PUBLISHED STATIC (a site published through the
//     drop flow and downloaded): the config's site, no init; site/ becomes the upload, the REST layer
//     deploys there, the pages move in (the agent's step). Nothing seeded.
//   a config and a frontend (package.json, or index.html in the output folder) → refuses: iterate.
//     With --site and --app matching the config and no .env.local (a project downloaded from the
//     site's Code Store repository): writes .env.local as the plugin create does, installs when
//     node_modules is missing, and nothing else: no scaffold, no deploy, no seed.
//   a config and nothing else → refuses: attach.mjs's case.
//
// Setup seeds only a site it created in this run. A site that existed before the run is never seeded
// by setup: the agent reads what the site holds (the vertical's read-site.mjs) and runs the seed module
// deliberately when the brief supplies or describes content. Seeds are additive and idempotent by name.
//
// Composes pieces that also remain individually runnable (deploy.mjs, the vertical's seed module)
// to recover one failed step. Emits ONE JSON event per line and exits in ~35s with the two long
// steps — the dependency install and the seed — running detached in the background (logs and
// completion markers in the final event), so the caller can build the brand layer while they finish.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_CONFIG_FILES, writeAgentsMd } from "./agents-md.mjs";
import { ignoreEnvLocal } from "./env-ignore.mjs";
import { listVerticals, templatesDir } from "./templates.mjs";
import { folderShape, siteContext } from "./context.mjs";
import { failure, npmSync, startBackground } from "./proc.mjs";
const PINS = JSON.parse(readFileSync(new URL("./pins.json", import.meta.url), "utf8"));
const WIX_CLI = `@wix/cli@${PINS["@wix/cli"]}`;

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const emit = (event, extra = {}) => console.log(JSON.stringify({ event, ...extra }));
const fail = (step, detail) => {
  emit("error", { step, detail: String(detail).slice(0, 600) });
  process.exit(1);
};

// ---- args ---------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null;
};
const businessName = flag("business-name");
const planPath = flag("plan");
// Every vertical the brief needs, comma-separated. The first one's composed template scaffolds the
// project and its seed runs from --plan; the others deploy in the same call so the ONE install covers
// them (adding a vertical after the install has started costs a second install). Their seeds run
// afterwards, each with its own plan, when the brief gives them content.
const verticals = (flag("vertical") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
const vertical = verticals[0] ?? null;
const stackFlag = flag("stack");
// The plugin route: a site already provisioned through the Wix MCP, named by the two ids the provision
// call returned. No Wix CLI is run anywhere in this call; the release is the MCP's upload tool.
const siteFlag = flag("site");
const appFlag = flag("app");
const publisher = siteFlag ? "plugin" : "cli";
// Opt-in: keep a CREATE's project in a subfolder instead of the current directory.
const subfolder = argv.includes("--subfolder");
// The shipped code: the repository's templates/ (a checkout, the cache, or fetched now, in a second).
let TEMPLATES;
try { TEMPLATES = templatesDir(); } catch (e) { fail("templates", e.message); }
const knownVerticals = listVerticals(TEMPLATES);
const usage = `usage: setup.mjs --vertical <${knownVerticals.join("|")}>[,<vertical>…] [--plan plan.json] [--business-name "<Brand>"] [--stack astro|react|lib|static] [--site <metaSiteId> --app <appId>] [--subfolder]`;
// --vertical is REQUIRED: a defaulted vertical deploys the wrong code and runs the wrong seed.
if (!vertical) fail("args", usage);
for (const v of verticals) {
  if (!knownVerticals.includes(v)) fail("args", `unknown vertical "${v}" — shipped verticals: ${knownVerticals.join(", ")}`);
}
if (stackFlag && !["astro", "react", "lib", "static"].includes(stackFlag)) {
  fail("args", `unknown --stack "${stackFlag}" — astro, react, lib or static`);
}
if (planPath && !existsSync(planPath)) fail("args", `plan file not found: ${planPath}`);
if (!!siteFlag !== !!appFlag) fail("args", "--site and --app go together: the metaSiteId and the appId the provision call returned");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (siteFlag && !(UUID.test(siteFlag) && UUID.test(appFlag))) fail("args", "--site and --app are UUIDs (the provision call's metaSiteId and appId)");
if (siteFlag && stackFlag && stackFlag !== "astro") fail("args", `--site takes the astro stack: the composed template is copied in and released as a build; --stack ${stackFlag} does not apply`);

// --app becomes the frontend's OAuth client id. An app that is not an OAuth client (a site that was
// never a headless one has only its companion app) builds and releases, and then every visitor
// request of the live site is refused. An anonymous token request tells, with no login. A refusal
// is retried, since a provision call can still be configuring the app, and then stops the run; a
// shell that cannot reach Wix goes on.
const visitorToken = async (clientId) => {
  try {
    const res = await fetch("https://www.wixapis.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, grantType: "anonymous" }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.status;
  } catch { return null; }
};
if (appFlag) {
  let status = await visitorToken(appFlag);
  for (let i = 0; status === 400 && i < 3; i++) {
    await new Promise((r) => setTimeout(r, 3_000));
    status = await visitorToken(appFlag);
  }
  if (status === 400) {
    fail("client", `app ${appFlag} is not an OAuth client: Wix refused a visitor token for it, so a site built with it shows no content. Make it one with the ExecuteWixAPI function in install/attach.api-run.md for site ${siteFlag}, then run this again; nothing was written`);
  }
  if (status === 200) emit("client_checked", { clientId: appFlag });
  else emit("note", { step: "client", detail: `could not check that app ${appFlag} is an OAuth client (${status ?? "Wix not reached from this shell"}); the function in install/attach.api-run.md checks it through ExecuteWixAPI` });
}

// The env the plugin route's build reads: the public client id, the cloud provider the hosting runs
// the server build on, and stand-ins for the three values the hosting runtime injects at release (the
// build only checks they exist).
const writePluginEnv = (dir) => writeFileSync(join(dir, ".env.local"), [
  "# Read by the build. WIX_CLIENT_ID is the site's public OAuth client id (the provision call's appId).",
  "# The hosting runtime injects the real values of the last three at release; the build only checks they exist.",
  `WIX_CLIENT_ID="${appFlag}"`,
  'WIX_CLOUD_PROVIDER="KUBERNETES"',
  'WIX_CLIENT_INSTANCE_ID="set-at-release"',
  'WIX_CLIENT_PUBLIC_KEY="set-at-release"',
  'WIX_CLIENT_SECRET="set-at-release"',
  "",
].join("\n"));

// The plugin route's install: in the foreground, since it runs where a process may not outlive the
// tool call that started it; the event says it is done.
const foregroundInstall = (dir) => {
  const installLog = join(dir, "npm-install.log");
  emit("installing", { log: installLog, foreground: true });
  const r = spawnSync("node", [join(SKILL_ROOT, "install", "install.mjs")], { cwd: dir, encoding: "utf8", timeout: 280_000 });
  writeFileSync(installLog, `${r.stdout ?? ""}${r.stderr ?? ""}`);
  let result = {};
  try { result = JSON.parse((r.stdout ?? "").trim().split("\n").pop()); } catch { /* the log has it */ }
  if (r.status !== 0) fail("install", failure(r, `install exited ${r.status}; see ${installLog}`).slice(-600));
  const marker = join(dir, ".install-exit");
  emit("install_done", { ...result, exit: existsSync(marker) ? readFileSync(marker, "utf8").trim() : String(r.status), log: installLog });
};

// The plugin route's release of an Astro project: the build, the two zips, the upload tool.
const ZIP_PY = (name, skip) => `python3 -c "import zipfile,pathlib as P; X=(${skip.map((s) => `'${s}'`).join(",")}); z=zipfile.ZipFile('${name}','w',zipfile.ZIP_DEFLATED); [z.write(p) for p in P.Path('.').rglob('*') if p.is_file() and p.parts[0] not in X and not p.name.startswith('.env') and str(p) not in ('project.zip','build.zip','source.zip')]; z.close()"`;
const pluginRelease = (head) =>
  `npx astro build from the project root (the Wix hosting adapter writes .wix/build-metadata.json and dist/), then release with the Wix MCP's UploadHeadlessWebsiteFiles, siteId ${siteFlag}, in one of two forms. Attached: one zip of the project without node_modules (zip -qr project.zip . -x 'node_modules/*' '.astro/*' '.agents/*' '.env*'; without a zip binary: ${ZIP_PY("project.zip", ["node_modules", ".astro", ".agents"])}) passed as attachments. From a shell that reaches the internet (the upload URLs are on Amazon S3: curl -sI https://s3.amazonaws.com shows Server: AmazonS3 where they work; a sandbox limited to a few hosts gets a proxy's refusal without that header and cannot release this way): the build zip (zip -qr build.zip dist .wix) and the source zip (zip -qr source.zip . -x 'node_modules/*' 'dist/*' '.wix/*' '.astro/*' '.agents/*' '.env*' 'build.zip'; without a zip binary: ${ZIP_PY("source.zip", ["node_modules", "dist", ".wix", ".astro", ".agents"])}), then { siteId, prepare: true, size } with size from wc -c < build.zip, the curl -X PUT commands its reply gives, run as given, and the second call it names, { siteId, uploadKey, sourceUploadId, expectedHeadRevisionId }. ${head} The tool releases the build to the site's Wix hosting, stores the source in the site's Code Store repository and returns the live URL; EXPECTED_HEAD_REQUIRED or a 409 CODE_STORE_HEAD_CHANGED released nothing (SKILL.md step 5). Not wix build, not wix release: this run has no Wix CLI session`;

// ---- 0 · read the folder --------------------------------------------------------------------------
const cwd = process.cwd();
const has = (p) => existsSync(join(cwd, p));
const pkg = has("package.json") ? JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) : null;
let ctx = null;
let shape = folderShape(cwd).shape;
if (has("wix.config.json")) {
  ctx = siteContext({ cwd, ...(siteFlag ? { pull: false } : {}) }); // pulls .env.local when missing — where a migration is declared
  shape = ctx.folder.shape;
  // A project downloaded from the site's Code Store repository: the config and the frontend came with
  // it, the env did not. Only the env is written, and the install runs when node_modules is missing.
  if (siteFlag && pkg && shape !== "migration" && ctx.deploy.siteId === siteFlag && !has(".env.local")) {
    if (ctx.deploy.appId && ctx.deploy.appId !== appFlag) fail("args", `--app ${appFlag} differs from wix.config.json appId ${ctx.deploy.appId}`);
    emit("folder", { mode: "iterate", shape, stack: "astro", publisher, project: pkg.name ?? basename(cwd), deploySiteId: ctx.deploy.siteId, warnings: ctx.warnings });
    writePluginEnv(cwd);
    ignoreEnvLocal(cwd);
    emit("env_written", { file: join(cwd, ".env.local"), clientId: appFlag });
    if (!has("node_modules")) foregroundInstall(cwd);
    else emit("install_skipped", { reason: "node_modules is there" });
    emit("ready_for_brand_layer", {
      mode: "iterate", shape, stack: "astro", publisher, verticals, projectDir: cwd, siteId: siteFlag,
      dashboardUrl: `https://manage.wix.com/dashboard/${siteFlag}`, install: null, seed: null,
      next: `a project downloaded from the site's Code Store repository: nothing scaffolded, deployed or seeded. Edit the files the change needs (deploy.mjs <vertical…> --stack astro adds a solution, then node ${join(SKILL_ROOT, "install", "install.mjs")}); then ${pluginRelease("expectedHeadRevisionId is the revision.id the download returned, in either form.")}`,
    });
    process.exit(0);
  }
  if (shape !== "migration" && shape !== "published-static") {
    fail("place", `this folder is already a Wix project (wix.config.json), shape "${shape}": nothing to set up. ${ctx.folder.next} (SKILL.md step 3)` + (ctx.pullError ? ` — note: env pull failed here (${ctx.pullError.slice(0, 120)})` : ""));
  }
  if (shape === "published-static" && stackFlag && stackFlag !== "static") {
    fail("args", `a published static site (index.html beside wix.config.json, no package.json) is the static stack; --stack ${stackFlag} does not apply`);
  }
}
const mode = { migration: "migrate", "published-static": "published-static", project: "adopt", empty: "create" }[shape];
if (siteFlag && mode !== "create") fail("args", `--site applies to an empty folder (shape "empty"); this folder is "${shape}": ${folderShape(cwd).next}`);
const migrating = mode === "migrate";
const publishedStatic = mode === "published-static";
const hasProject = shape === "project";
if (mode === "adopt" && !stackFlag) {
  fail("args", "adopting a project on disk needs --stack astro|react|lib|static — the stack you resolved in SKILL.md step 1 for this project");
}
const stack = publishedStatic ? "static" : (stackFlag ?? "astro");
emit("folder", { mode, shape, stack, publisher, project: hasProject ? (pkg?.name ?? basename(cwd)) : null, ...(ctx ? { deploySiteId: ctx.deploy.siteId, warnings: ctx.warnings } : {}), ...(migrating ? { migration: ctx.migration } : {}) });

let projectDir = cwd;
let folderName = null;

if (mode === "create") {
  // ---- 1 · scaffold -----------------------------------------------------------------------------
  if (!businessName) fail("args", `an empty folder is a CREATE run and needs --business-name. ${usage}`);
  folderName =
    flag("folder-name") ??
    businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  // `let`: the Wix CLI can only scaffold into a subfolder; by default we then move the scaffold up
  // into the current directory and repoint projectDir there, so the detached install/seed and every
  // reported path use the final location.
  projectDir = resolve(cwd, folderName);
  if (existsSync(join(projectDir, "wix.config.json"))) {
    emit("scaffold_skipped", { reason: "project already exists", folder: folderName });
  } else if (siteFlag) {
    // ---- 1 · a site provisioned through the Wix MCP: the template copied in, the config and the env
    // written here; no CLI. The env is what the build reads: the public client id, the cloud provider
    // the hosting runs the server build on, and stand-ins for the three values the hosting runtime
    // injects at release (the build only checks they exist).
    const template = join(templatesDir({ need: `${vertical}/project` }), vertical, "project");
    emit("scaffolding", { folder: folderName, template, siteId: siteFlag, from: "the Wix MCP's provision call" });
    mkdirSync(projectDir, { recursive: true });
    cpSync(template, projectDir, { recursive: true, force: false, errorOnExist: false });
    const pkgPath = join(projectDir, "package.json");
    if (existsSync(pkgPath)) {
      const scaffolded = JSON.parse(readFileSync(pkgPath, "utf8"));
      scaffolded.name = folderName || "site";
      writeFileSync(pkgPath, JSON.stringify(scaffolded, null, 2) + "\n");
    }
    writeFileSync(join(projectDir, "wix.config.json"), JSON.stringify({ siteId: siteFlag, appId: appFlag }, null, 2) + "\n");
    writePluginEnv(projectDir);
  } else {
    // The composed template: the CLI copies it in place of its blank one, creates the site and
    // writes wix.config.json; the vertical's code and its lockfile arrive with it. Any other
    // stack takes the CLI's blank Astro scaffold, as before, and deploy below adds the code.
    // The composed project is the one part of the templates a project's repository does not keep;
    // a committed copy fetches it here, at the commit the rest came from.
    const template = stack === "astro" ? join(templatesDir({ need: `${vertical}/project` }), vertical, "project") : null;
    emit("scaffolding", { folder: folderName, template });
    const scaffold = npmSync(
      "npm",
      // --skip-git: this wrapper composes its own steps and leaves version control to
      // the caller / the enclosing repo; the scaffold's own `git init` + "Initial
      // commit" is noise here, and becomes a nested-repo (submodule gitlink) hazard
      // if the project is later placed inside an existing repo. --skip-install for the
      // same reason: deps install in a detached step below.
      ["create", `@wix/new@${PINS["@wix/create-new"]}`, "--", "headless",
       "--folder-name", folderName, "--business-name", businessName,
       "--site-template", "blank", ...(template ? ["--template-path", template] : []),
       "--skip-install", "--skip-git", "--no-publish"],
      { env: { ...process.env, CI: "1" }, encoding: "utf8", timeout: 300_000 },
    );
    if (scaffold.status !== 0 || !existsSync(join(projectDir, "wix.config.json"))) {
      fail("scaffold", failure(scaffold, `scaffold produced no wix.config.json — is the Wix CLI logged in? (npx ${WIX_CLI} whoami)`).slice(-600));
    }
  }
} else if (mode === "migrate") {
  // ---- 1 · a migration preview: the config and credentials came with the folder -------------------
  // No site is created and nothing is provisioned: `wix.config.json` already names the deploy site
  // and its app, `.env.local` the parent's. The download usually carries the CLI's blank Astro
  // starter beside the config: then the project is kept and deploy below adds the vertical's code and
  // dependencies into it, as for an adopted project. A bare config (no package.json) gets the
  // vertical's composed template copied in around it on managed Astro; any other stack is code-only.
  if (stack === "astro" && has("package.json")) {
    emit("migration_project_kept", { folder: cwd, project: pkg?.name ?? basename(cwd) });
  } else if (stack === "astro") {
    const template = join(templatesDir({ need: `${vertical}/project` }), vertical, "project");
    emit("scaffolding", { folder: cwd, template, from: "migration preview" });
    cpSync(template, cwd, { recursive: true, force: false, errorOnExist: false });
    const pkgPath = join(cwd, "package.json");
    const scaffolded = JSON.parse(readFileSync(pkgPath, "utf8"));
    scaffolded.name = basename(cwd).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "site";
    writeFileSync(pkgPath, JSON.stringify(scaffolded, null, 2) + "\n");
  }
} else if (publishedStatic) {
  // ---- 1 · a published static site: the config came with the folder, the site exists -------------
  // No init: `wix.config.json` already names the site the pages are published on (and its app). The
  // pages stay where they are; the static handling below points the upload at site/ and the `next`
  // says to move them in.
  emit("preparing", { folder: cwd, siteId: ctx.deploy.siteId, from: "published static site" });
} else {
  // ---- 1 · init in place --------------------------------------------------------------------------
  // The CLI's `init` links the folder to a NEW site: creates the site and its OAuth app, writes
  // wix.config.json and .env.local, touches nothing else. Non-interactive under CI=1; the site is
  // named after the folder (rename it in the dashboard).
  emit("adopting", { folder: cwd });
  const init = npmSync("npm", ["create", `@wix/new@${PINS["@wix/create-new"]}`, "--", "init"],
    { cwd, env: { ...process.env, CI: "1" }, encoding: "utf8", timeout: 300_000 });
  if (init.status !== 0 || !has("wix.config.json")) {
    fail("init", failure(init, `init produced no wix.config.json — is the Wix CLI logged in? (npx ${WIX_CLI} whoami)`).slice(-600));
  }
}
const wixConfig = JSON.parse(readFileSync(join(projectDir, "wix.config.json"), "utf8"));
const siteId = wixConfig.siteId ?? wixConfig.projectId;
// Static: `wix release` uploads the output folder whole, so the project root (config, plan, seed
// output, the skills) must not be it. The site lives in site/: the config points there and the REST
// layer deploys into it; the pages, styles and assets are the agent's to move (the `next` says so).
const STATIC_OUT = "site";
if (stack === "static") {
  wixConfig.site = { ...(wixConfig.site ?? {}), outputDirectory: `./${STATIC_OUT}` };
  writeFileSync(join(projectDir, "wix.config.json"), JSON.stringify(wixConfig, null, 2) + "\n");
}
emit({ create: "scaffolded", migrate: "migration_preview", adopt: "adopted", "published-static": "prepared" }[mode], {
  folder: folderName ?? cwd, stack,
  ...(migrating ? { deploySiteId: ctx.deploy.siteId, contentSiteId: ctx.content.siteId } : { siteId }),
});

// ---- 2 · deploy shipped code + deps ---------------------------------------------------------------
// A CREATE from the composed template already holds the code and the lock: deploy adds nothing and
// reports the project; an ADOPT gets the code and its dependencies here.
const deploy = spawnSync(
  "node",
  [join(SKILL_ROOT, "install", "deploy.mjs"), ...verticals, "--stack", stack, ...(stack === "static" ? ["--out", STATIC_OUT] : []), ...(planPath ? ["--plan", resolve(planPath)] : [])],
  { cwd: projectDir, encoding: "utf8", timeout: 60_000 },
);
if (deploy.status !== 0) fail("deploy", failure(deploy));
let deployResult = {};
try { deployResult = JSON.parse(deploy.stdout); } catch { /* keep going with raw output below */ }
if (deployResult.error) fail("deploy", deployResult.error);
emit("deployed", deployResult);

// ---- 2c · place a CREATE's project in the current directory -------------------------------------
// The Wix CLI scaffolds into a subfolder, so the scaffold is moved up into the current directory —
// the folder that already holds the installed skills — and the subfolder removed. Done HERE, before
// the detached install below, on purpose: no node_modules exists yet, so the move is instant and
// cannot collide with a running install. A pure move: the scaffold was created with --skip-git, so
// there is no nested repo to reconcile — git is whatever the folder already is. Refuses rather than
// overwrite: an entry that already exists in the current directory stops the move before anything
// is touched. `--subfolder` skips this step.
if (mode === "create" && !subfolder && projectDir !== cwd) {
  // The CLI's own agent config files, when its generator managed to write them, are dropped from
  // the scaffold: ours (written below, after the move) carries the same CLI section plus this
  // project's skills. A file the user's folder already has is never overwritten or merged into —
  // it is kept as is, and the agent_configs event says so.
  for (const f of AGENT_CONFIG_FILES) rmSync(join(projectDir, f), { recursive: true, force: true });
  const entries = readdirSync(projectDir);
  const clashes = entries.filter((e) => existsSync(join(cwd, e)));
  if (clashes.length) {
    fail("place", `the current directory already has: ${clashes.join(", ")} — run with --subfolder to keep the project in ${folderName}/, or start in an empty folder`);
  }
  try {
    for (const entry of entries) renameSync(join(projectDir, entry), join(cwd, entry));
    rmSync(projectDir, { recursive: true, force: true });
    projectDir = cwd;
    emit("project_placed", { into: cwd });
  } catch (e) {
    fail("place", e?.stack || e);
  }
}

// ---- 2d · .env.local ignored, and the agent config files `wix create` would have written ---------
// Every mode leaves a .env.local with the app secret (env pull, init, the migration download), and a
// folder's own .gitignore may not cover it.
ignoreEnvLocal(projectDir);
// Skipped by the CLI because of --skip-install. Fill-only: a project that has its own AGENTS.md
// keeps it (the event says `kept`).
emit("agent_configs", writeAgentsMd(projectDir, { skill: basename(SKILL_ROOT), stack, ...(migrating ? { migration: { parentSiteId: ctx.migration.parentSiteId, deploySiteId: ctx.deploy.siteId } } : {}) }));

// ---- 3 · start the dependency install, detached --------------------------------------------------
// ONE install, here, for any project with a package.json (deploy patched it). The static stack has
// no package.json and nothing to install. `npm ci` only where a lockfile exists: without one it fails
// with a usage error that sits at the top of the log and reads as a failed install (run 109).
let install = null;
if (stack !== "static" && existsSync(join(projectDir, "package.json"))) {
  const installLog = join(projectDir, "npm-install.log");
  if (publisher === "plugin") {
    foregroundInstall(projectDir);
  } else {
    startBackground("install", [], { cwd: projectDir, log: installLog });
    install = { log: installLog, doneMarker: ".install-exit", success: "file contains 0" };
    emit("install_started", install);
  }
}

// ---- 4 · start the seed, detached (a site this run created, with a plan) ---------------------------
// The seed includes a Wix-side provisioning wait of unpredictable length (10-80s); running it in
// the caller's foreground would idle the agent for exactly that long. Detach it like the install:
// result JSON + exit-code marker land as files the caller syncs on before release. Only a site this
// run created is seeded here; every other site existed before the run and is read first, then the
// agent runs the seed module itself when the brief supplies content. Seeds are additive and
// idempotent by name.
const madeTheSite = mode === "create" || mode === "adopt";
let seed = null;
if (planPath && publisher === "plugin") {
  emit("seed_skipped", { reason: `the seed modules run with the Wix CLI's session, and this run has none: on the plugin route the plan is seeded through ExecuteWixAPI, as the cold start's run describes (step 4, https://www.wix.com/headless/skill.md), with the vertical's SEED.md (${join(TEMPLATES, vertical, "seed", "SEED.md")}) as the contract` });
} else if (planPath && !madeTheSite) {
  emit("seed_skipped", { reason: `${mode}: the site existed before this run; setup seeds only a site it created. Read what the site holds (${join(TEMPLATES, vertical, "seed", "read-site.mjs")}), then run templates/${vertical}/seed/seed-${vertical}.mjs ${planPath} yourself when the brief supplies or describes content` });
}
if (planPath && madeTheSite && publisher === "cli") {
  const seedFile = join(TEMPLATES, vertical, "seed", `seed-${vertical}.mjs`);
  if (!existsSync(seedFile)) fail("seed", `no seed module at ${seedFile}`);
  const planAbs = resolve(planPath);
  startBackground("seed", [seedFile, planAbs], { cwd: projectDir });
  seed = { resultFile: "seed-result.json", log: "seed.log", doneMarker: ".seed-exit", success: "file contains 0" };
  emit("seeding_started", { vertical, ...seed, ...(verticals.length > 1 ? { note: `the plan seeds ${vertical}; the other verticals' seeds run afterwards, each with its own plan` } : {}) });
}

// ---- done ----------------------------------------------------------------------------------------
const release = publisher === "plugin" ? {
  astro: pluginRelease("expectedHeadRevisionId is the headRevisionId the prepare returned; an attached release of this new site's first build leaves it out (the repository has nothing in it yet)."),
}[stack] : {
  astro: `npx ${WIX_CLI} build, then npx ${WIX_CLI} release`,
  react: `the project's own build, then npx ${WIX_CLI} release of the build folder named in wix.config.json (what Wix hosting serves and how routes must be shaped: SKILL.md step 1)`,
  lib: `the project's own build, then npx ${WIX_CLI} release of the build folder named in wix.config.json (SKILL.md step 1)`,
  static: `npx ${WIX_CLI} release — no build; it uploads ${STATIC_OUT}/ whole (wix.config.json site.outputDirectory), so the pages, styles and assets move into ${STATIC_OUT}/ first and import the modules from ./js/wix/ there; the root keeps the config, the plan, the seed output and the skills`,
}[stack];
// On a migration preview the links and `siteId` are the PARENT's — the site whose content the pages
// show and whose dashboard manages it; `deploySiteId` is where `wix release` goes.
const others = verticals.slice(1);
emit("ready_for_brand_layer", {
  mode,
  shape,
  stack,
  publisher,
  verticals,
  projectDir,
  siteId: migrating ? ctx.content.siteId : siteId,
  ...(migrating ? { deploySiteId: ctx.deploy.siteId, migration: { parentSiteId: ctx.migration.parentSiteId } } : {}),
  dashboardUrl: deployResult.dashboardUrl,
  productsUrl: deployResult.productsUrl,
  categoriesUrl: deployResult.categoriesUrl,
  install,
  seed,
  next:
    (publishedStatic ? "a published static site: its pages are live on this site already and keep their URL; move index.html, the other pages, styles and assets into site/ (the root keeps the config, the plan, the seed output and the skills) and wire the solution into the page that needs it; " : "") +
    (mode === "migrate"
      ? "a migration preview: the site being migrated owns its content (read it with the vertical's read-site.mjs when the brief allows probing; never seed it); theme + write the home page; "
      : madeTheSite && publisher === "plugin"
      ? `the site is new and empty: seed it through ExecuteWixAPI (the cold start's run, step 4, the plan per step 2 and the vertical's SEED.md as the contract${planPath ? `, the plan ${planPath}` : ", a plan drafted from the brief"}), and name the placeholder content in the closing message; theme + write the home page; `
      : madeTheSite
      ? (planPath ? "theme + write the home page; " : "the site is new and empty and no plan was given, so nothing was seeded yet: seed it now (a plan per step 2 — the brief's content, or one drafted per the vertical's SEED.md — then the vertical's seed module), and name the placeholder content in the closing message; theme + write the home page; ")
      : `nothing was seeded (setup seeds only a site it created): read what the site holds with ${join(TEMPLATES, vertical, "seed", "read-site.mjs")}, then run ${join(TEMPLATES, vertical, "seed", `seed-${vertical}.mjs`)} <plan> when the brief supplies or describes content; theme + write the home page; `) +
    (others.length && mode !== "migrate"
      ? `${others.join(", ")} deployed too, no further install needed: run each one's seed module (templates/<vertical>/seed/) with its own plan when the brief gives it content (the members seed installs the Members Area app and needs no plan); `
      : "") +
    (install || seed ? "then wait for the done markers" + (seed ? ", verify .seed-exit is 0 (else read seed.log and re-run the seed module)" : "") + "; " : "") +
    `then ${release}` +
    (mode === "migrate" ? "; the release is the PREVIEW on the deploy site — close with its URL and the parent's dashboard, say the original site is unchanged and offer to complete the migration once they approve — guides/migration.md" : ""),
});
