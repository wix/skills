// Deploy the shipped code into the project. Run from the PROJECT ROOT:
//
//   node <SKILL_ROOT>/install/deploy.mjs <vertical> [<vertical> …] --stack astro|react [--client-id <id>] [--plan plan.json]
//
//   --stack astro  (default) — copies each vertical's framework-agnostic core (app/) AND its
//                  Astro overlay (app-astro/: pages, layouts) into src/. Ambient auth: no
//                  client id is needed or written.
//   --stack react  — copies only the core (app/) into src/, and writes the public OAuth
//                  client id into src/wix/config.ts (pass --client-id, or it's read from
//                  wix.config.json's appId when present).
//   --stack lib    — a bundled JS project that isn't React (Vue, Svelte, Solid, plain Vite): copies
//                  ONLY the data layer — shared app/wix/ (sdk, media, money, config, phone-core) and each
//                  vertical's app/wix/<vertical>/ (data layer, cart store, types, *-core rules) —
//                  none of which imports React; writes the client id like react. No hooks, no
//                  components, no global.css, no Tailwind deps. The agent writes its framework's
//                  stores and components against the same DTO contracts.
//   --stack static — a site with NO bundler (plain HTML/CSS/JS): composes the REST layer flat into
//                  <out>/js/wix/ — shared/rest/ (client, media, config), the phone field's rules + each vertical's rest/ + the
//                  vertical's transport-agnostic core files (types, *-core) from its app/ — writes
//                  the client id, and strips it to browser-ready ESM with tsc (comments kept, the
//                  .ts sources kept beside the .js). No package.json is touched. Every vertical
//                  with a rest/ folder is supported. `--out <dir>` (default: the project root)
//                  is the folder the site is served from — the one wix.config.json's
//                  site.outputDirectory points at — so the modules land where the pages import
//                  them and nothing else in the project gets uploaded. npm packages a layer
//                  runs on in the browser (events: the seating rules and the seat map) land
//                  beside them as their packages' browser bundles, at the versions the
//                  solution's lock pins (install/vendor.mjs).
//
//   --stack server — a server site: client/ (served) and server/entry.mjs (run), no build and no
//                  package.json. Lays in the runtime from templates/shared/server/, each
//                  vertical's REST layer and cores for the server (server/wix/<name>.mjs, calling
//                  Wix through the session of the request being handled) and for the browser
//                  (client/js/wix/<name>.js, with the stores, on the session cookie), and sets
//                  wix.config.json site.outputDirectory to { client, server }. The site's own
//                  server/routes.mjs and client/_wix/pages.json are never replaced.
//                  install/server-stack.mjs does it.
//
// TWO mechanisms, driven by the same vertical arguments:
// 1. Recursive file copy with force:false — only files that AREN'T there yet are written, so
//    a re-run restores missing files without clobbering edits, and a later call can add a
//    vertical safely. Verticals ship at disjoint paths (src/wix/<vertical>/,
//    src/components/<vertical>/, …), so they never collide with each other.
// 2. package.json dependency patch — after the copy, any dependency the copied code imports
//    that is absent from BOTH dependencies and devDependencies is added to dependencies
//    (fill-only: an existing version range always wins). The script never runs npm install —
//    it only makes package.json truthful about what src/ imports; installing is the caller's
//    one command afterwards.
import {
  cpSync,
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { templatesDir } from "./templates.mjs";
import { satisfies, syncLockRoot } from "./lock.mjs";
import { blankStarter, siteContext } from "./context.mjs";
const PINS = JSON.parse(readFileSync(new URL("./pins.json", import.meta.url), "utf8"));
const WIX_CLI = `@wix/cli@${PINS["@wix/cli"]}`;

const SKILL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The shipped code: the repository's templates/ (a checkout, the cache, or fetched now).
const REF = templatesDir();
const PROJECT = process.cwd();
const SRC = join(PROJECT, "src");
const CONFIG_TS = join(SRC, "wix", "config.ts");
const PKG_JSON = join(PROJECT, "package.json");

// The vertical registry: every directory under templates/ that ships an app/ is a vertical.
const VERTICALS = readdirSync(REF, { withFileTypes: true })
  .filter(
    (d) =>
      d.isDirectory() &&
      existsSync(join(REF, d.name, "app")) &&
      d.name !== "shared" &&
      d.name !== "blank",
  )
  .map((d) => d.name);

// What the shipped code imports, declared per layer (version ranges are the ones the shipped
// code was verified against). react/astro/typescript/@wix/astro* are scaffold-owned — never
// listed here. A new vertical adds its own entry; the patch logic below never changes.
const SHARED_DEPS = {
  "@wix/sdk": "^1.21.5",
  // The shipped components style themselves with Tailwind v4 utilities reading the @theme
  // tokens in styles/global.css (the same system the official Wix headless templates use).
  tailwindcss: "^4.1.7",
  "@tailwindcss/vite": "^4.1.7",
};
const CAPABILITY_DEPS = {
  "media-upload": {
    "@wix/media": "^1.0.271",
    "@wix/essentials": "^1.0.10",
    // the endpoint reads the caller's own session for a members policy
    "@wix/members": "^1.0.511",
  },
  "site-search": {
    "@wix/search": "^1.0.90",
  },
  "embedded-checkout": {
    "@wix/headless-embedded-checkout": "^0.0.3",
    // The redirect session's preload intent, in 1.0.132.
    "@wix/redirects": "^1.0.132",
  },
};
const SITE_SEARCH = join("shared", "capabilities", "site-search");
// The Wix checkout in an iframe over the page: ships with every solution whose flow ends in it.
const EMBEDDED_CHECKOUT = join("shared", "capabilities", "embedded-checkout");
const CHECKOUT_VERTICALS = ["storefront", "bookings", "rentals", "restaurants", "donations"];
const VERTICAL_DEPS = {
  storefront: {
    core: {
      "@wix/stores": "^1.0.888",
      "@wix/categories": "^1.0.220",
      "@wix/ecom": "^1.0.2451",
      "@wix/redirects": "^1.0.125",
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.6",
    },
  },
  bookings: {
    core: {
      "@wix/bookings": "^1.0.1650",
      "@wix/auto_sdk_ecom_cart-v-2": "^1.0.192",
      "@wix/forms": "^1.0.500",
      "@wix/redirects": "^1.0.125",
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.6",
    },
  },
  rentals: {
    // A rental is a Bookings service with rentals-specific values: the same SDK modules as bookings.
    core: {
      "@wix/bookings": "^1.0.1650",
      "@wix/auto_sdk_ecom_cart-v-2": "^1.0.192",
      "@wix/redirects": "^1.0.125",
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.6",
    },
  },
  blog: {
    core: {
      "@wix/blog": "^1.0.645",
      "@wix/ricos": "^11.17.0", // the viewer-only entry @wix/ricos/viewer
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.10", // WIX_APPS.blogs needs ≥1.0.10
    },
  },
  cms: {
    core: {
      "@wix/data": "^1.0.512",
    },
    astro: {
      "@wix/seo": "^1.0.137", // the first range whose SEO service resolves a CMS item (WIX_DATA_PAGE_ITEM)
    },
  },
  forms: {
    core: {
      "@wix/forms": "^1.0.501",
    },
  },
  events: {
    core: {
      "@wix/events": "^1.0.860",
      "@wix/redirects": "^1.0.125",
      "@wix/seatings": "^1.0.151",
      // Wix's seating rules (places, the selection, the invoice, the reservation lines) for the seating store.
      "@wix/events-registration-core": "^1.12.0",
    },
    // The seat picker's map: astro and react render its component; lib mounts its standalone bundle
    // (`@wix/seating-plan-viewer/standalone`, React inside), so it needs no React of its own.
    ui: {
      "@wix/seating-plan-viewer": "^1.0.12",
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.10",
    },
  },
  members: {
    core: {
      "@wix/members": "^1.0.511",
    },
  },
  portfolio: {
    core: {
      "@wix/portfolio": "^1.0.229",
    },
  },
  "pricing-plans": {
    core: {
      "@wix/pricing-plans": "^1.0.378",
      "@wix/redirects": "^1.0.125",
    },
  },
  restaurants: {
    core: {
      "@wix/restaurants": "^1.0.525",
      "@wix/table-reservations": "^1.0.397",
      "@wix/ecom": "^1.0.2454",
      "@wix/redirects": "^1.0.125",
    },
  },
  faq: {
    core: {
      "@wix/faq": "^1.0.76",
    },
    // no astro block: the FAQ page is a plain page (no wixMetadata item routing); its JSON-LD is inline
  },
  donations: {
    core: {
      "@wix/donations": "^1.0.64",
      "@wix/ecom": "^1.0.2454",
      "@wix/redirects": "^1.0.125",
    },
  },
  ecom: {
    // The catalog is a CMS collection; the cart, the checkout redirect and the order read are eCom.
    core: {
      "@wix/data": "^1.0.512",
      "@wix/ecom": "^1.0.2454",
      "@wix/redirects": "^1.0.125",
    },
    astro: {
      "@wix/essentials": "^1.0.6", // the server-priced checkout endpoint elevates its one call
    },
  },
  "online-programs": {
    core: {
      "@wix/online-programs": "^1.0.263",
      // the plan checkout of a program sold through a pricing plan
      "@wix/redirects": "^1.0.125",
    },
    astro: {
      "@wix/seo": "^1.0.79",
      "@wix/essentials": "^1.0.6",
    },
  },
};

// Every astro project on Wix hosting gets Wix's CDN cache provider; nothing is cached until a route
// opts in. A vertical opts its public routes in by shipping <vertical>/route-rules.json (Astro route
// rules: pattern → rule); a page the agent writes opts in with its own routeRules entry.
const ROUTE_RULES_FILE = "route-rules.json";
// The adapter is scaffold-owned, but its cache provider (`/cache`) ships from 3.0.2 on.
const CACHE_ADAPTER = "@wix/astro-wix-hosting-adapter";
const CACHE_ADAPTER_RANGE = "^3.0.2";
// A cached route must render with the shared anonymous identity, which @wix/astro has from 3.1.0 on.
// The floor is 3.2.0, the first release with `htmlEmbeds.skipStaticSeoTagsOnItemPages`, which the
// scaffold's astro.config.mjs sets and an item page that renders <SEO.Tags> needs.
const IDENTITY_PACKAGE = "@wix/astro";
const IDENTITY_RANGE = "^3.2.0";

const COPY = { recursive: true, force: false, errorOnExist: false };


// ---- args ---------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--")
    ? argv[i + 1]
    : null;
};
const stack = flag("stack") ?? "astro";
const clientIdFlag = flag("client-id");
const planPath = flag("plan");
const outDir = flag("out");
const flagArgs = new Set(
  ["--stack", "--client-id", "--plan", "--out", stack, clientIdFlag, planPath, outDir].filter(Boolean),
);
const requested = [...new Set(argv.filter((a) => !flagArgs.has(a)))];

