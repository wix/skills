// Each solution's api-run.md has "Read the site": the requests of its seed/read-site.mjs as one
// ExecuteWixAPI function, for a run with no CLI login. The function holds the reader's own code,
// so a change to one without the other fails here. Reads files only.
//   node --test skills/wix-headless-templates/shared/tests/read-site-api-run.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const solutions = readdirSync(TEMPLATES).filter((v) => existsSync(join(TEMPLATES, v, "seed", "read-site.mjs")) && v !== "shared");
const flat = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");

function readerCode(src) {
  const lines = src.split("\n");
  const imp = lines.findIndex((l) => l.startsWith("import "));
  const run = lines.findIndex((l) => l.startsWith("await runReader({"));
  const body = /\n  async read\(api(?:, \{ limit \})?\) \{\n([\s\S]*?)\n  \},\n\}\);/.exec(lines.slice(run).join("\n"));
  assert.ok(body, "read-site.mjs has a read(api) body");
  return { prelude: flat(lines.slice(imp + 1, run).join("\n")), body: flat(body[1]) };
}

test("every solution with a reader has it in api-run.md", () => {
  assert.ok(solutions.length >= 15, `found ${solutions.length} readers`);
});

for (const v of solutions) {
  test(`${v}: "Read the site" holds seed/read-site.mjs as written`, () => {
    const md = readFileSync(join(TEMPLATES, v, "api-run.md"), "utf8");
    const at = md.indexOf("## Read the site");
    assert.notEqual(at, -1, "api-run.md has a 'Read the site' section");
    const fn = flat(/```javascript\n([\s\S]*?)\n```/.exec(md.slice(at))[1]);
    const { prelude, body } = readerCode(readFileSync(join(TEMPLATES, v, "seed", "read-site.mjs"), "utf8"));
    if (prelude) assert.ok(fn.includes(prelude), "the reader's constants and helpers are in the function");
    assert.ok(fn.includes(body), "the reader's read() body is in the function");
  });
}
