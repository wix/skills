// Program reads over REST — the twin of app/wix/online-programs/programs.ts. Same exports, same DTOs;
// the rules and mappers come from programs-core (the SAME file the SDK transport uses, deployed flat
// next to this one by deploy.mjs --stack static), so this file is only the transport. Every call here
// is safe from a browser with a visitor token: a visitor reads programs, sections and step TITLES.
// Porting: keep the paths, keep the bodies, port the core once.
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/query-programs.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/resolve-program-slug.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/sections/list-sections.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/steps/query-steps.md
import { wixRequest } from "../../shared/rest/client.js";
import { imgSrc } from "../../shared/rest/media.js";
import {
  hasFreePreview,
  isNotFound,
  isViewable,
  hasNextOffsetPage,
  MAX_PROGRAMS,
  MAX_STEP_PAGES,
  PREVIEW_FIELDS,
  programsQuery,
  sectionStepsQuery,
  toDetail,
  toOutline,
  toSummaries,
  toSummary,
  type FormatOptions,
  type Raw,
} from "../app/wix/online-programs/programs-core.js";
import type { OutlineSection, ProgramDetail, ProgramSummary } from "../app/wix/online-programs/types.js";

export type { FormatOptions };

export interface FetchProgramsOptions extends FormatOptions {
  /** Page size, 1–100, default 50. Every page is read. */
  limit?: number;
}

/**
 * The published programs for the listing, newest first, SECRET ones left out, every page.
 * POST /online-programs/v3/programs/query  { query: { filter: { status: { $eq: "PUBLISHED" } }, sort, paging: { limit, offset } } }
 */
export async function fetchPrograms({ limit = 50, locale }: FetchProgramsOptions = {}): Promise<ProgramSummary[]> {
  const all: Raw[] = [];
  while (all.length < MAX_PROGRAMS) {
    const offset = all.length;
    const res = await wixRequest<Raw>("/online-programs/v3/programs/query", { body: { query: programsQuery({ limit, offset }) } });
    const rows = (res?.programs ?? []) as Raw[];
    all.push(...rows);
    if (!hasNextOffsetPage(res?.pagingMetadata, offset, rows.length)) break;
  }
  return toSummaries(all, imgSrc, { locale });
}

/**
 * One section's steps in order, every page (a section can hold more than 100). The next page
 * sends the cursor alone. `preview` adds `fields`, on every page: each step then says if it is free.
 * POST /online-programs/v3/steps/query  { query: { filter: { sectionId }, sort: ordering ASC, cursorPaging: { limit: 100 } }, fields?: ["PREVIEW_AVAILABLE"] }
 */
async function sectionSteps(sectionId: string, preview = false): Promise<Raw[]> {
  const all: Raw[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_STEP_PAGES; page++) {
    const body = { query: sectionStepsQuery(sectionId, cursor), ...(preview ? { fields: [...PREVIEW_FIELDS] } : {}) };
    const res = await wixRequest<Raw>("/online-programs/v3/steps/query", { body });
    const rows = (res?.steps ?? []) as Raw[];
    all.push(...rows);
    cursor = res?.pagingMetadata?.cursors?.next;
    if (!cursor || !rows.length) break;
  }
  return all;
}

/**
 * The outline: the sections, then each section's steps (titles and types only; a step body is a
 * participant read, see participation.ts). `preview` (a program with Freemium on) also reads which
 * steps are in the free preview.
 * GET  /online-programs/v3/sections?programId=<id>
 */
export async function fetchOutline(programId: string, { preview = false }: { preview?: boolean } = {}): Promise<OutlineSection[]> {
  const res = await wixRequest<Raw>("/online-programs/v3/sections", { method: "GET", query: { programId } });
  const sections = (res?.sections ?? []) as Raw[];
  const read = (withPreview: boolean) => Promise.all(sections.map((s) => sectionSteps(s.id, withPreview)));
  // The preview flag is extra: when Wix can't tell it, the page still gets the outline (no step free).
  const steps = preview ? await read(true).catch(() => read(false)) : await read(false);
  const bySection: Record<string, Raw[]> = {};
  sections.forEach((s, i) => (bySection[s.id] = steps[i] ?? []));
  return toOutline(sections, bySection);
}

/**
 * One program with its outline, by id; null when it does not exist or is not published or ended.
 * GET /online-programs/v3/programs/<id>
 */
export async function fetchProgramById(programId: string, { locale }: FormatOptions = {}): Promise<ProgramDetail | null> {
  let raw: Raw | undefined;
  try {
    raw = (await wixRequest<Raw>(`/online-programs/v3/programs/${encodeURIComponent(programId)}`, { method: "GET" }))?.program;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
  if (!isViewable(raw)) return null;
  return toDetail(raw!, await fetchOutline(programId, { preview: hasFreePreview(raw) }), imgSrc, { locale });
}

/**
 * One program by its page slug (a custom `seo.slug`, or the program id when none was set); null when
 * the slug does not resolve.
 * GET /online-programs/v3/programs/resolve-slug/<slug>  → { programId }
 */
export async function fetchProgramBySlug(slug: string, { locale }: FormatOptions = {}): Promise<ProgramDetail | null> {
  let programId: string | undefined;
  try {
    programId = (await wixRequest<Raw>(`/online-programs/v3/programs/resolve-slug/${encodeURIComponent(slug)}`, { method: "GET" }))?.programId;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
  return programId ? fetchProgramById(programId, { locale }) : null;
}

/**
 * Programs by id ("My programs" names its rows with them), in the order given; unknown ids are absent.
 * GET /online-programs/v3/programs/<id>, one call per id.
 */
export async function fetchProgramsByIds(ids: string[], { locale }: FormatOptions & { client?: unknown } = {}): Promise<ProgramSummary[]> {
  const raws = await Promise.all(
    ids.map((id) =>
      wixRequest<Raw>(`/online-programs/v3/programs/${encodeURIComponent(id)}`, { method: "GET" }).then(
        (r) => r?.program as Raw,
        (e) => (isNotFound(e) ? null : Promise.reject(e)),
      ),
    ),
  );
  // A member's own program may be SECRET (invited) or ENDED: keep every viewable one.
  return raws.filter((r): r is Raw => isViewable(r)).map((r) => toSummary(r, imgSrc, { locale }));
}
