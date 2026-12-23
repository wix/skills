// The playbooks against the code they describe: FLOW.md is linked from both playbooks and names only
// fields, actions and exports that exist; INSTRUCTIONS.md and static.md name every state field and action
// of the four stores; every name api-run.md says a page imports is exported by that module. Reads files only.
// node --test skills/wix-headless-templates/bookings/tests/playbooks.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const flow = read('FLOW.md');
const playbooks = { 'INSTRUCTIONS.md': read('INSTRUCTIONS.md'), 'static.md': read('static.md') };

// The members of an exported interface, by name (fields and methods).
function members(src, name) {
  const m = src.match(new RegExp(`export interface ${name}(?: extends \\w+)? \\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `interface ${name}`);
  return [...m[1].matchAll(/^ {2}(?:readonly )?([a-zA-Z]+)\??[:(]/gm)].map((x) => x[1]);
}
// The names a TypeScript module exports (declarations and `export { … }` lists).
function exportsOf(src) {
  const names = new Set([...src.matchAll(/^export (?:async )?(?:function|const|let|interface|type|class) (\w+)/gm)].map((m) => m[1]));
  for (const m of src.matchAll(/^export (?:type )?\{([^}]*)\}/gm)) for (const n of m[1].split(',')) if (n.trim()) names.add(n.trim().split(/\s+as\s+/).pop());
  return names;
}

const STORES = {
  'booking-flow-store': ['BookingFlowState', 'BookingFlowStore'],
  'multi-service-store': ['MultiServiceState', 'MultiServiceStore'],
  'services-store': ['ServicesState', 'ServicesStore'],
  'timetable-store': ['TimetableState', 'TimetableStore'],
};
const storeSrc = (name) => read(`app/wix/bookings/${name}.ts`);
const mentions = (text, name) => new RegExp(`\\b${name}\\b`).test(text);

test('FLOW.md: linked from the top of both playbooks, steps and outcome checks, no layout', () => {
  for (const [name, text] of Object.entries(playbooks)) {
    const at = text.indexOf('](FLOW.md)');
    assert.ok(at > 0 && at < 1500, `${name} links FLOW.md near its top`);
  }
  for (const step of ['Discover', 'The service', 'Choose', 'Time', 'Details', 'Pay', 'Submit', 'After booking', 'Not offered', 'Outcome checks']) {
    assert.match(flow, new RegExp(`^## (\\d\\. )?${step}`, 'm'), `FLOW.md has "${step}"`);
  }
  assert.match(flow, /says nothing about how the site looks/);
  for (const out of ['waitlist', 'form for each participant', 'prorated', 'waiver', 'Express checkout', 'Inquiry']) assert.match(flow, new RegExp(out), `FLOW.md says "${out}" is not offered`);
});

test('INSTRUCTIONS.md and static.md: every state field and action of the four stores', () => {
  for (const [file, ifaces] of Object.entries(STORES)) {
    const src = storeSrc(file);
    for (const iface of ifaces) {
      const names = members(src, iface).filter((n) => n !== 'getState' && n !== 'subscribe');
      for (const [doc, text] of Object.entries(playbooks)) {
        const missing = names.filter((n) => !mentions(text, n));
        assert.deepEqual(missing, [], `${doc} names every member of ${iface}`);
      }
    }
  }
});

test('FLOW.md: every code name it cites is a store field or action, a DTO field, or an export', () => {
  const known = new Set();
  for (const [file, ifaces] of Object.entries(STORES)) for (const iface of ifaces) for (const n of members(storeSrc(file), iface)) known.add(n);
  const types = read('app/wix/bookings/types.ts');
  for (const iface of ['ServiceSummary', 'ServiceDetail', 'Slot', 'TimetableSession', 'CourseAvailability', 'PlanPaymentRow']) for (const n of members(types, iface)) known.add(n);
  for (const file of ['services-core', 'booking-core', 'services', 'booking', 'multi-service', 'timetable']) for (const n of exportsOf(read(`app/wix/bookings/${file}.ts`))) known.add(n);
  // Values and option keys FLOW.md quotes, the other solutions it names, and the stores' options.
  const words = new Set(['members', 'forms', 'lib', 'nextAvailable', 'requestToBook', 'notBookableOnline', 'bookingNotOpenYet', 'viewCourse']);
  // `service.course` and `session.href` are checked by their field; `static.md` is a file.
  const cited = [...flow.matchAll(/`((?:[a-z][A-Za-z]*\.)*)([a-z][A-Za-z]+)(?:\([^`]*\))?`/g)].filter((m) => m[2] !== 'md').map((m) => m[2]);
  const unknown = [...new Set(cited)].filter((n) => !known.has(n) && !words.has(n) && !/^create[A-Z]/.test(n) && !/^use[A-Z]/.test(n));
  assert.deepEqual(unknown, [], 'FLOW.md names only what ships');
});

test('api-run.md step 5: every name a page imports is exported by that module', () => {
  const md = read('api-run.md');
  const section = md.slice(md.indexOf('## Step 5: what the pages import'), md.indexOf('## Step 5: the visitor read'));
  const sources = (mod) => [`app/wix/bookings/${mod}.ts`, `../shared/app/wix/${mod}.ts`].filter((p) => { try { read(p); return true; } catch { return false; } });
  const flowState = new Set(members(storeSrc('booking-flow-store'), 'BookingFlowState'));
  let checked = 0;
  for (const item of section.split(/\n- /).slice(1)) {
    const mods = [...item.matchAll(/`\/js\/wix\/([\w-]+)\.js`/g)].map((m) => m[1]);
    if (!mods.length) continue;
    // The names before the module are its imports; a store's state field among them (the flow store's
    // `error`) is not one.
    const head = item.slice(0, item.lastIndexOf('`/js/wix/'));
    const names = [...head.matchAll(/`([A-Za-z_]+)(?:\([^`]*\))?`/g)].map((m) => m[1]).filter((n) => !flowState.has(n));
    const exported = new Set(mods.flatMap((m) => sources(m).flatMap((p) => [...exportsOf(read(p))])));
    for (const n of names) {
      assert.ok(exported.has(n), `${n} is exported by ${mods.join(' or ')}`);
      checked++;
    }
  }
  assert.ok(checked >= 10, 'api-run.md step 5 lists the imports');
});

test('the bookings docs link no private repositories', () => {
  for (const doc of ['FLOW.md', 'INSTRUCTIONS.md', 'static.md', 'api-run.md', 'seed/SEED.md']) {
    assert.doesNotMatch(read(doc), /wix-private\//i, doc);
  }
});
