// Program reads (Wix Online Programs V3) over the SDK — the only file that touches raw program
// entities on this transport. Everything it returns is a plain DTO from ./types. The rules and
// mappers live in ./programs-core (shared with the REST twin in templates/online-programs/rest/);
// this file is the transport only. Copy as-is; extend by adding functions, not by editing these.
// Every call here is safe for a visitor: programs, sections and step TITLES (a step body is a
// participant read, see ./participation).
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/query-programs.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/resolve-program-slug.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/sections/list-sections.md
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/steps/query-steps.md
import { programs as programsModule, sections as sectionsModule, steps as stepsModule } from "@wix/online-programs";
import { wixModule } from "../sdk";
import { imgSrc } from "../media";
import {
  hasFreePreview,
  isNotFound,
  isViewable,
  MAX_PROGRAMS,
  MAX_STEP_PAGES,
  PREVIEW_FIELDS,
  programsQuery,
  toDetail,
  toOutline,
  toSummaries,
  toSummary,
  type FormatOptions,
  type Raw,
} from "./programs-core";
import type { OutlineSection, ProgramDetail, ProgramSummary } from "./types";

export type { FormatOptions };

const programs = wixModule(programsModule);
const sections = wixModule(sectionsModule);
const steps = wixModule(stepsModule);

export interface FetchProgramsOptions extends FormatOptions {
  /** Page size, 1–100, default 50. Every page is read. */
  limit?: number;
}

/** The published programs for the listing, newest first, SECRET ones left out, every page. */
export async function fetchPrograms({ limit = 50, locale }: FetchProgramsOptions = {}): Promise<ProgramSummary[]> {
  const q = programsQuery({ limit });
  let res = await programs.queryPrograms().eq("status", "PUBLISHED").descending("_createdDate").limit(q.paging.limit).find();
  const all: Raw[] = [...((res.items ?? []) as Raw[])];
  while (all.length < MAX_PROGRAMS && res.hasNext() && (res.items ?? []).length) {
    res = await res.next();
    all.push(...((res.items ?? []) as Raw[]));
  }
  return toSummaries(all, imgSrc, { locale });
}

/** One section's steps in order, every page (a section can hold more than 100). `preview`: each step says if it is free. */
async function sectionSteps(sectionId: string, preview = false): Promise<Raw[]> {
  const options = preview ? { fields: [...PREVIEW_FIELDS] } : undefined;
  let res = await steps.querySteps(options).eq("sectionId", sectionId).ascending("ordering").limit(100).find();
  const all: Raw[] = [...((res.items ?? []) as Raw[])];
  for (let page = 1; page < MAX_STEP_PAGES && res.hasNext() && (res.items ?? []).length; page++) {
    res = await res.next();
    all.push(...((res.items ?? []) as Raw[]));
  }
  return all;
}

/**
 * The outline: the sections, then each section's steps in order (titles and types only). `preview`
 * (a program with Freemium on) also reads which steps are in the free preview.
 */
export async function fetchOutline(programId: string, { preview = false }: { preview?: boolean } = {}): Promise<OutlineSection[]> {
  const res = await sections.listSections(programId);
  const list = (res.sections ?? []) as Raw[];
  const read = (withPreview: boolean) => Promise.all(list.map((s) => sectionSteps(s._id, withPreview)));
  // The preview flag is extra: when Wix can't tell it, the page still gets the outline (no step free).
  const found = preview ? await read(true).catch(() => read(false)) : await read(false);
  const bySection: Record<string, Raw[]> = {};
  list.forEach((s, i) => (bySection[s._id] = found[i] ?? []));
  return toOutline(list, bySection);
}

/** One program with its outline, by id; null when it does not exist or is not published or ended. */
export async function fetchProgramById(programId: string, { locale }: FormatOptions = {}): Promise<ProgramDetail | null> {
  let raw: Raw | undefined;
  try {
    raw = (await programs.getProgram(programId)) as Raw;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
  if (!isViewable(raw)) return null;
  return toDetail(raw!, await fetchOutline(programId, { preview: hasFreePreview(raw) }), imgSrc, { locale });
}

/** One program by its page slug (a custom `seo.slug`, or the program id); null when the slug does not resolve. */
export async function fetchProgramBySlug(slug: string, { locale }: FormatOptions = {}): Promise<ProgramDetail | null> {
  let programId: string | undefined;
  try {
    programId = (await programs.resolveProgramSlug(slug))?.programId;
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
  return programId ? fetchProgramById(programId, { locale }) : null;
}

/** Programs by id ("My programs"), in the order given; unknown ids are absent. SECRET and ENDED ones stay. */
export async function fetchProgramsByIds(
  ids: string[],
  { locale, client }: FormatOptions & { client?: { programs?: typeof programsModule } } = {},
): Promise<ProgramSummary[]> {
  // A member's own program may be SECRET: read it with the member's client when one is given.
  const reader = client?.programs ?? programs;
  const raws = await Promise.all(
    ids.map((id) => reader.getProgram(id).then((r) => r as Raw, (e) => (isNotFound(e) ? null : Promise.reject(e)))),
  );
  return raws.filter((r): r is Raw => isViewable(r)).map((r) => toSummary(r, imgSrc, { locale }));
}
