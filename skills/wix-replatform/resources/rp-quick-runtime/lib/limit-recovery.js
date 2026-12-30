'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const STORES_PRODUCT_TAGS_MAX = 100;
const STORES_CATEGORIES_MAX = 1000;
const STORES_SKU_MAX = 40;
// Wix Stores takes at most 50 media items on a product. LIVE-FOUND: two products of one Magento
// catalog carried 51 and 73 gallery images; Wix refused the WHOLE batch create, so other products
// in the same batch were lost with them.
// ⚠️ Applied in `source-shape.js`'s canonical product, which is the path quick Magento and quick
// Squarespace take. Quick Shopify and quick WooCommerce build their own payloads and do NOT pass
// through it, so a 51-image product still refuses their batch; that is a pre-existing gap recorded
// against the shared layer, not one this constant closes.
const STORES_PRODUCT_MEDIA_MAX = 50;
function truncate(value, limit, sourceId) { const chars = Array.from(String(value || '')); if (chars.length <= limit) return String(value || ''); const suffix = `-${crypto.createHash('sha256').update(String(sourceId)).digest('hex').slice(0, 7)}`; return `${chars.slice(0, Math.max(0, limit - suffix.length)).join('')}${suffix}`; }
// Over a Wix cap: trim (never ask or skip); a half-cut tag is dropped. Reported via recoveries.
// LIVE-VERIFIED (2026-11-15): Wix also caps the description's text at 10,000 bytes
// ("plainDescription as text ... cannot exceed 10000 bytes"), tighter than the 16,000-character HTML cap.
const STORES_DESCRIPTION_MAX_CHARS = 16000;
const STORES_DESCRIPTION_TEXT_MAX_BYTES = 9900;
const descriptionTextBytes = (html) => Buffer.byteLength(html.replace(/<[^>]*>/g, ''), 'utf8');
// Never cut between the two halves of an emoji or other non-BMP character.
const cutAt = (value, length) => { const cut = value.slice(0, length); return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut; };
function trimDescription(html) {
  let cut = cutAt(html, STORES_DESCRIPTION_MAX_CHARS);
  while (descriptionTextBytes(cut) > STORES_DESCRIPTION_TEXT_MAX_BYTES) cut = cutAt(cut, Math.floor(cut.length * STORES_DESCRIPTION_TEXT_MAX_BYTES / descriptionTextBytes(cut) * 0.99));
  if (cut.length === html.length) return html;
  return cut.lastIndexOf('<') > cut.lastIndexOf('>') ? cut.slice(0, cut.lastIndexOf('<')) : cut;
}
// A Wix blog post takes at most 30 tags, 10 categories and a 500-character excerpt, and refuses the whole post
// otherwise (Create Draft Post schema). Keep the first ones in source order; cut the excerpt at a word.
const BLOG_POST_TAGS_MAX = 30;
const BLOG_POST_CATEGORIES_MAX = 10;
const BLOG_POST_EXCERPT_MAX = 500;
function trimAtWord(value, max) {
  const chars = Array.from(String(value || ''));
  if (chars.length <= max) return String(value || '');
  const head = chars.slice(0, max + 1).join('');
  const space = head.search(/\s\S*$/);
  return (space > 0 ? head.slice(0, space) : chars.slice(0, max).join('')).trimEnd();
}
const trimExcerpt = (value) => trimAtWord(value, BLOG_POST_EXCERPT_MAX);
// LIVE-VERIFIED (2026-12-05): Wix refuses a blog category whose description is over 500 characters.
// Quick mode cuts it at a word and records the loss; the standard import is unchanged.
const BLOG_CATEGORY_DESCRIPTION_MAX = 500;
function normalizeBlogCategory({ description = '' }) {
  const next = trimAtWord(description, BLOG_CATEGORY_DESCRIPTION_MAX);
  const recoveries = next === String(description || '') ? [] : [{ code: 'blog_category_description_length', field: 'description', action: 'trimmed', originalLength: Array.from(String(description)).length, finalLength: Array.from(next).length }];
  return { description: next, recoveries };
}
function normalizeBlogPost({ tagIds = [], categoryIds = [], excerpt = '' }) {
  const recoveries = [];
  const cap = (ids, max, code, field) => { const unique = [...new Set(ids)]; const kept = unique.slice(0, max); if (unique.length > kept.length) recoveries.push({ code, field, action: 'capped', originalCount: unique.length, finalCount: kept.length }); return kept; };
  const tags = cap(tagIds, BLOG_POST_TAGS_MAX, 'blog_post_tag_count', 'tagIds');
  const categories = cap(categoryIds, BLOG_POST_CATEGORIES_MAX, 'blog_post_category_count', 'categoryIds');
  const nextExcerpt = trimExcerpt(excerpt);
  if (nextExcerpt !== String(excerpt || '')) recoveries.push({ code: 'blog_post_excerpt_length', field: 'excerpt', action: 'trimmed', originalLength: Array.from(String(excerpt)).length, finalLength: Array.from(nextExcerpt).length });
  return { tagIds: tags, categoryIds: categories, excerpt: nextExcerpt, recoveries };
}
function normalizeProduct({ sourceId, sku, tagIds = [] }) { const recoveries = []; const uniqueTags = [...new Set(tagIds)].slice(0, STORES_PRODUCT_TAGS_MAX); if (tagIds.length > uniqueTags.length) recoveries.push({ code: 'stores_product_tag_count', field: 'tags.publicTags.tagIds', action: 'capped', originalCount: tagIds.length, finalCount: uniqueTags.length }); const nextSku = truncate(sku, STORES_SKU_MAX, sourceId); if (nextSku !== sku) recoveries.push({ code: 'stores_variant_sku_length', field: 'variants.sku', action: 'trimmed_with_source_suffix', originalLength: Array.from(String(sku)).length, finalLength: Array.from(nextSku).length }); return { sku: nextSku, tagIds: uniqueTags, recoveries }; }
async function appendRecoveries(projectDir, adapter, sourceId, recoveries) { if (!recoveries.length) return; const file = path.join(projectDir, 'execution', 'quick-limit-recoveries.ndjson'); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.appendFile(file, recoveries.map((r) => JSON.stringify({ adapter, sourceId: String(sourceId), outcome: 'written_with_loss', ...r })).join('\n') + '\n'); }
function recordRecoveredRecord(summary, recoveries) { if (!recoveries.length) return; summary.recovered = (summary.recovered || 0) + 1; summary.recoveryCounts ||= {}; for (const item of recoveries) summary.recoveryCounts[item.code] = (summary.recoveryCounts[item.code] || 0) + 1; }
const LIVE_FINAL_REPORT = 'execution/quick-mode-final-report.md';
const DRY_RUN_FINAL_REPORT = 'execution/dry-run-final-report.md';
// Temp file + rename so a reader (or a crash) never sees a half-written report.
async function writeFileAtomic(file, content) { await fs.mkdir(path.dirname(file), { recursive: true }); const temp = `${file}.${process.pid}.tmp`; await fs.writeFile(temp, content); await fs.rename(temp, file); }
function renderFinalReport(summary) {
  const rows = Object.entries(summary.recoveryCounts || {}).map(([code, count]) => `- ${code}: ${count}`).join('\n') || '- None';
  let out = `# Quick-mode final report\n\nImported with deterministic recovery: ${summary.recovered || 0}\n\n## Target-limit recoveries\n\n${rows}\n`;
  const collections = summary.excludedCollections || [];
  if (collections.length) out += `\n## Collections not migrated\n\nThese source collections held no imported product, so no category was created. Recreate any the merchant still needs.\n\n${collections.map((c) => `- ${c.title || c.handle} (${c.handle}, source id ${c.sourceId})`).join('\n')}\n`;
  const unverified = (summary.writtenUnverified && summary.writtenUnverified.product) || [];
  if (unverified.length) out += `\n## Products to check\n\nThese products are on Wix with stock and categories, but a field differs from the source. Compare each with the source, then fix or accept it.\n\n${unverified.map((p) => `- ${p.name || p.sourceId} (source id ${p.sourceId}, Wix id ${p.targetId}): ${(p.failedFields || []).join(', ') || 'unspecified field'}`).join('\n')}\n`;
  const tagsLeftOut = ((summary.skipped && summary.skipped.product_tag) || []).filter((row) => row.reason === 'destination_tag_limit_reached');
  if (tagsLeftOut.length) out += `\n## Product tags not created\n\nThe site reached the Wix limit on product tags, so these ${tagsLeftOut.length} tags were not created and the products that used them were imported without them. To add the ones that matter, merge or delete tags on the site to free room, then add them in the dashboard.\n\n${tagsLeftOut.map((row) => `- ${row.name || row.sourceId}`).join('\n')}\n`;
  const deferredTags = summary.deferred && summary.deferred.product_tag;
  if (deferredTags && deferredTags.count) out += `\n## Product tags saved for the standard import\n\nQuick mode does not create product tags on Wix (they do not show on the storefront). The ${deferredTags.count} source tags of ${deferredTags.products} products are saved in ${deferredTags.file}; a standard import adds them.\n`;
  const beforeGoLive = (summary.operatorActions || []).filter((a) => String(a.actionId || '').startsWith('catalog-baseline:'));
  if (beforeGoLive.length) out += `\n## Store items from before this import\n\n${beforeGoLive.map((a) => `- ${a.code}: ${a.action} Ids: ${(a.affectedIds || []).join(', ')}`).join('\n')}\n`;
  if (summary.inventory && summary.inventory.mode === 'sent_with_create') out += `\n## Inventory\n\nStatus: ${summary.inventory.status}. Each variant's stock was sent with its product and is not read back in quick mode; a standard import checks it. See state/inventory-report.json.\n`;
  else if (summary.inventory) out += `\n## Inventory\n\nStatus: ${summary.inventory.status}. Verified complete: ${summary.inventory.complete}. See ${summary.dryRun ? 'execution/dry-run-inventory-report.json' : 'state/inventory-report.json'}.\n`;
  return out;
}
// A dry run owns its own report path so it can never overwrite, or stand in for, the live one.
async function writeFinalReport(projectDir, summary, { dryRun = false } = {}) {
  const relative = dryRun ? DRY_RUN_FINAL_REPORT : LIVE_FINAL_REPORT;
  await writeFileAtomic(path.join(projectDir, relative), renderFinalReport(summary));
  summary.finalReport = relative;
}
// Categories this run still has to create: not already crosswalked and not already on Wix by slug.
function countCategoriesToCreate({ rows, seen, existingSlugs, slugOf }) {
  return rows.filter((row) => { if (seen(row.id)) return false; try { return !existingSlugs.has(slugOf(row.handle)); } catch { return false; } }).length;
}
module.exports = { STORES_PRODUCT_MEDIA_MAX, STORES_DESCRIPTION_MAX_CHARS, STORES_DESCRIPTION_TEXT_MAX_BYTES, trimDescription, BLOG_POST_TAGS_MAX, BLOG_POST_CATEGORIES_MAX, BLOG_POST_EXCERPT_MAX, trimExcerpt, normalizeBlogPost, BLOG_CATEGORY_DESCRIPTION_MAX, normalizeBlogCategory, STORES_PRODUCT_TAGS_MAX, STORES_CATEGORIES_MAX, STORES_SKU_MAX, LIVE_FINAL_REPORT, DRY_RUN_FINAL_REPORT, truncate, normalizeProduct, appendRecoveries, recordRecoveredRecord, renderFinalReport, writeFinalReport, writeFileAtomic, countCategoriesToCreate };
