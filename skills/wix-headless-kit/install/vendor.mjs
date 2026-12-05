// Browser bundles for the static stack: npm packages a static site can't install, served as files
// beside the modules in js/wix/. Each is one ES module that imports nothing, shipped inside its npm
// package. deploy copies it from that package at the EXACT version the solution's composed project
// locks (templates/<solution>/project/package-lock.json, the same version the bundled stacks
// install), checks the tarball against the lock's integrity, and replaces the file on every run:
// it is the package's, never the site's to edit. No CDN URL is hard-coded anywhere.
//
// A locked version without the bundle (one released before the package shipped it) leaves the
// bundle out, and with it the store files that need it (`needs`); deploy says so in its result.
//
// To move to a package's new release: node .github/scripts/headless-static/bump-bundles.mjs
// (it updates the ranges in deploy.mjs, the lock, the composed project and static/).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { failure, npmSync } from "./proc.mjs";

/**
 * Per solution: the bundles, and the store files that run on them.
 * - `as`: the file name in js/wix/.
 * - `importedAs`: the module specifier the template's TypeScript imports, rewritten to "./<as>"
 *   in js/wix/. deploy also gives tsc the package's declarations for it while stripping.
 * - `declarations`: a .d.ts the package ships for the bundle; its text opens the file as `//`
 *   lines, as every module in js/wix/ opens with its declarations.
 * - `page`: pages import it themselves, so it's one of the solution's entry points.
 */
export const VENDOR = {
  events: {
    needs: ["seating-store.ts"],
    bundles: [
      {
        name: "@wix/events-registration-core",
        file: "dist/browser/events-registration-core.js",
        as: "events-registration-core.js",
        importedAs: "@wix/events-registration-core",
        about: "Wix's ticket and seating rules. The seating store imports it; pages don't need to.",
      },
      {
        name: "@wix/seating-plan-viewer",
        file: "dist/standalone/seating-plan-viewer.js",
        as: "seating-plan-viewer.js",
        declarations: "dist/standalone/seating-plan-viewer.d.ts",
        page: true,
        about: "The seat map, React inside. A page imports mountSeatingPlanViewer and mounts it on the seating store's seatingMap.",
      },
    ],
  },
};

/**
 * The solution's bundles at the versions its lock pins, unpacked under `work`.
 * → { packages: [{ ...bundle, version, dir }] }, or { missing: "<why>" } when a locked version has
 * no bundle or npm can't fetch a package. Throws when a tarball doesn't match the lock.
 */
export function packBundles(solution, lockPath, work) {
  const spec = VENDOR[solution];
  if (!spec) return { packages: [] };
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const packages = [];
  for (const bundle of spec.bundles) {
    const entry = lock.packages?.[`node_modules/${bundle.name}`];
    if (!entry?.version) return { missing: `${bundle.name} isn't in ${solution}'s lock` };
    // A file: tarball in the lock (a local build) packs from there; anything else from the registry npm is set to.
    const source = entry.resolved?.startsWith("file:") ? entry.resolved : `${bundle.name}@${entry.version}`;
    const dir = join(work, bundle.name.replace(/[@/]/g, "_"));
    mkdirSync(dir, { recursive: true });
    const packed = npmSync("npm", ["pack", source, "--json", "--pack-destination", dir], { encoding: "utf8", timeout: 120_000 });
    if (packed.status !== 0) return { missing: `npm pack ${source} failed: ${failure(packed).slice(-300)}` };
    const [info] = JSON.parse(packed.stdout);
    if (entry.integrity && info.integrity !== entry.integrity) {
      throw new Error(`${bundle.name}@${entry.version}: the tarball's integrity ${info.integrity} isn't the lock's ${entry.integrity}`);
    }
    const tar = spawnSync("tar", ["-xzf", info.filename, "-C", dir], { cwd: dir, encoding: "utf8", windowsHide: true });
    if (tar.status !== 0) throw new Error(`unpacking ${info.filename} failed: ${failure(tar).slice(-600)}`);
    const root = join(dir, "package");
    if (!existsSync(join(root, bundle.file))) return { missing: `${bundle.name}@${entry.version} has no ${bundle.file}` };
    // The version inside the tarball: the lock's for a registry package (the integrity matched), a local build's own.
    packages.push({ ...bundle, version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version, dir: root });
  }
  return { packages };
}

/** The file deploy writes to js/wix/<as>: a header naming the package and version, its declarations, then the bundle. */
export function bundleSource(pkg) {
  const header = [
    `// ${pkg.name}@${pkg.version}, ${pkg.file}: one ES module that imports nothing. deploy copies it from`,
    "// the npm package at the version the solution's lock pins and replaces it on every run: don't edit it.",
    `// ${pkg.about}`,
  ];
  if (pkg.declarations && existsSync(join(pkg.dir, pkg.declarations))) {
    // The .d.ts imports its types' packages (react, @wix/seatings); the bundle imports nothing, so those
    // lines go, with the bundler's region markers.
    const lines = readFileSync(join(pkg.dir, pkg.declarations), "utf8").trimEnd().split("\n").filter((l) => !/^import\s|^\/\/#(?:end)?region\b/.test(l));
    header.push("//", `// Declarations of ${pkg.as}: what this file exports, their arguments and what they return.`, ...lines.map((l) => (l ? `// ${l}` : "//")));
  }
  return `${header.join("\n")}\n${readFileSync(join(pkg.dir, pkg.file), "utf8")}`;
}