const embeddedCheckout = requested.some((v) => CHECKOUT_VERTICALS.includes(v));

const result = { stack, verticals: [], skillRoot: SKILL_ROOT, templates: REF };

if (!["astro", "react", "lib", "static", "server"].includes(stack)) {
  console.log(
    JSON.stringify({
      error: `unknown --stack "${stack}" — expected astro|react|lib|static|server`,
    }),
  );
  process.exit(1);
}

let plan = {};
if (planPath) {
  if (!existsSync(planPath)) {
    console.log(JSON.stringify({ error: `plan file not found: ${planPath}` }));
    process.exit(1);
  }
  try {
    plan = JSON.parse(readFileSync(planPath, "utf8"));
  } catch (error) {
    console.log(JSON.stringify({ error: `invalid --plan JSON: ${error.message}` }));
    process.exit(1);
  }
}

const uploadPolicies = plan.capabilities?.mediaUpload?.policies ?? [];
if (!Array.isArray(uploadPolicies)) {
  console.log(JSON.stringify({ error: "plan.capabilities.mediaUpload.policies must be an array" }));
  process.exit(1);
}
const validUploadPolicy = (policy) =>
  Boolean(policy) &&
  typeof policy.id === "string" &&
  Array.isArray(policy.accept) &&
  policy.accept.every((mime) => typeof mime === "string") &&
  Number.isSafeInteger(policy.maxBytes) &&
  policy.maxBytes >= 1 &&
  (policy.audience === undefined || policy.audience === "members" || policy.audience === "visitors");
