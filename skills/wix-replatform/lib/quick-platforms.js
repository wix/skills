'use strict';

// The quick adapters that exist, discovered from the resources tree rather than listed here.
//
// A quick adapter used to be named in a dozen hand-kept maps -- the router's resource and crosswalk
// maps, the one command's platform list, the capability layer, the coverage emitters, the regional
// adapters, the writer's stock adapters, reconcile's supported list, site-regional's contract map.
// Each one failed deep inside a run when it was missed, and two of them still were. So a quick
// adapter is now defined by exactly one thing: a `resources/rp-quick-<platform>/quick-mode.json`.
// Everything those maps held is either the folder name or a field of that contract.
//
// The ONE thing a contract may not grant itself stays in execution-capability's
// QUICK_PRODUCT_AUXILIARY: the extra targets its product entity may write. That list is the second
// signature on a write beyond the entity's own target, so it is kept by hand, and this module
// deliberately does not reproduce it.
const fs = require('node:fs');
const path = require('node:path');

const RESOURCES = path.join(__dirname, '..', 'resources');
// An adapter for <platform> is the folder rp-quick-<platform>, whose contract id is quick-<platform>.
const ID_PREFIX = 'quick-';
const DIR_PREFIX = `rp-${ID_PREFIX}`;
const CONTRACT_FILE = 'quick-mode.json';

class QuickPlatformsError extends Error {
  constructor(message) { super(message); this.name = 'QuickPlatformsError'; this.code = 'quick_platform_invalid'; }
}

// The contract is the registration, so a contract that cannot be a registration is a hard error at
// load: a half-registered adapter is the failure mode this module exists to remove.
// `root` is the resources folder (a test passes its own, to check a contract this tree does not hold).
function record(dir, root = RESOURCES) {
  const contractPath = path.join(root, dir, CONTRACT_FILE);
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const platform = dir.slice(DIR_PREFIX.length);
  const adapterId = `${ID_PREFIX}${platform}`;
  if (contract.platform !== platform) throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} declares platform "${contract.platform}"; the folder says "${platform}"`);
  if (contract.id !== adapterId) throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} declares id "${contract.id}"; the folder says "${adapterId}"`);
  for (const field of ['crosswalk', 'sourceUrlKey']) {
    if (typeof contract[field] !== 'string' || !contract[field].trim()) throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} is missing "${field}"`);
  }
  if (path.isAbsolute(contract.crosswalk) || path.relative('.', contract.crosswalk).startsWith('..')) throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} crosswalk must be a path inside the project`);
  // Optional, each with the public-store answer as its default: the source is a web address, the
  // run makes a new site, and a store setting the source does not state stops the run.
  const sourceInput = contract.sourceInput || 'url';
  if (!['url', 'files'].includes(sourceInput)) throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} sourceInput must be "url" or "files"`);
  if (contract.unstatedRegional !== undefined && contract.unstatedRegional !== 'site') throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} unstatedRegional may only be "site"`);
  if (contract.fileLinks !== undefined && typeof contract.fileLinks !== 'boolean') throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} fileLinks must be true or false`);
  if (contract.fileLinks === true && sourceInput !== 'files') throw new QuickPlatformsError(`${dir}/${CONTRACT_FILE} fileLinks is only for an adapter whose sourceInput is "files"`);
  const product = (contract.entities || []).find((entity) => entity.id === 'product');
  return Object.freeze({
    platform,
    adapterId,
    dir,
    // What the router hands back as nextResource, and what the one command spawns from.
    resource: `resources/${dir}/`,
    contractPath,
    extractRefusals: contract.extractRefusals || {},
    contract,
    // Where this adapter's quick pass records source id -> Wix id. Several adapters may share one
    // file (WordPress runs the WooCommerce adapter's code), so it is declared, not derived.
    crosswalk: contract.crosswalk,
    // The key the source address is written under in config/source.<platform>.env.
    sourceUrlKey: contract.sourceUrlKey,
    // `files`: the run is given local files (`--source-file`), written as a JSON list under sourceUrlKey.
    sourceInput,
    // A files adapter that also takes one public link to a file (`--source-url`): the command runs the
    // adapter's `fetch-link` step, which saves the file into the project, then reads it as a file.
    fileLinks: contract.fileLinks === true,
    // The run may write into a site that already exists (config/wix.env names it), not only a new one.
    existingSite: contract.existingSite === true,
    // `site`: a currency, time zone or language the source does not state stays the site's own.
    unstatedRegional: contract.unstatedRegional || null,
    setupOperations: Object.freeze([...(contract.setupOperations || [])]),
    // The extra targets the product entity declares. The grant itself lives in the capability
    // layer's hand-kept allow-list; this is only the contract's side of it.
    productAuxiliaryTargets: Object.freeze([...((product && product.auxiliaryTargets) || [])]),
  });
}

let cache = null;
function all() {
  if (cache) return cache;
  const dirs = fs.readdirSync(RESOURCES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(DIR_PREFIX)
      && fs.existsSync(path.join(RESOURCES, entry.name, CONTRACT_FILE)))
    .map((entry) => entry.name)
    .sort();
  cache = Object.freeze(dirs.map((dir) => record(dir)));
  return cache;
}

const byPlatform = (platform) => all().find((entry) => entry.platform === platform) || null;
const byAdapterId = (adapterId) => all().find((entry) => entry.adapterId === adapterId) || null;
// Either spelling, because the maps this replaces were keyed both ways.
const find = (name) => byPlatform(name) || byAdapterId(name);
const platforms = () => all().map((entry) => entry.platform);
const adapterIds = () => all().map((entry) => entry.adapterId);
const withSetupOperation = (operation) => all().filter((entry) => entry.setupOperations.includes(operation));

module.exports = { all, find, byPlatform, byAdapterId, platforms, adapterIds, withSetupOperation, record, QuickPlatformsError };
