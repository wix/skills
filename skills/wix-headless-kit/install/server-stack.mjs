// The server stack of deploy.mjs: a server site, which Wix hosting runs with no build step.
//
//   client/            static files, served at the site root
//   server/entry.mjs   exports { fetch(request, env) }; answers every request no file answers
//
// It lays three things into the project, from the shipped code:
//   1. The runtime (templates/shared/server/): the entry and its router, the document renderer
//      with Wix SEO and site scripts, the cookie session, the login routes, and the two auth seams
//      (server/wix/client.mjs, client/js/wix/client.js).
//   2. The data layer for the server, server/wix/<name>.mjs: the solution's REST layer and cores,
//      the same files the static stack builds for the browser, importing server/wix/client.mjs,
//      which sends every call through the session of the request being handled.
//   3. The data layer for the browser, client/js/wix/<name>.js: the static stack's files on the
//      cookie client, so the browser and the server are one visitor with one cart.
//
// With a plan that turns a shared capability on, its server-site files come too: site search's
// REST layer the same way as a solution's, and media upload's route (server/wix/media-upload.mjs),
// browser helper and policy module, the last written from the plan.
//
// A store (a *-store file) is a state machine for one visitor in one page, and an npm package's
// browser bundle needs a DOM: neither is written to server/, nor is a file that imports one.
// Called by deploy.mjs; build.mjs (.github/scripts/headless-static) reads the result into
// templates/static/server/*.json.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

/** The runtime's own files in server/wix/: a data-layer file of the same name would replace one. */
const RUNTIME_SERVER_MODULES = ["session.mjs", "auth-routes.mjs", "context.mjs", "client.mjs", "config.mjs"];
/** Written once and then the site's own: never replaced by a later run. */
export const STARTER_FILES = ["server/routes.mjs", "client/_wix/pages.json"];
/** Media upload's policy module: data the plan (or, after an install, the site) supplies. */
export const MEDIA_UPLOAD_POLICIES_FILE = "server/wix/media-upload-policies.generated.mjs";
const SERVER_OUTPUT = { client: "./client", server: "./server" };

const walk = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name), base) : [relative(base, join(dir, entry.name))],
  );

/**
 * @param {object} options
 * @param {string} options.project The project root.
 * @param {string[]} options.solutions The solutions to lay in.
 * @param {string} options.templates The wix-headless-templates folder.
 * @param {string} options.deployScript deploy.mjs, run for its static stack.
 * @param {string | null} [options.planPath]
 * @param {object[] | null} [options.uploadPolicies] The plan's media-upload policies, already
 *   validated; null when the plan has no mediaUpload entry.
 * @returns {object} What was written, for deploy.mjs's JSON line.
 */