const UPLOAD_POLICY_SHAPE = 'each mediaUpload policy needs id, accept: string[], positive integer maxBytes, and optionally audience: "members" (default) | "visitors"';
// Site search is on when the plan carries the entry (`{}` is enough; `true` too). Its fields are
// data for the generated config; the shipped core drops unknown type names, so only shapes are checked.
const siteSearchEntry = plan.capabilities?.siteSearch;
const siteSearch = siteSearchEntry === true ? {} : siteSearchEntry && typeof siteSearchEntry === "object" ? siteSearchEntry : null;
if (siteSearchEntry != null && siteSearchEntry !== false && !siteSearch) {
  console.log(JSON.stringify({ error: "plan.capabilities.siteSearch must be an object (or true)" }));
  process.exit(1);
}
if (siteSearch) {
  const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
  const map = (v) => v === undefined || (v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string"));
  if ((siteSearch.types !== undefined && !strings(siteSearch.types)) || !map(siteSearch.routes) || !map(siteSearch.labels)) {
    console.log(JSON.stringify({ error: "plan.capabilities.siteSearch: types must be string[]; routes and labels must be objects of strings" }));
    process.exit(1);
  }
}
// The generated file is data only; the shipped core resolves defaults (types, routes, labels) from it.
const siteSearchConfigSource = () =>
  `// Generated by wix-headless-kit install/deploy.mjs from plan.capabilities.siteSearch.\n` +
  `// Edit the plan and redeploy. Defaults for anything omitted are in search-core.ts (resolveConfig).\n` +
  `export const siteSearchPlan = ${JSON.stringify(siteSearch, null, 2)};\n`;
// ---- server stack: a server site (client/ + server/entry.mjs), no build ----------------------------
if (stack === "server") {
  const missing = requested.filter((v) => !existsSync(join(REF, v, "rest")));
  if (missing.length) {
    console.log(JSON.stringify({ error: `no rest/ layer yet for ${missing.map((v) => `"${v}"`).join(", ")} — the server stack ships: ${VERTICALS.filter((v) => existsSync(join(REF, v, "rest"))).join(", ")}` }));
    process.exit(1);
  }
  if (!uploadPolicies.every(validUploadPolicy)) {
    console.log(JSON.stringify({ error: UPLOAD_POLICY_SHAPE }));
    process.exit(1);
  }
  const { deployServerStack } = await import("./server-stack.mjs");
  try {
    // A plan with a mediaUpload entry ships the upload route; its policies are the route's data.
    const written = deployServerStack({ project: PROJECT, solutions: requested, templates: REF, deployScript: fileURLToPath(import.meta.url), planPath, uploadPolicies: plan.capabilities?.mediaUpload ? uploadPolicies : null });
    result.verticals = requested.filter((v) => VERTICALS.includes(v));
    Object.assign(result, written);
    result.note = `a server site: Wix serves client/ at the site root and runs server/entry.mjs for every other request, with no build. Write the pages as routes in server/routes.mjs; a handler imports the data layer from ./wix/<name>.mjs (${written.server.filter((p) => !/-(core|types)\.mjs$|\.generated\.mjs$|\/(media|rich-content)\.mjs$/.test(p)).join(", ")}) and calls it as the request's visitor or member. Browser scripts import /js/wix/<name>.js, the same functions and the stores, on the session cookie the server set. Register each public page in client/_wix/pages.json. The solution's server.md is the playbook.${written.capabilities?.mediaUpload ? " mediaUpload: add mediaUploadRoute from ./wix/media-upload.mjs to the routes; a page uploads with uploadMedia from /js/wix/media-upload.js." : ""}`;
  } catch (error) {
    console.log(JSON.stringify({ ...result, error: `server stack: ${error.message}` }));
    process.exit(1);
  }
  console.log(JSON.stringify(result));
  process.exit(0);
}

// ---- static stack: the REST layer, composed flat and stripped ------------------------------------
if (stack === "static") {
  const { npmSync } = await import("./proc.mjs");
  const { rmSync } = await import("node:fs");
  const OUT = outDir ? resolve(PROJECT, outDir) : PROJECT;
  const JS = join(OUT, "js", "wix");
  result.out = outDir ?? ".";
  // The client id the browser mints visitor tokens with: --client-id, else the CONTENT app from
  // .env.local (`wix env pull`; on a migration preview the parent site's app), else the config's appId.
  let clientId = clientIdFlag ?? (existsSync(join(PROJECT, "wix.config.json")) ? siteContext({ cwd: PROJECT }).content.clientId : null);
  if (!clientId) {
    console.log(JSON.stringify({ error: `static stack needs the public OAuth client id — run \`npm create @wix/new@${PINS["@wix/create-new"]} init\` here first, or pass --client-id` }));
    process.exit(1);
  }
  const missing = requested.filter((v) => !existsSync(join(REF, v, "rest")));
  if (missing.length) {
    console.log(JSON.stringify({ error: `no rest/ layer yet for ${missing.map((v) => `"${v}"`).join(", ")} — the static stack ships: ${VERTICALS.filter((v) => existsSync(join(REF, v, "rest"))).join(", ")}` }));
    process.exit(1);
  }
  // The npm packages a layer runs on in the browser (install/vendor.mjs), at the versions each
  // solution's lock pins. A bundle that can't be had (a locked version without it, or a failed fetch)
  // leaves out the store files that need it.
  const { VENDOR, bundleSource, packBundles } = await import("./vendor.mjs");
  const { mkdtempSync: mkdtemp } = await import("node:fs");
  const { tmpdir: tmp } = await import("node:os");
  const vendorWork = mkdtemp(join(tmp(), "wix-vendor-"));
  // tsc reads the imported packages' declarations from here while stripping; it never ships.
  const TYPES = join(JS, "node_modules");
  process.on("exit", () => {
    rmSync(vendorWork, { recursive: true, force: true });
    rmSync(TYPES, { recursive: true, force: true });
  });
  const vendored = [];
  const leftOut = new Set();
  for (const vertical of requested) {
    if (!VENDOR[vertical]) continue;
    let got;
    try {
      got = packBundles(vertical, join(REF, vertical, "project", "package-lock.json"), vendorWork);
    } catch (e) {
      console.log(JSON.stringify({ ...result, error: `browser bundles for ${vertical}: ${e.message}` }));
      process.exit(1);
    }
    if (got.missing) {
      for (const f of VENDOR[vertical].needs) leftOut.add(f);
      result.vendor = { ...result.vendor, [vertical]: { leftOut: VENDOR[vertical].needs, why: got.missing } };
    } else {
      vendored.push(...got.packages);
      result.vendor = { ...result.vendor, [vertical]: Object.fromEntries(got.packages.map((p) => [`js/wix/${p.as}`, `${p.name}@${p.version}`])) };
    }
  }
  // Only files that aren't there yet — a re-run restores, never clobbers (same as the copy below).
  cpSync(join(REF, "shared", "rest"), JS, COPY);
  // The Ricos renderer the cores import (../rich-content in the app layout), the same file on every stack.
  cpSync(join(REF, "shared", "app", "wix", "rich-content.ts"), join(JS, "rich-content.ts"), COPY);
  // The phone field's rules and country list (../phone-core in the app layout), the same two files on every stack.
  for (const f of ["phone-core.ts", "phone-countries.ts"]) cpSync(join(REF, "shared", "app", "wix", f), join(JS, f), COPY);
  // Every layer with a rest/ twin: the requested verticals, plus the site-search capability when the
  // plan turns it on (same shape — rest/ beside app/wix/<name>/ — at templates/shared/capabilities).
  const layers = requested.map((vertical) => [vertical, join(REF, vertical)]);
  if (siteSearch) layers.push(["site-search", join(REF, SITE_SEARCH)]);
  if (embeddedCheckout) layers.push(["embedded-checkout", join(REF, EMBEDDED_CHECKOUT)]);
  for (const [vertical, root] of layers) {
    cpSync(join(root, "rest"), JS, COPY);
    // The vertical's transport-agnostic core: types, every *-core.ts, and every *-store.ts under its
    // app/wix/<vertical>/ — the stores are the hooks' logic without React, over the same function
    // names the REST twin exports, so they run against it unchanged.
    const appWix = join(root, "app", "wix", vertical);
    for (const f of readdirSync(appWix)) {
      // Every vertical has a types.ts; flat in one folder they would collide, so each lands as
      // <vertical>-types.ts and the vertical's own files are pointed at it below.
      if (f === "types.ts") cpSync(join(appWix, f), join(JS, `${vertical}-types.ts`), COPY);
      // A store file whose browser bundle couldn't be had (install/vendor.mjs): its pages say so.
      else if (leftOut.has(f)) continue;
      // *.generated.ts: data a core file imports (the forms' per-country address templates).
      else if (f.endsWith("-core.ts") || f.endsWith("-store.ts") || f.endsWith(".generated.ts")) cpSync(join(appWix, f), join(JS, f), COPY);
    }
    const own = new Set([...readdirSync(join(root, "rest")), ...readdirSync(appWix)].filter((f) => f.endsWith(".ts") && f !== "types.ts"));
    for (const f of own) {
      const fp = join(JS, f);
      if (!existsSync(fp)) continue;
      const src = readFileSync(fp, "utf8");
      // The rest/ files import their real paths in the templates (../../shared/rest/client.js,
      // ../app/wix/<vertical>/cart-core.js); flat in one folder, every import is a sibling.
      const fixed = src
        .replace(/from\s+"\.{1,2}\/(?:[^"]*\/)([^"/]+)"/g, 'from "./$1"')
        .replace(/from\s+"\.\.\/([^"/]+)"/g, 'from "./$1"')
        .replace(/from\s+"\.\/types(?:\.js)?"/g, `from "./${vertical}-types.js"`);
      if (fixed !== src) writeFileSync(fp, fixed);
    }
    if (VERTICALS.includes(vertical)) result.verticals.push(vertical);
  }
  if (siteSearch) {
    // The REST twin imports the plan as data from beside it (shared/rest already owns config.ts).
    writeFileSync(join(JS, "site-search-config.generated.ts"), siteSearchConfigSource());
    result.capabilities = { ...result.capabilities, siteSearch: true };
  }
  // Browser ESM resolves nothing: every relative import needs its .js. The rest/ files are written
  // that way; the files borrowed from app/wix/ are bundler-style and get the suffix here.
  for (const f of readdirSync(JS).filter((f) => f.endsWith(".ts"))) {
    const src = readFileSync(join(JS, f), "utf8");
    const fixed = src.replace(/(from\s+"\.\/[^"]+?)(?<!\.js)"/g, '$1.js"');
    if (fixed !== src) writeFileSync(join(JS, f), fixed);
  }
  // The bundles: replaced on every run (they are the package's, at the locked version). A package
  // the TypeScript imports gets its declarations under TYPES for the strip; the import is pointed at
  // the bundle once tsc is done.
  for (const pkg of vendored) {
    writeFileSync(join(JS, pkg.as), bundleSource(pkg));
    if (pkg.importedAs) cpSync(pkg.dir, join(TYPES, ...pkg.importedAs.split("/")), { recursive: true });
  }
  const cfg = join(JS, "config.ts");
  const current = readFileSync(cfg, "utf8");
  if (/WIX_CLIENT_ID: string = ""/.test(current)) {
    writeFileSync(cfg, current.replace(/WIX_CLIENT_ID: string = ""/, `WIX_CLIENT_ID: string = "${clientId}"`));
    result.clientId = "written";
  } else {
    result.clientId = "already_set";
  }
  // Strip to ESM with tsc — comments are the spec for whoever reads js/wix/, so they stay.
  const sources = readdirSync(JS).filter((f) => f.endsWith(".ts")).map((f) => join(JS, f));
  const tsc = npmSync(
    "npx",
    ["-y", "-p", `typescript@${PINS.typescript}`, "tsc", ...sources, "--outDir", JS, "--module", "esnext", "--target", "es2022",
     "--moduleResolution", "bundler", "--lib", "es2022,dom", "--strict", "--skipLibCheck", "--removeComments", "false"],
    { encoding: "utf8", timeout: 180_000 },
  );
  if (tsc.status !== 0) {
    console.log(JSON.stringify({ ...result, error: `tsc strip failed: ${(tsc.stdout || tsc.stderr || tsc.error?.message || `exit ${tsc.status}`).slice(-800)}` }));
    process.exit(1);
  }
  rmSync(join(JS, "tsconfig.json"), { force: true });
  // Each .js opens with its declarations as // lines: the exports, their arguments and what they
  // return, so the file carries its own contract where a host serves no .ts (a Wix drop keeps
  // only listed extensions, and .ts is not one). The code below keeps its comments, so the header
  // is the bare signatures; a *-types file has no code, so its header keeps the field comments.
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const declare = (removeComments) => {
    const dir = mkdtempSync(join(tmpdir(), "wix-decl-"));
    const run = npmSync(
      "npx",
      ["-y", "-p", `typescript@${PINS.typescript}`, "tsc", ...sources, "--declaration", "--emitDeclarationOnly", "--outDir", dir,
       "--module", "esnext", "--target", "es2022", "--moduleResolution", "bundler", "--lib", "es2022,dom", "--strict",
       "--skipLibCheck", "--removeComments", String(removeComments)],
      { encoding: "utf8", timeout: 180_000 },
    );
    if (run.status !== 0) {
      console.log(JSON.stringify({ ...result, error: `tsc declarations failed: ${(run.stdout || run.stderr || run.error?.message || `exit ${run.status}`).slice(-800)}` }));
      process.exit(1);
    }
    return dir;
  };
  const bare = declare(true);
  const commented = declare(false);
  for (const f of readdirSync(JS).filter((f) => f.endsWith(".js") && f !== "config.js")) {
    const name = f.replace(/\.js$/, ".d.ts");
    const from = join(name.endsWith("-types.d.ts") ? commented : bare, name);
    if (!existsSync(from)) continue;
    const lines = readFileSync(from, "utf8").trimEnd().split("\n").filter((l) => l.trim() !== "export {};");
    if (!lines.length) continue;
    const header = [`// Declarations of ${f.replace(/\.js$/, ".ts")}: what this file exports, their arguments and what they return.`,
      ...lines.map((l) => (l ? `// ${l}` : "//")), ""].join("\n");
    writeFileSync(join(JS, f), header + readFileSync(join(JS, f), "utf8"));
  }
  rmSync(bare, { recursive: true, force: true });
  rmSync(commented, { recursive: true, force: true });
  rmSync(TYPES, { recursive: true, force: true });
  // A page imports js/wix/ files and nothing else: a package import becomes its bundle beside it.
  for (const pkg of vendored.filter((p) => p.importedAs)) {
    const from = new RegExp(`(from\\s*|import\\s*\\(\\s*)"${pkg.importedAs.replace(/[/]/g, "\\/")}"`, "g");
    for (const f of readdirSync(JS).filter((f) => /\.(?:js|ts)$/.test(f) && f !== pkg.as)) {
      const src = readFileSync(join(JS, f), "utf8");
      const fixed = src.replace(from, `$1"./${pkg.as}"`);
      if (fixed !== src) writeFileSync(join(JS, f), fixed);
    }
  }
  result.js =`${outDir ? outDir.replace(/\/$/, "") + "/" : ""}js/wix/*.js`;
  // The note lists what actually landed, so it holds for every vertical (and several at once).
  const stores = readdirSync(JS).filter((f) => f.endsWith("-store.js")).map((f) => `./js/wix/${f}`);
  const bundles = vendored.map((p) => p.as);
  const dataFiles = readdirSync(JS).filter((f) => f.endsWith(".js") && !f.endsWith("-store.js") && !f.endsWith("-core.js") && !f.endsWith("-types.js") && !f.endsWith(".generated.js") && !["client.js", "config.js", "media.js", "phone-countries.js", "embedded-checkout.js", "embedded-checkout-sdk.js", ...bundles].includes(f)).map((f) => `./js/wix/${f}`);
  result.note = `import the data layer (${dataFiles.join(", ")})${stores.length ? ` and the stores (${stores.join(", ")})` : ""} relative to ${outDir ?? "the project root"} in a <script type="module">; each .js opens with its declarations (the .ts beside it is the same file with types); point wix.config.json site.outputDirectory at "./${outDir ?? "."}"${bundles.length ? `; ${bundles.map((f) => `./js/wix/${f}`).join(", ")} are npm packages' browser bundles at the locked versions, replaced on every run` : ""}`;
  console.log(JSON.stringify(result));
  process.exit(0);
}

