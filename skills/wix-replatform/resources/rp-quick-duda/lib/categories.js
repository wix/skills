'use strict';

const { STORES_CATEGORIES_MAX } = require('../../rp-quick-runtime/lib/limit-recovery');
const { hierarchy } = require('../../rp-target-wix/domains/stores/entities/category.json');

// Reserve the built-in category even when the query omits it. Existing matches consume
// no additional slot. A parent cannot disappear while a surviving child needs it.
function fit(rows, edges, destination, known) {
  const byId = new Map(rows.map(c => [c.id, c]));
  const members = new Map(rows.map(c => [c.id, []]));
  for (const edge of edges) members.get(edge.categoryId).push(edge.productId);
  const capacity = STORES_CATEGORIES_MAX - destination.length - Number(!destination.some(c => c.slug === 'all-products'));
  const needed = rows.filter(c => !known(c));
  let excess = needed.length - capacity;
  const children = new Map();
  for (const c of rows) if (c.parentId) children.set(c.parentId, (children.get(c.parentId) || 0) + 1);
  const merged = new Set();
  for (const c of needed.sort((a, b) => b.depth - a.depth || members.get(a.id).length - members.get(b.id).length || a.id.localeCompare(b.id, 'en', { numeric: true }))) {
    if (excess <= 0) break;
    if (!c.parentId || children.get(c.id)) continue;
    merged.add(c.id);
    children.set(c.parentId, children.get(c.parentId) - 1);
    excess--;
  }
  if (excess > 0) throw new Error('CATEGORY_LIMIT_EXCEEDED — top-level categories cannot fit. Use the standard import.');
  const losses = [];
  const categories = [];
  const targets = new Map();
  for (const c of rows) {
    if (merged.has(c.id)) {
      const target = targets.get(c.parentId);
      targets.set(c.id, target);
      losses.push({ code: 'category_merged_into_parent', sourceId: c.id, name: c.name, path: c.path,
        memberIds: members.get(c.id), targetId: target.id, targetName: target.name });
      continue;
    }
    targets.set(c.id, c);
    let parent = byId.get(c.parentId);
    while (parent && parent.depth >= hierarchy.maxNestingDepth - 1) parent = byId.get(parent.parentId);
    if (parent?.id !== c.parentId) losses.push({ code: 'category_depth_reparented', sourceId: c.id,
      name: c.name, path: c.path, targetId: parent.id, targetName: parent.name });
    categories.push({ ...c, parentId: parent?.id });
  }
  const links = new Map();
  for (const { productId, categoryId } of edges) {
    const target = targets.get(categoryId);
    const id = target.id + ':' + productId;
    links.set(id, { id, productId, categoryId: target.id, categoryName: target.name });
  }
  return { categories, edges: [...links.values()], losses };
}

module.exports = { fit };