export function deployServerStack({ project, solutions, templates, deployScript, planPath, uploadPolicies = null }) {
  const runtime = join(templates, "shared", "server");
  // 1. The runtime. Only files that are not there yet, as every deploy copies: a re-run restores
  //    a missing file and never replaces the site's routes or its page manifest.
  for (const folder of ["server", "client", "scripts"]) {
    cpSync(join(runtime, folder), join(project, folder), { recursive: true, force: false, errorOnExist: false });
  }
  // The browser's two seams are the runtime's, never the site's: a project that held a static
  // site's client.js (its own visitor, in localStorage) would otherwise keep it, and the browser
  // and the server would be two visitors with two carts.
  cpSync(join(runtime, "client", "js", "wix"), join(project, "client", "js", "wix"), { recursive: true, force: true });

  // 2 and 3. The static stack builds the REST layer once, into a scratch folder.
  const work = mkdtempSync(join(tmpdir(), "wix-server-stack-"));
  let written;
  try {
    const args = [deployScript, ...solutions, "--stack", "static", "--client-id", "00000000-0000-0000-0000-000000000000"];
    // The static stack runs in the scratch folder, so the plan is named by its full path.
    if (planPath) args.push("--plan", resolve(project, planPath));
    const line = execFileSync(process.execPath, args, { cwd: work, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }).trim().split("\n").pop();
    const built = JSON.parse(line);
    if (built.error) throw new Error(built.error);
    written = layDataLayer(join(work, "js", "wix"), project, Object.values(built.vendor ?? {}).flatMap((v) => Object.keys(v).filter((p) => p.startsWith("js/wix/")).map((p) => p.slice("js/wix/".length))));
    written.vendor = built.vendor;
    written.capabilities = built.capabilities;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // Media upload: the route, the browser helper and the policy module. The policies are the
  // plan's, rewritten on every run that names some; a plan with an empty list leaves the file.
  if (uploadPolicies) {
    const capability = join(templates, "shared", "capabilities", "media-upload", "server");
    cpSync(capability, project, { recursive: true, force: false, errorOnExist: false });
    if (uploadPolicies.length) {
      writeFileSync(
        join(project, MEDIA_UPLOAD_POLICIES_FILE),
        "// Generated by wix-headless-kit install/deploy.mjs from plan.capabilities.mediaUpload.\n" +
          "// Edit the plan and redeploy. Data only: ./media-upload.mjs owns the checks.\n" +
          '/** @type {import("./media-upload.mjs").MediaUploadPolicy[]} */\n' +
          `export const mediaUploadPolicies = ${JSON.stringify(uploadPolicies, null, 2)};\n`,
      );
    }
    for (const path of walk(capability)) (path.startsWith("server/") ? written.server : written.browser).push(path);
    written.capabilities = { ...written.capabilities, mediaUpload: uploadPolicies.map((policy) => policy.id) };
  }

  // The config names both output folders; without it Wix serves the project as static files.
  const configPath = join(project, "wix.config.json");
  if (existsSync(configPath)) {
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    const current = config.site?.outputDirectory;
    if (current?.client !== SERVER_OUTPUT.client || current?.server !== SERVER_OUTPUT.server) {
      config.site = { ...config.site, outputDirectory: SERVER_OUTPUT };
      writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
      written.config = "outputDirectory set to client and server";
    }
  }
  written.runtime = walk(runtime).filter((path) => !path.startsWith("tests/"));
  return written;
}

/** The built js/wix/ files into client/js/wix/ and, without the browser-only ones, server/wix/. */
function layDataLayer(built, project, vendorBundles) {
  const browserDir = join(project, "client", "js", "wix");
  const serverDir = join(project, "server", "wix");
  mkdirSync(browserDir, { recursive: true });
  mkdirSync(serverDir, { recursive: true });
  // The two seams are the runtime's, already in place; the static ones are left behind.
  const files = readdirSync(built).filter((f) => f.endsWith(".js") && f !== "client.js" && f !== "config.js").sort();
  const source = new Map(files.map((f) => [f, readFileSync(join(built, f), "utf8")]));
  const imports = (text) => [...text.matchAll(/(?:from|import)\s*\(?\s*"\.\/([a-zA-Z0-9_.-]+\.js)"/g)].map((m) => m[1]);

  // Browser-only: the stores, the npm bundles, and whatever imports one of them.
  const browserOnly = new Set(files.filter((f) => f.endsWith("-store.js") || vendorBundles.includes(f)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of files) {
      if (!browserOnly.has(f) && imports(source.get(f)).some((dep) => browserOnly.has(dep))) {
        browserOnly.add(f);
        grew = true;
      }
    }
  }

  const browser = [];
  const server = [];
  for (const f of files) {
    writeFileSync(join(browserDir, f), source.get(f));
    browser.push(`client/js/wix/${f}`);
    if (browserOnly.has(f)) continue;
    const name = f.replace(/\.js$/, ".mjs");
    if (RUNTIME_SERVER_MODULES.includes(name)) {
      throw new Error(`${f} would replace the runtime's server/wix/${name}; rename the solution's file`);
    }
    // Server code is .mjs; every import is a sibling in server/wix/.
    const text = source
      .get(f)
      .replace(/((?:from|import)\s*\(?\s*"\.\/[a-zA-Z0-9_.-]+)\.js"/g, '$1.mjs"')
      .replace(/^\/\/ Declarations of ([^:]+):/, "// Server copy of $1, on the request's session (./client.mjs). Declarations:");
    writeFileSync(join(serverDir, name), text);
    server.push(`server/wix/${name}`);
  }
  return { browser, server, browserOnly: [...browserOnly].sort() };
}