if (uploadPolicies.length && stack !== "astro") {
  console.log(JSON.stringify({ error: "mediaUpload requires --stack astro or --stack server because it ships a validated server endpoint" }));
  process.exit(1);
}
if (!uploadPolicies.every(validUploadPolicy)) {
  console.log(JSON.stringify({ error: UPLOAD_POLICY_SHAPE }));
  process.exit(1);
}

// ---- copy ---------------------------------------------------------------------------------------
// Shared core — always. The lib stack takes only the framework-free wix/ part (no styles).
if (stack === "lib") cpSync(join(REF, "shared", "app", "wix"), join(SRC, "wix"), COPY);
else cpSync(join(REF, "shared", "app"), SRC, COPY);

if (uploadPolicies.length) {
  cpSync(join(REF, "shared", "capabilities", "media-upload", "app"), SRC, COPY);
  cpSync(join(REF, "shared", "capabilities", "media-upload", "app-astro"), SRC, COPY);
}
// Site search ships like a vertical (data layer, stores, hooks, components, a search page) at a
// disjoint path (src/wix/site-search/, src/components/site-search/, …), so the same per-stack rule
// applies: lib takes only app/wix/, astro adds app-astro/.
if (siteSearch) {
  if (stack === "lib") cpSync(join(REF, SITE_SEARCH, "app", "wix"), join(SRC, "wix"), COPY);
  else cpSync(join(REF, SITE_SEARCH, "app"), SRC, COPY);
  if (stack === "astro") cpSync(join(REF, SITE_SEARCH, "app-astro"), SRC, COPY);
}

if (embeddedCheckout) cpSync(join(REF, EMBEDDED_CHECKOUT, "app", "wix"), join(SRC, "wix"), COPY);

// Verticals share packages at different floors (CMS needs a newer @wix/seo than Blog). Whatever
// order the verticals come in, the highest floor wins. A range that is not a plain version range
// (a tag, a URL) replaces the one before it, as Object.assign did.
const versionFloor = (range) => /^[\^~]?(\d+)\.(\d+)\.(\d+)/.exec(range)?.slice(1).map(Number);
const isLowerFloor = (range, than) => {
  const floor = versionFloor(range);
  const thanFloor = versionFloor(than);
  if (!floor || !thanFloor) return false;
  const differs = floor.findIndex((part, index) => part !== thanFloor[index]);
  return differs !== -1 && floor[differs] < thanFloor[differs];
};
function mergeDepFloors(target, ...sources) {
  for (const source of sources) {
    for (const [name, range] of Object.entries(source ?? {})) {
      if (!(name in target) || !isLowerFloor(range, target[name])) target[name] = range;
    }
  }
}

const unknown = requested.filter((v) => !VERTICALS.includes(v));
// lib: only @wix/sdk from the shared deps — the Tailwind pair serves the components, which don't ship there.
const wantedDeps = stack === "lib" ? { "@wix/sdk": SHARED_DEPS["@wix/sdk"] } : { ...SHARED_DEPS };
if (uploadPolicies.length) Object.assign(wantedDeps, CAPABILITY_DEPS["media-upload"]);
if (siteSearch) Object.assign(wantedDeps, CAPABILITY_DEPS["site-search"]);
const routeRules = {};
for (const vertical of requested.filter((v) => VERTICALS.includes(v))) {
  if (stack === "lib") cpSync(join(REF, vertical, "app", "wix"), join(SRC, "wix"), COPY);
  else cpSync(join(REF, vertical, "app"), SRC, COPY);
  if (stack === "astro" && existsSync(join(REF, vertical, "app-astro"))) {
    cpSync(join(REF, vertical, "app-astro"), SRC, COPY);
  }
  const deps = VERTICAL_DEPS[vertical] ?? {};
  mergeDepFloors(
    wantedDeps,
    deps.core,
    stack === "astro" || stack === "react" || stack === "lib" ? deps.ui : undefined,
    stack === "astro" ? deps.astro : undefined,
  );
  const rulesFile = join(REF, vertical, ROUTE_RULES_FILE);
  if (stack === "astro" && existsSync(rulesFile)) Object.assign(routeRules, JSON.parse(readFileSync(rulesFile, "utf8")));
  result.verticals.push(vertical);
}
if (embeddedCheckout) mergeDepFloors(wantedDeps, CAPABILITY_DEPS["embedded-checkout"]);

if (uploadPolicies.length) {
  const configDir = join(SRC, "wix", "media-upload");
  const configFile = join(configDir, "policies.generated.ts");
  // The generated file is data only. The shipped endpoint owns validation and elevation.
  writeFileSync(
    configFile,
    `// Generated by wix-headless-kit install/deploy.mjs from plan.capabilities.mediaUpload.\n` +
      `// Edit the plan and redeploy; do not add browser-controlled policy selection here.\n` +
      `export const mediaUploadPolicies = ${JSON.stringify(uploadPolicies, null, 2)} as const;\n`,
  );
  result.capabilities = { mediaUpload: uploadPolicies.map((policy) => policy.id) };
}
if (siteSearch) {
  // The SDK transport imports the plan as data from beside it; defaults resolve in the shipped core.
  writeFileSync(join(SRC, "wix", "site-search", "config.generated.ts"), siteSearchConfigSource());
  result.capabilities = { ...result.capabilities, siteSearch: true };
  if (siteSearch.install) {
    // Indexing needs the Wix Site Search app on the site — a site mutation the deploy never makes.
    result.note = [result.note, `siteSearch.install: run node ${join(REF, "shared", "capabilities", "site-search", "seed", "install.mjs")} from the project root after the seed (results appear about half a minute later)`].filter(Boolean).join("; ");
  }
}

// ---- the blank starter takes the vertical's composed template --------------------------------
// A project that is still the blank starter (context.mjs blankStarter: a Dev Machine's, or a bare
// `wix create`) holds only the blank template's packages. Deploying one vertical onto it makes
// exactly that vertical's composed template (templates/<vertical>/project: the blank scaffold plus
// the vertical), so the starter takes the composed package.json dependencies and lockfile, and the
// install reads the lock instead of resolving the vertical's tree. A project with any package of its
// own, a second vertical, or two verticals in one run is left alone.
if (stack === "astro" && result.verticals.length === 1 && blankStarter(PROJECT, join(REF, "blank", "project", "package.json"))) {
  // The composed project/ is left out of a committed templates copy; templatesDir fetches it on need.
  const composed = join(templatesDir({ need: `${result.verticals[0]}/project` }), result.verticals[0], "project");
  if (existsSync(join(composed, "package-lock.json"))) {
    const pkg = JSON.parse(readFileSync(PKG_JSON, "utf8"));
    const template = JSON.parse(readFileSync(join(composed, "package.json"), "utf8"));
    pkg.dependencies = template.dependencies;
    pkg.devDependencies = template.devDependencies;
    writeFileSync(PKG_JSON, JSON.stringify(pkg, null, 2) + "\n");
    cpSync(join(composed, "package-lock.json"), join(PROJECT, "package-lock.json"));
    result.lockFromTemplate = result.verticals[0];
  }
}

// ---- dependency patch (fill-only) ----------------------------------------------------------------
let hasCacheAdapter = false;
if (result.verticals.length && existsSync(PKG_JSON)) {
  const pkg = JSON.parse(readFileSync(PKG_JSON, "utf8"));
  pkg.dependencies ??= {};
  const present = { ...pkg.devDependencies, ...pkg.dependencies };
  const added = Object.entries(wantedDeps).filter(
    ([name]) => !(name in present),
  );
  for (const [name, range] of added) pkg.dependencies[name] = range;
  // The one range deploy raises: the cache provider needs an adapter that ships it. Without the
  // adapter (another host) the project is not wired for Wix's cache at all.
  const adapterField = ["devDependencies", "dependencies"].find((f) => pkg[f]?.[CACHE_ADAPTER]);
  hasCacheAdapter = Boolean(adapterField);
  let adapterRaised = false;
  if (stack === "astro" && adapterField) {
    const floor = String(pkg[adapterField][CACHE_ADAPTER]).match(/\d+\.\d+\.\d+/)?.[0];
    if (!floor || !satisfies(floor, `>=${CACHE_ADAPTER_RANGE.slice(1)}`)) {
      pkg[adapterField][CACHE_ADAPTER] = CACHE_ADAPTER_RANGE;
      adapterRaised = true;
      result.adapterRaised = CACHE_ADAPTER_RANGE;
    }
    const identityField = ["dependencies", "devDependencies"].find((f) => pkg[f]?.[IDENTITY_PACKAGE]);
    const identityFloor = identityField && String(pkg[identityField][IDENTITY_PACKAGE]).match(/\d+\.\d+\.\d+/)?.[0];
    if (identityFloor && identityFloor.startsWith("3.") && !satisfies(identityFloor, `>=${IDENTITY_RANGE.slice(1)}`)) {
      pkg[identityField][IDENTITY_PACKAGE] = IDENTITY_RANGE;
      adapterRaised = true;
      result.identityRaised = IDENTITY_RANGE;
    }
  }
  if (added.length || adapterRaised)
    writeFileSync(PKG_JSON, JSON.stringify(pkg, null, 2) + "\n");
  result.depsAdded = added.map(([name]) => name);
} else if (result.verticals.length) {
  result.depsAdded = [];
  result.note = [
    result.note,
    "no package.json here — run deploy from the project root",
  ]
    .filter(Boolean)
    .join("; ");
}

// ---- the project's lockfile ---------------------------------------------------------------------
// A project created from a composed template (templates/<vertical>/project) carries that
// template's package-lock.json, so `npm ci` installs it without resolving. When this run added
// dependencies to package.json, the lock's root entry is brought in line where the tree already
// holds the package (install/lock.mjs); anything the tree lacks makes `npm ci` fail fast and the
// `|| npm install` fallback resolve it. A project without a lock installs with `npm install`.
const PROJECT_LOCK = join(PROJECT, "package-lock.json");
if (result.verticals.length && existsSync(PKG_JSON)) {
  if (existsSync(PROJECT_LOCK)) {
    const sync = syncLockRoot(PROJECT);
    if (sync && (sync.promoted.length || sync.missing.length)) result.lock = sync;
    result.note = [result.note, "install with node <SKILL_ROOT>/install/install.mjs (nothing when node_modules already satisfies the lock)"].filter(Boolean).join("; ");
  } else if (result.depsAdded?.length) {
    result.note = [result.note, "run node <SKILL_ROOT>/install/install.mjs to pick up depsAdded"].filter(Boolean).join("; ");
  }
}

// ---- astro config: wire the Tailwind vite plugin ---------------------------------------------------
// The blank scaffold's astro.config.mjs has no Tailwind wiring. Fill-only, like everything
// else: patch only when the plugin isn't referenced yet, and only when both anchors are found.
const ASTRO_CONFIG = join(PROJECT, "astro.config.mjs");
if (stack === "astro" && result.verticals.length && existsSync(ASTRO_CONFIG)) {
  const config = readFileSync(ASTRO_CONFIG, "utf8");
  if (config.includes("@tailwindcss/vite")) {
    result.astroConfig = "tailwind_already_wired";
  } else if (config.includes("export default defineConfig({")) {
    const patched =
      `import tailwindcss from "@tailwindcss/vite";\n` +
      config.replace(
        "export default defineConfig({",
        "export default defineConfig({\n  vite: { plugins: [tailwindcss()] },",
      );
    writeFileSync(ASTRO_CONFIG, patched);
    result.astroConfig = "tailwind_wired";
  } else {
    result.astroConfig =
      "UNPATCHED — add `vite: { plugins: [tailwindcss()] }` (import from @tailwindcss/vite) to astro.config.mjs by hand";
  }
}

// ---- astro config: Wix's cache provider, plus the verticals' route rules --------------------------
// Fill-only too: a config that already sets a cache is the owner's. A vertical added later merges its
// routes into the routeRules block deploy wrote; any other shape is reported, not edited.
if (stack === "astro" && hasCacheAdapter && existsSync(ASTRO_CONFIG)) {
  const config = readFileSync(ASTRO_CONFIG, "utf8");
  const missing = Object.entries(routeRules).filter(([route]) => !config.includes(JSON.stringify(route)));
  const rules = missing.map(([route, rule]) => `\n    ${JSON.stringify(route)}: ${JSON.stringify(rule)},`).join("");
  if (/\b(cache|routeRules)\s*:/.test(config)) {
    if (!missing.length) result.cacheConfig = "already_wired";
    else if (config.includes("\n  routeRules: {")) {
      writeFileSync(ASTRO_CONFIG, config.replace("\n  routeRules: {", `\n  routeRules: {${rules}`));
      result.cacheConfig = "route_rules_added";
    } else result.cacheConfig = `already_set — add route rules for ${missing.map(([route]) => route).join(", ")} by hand`;
  } else if (config.includes("export default defineConfig({")) {
    const patched =
      `import cacheWix from "${CACHE_ADAPTER}/cache";\n` +
      config.replace(
        "export default defineConfig({",
        `export default defineConfig({\n  cache: { provider: cacheWix() },\n  routeRules: {${rules}\n  },`,
      );
    writeFileSync(ASTRO_CONFIG, patched);
    result.cacheConfig = "wired";
  } else {
    result.cacheConfig = "UNPATCHED — add `cache: { provider: cacheWix() }` and `routeRules` to astro.config.mjs by hand";
  }
}

// ---- ready-made links -----------------------------------------------------------------------------
// Emit the siteId and the dashboard deep links so nothing downstream re-derives or retypes them.
// The site the links point at is the CONTENT site — the parent on a migration preview, where the
// config's site only hosts the deployment (install/context.mjs).
const WIX_CONFIG = join(PROJECT, "wix.config.json");
const ctx = existsSync(WIX_CONFIG) ? siteContext({ cwd: PROJECT }) : null;
if (ctx) {
  const siteId = ctx.content.siteId;
  if (siteId) {
    result.siteId = siteId;
    if (ctx.migration.active) result.migration = { parentSiteId: ctx.migration.parentSiteId, deploySiteId: ctx.deploy.siteId };
    result.dashboardUrl = `https://manage.wix.com/dashboard/${siteId}`;
    if (result.verticals.includes("storefront")) {
      result.productsUrl = `https://manage.wix.com/dashboard/${siteId}/wix-stores/products`;
      result.categoriesUrl = `https://manage.wix.com/dashboard/${siteId}/wix-stores/categories/list`;
    }
  }
}

if (unknown.length) {
  result.error = `unknown vertical(s) ${unknown.map((v) => `"${v}"`).join(", ")} — available: ${VERTICALS.join(", ")}`;
}
if (!requested.length) {
  result.note = `no vertical given — deployed the shared core only. Available: ${VERTICALS.join(", ")}`;
}

// ---- client ids ---------------------------------------------------------------------------------
// The shared data client is ambient on managed Astro, and so is the members flow there (the
// integration's built-in /api/auth routes). WIX_MEMBERS_CLIENT_ID is still filled for projects whose
// members code predates the shared seam; the shipped code reads WIX_CLIENT_ID only.
// --client-id, else the CONTENT app: .env.local's WIX_CLIENT_ID (what `wix env pull` writes — on a
// migration preview the parent site's app, the one the Astro integration itself runs as), else the
// config's appId. Never the config first: on a preview that is the deploy-only child app.
const clientId = clientIdFlag ?? ctx?.content.clientId ?? null;
if (stack === "react" || stack === "lib") {
  if (clientId) {
    const current = readFileSync(CONFIG_TS, "utf8");
    // A non-null id already set wins; only fill the shipped null placeholder.
    if (/WIX_CLIENT_ID:\s*string\s*\|\s*null\s*=\s*null/.test(current)) {
      writeFileSync(
        CONFIG_TS,
        current.replace(
          /WIX_CLIENT_ID:\s*string\s*\|\s*null\s*=\s*null/,
          `WIX_CLIENT_ID: string | null = "${clientId}"`,
        ),
      );
      result.clientId = "written";
    } else {
      result.clientId = "already_set";
    }
  } else {
    result.clientId =
      `missing — pass --client-id (the ${stack} stack needs the public OAuth client id)`;
  }
}
if (requested.includes("members")) {
  if (!clientId) {
    result.membersClientId =
      "missing — pass --client-id (custom members login needs the public OAuth client id)";
  } else {
    const current = readFileSync(CONFIG_TS, "utf8");
    if (
      /WIX_MEMBERS_CLIENT_ID:\s*string\s*\|\s*null\s*=\s*null/.test(current)
    ) {
      writeFileSync(
        CONFIG_TS,
        current.replace(
          /WIX_MEMBERS_CLIENT_ID:\s*string\s*\|\s*null\s*=\s*null/,
          `WIX_MEMBERS_CLIENT_ID: string | null = "${clientId}"`,
        ),
      );
      result.membersClientId = "written";
    } else {
      result.membersClientId = "already_set";
    }
  }
}

console.log(JSON.stringify(result, null, 2));
